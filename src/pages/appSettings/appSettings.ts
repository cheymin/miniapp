// 设置页：参考 LoliAPP 的搜索框 + 分组卡片布局，补充设备状态与桌面背景设置。

import { defineComponent } from 'vue';
import { showError, showSuccess } from '../../components/ToastMessage';
import { loadPassword, savePassword } from '../../utils/password';
import { openSystemInput } from '../../utils/systemInput';
import { exec } from '../../utils/nativeShell';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../../utils/settingsStore';
import { APP_VERSION } from '../../utils/appInfo';
import { EMPTY_DEVICE_STATUS, DeviceStatus, formatMb, loadDeviceStatus } from '../../utils/deviceInfo';

export type appSettingsOptions = {};

const LEGACY_CACHE = '/userdisk/.cheymin/player';
const TEMP_CACHE = '/tmp/cheymin-player';
const BAR_OPTIONS = [2000, 4000, 8000, 0];

const appSettings = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<appSettingsOptions>,
            hasPassword: false,
            version: APP_VERSION,
            searchKeyword: '',
            galleryDir: DEFAULT_SETTINGS.galleryDir,
            viewerBarHideMs: DEFAULT_SETTINGS.viewerBarHideMs,
            viewerSwipe: DEFAULT_SETTINGS.viewerSwipe,
            transferPort: DEFAULT_SETTINGS.transferPort,
            transferRoot: DEFAULT_SETTINGS.transferRoot,
            keyboardMode: DEFAULT_SETTINGS.keyboardMode as 'system' | 'builtin',
            musicDownloadDir: DEFAULT_SETTINGS.musicDownloadDir,
            desktopBackground: '',
            infoLoading: false,
            device: { ...EMPTY_DEVICE_STATUS } as DeviceStatus,
        };
    },

    computed: {
        viewerBarLabel(): string {
            if (this.viewerBarHideMs <= 0) { return '永久隐藏'; }
            return `${Math.round(this.viewerBarHideMs / 1000)} 秒`;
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

        hasSearchResult(): boolean {
            const keyword = (this.searchKeyword || '').trim().toLowerCase();
            if (!keyword) { return true; }
            const groups = [
                '状态与信息 设备信息 刷新',
                '外观 个性化 桌面背景 图片',
                '安全 应用锁 密码',
                'AI 助手 模型 接口 api',
                '图库 图片 默认目录 查看器 工具条 滑动',
                '文件快传 局域网 共享目录 网页',
                '音乐 下载目录 音源',
                '输入 键盘 系统 自带',
                '存储 清理 缓存',
                '关于 版本 更新 软件 检查',
            ];
            return groups.some((item) => item.toLowerCase().indexOf(keyword) >= 0);
        },
    },

    mounted() {
        this.refreshPasswordState();
        this.refreshSettings();
        this.loadDeviceInfo();
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        match(text: string): boolean {
            const keyword = (this.searchKeyword || '').trim().toLowerCase();
            if (!keyword) { return true; }
            return text.toLowerCase().indexOf(keyword) >= 0;
        },

        editSearch() {
            openSystemInput(
                () => this.searchKeyword,
                (value) => {
                    this.searchKeyword = value.trim();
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
            this.keyboardMode = settings.keyboardMode;
            this.musicDownloadDir = settings.musicDownloadDir;
            this.desktopBackground = settings.desktopBackground;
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

        editDesktopBackground() {
            openSystemInput(
                () => this.desktopBackground,
                async (value) => {
                    const target = value.trim();
                    try {
                        await saveSettings({ desktopBackground: target });
                        this.desktopBackground = target;
                        showSuccess(target ? '桌面背景已设置' : '已恢复默认背景');
                    } catch (e) {
                        showError(`保存失败: ${e}`);
                    }
                },
                (value) => {
                    const target = value.trim();
                    if (target && !target.startsWith('/')) { return '请输入绝对路径'; }
                }
            );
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

        openAiSettings() {
            $falcon.navTo('aiSettings', {});
        },

        clearCache() {
            exec(`rm -rf ${LEGACY_CACHE} ${TEMP_CACHE} 2>/dev/null; true`).then(() => {
                showSuccess('缓存已清理');
            }).catch((e) => {
                showError(`清理失败: ${e}`);
            });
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
