// 词库查询：不再内置词库，改为读取用户推送到设备目录的词库文件。
//
// 支持两种格式：
//   1. Rime 词库（.dict.yaml / .yaml），每行：词语<TAB>拼音(空格分隔，支持带声调)<TAB>权重
//      例如：你好	ni hao	100 或 你好	nǐ hǎo	100
//   2. 简单文本（.txt / .tsv），每行：拼音<TAB>词1 词2 ...
//      例如：nihao	你好 您号
//
// 首次检测到词库文件时用设备自带的 awk 建立按首字母拆分的索引，
// 之后按键查询只 grep 对应的小文件，避免把十几 MB 词库读进 QuickJS 内存。

import { exec, exists, list, readText, shellQuote, statPath, writeText } from './nativeShell';
import { withTimeout } from './async';

export interface PinyinCandidate {
    text: string;
    consume: number;
}

export interface DictStatus {
    ready: boolean;
    building: boolean;
    source: string;
    sourcePath: string;
    message: string;
}

export const DICT_DIR = '/userdisk/.cheymin/keyboard';
const INDEX_DIR = `${DICT_DIR}/.index`;
const T9_DIR = `${INDEX_DIR}/t9`;
const META_PATH = `${INDEX_DIR}/_ok`;
const AWK_PATH = '/tmp/cheymin-dict-index.awk';
const DICT_EXTS = ['.txt', '.tsv', '.yaml', '.yml'];

const AWK_SCRIPT = `BEGIN {
  FS = "\\t";
  idx = "${INDEX_DIR}";
  t9dir = "${T9_DIR}";
  lastOut = "";
  lastT9 = "";
  map = "22233344455566677778889999";
}
{
  sub(/\\r$/, "", $0);
  if ($0 == "" || $0 ~ /^#/) next;
  if ($0 ~ /^---/ || $0 ~ /^\\.\\.\\./) next;
  if (NF < 2) next;
  a = $1; b = $2;
  if (a ~ /^[a-z]+$/ && b !~ /^[a-z]+$/) {
    m = split(b, words, /[ \\t]+/);
    for (i = 1; i <= m; i++) {
      if (words[i] != "") add(a, words[i], "");
    }
    next;
  }
  if (a !~ /^[a-zA-Z0-9_.-]+$/) {
    code = b;
    gsub(/[āáǎà]/, "a", code);
    gsub(/[ēéěè]/, "e", code);
    gsub(/[īíǐì]/, "i", code);
    gsub(/[ōóǒò]/, "o", code);
    gsub(/[ūúǔù]/, "u", code);
    gsub(/[ǖǘǚǜü]/, "v", code);
    gsub(/[ńňǹ]/, "n", code);
    gsub(/[ḿ]/, "m", code);
    gsub(/[ ',]/, "", code);
    if (code ~ /^[a-z]+$/) add(code, a, $3);
  }
}
function c2d(ch) {
  if (ch ~ /[abc]/) return "2";
  if (ch ~ /[def]/) return "3";
  if (ch ~ /[ghi]/) return "4";
  if (ch ~ /[jkl]/) return "5";
  if (ch ~ /[mno]/) return "6";
  if (ch ~ /[pqrs]/) return "7";
  if (ch ~ /[tuv]/) return "8";
  if (ch ~ /[wxyz]/) return "9";
  return "";
}
function add(code, word, weight,   first, out, wlen, d, i, c, dd, tout, wnum) {
  if (length(word) > 24) return;
  wlen = length(word);
  wnum = weight + 0;
  if ((wlen == 1 || wlen == 3) && weight != "" && wnum <= 1) return;
  first = substr(code, 1, 1);
  out = idx "/" first ".tsv";
  if (out != lastOut) {
    if (lastOut != "") close(lastOut);
    lastOut = out;
  }
  print code "\\t" word >> out;
  wlen = length(word);
  if (wlen == 1 || wlen == 3) {
    d = "";
    for (i = 1; i <= length(code); i++) {
      c = substr(code, i, 1);
      dd = c2d(c);
      if (dd == "") return;
      d = d dd;
    }
    tout = t9dir "/" substr(d, 1, 1) ".tsv";
    if (tout != lastT9) {
      if (lastT9 != "") close(lastT9);
      lastT9 = tout;
    }
    print d "\\t" word >> tout;
  }
}`;

