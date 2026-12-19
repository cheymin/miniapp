// Memos 客户端与本地离线存储。
// 首次使用通过用户名 + 密码登录上游实例并保存令牌；
// 之后记录先写入本地 JSON（断网可用），联网时与上游实例合并同步。

import { exec, readText, shellQuote, writeText } from './nativeShell';
import { errorMessageFrom, httpRequest, normalizeBaseUrl } from './httpClient';

export interface MemosConfig {
    baseUrl: string;
    username: string;
    token: string;
    userId: string;
}

export interface LocalMemo {
    id: string;
    content: string;
    createdAt: number;
    updatedAt: number;
    visibility: string;
    pending: boolean;
}

export interface MemosState {
    memos: LocalMemo[];
    deletedIds: string[];
    updatedAt: number;
}

const DIR = '/userdisk/.cheymin/memos';
const CONFIG_PATH = `${DIR}/config.json`;
const STATE_PATH = `${DIR}/memos.json`;

function asText(value: any): string {
    return typeof value === 'string' ? value.trim() : '';
}

function unwrap(json: any): any {
    if (json && typeof json === 'object' && json.data !== undefined && json.data !== null) {
        return json.data;
    }
    return json;
}

function parseTime(value: any): number {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return value > 1e12 ? value : value * 1000;
    }
    const text = asText(value);
    if (!text) { return 0; }
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeMemoId(raw: any): string {
    let id = asText(raw && raw.name);
    if (id.indexOf('memos/') === 0) { id = id.slice('memos/'.length); }
    if (!id) { id = asText(raw && raw.id); }
    return id;
}

export function normalizeRemoteMemo(raw: any): LocalMemo | null {
    if (!raw || typeof raw !== 'object') { return null; }
    const id = normalizeMemoId(raw);
    const content = asText(raw.content);
    if (!content) { return null; }
    const createdAt = parseTime(raw.createTime || raw.createdTs || raw.createdAt) || Date.now();
    const updatedAt = parseTime(raw.updateTime || raw.updatedTs || raw.updatedAt) || createdAt;
    return {
        id: id || `local_${Date.now()}`,
        content,
        createdAt,
        updatedAt,
        visibility: asText(raw.visibility) || 'PRIVATE',
        pending: false,
    };
}

export function emptyMemosState(): MemosState {
    return { memos: [], deletedIds: [], updatedAt: 0 };
}

export function defaultMemosConfig(): MemosConfig {
    return { baseUrl: '', username: '', token: '', userId: '' };
}

export async function loadMemosConfig(): Promise<MemosConfig> {
    try {
        const raw = await readText(CONFIG_PATH);
        const data = raw && raw.trim().charAt(0) === '{' ? JSON.parse(raw) : {};
        return {
            baseUrl: normalizeBaseUrl(asText(data.baseUrl)),
            username: asText(data.username),
            token: asText(data.token),
            userId: asText(data.userId),
        };
    } catch {
        return defaultMemosConfig();
    }
}

export async function saveMemosConfig(config: MemosConfig): Promise<void> {
    const next: MemosConfig = {
        baseUrl: normalizeBaseUrl(config.baseUrl),
        username: asText(config.username),
        token: asText(config.token),
        userId: asText(config.userId),
    };
    await exec(`mkdir -p ${shellQuote(DIR)}`);
    await writeText(CONFIG_PATH, JSON.stringify(next));
}

export async function loadMemosState(): Promise<MemosState> {
    try {
        const raw = await readText(STATE_PATH);
        const data = raw && raw.trim().charAt(0) === '{' ? JSON.parse(raw) : {};
        const memos: LocalMemo[] = [];
        if (Array.isArray(data.memos)) {
            data.memos.forEach((item: any) => {
                if (!item || typeof item !== 'object') { return; }
                const content = asText(item.content);
                if (!content) { return; }
                memos.push({
                    id: asText(item.id) || `local_${memos.length}_${Date.now()}`,
                    content,
                    createdAt: Number(item.createdAt) || Date.now(),
                    updatedAt: Number(item.updatedAt) || Number(item.createdAt) || Date.now(),
                    visibility: asText(item.visibility) || 'PRIVATE',
                    pending: item.pending === true,
                });
            });
        }
        return {
            memos,
            deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds.filter((id: any) => typeof id === 'string') : [],
            updatedAt: Number(data.updatedAt) || 0,
        };
    } catch {
        return emptyMemosState();
    }
}

