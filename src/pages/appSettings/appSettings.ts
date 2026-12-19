// 设置页：移植 LoliAPP settings.vue 的侧栏导航 + 搜索 + 主面板卡片样式。

import { defineComponent } from 'vue';
import { showError, showSuccess, showWarning } from '../../components/ToastMessage';
import { loadPassword, savePassword } from '../../utils/password';
import { openSystemInput } from '../../utils/systemInput';
import { exec } from '../../utils/nativeShell';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../../utils/settingsStore';
import { APP_VERSION } from '../../utils/appInfo';
import { EMPTY_DEVICE_STATUS, DeviceStatus, formatMb, loadDeviceStatus } from '../../utils/deviceInfo';
import { DICT_DIR, downloadDictPreset, getDictDownloadState, getDictStatus, importUserDict } from '../../utils/pinyinDict';
import aiIcon from '../../../images/home/ai.png';
import appsIcon from '../../../images/home/apps.png';
import galleryIcon from '../../../images/home/gallery.png';
import keyboardIcon from '../../../images/home/keyboard.png';
import lockIcon from '../../../images/home/lock.png';
import musicIcon from '../../../images/home/music.png';
import storageIcon from '../../../images/home/storage.png';
import transferIcon from '../../../images/home/transfer.png';
import updateIcon from '../../../images/home/update.png';
import aboutIcon from '../../../images/home/about.png';
import webuiIcon from '../../../images/home/webui.png';
import searchIcon from '../../../images/settings/search.png';

export interface appSettingsOptions {
    section?: string;
}

const LEGACY_CACHE = '/userdisk/.cheymin/player';
const TEMP_CACHE = '/tmp/cheymin-player';
const BAR_OPTIONS = [2000, 4000, 8000, 0];