let building = false;
let buildPromise: Promise<DictStatus> | null = null;
const lookupCache: Record<string, PinyinCandidate[]> = Object.create(null);
let cacheSize = 0;
let dirReady: Promise<void> | null = null;

function ensureDictDir(): Promise<void> {
    if (!dirReady) {
        dirReady = exec(`mkdir -p ${shellQuote(DICT_DIR)} 2>/dev/null; true`).then(() => undefined).catch(() => undefined);
    }
    return dirReady;
}

function isDictFile(name: string): boolean {
    const lower = name.toLowerCase();
    if (name.charAt(0) === '.') { return false; }
    return DICT_EXTS.some((ext) => lower.endsWith(ext));
}

function preferRank(name: string): number {
    const lower = name.toLowerCase();
    if (lower === 'dict.txt') { return 0; }
    if (lower === 'dict.dict.yaml') { return 1; }
    if (lower === 'dict.yaml' || lower === 'dict.yml') { return 2; }
    if (lower.endsWith('.dict.yaml')) { return 3; }
    if (lower.endsWith('.yaml') || lower.endsWith('.yml')) { return 4; }
    if (lower.endsWith('.tsv')) { return 5; }
    return 6;
}

interface DictSource {
    name: string;
    path: string;
    size: number;
    mtime: number;
}

async function findSources(): Promise<DictSource[]> {
    let entries;
    try {
        entries = await list(DICT_DIR);
    } catch {
        return [];
    }
    return entries
        .filter((item) => !item.dir && isDictFile(item.name))
        .sort((a, b) => preferRank(a.name) - preferRank(b.name) || a.name.localeCompare(b.name))
        .map((item) => ({ name: item.name, path: item.path, size: item.size, mtime: item.mtime }));
}

function metaFor(sources: DictSource[]): string {
    return sources.map((item) => `${item.name}:${item.size}:${item.mtime}`).join('|');
}

function sourceLabel(sources: DictSource[]): string {
    if (!sources.length) { return ''; }
    if (sources.length <= 2) { return sources.map((item) => item.name).join(' + '); }
    return `${sources[0].name} 等 ${sources.length} 个词库`;
}

async function readMeta(): Promise<string> {
    try {
        return (await readText(META_PATH)).trim();
    } catch {
        return '';
    }
}

export async function getDictStatus(): Promise<DictStatus> {
    await ensureDictDir();
    const sources = await findSources();
    if (!sources.length) {
        return { ready: false, building, source: '', sourcePath: '', message: '未找到词库文件' };
    }
    const label = sourceLabel(sources);
    if (building) {
        return { ready: false, building: true, source: label, sourcePath: sources[0].path, message: '正在构建词库索引…' };
    }
    const meta = await readMeta();
    const ready = meta === metaFor(sources);
    return {
        ready,
        building: false,
        source: label,
        sourcePath: sources[0].path,
        message: ready ? '词库已就绪' : '词库尚未建立索引',
    };
}

function clearCache() {
    Object.keys(lookupCache).forEach((key) => { delete lookupCache[key]; });
    cacheSize = 0;
}

async function buildIndex(sources: DictSource[]): Promise<DictStatus> {
    await exec(`rm -rf ${shellQuote(INDEX_DIR)} && mkdir -p ${shellQuote(T9_DIR)}`);
    await writeText(AWK_PATH, AWK_SCRIPT);
    const files = sources.map((item) => shellQuote(item.path)).join(' ');
    const cmd = `awk -f ${shellQuote(AWK_PATH)} ${files} 2>/dev/null`;
    await withTimeout(exec(cmd), 900000, '');
    const metaText = metaFor(sources);
    await writeText(META_PATH, metaText);
    clearCache();
    const meta = await readMeta();
    const ready = meta === metaText;
    return {
        ready,
        building: false,
        source: sourceLabel(sources),
        sourcePath: sources[0].path,
        message: ready ? '词库已就绪' : '索引构建失败，请检查词库格式',
    };
}

