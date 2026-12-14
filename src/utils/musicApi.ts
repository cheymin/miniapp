// 音乐 API 客户端：上游 music.cheymin.top。
//
// 设备端没有浏览器 fetch，这里统一用 curl 取 JSON；音频字节交给 ffmpeg 直连，
// 不经过 JS，避免大文件占用内存。

import { exec, shellQuote } from './nativeShell';
import { loadSettings } from './settingsStore';

export interface Song {
    id: string;
    name: string;
    artist: string;
    album: string;
    pic: string;
    duration: number;
    source: 'netease' | 'gqh';
}

export type MusicSource = 'netease' | 'gqh';

function text(value: any): string {
    return typeof value === 'string' ? value : '';
}

function firstNumber(value: any): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function normalizePic(value: string): string {
    if (!value) { return ''; }
    return value.replace(/^http:\/\//i, 'https://');
}

function normalizeSong(raw: any, index: number): Song | null {
    if (!raw || typeof raw !== 'object') { return null; }
    const id = String(raw.id === undefined || raw.id === null ? '' : raw.id);
    if (!id) { return null; }

    let artist = text(raw.artist);
    if (!artist && Array.isArray(raw.artists)) {
        artist = raw.artists.map((item: any) => text(item && item.name)).filter(Boolean).join(' / ');
    }
    if (!artist && Array.isArray(raw.ar)) {
        artist = raw.ar.map((item: any) => text(item && item.name)).filter(Boolean).join(' / ');
    }

    const albumRaw = raw.album || raw.al;
    const album = typeof albumRaw === 'string'
        ? albumRaw
        : text(albumRaw && (albumRaw.name || albumRaw.title));

    let pic = text(raw.pic) || text(raw.cover) || text(raw.artwork);
    if (!pic && albumRaw && typeof albumRaw === 'object') {
        pic = text(albumRaw.picUrl) || text(albumRaw.pic);
    }

    let duration = firstNumber(raw.duration === undefined ? raw.dt : raw.duration);
    // 上游有的接口返回毫秒，有的返回秒
    if (duration > 1000) { duration = duration / 1000; }

    return {
        id,
        name: text(raw.name) || text(raw.title) || `歌曲 ${index + 1}`,
        artist,
        album,
        pic: normalizePic(pic),
        duration,
        source: 'netease',
    };
}

function extractSongs(payload: any): Song[] {
    if (!payload) { return []; }
    const candidates = [
        payload.list,
        payload.musicList,
        payload.songs,
        payload.result && payload.result.songs,
        payload.playlist && payload.playlist.tracks,
        payload.data,
    ];
    for (const list of candidates) {
        if (Array.isArray(list) && list.length) {
            return list
                .map((item: any, index: number) => normalizeSong(item, index))
                .filter((item: Song | null): item is Song => !!item);
        }
    }
    return [];
}

async function getJson(path: string): Promise<any> {
    const settings = await loadSettings();
    const base = (settings.apiBaseUrl || 'https://music.cheymin.top').replace(/\/+$/, '');
    const joiner = path.indexOf('?') >= 0 ? '&' : '?';
    const key = settings.apiKey ? `key=${encodeURIComponent(settings.apiKey)}` : '';
    const url = `${base}${path}${key ? joiner + key : ''}`;
    const raw = await exec(
        `curl -s -k -L --connect-timeout 10 --max-time 30 ` +
        `-H 'Accept: application/json' ${shellQuote(url)}`
    );
    const body = (raw || '').trim();
    if (!body) { return null; }
    try {
        return JSON.parse(body);
    } catch {
        return null;
    }
}

export async function searchSongs(keyword: string, source: MusicSource = 'netease'): Promise<Song[]> {
    if (source === 'gqh') { return searchGqh(keyword); }
    const payload = await getJson(`/api/netease/search?keywords=${encodeURIComponent(keyword)}&limit=30`);
    return extractSongs(payload);
}

/** 歌曲海搜索：id 形如 site:track，统一加 gqh_ 前缀方便后续解析。 */
async function searchGqh(keyword: string): Promise<Song[]> {
    const payload = await getJson(`/api/gqh?route=search&kw=${encodeURIComponent(keyword)}`);
    if (!payload) { return []; }
    const list = Array.isArray(payload)
        ? payload
        : (payload.list || payload.data || payload.songs || payload.result || []);
    if (!Array.isArray(list)) { return []; }

    const songs: Song[] = [];
    list.forEach((raw: any, index: number) => {
        if (!raw || typeof raw !== 'object') { return; }
        const rawId = String(raw.id === undefined || raw.id === null ? '' : raw.id);
        if (!rawId) { return; }
        let fullId = rawId;
        if (
            raw.site &&
            fullId.indexOf('gqh_') !== 0 &&
            fullId.indexOf(':') < 0
        ) {
            fullId = `${raw.site}:${fullId}`;
        }
        const id = fullId.indexOf('gqh_') === 0 ? fullId : `gqh_${fullId.replace(':', '_')}`;
        let duration = firstNumber(raw.duration === undefined ? raw.dt : raw.duration);
        if (duration > 1000) { duration = duration / 1000; }
        const cover = normalizePic(text(raw.cover) || text(raw.pic) || text(raw.albumPic));
        songs.push({
            id,
            name: text(raw.name) || text(raw.title) || `歌曲 ${index + 1}`,
            artist: text(raw.artist) || text(raw.singer) || '',
            album: text(raw.album) || text(raw.albumName) || '',
            pic: cover,
            duration,
            source: 'gqh',
        });
    });
    return songs;
}

export async function hotSongs(): Promise<Song[]> {
    // 网易云热歌榜
    let payload = await getJson('/api/netease?route=playlist&id=3778678');
    let songs = extractSongs(payload);
    if (songs.length) { return songs; }

    payload = await getJson('/api/netease?route=toplists');
    const playlists = payload && Array.isArray(payload.playlists) ? payload.playlists : [];
    if (playlists.length && playlists[0] && playlists[0].id) {
        payload = await getJson(`/api/netease?route=playlist&id=${encodeURIComponent(String(playlists[0].id))}`);
        songs = extractSongs(payload);
    }
    return songs;
}

export async function songStreamUrl(id: string): Promise<string> {
    const settings = await loadSettings();
    const base = (settings.apiBaseUrl || 'https://music.cheymin.top').replace(/\/+$/, '');
    const key = settings.apiKey ? `&key=${encodeURIComponent(settings.apiKey)}` : '';
    return `${base}/api/netease?route=url&id=${encodeURIComponent(id)}&level=exhigh${key}`;
}

/** 取可下载的音频直链：网易云直接返回解析地址，歌曲海先查 JSON。 */
export async function songDownloadUrl(song: Song): Promise<string> {
    if (song.source === 'gqh') {
        const match = /^gqh_(hai|bao|piw|xgb|ke)_(.+)$/.exec(song.id);
        if (!match) { throw new Error('歌曲海 ID 不合法'); }
        const payload = await getJson(
            `/api/gqh?route=url&site=${encodeURIComponent(match[1])}&id=${encodeURIComponent(match[2])}`
        );
        const url = payload && (payload.url || (payload.data && payload.data.url));
        if (!url) { throw new Error('音源解析失败，可能版权受限'); }
        return String(url).replace(/\\\//g, '/');
    }
    return songStreamUrl(song.id);
}

export async function songLyric(id: string): Promise<string> {
    const payload = await getJson(`/api/netease?route=lyric&id=${encodeURIComponent(id)}`);
    if (!payload) { return ''; }
    if (payload.lrc && typeof payload.lrc.lyric === 'string') { return payload.lrc.lyric; }
    if (typeof payload.lyric === 'string') { return payload.lyric; }
    return '';
}

export interface LyricLine {
    time: number;
    text: string;
}

/** 解析 LRC，返回按时间排序的歌词行。 */
export function parseLyric(raw: string): LyricLine[] {
    const lines: LyricLine[] = [];
    if (!raw) { return lines; }
    raw.split('\n').forEach((line) => {
        const trimmed = line.trim();
        if (!trimmed) { return; }
        const matches = trimmed.match(/\[\d{1,2}:\d{1,2}(?:\.\d{1,3})?\]/g);
        if (!matches || !matches.length) { return; }
        const content = trimmed.replace(/\[[^\]]*\]/g, '').trim();
        matches.forEach((tag) => {
            const m = /\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/.exec(tag);
            if (!m) { return; }
            const minutes = Number(m[1]) || 0;
            const seconds = Number(m[2]) || 0;
            const fraction = m[3] ? Number(`0.${m[3]}`) : 0;
            lines.push({ time: minutes * 60 + seconds + fraction, text: content });
        });
    });
    lines.sort((a, b) => a.time - b.time);
    return lines;
}
