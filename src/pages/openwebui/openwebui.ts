// OpenWebUI 页：邮箱密码登录上游实例后，在笔上进行 AI 对话并本地保存对话记录。

import { defineComponent } from 'vue';
import { showError, showSuccess, showWarning } from '../../components/ToastMessage';
import { openSystemInput } from '../../utils/systemInput';
import {
    defaultOpenWebUIConfig,
    fetchOpenWebUIModels,
    loadOpenChats,
    loadOpenWebUIConfig,
    openWebUIChat,
    refreshOpenWebUICapabilities,
    saveOpenChats,
    saveOpenWebUIConfig,
    signinOpenWebUI,
} from '../../utils/openwebuiStore';
import type { ChatMessage, OpenChat, OpenWebUIConfig } from '../../utils/openwebuiStore';

export type openwebuiOptions = {};

const openwebui = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<openwebuiOptions>,
            config: defaultOpenWebUIConfig() as OpenWebUIConfig,
            baseUrl: '',
            email: '',
            password: '',
            configured: false,
            showLogin: false,
            showChats: false,
            connecting: false,
            sending: false,
            statusText: '未连接',
            models: [] as string[],
            model: '',
            showModels: false,
            chats: [] as OpenChat[],
            currentChatId: '',
            messages: [] as ChatMessage[],
            draft: '',
            capabilityText: '联网与工具已启用',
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
            const config = await loadOpenWebUIConfig();
            const chats = await loadOpenChats();
            this.config = config;
            this.baseUrl = config.baseUrl;
            this.email = config.email;
            this.configured = !!config.token;
            this.showLogin = !this.configured;
            this.statusText = this.configured ? '已连接' : '未连接';
            this.chats = chats;
            this.$forceUpdate();
            if (this.configured) {
                this.loadModels(true);
                this.refreshCapabilities(true);
            }
        },

        async refreshCapabilities(quiet = false) {
            if (!this.configured || !this.config.token) { return; }
            try {
                const caps = await refreshOpenWebUICapabilities(this.config);
                this.config = caps;
                await saveOpenWebUIConfig(caps);
                const parts: string[] = ['联网已启用'];
                if (caps.toolIds && caps.toolIds.length) { parts.push(`工具 ${caps.toolIds.length} 个`); }
                if (caps.machineId) { parts.push('电脑操作已连接'); }
                this.capabilityText = parts.join(' · ');
                if (!quiet) { showSuccess(`能力已同步：${this.capabilityText}`); }
                this.$forceUpdate();
            } catch (e) {
                if (!quiet) { showWarning(String(e || '同步能力失败')); }
            }
        },

        openConfig() {
            this.showChats = false;
            this.showLogin = true;
            this.$forceUpdate();
        },

        editBaseUrl() {
            openSystemInput(
                () => this.baseUrl,
                (value) => { this.baseUrl = value.trim(); },
                (value) => {
                    if (!value.trim()) { return '请输入 OpenWebUI 上游地址'; }
                    if (!/^https?:\/\//i.test(value.trim()) && value.trim().indexOf('.') < 0) {
                        return '请输入完整地址，例如 https://openwebui.example.com';
                    }
                }
            );
        },

        editEmail() {
            openSystemInput(
                () => this.email,
                (value) => { this.email = value.trim(); },
                (value) => {
                    if (!value.trim()) { return '请输入邮箱'; }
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
                const config = await signinOpenWebUI(this.baseUrl, this.email, this.password);
                this.config = config;
                this.baseUrl = config.baseUrl;
                this.email = config.email;
                this.configured = true;
                this.showLogin = false;
                this.password = '';
                this.statusText = '已连接';
                await saveOpenWebUIConfig(config);
                showSuccess('已连接 OpenWebUI');
                this.$forceUpdate();
                this.loadModels(true);
                this.refreshCapabilities(true);
            } catch (e) {
                showError(String(e || '连接失败'));
            } finally {
                this.connecting = false;
                this.$forceUpdate();
            }
        },

        logout() {
            this.config = { ...this.config, token: '', userId: '' };
            saveOpenWebUIConfig(this.config).catch(() => undefined);
            this.configured = false;
            this.showLogin = true;
            this.statusText = '未连接';
            this.models = [];
            this.model = '';
            showSuccess('已退出 OpenWebUI 登录');
            this.$forceUpdate();
        },

        async loadModels(quiet = false) {
            if (!this.configured || !this.config.token) { return; }
            try {
                const models = await fetchOpenWebUIModels(this.config);
                this.models = models;
                if (!this.model && models.length) { this.model = models[0]; }
                this.$forceUpdate();
            } catch (e) {
                if (!quiet) { showError(String(e || '获取模型列表失败')); }
            }
        },

        pickModel() {
            if (!this.configured) {
                this.showLogin = true;
                this.$forceUpdate();
                return;
            }
            if (!this.models.length) {
                this.loadModels().then(() => {
                    if (this.models.length) {
                        this.showModels = true;
                        this.$forceUpdate();
                    } else {
                        this.manualModel();
                    }
                });
                return;
            }
            this.showModels = true;
            this.$forceUpdate();
        },

        refreshModels() {
            this.loadModels().then(() => this.$forceUpdate());
        },

        manualModel() {
            openSystemInput(
                () => this.model,
                (value) => {
                    this.model = value.trim();
                    this.showModels = false;
                    this.$forceUpdate();
                },
                (value) => {
                    if (!value.trim()) { return '模型名称不能为空'; }
                }
            );
        },

        selectModel(item: string) {
            this.model = item;
            this.showModels = false;
            this.$forceUpdate();
        },

        toggleChats() {
            this.showChats = !this.showChats;
            this.showLogin = false;
            this.$forceUpdate();
        },

        newChat() {
            this.currentChatId = '';
            this.messages = [];
            this.draft = '';
            this.showChats = false;
            this.showLogin = false;
            this.$forceUpdate();
        },

        openChat(chat: OpenChat) {
            this.currentChatId = chat.id;
            this.messages = chat.messages.map((msg) => ({ ...msg }));
            if (chat.model) { this.model = chat.model; }
            this.showChats = false;
            this.showLogin = false;
            this.$forceUpdate();
            this.scrollToBottom();
        },

        async deleteChat(chat: OpenChat) {
            this.chats = this.chats.filter((item) => item.id !== chat.id);
            if (this.currentChatId === chat.id) {
                this.currentChatId = '';
                this.messages = [];
            }
            await saveOpenChats(this.chats);
            this.$forceUpdate();
        },

        persistCurrentChat() {
            if (!this.currentChatId) { return; }
            const index = this.chats.findIndex((item) => item.id === this.currentChatId);
            if (index < 0) { return; }
            const chat = this.chats[index];
            chat.messages = this.messages.map((msg) => ({ ...msg }));
            chat.model = this.model || chat.model;
            chat.updatedAt = Date.now();
            this.chats.sort((a, b) => b.updatedAt - a.updatedAt);
            this.$forceUpdate();
            saveOpenChats(this.chats).catch(() => undefined);
        },

        compose() {
            if (this.sending) { return; }
            openSystemInput(
                () => this.draft,
                (value) => { this.draft = value; this.$forceUpdate(); }
            );
        },

        async send() {
            if (this.sending) { return; }
            const text = (this.draft || '').trim();
            if (!text) { return; }
            if (!this.configured || !this.config.token) {
                this.showLogin = true;
                showWarning('请先连接 OpenWebUI');
                this.$forceUpdate();
                return;
            }
            if (!this.model) {
                showWarning('请先选择模型');
                this.pickModel();
                return;
            }

            if (!this.currentChatId) {
                const now = Date.now();
                const chat: OpenChat = {
                    id: `chat_${now}_${Math.floor(Math.random() * 1000)}`,
                    title: text.slice(0, 18),
                    model: this.model,
                    messages: [],
                    createdAt: now,
                    updatedAt: now,
                };
                this.chats.unshift(chat);
                this.currentChatId = chat.id;
            }

            const userMessage: ChatMessage = { role: 'user', content: text };
            this.messages.push(userMessage);
            this.draft = '';
            this.sending = true;
            this.statusText = '生成中…';
            this.persistCurrentChat();
            this.$forceUpdate();
            this.scrollToBottom();

            try {
                const payload = this.messages.map((msg) => ({ role: msg.role, content: msg.content }));
                const reply = await openWebUIChat(this.config, this.model, payload);
                this.messages.push({ role: 'assistant', content: reply });
                this.persistCurrentChat();
            } catch (e) {
                showError(String(e || '发送失败'));
            } finally {
                this.sending = false;
                this.statusText = '已连接';
                this.$forceUpdate();
                this.scrollToBottom();
            }
        },

        scrollToBottom() {
            const doScroll = () => {
                try {
                    const scroller = this.$refs.msgScroller as any;
                    const anchor = this.$refs.bottomAnchor as any;
                    const dom: any = (typeof $dom !== 'undefined' ? $dom : (globalThis as any).$dom);
                    if (dom && typeof dom.scrollToElement === 'function' && anchor) {
                        dom.scrollToElement(anchor, { offset: 0, animated: false });
                    } else if (scroller) {
                        if (typeof scroller.scrollTo === 'function') {
                            scroller.scrollTo({ offset: 100000, x: 0, y: 100000, animated: false });
                        } else if (scroller.$el && typeof scroller.$el.scrollTo === 'function') {
                            scroller.$el.scrollTo({ offset: 100000, x: 0, y: 100000, animated: false });
                        }
                    }
                } catch {
                    // 忽略滚动异常
                }
            };
            [0, 80, 240].forEach((delay) => setTimeout(doScroll, delay));
        },

        formatTime(ms: number): string {
            if (!ms) { return ''; }
            const date = new Date(ms);
            const pad = (n: number) => String(n).padStart(2, '0');
            return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
        },
    },
});

export default openwebui;