export function ensureDictIndex(force = false): Promise<DictStatus> {
    if (buildPromise && !force) { return buildPromise; }
    buildPromise = (async () => {
        await ensureDictDir();
        const sources = await findSources();
        if (!sources.length) {
            return { ready: false, building: false, source: '', sourcePath: '', message: '未找到词库文件' };
        }
        const status = await getDictStatus();
        if (!force && status.ready) { return status; }
        building = true;
        try {
            return await buildIndex(sources);
        } catch (e) {
            return {
                ready: false,
                building: false,
                source: sourceLabel(sources),
                sourcePath: sources[0].path,
                message: `索引构建失败：${e}`,
            };
        } finally {
            building = false;
            buildPromise = null;
        }
    })();
    return buildPromise;
}

export async function importUserDict(sourcePath: string): Promise<{ ok: boolean; name: string; error?: string }> {
    const src = String(sourcePath || '').trim();
    if (!src) { return { ok: false, name: '', error: '路径不能为空' }; }
    try {
        const info = await list(src.replace(/\/[^/]+$/, '') || '/');
        const fileName = src.replace(/\/+$/, '').split('/').pop() || '';
        const found = info.find((item) => !item.dir && item.name === fileName);
        if (!found) {
            return { ok: false, name: '', error: '找不到词库文件' };
        }
        const lower = fileName.toLowerCase();
        const safe = fileName.replace(/[^A-Za-z0-9_.-]/g, '_');
        let destName = safe || `dict_${Date.now()}.txt`;
        if (!DICT_EXTS.some((ext) => destName.toLowerCase().endsWith(ext))) {
            destName = `${destName}.txt`;
        }
        await exec(`mkdir -p ${shellQuote(DICT_DIR)} && cp -f ${shellQuote(src)} ${shellQuote(`${DICT_DIR}/${destName}`)}`);
        await exec(`rm -rf ${shellQuote(INDEX_DIR)}`);
        clearCache();
        return { ok: true, name: destName };
    } catch (e) {
        return { ok: false, name: '', error: String(e || '复制失败') };
    }
}

async function grepWords(pattern: string, file: string, limit: number): Promise<string[]> {
    const raw = await withTimeout(
        exec(`grep -m ${limit} ${shellQuote(pattern)} ${shellQuote(file)} 2>/dev/null`),
        4000,
        ''
    );
    const words: string[] = [];
    String(raw || '').split('\n').forEach((line) => {
        if (!line) { return; }
        const index = line.indexOf('\t');
        if (index < 0) { return; }
        const word = line.slice(index + 1).trim();
        if (word) { words.push(word); }
    });
    return words;
}

function cacheGet(key: string): PinyinCandidate[] | null {
    return lookupCache[key] || null;
}

function cacheSet(key: string, value: PinyinCandidate[]) {
    if (cacheSize > 300) { clearCache(); }
    lookupCache[key] = value;
    cacheSize += 1;
}

function pushUnique(result: PinyinCandidate[], text: string, consume: number, seen: Record<string, boolean>, limit: number) {
    if (!text || seen[text] || result.length >= limit) { return; }
    seen[text] = true;
    result.push({ text, consume });
}

/**
 * 异步查询全拼候选：优先整词/整音节，找不到时回退到最长可解析前缀的单字。
 */
export async function lookupPinyinAsync(composing: string, limit = 40): Promise<PinyinCandidate[]> {
    const key = String(composing || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!key) { return []; }
    const cacheKey = `p:${key}:${limit}`;
    const cached = cacheGet(cacheKey);
    if (cached) { return cached; }

    const status = await getDictStatus();
    if (!status.ready) {
        if (status.source) {
            ensureDictIndex().catch(() => undefined);
        }
        return [];
    }

    const result: PinyinCandidate[] = [];
    const seen: Record<string, boolean> = Object.create(null);
    const letter = key.charAt(0);
    const exact = await grepWords(`^${key}\t`, `${INDEX_DIR}/${letter}.tsv`, limit);
    exact.forEach((word) => pushUnique(result, word, key.length, seen, limit));

    if (!result.length && key.length > 1) {
        const max = Math.min(key.length - 1, 6);
        for (let size = max; size >= 1; size -= 1) {
            const prefix = key.slice(0, size);
            const lines = await grepWords(`^${prefix}\t`, `${INDEX_DIR}/${prefix.charAt(0)}.tsv`, 300);
            const chars = lines.filter((word) => Array.from(word).length === 1);
            chars.forEach((word) => pushUnique(result, word, size, seen, limit));
            if (result.length) { break; }
        }
    }
    cacheSet(cacheKey, result);
    return result;
}

