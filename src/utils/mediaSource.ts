// 媒体地址解析。
//
// 支持三类输入：
//   1. 本地路径（/userdisk/...）
//   2. 直链（http(s)://...mp4 / m3u8 / flv）
//   3. B 站页面或 BV 号（走 web 接口取 playurl，和笔上哔哩同一条链路）
//
// B 站取流尽量使用免 wbi 的接口；拿不到 DASH 时退回 durl（音视频合一的 mp4），
// 保证在只有 AVC 软解能力的设备上也能播。

export interface ResolvedMedia {
    videoUrl: string;
    audioUrl: string;
    durationMs: number;
    title: string;
    source: 'local' | 'direct' | 'bilibili';
}

const UA = 'Mozilla/5.0 (X11; Linux armv7l) AppleWebKit/537.36';
const BILI_HEADERS = {
    Referer: 'https://www.bilibili.com',
    'User-Agent': UA,
};
const DIRECT_MEDIA_RE = /\.(mp4|m3u8|flv|mkv|mov|webm|avi|ts)(\?|#|$)/i;

function isBilibili(input: string): boolean {
    return /bilibili\.com|b23\.tv/i.test(input) || /BV[0-9A-Za-z]{10}/.test(input);
}

function pickBvid(input: string): string {
    const match = /BV[0-9A-Za-z]{10}/.exec(input);
    return match ? match[0] : '';
}

function pickAid(input: string): string {
    const match = /\/av(\d+)/i.exec(input) || /\bav(\d+)\b/i.exec(input);
    return match ? match[1] : '';
}

async function requestJson(url: string): Promise<any> {
    const response = await $falcon.jsapi.http.request({
        url,
        method: 'GET',
        headers: BILI_HEADERS,
        timeout: 15000,
    });
    let data: any = response && response.data;
    if (typeof data === 'string') {
        try {
            data = JSON.parse(data);
        } catch {
            throw new Error('B站接口返回了非 JSON 数据');
        }
    }
    if (!data || data.code !== 0) {
        throw new Error((data && (data.message || data.msg)) || 'B站接口请求失败');
    }
    return data.data || data.result || {};
}

function pickDash(play: any): { video: string; audio: string } {
    const dash = play && play.dash;
    if (!dash || !Array.isArray(dash.video) || !dash.video.length) {
        return { video: '', audio: '' };
    }

    // 设备只有 AVC 软解，优先 codecid=7；再按分辨率和带宽取一个能跑动的
    const avc = dash.video.filter((item: any) => Number(item.codecid) === 7);
    const candidates = (avc.length ? avc : dash.video).slice();
    candidates.sort((a: any, b: any) => {
        const heightA = Number(a.height) || 0;
        const heightB = Number(b.height) || 0;
        if (heightA !== heightB) { return heightA - heightB; }
        return (Number(a.bandwidth) || 0) - (Number(b.bandwidth) || 0);
    });
    const video = candidates.find((item: any) => (Number(item.height) || 0) >= 360) || candidates[0];

    let audioUrl = '';
    if (Array.isArray(dash.audio) && dash.audio.length) {
        const audios = dash.audio.slice().sort(
            (a: any, b: any) => (Number(a.bandwidth) || 0) - (Number(b.bandwidth) || 0)
        );
        audioUrl = audios[0].baseUrl || audios[0].base_url || '';
    }

    return {
        video: video.baseUrl || video.base_url || '',
        audio: audioUrl,
    };
}

async function resolveBilibili(input: string): Promise<ResolvedMedia> {
    const bvid = pickBvid(input);
    const aid = pickAid(input);
    if (!bvid && !aid) {
        throw new Error('没有识别到 BV 号或 av 号');
    }

    const viewUrl = bvid
        ? `https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`
        : `https://api.bilibili.com/x/web-interface/view?aid=${aid}`;
    const view = await requestJson(viewUrl);
    const cid = view.cid || (Array.isArray(view.pages) && view.pages[0] && view.pages[0].cid);
    if (!cid) { throw new Error('视频信息里没有 cid'); }

    const title = (view.title || 'Bilibili').trim();
    const durationMs = Math.round((Number(view.duration) || 0) * 1000);

    const query = `${bvid ? `bvid=${bvid}` : `avid=${aid}`}&cid=${cid}`;
    const attempts = [
        `https://api.bilibili.com/x/player/playurl?${query}&fnval=4048&fnver=0&fourk=1`,
        `https://api.bilibili.com/x/player/playurl?${query}&fnval=16&fnver=0&fourk=1&platform=html5&high_quality=1`,
        `https://api.bilibili.com/x/player/playurl?${query}&fnval=0&platform=html5&high_quality=1`,
    ];

    let play: any = null;
    let lastError: any = null;
    for (const url of attempts) {
        try {
            play = await requestJson(url);
            if (play) { break; }
        } catch (e) {
            lastError = e;
        }
    }
    if (!play) {
        throw lastError || new Error('取播放地址失败');
    }

    const dashUrls = pickDash(play);
    if (dashUrls.video) {
        return {
            videoUrl: dashUrls.video,
            audioUrl: dashUrls.audio || dashUrls.video,
            durationMs,
            title,
            source: 'bilibili',
        };
    }

    const durl = Array.isArray(play.durl) && play.durl[0] ? play.durl[0] : null;
    const muxed = durl && (durl.url || (Array.isArray(durl.backup_url) && durl.backup_url[0]));
    if (muxed) {
        return {
            videoUrl: muxed,
            audioUrl: muxed,
            durationMs: Math.round((Number(durl.length) || 0)) || durationMs,
            title,
            source: 'bilibili',
        };
    }

    throw new Error('接口没有返回可播放的地址');
}

export async function resolveMedia(input: string): Promise<ResolvedMedia> {
    const value = (input || '').trim();
    if (!value) { throw new Error('请输入视频路径或链接'); }

    if (isBilibili(value)) {
        return resolveBilibili(value);
    }

    if (/^https?:\/\//i.test(value)) {
        return {
            videoUrl: value,
            audioUrl: value,
            durationMs: 0,
            title: value.split('/').pop() || value,
            source: 'direct',
        };
    }

    if (DIRECT_MEDIA_RE.test(value) || value.startsWith('/')) {
        return {
            videoUrl: value,
            audioUrl: value,
            durationMs: 0,
            title: value.split('/').pop() || value,
            source: 'local',
        };
    }

    throw new Error('不支持的视频地址');
}