const appSettings = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<appSettingsOptions>,
            hasPassword: false,
            version: APP_VERSION,
            icons: {
                ai: aiIcon,
                apps: appsIcon,
                gallery: galleryIcon,
                keyboard: keyboardIcon,
                lock: lockIcon,
                music: musicIcon,
                storage: storageIcon,
                transfer: transferIcon,
                update: updateIcon,
                about: aboutIcon,
                webui: webuiIcon,
                search: searchIcon,
            },
            dictDir: DICT_DIR,
            dictStatusText: '正在检测词库…',
            dictReady: false,
            dictDownload: getDictDownloadState(),
            dictPollTimer: null as any,
            searchKeyword: '',
            activeSection: 'info',
            galleryDir: DEFAULT_SETTINGS.galleryDir,
            viewerBarHideMs: DEFAULT_SETTINGS.viewerBarHideMs,
            viewerSwipe: DEFAULT_SETTINGS.viewerSwipe,
            transferPort: DEFAULT_SETTINGS.transferPort,
            transferRoot: DEFAULT_SETTINGS.transferRoot,
            transferAllowFolder: DEFAULT_SETTINGS.transferAllowFolder,
            webuiPort: DEFAULT_SETTINGS.webuiPort,
            keyboardMode: DEFAULT_SETTINGS.keyboardMode as 'system' | 'builtin',
            musicDownloadDir: DEFAULT_SETTINGS.musicDownloadDir,
            musicSource: DEFAULT_SETTINGS.musicSource as 'netease' | 'gqh',
            desktopBackground: '',
            lastBackground: null as string | null,
            infoLoading: false,
            device: { ...EMPTY_DEVICE_STATUS } as DeviceStatus,
            navItems: [
                { id: 'info', title: '设备信息', subtitle: '系统运行状态', icon: appsIcon, keywords: '设备 型号 电量 存储 内存 ip 系统 设备id 状态 信息 刷新' },
                { id: 'appearance', title: '外观', subtitle: '桌面背景与个性化', icon: galleryIcon, keywords: '外观 桌面 背景 图片 个性化 壁纸' },
                { id: 'security', title: '应用锁', subtitle: '启动密码与安全', icon: lockIcon, keywords: '安全 应用锁 密码 锁定 解锁' },
                { id: 'ai', title: 'AI 助手', subtitle: '模型与接口', icon: aiIcon, keywords: 'ai 助手 模型 接口 api key 密钥 地址 基础url' },
                { id: 'gallery', title: '图库与图片', subtitle: '目录与查看器', icon: galleryIcon, keywords: '图库 图片 默认目录 查看器 工具条 自动隐藏 滑动 切换' },
                { id: 'music', title: '音乐', subtitle: '下载目录与音源', icon: musicIcon, keywords: '音乐 下载 目录 音源 网易云 歌曲海' },
                { id: 'transfer', title: '文件快传', subtitle: '局域网共享与网页', icon: transferIcon, keywords: '快传 局域网 共享 目录 端口 网页 上传 下载' },
                { id: 'webui', title: 'WebUI', subtitle: '局域网网页版应用', icon: webuiIcon, keywords: 'webui 网页 局域网 7890 ai 对话' },
                { id: 'input', title: '输入', subtitle: '键盘与词库', icon: keyboardIcon, keywords: '输入 键盘 系统 自带 拼音 中文 英文 词库 导入' },
                { id: 'storage', title: '存储', subtitle: '缓存与清理', icon: storageIcon, keywords: '存储 清理 缓存 空间 删除' },
                { id: 'update', title: '软件更新', subtitle: '版本与安装包', icon: updateIcon, keywords: '更新 版本 软件 检查 安装包 github 升级' },
                { id: 'about', title: '关于', subtitle: 'Pentool 与致谢', icon: aboutIcon, keywords: '关于 版本 致谢 开源 pentool 鸣谢' },
            ],
        };
    },

    computed: {
        viewerBarLabel(): string {
            if (this.viewerBarHideMs <= 0) { return '永久隐藏'; }
            return `${Math.round(this.viewerBarHideMs / 1000)} 秒`;
        },

        viewerBarAutoHide(): boolean {
            return this.viewerBarHideMs > 0;
        },

        batteryText(): string {
            return this.device.battery > 0 ? `${this.device.battery}%` : '--';
        },

        storageText(): string {
            if (!this.device.storageTotalMb) { return '--'; }
            return `${formatMb(this.device.storageFreeMb)} / ${formatMb(this.device.storageTotalMb)}`;
        },

        memoryText(): string {
            if (!this.device.memoryTotalMb) { return '--'; }
            return `${formatMb(this.device.memoryFreeMb)} / ${formatMb(this.device.memoryTotalMb)}`;
        },

        filteredNavs(): any[] {
            const keyword = (this.searchKeyword || '').trim().toLowerCase();
            if (!keyword) { return this.navItems; }
            return this.navItems.filter((item: any) => {
                const haystack = `${item.title} ${item.subtitle} ${item.keywords}`.toLowerCase();
                return haystack.indexOf(keyword) >= 0;
            });
        },

        currentNav(): any {
            const found = this.navItems.find((item: any) => item.id === this.activeSection);
            return found || this.navItems[0];
        },

        keyboardLabel(): string {
            return this.keyboardMode === 'builtin' ? '自带键盘' : '系统键盘';
        },

        musicSourceLabel(): string {
            return this.musicSource === 'gqh' ? '歌曲海' : '网易云';
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as appSettingsOptions;
        if (options && options.section && this.navItems.some((item: any) => item.id === options.section)) {
            this.activeSection = options.section;
        }
        this.refreshPasswordState();
        this.refreshSettings();
        this.loadDeviceInfo();
        this.refreshDictStatus();
        this.startDictPolling();
    },

    unmounted() {
        if (this.dictPollTimer) {
            clearInterval(this.dictPollTimer);
            this.dictPollTimer = null;
        }
    },

    onShow() {
        this.refreshSettings();
        this.refreshDictStatus();
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        matchRow(text: string): boolean {
            const keyword = (this.searchKeyword || '').trim().toLowerCase();
            if (!keyword) { return true; }
            return text.toLowerCase().indexOf(keyword) >= 0;
        },

        selectNav(id: string) {
            this.activeSection = id;
            this.searchKeyword = '';
            this.$forceUpdate();
        },

        editSearch() {
            openSystemInput(
                () => this.searchKeyword,
                (value) => {
                    this.searchKeyword = value.trim();
                    const keyword = this.searchKeyword.toLowerCase();
                    if (keyword) {
                        const list = this.filteredNavs;
                        if (list.length && !list.some((item: any) => item.id === this.activeSection)) {
                            this.activeSection = list[0].id;
                        }
                    }
                    this.$forceUpdate();
                }
            );
        },

        clearSearch() {
            this.searchKeyword = '';
            this.$forceUpdate();
        },

        async refreshSettings() {
            const settings = await loadSettings(true);
            this.galleryDir = settings.galleryDir;
            this.viewerBarHideMs = settings.viewerBarHideMs;
            this.viewerSwipe = settings.viewerSwipe;
            this.transferPort = settings.transferPort;
            this.transferRoot = settings.transferRoot;
            this.transferAllowFolder = settings.transferAllowFolder;
            this.webuiPort = settings.webuiPort;
            this.keyboardMode = settings.keyboardMode;
            this.musicDownloadDir = settings.musicDownloadDir;
            this.musicSource = settings.musicSource;
            this.desktopBackground = settings.desktopBackground;
            if (this.lastBackground !== null && this.lastBackground !== this.desktopBackground) {
                showSuccess('已设为桌面背景');
            }
            this.lastBackground = this.desktopBackground;
            this.$forceUpdate();
        },

        async loadDeviceInfo() {
            if (this.infoLoading) { return; }
            this.infoLoading = true;
            this.$forceUpdate();
            try {
                this.device = await loadDeviceStatus();
            } finally {
                this.infoLoading = false;
                this.$forceUpdate();
            }
        },

        editGalleryDir() {
            openSystemInput(
                () => this.galleryDir,
                async (value) => {
                    const target = value.trim();
                    if (!target) { return; }
                    try {
                        await saveSettings({ galleryDir: target });
                        this.galleryDir = target;
                        showSuccess('默认目录已保存');
                    } catch (e) {
                        showError(`保存失败: ${e}`);
                    }
                },
                (value) => {
                    if (!value.trim()) { return '请输入目录路径'; }
                    if (!value.trim().startsWith('/')) { return '请输入绝对路径'; }
                }
            );
        },

        async cycleViewerBar() {
            const index = BAR_OPTIONS.indexOf(this.viewerBarHideMs);
            const next = BAR_OPTIONS[(index + 1) % BAR_OPTIONS.length];
            try {
                await saveSettings({ viewerBarHideMs: next });
                this.viewerBarHideMs = next;
                this.$forceUpdate();
                showSuccess(next <= 0 ? '工具条已永久隐藏' : `工具条将在 ${next / 1000} 秒后隐藏`);
            } catch (e) {
                showError(`保存失败: ${e}`);
            }
        },

        async toggleViewerBarAutoHide() {
            const next = this.viewerBarHideMs > 0 ? 0 : 2000;
            try {
                await saveSettings({ viewerBarHideMs: next });
                this.viewerBarHideMs = next;
                this.$forceUpdate();
            } catch (e) {
                showError(`保存失败: ${e}`);
            }
        },

        togglePasswordLock() {
            if (this.hasPassword) {
                this.clearPassword();
            } else {
                this.editPassword();
            }
        },

        async toggleViewerSwipe() {
            try {
                await saveSettings({ viewerSwipe: !this.viewerSwipe });
                this.viewerSwipe = !this.viewerSwipe;
                this.$forceUpdate();
            } catch (e) {
                showError(`保存失败: ${e}`);
            }
        },

        async toggleKeyboard() {
            const next = this.keyboardMode === 'builtin' ? 'system' : 'builtin';
            try {
                await saveSettings({ keyboardMode: next });
                this.keyboardMode = next;
                this.$forceUpdate();
                showSuccess(next === 'builtin' ? '已切换到自带键盘' : '已切换到系统键盘');
            } catch (e) {
                showError(`保存失败: ${e}`);
            }
        },

        async toggleMusicSource() {
            const next = this.musicSource === 'gqh' ? 'netease' : 'gqh';
            try {
                await saveSettings({ musicSource: next });
                this.musicSource = next;
                this.$forceUpdate();
                showSuccess(`默认音源：${next === 'gqh' ? '歌曲海' : '网易云'}`);
            } catch (e) {
                showError(`保存失败: ${e}`);
            }
        },

        editMusicDownloadDir() {
            openSystemInput(
                () => this.musicDownloadDir,
                async (value) => {
                    const target = value.trim();
                    if (!target) { return; }
                    try {
                        await saveSettings({ musicDownloadDir: target });
                        this.musicDownloadDir = target;
                        showSuccess('音乐下载目录已保存');
                    } catch (e) {
                        showError(`保存失败: ${e}`);
                    }
                },
                (value) => {
                    if (!value.trim()) { return '请输入目录路径'; }
                    if (!value.trim().startsWith('/')) { return '请输入绝对路径'; }
                }
            );
        },

        editTransferRoot() {
            openSystemInput(
                () => this.transferRoot,
                async (value) => {
                    const target = value.trim();
                    if (!target) { return; }
                    try {
                        await saveSettings({ transferRoot: target });
                        this.transferRoot = target;
                        showSuccess('共享目录已保存');
                    } catch (e) {
                        showError(`保存失败: ${e}`);
                    }
                },
                (value) => {
                    if (!value.trim().startsWith('/')) { return '请输入绝对路径'; }
                }
            );
        },

        async toggleTransferFolder() {
            const next = !this.transferAllowFolder;
            try {
                await saveSettings({ transferAllowFolder: next });
                this.transferAllowFolder = next;
                this.$forceUpdate();
                showSuccess(next ? '已允许网页端上传文件夹' : '已禁止网页端上传文件夹');
            } catch (e) {
                showError(`保存失败: ${e}`);
            }
        },

        editTransferPort() {
            openSystemInput(
                () => String(this.transferPort),
                async (value) => {
                    const port = Number(value.trim());
                    if (!Number.isFinite(port)) { return; }
                    try {
                        await saveSettings({ transferPort: port });
                        this.transferPort = port;
                        showSuccess('快传端口已保存');
                    } catch (e) {
                        showError(`保存失败: ${e}`);
                    }
                },
                (value) => {
                    const port = Number(value.trim());
                    if (!Number.isFinite(port) || port < 1024 || port > 65535) {
                        return '端口范围 1024-65535';
                    }
                }
            );
        },

        editDesktopBackground() {
            $falcon.navTo('gallery', { path: this.galleryDir, pickFor: 'desktopBackground' });
        },

        clearDesktopBackground() {
            saveSettings({ desktopBackground: '' }).then(() => {
                this.desktopBackground = '';
                this.$forceUpdate();
                showSuccess('已恢复默认背景');
            }).catch((e) => {
                showError(`保存失败: ${e}`);
            });
        },

        openTransfer() {
            $falcon.navTo('transfer', {});
        },

        async refreshPasswordState() {
            this.hasPassword = !!(await loadPassword());
        },

        editPassword() {
            openSystemInput(
                () => '',
                (value) => {
                    savePassword(value).then(() => {
                        this.hasPassword = true;
                        showSuccess('密码已设置');
                    }).catch((e) => {
                        showError(`保存密码失败: ${e}`);
                    });
                },
                (value) => {
                    if (!value) { return '密码不能为空'; }
                    if (value.length < 4) { return '密码至少 4 位'; }
                }
            );
        },

        clearPassword() {
            savePassword('').then(() => {
                this.hasPassword = false;
                showSuccess('密码已清除');
            }).catch((e) => {
                showError(`清除密码失败: ${e}`);
            });
        },

        openAiSettings(section?: string) {
            $falcon.navTo('aiSettings', { section: section || 'api' });
        },

        clearCache() {
            exec(`rm -rf ${LEGACY_CACHE} ${TEMP_CACHE} 2>/dev/null; true`).then(() => {
                showSuccess('缓存已清理');
            }).catch((e) => {
                showError(`清理失败: ${e}`);
            });
        },

        async refreshDictStatus() {
            try {
                const status = await getDictStatus();
                this.dictReady = !!status.ready;
                if (status.ready) {
                    this.dictStatusText = status.source
                        ? `已就绪：${status.source}`
                        : '已就绪';
                } else if (status.building) {
                    this.dictStatusText = '正在构建词库索引…';
                } else if (status.source) {
                    this.dictStatusText = `检测到词库 ${status.source}，尚未构建索引`;
                } else {
                    this.dictStatusText = `未导入词库，请放入 ${DICT_DIR} 或点击导入`;
                }
            } catch {
                this.dictStatusText = `未导入词库，请放入 ${DICT_DIR}`;
            }
            this.$forceUpdate();
        },

        startDictPolling() {
            if (this.dictPollTimer) { return; }
            const self = this;
            let wasActive = false;
            let lastMessage = '';
            this.dictPollTimer = setInterval(() => {
                const state = getDictDownloadState();
                self.dictDownload = state;
                if (wasActive && !state.active) {
                    self.refreshDictStatus();
                }
                if (state.message !== lastMessage) {
                    lastMessage = state.message;
                    if (state.message.indexOf('构建') >= 0) { self.refreshDictStatus(); }
                }
                wasActive = state.active;
                self.$forceUpdate();
            }, 500);
        },

        async downloadPreset(id: string) {
            const state = getDictDownloadState();
            if (state.active) {
                showWarning('正在下载词库，请稍候');
                return;
            }
            this.dictDownload = getDictDownloadState();
            const result = await downloadDictPreset(id);
            this.dictDownload = getDictDownloadState();
            if (result.ok) {
                showSuccess('词库下载完成，正在构建索引');
                this.refreshDictStatus();
            } else {
                showError(result.error || '词库下载失败');
            }
            this.$forceUpdate();
        },

        formatDictSize(bytes: number): string {
            const value = Number(bytes) || 0;
            if (value >= 1024 * 1024) { return `${(value / 1024 / 1024).toFixed(1)}MB`; }
            if (value >= 1024) { return `${Math.round(value / 1024)}KB`; }
            return `${value}B`;
        },

        importDict() {
            openSystemInput(
                () => '',
                async (value) => {
                    const source = value.trim();
                    if (!source) { return; }
                    try {
                        const result = await importUserDict(source);
                        if (result.ok) {
                            showSuccess(`词库已导入：${result.name}`);
                            await this.refreshDictStatus();
                        } else {
                            showError(result.error || '导入失败');
                        }
                    } catch (e) {
                        showError(`导入失败: ${e}`);
                    }
                },
                (value) => {
                    if (!value.trim()) { return '请输入词库文件路径'; }
                    if (!value.trim().startsWith('/')) { return '请输入绝对路径'; }
                }
            );
        },

        openWebUI() {
            $falcon.navTo('webui', {});
        },

        editWebuiPort() {
            openSystemInput(
                () => String(this.webuiPort),
                async (value) => {
                    const port = Number(value.trim());
                    if (!Number.isFinite(port)) { return; }
                    try {
                        await saveSettings({ webuiPort: port });
                        this.webuiPort = port;
                        showSuccess('WebUI 默认端口已保存');
                    } catch (e) {
                        showError(`保存失败: ${e}`);
                    }
                },
                (value) => {
                    const port = Number(value.trim());
                    if (!Number.isFinite(port) || port < 1024 || port > 65535) { return '端口范围 1024-65535'; }
                }
            );
        },

        openAbout() {
            $falcon.navTo('about', {});
        },

        openUpdate() {
            $falcon.navTo('update', {});
        },
    },
});

export default appSettings;
