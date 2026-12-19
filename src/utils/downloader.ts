// 带真实进度的后台下载。
//
// 背景：设备上的 Shell.exec 是同步 popen，只要一条命令还在跑（比如几分钟的 curl），
// 其它所有 exec 都会排在它后面。以前在前台 curl + 定时器 exec 读文件大小，
// 进度条只会在最开始动一下，然后一直卡住，直到 curl 结束才跳到 100%。
//
// 这里的做法：
//   1. curl 丢到后台进程（trap HUP + &），exec 立即返回，进度轮询只读小文件；
//   2. 先用 HEAD 探出真实字节数和是否支持 Range，再决定单路 / 4 路分段。
//      以前用预设里写死的大小，源站文件一更新就对不上：分片越界、进度冲到 99% 再失败；
//      代理若不支持 Range，每个分片都会返回整份文件，进度会瞬间冲到 99% 然后判失败——
//      这两种情况都会表现为「快下完时进度条退回去」；
//   3. 支持断点续传（-C -）与单路自动重试，失败重试不会把进度清零。

import { exec, exists, shellQuote, statPath } from './nativeShell';
import { sleep, withTimeout } from './async';

export interface DownloadRequest {
    url: string;
    target: string;
    /** 已知总字节数（HEAD 探测不到时作为兜底） */
    total?: number;
    /** 并发路数，默认 1；只有服务端声明支持 Range 才会真正分段 */
    connections?: number;
    timeoutSec?: number;
    userAgent?: string;
    /** 是否先用 HEAD 探测大小与 Range 支持，默认 true */
    probe?: boolean;
    /** 断点续传源文件；存在且非空时用 curl -C - 接着下 */
    resumeFrom?: string;
    /** 整体失败时把已下载的部分留在 target，供下次续传 */
    keepPartial?: boolean;
}

export interface DownloadProgress {
    bytes: number;
    total: number;
    percent: number;
    done: boolean;
    ok: boolean;
}

export interface DownloadResult {
    ok: boolean;
    bytes: number;
    error?: string;
}

interface RunOptions extends DownloadRequest {
    onProgress?: (progress: DownloadProgress) => void;
}

interface ProbeResult {
    size: number;
    ranges: boolean;
}

const MIN_SPLIT_BYTES = 4 * 1024 * 1024;
const MAX_CONNECTIONS = 4;
const POLL_INTERVAL = 500;

function q(value: string): string {
    return shellQuote(value);
}

function dirOfFile(path: string): string {
    const index = path.lastIndexOf('/');
    return index <= 0 ? '' : path.slice(0, index);
}

async function probeUrl(url: string, userAgent: string): Promise<ProbeResult> {
    try {
        const ua = userAgent ? `-A ${q(userAgent)}` : '';
        const raw = await withTimeout(
            exec(`curl -s -k -L -I --connect-timeout 8 --max-time 12 ${ua} ${q(url)}`),
            15000,
            ''
        );
        const text = String(raw || '');
        const sizes = text.match(/content-length:\s*(\d+)/gi) || [];
        let size = 0;
        if (sizes.length) {
            const match = /(\d+)/.exec(sizes[sizes.length - 1]);
            size = match ? Number(match[1]) || 0 : 0;
        }
        return { size, ranges: /accept-ranges:\s*bytes/i.test(text) };
    } catch {
        return { size: 0, ranges: false };
    }
}

function buildCurl(
    url: string,
    out: string,
    timeoutSec: number,
    userAgent: string,
    range?: [number, number],
    resume = false
): string {
    const parts = [
        'curl -s -k -L',
        '--connect-timeout 10',
        `--max-time ${timeoutSec}`,
        '--retry 2',
    ];
    if (userAgent) { parts.push(`-A ${q(userAgent)}`); }
    if (range) { parts.push(`-r ${range[0]}-${range[1]}`); }
    if (resume) { parts.push('-C -'); }
    parts.push(`-o ${q(out)}`);
    parts.push(q(url));
    return parts.join(' ');
}

/** 读进度 + 完成标记，一次 exec 拿全，避免轮询本身太碎 */
function buildPollCommand(dir: string, chunks: number): string {
    const donePath = q(`${dir}/done`);
    const codePath = q(`${dir}/code`);
    const sizeExpr = chunks > 1
        ? `t=0; for f in ${q(dir)}/.seg*; do [ -f "$f" ] || continue; ` +
          `s=$(stat -c %s "$f" 2>/dev/null); [ -n "$s" ] || s=$(wc -c < "$f" 2>/dev/null); ` +
          `t=$((t + ${'$'}{s:-0})); done; echo $t`
        : `s=$(stat -c %s ${q(`${dir}/part`)} 2>/dev/null); ` +
          `[ -n "$s" ] || s=$(wc -c < ${q(`${dir}/part`)} 2>/dev/null); echo ${'$'}{s:-0}`;
    return `b=$(${sizeExpr}); ` +
        `if [ -f ${donePath} ]; then c=$(cat ${codePath} 2>/dev/null); else c=-; fi; ` +
        'echo "$b|$c"';
}

