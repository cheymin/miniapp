// 统一设置存储。
//
// 前端与原生快传服务共用同一个 JSON 文件，网页端改完 API Key 后，
// 回到应用重新读取即可生效（页面 onShow / 进入设置时调用 loadSettings(true)）。

import { exec, readText, shellQuote, writeText } from './nativeShell';

export interface AppSettings {
    // 图库 / 图片查看器的默认目录
    galleryDir: string;
    // 图片查看器顶部工具条自动隐藏时间（毫秒），0 表示永久隐藏
    viewerBarHideMs: number;
    // 是否允许左右滑动切换图片
    viewerSwipe: boolean;
    // 文件快传监听端口与共享目录
    transferPort: number;
    transferRoot: string;
    // 文件快传网页端是否允许上传文件夹
    transferAllowFolder: boolean;
    // WebUI 监听端口
    webuiPort: number;
    // 网页设置里可修改的字段
    apiKey: string;
    apiBaseUrl: string;
    apiModel: string;
    // 输入法：system = 系统键盘，builtin = 自带键盘
    keyboardMode: 'system' | 'builtin';
    // 音乐默认音源与下载目录
    musicSource: 'netease' | 'gqh';
    musicDownloadDir: string;
    // 桌面背景图片路径（空字符串表示使用默认深色背景）
    desktopBackground: string;
}

const SETTINGS_DIR = '/userdisk/.cheymin';
const SETTINGS_PATH = `${SETTINGS_DIR}/settings.json`;

export const DEFAULT_SETTINGS: AppSettings = {
    galleryDir: '/userdisk',
    viewerBarHideMs: 2000,
    viewerSwipe: true,
    transferPort: 8080,
    transferRoot: '/userdisk/FastShare',
    transferAllowFolder: true,
    webuiPort: 7890,
    apiKey: '',
    apiBaseUrl: 'https://music.cheymin.top',
    apiModel: 'netease',
    keyboardMode: 'system',
    musicSource: 'netease',
    musicDownloadDir: '/userdisk/Music',
    desktopBackground: '',
};

let cache: AppSettings | null = null;

function normalize(raw: any): AppSettings {
    const value = raw && typeof raw === 'object' ? raw : {};
    const numberOr = (input: any, fallback: number) => {
        const parsed = Number(input);
        return Number.isFinite(parsed) ? parsed : fallback;
    };
    const textOr = (input: any, fallback: string) => {
        return typeof input === 'string' && input.trim() ? input.trim() : fallback;
    };
    const hideMs = numberOr(value.viewerBarHideMs, DEFAULT_SETTINGS.viewerBarHideMs);
    return {
        galleryDir: textOr(value.galleryDir, DEFAULT_SETTINGS.galleryDir),
        viewerBarHideMs: hideMs > 0 ? Math.round(hideMs) : 0,
        viewerSwipe: value.viewerSwipe === undefined ? DEFAULT_SETTINGS.viewerSwipe : !!value.viewerSwipe,
        transferPort: Math.min(65535, Math.max(1024, Math.round(numberOr(value.transferPort, DEFAULT_SETTINGS.transferPort)))),
        transferRoot: textOr(value.transferRoot, DEFAULT_SETTINGS.transferRoot),
        transferAllowFolder: value.transferAllowFolder === undefined ? DEFAULT_SETTINGS.transferAllowFolder : !!value.transferAllowFolder,
        webuiPort: Math.min(65535, Math.max(1024, Math.round(numberOr(value.webuiPort, DEFAULT_SETTINGS.webuiPort)))),
        apiKey: typeof value.apiKey === 'string' ? value.apiKey : '',
        apiBaseUrl: textOr(value.apiBaseUrl, DEFAULT_SETTINGS.apiBaseUrl).replace(/\/+$/, ''),
        apiModel: textOr(value.apiModel, DEFAULT_SETTINGS.apiModel),
        keyboardMode: value.keyboardMode === 'builtin' ? 'builtin' : 'system',
        musicSource: value.musicSource === 'gqh' ? 'gqh' : 'netease',
        musicDownloadDir: textOr(value.musicDownloadDir, DEFAULT_SETTINGS.musicDownloadDir),
        desktopBackground: typeof value.desktopBackground === 'string' ? value.desktopBackground.trim() : '',
    };
}

export async function loadSettings(force = false): Promise<AppSettings> {
    if (cache && !force) { return cache; }
    try {
        const raw = await readText(SETTINGS_PATH);
        const parsed = raw && raw.trim().charAt(0) === '{' ? JSON.parse(raw) : {};
        cache = normalize(parsed);
    } catch {
        cache = { ...DEFAULT_SETTINGS };
    }
    return cache;
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const current = await loadSettings();
    const next = normalize({ ...current, ...patch });
    await exec(`mkdir -p ${shellQuote(SETTINGS_DIR)}`);
    await writeText(SETTINGS_PATH, JSON.stringify(next));
    cache = next;
    return next;
}

export function invalidateSettings() {
    cache = null;
}

export function settingsPath(): string {
    return SETTINGS_PATH;
}
