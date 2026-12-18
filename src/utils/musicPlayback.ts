// 桌面播控与播放器页共享的播放状态/缓存/歌词工具。

import { exec, readText, shellQuote, statPath, writeText } from './nativeShell';
import { withTimeout } from './async';
import { parseLyric, songDownloadUrl, songLyric } from './musicApi';
import type { LyricLine, Song } from './musicApi';

export interface MusicState {
    song: Song | null;
    queue: Song[];
    queueIndex: number;
    playMode: 'order' | 'loop' | 'single';
    speed: number;
    localPath: string;
    url: string;
    position: number;
    duration: number;
    updatedAt: number;
}

export interface Playlist {
    id: string;
    name: string;
    songs: Song[];
}

const STATE_PATH = '/userdisk/.cheymin/music_state.json';
const PLAYLIST_PATH = '/userdisk/.cheymin/playlists.json';

export function defaultMusicState(): MusicState {
    return {
        song: null,
        queue: [],
        queueIndex: -1,
        playMode: 'order',
        speed: 1,
        localPath: '',
        url: '',
        position: 0,
        duration: 0,
        updatedAt: Date.now(),
    };
}

function normalizeSong(raw: any): Song | null {
    if (!raw || typeof raw !== 'object' || !raw.id) { return null; }
    return {
        id: String(raw.id),
        name: String(raw.name || '未知歌曲'),
        artist: String(raw.artist || ''),
        album: String(raw.album || ''),
        pic: String(raw.pic || ''),
        duration: Number(raw.duration) || 0,
        source: raw.source === 'gqh' ? 'gqh' : 'netease',
    };
}

export function normalizeMusicState(raw: any): MusicState {
    const value = raw && typeof raw === 'object' ? raw : {};
    const queue: Song[] = [];
    if (Array.isArray(value.queue)) {
        value.queue.forEach((item: any) => {
            const song = normalizeSong(item);
            if (song) { queue.push(song); }
        });
    }
    const song = normalizeSong(value.song);
    return {
        song,
        queue,
        queueIndex: Number.isFinite(Number(value.queueIndex)) ? Number(value.queueIndex) : -1,
        playMode: value.playMode === 'loop' || value.playMode === 'single' ? value.playMode : 'order',
        speed: Number(value.speed) > 0 ? Number(value.speed) : 1,
        localPath: typeof value.localPath === 'string' ? value.localPath : '',
        url: typeof value.url === 'string' ? value.url : '',
        position: Number(value.position) > 0 ? Number(value.position) : 0,
        duration: Number(value.duration) > 0 ? Number(value.duration) : 0,
        updatedAt: Number(value.updatedAt) || 0,
    };
}

export async function readMusicState(): Promise<MusicState> {
    try {
        const raw = await readText(STATE_PATH);
        if (!raw || raw.trim().charAt(0) !== '{') { return defaultMusicState(); }
        return normalizeMusicState(JSON.parse(raw));
    } catch {
        return defaultMusicState();
    }
}

export async function writeMusicState(state: MusicState): Promise<void> {
    try {
        const next = { ...state, updatedAt: Date.now() };
        await exec('mkdir -p /userdisk/.cheymin');
        await writeText(STATE_PATH, JSON.stringify(next));
    } catch {
        // 状态保存失败不影响播放
    }
}

export async function readPlaylists(): Promise<Playlist[]> {
    try {
        const raw = await readText(PLAYLIST_PATH);
        if (!raw || raw.trim().charAt(0) !== '[') { return []; }
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) { return []; }
        const list: Playlist[] = [];
        parsed.forEach((item: any, index: number) => {
            if (!item || typeof item !== 'object') { return; }
            const songs: Song[] = [];
            if (Array.isArray(item.songs)) {
                item.songs.forEach((s: any) => {
                    const song = normalizeSong(s);
                    if (song) { songs.push(song); }
                });
            }
            list.push({
                id: String(item.id || `pl-${index + 1}`),
                name: String(item.name || `歌单 ${index + 1}`),
                songs,
            });
        });
        return list;
    } catch {
        return [];
    }
}

export async function writePlaylists(playlists: Playlist[]): Promise<void> {
    try {
        await exec('mkdir -p /userdisk/.cheymin');
        await writeText(PLAYLIST_PATH, JSON.stringify(playlists));
    } catch {
        // 忽略保存失败
    }
}

export function detectAudioExt(url: string): string {
    const match = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(String(url || ''));
    if (!match) { return 'mp3'; }
    const ext = match[1].toLowerCase();
    return /^(mp3|flac|m4a|aac|wav|ogg|opus)$/.test(ext) ? ext : 'mp3';
}

export async function ensureLocalAudio(
    song: Song,
    existingUrl?: string,
    existingPath?: string
): Promise<{ url: string; localPath: string }> {
    if (existingPath) {
        try {
            const info = await statPath(existingPath);
            if (info && !info.dir && info.size > 0) {
                return { url: existingUrl || '', localPath: existingPath };
            }
        } catch {
            // 继续重新下载
        }
    }
    let url = existingUrl || '';
    if (!url) {
        url = await songDownloadUrl(song);
    }
    if (!url) { throw new Error('无法解析音频地址'); }
    const ext = detectAudioExt(url);
    const local = `/tmp/cheymin-music-play/current-${Date.now()}.${ext}`;
    await exec('mkdir -p /tmp/cheymin-music-play');
    const meta = await withTimeout(
        exec(
            `curl -s -k -L --connect-timeout 15 --max-time 180 ` +
            `-A 'Mozilla/5.0 (Linux; armv7l)' ` +
            `-o ${shellQuote(local)} -w '%{http_code} %{content_type}' ${shellQuote(url)}`
        ),
        190000,
        ''
    );
    const parts = String(meta || '').trim().split(/\s+/);
    const httpCode = Number(parts[0]) || 0;
    const contentType = (parts[1] || '').toLowerCase();
    const info = await statPath(local);
    if (!meta || httpCode >= 400 || !info || info.dir || info.size <= 0 ||
        contentType.indexOf('json') >= 0 || contentType.indexOf('html') >= 0) {
        await exec(`rm -f ${shellQuote(local)} 2>/dev/null; true`).catch(() => undefined);
        throw new Error('音频源返回异常，无法播放');
    }
    return { url, localPath: local };
}

export async function loadLyricsFor(song: Song | null): Promise<LyricLine[]> {
    if (!song || !song.id) { return []; }
    if (song.source === 'gqh') { return []; }
    try {
        const raw = await withTimeout(songLyric(song.id), 12000, '');
        return parseLyric(raw);
    } catch {
        return [];
    }
}

export function formatMs(ms: number): string {
    if (!Number.isFinite(ms) || ms <= 0) { return '00:00'; }
    const total = Math.floor(ms / 1000);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