async function pollOnce(dir: string, chunks: number): Promise<{ bytes: number; code: string | null }> {
    const raw = await exec(buildPollCommand(dir, chunks));
    const text = String(raw || '').trim().split('\n').pop() || '';
    const [bytesText, codeText] = text.split('|');
    return {
        bytes: Number(bytesText) || 0,
        code: codeText === '-' || codeText === undefined || codeText === '' ? null : codeText,
    };
}

async function launch(dir: string, script: string): Promise<void> {
    // trap '' HUP：父 shell 退出后不把后台任务带走
    const body = `trap '' HUP; cd ${q(dir)} || exit 1; ${script}`;
    await exec(`sh -c ${q(body)} >/dev/null 2>&1 &`);
}

async function killTask(dir: string): Promise<void> {
    try {
        await exec(`[ -f ${q(`${dir}/pid`)} ] && kill $(cat ${q(`${dir}/pid`)}) 2>/dev/null; true`);
    } catch {
        // 忽略
    }
}

async function cleanup(dir: string): Promise<void> {
    try {
        await killTask(dir);
        await exec(`rm -rf ${q(dir)} 2>/dev/null; true`);
    } catch {
        // 清理失败不影响结果
    }
}

/**
 * 下载到 target。下载过程在后台跑，进度通过 onProgress 回调实时抛出。
 * 失败返回 ok:false，不抛异常。
 */
