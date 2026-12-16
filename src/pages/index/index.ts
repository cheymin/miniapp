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
import { loadPassword, verifyPassword } from '../../utils/password';
import { openSystemInput } from '../../utils/systemInput';
import { exec } from '../../utils/nativeShell';
import { getCachedScreenSize, getScreenSize } from '../../utils/device';
import { loadSettings } from '../../utils/settingsStore';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { APP_VERSION } from '../../utils/appInfo';
import { EMPTY_DEVICE_STATUS, DeviceStatus, formatMb, loadDeviceStatus } from '../../utils/deviceInfo';
import aiIcon from '../../../images/home/ai.png';
import imageIcon from '../../../images/home/image.png';
import fileIcon from '../../../images/home/file.png';
import videoIcon from '../../../images/home/video.png';
import updateIcon from '../../../images/home/update.png';
import settingsIcon from '../../../images/home/settings.png';

export type indexOptions = {};

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const SWIPE_THRESHOLD = 36;
const SWIPE_VELOCITY = 0.45;

const index = defineComponent({
    data() {
        const screen = getCachedScreenSize();
        return {
            $page: {} as FalconPage<indexOptions>,
            checking: true,
            locked: false,
            passwordHash: '',
            version: APP_VERSION,
            clockTime: '00:00',
            clockDate: '',
            clockTimer: null as number | null,

            page: 0,
            screenWidth: screen.width,
            screenHeight: screen.height,
            // 0 = 时钟页，-screenHeight = 应用页
            offsetY: 0,
            dragging: false,
            animating: false,
            animTimer: null as number | null,
            appsKey: 0,
            pressedKey: '',
            touchStartY: 0,
            touchLastY: 0,
            touchStartAt: 0,
            bgUrl: '',
            device: { ...EMPTY_DEVICE_STATUS } as DeviceStatus,

            apps: [
                { key: 'ai', name: 'AI 助手', icon: aiIcon, theme: 'theme-ai' },
                { key: 'gallery', name: '图库', icon: imageIcon, theme: 'theme-image' },
                { key: 'file', name: '文件', icon: fileIcon, theme: 'theme-file' },
                { key: 'music', name: '音乐', glyph: '音', theme: 'theme-music' },
                { key: 'video', name: '视频', icon: videoIcon, theme: 'theme-video' },
                { key: 'terminal', name: '终端', glyph: '>_', theme: 'theme-terminal' },
                { key: 'appsManage', name: '应用', glyph: '应', theme: 'theme-apps' },
                { key: 'update', name: '更新', icon: updateIcon, theme: 'theme-update' },
                { key: 'settings', name: '设置', icon: settingsIcon, theme: 'theme-settings' },
                { key: 'lock', name: '锁屏', glyph: '锁', theme: 'theme-lock' },
            ],
        };
    },

    computed: {
        // 0 → 1 的翻页进度，用来做时钟缩放/变暗的视差
        swipeProgress(): number {
            if (this.screenHeight <= 0) { return 0; }
            const value = -this.offsetY / this.screenHeight;
            return Math.max(0, Math.min(1, value));
        },

        clockStyle(): any {
            const progress = this.swipeProgress;
            return {
                transform: `translateY(${Math.round(this.offsetY)}px) scale(${(1 - progress * 0.06).toFixed(3)})`,
                opacity: String(1 - progress * 0.35),
            };
        },

        appsStyle(): any {
            const translate = Math.round(this.offsetY + this.screenHeight);
            return {
                transform: `translateY(${translate}px)`,
            };
        },

        pageClass(): string {
            return this.dragging ? 'page page-drag' : 'page page-anim';
        },

        bgStyle(): any {
            return {
                width: `${this.screenWidth}px`,
                height: `${this.screenHeight}px`,
            };
        },

        statusText(): string {
            const parts: string[] = [];
            if (this.device.battery > 0) { parts.push(`电量 ${this.device.battery}%`); }
            if (this.device.storageTotalMb > 0) {
                parts.push(`可用 ${formatMb(this.device.storageFreeMb)}`);
            }
            return parts.length ? parts.join(' · ') : 'Pentool 工具箱';
        },
    },

    mounted() {
        // 旧版本把抽帧写在 /userdisk，这里主动清掉，避免占用用户空间。
        try {
            exec('rm -rf /userdisk/.cheymin/player 2>/dev/null; true').catch(() => undefined);
        } catch {
            // Shell 不可用时忽略
        }
        getScreenSize().then((size) => {
            this.screenWidth = size.width;
            this.screenHeight = size.height;
            if (this.page === 1) {
                this.offsetY = -this.screenHeight;
            }
            this.$forceUpdate();
        }).catch(() => undefined);
        this.checkLock();
        this.updateClock();
        this.clockTimer = setInterval(() => this.updateClock(), 1000);
        this.loadDesktopSettings();
    },

    onShow() {
        this.loadDesktopSettings();
        this.updateClock();
    },

    unmounted() {
        if (this.clockTimer !== null) {
            clearInterval(this.clockTimer);
            this.clockTimer = null;
        }
        if (this.animTimer !== null) {
            clearInterval(this.animTimer);
            this.animTimer = null;
        }
    },

    methods: {
        async loadDesktopSettings() {
            try {
                const settings = await loadSettings(true);
                this.bgUrl = settings.desktopBackground
                    ? normalizeImageUrl(settings.desktopBackground)
                    : '';
                this.$forceUpdate();
            } catch {
                this.bgUrl = '';
            }
            loadDeviceStatus().then((status) => {
                this.device = status;
                this.$forceUpdate();
            }).catch(() => undefined);
        },

        pressStart(key: string) {
            this.pressedKey = key;
            this.$forceUpdate();
        },

        pressEnd() {
            if (!this.pressedKey) { return; }
            this.pressedKey = '';
            this.$forceUpdate();
        },

        updateClock() {
            const now = new Date();
            this.clockTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            this.clockDate = `${now.getMonth() + 1} 月 ${now.getDate()} 日 ${WEEKDAYS[now.getDay()]}`;
        },

        async checkLock() {
            this.passwordHash = await loadPassword();
            this.locked = !!this.passwordHash;
            this.checking = false;
        },

        unlock() {
            openSystemInput(
                () => '',
                (value) => {
                    if (verifyPassword(value, this.passwordHash)) {
                        this.locked = false;
                        showSuccess('已解锁');
                    } else {
                        showError('密码错误');
                    }
                },
                (value) => {
                    if (!value) { return '请输入密码'; }
                }
            );
        },

        goPage(target: number) {
            if (this.page === target) { return; }
            const height = this.screenHeight || 170;
            this.page = target;
            if (target === 1) {
                this.appsKey += 1;
            }
            this.animateOffsetTo(target === 1 ? -height : 0);
        },

        // 用定时器做缓动，不依赖 Weex 的 transition 支持
        animateOffsetTo(target: number, onDone?: () => void) {
            if (this.animTimer !== null) {
                clearInterval(this.animTimer);
                this.animTimer = null;
            }
            const start = this.offsetY;
            const distance = target - start;
            if (Math.abs(distance) < 1) {
                this.offsetY = target;
                this.animating = false;
                this.$forceUpdate();
                if (onDone) { onDone(); }
                return;
            }

            this.animating = true;
            const steps = 12;
            let step = 0;
            this.animTimer = setInterval(() => {
                step += 1;
                const progress = Math.min(1, step / steps);
                const eased = 1 - Math.pow(1 - progress, 3);
                this.offsetY = start + distance * eased;
                this.$forceUpdate();
                if (step >= steps) {
                    if (this.animTimer !== null) {
                        clearInterval(this.animTimer);
                        this.animTimer = null;
                    }
                    this.offsetY = target;
                    this.animating = false;
                    this.$forceUpdate();
                    if (onDone) { onDone(); }
                }
            }, 16) as unknown as number;
        },

        touchY(event: any): number {
            const list = (event && (event.touches || event.changedTouches)) || [];
            const point = list[0] || (event && event.detail) || {};
            const value = point.clientY !== undefined ? point.clientY : (point.pageY !== undefined ? point.pageY : point.screenY);
            return Number(value) || 0;
        },

        onTouchStart(event: any) {
            if (this.locked || this.checking) { return; }
            this.touchStartY = this.touchY(event);
            this.touchLastY = this.touchStartY;
            this.touchStartAt = Date.now();
            this.dragging = true;
        },

        onTouchMove(event: any) {
            if (!this.dragging) { return; }
            const height = this.screenHeight || 170;
            const current = this.touchY(event);
            this.touchLastY = current;
            const base = this.page === 1 ? -height : 0;
            let next = base + (current - this.touchStartY);

            // 越界阻尼，翻到头时仍有跟手感
            if (next > 0) {
                next *= 0.32;
            } else if (next < -height) {
                next = -height + (next + height) * 0.32;
            }
            this.offsetY = next;
            this.$forceUpdate();
        },

        onTouchEnd(event: any) {
            if (!this.dragging) { return; }
            this.dragging = false;

            const height = this.screenHeight || 170;
            const endY = this.touchY(event) || this.touchLastY;
            const delta = endY - this.touchStartY;
            const elapsed = Math.max(1, Date.now() - this.touchStartAt);
            const velocity = delta / elapsed;

            const shouldNext = this.page === 0
                && (delta <= -SWIPE_THRESHOLD || velocity <= -SWIPE_VELOCITY);
            const shouldPrev = this.page === 1
                && (delta >= SWIPE_THRESHOLD || velocity >= SWIPE_VELOCITY);

            if (shouldNext) {
                this.goPage(1);
            } else if (shouldPrev) {
                this.goPage(0);
            } else {
                // 回弹
                this.animateOffsetTo(this.page === 1 ? -height : 0);
            }
        },

        openApp(key: string) {
            switch (key) {
                case 'ai':
                    $falcon.navTo('ai', {});
                    break;
                case 'gallery':
                    $falcon.navTo('gallery', {});
                    break;
                case 'file':
                    $falcon.navTo('fileManager', {});
                    break;
                case 'music':
                    $falcon.navTo('music', {});
                    break;
                case 'video':
                    this.openVideoPlayer();
                    break;
                case 'terminal':
                    $falcon.navTo('terminal', {});
                    break;
                case 'appsManage':
                    $falcon.navTo('appsManage', {});
                    break;
                case 'lock':
                    this.lockNow();
                    break;
                case 'update':
                    $falcon.navTo('update', {});
                    break;
                case 'settings':
                    $falcon.navTo('appSettings', {});
                    break;
            }
        },

        lockNow() {
            if (!this.passwordHash) {
                showError('请先在设置中创建应用锁密码');
                $falcon.navTo('appSettings', {});
                return;
            }
            this.locked = true;
            this.$forceUpdate();
        },

        openVideoPlayer() {
            openSystemInput(
                () => '',
                (value) => {
                    const target = value.trim();
                    if (!target) { return; }
                    $falcon.navTo('videoPlayer', { path: target });
                },
                (value) => {
                    if (!value.trim()) { return '请输入视频路径或链接'; }
                }
            );
        },
    },
});

export default index;
