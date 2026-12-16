// 音乐 API 客户端：对齐 cheymin/music2 安卓端最新解析方式。
//
// 网易云：后端 /api/netease/search + route=url（json=1），失败再走 Meting / outer 兜底。
// 歌曲海：客户端直连 gequhai.com（Cookie 预热 + play_id 换直链），失败改用酷我接口兜底。
// 所有网络请求都带 curl 超时，避免上游异常时卡住页面。

import { exec, shellQuote } from './nativeShell';
import { loadSettings } from './settingsStore';
import { sleep } from './async';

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

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const GQH_COOKIE = '/tmp/cheymin-gqh-cookie.txt';
const URL_CACHE_TTL = 8 * 60 * 1000;

const urlCache: Record<string, { url: string; at: number }> = Object.create(null);

function text(value: any): string {
    return typeof value === 'string' ? value : '';
}

function firstNumber(value: any): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function normalizePic(value: string): string {
    if (!value) { return ''; }
    return value.replace(/^http:\/\//i, 'https://').replace(/\\\//g, '/');
}

function normalizeUrl(value: string): string {
    const url = String(value || '').replace(/\\\//g, '/').trim();
    if (!url) { return ''; }
    if (url.indexOf('//') === 0) { return `https:${url}`; }
    return url.replace(/^http:\/\//i, 'https://');
}

function decodeEntities(value: string): string {
    return String(value || '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

function parseJson(raw: string): any {
    const body = String(raw || '').trim();
    if (!body) { return null; }
    try {
        return JSON.parse(body);
    } catch {
        return null;
    }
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
    if (!pic && Array.isArray(raw.ar) && raw.ar.length && raw.ar[0]) {
        pic = text(raw.ar[0].img1v1Url) || text(raw.ar[0].imgUrl);
    }

    let duration = firstNumber(raw.duration === undefined ? raw.dt : raw.duration);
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

async function apiBase(): Promise<string> {
    const settings = await loadSettings();
    return (settings.apiBaseUrl || 'https://music.cheymin.top').replace(/\/+$/, '');
}

async function getJson(path: string, timeoutSec = 22): Promise<any> {
    const settings = await loadSettings();
    const base = (settings.apiBaseUrl || 'https://music.cheymin.top').replace(/\/+$/, '');
    const joiner = path.indexOf('?') >= 0 ? '&' : '?';
    const key = settings.apiKey ? `key=${encodeURIComponent(settings.apiKey)}` : '';
    const url = `${base}${path}${key ? joiner + key : ''}`;
    const raw = await exec(
        `curl -s -k -L --connect-timeout 8 --max-time ${timeoutSec} ` +
        `-H 'Accept: application/json' ${shellQuote(url)}`
    );
    return parseJson(raw);
}

// ---------------- 网易云 ----------------

export async function searchNetease(keyword: string): Promise<Song[]> {
    const payload = await getJson(`/api/netease/search?keywords=${encodeURIComponent(keyword)}&limit=40`);
    return extractSongs(payload);
}

async function resolveNeteaseUrl(id: string): Promise<string> {
    // 1. 新后端显式 json=1：data[0].url
    try {
        const payload = await getJson(`/api/netease?route=url&id=${encodeURIComponent(id)}&level=exhigh&json=1`);
        const direct = extractAudioUrl(payload);
        if (direct) { return normalizeUrl(direct); }
    } catch {
        // 继续尝试下一个源
    }
    // 2. 原生路由 song/url/v1
    try {
        const payload = await getJson(`/api/netease/song/url/v1?id=${encodeURIComponent(id)}&level=exhigh`);
        const direct = extractAudioUrl(payload);
        if (direct) { return normalizeUrl(direct); }
    } catch {
        // 继续
    }
    // 3. Meting 兜底（302 到 CDN，下载 curl -L 会跟随）
    return `https://api.qijieya.cn/meting/?server=netease&type=url&id=${encodeURIComponent(id)}`;
}

function extractAudioUrl(payload: any): string {
    if (!payload) { return ''; }
    if (typeof payload.url === 'string' && payload.url && payload.url !== 'null') { return payload.url; }
    const list = Array.isArray(payload.data) ? payload.data : (payload.data && typeof payload.data === 'object' ? [payload.data] : []);
    for (const item of list) {
        const url = item && (item.url || item.proxyUrl);
        if (typeof url === 'string' && url && url !== 'null') { return url; }
    }
    if (Array.isArray(payload) && payload.length) { return extractAudioUrl(payload[0]); }
    return '';
}

// ---------------- 歌曲海 / 酷我兜底 ----------------

function isRealGqhPage(html: string): boolean {
    if (!html || html.length < 500) { return false; }
    // 风控壳只有几十字节：<div></div><script>window.location.href=...</script>
    // 正常页面正文里也可能出现 window.location.href（搜索脚本），不能用包含关系判断
    return !/<div><\/div>\s*<script>\s*window\.location\.href/.test(html);
}

async function fetchGqhHtml(url: string, maxTries = 4): Promise<string> {
    for (let attempt = 0; attempt < maxTries; attempt += 1) {
        const raw = await exec(
            `curl -s -k -L --connect-timeout 8 --max-time 18 ` +
            `-c ${shellQuote(GQH_COOKIE)} -b ${shellQuote(GQH_COOKIE)} ` +
            `-A ${shellQuote(UA)} ` +
            `-H 'Referer: https://www.gequhai.com/' ` +
            `-H 'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' ` +
            shellQuote(url)
        );
        if (isRealGqhPage(raw || '')) { return raw; }
        await sleep(400);
    }
    return '';
}

async function searchGequhaiDirect(keyword: string): Promise<Song[]> {
    const html = await fetchGqhHtml(`https://www.gequhai.com/search?s=${encodeURIComponent(keyword)}`);
    if (!html) { return []; }
    const pattern = /<a href="\/play\/(\d+)"[^>]*>\s*([^<]+?)\s*<\/a>\s*<\/td>\s*<td[^>]*>\s*([^<]*)<\/td>/g;
    const songs: Song[] = [];
    const seen: Record<string, boolean> = Object.create(null);
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html)) !== null && songs.length < 40) {
        const playId = match[1];
        if (seen[playId]) { continue; }
        seen[playId] = true;
        const name = decodeEntities(match[2]);
        if (!name) { continue; }
        songs.push({
            id: `gh_${playId}`,
            name,
            artist: decodeEntities(match[3]),
            album: '',
            pic: '',
            duration: 0,
            source: 'gqh',
        });
    }
    return songs;
}

async function searchGqhBackend(keyword: string): Promise<Song[]> {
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
        if (raw.site && fullId.indexOf('gqh_') !== 0 && fullId.indexOf(':') < 0) {
            fullId = `${raw.site}:${fullId}`;
        }
        const id = fullId.indexOf('gqh_') === 0 ? fullId : `gqh_${fullId.replace(':', '_')}`;
        let duration = firstNumber(raw.duration === undefined ? raw.dt : raw.duration);
        if (duration > 1000) { duration = duration / 1000; }
        songs.push({
            id,
            name: text(raw.name) || text(raw.title) || `歌曲 ${index + 1}`,
            artist: text(raw.artist) || text(raw.singer) || '',
            album: text(raw.album) || text(raw.albumName) || '',
            pic: normalizePic(text(raw.cover) || text(raw.pic) || text(raw.albumPic)),
            duration,
            source: 'gqh',
        });
    });
    return songs;
}

async function searchGqh(keyword: string): Promise<Song[]> {
    // 新版安卓客户端优先直连歌曲海，受限时再回落后端代理
    const direct = await searchGequhaiDirect(keyword).catch(() => [] as Song[]);
    if (direct.length) { return direct; }
    return searchGqhBackend(keyword).catch(() => [] as Song[]);
}

async function postGqhMusic(playUrl: string, playId: string, type: string): Promise<string> {
    const body = `id=${encodeURIComponent(playId)}&type=${encodeURIComponent(type || '0')}`;
    const raw = await exec(
        `curl -s -k --connect-timeout 8 --max-time 18 ` +
        `-c ${shellQuote(GQH_COOKIE)} -b ${shellQuote(GQH_COOKIE)} ` +
        `-A ${shellQuote(UA)} ` +
        `-H ${shellQuote(`Referer: ${playUrl}`)} ` +
        `-H 'Origin: https://www.gequhai.com' ` +
        `-H 'X-Requested-With: http' ` +
        `-H 'X-Custom-Header: Key' ` +
        `-H 'Content-Type: application/x-www-form-urlencoded' ` +
        `--data ${shellQuote(body)} ` +
        `'https://www.gequhai.com/api/music'`
    );
    const payload = parseJson(raw);
    if (!payload || Number(payload.code) !== 200) { return ''; }
    const data = payload.data || {};
    return normalizeUrl(text(data.url));
}

async function resolveGequhaiDirect(playId: string): Promise<string> {
    const playUrl = `https://www.gequhai.com/play/${playId}`;
    const html = await fetchGqhHtml(playUrl);
    if (!html) { return ''; }
    const pidMatch = /window\.play_id\s*=\s*['"]([^'"]+)/.exec(html);
    if (!pidMatch) { return ''; }
    const typeMatch = /window\.mp3_type\s*=\s*'?([^';\s<]+)/.exec(html);
    const pid = pidMatch[1];
    const type = typeMatch ? typeMatch[1] : '0';

    let url = await postGqhMusic(playUrl, pid, type);
    if (url) { return url; }

    // 会话过期：重新预热播放页后再换一次
    await exec(`rm -f ${shellQuote(GQH_COOKIE)}`).catch(() => undefined);
    const retryHtml = await fetchGqhHtml(playUrl);
    if (!retryHtml) { return ''; }
    const retryPid = /window\.play_id\s*=\s*['"]([^'"]+)/.exec(retryHtml);
    if (!retryPid) { return ''; }
    const retryType = /window\.mp3_type\s*=\s*['"]?([^'";\s<]+)/.exec(retryHtml);
    url = await postGqhMusic(playUrl, retryPid[1], retryType ? retryType[1] : type);
    return url;
}

async function resolveGqhBackend(site: string, id: string): Promise<string> {
    const payload = await getJson(`/api/gqh?route=url&site=${encodeURIComponent(site)}&id=${encodeURIComponent(id)}`);
    const url = payload && (payload.url || (payload.data && payload.data.url));
    if (!url) { return ''; }
    return normalizeUrl(String(url));
}

function normName(value: string): string {
    return decodeEntities(value)
        .toLowerCase()
        .replace(/[\(（\[【].*?[\)）\]】]/g, '')
        .replace(/[\s·,，.。!！?？'"’“”&\-—_]/g, '');
}

function matchScore(wantName: string, wantArtist: string, name: string, artist: string): number {
    const a = normName(wantName);
    const b = normName(name);
    if (!a || !b) { return 0; }
    let score: number;
    if (a === b) { score = 100; }
    else if (b.indexOf(a) >= 0 || a.indexOf(b) >= 0) { score = 45; }
    else { return 0; }
    const wa = normName(wantArtist);
    const wb = normName(artist);
    if (wa && wb && (wb.indexOf(wa) >= 0 || wa.indexOf(wb) >= 0)) { score += 40; }
    return score;
}

async function kuwoDirect(rid: string): Promise<string> {
    if (!/^\d{1,12}$/.test(rid)) { return ''; }
    for (const br of ['320kmp3', '128kmp3']) {
        const raw = await exec(
            `curl -s -k -L --connect-timeout 6 --max-time 12 ` +
            `-A ${shellQuote(UA)} ` +
            shellQuote(`https://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_${rid}&br=${br}`)
        );
        const match = /https?:\/\/[^\s"'<>]+/.exec(raw || '');
        if (match) { return normalizeUrl(match[0]); }
    }
    return '';
}

async function kuwoFallback(song: Song): Promise<string> {
    const keyword = `${song.name}${song.artist ? ' ' + song.artist : ''}`;
    const raw = await exec(
        `curl -s -k -L --connect-timeout 6 --max-time 12 ` +
        `-A ${shellQuote(UA)} ` +
        shellQuote(`https://search.kuwo.cn/r.s?all=${encodeURIComponent(keyword)}&ft=music&itemset=web_2013&client=kt&pn=0&rn=20&rformat=json&encoding=utf8`)
    );
    if (!raw) { return ''; }
    const normalized = raw.replace(/'/g, '"');
    const payload = parseJson(normalized);
    const list = payload && Array.isArray(payload.abslist) ? payload.abslist : [];
    let bestId = '';
    let bestScore = -1;
    list.forEach((item: any) => {
        if (!item) { return; }
        const name = decodeEntities(item.SONGNAME || item.NAME || '');
        const artist = decodeEntities(item.ARTIST || '').replace(/\\{1,2}u0026/g, '&');
        const duration = firstNumber(item.DURATION);
        if (duration > 0 && duration < 60) { return; }
        const score = matchScore(song.name, song.artist, name, artist);
        if (score > bestScore) {
            bestScore = score;
            bestId = String(item.MUSICRID || '').replace(/^MUSIC_/i, '');
        }
    });
    if (bestScore < 60 || !bestId) { return ''; }
    return kuwoDirect(bestId);
}

// ---------------- 对外方法 ----------------

export async function searchSongs(keyword: string, source: MusicSource = 'netease'): Promise<Song[]> {
    if (source === 'gqh') { return searchGqh(keyword); }
    return searchNetease(keyword);
}

export async function hotSongs(): Promise<Song[]> {
    // 网易云热歌榜（后端兼容 route=playlist 写法）
    let songs = extractSongs(await getJson('/api/netease?route=playlist&id=3778678'));
    if (songs.length) { return songs; }

    const toplists = await getJson('/api/netease?route=toplists');
    const playlists = toplists && Array.isArray(toplists.playlists) ? toplists.playlists : [];
    if (playlists.length && playlists[0] && playlists[0].id) {
        const list = await getJson(`/api/netease?route=playlist&id=${encodeURIComponent(String(playlists[0].id))}`);
        songs = extractSongs(list);
    }
    return songs;
}

/** 取可下载的音频直链（带内存缓存）。 */
export async function songDownloadUrl(song: Song): Promise<string> {
    const cached = urlCache[song.id];
    if (cached && Date.now() - cached.at < URL_CACHE_TTL) { return cached.url; }

    let url = '';
    if (song.source === 'gqh') {
        if (song.id.indexOf('gh_') === 0) {
            const playId = song.id.slice(3);
            url = await resolveGequhaiDirect(playId).catch(() => '');
            if (!url) { url = await kuwoFallback(song).catch(() => ''); }
            if (!url) { url = await resolveGqhBackend('hai', playId).catch(() => ''); }
        } else {
            const match = /^gqh_([a-z0-9]+)_(.+)$/i.exec(song.id);
            if (!match) { throw new Error('歌曲海 ID 不合法'); }
            const site = match[1];
            const gid = match[2];
            url = await resolveGqhBackend(site, gid).catch(() => '');
            if (!url && site === 'hai') { url = await resolveGequhaiDirect(gid).catch(() => ''); }
            if (!url) { url = await kuwoFallback(song).catch(() => ''); }
        }
    } else {
        url = await resolveNeteaseUrl(song.id).catch(() => '');
    }

    if (!url) {
        throw new Error('音源解析失败，可能版权受限或上游不可用');
    }
    urlCache[song.id] = { url, at: Date.now() };
    return url;
}

export async function songLyric(id: string): Promise<string> {
    const payload = await getJson(`/api/netease?route=lyric&id=${encodeURIComponent(id)}`);
    if (!payload) { return ''; }
    if (payload.lrc && typeof payload.lrc.lyric === 'string') { return payload.lrc.lyric; }
    if (typeof payload.lyric === 'string') { return payload.lyric; }
    return '';
}

// 保留旧导出，避免其它页面引用失效
export async function songStreamUrl(id: string): Promise<string> {
    const base = await apiBase();
    return `${base}/api/netease?route=url&id=${encodeURIComponent(id)}&level=exhigh`;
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
