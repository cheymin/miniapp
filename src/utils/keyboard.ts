// 自带键盘会话（跨页面）。
//
// 本框架的页面是独立 JS 包（single-js-bundle=false），模块变量不共享。
// 因此参数通过 navTo options 传递，结果写入 /tmp 下的 JSON 文件，调用方轮询取回。

import { loadSettings } from './settingsStore';
import { readText, remove, writeText } from './nativeShell';

export interface KeyboardResult {
    confirmed: boolean;
    text: string;
}

const RESULT_PATH = '/tmp/cheymin-keyboard-result.json';
const WAIT_TIMEOUT = 120000;
const POLL_INTERVAL = 350;

let seq = 0;

function newId(): string {
    seq += 1;
    return `${Date.now()}_${seq}`;
}

function parseJson(raw: string): any {
    if (!raw) { return null; }
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function waitForResult(id: string): Promise<KeyboardResult> {
    return new Promise((resolve) => {
        const started = Date.now();
        let busy = false;
        const timer = setInterval(() => {
            if (Date.now() - started > WAIT_TIMEOUT) {
                clearInterval(timer);
                resolve({ confirmed: false, text: '' });
                return;
            }
            if (busy) { return; }
            busy = true;
            readText(RESULT_PATH).then((raw) => {
                busy = false;
                const data = parseJson(raw);
                if (!data || data.id !== id) { return; }
                clearInterval(timer);
                remove(RESULT_PATH).catch(() => undefined);
                resolve({
                    confirmed: data.confirmed === true,
                    text: data.confirmed === true ? String(data.text || '') : '',
                });
            }).catch(() => {
                busy = false;
            });
        }, POLL_INTERVAL) as unknown as number;
    });
}

export function openBuiltinKeyboard(options: {
    value?: string;
    placeholder?: string;
    maxlength?: number;
} = {}): Promise<KeyboardResult> {
    const id = newId();
    const payload = {
        id,
        value: options.value || '',
        placeholder: options.placeholder || '请输入',
        maxlength: options.maxlength && options.maxlength > 0 ? options.maxlength : 2048,
    };

    const launch = () => {
        try {
            $falcon.navTo('keyboard', payload);
        } catch {
            return Promise.resolve<KeyboardResult>({ confirmed: false, text: '' });
        }
        return waitForResult(id);
    };

    return remove(RESULT_PATH).catch(() => undefined).then(launch);
}

export async function submitKeyboardResult(id: string, result: KeyboardResult) {
    if (!id) { return; }
    await writeText(RESULT_PATH, JSON.stringify({
        id,
        confirmed: result.confirmed === true,
        text: result.confirmed === true ? result.text : '',
    })).catch(() => undefined);
}

export async function useBuiltinKeyboard(): Promise<boolean> {
    const settings = await loadSettings(true);
    return settings.keyboardMode === 'builtin';
}