/**
 * 异步查询九宫格候选：从单字 T9 索引中按数字串精确匹配。
 */
export async function lookupT9Async(digits: string, limit = 40): Promise<PinyinCandidate[]> {
    const key = String(digits || '').replace(/[^0-9]/g, '');
    if (!key) { return []; }
    const cacheKey = `t:${key}:${limit}`;
    const cached = cacheGet(cacheKey);
    if (cached) { return cached; }

    const status = await getDictStatus();
    if (!status.ready) {
        if (status.source) {
            ensureDictIndex().catch(() => undefined);
        }
        return [];
    }

    const result: PinyinCandidate[] = [];
    const seen: Record<string, boolean> = Object.create(null);
    const words = await grepWords(`^${key}\t`, `${T9_DIR}/${key.charAt(0)}.tsv`, limit);
    words.forEach((word) => pushUnique(result, word, key.length, seen, limit));
    cacheSet(cacheKey, result);
    return result;
}

// 兼容旧调用：同步接口不再读取内置词库，请改用 lookupPinyinAsync / lookupT9Async。
export function lookupPinyin(composing: string, limit = 12): PinyinCandidate[] {
    return [];
}

export function lookupT9(digits: string, limit = 12): PinyinCandidate[] {
    return [];
}

export async function hasDictSource(): Promise<boolean> {
    const sources = await findSources();
    return sources.length > 0;
}

export async function dictDirExists(): Promise<boolean> {
    return exists(DICT_DIR);
}

// ===== 一键下载词库（GitHub 优先走镜像源，失败回退直连） =====

export interface DictPresetFile {
    name: string;
    url: string;
    size: number;
}

export interface DictPreset {
    id: string;
    name: string;
    description: string;
    files: DictPresetFile[];
    totalSize: number;
}

export interface DictDownloadState {
    active: boolean;
    presetId: string;
    presetName: string;
    fileIndex: number;
    fileCount: number;
    fileName: string;
    downloaded: number;
    total: number;
    percent: number;
    message: string;
}

const DICT_MIRROR_PATTERN = 'https://proxy.langningchen.com/{url}';

export const DICT_PRESETS: DictPreset[] = [
    {
        id: 'lite',
        name: '精简词库',
        description: '雾凇拼音 8105 单字 + base 词组',
        files: [
            { name: '8105.dict.yaml', url: 'https://raw.githubusercontent.com/iDvel/rime-ice/main/cn_dicts/8105.dict.yaml', size: 115728 },
            { name: 'base.dict.yaml', url: 'https://raw.githubusercontent.com/iDvel/rime-ice/main/cn_dicts/base.dict.yaml', size: 16609293 },
        ],
        totalSize: 16725021,
    },
    {
        id: 'full',
        name: '完整词库',
        description: '万象拼音 jichu 主词库 + zi 单字 + shici 诗词',
        files: [
            { name: 'zi.dict.yaml', url: 'https://raw.githubusercontent.com/amzxyz/rime-wanxiang-data/wanxiang/dicts/zi.dict.yaml', size: 616595 },
            { name: 'jichu.dict.yaml', url: 'https://raw.githubusercontent.com/amzxyz/rime-wanxiang-data/wanxiang/dicts/jichu.dict.yaml', size: 51193979 },
            { name: 'shici.dict.yaml', url: 'https://raw.githubusercontent.com/amzxyz/rime-wanxiang-data/wanxiang/dicts/shici.dict.yaml', size: 16425179 },
        ],
        totalSize: 68235753,
    },
];

let downloadState: DictDownloadState = {
    active: false,
    presetId: '',
    presetName: '',
    fileIndex: 0,
    fileCount: 0,
    fileName: '',
    downloaded: 0,
    total: 0,
    percent: 0,
    message: '',
};

export function getDictDownloadState(): DictDownloadState {
    return { ...downloadState };
}

