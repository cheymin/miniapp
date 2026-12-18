// AI 设置页：现代 Loli 风格双栏布局，按分支切换 API / 模型 / 参数 / 提示词 / 存储。

import { defineComponent } from 'vue';
import { AI } from 'langningchen';
import { showError, showSuccess } from '../../components/ToastMessage';
import { hideLoading, showLoading } from '../../components/Loading';
import { openSystemInput } from '../../utils/systemInput';
import aiIcon from '../../../images/home/ai.png';
import settingsIcon from '../../../images/home/settings.png';
import browserIcon from '../../../images/home/browser.png';
import storageIcon from '../../../images/home/storage.png';
import fileIcon from '../../../images/home/file.png';
import lockIcon from '../../../images/home/lock.png';

export type aiSettingsOptions = {
    section?: string;
};

const aiSettings = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<aiSettingsOptions>,
            activeSection: 'api',
            apiKey: '',
            baseUrl: '',
            modelName: '',

            maxTokens: 1000,
            temperature: 0.7,
            topP: 1.0,
            systemPrompt: '',

            availableModels: [] as string[],
            modelsLoading: false,
            hasLegacy: false,
            migrating: false,
            saveState: '已同步',
            icons: {
                ai: aiIcon,
                settings: settingsIcon,
                browser: browserIcon,
                storage: storageIcon,
                file: fileIcon,
                lock: lockIcon,
            },
            navItems: [
                { id: 'api', title: '接口配置', subtitle: 'API 密钥与地址', icon: aiIcon, keywords: 'api key 密钥 base url 地址 接口' },
                { id: 'model', title: '模型选择', subtitle: '当前模型与列表', icon: browserIcon, keywords: '模型 model 列表 刷新 切换' },
                { id: 'params', title: '生成参数', subtitle: '温度 / TopP / 长度', icon: settingsIcon, keywords: '温度 temperature top p 最大长度 tokens 参数' },
                { id: 'prompt', title: '系统提示词', subtitle: '助手角色设定', icon: fileIcon, keywords: '系统提示词 prompt 角色 设定' },
                { id: 'storage', title: '对话存储', subtitle: 'JSON 文件与迁移', icon: storageIcon, keywords: '存储 json 对话 迁移 数据库 chat 目录' },
            ],
        };
    },

    computed: {
        currentNav(): any {
            return this.navItems.find((item: any) => item.id === this.activeSection) || this.navItems[0];
        },

        maskedKey(): string {
            if (!this.apiKey) { return '未设置'; }
            return this.apiKey.split('').map(() => '*').join('');
        },

        keySummary(): string {
            return this.apiKey ? `已设置（${this.apiKey.length} 位）` : '未设置 API 密钥';
        },

        modelSummary(): string {
            return this.modelName || '未选择模型';
        },

        paramsSummary(): string {
            return `温度 ${this.temperature.toFixed(1)} · TopP ${this.topP.toFixed(1)} · ${this.maxTokens} tokens`;
        },

        promptSummary(): string {
            const text = (this.systemPrompt || '').trim();
            return text ? text.slice(0, 40) : '未设置系统提示词';
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as aiSettingsOptions;
        if (options && options.section && this.navItems.some((item: any) => item.id === options.section)) {
            this.activeSection = options.section;
        }
        try {
            AI.initialize();
            this.loadSettings();
            this.refreshLegacy();
        } catch (e) {
            showError(e as string || 'AI 初始化失败');
        }
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        selectNav(id: string) {
            this.activeSection = id;
            this.$forceUpdate();
        },

        loadSettings() {
            try {
                const settings = AI.getSettings();
                this.apiKey = settings.apiKey || '';
                this.baseUrl = settings.baseUrl || '';
                this.modelName = settings.modelName || '';
                this.temperature = Number(settings.temperature) || 0.7;
                this.topP = Number(settings.topP) || 1.0;
                this.maxTokens = Number(settings.maxTokens) || 1000;
                this.systemPrompt = settings.systemPrompt || '';
                this.saveState = '已同步';
                this.$forceUpdate();
            } catch (e) {
                showError(e as string || '加载设置失败');
            }
        },

        persist(silent = true) {
            try {
                let url = (this.baseUrl || '').trim();
                if (url && !url.endsWith('/')) { url += '/'; }
                this.baseUrl = url;
                AI.setSettings(
                    this.apiKey,
                    this.baseUrl,
                    this.modelName,
                    Math.max(1, Math.round(this.maxTokens)),
                    Math.min(1, Math.max(0, this.temperature)),
                    Math.min(1, Math.max(0, this.topP)),
                    this.systemPrompt
                );
                this.saveState = '已自动保存';
                this.$forceUpdate();
                if (!silent) { showSuccess('AI 设置已保存'); }
            } catch (e) {
                this.saveState = '保存失败';
                showError(e as string || '保存设置失败');
            }
        },

        refreshLegacy() {
            try {
                this.hasLegacy = !!AI.hasLegacyData();
            } catch {
                this.hasLegacy = false;
            }
            this.$forceUpdate();
        },

        async migrateLegacy() {
            if (this.migrating) { return; }
            this.migrating = true;
            this.$forceUpdate();
            try {
                const result = await AI.migrateLegacy();
                this.hasLegacy = !!AI.hasLegacyData();
                this.loadSettings();
                if (result && result.migrated) {
                    showSuccess(`已迁移 ${result.conversations} 个对话到 JSON`);
                } else {
                    this.refreshLegacy();
                    showError('未找到可迁移的旧数据库');
                }
            } catch (e) {
                showError(e as string || '迁移失败');
            } finally {
                this.migrating = false;
                this.$forceUpdate();
            }
        },

        refreshModels() {
            if (this.modelsLoading) { return; }
            this.modelsLoading = true;
            this.$forceUpdate();
            showLoading();
            AI.getModels().then((models) => {
                this.availableModels = models || [];
                if (!this.modelName && this.availableModels.length) {
                    this.modelName = this.availableModels[0];
                    this.persist();
                }
            }).catch((e) => {
                showError(`获取模型列表失败: ${e}`);
            }).finally(() => {
                hideLoading();
                this.modelsLoading = false;
                this.$forceUpdate();
            });
        },

        selectModel(model: string) {
            this.modelName = model;
            this.persist();
        },

        editApiKey() {
            openSystemInput(
                () => this.apiKey,
                (value) => { this.apiKey = value.trim(); this.persist(); }
            );
        },

        editBaseUrl() {
            openSystemInput(
                () => this.baseUrl,
                (value) => {
                    let url = value.trim();
                    if (url && !url.endsWith('/')) { url += '/'; }
                    this.baseUrl = url;
                    this.persist();
                },
                (value) => {
                    if (!/^https?:\/\//i.test(value.trim())) { return '基础 URL 需要以 http 或 https 开头'; }
                }
            );
        },

        editModelName() {
            openSystemInput(
                () => this.modelName,
                (value) => { this.modelName = value.trim(); this.persist(); },
                (value) => {
                    if (!value.trim()) { return '模型名称不能为空'; }
                }
            );
        },

        editMaxTokens() {
            openSystemInput(
                () => this.maxTokens.toString(),
                (value) => {
                    const parsed = parseInt(value, 10);
                    if (!Number.isFinite(parsed)) { return; }
                    this.maxTokens = parsed;
                    this.persist();
                },
                (value) => {
                    const parsed = parseInt(value, 10);
                    if (!Number.isFinite(parsed)) { return '请输入有效的数字'; }
                    if (parsed <= 0) { return 'Token 数量必须大于 0'; }
                    if (parsed > 200000) { return 'Token 数量过大'; }
                }
            );
        },

        editTemperature() {
            openSystemInput(
                () => this.temperature.toFixed(1),
                (value) => {
                    const parsed = parseFloat(value);
                    if (!Number.isFinite(parsed)) { return; }
                    this.temperature = parsed;
                    this.persist();
                },
                (value) => {
                    const parsed = parseFloat(value);
                    if (Number.isNaN(parsed)) { return '请输入有效的数字'; }
                    if (parsed < 0 || parsed > 1) { return '温度值必须在 0 到 1 之间'; }
                }
            );
        },

        editTopP() {
            openSystemInput(
                () => this.topP.toFixed(1),
                (value) => {
                    const parsed = parseFloat(value);
                    if (!Number.isFinite(parsed)) { return; }
                    this.topP = parsed;
                    this.persist();
                },
                (value) => {
                    const parsed = parseFloat(value);
                    if (Number.isNaN(parsed)) { return '请输入有效的数字'; }
                    if (parsed < 0 || parsed > 1) { return 'Top-P 值必须在 0 到 1 之间'; }
                }
            );
        },

        editSystemPrompt() {
            openSystemInput(
                () => this.systemPrompt,
                (value) => { this.systemPrompt = value; this.persist(); }
            );
        },
    }
});

export default aiSettings;
