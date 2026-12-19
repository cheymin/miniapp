// 带真实进度的后台下载。
//
// 设备上的 Shell.exec 是同步 popen：只要一条命令还在跑（比如 3 分钟的 curl），
// 其它所有 exec 都会排在它后面。以前把 curl 放在前台、再用定时器 exec 去读文件大小，
// 于是进度条只会在最开始动一下，然后一直卡住，直到 curl 结束才跳到 100%。
//
// 这里的做法是把 curl 丢到后台进程里跑，exec 立刻返回；进度轮询只读几个小文件，
// 不会再被下载任务堵住。文件较大时按 Range 拆成多路并发，最后本地拼接，失败自动回退单路。

import { exec, exists, shellQuote, statPath } from './nativeShell';
import { sleep } from './async';

export interface DownloadRequest {
    url: string;
    target: string;
    /** 已知总字节数，用于计算百分比与多路分段；0/未提供时只能单路且无百分比 */
    total?: number;
    /** 并发路数，默认 1；只有已知 total 且 >= 4MB 时才真正多路 */
    connections?: number;
    timeoutSec?: number;
    userAgent?: string;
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

const MIN_SPLIT_BYTES = 4 * 1024 * 1024;
const MAX_CONNECTIONS = 4;
const POLL_INTERVAL = 500;

function q(value: string): string {
    return shellQuote(value);
}

function buildCurl(url: string, out: string, timeoutSec: number, userAgent: string, range?: [number, number]): string {
    const parts = [
        'curl -s -k -L',
        `--connect-timeout 10`,
        `--max-time ${timeoutSec}`,
        `--retry 2`,
    ];
    if (userAgent) { parts.push(`-A ${q(userAgent)}`); }
    if (range) { parts.push(`-r ${range[0]}-${range[1]}`); }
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

interface RunOptions extends DownloadRequest {
    onProgress?: (progress: DownloadProgress) => void;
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

async function cleanup(dir: string): Promise<void> {
    try {
        // 先杀掉可能还在跑的 curl，再删目录，避免后台任务继续占带宽
        await exec(`[ -f ${q(`${dir}/pid`)} ] && kill $(cat ${q(`${dir}/pid`)}) 2>/dev/null; true`);
        await exec(`rm -rf ${q(dir)} 2>/dev/null; true`);
    } catch {
        // 清理失败不影响结果
    }
}

/**
 * 下载到 target。下载过程在后台跑，进度通过 onProgress 回调实时抛出。
 * 已按 Range 拆成多路时，如果服务端不支持分段（拼出来的大小对不上），自动退回单路重下一次。
 */
export async function runDownload(options: RunOptions): Promise<DownloadResult> {
    const total = Math.max(0, Number(options.total) || 0);
    const requested = Math.max(1, Math.min(MAX_CONNECTIONS, Number(options.connections) || 1));
    const wantsSplit = total >= MIN_SPLIT_BYTES && requested > 1;

    const first = await runDownloadOnce(options);
    if (first.ok || !wantsSplit) { return first; }
    // 分段失败：很可能源站不支持 Range（返回了整份文件），退回单路
    return runDownloadOnce({ ...options, connections: 1 });
}

async function runDownloadOnce(options: RunOptions): Promise<DownloadResult> {
    const target = String(options.target || '');
    const url = String(options.url || '');
    if (!url) { return { ok: false, bytes: 0, error: '下载地址为空' }; }
    if (!target) { return { ok: false, bytes: 0, error: '保存路径为空' }; }

    const total = Math.max(0, Number(options.total) || 0);
    const timeoutSec = Math.max(15, Number(options.timeoutSec) || 900);
    const userAgent = options.userAgent ? String(options.userAgent) : '';
    const requested = Math.max(1, Math.min(MAX_CONNECTIONS, Number(options.connections) || 1));
    const chunks = total >= MIN_SPLIT_BYTES ? requested : 1;

    // 临时目录放在目标文件旁边：下载完只是一次 rename，不用跨分区再拷一遍大文件；
    // 目标目录不可写时再退回 /tmp。
    const targetDir = target.replace(/\/[^/]*$/, '');
    let dir = `${targetDir || '/tmp'}/.cheymin-dl-${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const part = `${dir}/part`;

    try {
        await exec(`rm -f ${q(target)} 2>/dev/null; true`);
        await exec(`mkdir -p ${q(dir)}`);
        if (!(await exists(dir))) {
            dir = `/tmp/cheymin-dl/${Date.now()}_${Math.floor(Math.random() * 100000)}`;
            await exec(`mkdir -p ${q(dir)}`);
        }

        let script = 'rm -f .seg* .rc* part done code 2>/dev/null; ';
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
            script += pids.length ? `echo "${pids.map((name) => `$${name}`).join(' ')}" > pid; ` : '';
            script += 'wait; ';
            script += 'bad=0; for f in .rc*; do [ "$(cat "$f" 2>/dev/null)" = "0" ] || bad=1; done; ';
            script += `if [ "$bad" = "0" ]; then cat ${q(dir)}/.seg* > part; fi; `;
            script += 'echo $bad > code; rm -f .seg* .rc*; touch done; ';
        } else {
            const curl = buildCurl(url, `${dir}/part`, timeoutSec, userAgent);
            script += `echo $$ > pid; ${curl}; `;
            script += `echo $? > code; touch done; `;
        }

        await launch(dir, script);

        const startedAt = Date.now();
        const deadline = startedAt + (timeoutSec + 90) * 1000;
        let bytes = 0;
        let code: string | null = null;

        for (;;) {
            await sleep(POLL_INTERVAL);
            let state: { bytes: number; code: string | null };
            try {
                state = await pollOnce(dir, chunks);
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
            // 分段下载时，字节数远超总长说明源站忽略了 Range（每个分片都返回整份文件），
            // 立刻放弃，交给上层退回单路，不然会白下好几倍流量。
            if (chunks > 1 && total > 0 && bytes > total * 1.05) {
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
        if (chunks > 1 && total > 0) {
            // 拼接结果必须和分段总长一致，否则认为分段不可靠
            if (size < total || size > total + 4096) {
                throw new Error(`分段拼接异常（${size}/${total}）`);
            }
        } else if (total > 0 && size < Math.floor(total * 0.97)) {
            throw new Error(`下载不完整（${size}/${total}）`);
        }

        await exec(`mkdir -p ${q(target.replace(/\/[^/]*$/, ''))}`);
        await exec(`mv -f ${q(part)} ${q(target)}`);

        const finalInfo = await statPath(target);
        if (!finalInfo || finalInfo.dir || finalInfo.size <= 0) {
            throw new Error('保存失败');
        }

        if (options.onProgress) {
            try {
                options.onProgress({ bytes: finalInfo.size, total: total || finalInfo.size, percent: 100, done: true, ok: true });
            } catch {
                // 忽略回调异常
            }
        }
        return { ok: true, bytes: finalInfo.size };
    } catch (e) {
        return { ok: false, bytes: 0, error: String((e && (e as any).message) || e || '下载失败') };
    } finally {
        cleanup(dir).catch(() => undefined);
    }
}