export async function saveMemosState(state: MemosState): Promise<void> {
    state.updatedAt = Date.now();
    await exec(`mkdir -p ${shellQuote(DIR)}`);
    await writeText(STATE_PATH, JSON.stringify(state));
}

export async function signinMemos(baseUrlInput: string, username: string, password: string): Promise<MemosConfig> {
    const baseUrl = normalizeBaseUrl(baseUrlInput);
    if (!baseUrl) { throw new Error('请输入 Memos 上游地址'); }
    if (!username.trim()) { throw new Error('请输入用户名'); }
    if (!password) { throw new Error('请输入密码'); }

    const response = await httpRequest(`${baseUrl}/api/v1/auth/signin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { username: username.trim(), password },
        timeoutSec: 20,
    });
    if (!response.ok) {
        throw new Error(errorMessageFrom(response, `登录失败（HTTP ${response.status}）`));
    }
    const data = unwrap(response.json) || {};
    const token = asText(data.accessToken) || asText(data.token) || asText(response.json && response.json.accessToken) ||
        asText(response.json && response.json.token);
    if (!token) { throw new Error('上游未返回访问令牌'); }
    const user = data.user || (response.json && response.json.user) || {};
    const userId = asText(user.id) || asText(user.name) || asText(user.username);
    return { baseUrl, username: username.trim(), token, userId };
}

function authHeaders(config: MemosConfig): Record<string, string> {
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.token}`,
    };
}

export async function fetchRemoteMemos(config: MemosConfig): Promise<LocalMemo[]> {
    if (!config.token) { throw new Error('未登录 Memos'); }
    let response = await httpRequest(`${config.baseUrl}/api/v1/memos?pageSize=200`, {
        headers: authHeaders(config),
        timeoutSec: 25,
    });
    if (!response.ok && (response.status === 404 || response.status === 400)) {
        response = await httpRequest(`${config.baseUrl}/api/v1/memo?rowStatus=NORMAL`, {
            headers: authHeaders(config),
            timeoutSec: 25,
        });
    }
    if (!response.ok) {
        throw new Error(errorMessageFrom(response, `读取 Memos 失败（HTTP ${response.status}）`));
    }
    const data = unwrap(response.json);
    let list: any[] = [];
    if (Array.isArray(data)) { list = data; }
    else if (data && Array.isArray(data.memos)) { list = data.memos; }
    else if (response.json && Array.isArray(response.json.memos)) { list = response.json.memos; }
    const result: LocalMemo[] = [];
    list.forEach((item: any) => {
        const memo = normalizeRemoteMemo(item);
        if (memo) { result.push(memo); }
    });
    result.sort((a, b) => b.updatedAt - a.updatedAt);
    return result;
}

export async function createRemoteMemo(config: MemosConfig, content: string): Promise<LocalMemo> {
    const body: any = { content, visibility: 'PRIVATE' };
    let response = await httpRequest(`${config.baseUrl}/api/v1/memos`, {
        method: 'POST',
        headers: authHeaders(config),
        body,
        timeoutSec: 25,
    });
    if (!response.ok && (response.status === 404 || response.status === 400)) {
        const oldBody: any = { content, visibility: 'PRIVATE' };
        if (config.userId) { oldBody.creatorId = Number(config.userId) || config.userId; }
        response = await httpRequest(`${config.baseUrl}/api/v1/memo`, {
            method: 'POST',
            headers: authHeaders(config),
            body: oldBody,
            timeoutSec: 25,
        });
    }
    if (!response.ok) {
        throw new Error(errorMessageFrom(response, `创建记录失败（HTTP ${response.status}）`));
    }
    const memo = normalizeRemoteMemo(unwrap(response.json));
    if (!memo) { throw new Error('上游返回的记录无法解析'); }
    return memo;
}

