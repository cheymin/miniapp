// 桌面主页：移植 LoliAPP desktop.vue 结构（横向应用栏 + 消息区 + 时钟 + 第二屏媒体卡片）。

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
import galleryIcon from '../../../images/home/gallery.png';
import fileIcon from '../../../images/home/file.png';
import musicIcon from '../../../images/home/music.png';
import browserIcon from '../../../images/home/browser.png';
import terminalIcon from '../../../images/home/terminal.png';
import transferIcon from '../../../images/home/transfer.png';
import appsIcon from '../../../images/home/apps.png';
import updateIcon from '../../../images/home/update.png';
import settingsIcon from '../../../images/home/settings.png';
import lockIcon from '../../../images/home/lock.png';
import webuiIcon from '../../../images/home/webui.png';
import defaultBg from '../../../images/desktop/loli_bg.png';
import appIcon from '../../../app_icon.png';

export type indexOptions = {};

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const SWIPE_THRESHOLD = 36;
const SWIPE_VELOCITY = 0.45;
const CLOCK_COLUMN = 172;

const index = defineComponent({
    data() {
        const screen = getCachedScreenSize();
        return {
            $page: {} as FalconPage<indexOptions>,
            checking: true,
            locked: false,
            passwordHash: '',
            version: APP_VERSION,
            lockIcon: lockIcon,
            webuiIcon: webuiIcon,
            clockTime: '00:00',
            clockDate: '',
            clockTimer: null as number | null,

            showStartupCover: true,
            startupLeaving: false,
            startupTimer: null as number | null,
            startupFadeTimer: null as number | null,

            page: 0,
            sliderIndex: 0,
            lockDesktop: false,
            startupCoverOpacity: 1,
            startupIconScale: 1,
            screenWidth: screen.width,
            screenHeight: screen.height,
            // 0 = 桌面主屏，-screenHeight = 第二屏
            offsetY: 0,
            dragging: false,
            animating: false,
            animTimer: null as number | null,
            appsKey: 0,
            pressedKey: '',
            touchStartX: 0,
            touchStartY: 0,
            touchLastY: 0,
            touchAxis: '' as '' | 'v' | 'h',
            touchStartAt: 0,
            bgUrl: defaultBg,
            cover: musicIcon,
            appIcon,
            device: { ...EMPTY_DEVICE_STATUS } as DeviceStatus,

            apps: [
                { key: 'ai', name: 'AI 助手', icon: aiIcon },
                { key: 'gallery', name: '图库', icon: galleryIcon },
                { key: 'file', name: '文件', icon: fileIcon },
                { key: 'music', name: '音乐', icon: musicIcon },
                { key: 'browser', name: '浏览器', icon: browserIcon },
                { key: 'terminal', name: '终端', icon: terminalIcon },
                { key: 'transfer', name: '快传', icon: transferIcon },
                { key: 'appsManage', name: '应用', icon: appsIcon },
                { key: 'update', name: '更新', icon: updateIcon },
                { key: 'settings', name: '设置', icon: settingsIcon },
                { key: 'webui', name: 'WebUI', icon: webuiIcon },
                { key: 'lock', name: '锁屏', icon: lockIcon },
            ],
        };
    },

    computed: {
        swipeProgress(): number {
            if (this.screenHeight <= 0) { return 0; }
            const value = -this.offsetY / this.screenHeight;
            return Math.max(0, Math.min(1, value));
        },

        leftWidth(): number {
            return Math.max(120, this.screenWidth - 16 - 8 - CLOCK_COLUMN);
        },

        appListWidth(): number {
            return this.apps.length * 68 + 8;
        },

        homeStyle(): any {
            return {
                transform: `translateY(${Math.round(this.offsetY)}px)`,
            };
        },

        mediaStyle(): any {
            return {
                transform: `translateY(${Math.round(this.offsetY + this.screenHeight)}px)`,
            };
        },

        bgStyle(): any {
            return {
                width: `${this.screenWidth}px`,
                height: `${this.screenHeight}px`,
            };
        },

        batteryLabel(): string {
            return this.device.battery > 0 ? `${this.device.battery}%` : '--';
        },

        statusDesc(): string {
            if (!this.device.storageTotalMb && !this.device.ip) {
                return '正在读取设备状态…';
            }
            const parts: string[] = [];
            if (this.device.storageTotalMb > 0) {
                parts.push(`可用 ${formatMb(this.device.storageFreeMb)}`);
            }
            if (this.device.ip) {
                parts.push(`IP ${this.device.ip}`);
            }
            if (this.device.model) {
                parts.push(this.device.model);
            }
            return parts.join(' · ') || 'Pentool 工具箱';
        },

        desktopMessages(): any[] {
            return [
                { title: '设备状态', desc: this.statusDesc, time: this.batteryLabel, icon: 'P', color: '#4f378b', app: 'appSettings' },
                { title: 'AI 助手', desc: '对话、模型与 API 设置', time: 'AI', icon: 'A', color: '#1677ff', app: 'ai' },
                { title: 'WebUI', desc: '局域网网页版 Pentool', time: '7890', icon: 'W', color: '#34c759', app: 'webui' },
                { title: '文件快传', desc: '局域网共享与上传下载', time: '快传', icon: 'F', color: '#ff9500', app: 'transfer' },
                { title: '音乐', desc: '网易云 / 歌曲海', time: '音乐', icon: 'M', color: '#e0554d', app: 'music' },
            ];
        },
    },

    mounted() {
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
        this.runStartupCover();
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
        if (this.startupTimer !== null) {
            clearTimeout(this.startupTimer);
            this.startupTimer = null;
        }
        if (this.startupFadeTimer !== null) {
            clearTimeout(this.startupFadeTimer);
            this.startupFadeTimer = null;
        }
    },

    methods: {
        runStartupCover() {
            this.startupTimer = setTimeout(() => {
                this.startupLeaving = true;
                this.$forceUpdate();
                this.startupFadeTimer = setTimeout(() => {
                    this.showStartupCover = false;
                    this.$forceUpdate();
                }, 320);
            }, 520) as unknown as number;
        },

        async loadDesktopSettings() {
            try {
                const settings = await loadSettings(true);
                this.bgUrl = settings.desktopBackground
                    ? normalizeImageUrl(settings.desktopBackground)
                    : defaultBg;
                this.$forceUpdate();
            } catch {
                this.bgUrl = defaultBg;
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

        touchPoint(event: any): { x: number; y: number } {
            const list = (event && (event.touches || event.changedTouches)) || [];
            const point = list[0] || (event && event.detail) || {};
            const x = point.clientX !== undefined ? point.clientX : (point.pageX !== undefined ? point.pageX : point.screenX);
            const y = point.clientY !== undefined ? point.clientY : (point.pageY !== undefined ? point.pageY : point.screenY);
            return { x: Number(x) || 0, y: Number(y) || 0 };
        },

        onTouchStart(event: any) {
            if (this.locked || this.checking) { return; }
            const point = this.touchPoint(event);
            this.touchStartX = point.x;
            this.touchStartY = point.y;
            this.touchLastY = point.y;
            this.touchStartAt = Date.now();
            this.touchAxis = '';
            this.dragging = true;
        },

        onTouchMove(event: any) {
            if (!this.dragging) { return; }
            const height = this.screenHeight || 170;
            const point = this.touchPoint(event);
            const dx = point.x - this.touchStartX;
            const dy = point.y - this.touchStartY;

            if (!this.touchAxis) {
                if (Math.abs(dx) < 6 && Math.abs(dy) < 6) { return; }
                this.touchAxis = Math.abs(dy) >= Math.abs(dx) ? 'v' : 'h';
            }
            if (this.touchAxis !== 'v') { return; }

            this.touchLastY = point.y;
            const base = this.page === 1 ? -height : 0;
            let next = base + dy;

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
            if (this.touchAxis !== 'v') {
                this.touchAxis = '';
                return;
            }

            const height = this.screenHeight || 170;
            const point = this.touchPoint(event);
            const endY = point.y || this.touchLastY;
            const delta = endY - this.touchStartY;
            const elapsed = Math.max(1, Date.now() - this.touchStartAt);
            const velocity = delta / elapsed;

            const shouldNext = this.page === 0
                && (delta <= -SWIPE_THRESHOLD || velocity <= -SWIPE_VELOCITY);
            const shouldPrev = this.page === 1
                && (delta >= SWIPE_THRESHOLD || velocity >= SWIPE_VELOCITY);

            this.touchAxis = '';
            if (shouldNext) {
                this.goPage(1);
            } else if (shouldPrev) {
                this.goPage(0);
            } else {
                this.animateOffsetTo(this.page === 1 ? -height : 0);
            }
        },

        onSliderChange(event: any): void {
            const current = event && event.current !== undefined ? Number(event.current) : 0;
            if (Number.isFinite(current)) {
                this.sliderIndex = current;
            }
            this.$forceUpdate();
        },

        handleMessageClick(msg: any): void {
            if (msg && msg.app) { this.openApp(msg.app); }
        },

        openApp(key: string) {
            switch (key) {
                case 'webui':
                    $falcon.navTo('webui', {});
                    break;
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
                case 'browser':
                    $falcon.navTo('browser', {});
                    break;
                case 'terminal':
                    $falcon.navTo('terminal', {});
                    break;
                case 'transfer':
                    $falcon.navTo('transfer', {});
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
                case 'appSettings':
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
