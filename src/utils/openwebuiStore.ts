// OpenWebUI 客户端与本地对话存储。
// 使用邮箱 + 密码登录上游实例，保存令牌后通过 /api/chat/completions 对话；
// 对话记录保存在本机 JSON，离线也能查看历史。

import { exec, readText, shellQuote, writeText } from './nativeShell';
import { errorMessageFrom, httpRequest, normalizeBaseUrl } from './httpClient';

export interface OpenWebUIConfig {
    baseUrl: string;
    email: string;
    token: string;
    userId: string;
    name: string;
    toolIds: string[];
    machineId: string;
}

export interface ChatMessage {
    role: 'user' | 'assistant' | 'system';
    content: string;
}

export interface OpenChat {
    id: string;
    title: string;
    model: string;
    messages: ChatMessage[];
    createdAt: number;
    updatedAt: number;
}

const DIR = '/userdisk/.cheymin/openwebui';
const CONFIG_PATH = `${DIR}/config.json`;
const CHATS_PATH = `${DIR}/chats.json`;

function asText(value: any): string {
    return typeof value === 'string' ? value.trim() : '';
}

function unwrap(json: any): any {
    if (json && typeof json === 'object' && json.data !== undefined && json.data !== null && !Array.isArray(json.data)) {
        return json.data;
    }
    return json;
}

export function defaultOpenWebUIConfig(): OpenWebUIConfig {
    return { baseUrl: '', email: '', token: '', userId: '', name: '', toolIds: [], machineId: '' };
}

export async function loadOpenWebUIConfig(): Promise<OpenWebUIConfig> {
    try {
        const raw = await readText(CONFIG_PATH);
        const data = raw && raw.trim().charAt(0) === '{' ? JSON.parse(raw) : {};
        return {
            baseUrl: normalizeBaseUrl(asText(data.baseUrl)),
            email: asText(data.email),
            token: asText(data.token),
            userId: asText(data.userId),
            name: asText(data.name),
            toolIds: Array.isArray(data.toolIds) ? data.toolIds.filter((id: any) => typeof id === 'string') : [],
            machineId: asText(data.machineId),
        };
    } catch {
        return defaultOpenWebUIConfig();
    }
}

export async function saveOpenWebUIConfig(config: OpenWebUIConfig): Promise<void> {
    await exec(`mkdir -p ${shellQuote(DIR)}`);
    await writeText(CONFIG_PATH, JSON.stringify({
        baseUrl: normalizeBaseUrl(config.baseUrl),
        email: asText(config.email),
        token: asText(config.token),
        userId: asText(config.userId),
        name: asText(config.name),
        toolIds: Array.isArray(config.toolIds) ? config.toolIds : [],
        machineId: asText(config.machineId),
    }));
}

function normalizeChats(raw: any): OpenChat[] {
    const data = raw && typeof raw === 'object' ? raw : {};
    const list = Array.isArray(data.chats) ? data.chats : [];
    const chats: OpenChat[] = [];
    list.forEach((item: any) => {
        if (!item || typeof item !== 'object') { return; }
        const messages: ChatMessage[] = [];
        if (Array.isArray(item.messages)) {
            item.messages.forEach((msg: any) => {
                if (!msg || typeof msg !== 'object') { return; }
                const role = msg.role === 'user' || msg.role === 'system' ? msg.role : 'assistant';
                const content = asText(msg.content);
                if (content) { messages.push({ role, content }); }
            });
        }
        chats.push({
            id: asText(item.id) || `chat_${chats.length}_${Date.now()}`,
            title: asText(item.title) || '新对话',
            model: asText(item.model),
            messages,
            createdAt: Number(item.createdAt) || Date.now(),
            updatedAt: Number(item.updatedAt) || Number(item.createdAt) || Date.now(),
        });
    });
    chats.sort((a, b) => b.updatedAt - a.updatedAt);
    return chats;
}

export async function loadOpenChats(): Promise<OpenChat[]> {
    try {
        const raw = await readText(CHATS_PATH);
        const data = raw && raw.trim().charAt(0) === '{' ? JSON.parse(raw) : {};
        return normalizeChats(data);
    } catch {
        return [];
    }
}

export async function saveOpenChats(chats: OpenChat[]): Promise<void> {
    await exec(`mkdir -p ${shellQuote(DIR)}`);
    await writeText(CHATS_PATH, JSON.stringify({ chats }));
}

