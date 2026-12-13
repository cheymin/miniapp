// 音乐页：搜索/热歌榜 + 音频播放（上游 music.cheymin.top）。

import { defineComponent } from 'vue';
import { showError, showSuccess } from '../../components/ToastMessage';
import { openSystemInput } from '../../utils/systemInput';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { exec, shellQuote } from '../../utils/nativeShell';
import { loadSettings } from '../../utils/settingsStore';
import {
    LyricLine,
    Song,
    hotSongs,
    parseLyric,
    searchSongs,
    songLyric,
    songStreamUrl,
} from '../../utils/musicApi';
import {
    downloadAudio,
    isDecoderAlive,
    pauseAudio,
    playAudio,
    positionSeconds,
    resumeAudio,
    stopAudio,
} from '../../utils/audio';

export type musicOptions = {};

const music = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<musicOptions>,
            songs: [] as Song[],
            keyword: '',
            loading: false,
            loadingText: '正在加载热歌榜…',

            current: null as Song | null,
            currentIndex: -1,
            playing: false,
            paused: false,
            preparing: false,
            status: '',
            position: 0,
            duration: 0,
            playToken: 0,
            checking: false,

            lyric: [] as LyricLine[],
            lyricIndex: -1,

            tickTimer: null as number | null,
        };
    },

    computed: {
        currentName(): string {
            if (!this.current) { return '未选择歌曲'; }
            return this.current.name;
        },

        currentArtist(): string {
            return this.current ? this.current.artist : '点击列表播放';
        },

        positionText(): string {
            return `${this.formatTime(this.position)} / ${this.formatTime(this.duration)}`;
        },

        lyricText(): string {
            if (this.preparing) { return this.status || '正在解析音源…'; }
            if (this.lyricIndex >= 0 && this.lyric[this.lyricIndex]) {
                return this.lyric[this.lyricIndex].text;
            }
            return this.status || '';
        },

        progressPercent(): number {
            if (this.duration <= 0) { return 0; }
            return Math.max(0, Math.min(100, (this.position / this.duration) * 100));
        },
    },

    mounted() {
        loadSettings(true).then(() => this.loadHot());
        this.tickTimer = setInterval(() => this.tick(), 500) as unknown as number;
    },

    unmounted() {
        if (this.tickTimer !== null) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
        }
        this.playToken += 1;
        stopAudio().catch(() => undefined);
    },

    methods: {
        formatTime(seconds: number): string {
            if (!Number.isFinite(seconds) || seconds <= 0) { return '00:00'; }
            const total = Math.floor(seconds);
            return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
        },

        picOf(song: Song): string {
            return song.pic ? normalizeImageUrl(song.pic, true) : '';
        },

        goBack() {
            this.$page.finish();
        },

        async loadHot() {
            this.loading = true;
            this.loadingText = '正在加载热歌榜…';
            this.$forceUpdate();
            try {
                const songs = await hotSongs();
                if (songs.length) {
                    this.songs = songs;
                    this.keyword = '';
                } else {
                    this.status = '热歌榜为空，试试搜索';
                }
            } catch (e) {
                showError(String(e || '加载失败'));
            } finally {
                this.loading = false;
                this.$forceUpdate();
            }
        },

        search() {
            openSystemInput(
                () => this.keyword,
                async (value) => {
                    const keyword = value.trim();
                    if (!keyword) { return; }
                    this.keyword = keyword;
                    this.loading = true;
                    this.loadingText = `正在搜索「${keyword}」…`;
                    this.$forceUpdate();
                    try {
                        const songs = await searchSongs(keyword);
                        this.songs = songs;
                        if (!songs.length) { showSuccess('没有找到歌曲'); }
                    } catch (e) {
                        showError(String(e || '搜索失败'));
                    } finally {
                        this.loading = false;
                        this.$forceUpdate();
                    }
                },
                (value) => {
                    if (!value.trim()) { return '请输入歌名或歌手'; }
                }
            );
        },

        async playAt(index: number) {
            const song = this.songs[index];
            if (!song) { return; }
            this.playToken += 1;
            const token = this.playToken;

            this.current = song;
            this.currentIndex = index;
            this.preparing = true;
            this.playing = false;
            this.paused = false;
            this.position = 0;
            this.duration = song.duration || 0;
            this.lyric = [];
            this.lyricIndex = -1;
            this.status = '正在下载音源…';
            this.$forceUpdate();

            try {
                const url = await songStreamUrl(song.id);
                const local = await downloadAudio(url);
                if (token !== this.playToken) { return; }

                let total = song.duration || 0;
                if (total <= 0) { total = await this.probeDuration(local); }
                this.duration = total;
                await playAudio(local, total, 0);
                if (token !== this.playToken) { return; }

                this.preparing = false;
                this.playing = true;
                this.paused = false;
                this.status = '';
                this.$forceUpdate();
                this.loadLyric(song.id);
            } catch (e) {
                if (token !== this.playToken) { return; }
                this.preparing = false;
                this.playing = false;
                this.status = String(e || '播放失败');
                showError(this.status);
                this.$forceUpdate();
            }
        },

        async probeDuration(path: string): Promise<number> {
            const output = await exec(
                `ffmpeg -hide_banner -i ${shellQuote(path)} 2>&1 | head -n 30`
            ).catch(() => '');
            const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output || '');
            if (!match) { return 0; }
            return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
        },

        async loadLyric(id: string) {
            try {
                const raw = await songLyric(id);
                this.lyric = parseLyric(raw);
            } catch {
                this.lyric = [];
            }
        },

        async togglePlay() {
            if (this.preparing) { return; }
            if (!this.current) {
                if (this.songs.length) { this.playAt(0); }
                return;
            }
            try {
                if (this.playing) {
                    await pauseAudio();
                    this.playing = false;
                    this.paused = true;
                } else {
                    await resumeAudio();
                    this.playing = true;
                    this.paused = false;
                }
                this.$forceUpdate();
            } catch (e) {
                showError(String(e || '操作失败'));
            }
        },

        prev() {
            if (!this.songs.length) { return; }
            const nextIndex = this.currentIndex > 0 ? this.currentIndex - 1 : this.songs.length - 1;
            this.playAt(nextIndex);
        },

        next() {
            if (!this.songs.length) { return; }
            const nextIndex = this.currentIndex >= 0 && this.currentIndex < this.songs.length - 1
                ? this.currentIndex + 1
                : 0;
            this.playAt(nextIndex);
        },

        updateLyric() {
            if (!this.lyric.length) { return; }
            let index = -1;
            for (let i = 0; i < this.lyric.length; i += 1) {
                if (this.lyric[i].time <= this.position + 0.2) {
                    index = i;
                } else {
                    break;
                }
            }
            if (index !== this.lyricIndex) {
                this.lyricIndex = index;
                this.$forceUpdate();
            }
        },

        async tick() {
            if (this.playing) {
                this.position = this.duration > 0
                    ? Math.min(this.duration, positionSeconds())
                    : positionSeconds();
                this.updateLyric();
                this.$forceUpdate();
            }

            if (!this.playing || this.checking) { return; }
            this.checking = true;
            try {
                const alive = await isDecoderAlive();
                if (!alive && this.playing) {
                    this.playing = false;
                    const nearEnd = this.duration > 0 && this.position >= this.duration - 2;
                    if (nearEnd || this.position > 5) {
                        // 自然播完：自动下一首
                        this.next();
                    } else {
                        // 刚开始就没声，多半是解码失败，避免无限自动切歌
                        this.status = '播放失败或音源不可用';
                        this.$forceUpdate();
                    }
                }
            } catch {
                // 检测失败不视为结束
            } finally {
                this.checking = false;
            }
        },
    },
});

export default music;
