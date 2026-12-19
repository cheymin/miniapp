// 桌面主页：移植 LoliAPP desktop.vue 结构（横向应用栏 + 消息区 + 时钟 + 第二屏媒体卡片）。

import { defineComponent } from 'vue';
import { showError, showSuccess } from '../../components/ToastMessage';
import { loadPassword, verifyPassword } from '../../utils/password';
import { openSystemInput } from '../../utils/systemInput';
import { exec } from '../../utils/nativeShell';
import { Player } from 'langningchen';
import { loadInstalledApps, launchInstalledApp } from '../../utils/appRegistry';
import type { InstalledApp } from '../../utils/appRegistry';
import { songDownloadUrl, parseLyric } from '../../utils/musicApi';
import type { LyricLine, Song } from '../../utils/musicApi';
import {
    ensureLocalAudio,
    formatMs as formatTimeMs,
    loadLyricsFor,
    normalizeMusicState,
    readMusicState,
    readPlaylists,
    writeMusicState,
    writePlaylists,
} from '../../utils/musicPlayback';
import { getCachedScreenSize, getScreenSize } from '../../utils/device';
import { loadSettings } from '../../utils/settingsStore';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { APP_VERSION } from '../../utils/appInfo';
import { EMPTY_DEVICE_STATUS, DeviceStatus, formatMb, loadDeviceStatus } from '../../utils/deviceInfo';
import aiIcon from '../../../images/desktop_loli/assis0.png';
import galleryIcon from '../../../images/desktop_loli/xc1.png';
import fileIcon from '../../../images/desktop_loli/files1.png';
import musicIcon from '../../../images/desktop_loli/music1.png';
import terminalIcon from '../../../images/desktop_loli/shell1.png';
import transferIcon from '../../../images/home/transfer.png';
import appsIcon from '../../../images/desktop_loli/tools0.png';
import updateIcon from '../../../images/desktop_loli/refresh.png';
import settingsIcon from '../../../images/desktop_loli/settings1.png';
import lockIcon from '../../../images/home/lock.png';
import webuiIcon from '../../../images/home/webui.png';
import memoIcon from '../../../images/files/files_ic2_book.png';
import openwebuiIcon from '../../../images/desktop_loli/browser1.png';
import defaultBg from '../../../images/desktop/loli_bg.png';
import appIcon from '../../../app_icon.png';
import playIcon from '../../../images/play/bf.png';
import pauseIcon from '../../../images/play/zt.png';
import prevIcon from '../../../images/play/front.png';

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
            startupStatusText: '正在启动...',
            playIcon,
            pauseIcon,
            prevIcon,
            settingsIcon,
            installedApps: [] as InstalledApp[],
            nowPlaying: null as Song | null,
            playQueue: [] as Song[],
            queueIdx: -1,
            audioPlaying: false,
            audioPaused: false,
            audioLoading: false,
            audioPosition: 0,
            audioDuration: 0,
            audioError: '',
            audioStatus: '',
            audioTimer: null as number | null,
            sharedSyncTimer: null as number | null,
            audioLocalPath: '',
            audioUrl: '',
            playMode: 'order' as 'order' | 'loop' | 'single',
            speed: 1,
            isAudioDragging: false,
            dragAudioTime: 0,
            parsedLyrics: [] as LyricLine[],
            currentLyricIndex: 0,
            showQueue: false,
            drawerVisible: false,
            showPlaylistDrawer: false,
            playlistDrawerVisible: false,
            playlistViewMode: 'list' as 'list' | 'detail',
            playlists: [] as any[],
            activePlaylistId: '',
            showPlaylistManageDialog: false,
            playlistManageTargetId: '',
            showPlaylistDeleteDialog: false,
            _musicEventBound: false,
            updateAvailable: false,
            latestVersion: '',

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
                { key: 'terminal', name: '终端', icon: terminalIcon },
                { key: 'transfer', name: '快传', icon: transferIcon },
                { key: 'appsManage', name: '应用', icon: appsIcon },
                { key: 'memos', name: 'Memos', icon: memoIcon },
                { key: 'openwebui', name: 'OpenWebUI', icon: openwebuiIcon },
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
            const list: any[] = [];
            if (this.nowPlaying) {
                const playingText = this.audioPlaying ? '正在播放' : (this.audioPaused ? '已暂停' : '已停止');
                list.push({
                    title: this.nowPlaying.name || '音乐播放器',
                    desc: `${this.nowPlaying.artist || '未知歌手'} · ${playingText}`,
                    time: this.audioPlaying ? '播放中' : '音乐',
                    icon: '♪',
                    color: '#4f378b',
                    app: 'music',
                });
            }
            list.push(
                { title: '设备状态', desc: this.statusDesc, time: this.batteryLabel, icon: 'P', color: '#4f378b', app: 'appSettings' },
                { title: 'AI 助手', desc: '对话、模型与 API 设置', time: 'AI', icon: 'A', color: '#1677ff', app: 'ai' },
                { title: 'Memos', desc: '离线记录与上游同步', time: '笔记', icon: 'M', color: '#31c27c', app: 'memos' },
                { title: 'OpenWebUI', desc: '连接上游实例进行 AI 对话', time: 'AI', icon: 'O', color: '#7c3aed', app: 'openwebui' },
                { title: 'WebUI', desc: '局域网网页版 Pentool', time: '7890', icon: 'W', color: '#34c759', app: 'webui' },
                { title: '文件快传', desc: '局域网共享与上传下载', time: '快传', icon: 'F', color: '#ff9500', app: 'transfer' },
            );
            return list;
        },

        normalizedAudioDuration(): number {
            if (this.audioDuration > 0) { return this.audioDuration; }
            if (this.nowPlaying && this.nowPlaying.duration > 0) {
                return Math.round(this.nowPlaying.duration * 1000);
            }
            return 0;
        },

        currentDisplayAudioTime(): number {
            return this.isAudioDragging ? this.dragAudioTime : this.audioPosition;
        },

        playModeText(): string {
            if (this.playMode === 'loop') { return '循环'; }
            if (this.playMode === 'single') { return '单曲'; }
            return '顺序';
        },

        speedLabel(): string {
            return `${this.speed}x`;
        },

        blurredBgImage(): string {
            if (this.nowPlaying && this.nowPlaying.pic) {
                return normalizeImageUrl(this.nowPlaying.pic, true);
            }
            return this.bgUrl;
        },

        coverUrl(): string {
            if (this.nowPlaying && this.nowPlaying.pic) {
                return normalizeImageUrl(this.nowPlaying.pic, true);
            }
            return this.cover;
        },

        lyricTransform(): any {
            const offset = Math.max(0, this.currentLyricIndex) * 14;
            return { transform: `translateY(${-offset}px)` };
        },

        statusStyle(): any {
            return { color: this.audioError ? '#f2a9a3' : '#d0bcff' };
        },

        activePlaylist(): any {
            return this.playlists.find((item: any) => item.id === this.activePlaylistId) || null;
        },

        activePlaylistName(): string {
            return this.activePlaylist ? this.activePlaylist.name : '';
        },

        playlistManageTargetName(): string {
            const pl = this.playlists.find((item: any) => item.id === this.playlistManageTargetId);
            return pl ? pl.name : '';
        },

        activePlaylistSongs(): Song[] {
            return this.activePlaylist && Array.isArray(this.activePlaylist.songs)
                ? this.activePlaylist.songs
                : [];
        },

        statusText(): string {
            if (this.audioError) { return this.audioError; }
            if (this.audioStatus) { return this.audioStatus; }
            if (this.nowPlaying) {
                if (this.audioPlaying) { return `${this.nowPlaying.name} · ${this.nowPlaying.artist || '未知歌手'}`; }
                if (this.audioPaused) { return '已暂停 · 点击播放继续'; }
                return '点击播放开始播放';
            }
            return '点击封面进入音乐';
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
        this.startSharedSync();
    },

    onShow() {
        this.loadDesktopSettings();
        this.loadInstalledApps();
        this.updateClock();
        this.loadPlaylists();
        this.loadMusicFromFile();
        this.checkHomeUpdate();
    },

    onHide() {
        this.stopAudioTimer();
        this.persistMusicState();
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
        this.stopAudioTimer();
        this.stopSharedSync();
    },

    methods: {
        startSharedSync() {
            this.stopSharedSync();
            // 播放器页与桌面是两个独立 JS 包，只能靠状态文件 + 原生 Player 对齐。
            // 之前只在 onShow 时读一次，播放器页里换了歌/开始播，桌面就「没反应」。
            this.sharedSyncTimer = setInterval(() => { this.pullSharedState(); }, 2000) as unknown as number;
        },

        stopSharedSync() {
            if (this.sharedSyncTimer !== null) {
                clearInterval(this.sharedSyncTimer);
                this.sharedSyncTimer = null;
            }
        },

        async pullSharedState() {
            if (this.audioLoading) { return; }
            let state: any = null;
            try {
                state = await readMusicState();
            } catch {
                state = null;
            }

            if (state && state.song) {
                if (!this.nowPlaying || this.nowPlaying.id !== state.song.id) {
                    this.nowPlaying = state.song;
                    this.playQueue = state.queue.length ? state.queue : [state.song];
                    this.queueIdx = state.queueIndex;
                    this.playMode = state.playMode;
                    this.speed = state.speed;
                    this.audioLocalPath = state.localPath;
                    this.audioUrl = state.url;
                    this.audioPosition = state.position;
                    this.audioDuration = state.duration
                        || (state.song.duration > 0 ? Math.round(state.song.duration * 1000) : 0);
                    this.audioError = '';
                    this.audioStatus = '';
                    this.loadLyricsForSong(state.song);
                } else {
                    if (state.queue.length) { this.playQueue = state.queue; }
                    this.queueIdx = state.queueIndex;
                    this.playMode = state.playMode;
                    this.speed = state.speed;
                    if (state.localPath) { this.audioLocalPath = state.localPath; }
                    if (state.url) { this.audioUrl = state.url; }
                }
            }

            try {
                const info = Player && Player.info ? Player.info() : null;
                if (info) {
                    this.audioPlaying = !!info.playing;
                    this.audioPaused = !!info.paused;
                    if (!this.isAudioDragging && Number(info.position) >= 0) {
                        this.audioPosition = Number(info.position) || 0;
                    }
                    if (Number(info.duration) > 0) { this.audioDuration = Number(info.duration); }
                    if (info.playing) {
                        if (this.audioTimer === null) { this.startAudioTimer(); }
                    } else if (!info.paused && this.audioTimer !== null) {
                        this.stopAudioTimer();
                    }
                    this.updateLyricIndex();
                }
            } catch {
                // 忽略原生播控异常
            }
            this.$forceUpdate();
        },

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
            if (!msg || !msg.app) { return; }
            if (msg.app === 'music' && this.nowPlaying) {
                this.openCurrentPlayer();
                return;
            }
            this.openApp(msg.app);
        },

        formatMs(ms: number): string {
            return formatTimeMs(ms);
        },

        // ===== 动态已安装应用 =====
        async loadInstalledApps() {
            try {
                const snapshot = await loadInstalledApps();
                this.installedApps = snapshot.apps.filter((app) => app.desktop && !app.self && !app.system);
                this.$forceUpdate();
            } catch {
                this.installedApps = [];
            }
        },

        installedIcon(app: InstalledApp): string {
            return app.icon ? normalizeImageUrl(app.icon) : '';
        },

        installedGlyph(app: InstalledApp): string {
            const name = (app.name || app.appid || '应').trim();
            return name ? name.charAt(0).toUpperCase() : '应';
        },

        async launchDeskApp(app: InstalledApp) {
            try {
                await launchInstalledApp(app.appid);
            } catch (e) {
                showError(String(e || '启动失败'));
            }
        },

        // ===== 音乐播控中心 =====
        async loadMusicFromFile() {
            try {
                const state = await readMusicState();
                if (!state.song) {
                    this.nowPlaying = null;
                    this.playQueue = [];
                    this.queueIdx = -1;
                    this.audioPlaying = false;
                    this.audioPaused = false;
                    this.parsedLyrics = [];
                    this.stopAudioTimer();
                    this.$forceUpdate();
                    return;
                }
                const changed = !this.nowPlaying || this.nowPlaying.id !== state.song.id;
                this.nowPlaying = state.song;
                this.playQueue = state.queue.length ? state.queue : [state.song];
                this.queueIdx = state.queueIndex;
                this.playMode = state.playMode;
                this.speed = state.speed;
                this.audioLocalPath = state.localPath;
                this.audioUrl = state.url;
                this.audioPosition = state.position;
                this.audioDuration = state.duration || (state.song.duration > 0 ? Math.round(state.song.duration * 1000) : 0);
                try {
                    const info = Player && Player.info ? Player.info() : null;
                    if (info) {
                        this.audioPlaying = !!info.playing;
                        this.audioPaused = !!info.paused;
                        if (Number(info.position) > 0) { this.audioPosition = Number(info.position); }
                        if (Number(info.duration) > 0) { this.audioDuration = Number(info.duration); }
                        if (info.error) { this.audioError = String(info.error); }
                    }
                } catch {
                    // 忽略读取播放状态异常
                }
                if (changed) { this.loadLyricsForSong(state.song); }
                if (this.audioPlaying || this.audioPaused) {
                    this.startAudioTimer();
                } else {
                    this.stopAudioTimer();
                }
                this.$forceUpdate();
            } catch {
                // 忽略读取状态失败
            }
        },

        async loadLyricsForSong(song: Song | null) {
            this.parsedLyrics = [];
            this.currentLyricIndex = 0;
            this.$forceUpdate();
            if (!song) { return; }
            const lines = await loadLyricsFor(song);
            if (this.nowPlaying && this.nowPlaying.id === song.id) {
                this.parsedLyrics = lines;
                this.$forceUpdate();
            }
        },

        persistMusicState() {
            writeMusicState({
                song: this.nowPlaying,
                queue: this.playQueue,
                queueIndex: this.queueIdx,
                playMode: this.playMode,
                speed: this.speed,
                localPath: this.audioLocalPath,
                url: this.audioUrl,
                position: this.audioPosition,
                duration: this.audioDuration,
                updatedAt: Date.now(),
            }).catch(() => undefined);
        },

        stopAudioTimer() {
            if (this.audioTimer !== null) {
                clearInterval(this.audioTimer);
                this.audioTimer = null;
            }
        },

        startAudioTimer() {
            this.stopAudioTimer();
            this.audioTimer = setInterval(() => this.syncAudioInfo(), 350) as unknown as number;
        },

        syncAudioInfo() {
            if (!this.nowPlaying) { return; }
            try {
                const info = Player && Player.info ? Player.info() : null;
                if (!info) { return; }
                if (!this.isAudioDragging && Number(info.position) >= 0) {
                    this.audioPosition = Number(info.position) || 0;
                }
                if (Number(info.duration) > 0) { this.audioDuration = Number(info.duration); }
                if (info.error) {
                    this.audioError = String(info.error);
                    this.audioStatus = '';
                    this.audioPlaying = false;
                    this.audioPaused = false;
                    this.stopAudioTimer();
                    this.persistMusicState();
                } else if (info.eof) {
                    this.audioPlaying = false;
                    this.audioPaused = false;
                    this.stopAudioTimer();
                    this.persistMusicState();
                    this.handleTrackEnded();
                } else {
                    this.audioPlaying = !!info.playing;
                    this.audioPaused = !!info.paused;
                    if (!this.audioPlaying && !this.audioPaused) { this.stopAudioTimer(); }
                }
                this.updateLyricIndex();
            } catch {
                // 忽略轮询异常
            }
            this.$forceUpdate();
        },

        handleTrackEnded() {
            if (this.playMode === 'single' && this.nowPlaying) {
                this.startSong(this.nowPlaying, this.playQueue, this.queueIdx, true);
                return;
            }
            if (this.playQueue.length > 1) {
                const next = this.queueIdx + 1 >= this.playQueue.length ? 0 : this.queueIdx + 1;
                this.startSong(this.playQueue[next], this.playQueue, next, true);
            } else if (this.playMode === 'loop' && this.nowPlaying) {
                this.startSong(this.nowPlaying, this.playQueue, this.queueIdx, true);
            }
        },

        updateLyricIndex() {
            if (!this.parsedLyrics.length) { return; }
            const seconds = this.audioPosition / 1000;
            let idx = 0;
            for (let i = 0; i < this.parsedLyrics.length; i++) {
                if (this.parsedLyrics[i].time <= seconds + 0.2) { idx = i; } else { break; }
            }
            this.currentLyricIndex = idx;
        },

        async startSong(song: Song, queue?: Song[], index?: number, autoStart = true) {
            if (!song || !song.id || this.audioLoading) { return; }
            this.audioLoading = true;
            this.audioError = '';
            this.audioStatus = '正在准备播放…';
            this.$forceUpdate();
            try {
                const nextQueue = queue && queue.length ? queue : [song];
                const nextIndex = typeof index === 'number' && index >= 0 ? index : 0;
                const same = this.nowPlaying && this.nowPlaying.id === song.id && this.audioLocalPath;
                this.nowPlaying = song;
                this.playQueue = nextQueue;
                this.queueIdx = nextIndex;
                if (!same) {
                    this.audioLocalPath = '';
                    this.audioUrl = '';
                    this.audioPosition = 0;
                    this.audioDuration = song.duration > 0 ? Math.round(song.duration * 1000) : 0;
                    this.loadLyricsForSong(song);
                }
                this.audioStatus = '正在缓存音频…';
                this.$forceUpdate();
                const local = await ensureLocalAudio(song, this.audioUrl, this.audioLocalPath, (progress) => {
                    this.audioStatus = progress.total > 0
                        ? `正在缓存音频 ${progress.percent}%`
                        : '正在缓存音频…';
                    this.$forceUpdate();
                });
                this.audioUrl = local.url;
                this.audioLocalPath = local.localPath;
                const durationMs = this.audioDuration > 0 ? this.audioDuration : (song.duration > 0 ? Math.round(song.duration * 1000) : 0);
                try { Player.control('stop'); } catch { /* 忽略 */ }
                const ok = Player.open('', this.audioLocalPath, 0, durationMs, 1);
                if (!ok) {
                    let detail = '';
                    try { detail = Player.info().error || ''; } catch { detail = ''; }
                    throw new Error(detail || '音频解码启动失败');
                }
                this.audioPosition = 0;
                if (durationMs > 0) { this.audioDuration = durationMs; }
                this.audioPlaying = autoStart;
                this.audioPaused = false;
                this.audioStatus = '';
                this.startAudioTimer();
                this.persistMusicState();
            } catch (e) {
                this.audioPlaying = false;
                this.audioPaused = false;
                this.audioError = String(e || '播放失败');
                this.audioStatus = '';
                this.stopAudioTimer();
                showError(this.audioError);
            } finally {
                this.audioLoading = false;
                this.$forceUpdate();
            }
        },

        togglePlayPause() {
            if (this.audioLoading) { return; }
            if (!this.nowPlaying) {
                this.openApp('music');
                return;
            }
            if (this.audioPlaying) {
                try { Player.control('pause'); } catch { /* 忽略 */ }
                this.audioPlaying = false;
                this.audioPaused = true;
                this.stopAudioTimer();
                this.persistMusicState();
                this.$forceUpdate();
                return;
            }
            if (this.audioPaused) {
                try { Player.control('resume'); } catch { /* 忽略 */ }
                this.audioPlaying = true;
                this.audioPaused = false;
                this.startAudioTimer();
                this.persistMusicState();
                this.$forceUpdate();
                return;
            }
            this.startSong(this.nowPlaying, this.playQueue, this.queueIdx, true);
        },

        playPrev() {
            if (!this.nowPlaying) { this.openApp('music'); return; }
            if (this.playQueue.length <= 1) {
                this.startSong(this.nowPlaying, this.playQueue, this.queueIdx, true);
                return;
            }
            const idx = this.queueIdx <= 0 ? this.playQueue.length - 1 : this.queueIdx - 1;
            this.startSong(this.playQueue[idx], this.playQueue, idx, true);
        },

        playNext() {
            if (!this.nowPlaying) { this.openApp('music'); return; }
            if (this.playQueue.length <= 1) {
                this.startSong(this.nowPlaying, this.playQueue, this.queueIdx, true);
                return;
            }
            const idx = this.queueIdx + 1 >= this.playQueue.length ? 0 : this.queueIdx + 1;
            this.startSong(this.playQueue[idx], this.playQueue, idx, true);
        },

        getEventValue(e: any): number {
            if (typeof e === 'number') { return e; }
            if (e && typeof e.value === 'number') { return e.value; }
            if (e && e.detail && typeof e.detail.value === 'number') { return e.detail.value; }
            return -1;
        },

        onAudioSeekChanging(e: any) {
            const val = this.getEventValue(e);
            if (val < 0) { return; }
            this.isAudioDragging = true;
            this.dragAudioTime = val;
            this.$forceUpdate();
        },

        onAudioSeekChange(e: any) {
            const val = this.getEventValue(e);
            this.isAudioDragging = false;
            if (val < 0) { return; }
            this.seekAudio(val);
        },

        seekAudio(targetMs: number) {
            if (!this.nowPlaying) { return; }
            const duration = this.normalizedAudioDuration;
            let target = targetMs;
            if (!Number.isFinite(target) || target < 0) { target = 0; }
            if (duration > 0 && target > duration - 300) { target = duration - 300; }
            if (target < 0) { target = 0; }
            try {
                Player.control('seek', target);
            } catch {
                return;
            }
            this.audioPosition = target;
            this.persistMusicState();
            this.$forceUpdate();
        },

        togglePlayMode() {
            if (this.playMode === 'order') { this.playMode = 'loop'; }
            else if (this.playMode === 'loop') { this.playMode = 'single'; }
            else { this.playMode = 'order'; }
            this.persistMusicState();
            this.$forceUpdate();
        },

        cycleSpeed() {
            const options = [1, 1.25, 1.5, 0.75];
            const idx = options.indexOf(this.speed);
            this.speed = options[(idx + 1) % options.length];
            try { Player.control('speed', this.speed); } catch { /* 忽略 */ }
            this.persistMusicState();
            this.$forceUpdate();
        },

        // ===== 播放队列抽屉 =====
        openQueueDrawer() {
            this.showQueue = true;
            this.drawerVisible = false;
            this.$forceUpdate();
            setTimeout(() => {
                this.drawerVisible = true;
                this.$forceUpdate();
            }, 20);
        },

        closeQueueDrawer() {
            this.drawerVisible = false;
            this.$forceUpdate();
            setTimeout(() => {
                this.showQueue = false;
                this.$forceUpdate();
            }, 220);
        },

        jumpToQueue(index: number) {
            const song = this.playQueue[index];
            if (!song) { return; }
            this.startSong(song, this.playQueue, index, true);
        },

        removeQueueItem(index: number) {
            if (index < 0 || index >= this.playQueue.length) { return; }
            this.playQueue.splice(index, 1);
            if (this.playQueue.length === 0) {
                this.queueIdx = -1;
            } else if (index < this.queueIdx) {
                this.queueIdx -= 1;
            } else if (index === this.queueIdx && this.queueIdx >= this.playQueue.length) {
                this.queueIdx = this.playQueue.length - 1;
            }
            this.persistMusicState();
            this.$forceUpdate();
        },

        clearQueue() {
            this.playQueue = this.nowPlaying ? [this.nowPlaying] : [];
            this.queueIdx = this.playQueue.length ? 0 : -1;
            this.persistMusicState();
            this.$forceUpdate();
        },

        // ===== 歌单抽屉 =====
        async loadPlaylists() {
            try {
                this.playlists = await readPlaylists();
                this.$forceUpdate();
            } catch {
                this.playlists = [];
            }
        },

        async savePlaylists() {
            try {
                await writePlaylists(this.playlists);
            } catch {
                // 忽略
            }
        },

        openPlaylistDrawer() {
            this.playlistViewMode = 'list';
            this.showPlaylistDrawer = true;
            this.playlistDrawerVisible = false;
            this.$forceUpdate();
            setTimeout(() => {
                this.playlistDrawerVisible = true;
                this.$forceUpdate();
            }, 20);
        },

        closePlaylistDrawer() {
            this.playlistDrawerVisible = false;
            this.$forceUpdate();
            setTimeout(() => {
                this.showPlaylistDrawer = false;
                this.$forceUpdate();
            }, 220);
        },

        createPlaylistByInput() {
            openSystemInput(
                () => '',
                async (value) => {
                    const name = value.trim();
                    if (!name) { return; }
                    const playlist = { id: `pl-${Date.now()}`, name, songs: [] as Song[] };
                    if (this.nowPlaying) { playlist.songs.push(this.nowPlaying); }
                    this.playlists.push(playlist);
                    await this.savePlaylists();
                    this.$forceUpdate();
                    showSuccess('已创建歌单');
                },
                (value) => {
                    if (!value.trim()) { return '请输入歌单名称'; }
                }
            );
        },

        openPlaylistDetail(plId: string) {
            this.activePlaylistId = plId;
            this.playlistViewMode = 'detail';
            this.$forceUpdate();
        },

        closePlaylistDetail() {
            this.playlistViewMode = 'list';
            this.$forceUpdate();
        },

        addCurrentToPlaylist() {
            const pl = this.activePlaylist;
            if (!pl || !this.nowPlaying) {
                showError('当前没有正在播放的歌曲');
                return;
            }
            if (pl.songs.some((s: Song) => s.id === this.nowPlaying!.id)) {
                showSuccess('歌单中已有这首歌');
                return;
            }
            pl.songs.push(this.nowPlaying);
            this.savePlaylists();
            this.$forceUpdate();
            showSuccess('已添加到歌单');
        },

        playPlaylist(plId: string, index: number) {
            const pl = this.playlists.find((item: any) => item.id === plId);
            if (!pl || !pl.songs.length) {
                showError('歌单还是空的');
                return;
            }
            const idx = Math.max(0, Math.min(index, pl.songs.length - 1));
            this.startSong(pl.songs[idx], pl.songs.slice(), idx, true);
        },

        playPlaylistSong(plId: string, index: number) {
            this.playPlaylist(plId, index);
        },

        removePlaylistSong(index: number) {
            const pl = this.activePlaylist;
            if (!pl || index < 0 || index >= pl.songs.length) { return; }
            pl.songs.splice(index, 1);
            this.savePlaylists();
            this.$forceUpdate();
        },

        movePlaylistSong(index: number, dir: number) {
            const pl = this.activePlaylist;
            if (!pl) { return; }
            const target = index + dir;
            if (target < 0 || target >= pl.songs.length) { return; }
            const tmp = pl.songs[index];
            pl.songs[index] = pl.songs[target];
            pl.songs[target] = tmp;
            this.savePlaylists();
            this.$forceUpdate();
        },

        managePlaylist(plId: string) {
            this.playlistManageTargetId = plId;
            this.showPlaylistManageDialog = true;
            this.$forceUpdate();
        },

        closePlaylistManageDialog() {
            this.showPlaylistManageDialog = false;
            this.$forceUpdate();
        },

        renamePlaylistByInput() {
            const pl = this.playlists.find((item: any) => item.id === this.playlistManageTargetId);
            this.showPlaylistManageDialog = false;
            if (!pl) { return; }
            openSystemInput(
                () => pl.name,
                async (value) => {
                    const name = value.trim();
                    if (!name) { return; }
                    pl.name = name;
                    await this.savePlaylists();
                    this.$forceUpdate();
                },
                (value) => {
                    if (!value.trim()) { return '请输入歌单名称'; }
                }
            );
        },

        askDeletePlaylist() {
            this.showPlaylistManageDialog = false;
            this.showPlaylistDeleteDialog = true;
            this.$forceUpdate();
        },

        cancelDeletePlaylist() {
            this.showPlaylistDeleteDialog = false;
            this.$forceUpdate();
        },

        async doDeletePlaylist() {
            const id = this.playlistManageTargetId;
            this.playlists = this.playlists.filter((item: any) => item.id !== id);
            if (this.activePlaylistId === id) { this.activePlaylistId = ''; }
            this.showPlaylistDeleteDialog = false;
            this.playlistManageTargetId = '';
            await this.savePlaylists();
            this.$forceUpdate();
        },

        openCurrentPlayer() {
            if (!this.nowPlaying) {
                $falcon.navTo('music', {});
                return;
            }
            $falcon.navTo('musicPlayer', {});
        },

        async checkHomeUpdate() {
            try {
                const raw = await exec(
                    "curl -s -k -L --connect-timeout 3 --max-time 5 " +
                    "-H 'Accept: application/vnd.github+json' " +
                    "https://api.github.com/repos/cheymin/miniapp/releases/latest"
                );
                if (!raw || raw.trim().charAt(0) !== '{') { return; }
                const data = JSON.parse(raw);
                const tag = String(data.tag_name || '').replace(/^v/i, '');
                if (!tag) { return; }
                this.latestVersion = tag;
                this.updateAvailable = this.isNewerVersion(tag, APP_VERSION);
                this.$forceUpdate();
            } catch {
                // 忽略更新检查失败
            }
        },

        isNewerVersion(latest: string, current: string): boolean {
            const parse = (v: string) => String(v || '').replace(/^v/i, '').split('.').map((x) => Number(x) || 0);
            const a = parse(latest);
            const b = parse(current);
            for (let i = 0; i < Math.max(a.length, b.length); i++) {
                const x = a[i] || 0;
                const y = b[i] || 0;
                if (x > y) { return true; }
                if (x < y) { return false; }
            }
            return false;
        },

        openApp(key: string) {
            switch (key) {
                case 'webui':
                    $falcon.navTo('webui', {});
                    break;
                case 'memos':
                    $falcon.navTo('memos', {});
                    break;
                case 'openwebui':
                    $falcon.navTo('openwebui', {});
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
