// 音频播放：curl 下载到本地 → ffmpeg 解码 → aplay 输出。
//
// 不用 ffmpeg 直连 HTTPS：设备 CA 库可能不全，curl -k 更稳；
// 下载后再播也让拖动进度条不必重新请求网络。
// 解码与播放分开两个后台进程，暂停用 SIGSTOP/SIGCONT，停止用 SIGKILL。

import { exec, shellQuote } from './nativeShell';

const DIR = '/tmp/cheymin-music';
const FIFO = `${DIR}/audio.fifo`;
const DEC_PID = `${DIR}/dec.pid`;
const SINK_PID = `${DIR}/sink.pid`;
const SONG_FILE = `${DIR}/song.bin`;

export interface AudioState {
    playing: boolean;
    paused: boolean;
    duration: number;
    alive: boolean;
}

let startedAt = 0;
let basePosition = 0;
let paused = false;
let playing = false;
let duration = 0;
let localPath = '';

function sh(command: string): Promise<string> {
    return exec(command).catch(() => '');
}

async function killPidFile(file: string, signal = 'KILL') {
    await sh(
        `if [ -f ${shellQuote(file)} ]; then ` +
        `kill -${signal} "$(cat ${shellQuote(file)})" 2>/dev/null; ` +
        `rm -f ${shellQuote(file)}; fi`
    );
}

export async function stopAudio() {
    await killPidFile(DEC_PID);
    await killPidFile(SINK_PID);
    playing = false;
    paused = false;
    startedAt = 0;
    basePosition = 0;
    duration = 0;
    localPath = '';
}

async function ensureTools(): Promise<void> {
    const raw = await sh('command -v ffmpeg; command -v aplay; command -v curl');
    if (raw.indexOf('ffmpeg') < 0) { throw new Error('设备缺少 ffmpeg'); }
    if (raw.indexOf('aplay') < 0) { throw new Error('设备缺少 aplay'); }
}

/**
 * 下载音频到本地。返回本地文件路径；上游返回 JSON（解析失败/版权受限）时抛错。
 */
export async function downloadAudio(url: string): Promise<string> {
    await ensureTools();
    await sh(`mkdir -p ${shellQuote(DIR)}`);
    const meta = await sh(
        `curl -s -k -L --connect-timeout 15 --max-time 180 ` +
        `-A 'Mozilla/5.0 (Linux; armv7l)' ` +
        `-o ${shellQuote(SONG_FILE)} -w '%{http_code} %{content_type}' ${shellQuote(url)}`
    );
    const text = (meta || '').trim();
    const parts = text.split(/\s+/);
    const status = Number(parts[0]) || 0;
    const contentType = (parts[1] || '').toLowerCase();
    const sizeRaw = await sh(`stat -c '%s' ${shellQuote(SONG_FILE)} 2>/dev/null`);
    const size = Number((sizeRaw || '').trim()) || 0;
    if (status >= 400 || size <= 0 || contentType.indexOf('json') >= 0 || contentType.indexOf('text/html') >= 0) {
        try { await sh(`rm -f ${shellQuote(SONG_FILE)}`); } catch { /* 忽略 */ }
        throw new Error('音源解析失败，可能版权受限或上游不可用');
    }
    localPath = SONG_FILE;
    return SONG_FILE;
}

async function startDecoder(positionSec: number) {
    const seek = Math.max(0, positionSec);
    await sh(`rm -f ${shellQuote(FIFO)} ${shellQuote(DEC_PID)} ${shellQuote(SINK_PID)}`);
    await sh(`mkfifo ${shellQuote(FIFO)}`);
    // 先起播放器，保证 FIFO 有读者
    await sh(
        `aplay -q -f S16_LE -c 2 -r 48000 < ${shellQuote(FIFO)} ` +
        `>/dev/null 2>&1 & echo $! > ${shellQuote(SINK_PID)}`
    );
    await sh(
        `ffmpeg -hide_banner -loglevel error -nostdin -ss ${seek.toFixed(2)} ` +
        `-i ${shellQuote(localPath)} -vn -ac 2 -ar 48000 -f s16le pipe:1 ` +
        `> ${shellQuote(FIFO)} 2>/dev/null & echo $! > ${shellQuote(DEC_PID)}`
    );
}

export async function playAudio(path: string, totalSeconds: number, startSec = 0) {
    await stopAudio();
    localPath = path;
    duration = Math.max(0, totalSeconds || 0);
    basePosition = Math.max(0, startSec);
    await startDecoder(basePosition);
    startedAt = Date.now();
    playing = true;
    paused = false;
}

export async function pauseAudio() {
    if (!playing || paused) { return; }
    basePosition = positionSeconds();
    await sh(
        `for f in ${shellQuote(DEC_PID)} ${shellQuote(SINK_PID)}; do ` +
        `[ -f "$f" ] && kill -STOP "$(cat "$f")" 2>/dev/null; done`
    );
    paused = true;
    playing = false;
}

export async function resumeAudio() {
    if (!paused) { return; }
    await sh(
        `for f in ${shellQuote(DEC_PID)} ${shellQuote(SINK_PID)}; do ` +
        `[ -f "$f" ] && kill -CONT "$(cat "$f")" 2>/dev/null; done`
    );
    startedAt = Date.now();
    paused = false;
    playing = true;
}

export async function seekAudio(seconds: number) {
    if (!localPath) { return; }
    const target = Math.max(0, Math.min(duration > 0 ? duration - 0.2 : seconds, seconds));
    const wasPlaying = playing && !paused;
    await killPidFile(DEC_PID);
    await killPidFile(SINK_PID);
    basePosition = target;
    await startDecoder(target);
    startedAt = Date.now();
    if (wasPlaying) {
        playing = true;
        paused = false;
    } else {
        await sh(
            `for f in ${shellQuote(DEC_PID)} ${shellQuote(SINK_PID)}; do ` +
            `[ -f "$f" ] && kill -STOP "$(cat "$f")" 2>/dev/null; done`
        );
        playing = false;
        paused = true;
    }
}

export function positionSeconds(): number {
    if (!playing) { return basePosition; }
    return basePosition + (Date.now() - startedAt) / 1000;
}

export function audioState(): AudioState {
    return { playing, paused, duration, alive: playing || paused };
}

export async function isDecoderAlive(): Promise<boolean> {
    if (!playing && !paused) { return false; }
    const raw = await sh(
        `if [ -f ${shellQuote(DEC_PID)} ]; then ` +
        `pid="$(cat ${shellQuote(DEC_PID)})"; ` +
        `if kill -0 "$pid" 2>/dev/null; then echo alive; else echo dead; fi; ` +
        'else echo dead; fi'
    );
    return (raw || '').trim() === 'alive';
}

export async function cleanupAudioCache() {
    await stopAudio();
    await sh(`rm -rf ${shellQuote(DIR)}`);
}
