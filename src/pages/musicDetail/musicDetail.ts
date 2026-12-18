// 歌曲详情页：展示封面与信息，支持下载（带进度条）和进入独立播放器页面。

import { defineComponent } from 'vue';
import { showError, showSuccess } from '../../components/ToastMessage';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { exec, exists, joinPath, shellQuote, statPath } from '../../utils/nativeShell';
import { withTimeout } from '../../utils/async';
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
            downloadProgress: 0,
            downloadedBytes: 0,
            totalBytes: 0,
            progressTimer: null as number | null,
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
            if (!Number.isFinite(this.duration) || this.duration <= 0) { return '--:--'; }
            const total = Math.floor(this.duration);
            return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
        },

        progressWidth(): string {
            return `${Math.max(0, Math.min(100, this.downloadProgress))}%`;
        },

        progressText(): string {
            if (this.totalBytes > 0) {
                return `${this.formatSize(this.downloadedBytes)} / ${this.formatSize(this.totalBytes)} · ${this.downloadProgress}%`;
            }
            if (this.downloadedBytes > 0) {
                return `已下载 ${this.formatSize(this.downloadedBytes)}`;
            }
            return '正在连接音源…';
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

    unmounted() {
        this.clearProgressTimer();
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        openPlayer() {
            $falcon.navTo('musicPlayer', {
                id: this.id,
                source: this.source,
                name: this.name,
                artist: this.artist,
                album: this.album,
                pic: this.pic,
                duration: this.duration,
            });
        },

        clearProgressTimer() {
            if (this.progressTimer !== null) {
                clearInterval(this.progressTimer);
                this.progressTimer = null;
            }
        },

        async readDownloadedSize(path: string): Promise<number> {
            try {
                const raw = await withTimeout(exec(`wc -c < ${shellQuote(path)} 2>/dev/null`), 2500, '');
                return Number(String(raw || '').trim()) || 0;
            } catch {
                return 0;
            }
        },

        async readHeaderContentLength(headerPath: string): Promise<number> {
            try {
                const raw = await withTimeout(
                    exec(`grep -i '^content-length:' ${shellQuote(headerPath)} 2>/dev/null | tail -1`),
                    2500,
                    ''
                );
                const match = /(\d+)/.exec(String(raw || ''));
                return match ? Number(match[1]) || 0 : 0;
            } catch {
                return 0;
            }
        },

        async fetchContentLength(url: string): Promise<number> {
            try {
                const raw = await withTimeout(
                    exec(
                        `curl -s -k -L -I --connect-timeout 8 --max-time 12 ` +
                        `-A 'Mozilla/5.0 (Linux; armv7l)' ${shellQuote(url)}`
                    ),
                    15000,
                    ''
                );
                const matches = String(raw || '').match(/content-length:\s*(\d+)/gi);
                if (!matches || !matches.length) { return 0; }
                const match = /(\d+)/.exec(matches[matches.length - 1]);
                return match ? Number(match[1]) || 0 : 0;
            } catch {
                return 0;
            }
        },

        startProgressTimer(temp: string, headerPath: string) {
            this.clearProgressTimer();
            this.progressTimer = setInterval(async () => {
                const size = await this.readDownloadedSize(temp);
                this.downloadedBytes = size;
                if (this.totalBytes <= 0) {
                    const headerSize = await this.readHeaderContentLength(headerPath);
                    if (headerSize > 0) { this.totalBytes = headerSize; }
                }
                if (this.totalBytes > 0) {
                    this.downloadProgress = Math.min(99, Math.round((size / this.totalBytes) * 100));
                }
                this.$forceUpdate();
            }, 500) as unknown as number;
        },

        async download() {
            if (this.downloading) { return; }
            if (!this.id) {
                showError('缺少歌曲 ID');
                return;
            }
            this.downloading = true;
            this.status = '正在解析音源…';
            this.downloadProgress = 0;
            this.downloadedBytes = 0;
            this.totalBytes = 0;
            this.downloadedPath = '';
            this.$forceUpdate();

            let temp = '';
            let headerPath = '';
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
                headerPath = `/tmp/cheymin-song-${Date.now()}.hdr`;
                this.status = '正在获取文件信息…';
                this.$forceUpdate();

                this.totalBytes = await this.fetchContentLength(url);
                this.status = '正在下载…';
                this.$forceUpdate();

                const cmd =
                    `curl -s -k -L --connect-timeout 15 --max-time 600 ` +
                    `-A 'Mozilla/5.0 (Linux; armv7l)' ` +
                    `-D ${shellQuote(headerPath)} ` +
                    `-o ${shellQuote(temp)} ` +
                    `-w '%{http_code} %{content_type} %{size_download}' ` +
                    shellQuote(url);
                const metaPromise = exec(cmd);
                this.startProgressTimer(temp, headerPath);
                const meta = await withTimeout(metaPromise, 620000, '');
                this.clearProgressTimer();

                const parts = String(meta || '').trim().split(/\s+/);
                const httpCode = Number(parts[0]) || 0;
                const contentType = String(parts[1] || '').toLowerCase();
                const size = Number(parts[2]) || 0;

                if (this.totalBytes <= 0) {
                    const headerSize = await this.readHeaderContentLength(headerPath);
                    if (headerSize > 0) { this.totalBytes = headerSize; }
                }
                if (size > 0) {
                    this.downloadedBytes = size;
                    this.downloadProgress = 100;
                }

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
                this.downloadProgress = 100;
                this.status = `已下载：${info.size > 0 ? this.formatSize(info.size) : ''}`;
                showSuccess('下载完成');
            } catch (e) {
                this.clearProgressTimer();
                if (temp) {
                    await exec(`rm -f ${shellQuote(temp)}`).catch(() => undefined);
                }
                this.status = String(e || '下载失败');
                showError(this.status);
            } finally {
                this.clearProgressTimer();
                if (headerPath) {
                    exec(`rm -f ${shellQuote(headerPath)} 2>/dev/null; true`).catch(() => undefined);
                }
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
