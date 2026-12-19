// Memos 页：首次使用用户名密码登录上游实例，之后支持离线记录与同步。

import { defineComponent } from 'vue';
import { showError, showSuccess, showWarning } from '../../components/ToastMessage';
import { openSystemInput } from '../../utils/systemInput';
import { exec, shellQuote, statPath } from '../../utils/nativeShell';
import { normalizeImageUrl } from '../../utils/imageUtils';
import {
    defaultMemosConfig,
    loadMemosConfig,
    loadMemosState,
    saveMemosConfig,
    saveMemosState,
    signinMemos,
    syncMemos,
} from '../../utils/memosStore';
import type { LocalMemo, MemosConfig, MemosState } from '../../utils/memosStore';

export type memosOptions = {};

const memos = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<memosOptions>,
            config: defaultMemosConfig() as MemosConfig,
            baseUrl: '',
            username: '',
            password: '',
            configured: false,
            showLogin: false,
            connecting: false,
            syncing: false,
            syncOk: true,
            statusText: '未连接',
            memos: [] as LocalMemo[],
            deletedIds: [] as string[],
            draft: '',
            stateUpdatedAt: 0,
            imageMap: {} as Record<string, string[]>,
            imageDirReady: false,
        };
    },

    mounted() {
        this.bootstrap();
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        async bootstrap() {
            const config = await loadMemosConfig();
            const state = await loadMemosState();
            this.config = config;
            this.baseUrl = config.baseUrl;
            this.username = config.username;
            this.configured = !!config.token;
            this.showLogin = !this.configured;
            this.applyState(state);
            this.$forceUpdate();
            if (this.configured) {
                this.syncNow(true);
            }
        },

        applyState(state: MemosState) {
            this.memos = state.memos.slice();
            this.deletedIds = state.deletedIds.slice();
            this.stateUpdatedAt = state.updatedAt;
            this.loadMemoImages();
        },

        memoText(content: string): string {
            return String(content || '')
                .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
                .replace(/<img[^>]*>/gi, '')
                .trim();
        },

        extractImageUrls(content: string): string[] {
            const text = String(content || '');
            const urls: string[] = [];
            const seen: Record<string, boolean> = Object.create(null);
            const push = (url: string) => {
                const value = String(url || '').trim().replace(/^<|>$/g, '');
                if (!value || seen[value]) { return; }
                if (!/^https?:\/\//i.test(value) && !value.startsWith('/') && !value.startsWith('attachment:')) { return; }
                seen[value] = true;
                urls.push(value);
            };
            const md = /!\[[^\]]*\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
            let match = md.exec(text);
            while (match) {
                push(match[1]);
                match = md.exec(text);
            }
            const img = /<img[^>]+src=["']([^"']+)["']/gi;
            match = img.exec(text);
            while (match) {
                push(match[1]);
                match = img.exec(text);
            }
            return urls;
        },

        resolveMemoUrl(raw: string): string {
            const value = String(raw || '').trim();
            if (!value) { return ''; }
            if (value.indexOf('attachment:') === 0) {
                const name = value.slice('attachment:'.length);
                return `${this.baseUrl}/o/r/${encodeURIComponent(name)}`;
            }
            if (/^https?:\/\//i.test(value)) { return value; }
            if (value.startsWith('//')) { return `https:${value}`; }
            if (value.startsWith('/')) { return `${this.baseUrl}${value}`; }
            return `${this.baseUrl}/${value}`;
        },

        hashUrl(value: string): string {
            let hash = 0;
            for (let i = 0; i < value.length; i += 1) {
                hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
            }
            return Math.abs(hash).toString(36);
        },

        async cacheMemoImage(url: string): Promise<string> {
            if (!url) { return ''; }
            const clean = url.split('?')[0];
            const extMatch = clean.match(/\.(png|jpe?g|gif|webp|bmp)$/i);
            const ext = extMatch ? extMatch[0].toLowerCase() : '.img';
            const file = `/userdisk/.cheymin/memos/images/${this.hashUrl(url)}${ext}`;
            try {
                const existing = await statPath(file);
                if (existing && existing.size > 0) { return file; }
            } catch {
                // 缓存不存在
            }
            if (!this.imageDirReady) {
                await exec(`mkdir -p ${shellQuote('/userdisk/.cheymin/memos/images')}`);
                this.imageDirReady = true;
            }
            const token = (this.config && this.config.token) || '';
            const header = token ? ` -H ${shellQuote(`Authorization: Bearer ${token}`)}` : '';
            const tmp = `${file}.part`;
            try {
                await exec(`curl -s -k -L --connect-timeout 8 --max-time 25${header} -o ${shellQuote(tmp)} ${shellQuote(url)}`);
                const info = await statPath(tmp);
                if (info && info.size > 0) {
                    await exec(`mv -f ${shellQuote(tmp)} ${shellQuote(file)}`);
                    return file;
                }
                await exec(`rm -f ${shellQuote(tmp)} 2>/dev/null; true`);
            } catch {
                // 下载失败时回退到远程地址
            }
            return '';
        },

        async loadMemoImages() {
            const memos = this.memos.slice();
            const immediate: Record<string, string[]> = {};
            memos.forEach((memo) => {
                const urls = this.extractImageUrls(memo.content);
                if (urls.length) {
                    immediate[memo.id] = urls.map((url) => normalizeImageUrl(this.resolveMemoUrl(url)));
                }
            });
            this.imageMap = immediate;
            this.$forceUpdate();

            for (const memo of memos) {
                const urls = this.extractImageUrls(memo.content);
                if (!urls.length) { continue; }
                const display: string[] = [];
                for (const raw of urls) {
                    const abs = this.resolveMemoUrl(raw);
                    const local = await this.cacheMemoImage(abs);
                    display.push(normalizeImageUrl(local || abs));
                }
                if (this.memos.some((item) => item.id === memo.id)) {
                    this.imageMap = { ...this.imageMap, [memo.id]: display };
                    this.$forceUpdate();
                }
            }
        },

        currentState(): MemosState {
            return {
                memos: this.memos.map((memo) => ({ ...memo })),
                deletedIds: this.deletedIds.slice(),
                updatedAt: this.stateUpdatedAt,
            };
        },

        openConfig() {
            this.showLogin = true;
            this.$forceUpdate();
        },

        editBaseUrl() {
            openSystemInput(
                () => this.baseUrl,
                (value) => { this.baseUrl = value.trim(); },
                (value) => {
                    if (!value.trim()) { return '请输入 Memos 上游地址'; }
                    if (!/^https?:\/\//i.test(value.trim()) && value.trim().indexOf('.') < 0) {
                        return '请输入完整地址，例如 https://memos.example.com';
                    }
                }
            );
        },

        editUsername() {
            openSystemInput(
                () => this.username,
                (value) => { this.username = value.trim(); },
                (value) => {
                    if (!value.trim()) { return '请输入用户名'; }
                }
            );
        },

        editPassword() {
            openSystemInput(
                () => '',
                (value) => { this.password = value; },
                (value) => {
                    if (!value) { return '请输入密码'; }
                }
            );
        },

        async connect() {
            if (this.connecting) { return; }
            this.connecting = true;
            this.$forceUpdate();
            try {
                const config = await signinMemos(this.baseUrl, this.username, this.password);
                this.config = config;
                this.baseUrl = config.baseUrl;
                this.configured = true;
                this.showLogin = false;
                this.password = '';
                await saveMemosConfig(config);
                showSuccess('已连接 Memos');
                this.syncing = true;
                this.$forceUpdate();
                const result = await syncMemos(config, this.currentState());
                this.applyState(result.state);
                this.syncOk = result.synced;
                this.statusText = result.synced ? '已同步' : '离线模式';
                if (!result.synced && result.error) { showWarning(result.error); }
            } catch (e) {
                showError(String(e || '连接失败'));
            } finally {
                this.connecting = false;
                this.syncing = false;
                this.$forceUpdate();
            }
        },

        logout() {
            this.config = { ...this.config, token: '', userId: '' };
            saveMemosConfig(this.config).catch(() => undefined);
            this.configured = false;
            this.showLogin = true;
            this.statusText = '未连接';
            showSuccess('已退出 Memos 登录');
            this.$forceUpdate();
        },

        async syncNow(quiet = false) {
            if (this.syncing) { return; }
            if (!this.configured || !this.config.token) {
                this.showLogin = true;
                this.$forceUpdate();
                return;
            }
            this.syncing = true;
            if (!quiet) { this.statusText = '同步中…'; }
            this.$forceUpdate();
            try {
                const result = await syncMemos(this.config, this.currentState());
                this.applyState(result.state);
                this.syncOk = result.synced;
                this.statusText = result.synced ? '已同步' : '离线模式';
                if (!result.synced && result.error) {
                    if (!quiet) { showWarning(result.error); }
                } else if (!quiet) {
                    showSuccess('Memos 已同步');
                }
            } catch (e) {
                this.syncOk = false;
                this.statusText = '离线模式';
                if (!quiet) { showError(String(e || '同步失败')); }
            } finally {
                this.syncing = false;
                this.$forceUpdate();
            }
        },

        compose() {
            openSystemInput(
                () => this.draft,
                (value) => { this.draft = value; this.$forceUpdate(); }
            );
        },

        async submitDraft() {
            const content = (this.draft || '').trim();
            if (!content) { return; }
            const now = Date.now();
            const memo: LocalMemo = {
                id: `local_${now}_${Math.floor(Math.random() * 1000)}`,
                content,
                createdAt: now,
                updatedAt: now,
                visibility: 'PRIVATE',
                pending: true,
            };
            this.memos.unshift(memo);
            this.draft = '';
            this.$forceUpdate();
            await saveMemosState(this.currentState());
            this.loadMemoImages();
            showSuccess('已保存');
            if (this.configured && this.config.token) {
                this.syncNow(true);
            }
        },

        editMemo(memo: LocalMemo) {
            openSystemInput(
                () => memo.content,
                async (value) => {
                    const next = value.trim();
                    if (!next || next === memo.content) { return; }
                    memo.content = next;
                    memo.updatedAt = Date.now();
                    memo.pending = true;
                    this.$forceUpdate();
                    await saveMemosState(this.currentState());
                    this.loadMemoImages();
                    if (this.configured && this.config.token) { this.syncNow(true); }
                }
            );
        },

        async removeMemo(memo: LocalMemo) {
            this.memos = this.memos.filter((item) => item.id !== memo.id);
            if (memo.id.indexOf('local_') !== 0) {
                if (this.deletedIds.indexOf(memo.id) < 0) { this.deletedIds.push(memo.id); }
            }
            this.$forceUpdate();
            await saveMemosState(this.currentState());
            showSuccess('已删除');
            if (this.configured && this.config.token) {
                this.syncNow(true);
            }
        },

        formatTime(ms: number): string {
            if (!ms) { return ''; }
            const date = new Date(ms);
            const now = new Date();
            const pad = (n: number) => String(n).padStart(2, '0');
            if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
                return `今天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
            }
            return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
        },
    },
});

export default memos;
