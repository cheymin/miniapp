// 音乐页：多音源搜索/榜单，点击进入详情下载（不再提供播放）。

import { defineComponent } from 'vue';
import { showError, showSuccess } from '../../components/ToastMessage';
import { openSystemInput } from '../../utils/systemInput';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { loadSettings, saveSettings } from '../../utils/settingsStore';
import { hotSongs, searchSongs } from '../../utils/musicApi';
import type { MusicSource, Song } from '../../utils/musicApi';

export type musicOptions = {};

const music = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<musicOptions>,
            songs: [] as Song[],
            keyword: '',
            loading: false,
            loadingText: '正在加载热歌榜…',
            source: 'netease' as MusicSource,
            hint: '',
        };
    },

    computed: {
        sourceLabel(): string {
            return this.source === 'gqh' ? '歌曲海' : '网易云';
        },

        listTitle(): string {
            if (this.keyword) { return `搜索：${this.keyword}`; }
            return this.source === 'gqh' ? '歌曲海' : '热歌榜';
        },
    },

    mounted() {
        loadSettings(true).then((settings) => {
            this.source = settings.musicSource;
            if (this.source === 'netease') {
                this.loadHot();
            } else {
                this.hint = '歌曲海音源：请输入关键词搜索';
                this.loading = false;
                this.$forceUpdate();
            }
        }).catch(() => this.loadHot());
    },

    methods: {
        formatTime(seconds: number): string {
            if (!Number.isFinite(seconds) || seconds <= 0) { return '--:--'; }
            const total = Math.floor(seconds);
            return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
        },

        picOf(song: Song): string {
            return song.pic ? normalizeImageUrl(song.pic, true) : '';
        },

        goBack() {
            this.$page.finish();
        },

        async switchSource(source: MusicSource) {
            if (source === this.source) { return; }
            this.source = source;
            this.songs = [];
            this.keyword = '';
            this.hint = '';
            this.loading = false;
            saveSettings({ musicSource: source }).catch(() => undefined);
            this.$forceUpdate();
            if (source === 'netease') {
                this.loadHot();
            } else {
                this.hint = '歌曲海音源：请输入关键词搜索';
                this.$forceUpdate();
            }
        },

        async loadHot() {
            if (this.source !== 'netease') { return; }
            this.loading = true;
            this.loadingText = '正在加载热歌榜…';
            this.hint = '';
            this.$forceUpdate();
            try {
                const songs = await hotSongs();
                if (songs.length) {
                    this.songs = songs;
                    this.keyword = '';
                } else {
                    this.hint = '热歌榜为空，试试搜索';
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
                (value) => {
                    const keyword = value.trim();
                    if (keyword) { this.runSearch(keyword); }
                },
                (value) => {
                    if (!value.trim()) { return '请输入歌名或歌手'; }
                }
            );
        },

        async runSearch(keyword: string) {
            this.keyword = keyword;
            this.loading = true;
            this.loadingText = `正在${this.sourceLabel}搜索「${keyword}」…`;
            this.hint = '';
            this.$forceUpdate();
            try {
                const songs = await searchSongs(keyword, this.source);
                this.songs = songs;
                if (!songs.length) {
                    this.hint = '没有找到歌曲，换个关键词试试';
                    showSuccess('没有找到歌曲');
                }
            } catch (e) {
                showError(String(e || '搜索失败'));
                this.hint = '搜索失败，请稍后重试';
            } finally {
                this.loading = false;
                this.$forceUpdate();
            }
        },

        refresh() {
            if (this.keyword) {
                this.runSearch(this.keyword);
            } else if (this.source === 'netease') {
                this.loadHot();
            } else {
                this.search();
            }
        },

        openSong(index: number) {
            const song = this.songs[index];
            if (!song) { return; }
            $falcon.navTo('musicDetail', {
                id: song.id,
                source: song.source,
                name: song.name,
                artist: song.artist,
                album: song.album,
                pic: song.pic,
                duration: song.duration,
            });
        },
    },
});

export default music;
