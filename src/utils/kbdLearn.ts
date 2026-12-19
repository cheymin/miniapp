// 键盘个性化学习：词频 + 二元组（上一个词 → 这个词）。
//
// 参考 LoliAPP 的 JS 侧实现（它原生那层用 librime 的 user_dict，我们暂时没有原生引擎）：
//   * 上屏一次就累加词频，候选排序时按次数加权，而不是把词库顺序推倒重来；
//   * 记录相邻两词，空格/换行后给出「下一词」候选；
//   * 数据落盘到 /userdisk，1 秒防抖，超限按次数裁剪，避免文件无限长。

import { exec, readText, shellQuote, writeText } from './nativeShell';

const STORE_DIR = '/userdisk/.cheymin';
const STORE_FILE = `${STORE_DIR}/kbd_freq.json`;

const MAX_WORDS = 1000;
const KEEP_WORDS = 800;
const MAX_BIGRAMS = 300;
const KEEP_BIGRAMS = 240;
const SAVE_DELAY = 1000;

// 加权幅度：整词命中加得重，前缀命中只做微调，避免把词库原有顺序打乱太多
const EXACT_FACTOR = 10;
const EXACT_CAP = 200;
const PREFIX_FACTOR = 2;
const PREFIX_CAP = 40;

interface LearningData {
    words: Record<string, number>;
    bigrams: Record<string, number>;
    last: string;
}

let data: LearningData | null = null;
let loading: Promise<void> | null = null;
let saveTimer: any = null;
let dirty = false;

function emptyData(): LearningData {
    return { words: {}, bigrams: {}, last: '' };
}

function bigramKey(prev: string, next: string): string {
    return `${prev}\u0001${next}`;
}

function parse(raw: string): LearningData {
    const result = emptyData();
    if (!raw) { return result; }
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
            if (parsed.words && typeof parsed.words === 'object') {
                for (const key of Object.keys(parsed.words)) {
                    const count = Number(parsed.words[key]);
                    if (key && count > 0) { result.words[key] = count; }
                }
            }
            if (parsed.bigrams && typeof parsed.bigrams === 'object') {
                for (const key of Object.keys(parsed.bigrams)) {
                    const count = Number(parsed.bigrams[key]);
                    if (key && count > 0) { result.bigrams[key] = count; }
                }
            }
            if (typeof parsed.last === 'string') { result.last = parsed.last; }
        }
    } catch {
        // 文件损坏就当作没有学习记录，不阻塞键盘
    }
    return result;
}

/** 只保留次数最高的若干条，超出上限时按次数裁剪 */
function trim(map: Record<string, number>, keep: number): Record<string, number> {
    const keys = Object.keys(map);
    if (keys.length <= keep) { return map; }
    keys.sort((a, b) => map[b] - map[a]);
    const next: Record<string, number> = {};
    for (let i = 0; i < keep; i += 1) { next[keys[i]] = map[keys[i]]; }
    return next;
}

function normalize(): void {
    if (!data) { return; }
    if (Object.keys(data.words).length > MAX_WORDS) { data.words = trim(data.words, KEEP_WORDS); }
    if (Object.keys(data.bigrams).length > MAX_BIGRAMS) { data.bigrams = trim(data.bigrams, KEEP_BIGRAMS); }
}

export async function loadLearning(): Promise<void> {
    if (data) { return; }
    if (loading) { return loading; }
    loading = (async () => {
        try {
            const raw = await readText(STORE_FILE);
            data = parse(String(raw || ''));
        } catch {
            data = emptyData();
        }
    })();
    await loading;
    loading = null;
}

function scheduleSave(): void {
    dirty = true;
    if (saveTimer) { return; }
    saveTimer = setTimeout(() => {
        saveTimer = null;
        persist();
    }, SAVE_DELAY);
}

async function persist(): Promise<void> {
    if (!data || !dirty) { return; }
    dirty = false;
    normalize();
    try {
        await exec(`mkdir -p ${shellQuote(STORE_DIR)} 2>/dev/null; true`);
        await writeText(STORE_FILE, JSON.stringify(data));
    } catch {
        dirty = true;
    }
}

/** 上屏一个词：累加词频，并记录它和上一个词的相邻关系 */
export function recordCommit(word: string): void {
    const text = String(word || '');
    if (!text || text === ' ' || text === '\n') { return; }
    if (!data) { data = emptyData(); }
    data.words[text] = (data.words[text] || 0) + 1;
    const prev = data.last;
    if (prev && prev !== text) {
        const key = bigramKey(prev, text);
        data.bigrams[key] = (data.bigrams[key] || 0) + 1;
    }
    data.last = text;
    scheduleSave();
}

/** 词频加权：整词命中加得多，前缀（未打完）只做微调 */
function score(word: string, buffer: string): number {
    if (!data || !word || !buffer) { return 0; }
    const count = data.words[word] || 0;
    if (count <= 0) { return 0; }
    return word.length === buffer.length
        ? Math.min(EXACT_CAP, count * EXACT_FACTOR)
        : Math.min(PREFIX_CAP, count * PREFIX_FACTOR);
}

/**
 * 按学习结果重排候选：保留词库原有顺序作为基础分，词频只做加成。
 * 传入的 rank 越大越靠前（调用方用的是 100 - 序号）。
 */
export function rerank<T extends { word: string; rank: number }>(list: T[], buffer: string): T[] {
    if (!data || list.length < 2 || !buffer) { return list; }
    let changed = false;
    const scored = list.map((item, index) => {
        const bonus = score(item.word, buffer);
        if (bonus > 0) { changed = true; }
        return { item, index, rank: item.rank + bonus };
    });
    if (!changed) { return list; }
    scored.sort((a, b) => (b.rank - a.rank) || (a.index - b.index));
    return scored.map((entry) => entry.item);
}

/** 上一词之后的下一词候选（学习到的相邻词，取次数最高的几个） */
export function predictNext(limit = 5): string[] {
    if (!data) { return []; }
    const prev = data.last;
    if (!prev) { return []; }
    const prefix = `${prev}\u0001`;
    const hits: Array<{ word: string; count: number }> = [];
    for (const key of Object.keys(data.bigrams)) {
        if (key.indexOf(prefix) !== 0) { continue; }
        const word = key.slice(prefix.length);
        if (!word || word === prev) { continue; }
        hits.push({ word, count: data.bigrams[key] });
    }
    if (!hits.length) { return []; }
    hits.sort((a, b) => b.count - a.count);
    return hits.slice(0, limit).map((hit) => hit.word);
}

/** 最近一次上屏的词，用于判断是否可以给下一词候选 */
export function lastCommitted(): string {
    return data ? data.last : '';
}

export function learningStats(): { words: number; bigrams: number } {
    if (!data) { return { words: 0, bigrams: 0 }; }
    return {
        words: Object.keys(data.words).length,
        bigrams: Object.keys(data.bigrams).length,
    };
}

/** 清除全部学习记录 */
export async function clearLearning(): Promise<void> {
    data = emptyData();
    dirty = true;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    await persist();
}