async function downloadOne(url: string, target: string, baseBytes: number, expectedSize: number): Promise<boolean> {
    await exec(`rm -f ${shellQuote(target)}`);
    const timer = setInterval(async () => {
        try {
            const info = await statPath(target);
            if (info) {
                downloadState.downloaded = baseBytes + info.size;
                downloadState.percent = downloadState.total > 0
                    ? Math.min(99, Math.round((downloadState.downloaded / downloadState.total) * 100))
                    : 0;
            }
        } catch {
            // 忽略轮询错误
        }
    }, 600) as unknown as number;
    try {
        const cmd =
            `curl -s -k -L --connect-timeout 10 --max-time 600 ` +
            `-o ${shellQuote(target)} -w '%{http_code} %{size_download}' ${shellQuote(url)}`;
        const meta = await withTimeout(exec(cmd), 620000, '');
        const parts = String(meta || '').trim().split(/\s+/);
        const code = Number(parts[0]) || 0;
        const info = await statPath(target);
        const size = info ? info.size : 0;
        return code >= 200 && code < 300 && size >= Math.floor(expectedSize * 0.9);
    } catch {
        return false;
    } finally {
        clearInterval(timer);
    }
}

export async function downloadDictPreset(presetId: string): Promise<{ ok: boolean; error?: string }> {
    if (downloadState.active) { return { ok: false, error: '正在下载词库，请稍候' }; }
    const preset = DICT_PRESETS.find((item) => item.id === presetId);
    if (!preset) { return { ok: false, error: '未知词库类型' }; }

    downloadState = {
        active: true,
        presetId: preset.id,
        presetName: preset.name,
        fileIndex: 0,
        fileCount: preset.files.length,
        fileName: '',
        downloaded: 0,
        total: preset.totalSize,
        percent: 0,
        message: `准备下载${preset.name}…`,
    };

    const tempFiles: { part: string; final: string }[] = [];
    try {
        await ensureDictDir();
        let completed = 0;
        for (let i = 0; i < preset.files.length; i += 1) {
            const file = preset.files[i];
            const part = `${DICT_DIR}/.${file.name}.part`;
            const finalPath = `${DICT_DIR}/${file.name}`;
            tempFiles.push({ part, final: finalPath });
            downloadState.fileIndex = i;
            downloadState.fileName = file.name;
            downloadState.message = `正在下载 ${file.name}（${i + 1}/${preset.files.length}）`;
            const mirrorUrl = DICT_MIRROR_PATTERN.replace('{url}', file.url);
            let ok = await downloadOne(mirrorUrl, part, completed, file.size);
            if (!ok) {
                downloadState.message = `镜像失败，改用直连 ${file.name}`;
                ok = await downloadOne(file.url, part, completed, file.size);
            }
            if (!ok) { throw new Error(`下载 ${file.name} 失败，请检查网络`); }
            completed += file.size;
            downloadState.downloaded = completed;
            downloadState.percent = Math.min(99, Math.round((completed / preset.totalSize) * 100));
        }

        await exec(`cd ${shellQuote(DICT_DIR)} && rm -f -- *.txt *.tsv *.yaml *.yml 2>/dev/null; true`);
        for (const item of tempFiles) {
            await exec(`mv -f ${shellQuote(item.part)} ${shellQuote(item.final)}`);
        }
        await exec(`rm -rf ${shellQuote(INDEX_DIR)}`);
        clearCache();
        downloadState.active = false;
        downloadState.downloaded = preset.totalSize;
        downloadState.total = preset.totalSize;
        downloadState.percent = 100;
        downloadState.message = '下载完成，正在构建词库索引…';
        ensureDictIndex(true).then((status) => {
            if (!downloadState.active) {
                downloadState.message = status.ready ? '词库已就绪' : (status.message || '索引构建完成');
            }
        }).catch(() => undefined);
        return { ok: true };
    } catch (e) {
        for (const item of tempFiles) {
            exec(`rm -f ${shellQuote(item.part)} 2>/dev/null; true`).catch(() => undefined);
        }
        downloadState.active = false;
        downloadState.message = String(e || '下载失败');
        return { ok: false, error: downloadState.message };
    }
}
