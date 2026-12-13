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
import { Player } from 'langningchen';
import { showError } from '../../components/ToastMessage';
import { exec, shellQuote } from '../../utils/nativeShell';
import { resolveMedia, ResolvedMedia } from '../../utils/mediaSource';
import { getCachedScreenSize, getScreenSize } from '../../utils/device';

export type videoPlayerOptions = {
    path?: string;
};

const CACHE_ROOT = '/tmp/cheymin-player';
const LEGACY_CACHE = '/userdisk/.cheymin/player';
const PLAY_FPS = 24;
const HIDE_CONTROLS_MS = 4000;

function formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) { return '00:00'; }
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * 取画布上下文。真机实测：必须用全局 createCanvasContext(el)，
 * 只调 el.getContext('2d') 会拿到空上下文，表现为「固件不支持画布播放」。
 */
function acquireCanvas(ref: any, width: number, height: number): { ctx: any; imageData: any } | null {
    if (!ref) { return null; }

    const globalObject: any = typeof globalThis !== 'undefined' ? globalThis : {};
    let ctx: any = null;

    try {
        if (typeof globalObject.createCanvasContext === 'function') {
            ctx = globalObject.createCanvasContext(ref);
        }
    } catch {
        ctx = null;
    }
    if (!ctx && ref && typeof ref.getContext === 'function') {
        try {
            ctx = ref.getContext('2d');
        } catch {
            ctx = null;
        }
    }
    if (!ctx) { return null; }

    try {
        if (ctx.fillStyle !== undefined) { ctx.fillStyle = '#000000'; }
        ctx.fillRect(0, 0, width, height);
    } catch {
        // 画黑底失败不影响后续上屏
    }

    let imageData: any = null;
    try {
        if (typeof ctx.createImageData === 'function') {
            const created = ctx.createImageData(width, height);
            if (created && created.data && typeof created.data.set === 'function') {
                imageData = created;
            }
        }
    } catch {
        imageData = null;
    }
    if (!imageData) {
        try {
            const read = ctx.getImageData(0, 0, width, height);
            if (read && read.data && typeof read.data.set === 'function') {
                imageData = read;
            }
        } catch {
            imageData = null;
        }
    }
    if (!imageData || typeof ctx.putImageData !== 'function') { return null; }
    return { ctx, imageData };
}