export async function runDownload(options: RunOptions): Promise<DownloadResult> {
    const target = String(options.target || '');
    if (!String(options.url || '')) { return { ok: false, bytes: 0, error: '下载地址为空' }; }
    if (!target) { return { ok: false, bytes: 0, error: '保存路径为空' }; }

    const fallbackTotal = Math.max(0, Number(options.total) || 0);
    const requested = Math.max(1, Math.min(MAX_CONNECTIONS, Number(options.connections) || 1));
    const probe = options.probe === false
        ? { size: 0, ranges: false }
        : await probeUrl(options.url, options.userAgent || '');
    const total = probe.size > 0 ? probe.size : fallbackTotal;

    const targetDir = dirOfFile(target);
    let workDir = `${targetDir || '/tmp'}/.cheymin-dl-${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    let part = `${workDir}/part`;

    try {
        await exec(`mkdir -p ${q(targetDir || '/tmp')}`);
        await exec(`mkdir -p ${q(workDir)}`);
        if (!(await exists(workDir))) {
            workDir = `/tmp/cheymin-dl/${Date.now()}_${Math.floor(Math.random() * 100000)}`;
            part = `${workDir}/part`;
            await exec(`mkdir -p ${q(workDir)}`);
        }

        // 能续传就先把已有字节放进工作目录
        let resumeBytes = 0;
        if (options.resumeFrom) {
            const info = await statPath(options.resumeFrom).catch(() => null);
            if (info && !info.dir && info.size > 0) {
                if (options.resumeFrom !== part) {
                    await exec(`cp -f ${q(options.resumeFrom)} ${q(part)} 2>/dev/null; true`);
                }
                const carried = await statPath(part);
                if (carried && !carried.dir) { resumeBytes = carried.size; }
            }
        }

        const split = total >= MIN_SPLIT_BYTES && requested > 1 && probe.ranges && resumeBytes < total;
        let result = await attempt({
            ...options,
            target,
            total,
            onProgress: options.onProgress,
        }, workDir, split ? requested : 1, resumeBytes);

        // 分段失败：常见于代理把 Range 吃掉、分片直接返回整份文件。
        // 退回单路，并从工作目录里已有的 bast 继续（进度不清零）。
        if (!result.ok && split) {
            const info = await statPath(part).catch(() => null);
            const carried = info && !info.dir ? info.size : 0;
            result = await attempt({
                ...options,
                target,
                total,
                resumeFrom: part,
                onProgress: options.onProgress,
            }, workDir, 1, carried);
        }

        if (!result.ok && options.keepPartial) {
            const info = await statPath(part).catch(() => null);
            if (info && !info.dir && info.size > 0) {
                await exec(`mkdir -p ${q(targetDir || '/tmp')}`);
                await exec(`mv -f ${q(part)} ${q(target)}`);
            }
        }
        return result;
    } catch (e) {
        return { ok: false, bytes: 0, error: String((e && (e as any).message) || e || '下载失败') };
    } finally {
        cleanup(workDir).catch(() => undefined);
    }
}

async function attempt(
    options: RunOptions & { total: number },
    dir: string,
    chunks: number,
    resumeBytes: number
): Promise<DownloadResult> {
    const target = String(options.target || '');
    const url = String(options.url || '');
    const total = Math.max(0, Number(options.total) || 0);
    const timeoutSec = Math.max(15, Number(options.timeoutSec) || 900);
    const userAgent = options.userAgent ? String(options.userAgent) : '';
    const part = `${dir}/part`;

    // 续传时保留 part，全新下载时清掉旧残留
    let script = resumeBytes > 0
        ? 'rm -f .seg* .rc* done code 2>/dev/null; '
        : 'rm -f .seg* .rc* part done code 2>/dev/null; ';
    let progressChunks = chunks;
    let started = false;

    try {
        if (chunks > 1) {
            const span = Math.ceil(total / chunks);
            const pids: string[] = [];
            for (let i = 0; i < chunks; i += 1) {
                const start = i * span;
                const end = Math.min(total - 1, start + span - 1);
                if (start > end) { break; }
                const curl = buildCurl(url, `${dir}/.seg${i}`, timeoutSec, userAgent, [start, end]);
                script += `( ${curl}; echo $? > .rc${i} ) & p${i}=$!; `;
                pids.push(`p${i}`);
            }
            progressChunks = pids.length || 1;
            script += pids.length ? `echo "${pids.map((name) => `$${name}`).join(' ')}" > pid; ` : '';
            script += 'wait; ';
            script += 'bad=0; for f in .rc*; do [ "$(cat "$f" 2>/dev/null)" = "0" ] || bad=1; done; ';
            script += `if [ "$bad" = "0" ]; then cat ${q(dir)}/.seg* > part; fi; `;
            script += 'echo $bad > code; rm -f .seg* .rc*; touch done; ';
        } else {
            // 单路：失败最多续传重试 2 次，避免快下完时一次抖动就整份重来
            script += `echo $$ > pid; n=0; try=0; while : ; do ` +
                `n=$((n + 1)); ` +
                `${buildCurl(url, `${dir}/part`, timeoutSec, userAgent, undefined, true)}; ` +
                `try=$?; [ $try -eq 0 ] && break; [ $n -ge 3 ] && break; sleep 1; ` +
                `done; echo $try > code; touch done; `;
        }

        started = true;
        await launch(dir, script);

        const deadline = Date.now() + (timeoutSec * 3 + 120) * 1000;
        let bytes = resumeBytes;
        let code: string | null = null;

        for (;;) {
            await sleep(POLL_INTERVAL);
            let state: { bytes: number; code: string | null };
            try {
                state = await pollOnce(dir, progressChunks);
            } catch {
                state = { bytes, code: null };
            }
            bytes = Math.max(bytes, state.bytes);
            code = state.code;
            const percent = total > 0 ? Math.min(99, Math.round((bytes / total) * 100)) : 0;
            if (options.onProgress) {
                try {
                    options.onProgress({ bytes, total, percent, done: code !== null, ok: code === '0' });
                } catch {
                    // 回调异常不影响下载
                }
            }
            if (code !== null) { break; }
            // 分段时字节数远超总长：源站忽略了 Range（每个分片都返回整份文件）
            if (progressChunks > 1 && total > 0 && bytes > total * 1.05) {
                throw new Error('源站不支持分段下载');
            }
            if (Date.now() > deadline) {
                throw new Error('下载超时');
            }
        }

        if (code !== '0') {
            throw new Error(`下载失败（curl ${code || '异常'}）`);
        }

        const info = await statPath(part);
        const size = info && !info.dir ? info.size : 0;
        if (size <= 0) { throw new Error('下载文件为空'); }
        if (total > 0 && (size < Math.floor(total * 0.95) || size > total + 65536)) {
            throw new Error(`下载不完整（${size}/${total}）`);
        }

        await exec(`mv -f ${q(part)} ${q(target)}`);
        const finalInfo = await statPath(target);
        if (!finalInfo || finalInfo.dir || finalInfo.size <= 0) {
            throw new Error('保存失败');
        }

        if (options.onProgress) {
            try {
                options.onProgress({
                    bytes: finalInfo.size,
                    total: total || finalInfo.size,
                    percent: 100,
                    done: true,
                    ok: true,
                });
            } catch {
                // 忽略回调异常
            }
        }
        return { ok: true, bytes: finalInfo.size };
    } catch (e) {
        // 后台任务可能还在跑，先停掉再返回
        if (started) { await killTask(dir); }
        return { ok: false, bytes: resumeBytes, error: String((e && (e as any).message) || e || '下载失败') };
    }
}
