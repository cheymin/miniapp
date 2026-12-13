// 设备屏幕信息。
//
// A 系列词典笔的分辨率并不统一（A6P 为 560x170），页面不再写死尺寸，
// 启动时从 framebuffer 读取一次，读不到就回退到 A6P 的默认值。
// 布局全部使用真实像素，和 Falcon 的 px 单位一致。

import { exec } from './nativeShell';

export interface ScreenSize {
    width: number;
    height: number;
}

const DEFAULT_SCREEN: ScreenSize = { width: 560, height: 170 };
const MIN_WIDTH = 240;
const MIN_HEIGHT = 120;

let cached: ScreenSize | null = null;
let pending: Promise<ScreenSize> | null = null;

function parseSize(raw: string): ScreenSize | null {
    if (!raw) { return null; }
    // 兼容 "560,170"、"560x170"、"U:560x170p-60" 这几种输出
    const match = /(\d{3,4})\s*[x,:]\s*(\d{3,4})/i.exec(raw);
    if (!match) { return null; }
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!Number.isFinite(width) || !Number.isFinite(height)) { return null; }
    if (width < MIN_WIDTH || height < MIN_HEIGHT) { return null; }
    return { width, height };
}

/** 同步拿到当前已知的屏幕尺寸（未探测完成时返回 A6P 默认值）。 */
export function getCachedScreenSize(): ScreenSize {
    return cached || DEFAULT_SCREEN;
}

/** 异步探测一次屏幕尺寸，结果会缓存。 */
export async function getScreenSize(): Promise<ScreenSize> {
    if (cached) { return cached; }
    if (pending) { return pending; }

    pending = (async () => {
        const commands = [
            'cat /sys/class/graphics/fb0/virtual_size 2>/dev/null',
            'cat /sys/class/graphics/fb0/mode 2>/dev/null',
            'fbset -i 2>/dev/null | head -n 16',
        ];
        for (const command of commands) {
            try {
                const out = await exec(command);
                const size = parseSize(out || '');
                if (size) {
                    cached = size;
                    return size;
                }
            } catch {
                // 单条命令失败不影响后续探测
            }
        }
        cached = DEFAULT_SCREEN;
        return cached;
    })();

    return pending;
}