const videoPlayer = defineComponent({
    data() {
        const screen = getCachedScreenSize();
        return {
            $page: {} as FalconPage<videoPlayerOptions>,
            path: '',
            title: '',
            media: null as ResolvedMedia | null,

            screenWidth: screen.width,
            screenHeight: screen.height,
            canvasReady: false,
            hasFrame: false,
            message: '正在准备播放...',
            error: '',

            playing: false,
            ended: false,
            buffering: true,
            controlsVisible: true,
            position: 0,
            duration: 0,

            seeking: false,
            seekRatio: 0,
            wasPlayingBeforeSeek: false,
            lastSeekTouch: 0,

            player: null as any,
            context: null as any,
            imageData: null as any,
            frameBuffer: null as ArrayBuffer | null,
            frameView: null as any,
            hasFfmpeg: false,
            startedAt: 0,
            lastFrame: -1,
            tickTimer: null as number | null,
            hideTimer: null as number | null,
            tickCount: 0,
        };
    },

    computed: {
        progressPercent(): number {
            if (this.duration <= 0) { return 0; }
            const value = (this.position / this.duration) * 100;
            return Math.max(0, Math.min(100, value));
        },

        displayPercent(): number {
            if (this.seeking) { return Math.max(0, Math.min(100, this.seekRatio * 100)); }
            return this.progressPercent;
        },

        timeText(): string {
            const current = this.seeking && this.duration > 0 ? this.seekRatio * this.duration : this.position;
            return `${formatTime(current)} / ${this.duration > 0 ? formatTime(this.duration) : '--:--'}`;
        },

        hintText(): string {
            if (this.error) { return ''; }
            if (this.ended) { return '播放结束'; }
            if (this.buffering && !this.hasFrame) { return '缓冲中...'; }
            if (!this.playing && this.hasFrame) { return '已暂停'; }
            return '';
        },

        sourceLabel(): string {
            if (!this.media) { return ''; }
            if (this.media.source === 'bilibili') { return 'Bilibili'; }
            if (this.media.source === 'direct') { return '在线'; }
            return '本地';
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as videoPlayerOptions;
        this.path = (options.path || '').trim();
        if (!this.path) {
            showError('缺少视频路径');
            this.message = '缺少视频路径';
            return;
        }

        getScreenSize().then((size) => {
            this.screenWidth = size.width;
            this.screenHeight = size.height;
        }).catch(() => undefined);

        // 清掉旧版本残留的抽帧缓存
        exec(`rm -rf ${shellQuote(LEGACY_CACHE)} ${shellQuote(CACHE_ROOT)} 2>/dev/null; true`)
            .catch(() => undefined);

        this.initialize();
    },

    unmounted() {
        this.shutdown();
    },

    methods: {
        async initialize() {
            try {
                this.message = '正在解析地址...';
                const media = await resolveMedia(this.path);
                const size = await getScreenSize();
                this.screenWidth = size.width;
                this.screenHeight = size.height;
                this.media = media;
                this.title = media.title || this.path;
                this.duration = Math.round((media.durationMs || 0) / 1000);

                if (!this.duration && media.source !== 'bilibili') {
                    this.duration = await this.probeDuration(media.videoUrl);
                }

                if (!this.hasFfmpeg) {
                    this.hasFfmpeg = !!(await this.safeExec('command -v ffmpeg 2>/dev/null')).trim();
                }
                if (!this.hasFfmpeg) {
                    throw new Error('设备未找到 ffmpeg，无法解码视频');
                }

                // 等一帧，确保 canvas 已经挂载
                await this.sleep(60);
                if (!this.setupCanvas()) {
                    const g: any = typeof globalThis !== 'undefined' ? globalThis : {};
                    const hasFactory = typeof g.createCanvasContext === 'function';
                    const ref: any = this.$refs.videoCanvas;
                    const hasGetContext = !!(ref && typeof ref.getContext === 'function');
                    throw new Error(
                        `画布初始化失败（createCanvasContext=${hasFactory ? '有' : '无'}，` +
                        `ref=${ref ? '有' : '无'}，getContext=${hasGetContext ? '有' : '无'}）`
                    );
                }

                this.message = '正在启动解码...';
                if (!this.player) {
                    this.player = Player;
                }
                const ok = this.player.open(
                    media.videoUrl,
                    media.audioUrl,
                    0,
                    media.durationMs || this.duration * 1000,
                    PLAY_FPS
                );
                if (!ok) {
                    const detail = this.player.info().error || '解码启动失败';
                    throw new Error(detail);
                }

                this.playing = true;
                this.buffering = true;
                this.message = '';
                this.startedAt = Date.now();
                this.startLoops();
                this.scheduleHideControls();
            } catch (e) {
                this.error = String(e || '播放失败');
                this.message = this.error;
                this.buffering = false;
                showError(this.error);
            }
        },

        setupCanvas(): boolean {
            const ref = this.$refs.videoCanvas;
            const canvas = acquireCanvas(ref, this.screenWidth, this.screenHeight);
            if (!canvas) { return false; }

            this.context = canvas.ctx;
            this.imageData = canvas.imageData;

            // 原生解码写入独立的 ArrayBuffer，再用 ImageData.data.set 整块拷贝上屏。
            // 不能直接 attach ImageData 的底层缓冲：部分固件的 ImageData 是只读视图。
            const need = this.screenWidth * this.screenHeight * 4;
            if (!this.frameBuffer || this.frameBuffer.byteLength !== need) {
                this.frameBuffer = new ArrayBuffer(need);
                this.frameView = new (Uint8ClampedArray as any)(this.frameBuffer);
            }

            if (!this.player) {
                this.player = Player;
            }
            let attached = false;
            try {
                attached = this.player.attach(this.frameBuffer, this.screenWidth, this.screenHeight);
            } catch {
                attached = false;
            }
            if (!attached) {
                // 上次异常退出可能还占着旧缓冲，先停掉再试一次
                try {
                    this.player.control('stop');
                    attached = this.player.attach(this.frameBuffer, this.screenWidth, this.screenHeight);
                } catch {
                    attached = false;
                }
            }
            if (!attached) { return false; }
            // 复用同一个实例：attach 之后必须由同一个 Player 调 open
            this.canvasReady = true;
            return true;
        },

        async probeDuration(path: string): Promise<number> {
            if (/^https?:\/\//i.test(path)) { return 0; }
            const output = await this.safeExec(
                `ffmpeg -hide_banner -i ${shellQuote(path)} 2>&1 | head -n 40`
            );
            const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output);
            if (!match) { return 0; }
            return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
        },

        async safeExec(command: string): Promise<string> {
            try {
                return await exec(command);
            } catch {
                return '';
            }
        },

        sleep(ms: number): Promise<void> {
            return new Promise((resolve) => setTimeout(resolve, ms));
        },

        startLoops() {
            this.stopLoops();
            this.tickTimer = setInterval(() => this.tick(), 20) as unknown as number;
        },

        stopLoops() {
            if (this.tickTimer !== null) {
                clearInterval(this.tickTimer);
                this.tickTimer = null;
            }
        },

        tick() {
            if (!this.player) { return; }

            // 首帧迟迟不来，说明取流或解码失败，不要一直停在“缓冲中”
            if (!this.hasFrame && !this.error && this.startedAt
                && Date.now() - this.startedAt > 15000) {
                this.error = '解码超时：请检查网络、链接是否需要登录，或换一个清晰度';
                this.buffering = false;
                this.playing = false;
                showError(this.error);
                return;
            }

            // 帧序号变化才上屏，避免无意义的整屏拷贝
            const seq = this.player.frameSeq();
            if (seq !== this.lastFrame) {
                this.lastFrame = seq;
                try {
                    if (this.frameBuffer && this.imageData && this.imageData.data) {
                        if (!this.frameView) {
                            this.frameView = new (Uint8ClampedArray as any)(this.frameBuffer);
                        }
                        this.imageData.data.set(this.frameView);
                        this.context.putImageData(this.imageData, 0, 0);
                    }
                    this.hasFrame = true;
                    this.buffering = false;
                } catch {
                    // 单帧异常不打断播放
                }
            }

            this.tickCount += 1;
            if (this.tickCount % 12 === 0) {
                const info = this.player.info();
                this.position = Math.max(0, (info.position || 0) / 1000);
                if (info.duration) { this.duration = info.duration / 1000; }
                if (info.eof && !this.ended) {
                    this.ended = true;
                    this.playing = false;
                    this.showControls();
                }
                if (info.error) {
                    this.error = info.error;
                }
            }
        },

        startMsValue(): number {
            return 0;
        },

        scheduleHideControls() {
            if (this.hideTimer !== null) {
                clearTimeout(this.hideTimer);
            }
            this.hideTimer = setTimeout(() => {
                this.hideTimer = null;
                if (this.playing) {
                    this.controlsVisible = false;
                    this.$forceUpdate();
                }
            }, HIDE_CONTROLS_MS) as unknown as number;
        },

        showControls() {
            this.controlsVisible = true;
            this.scheduleHideControls();
            this.$forceUpdate();
        },

        toggleControls() {
            if (this.controlsVisible) {
                this.controlsVisible = false;
                if (this.hideTimer !== null) {
                    clearTimeout(this.hideTimer);
                    this.hideTimer = null;
                }
            } else {
                this.showControls();
            }
            this.$forceUpdate();
        },

        togglePlay() {
            if (!this.player) { return; }
            if (this.ended) {
                this.player.control('seek', 0);
                this.ended = false;
                this.playing = true;
                this.position = 0;
                this.lastFrame = -1;
                this.showControls();
                return;
            }
            if (this.playing) {
                this.player.control('pause');
                this.playing = false;
            } else {
                this.player.control('resume');
                this.playing = true;
            }
            this.showControls();
        },

        seekBy(delta: number) {
            const target = Math.max(0, Math.min(Math.max(0, this.duration - 0.3), this.position + delta));
            this.seekTo(target);
        },

        seekTo(seconds: number) {
            if (!this.player || this.duration <= 0) { return; }
            const target = Math.max(0, Math.min(this.duration - 0.2, seconds));
            this.player.control('seek', Math.round(target * 1000));
            this.position = target;
            this.ended = false;
            this.playing = true;
            this.hasFrame = false;
            this.buffering = true;
            this.lastFrame = -1;
            this.showControls();
        },

        seekPointRatio(event: any): number {
            const list = (event && (event.touches || event.changedTouches)) || [];
            const item = list[0] || (event && event.detail) || {};
            const x = item.clientX !== undefined ? item.clientX : (item.pageX !== undefined ? item.pageX : item.screenX);
            const ratio = ((Number(x) || 0) - 8) / Math.max(1, this.screenWidth - 16);
            return Math.max(0, Math.min(1, ratio));
        },

        beginSeek(event: any) {
            if (!this.player || this.duration <= 0) { return; }
            this.lastSeekTouch = Date.now();
            this.seeking = true;
            this.seekRatio = this.seekPointRatio(event);
            this.wasPlayingBeforeSeek = this.playing;
            if (this.playing) {
                this.player.control('pause');
                this.playing = false;
            }
            this.showControls();
        },

        updateSeek(event: any) {
            if (!this.seeking) { return; }
            this.lastSeekTouch = Date.now();
            this.seekRatio = this.seekPointRatio(event);
            this.$forceUpdate();
        },

        endSeek(event: any) {
            if (!this.seeking) { return; }
            this.lastSeekTouch = Date.now();
            this.seekRatio = this.seekPointRatio(event);
            this.seeking = false;
            this.seekTo(this.seekRatio * this.duration);
        },

        seekTap(event: any) {
            if (Date.now() - this.lastSeekTouch < 600) { return; }
            if (this.duration <= 0) { return; }
            this.seekTo(this.seekPointRatio(event) * this.duration);
        },

        retry() {
            this.shutdown();
            this.error = '';
            this.hasFrame = false;
            this.lastFrame = -1;
            this.initialize();
        },

        // 本框架页面关闭走 onUnload/onHide，不保证触发 Vue 的 unmounted
        onUnload() {
            this.shutdown();
        },

        onHide() {
            this.shutdown();
        },

        shutdown() {
            this.stopLoops();
            if (this.hideTimer !== null) {
                clearTimeout(this.hideTimer);
                this.hideTimer = null;
            }
            if (this.player) {
                try {
                    this.player.control('stop');
                    this.player.detach();
                } catch {
                    // 释放失败不影响页面关闭
                }
                this.player = null;
            }
            this.playing = false;
        },

        goBack() {
            this.shutdown();
            this.$page.finish();
        },
    },
});

export default videoPlayer;