export async function updateRemoteMemo(config: MemosConfig, id: string, content: string): Promise<void> {
    let response = await httpRequest(`${config.baseUrl}/api/v1/memos/${encodeURIComponent(id)}?updateMask=content`, {
        method: 'PATCH',
        headers: authHeaders(config),
        body: { content },
        timeoutSec: 25,
    });
    if (!response.ok) {
        response = await httpRequest(`${config.baseUrl}/api/v1/memo/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: authHeaders(config),
            body: { content, visibility: 'PRIVATE' },
            timeoutSec: 25,
        });
    }
    if (!response.ok) {
        throw new Error(errorMessageFrom(response, `更新记录失败（HTTP ${response.status}）`));
    }
}

export async function deleteRemoteMemo(config: MemosConfig, id: string): Promise<void> {
    let response = await httpRequest(`${config.baseUrl}/api/v1/memos/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(config),
        timeoutSec: 20,
    });
    if (!response.ok && response.status === 404) {
        response = await httpRequest(`${config.baseUrl}/api/v1/memo/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: authHeaders(config),
            timeoutSec: 20,
        });
    }
    if (!response.ok && response.status !== 404) {
        throw new Error(errorMessageFrom(response, `删除记录失败（HTTP ${response.status}）`));
    }
}

export interface SyncResult {
    state: MemosState;
    synced: boolean;
    error?: string;
}

export async function syncMemos(config: MemosConfig, input: MemosState): Promise<SyncResult> {
    const state: MemosState = {
        memos: input.memos.map((memo) => ({ ...memo })),
        deletedIds: [...input.deletedIds],
        updatedAt: input.updatedAt,
    };
    if (!config.token) {
        return { state, synced: false, error: '尚未登录 Memos' };
    }

    let hadError = false;
    let errorText = '';

    // 1. 先处理离线期间的删除
    const remainingDeleted: string[] = [];
    for (const id of state.deletedIds) {
        if (id.indexOf('local_') === 0) { continue; }
        try {
            await deleteRemoteMemo(config, id);
        } catch (e) {
            hadError = true;
            errorText = String(e || '同步删除失败');
            remainingDeleted.push(id);
        }
    }
    state.deletedIds = remainingDeleted;

    // 2. 推送本地新增与修改
    for (let i = 0; i < state.memos.length; i += 1) {
        const memo = state.memos[i];
        if (!memo.pending) { continue; }
        try {
            if (memo.id.indexOf('local_') === 0) {
                const created = await createRemoteMemo(config, memo.content);
                state.memos[i] = {
                    ...memo,
                    id: created.id,
                    createdAt: created.createdAt || memo.createdAt,
                    updatedAt: created.updatedAt || Date.now(),
                    pending: false,
                };
            } else {
                await updateRemoteMemo(config, memo.id, memo.content);
                state.memos[i] = { ...memo, pending: false, updatedAt: Date.now() };
            }
        } catch (e) {
            hadError = true;
            errorText = String(e || '同步记录失败');
        }
    }

    // 3. 拉取上游并合并
    try {
        const remote = await fetchRemoteMemos(config);
        const localById: Record<string, LocalMemo> = Object.create(null);
        state.memos.forEach((memo) => { localById[memo.id] = memo; });
        const deleted: Record<string, boolean> = Object.create(null);
        state.deletedIds.forEach((id) => { deleted[id] = true; });
        const merged: LocalMemo[] = [];
        const seen: Record<string, boolean> = Object.create(null);
        remote.forEach((memo) => {
            if (deleted[memo.id] || seen[memo.id]) { return; }
            seen[memo.id] = true;
            const local = localById[memo.id];
            if (local && local.pending) {
                merged.push(local);
            } else {
                merged.push(memo);
            }
        });
        state.memos.forEach((memo) => {
            if (seen[memo.id]) { return; }
            if (memo.id.indexOf('local_') === 0 || memo.pending) {
                seen[memo.id] = true;
                merged.push(memo);
            }
        });
        merged.sort((a, b) => b.updatedAt - a.updatedAt);
        state.memos = merged;
    } catch (e) {
        hadError = true;
        errorText = String(e || '拉取 Memos 失败');
    }

    await saveMemosState(state);
    return { state, synced: !hadError, error: hadError ? errorText : undefined };
}