export async function signinOpenWebUI(baseUrlInput: string, email: string, password: string): Promise<OpenWebUIConfig> {
    const baseUrl = normalizeBaseUrl(baseUrlInput);
    if (!baseUrl) { throw new Error('请输入 OpenWebUI 上游地址'); }
    if (!email.trim()) { throw new Error('请输入邮箱'); }
    if (!password) { throw new Error('请输入密码'); }

    const paths = ['/api/v1/auths/signin', '/api/v1/auth/signin', '/auth/signin'];
    let lastError = '登录失败';
    for (const path of paths) {
        try {
            const response = await httpRequest(`${baseUrl}${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: { email: email.trim(), password },
                timeoutSec: 20,
            });
            if (!response.ok) {
                lastError = errorMessageFrom(response, `登录失败（HTTP ${response.status}）`);
                if (response.status === 404) { continue; }
                throw new Error(lastError);
            }
            const data = unwrap(response.json) || {};
            const token = asText(data.token) || asText(data.access_token) || asText(data.accessToken) ||
                asText(response.json && response.json.token);
            if (!token) { throw new Error('上游未返回访问令牌'); }
            const user = data.user || data || {};
            return {
                baseUrl,
                email: email.trim(),
                token,
                userId: asText(user.id),
                name: asText(user.name) || asText(user.username),
                toolIds: [],
                machineId: '',
            };
        } catch (e) {
            lastError = String(e || lastError);
            if (lastError.indexOf('HTTP 404') < 0) { throw e; }
        }
    }
    throw new Error(lastError);
}

function authHeaders(config: OpenWebUIConfig): Record<string, string> {
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.token}`,
    };
}

export async function fetchOpenWebUIModels(config: OpenWebUIConfig): Promise<string[]> {
    if (!config.token) { throw new Error('未登录 OpenWebUI'); }
    let response = await httpRequest(`${config.baseUrl}/api/models`, {
        headers: authHeaders(config),
        timeoutSec: 20,
    });
    if (!response.ok && response.status === 404) {
        response = await httpRequest(`${config.baseUrl}/api/v1/models`, {
            headers: authHeaders(config),
            timeoutSec: 20,
        });
    }
    if (!response.ok) {
        throw new Error(errorMessageFrom(response, `获取模型列表失败（HTTP ${response.status}）`));
    }
    const data = response.json;
    const list = Array.isArray(data) ? data : (data && Array.isArray(data.data) ? data.data : []);
    const ids: string[] = [];
    list.forEach((item: any) => {
        if (typeof item === 'string') {
            if (item && ids.indexOf(item) < 0) { ids.push(item); }
        } else if (item && typeof item === 'object') {
            const id = asText(item.id) || asText(item.name);
            if (id && ids.indexOf(id) < 0) { ids.push(id); }
        }
    });
    return ids;
}

function extractContent(json: any): string {
    if (!json || typeof json !== 'object') { return ''; }
    const choices = json.choices;
    if (Array.isArray(choices) && choices.length) {
        const first = choices[0] || {};
        const message = first.message || first.delta || {};
        const content = message.content;
        if (typeof content === 'string') { return content; }
        if (Array.isArray(content)) {
            return content.map((part: any) => typeof part === 'string' ? part : asText(part && part.text)).join('');
        }
        if (typeof first.text === 'string') { return first.text; }
    }
    if (typeof json.response === 'string') { return json.response; }
    if (typeof json.content === 'string') { return json.content; }
    return '';
}

function parseStreamContent(raw: string): string {
    let output = '';
    String(raw || '').split('\n').forEach((line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.indexOf('data:') !== 0) { return; }
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') { return; }
        try {
            const json = JSON.parse(payload);
            const piece = extractContent(json);
            if (piece) { output += piece; }
        } catch {
            // 忽略无法解析的流片段
        }
    });
    return output;
}

async function fetchListIds(config: OpenWebUIConfig, paths: string[]): Promise<string[]> {
    for (const path of paths) {
        try {
            const response = await httpRequest(`${config.baseUrl}${path}`, {
                headers: authHeaders(config),
                timeoutSec: 15,
            });
            if (!response.ok) { continue; }
            const data = response.json;
            const list = Array.isArray(data)
                ? data
                : (data && Array.isArray(data.data) ? data.data : (data && Array.isArray(data.tools) ? data.tools : (data && Array.isArray(data.machines) ? data.machines : [])));
            const ids: string[] = [];
            list.forEach((item: any) => {
                if (typeof item === 'string') {
                    if (item && ids.indexOf(item) < 0) { ids.push(item); }
                } else if (item && typeof item === 'object') {
                    const id = asText(item.id) || asText(item.name);
                    if (id && ids.indexOf(id) < 0) { ids.push(id); }
                }
            });
            return ids;
        } catch {
            // 尝试下一个路径
        }
    }
    return [];
}

/**
 * 拉取当前账号可用的工具和机器，对话时一起传给 OpenWebUI，
 * 让笔上对话也能使用网页端同样的联网、工具和电脑操作能力。
 */
export async function refreshOpenWebUICapabilities(config: OpenWebUIConfig): Promise<OpenWebUIConfig> {
    if (!config.token) { return config; }
    const toolIds = await fetchListIds(config, ['/api/v1/tools/', '/api/v1/tools', '/api/tools/']);
    const machineIds = await fetchListIds(config, ['/api/v1/machines/', '/api/v1/machines', '/api/machines/']);
    return {
        ...config,
        toolIds,
        machineId: machineIds.length ? machineIds[0] : '',
    };
}

export async function openWebUIChat(
    config: OpenWebUIConfig,
    model: string,
    messages: ChatMessage[]
): Promise<string> {
    if (!config.token) { throw new Error('未登录 OpenWebUI'); }
    if (!model) { throw new Error('请先选择模型'); }
    const body: any = {
        model,
        messages,
        stream: false,
        features: {
            web_search: true,
            image_generation: false,
            code_interpreter: true,
        },
    };
    if (Array.isArray(config.toolIds) && config.toolIds.length) {
        body.tool_ids = config.toolIds;
    }
    if (config.machineId) {
        body.machine_id = config.machineId;
    }
    let response = await httpRequest(`${config.baseUrl}/api/chat/completions`, {
        method: 'POST',
        headers: authHeaders(config),
        body,
        timeoutSec: 120,
    });
    if (!response.ok && response.status === 404) {
        response = await httpRequest(`${config.baseUrl}/api/v1/chat/completions`, {
            method: 'POST',
            headers: authHeaders(config),
            body,
            timeoutSec: 120,
        });
    }
    if (!response.ok) {
        throw new Error(errorMessageFrom(response, `请求失败（HTTP ${response.status}）`));
    }
    const bodyText = String(response.body || '');
    if (bodyText.trim().indexOf('data:') === 0 || bodyText.indexOf('\ndata:') >= 0) {
        const streamed = parseStreamContent(bodyText);
        if (streamed) { return streamed; }
    }
    const content = extractContent(response.json);
    if (!content) {
        const errorText = errorMessageFrom(response, '上游返回了空回复');
        throw new Error(errorText);
    }
    return content;
}
