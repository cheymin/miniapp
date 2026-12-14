// 歌曲详情页：展示封面与信息，只提供下载，不提供播放。

import { defineComponent } from 'vue';
import { showError, showSuccess } from '../../components/ToastMessage';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { exec, exists, joinPath, shellQuote, statPath } from '../../utils/nativeShell';
import { loadSettings } from '../../utils/settingsStore';
import { songDownloadUrl } from '../../utils/musicApi';
import type { MusicSource, Song } from '../../utils/musicApi';

export type musicDetailOptions = {
    id?: string;
    source?: string;
    name?: string;
    artist?: string;
    album?: string;
    pic?: string;
    duration?: number;
};

function safeName(value: string): string {
    const cleaned = String(value || '')
        .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
        .replace(/\s+/g, ' ')
        .replace(/^[.\s]+|[.\s]+$/g, '')
        .trim();
    return (cleaned || '未命名').slice(0, 80);
}

function detectExt(url: string): string {
    const match = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(String(url || ''));
    if (!match) { return 'mp3'; }
    const ext = match[1].toLowerCase();
    return /^(mp3|flac|m4a|aac|wav|ogg|opus)$/.test(ext) ? ext : 'mp3';
}

const musicDetail = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<musicDetailOptions>,
            id: '',
            source: 'netease' as MusicSource,
            name: '',
            artist: '',
            album: '',
            pic: '',
            duration: 0,
            downloading: false,
            status: '',
            downloadedPath: '',
        };
    },

    computed: {
        picUrl(): string {
            return this.pic ? normalizeImageUrl(this.pic, true) : '';
        },

        sourceLabel(): string {
            return this.source === 'gqh' ? '歌曲海' : '网易云';
        },

        durationText(): string {
            if (!this.duration || this.duration <= 0) { return '--:--'; }
            const total = Math.floor(this.duration);
            return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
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
        const options = (page.loadOptions || page.options || {}) as musicDetailOptions;
        this.id = String(options.id || '');
        this.source = options.source === 'gqh' ? 'gqh' : 'netease';
        this.name = String(options.name || '未知歌曲');
        this.artist = String(options.artist || '');
        this.album = String(options.album || '');
        this.pic = String(options.pic || '');
        this.duration = Number(options.duration) || 0;
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        async download() {
            if (this.downloading) { return; }
            if (!this.id) {
                showError('缺少歌曲 ID');
                return;
            }
            this.downloading = true;
            this.status = '正在解析音源…';
            this.$forceUpdate();

            let temp = '';
            try {
                const settings = await loadSettings(true);
                const dir = settings.musicDownloadDir || '/userdisk/Music';
                await exec(`mkdir -p ${shellQuote(dir)}`);

                const url = await songDownloadUrl(this.song);
                const ext = detectExt(url);
                const base = safeName(`${this.artist || '未知歌手'} - ${this.name}`);

                let target = joinPath(dir, `${base}.${ext}`);
                let index = 1;
                while (await exists(target)) {
                    target = joinPath(dir, `${base}_${index}.${ext}`);
                    index += 1;
                }

                temp = `/tmp/cheymin-song-${Date.now()}.${ext}`;
                this.status = '正在下载…';
                this.$forceUpdate();

                const meta = await exec(
                    `curl -s -k -L --connect-timeout 15 --max-time 600 ` +
                    `-A 'Mozilla/5.0 (Linux; armv7l)' ` +
                    `-o ${shellQuote(temp)} ` +
                    `-w '%{http_code} %{content_type} %{size_download}' ` +
                    shellQuote(url)
                );
                const parts = String(meta || '').trim().split(/\s+/);
                const httpCode = Number(parts[0]) || 0;
                const contentType = String(parts[1] || '').toLowerCase();
                const size = Number(parts[2]) || 0;

                if (
                    httpCode >= 400 || size <= 0 ||
                    contentType.indexOf('json') >= 0 ||
                    contentType.indexOf('text/html') >= 0
                ) {
                    throw new Error('音源解析失败，可能版权受限或上游不可用');
                }

                await exec(`mv -f ${shellQuote(temp)} ${shellQuote(target)}`);
                const info = await statPath(target);
                if (!info || info.dir || info.size <= 0) {
                    throw new Error('下载文件为空');
                }

                this.downloadedPath = target;
                this.status = `已下载：${info.size > 0 ? this.formatSize(info.size) : ''}`;
                showSuccess('下载完成');
            } catch (e) {
                if (temp) {
                    await exec(`rm -f ${shellQuote(temp)}`).catch(() => undefined);
                }
                this.status = String(e || '下载失败');
                showError(this.status);
            } finally {
                this.downloading = false;
                this.$forceUpdate();
            }
        },

        formatSize(size: number): string {
            if (size < 1024) { return `${size} B`; }
            if (size < 1024 * 1024) { return `${(size / 1024).toFixed(1)} K`; }
            return `${(size / 1024 / 1024).toFixed(1)} M`;
        },
    },
});

export default musicDetail;
