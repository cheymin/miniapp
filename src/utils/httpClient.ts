// 通用 HTTP 客户端：基于设备自带 curl，支持 JSON 请求与响应解析。
// 请求体写入临时文件后通过 --data-binary 发送，避免中文和引号被 shell 转义破坏。

import { exec, readText, shellQuote, writeText } from './nativeShell';
import { withTimeout } from './async';

export interface HttpResponse {
    status: number;
    ok: boolean;
    body: string;
    json: any;
}

export interface HttpRequestOptions {
    method?: string;
    headers?: Record<string, string>;
    body?: any;
    timeoutSec?: number;
    connectTimeoutSec?: number;
}

let seq = 0;

function parseJsonSafe(raw: string): any {
    const text = String(raw || '').trim();
    if (!text) { return null; }
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

export async function httpRequest(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse> {
    const target = String(url || '').trim();
    if (!target) { throw new Error('请求地址为空'); }
    const method = String(options.method || (options.body !== undefined ? 'POST' : 'GET')).toUpperCase();
    const timeout = options.timeoutSec && options.timeoutSec > 0 ? options.timeoutSec : 30;
    const connect = options.connectTimeoutSec && options.connectTimeoutSec > 0 ? options.connectTimeoutSec : 8;
    const stamp = `${Date.now()}_${++seq}`;
    const bodyPath = `/tmp/cheymin-http-body-${stamp}.json`;
    const responsePath = `/tmp/cheymin-http-resp-${stamp}.txt`;

    let hasBody = false;
    if (options.body !== undefined) {
        const text = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
        await writeText(bodyPath, text);
        hasBody = true;
    }

    let cmd = `curl -s -k -L --connect-timeout ${connect} --max-time ${timeout} -X ${method}`;
    const headers = options.headers || {};
    Object.keys(headers).forEach((key) => {
        const value = headers[key];
        if (value === undefined || value === null) { return; }
        cmd += ` -H ${shellQuote(`${key}: ${value}`)}`;
    });
    if (hasBody) {
        cmd += ` --data-binary @${shellQuote(bodyPath)}`;
    }
    cmd += ` -o ${shellQuote(responsePath)} -w '%{http_code}' ${shellQuote(target)} 2>/dev/null`;

    let codeRaw = '';
    try {
        codeRaw = await withTimeout(exec(cmd), (timeout + 8) * 1000, '');
    } finally {
        if (hasBody) {
            exec(`rm -f ${shellQuote(bodyPath)} 2>/dev/null; true`).catch(() => undefined);
        }
    }

    const status = Number(String(codeRaw || '').trim()) || 0;
    let body = '';
    try {
        body = await readText(responsePath);
    } catch {
        body = '';
    }
    exec(`rm -f ${shellQuote(responsePath)} 2>/dev/null; true`).catch(() => undefined);

    if (!status) {
        throw new Error('网络请求失败，请检查上游地址或网络');
    }
    return {
        status,
        ok: status >= 200 && status < 300,
        body,
        json: parseJsonSafe(body),
    };
}

export function errorMessageFrom(response: HttpResponse, fallback: string): string {
    const data = response.json;
    if (data && typeof data === 'object') {
        const detail = data.detail || data.error || data.message || data.msg;
        if (typeof detail === 'string' && detail.trim()) { return detail.trim(); }
        if (detail && typeof detail === 'object' && typeof detail.message === 'string') {
            return detail.message;
        }
    }
    const text = String(response.body || '').trim();
    if (text && text.length <= 120) { return text; }
    return fallback;
}

export function normalizeBaseUrl(input: string): string {
    let value = String(input || '').trim();
    if (!value) { return ''; }
    if (!/^https?:\/\//i.test(value)) { value = `https://${value}`; }
    return value.replace(/\/+$/, '');
}
