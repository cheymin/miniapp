// Copyright (C) 2025 Langning Chen
//
// This file is part of miniapp.
//
// miniapp is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// miniapp is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with miniapp.  If not, see <https://www.gnu.org/licenses/>.

import { defineComponent } from 'vue';
import { showError, showSuccess } from '../../components/ToastMessage';
import { loadPassword, savePassword } from '../../utils/password';
import { openSystemInput } from '../../utils/systemInput';
import { exec } from '../../utils/nativeShell';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../../utils/settingsStore';

export type appSettingsOptions = {};

const APP_VERSION = '3.3.1';
const LEGACY_CACHE = '/userdisk/.cheymin/player';
const TEMP_CACHE = '/tmp/cheymin-player';
const BAR_OPTIONS = [2000, 4000, 8000, 0];

const appSettings = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<appSettingsOptions>,
            hasPassword: false,
            version: APP_VERSION,
            galleryDir: DEFAULT_SETTINGS.galleryDir,
            viewerBarHideMs: DEFAULT_SETTINGS.viewerBarHideMs,
            viewerSwipe: DEFAULT_SETTINGS.viewerSwipe,
            transferPort: DEFAULT_SETTINGS.transferPort,
            transferRoot: DEFAULT_SETTINGS.transferRoot,
            keyboardMode: DEFAULT_SETTINGS.keyboardMode as 'system' | 'builtin',
            musicDownloadDir: DEFAULT_SETTINGS.musicDownloadDir,
        };
    },

    computed: {
        viewerBarLabel(): string {
            if (this.viewerBarHideMs <= 0) { return '永久隐藏'; }
            return `${Math.round(this.viewerBarHideMs / 1000)} 秒`;
        },
    },

    mounted() {
        this.refreshPasswordState();
        this.refreshSettings();
    },

    methods: {
        async refreshSettings() {
            const settings = await loadSettings(true);
            this.galleryDir = settings.galleryDir;
            this.viewerBarHideMs = settings.viewerBarHideMs;
            this.viewerSwipe = settings.viewerSwipe;
            this.transferPort = settings.transferPort;
            this.transferRoot = settings.transferRoot;
            this.keyboardMode = settings.keyboardMode;
            this.musicDownloadDir = settings.musicDownloadDir;
            this.$forceUpdate();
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
