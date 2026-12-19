// 独立音乐播放器页：原生 Player 纯音频播放，支持点击/拖动进度条 seek。

import { defineComponent } from 'vue';
import { Player } from 'langningchen';
import { showError, showSuccess, showWarning } from '../../components/ToastMessage';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { exec, shellQuote, statPath } from '../../utils/nativeShell';
import { withTimeout } from '../../utils/async';
import { getCachedScreenSize } from '../../utils/device';
import { songDownloadUrl } from '../../utils/musicApi';
import { ensureLocalAudio, loadLyricsFor, readMusicState, writeMusicState } from '../../utils/musicPlayback';
import type { LyricLine } from '../../utils/musicApi';
import playIcon from '../../../images/play/bf.png';
import pauseIcon from '../../../images/play/zt.png';
import type { MusicSource, Song } from '../../utils/musicApi';

export type musicPlayerOptions = {
    id?: string;
    source?: string;
    name?: string;
    artist?: string;
    album?: string;
    pic?: string;
    duration?: number;
};

const musicPlayer = defineComponent({
    data() {
        const screen = getCachedScreenSize();
        return {
            $page: {} as FalconPage<musicPlayerOptions>,
            id: '',
            source: 'netease' as MusicSource,
            name: '',
            artist: '',
            album: '',
            pic: '',
            duration: 0,

            screenWidth: screen.width || 560,
            screenHeight: screen.height || 170,
            trackLeft: 142,
            trackWidth: Math.max(120, (screen.width || 560) - 142 - 14),

            player: null as any,
            playing: false,
            playPaused: false,
            playLoading: false,
            playUrl: '',
            playLocalPath: '',
            playPosition: 0,
            playDuration: 0,
            playError: '',
            status: '',
            playTimer: null as number | null,
            queue: [] as Song[],
            queueIdx: -1,
            playMode: 'order' as 'order' | 'loop' | 'single',
            speed: 1,

            dragging: false,
            dragPosition: 0,
            playIcon,
            pauseIcon,
            lyrics: [] as LyricLine[],
            lyricIndex: 0,
        };
    },

    computed: {
        picUrl(): string {
            return this.pic ? normalizeImageUrl(this.pic, true) : '';
        },

        sourceLabel(): string {
            return this.source === 'gqh' ? '歌曲海' : '网易云';
        },

        displayPosition(): number {
            return this.dragging ? this.dragPosition : this.playPosition;
        },

        progressWidth(): string {
            if (this.playDuration <= 0) { return '0%'; }
            const ratio = Math.max(0, Math.min(1, this.displayPosition / this.playDuration));
            return `${ratio * 100}%`;
        },

        currentText(): string {
            return this.formatTime(this.displayPosition / 1000);
        },

        totalText(): string {
            const seconds = this.playDuration > 0 ? this.playDuration / 1000 : this.duration;
            return this.formatTime(seconds);
        },

        playButtonText(): string {
            if (this.playLoading) { return '加载'; }
            if (this.playing) { return '暂停'; }
            if (this.playPaused) { return '继续'; }
            return '播放';
        },

        currentLyric(): string {
            if (!this.lyrics.length) { return ''; }
            const line = this.lyrics[this.lyricIndex];
            return line ? line.text : '';
        },

        nextLyric(): string {
            if (!this.lyrics.length) { return ''; }
            const line = this.lyrics[this.lyricIndex + 1];
            return line ? line.text : '';
        },

        modeText(): string {
            if (this.playMode === 'loop') { return '循环'; }
            if (this.playMode === 'single') { return '单曲'; }
            return '顺序';
        },

        speedText(): string {
            return `${this.speed}x`;
        },

        song(): Song {
            return {
                id: this.id,
                name: this.name,
                artist: this.artist,
                album: this.album,
                pic: this.pic,
                duration: this.duration,
                source: this.source,
            };
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as musicPlayerOptions;
        this.id = String(options.id || '');
        this.source = options.source === 'gqh' ? 'gqh' : 'netease';
        this.name = String(options.name || '未知歌曲');
        this.artist = String(options.artist || '');
        this.album = String(options.album || '');
        this.pic = String(options.pic || '');
        this.duration = Number(options.duration) || 0;
        this.playDuration = this.duration > 0 ? Math.round(this.duration * 1000) : 0;
        this.bootstrap();
    },

    unmounted() {
        this.persist();
        this.stopTimer();
    },

    methods: {
        readPlayerInfo(): any {
            try {
                if (Player && Player.info) { return Player.info() || null; }
            } catch {
                // 忽略原生播控异常
            }
            return null;
        },

        applyStateSong(state: any) {
            if (!state || !state.song) { return; }
            this.id = state.song.id;
            this.source = state.song.source;
            this.name = state.song.name;
            this.artist = state.song.artist;
            this.album = state.song.album;
            this.pic = state.song.pic;
            this.duration = state.song.duration;
            this.queue = state.queue.length ? state.queue : [state.song];
            this.queueIdx = state.queueIndex;
            this.playMode = state.playMode;
            this.speed = state.speed;
            this.playLocalPath = state.localPath;
            this.playUrl = state.url;
            this.playPosition = state.position;
            this.playDuration = state.duration || (this.duration > 0 ? Math.round(this.duration * 1000) : 0);
        },

        async bootstrap() {
            let state: any = null;
            try {
                state = await readMusicState();
            } catch {
                state = null;
            }
            const info = this.readPlayerInfo();
            const livePlaying = !!info && (!!info.playing || !!info.paused);

            if (this.id) {
                const sameAsLive = !!state && !!state.song && state.song.id === this.id && livePlaying;
                if (sameAsLive) {
                    // 这首已经在播：直接接管，别 stop + 重新下载，负责桌面会「断一下」
                    this.applyStateSong(state);
                    this.queueIdx = state.queueIndex >= 0 ? state.queueIndex : this.queueIdx;
                    this.playPosition = Number(info.position) > 0 ? Number(info.position) : this.playPosition;
                    this.playDuration = Number(info.duration) > 0 ? Number(info.duration) : this.playDuration;
                    this.playing = !!info.playing;
                    this.playPaused = !!info.paused;
                    this.loadLyrics();
                    if (this.playing || this.playPaused) { this.startTimer(); }
                    this.$forceUpdate();
                    return;
                }
                this.loadLyrics();
                setTimeout(() => { this.startPlayback(false); }, 120);
                return;
            }

            if (!state || !state.song) { return; }
            this.applyStateSong(state);
            if (info) {
                this.playing = !!info.playing;
                this.playPaused = !!info.paused;
                if (Number(info.position) > 0) { this.playPosition = Number(info.position); }
                if (Number(info.duration) > 0) { this.playDuration = Number(info.duration); }
            }
            this.loadLyrics();
            this.$forceUpdate();
            if (this.playing || this.playPaused) { this.startTimer(); }
        },

        // 本框架页面关闭走 onUnload/onHide，不保证触发 Vue 的 unmounted
        onUnload() {
            this.persist();
            this.stopTimer();
        },

        onHide() {
            this.persist();
            this.stopTimer();
        },

        persist() {
            if (!this.id) { return; }
            writeMusicState({
                song: this.song,
                queue: this.queue && this.queue.length ? this.queue : [this.song],
                queueIndex: this.queueIdx,
                playMode: this.playMode,
                speed: this.speed,
                localPath: this.playLocalPath,
                url: this.playUrl,
                position: this.playPosition,
                duration: this.playDuration,
                updatedAt: Date.now(),
            }).catch(() => undefined);
        },

        shutdown() {
            this.stopTimer();
            try {
                if (this.player) {
                    this.player.control('stop');
                    this.player.detach();
                }
            } catch {
                // 忽略停止异常
            }
            if (this.playLocalPath) {
                const path = this.playLocalPath;
                this.playLocalPath = '';
                exec(`rm -f ${shellQuote(path)} 2>/dev/null; true`).catch(() => undefined);
            }
            this.playing = false;
            this.playPaused = false;
        },

        goBack() {
            this.$page.finish();
        },

        formatTime(seconds: number): string {
            if (!Number.isFinite(seconds) || seconds <= 0) { return '00:00'; }
            const total = Math.floor(seconds);
            return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
        },

        async loadLyrics() {
            this.lyrics = [];
            this.lyricIndex = 0;
            const lines = await loadLyricsFor(this.song);
            this.lyrics = lines;
            this.updateLyricIndex();
            this.$forceUpdate();
        },

        updateLyricIndex() {
            if (!this.lyrics.length) { return; }
            const seconds = this.playPosition / 1000;
            let idx = 0;
            for (let i = 0; i < this.lyrics.length; i++) {
                if (this.lyrics[i].time <= seconds + 0.2) { idx = i; } else { break; }
            }
            this.lyricIndex = idx;
        },

        stopTimer() {
            if (this.playTimer !== null) {
                clearInterval(this.playTimer);
                this.playTimer = null;
            }
        },

        startTimer() {
            this.stopTimer();
            this.playTimer = setInterval(() => {
                if (!this.player) { return; }
                try {
                    const info = this.player.info();
                    if (!info) { return; }
                    if (!this.dragging) {
                        this.playPosition = Math.max(0, Number(info.position) || 0);
                    }
                    if (Number(info.duration) > 0) { this.playDuration = Number(info.duration); }
                    if (info.error) {
                        this.playError = String(info.error);
                        this.playing = false;
                        this.playPaused = false;
                        this.stopTimer();
                        showError(`播放失败：${this.playError}`);
                    } else if (info.eof) {
                        this.playing = false;
                        this.playPaused = false;
                        if (this.playPosition < 1500 && this.playDuration > 5000) {
                            this.playError = '播放失败：音频解码失败';
                            showError(this.playError);
                            this.stopTimer();
                            this.persist();
                        } else {
                            this.playPosition = this.playDuration || this.playPosition;
                            this.stopTimer();
                            this.persist();
                            this.onTrackEnded();
                        }
                    } else if (this.playing && !info.playing && !info.paused) {
                        this.playing = false;
                    }
                    this.updateLyricIndex();
                } catch {
                    // 忽略轮询异常
                }
                this.$forceUpdate();
            }, 300) as unknown as number;
        },

        async ensureLocalAudio(): Promise<void> {
            if (this.playLocalPath) { return; }
            const result = await ensureLocalAudio(this.song, this.playUrl, this.playLocalPath, (progress) => {
                this.status = progress.total > 0 ? `正在缓存音频 ${progress.percent}%` : '正在缓存音频…';
                this.$forceUpdate();
            });
            this.playUrl = result.url;
            this.playLocalPath = result.localPath;
        },

        onTrackEnded() {
            if (this.playMode === 'single') {
                this.startPlayback(false);
                return;
            }
            if (this.queue.length > 1) {
                const next = this.queueIdx + 1 >= this.queue.length ? 0 : this.queueIdx + 1;
                if (this.playMode === 'order' && next === 0) { return; }
                this.playTrack(next);
            }
        },

        async playTrack(index: number) {
            const song = this.queue[index];
            if (!song || !song.id || this.playLoading) { return; }
            this.queueIdx = index;
            this.id = song.id;
            this.source = song.source;
            this.name = song.name;
            this.artist = song.artist;
            this.album = song.album;
            this.pic = song.pic;
            this.duration = song.duration;
            this.playLocalPath = '';
            this.playUrl = '';
            this.playPosition = 0;
            this.playDuration = song.duration > 0 ? Math.round(song.duration * 1000) : 0;
            this.playError = '';
            this.lyrics = [];
            this.lyricIndex = 0;
            this.$forceUpdate();
            this.loadLyrics();
            await this.startPlayback(false);
        },

        playPrev() {
            if (this.queue.length <= 1) {
                this.startPlayback(false);
                return;
            }
            const index = this.queueIdx <= 0 ? this.queue.length - 1 : this.queueIdx - 1;
            this.playTrack(index);
        },

        playNext() {
            if (this.queue.length <= 1) {
                this.startPlayback(false);
                return;
            }
            const index = this.queueIdx + 1 >= this.queue.length ? 0 : this.queueIdx + 1;
            this.playTrack(index);
        },

        cycleMode() {
            if (this.playMode === 'order') { this.playMode = 'loop'; }
            else if (this.playMode === 'loop') { this.playMode = 'single'; }
            else { this.playMode = 'order'; }
            this.persist();
            this.$forceUpdate();
        },

        cycleSpeed() {
            const options = [1, 1.25, 1.5, 0.75];
            const index = options.indexOf(this.speed);
            this.speed = options[(index + 1) % options.length];
            try {
                (this.player || Player).control('speed', this.speed);
            } catch {
                // 忽略变速异常
            }
            this.persist();
            this.$forceUpdate();
        },

        async startPlayback(resume: boolean) {
            if (this.playLoading || !this.id) { return; }
            this.playLoading = true;
            this.playError = '';
            this.status = '正在准备播放…';
            this.$forceUpdate();
            try {
                await this.ensureLocalAudio();
                if (!this.player) { this.player = Player; }
                const durationMs = this.playDuration > 0
                    ? this.playDuration
                    : (this.duration > 0 ? Math.round(this.duration * 1000) : 0);
                const startMs = resume ? Math.max(0, this.playPosition) : 0;
                try { this.player.control('stop'); } catch { /* 忽略 */ }
                const ok = this.player.open('', this.playLocalPath, startMs, durationMs, 1);
                if (!ok) {
                    let detail = '';
                    try { detail = this.player.info().error || ''; } catch { detail = ''; }
                    throw new Error(detail || '音频解码启动失败');
                }
                this.playPosition = startMs;
                if (durationMs > 0) { this.playDuration = durationMs; }
                this.playing = true;
                this.playPaused = false;
                this.startTimer();
                this.persist();
            } catch (e) {
                this.playing = false;
                this.playPaused = false;
                this.playError = String(e || '播放失败');
                this.status = this.playError;
                showError(this.playError);
            } finally {
                this.playLoading = false;
                this.$forceUpdate();
            }
        },

        togglePlay() {
            if (this.playLoading) { return; }
            if (this.playing) {
                try { this.player?.control('pause'); } catch { /* 忽略 */ }
                this.playing = false;
                this.playPaused = true;
                this.stopTimer();
                this.persist();
                this.$forceUpdate();
                return;
            }
            if (this.playPaused) {
                try { this.player?.control('resume'); } catch { /* 忽略 */ }
                this.playing = true;
                this.playPaused = false;
                this.startTimer();
                this.persist();
                this.$forceUpdate();
                return;
            }
            const atEnd = this.playDuration > 0 && this.playPosition >= this.playDuration - 500;
            const resume = !atEnd && this.playPosition > 0 && !!this.playUrl;
            if (atEnd) { this.playPosition = 0; }
            this.startPlayback(resume);
        },

        seekTo(targetMs: number) {
            if (!this.player || !this.playLocalPath) {
                showWarning('请先点击播放');
                return;
            }
            const duration = this.playDuration || (this.duration > 0 ? Math.round(this.duration * 1000) : 0);
            let target = targetMs;
            if (!Number.isFinite(target) || target < 0) { target = 0; }
            if (duration > 0 && target > duration - 300) { target = duration - 300; }
            if (target < 0) { target = 0; }
            const wasPaused = this.playPaused || !this.playing;
            try {
                const ok = this.player.control('seek', target);
                if (!ok) { return; }
            } catch {
                return;
            }
            this.playPosition = target;
            this.playing = !wasPaused;
            this.playPaused = wasPaused;
            if (wasPaused) {
                try { this.player.control('pause'); } catch { /* 忽略 */ }
                this.stopTimer();
            } else {
                this.startTimer();
            }
            this.persist();
            this.$forceUpdate();
        },

        seekBy(deltaMs: number) {
            if (!this.player || !this.playLocalPath) {
                showWarning('请先点击播放');
                return;
            }
            this.seekTo(this.playPosition + deltaMs);
        },

        touchRatio(event: any): number {
            if (this.playDuration <= 0 || this.trackWidth <= 0) { return 0; }
            const touch = (event && (event.changedTouches && event.changedTouches[0]))
                || (event && (event.touches && event.touches[0]))
                || {};
            let x = Number(touch.locationX);
            if (!Number.isFinite(x) || x < 0) {
                const pageX = Number(touch.pageX);
                x = Number.isFinite(pageX) ? pageX - this.trackLeft : 0;
            }
            return Math.max(0, Math.min(1, x / this.trackWidth));
        },

        updateDrag(event: any) {
            const ratio = this.touchRatio(event);
            this.dragPosition = Math.round(ratio * this.playDuration);
            this.$forceUpdate();
        },

        onTrackStart(event: any) {
            if (this.playDuration <= 0) { return; }
            this.dragging = true;
            this.updateDrag(event);
        },

        onTrackMove(event: any) {
            if (!this.dragging) { return; }
            this.updateDrag(event);
        },

        onTrackEnd(event: any) {
            if (!this.dragging) { return; }
            this.updateDrag(event);
            const target = this.dragPosition;
            this.dragging = false;
            this.seekTo(target);
        },
    },
});

export default musicPlayer;
