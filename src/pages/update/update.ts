// 更新页：检查 GitHub Release 并下载安装。所有网络操作带超时，不阻塞其它页面。

import { defineComponent } from 'vue';
import { showError, showSuccess } from '../../components/ToastMessage';
import { APP_ID, APP_VERSION, DEVICE_MODEL, GITHUB_OWNER, RELEASE_REPO } from '../../utils/appInfo';
import { exec, shellQuote } from '../../utils/nativeShell';
import { withTimeout } from '../../utils/async';
import { installAmrPackage } from '../../utils/appRegistry';

export type UpdateOptions = {};

interface Mirror {
    id: string;
    name: string;
    buttonName: string;
    enabled: boolean;
    urlPattern: string;
}

const MIRRORS: Mirror[] = [
    { id: 'github', name: 'GitHub 直连', buttonName: 'github', enabled: false, urlPattern: '{url}' },
    { id: 'ghproxy', name: 'ghproxy.net', buttonName: 'ghproxy', enabled: true, urlPattern: 'https://ghproxy.net/{url}' },
    { id: 'langningchen', name: 'langningchen 源', buttonName: 'langning', enabled: true, urlPattern: 'https://proxy.langningchen.com/{url}' },
];

const CHECK_TIMEOUT = 12000;
const DOWNLOAD_TIMEOUT = 300000;

const update = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<UpdateOptions>,

            status: 'idle' as 'idle' | 'checking' | 'available' | 'downloading' | 'installing' | 'updated' | 'error',
            errorMessage: '',
            hint: '',

            currentVersion: APP_VERSION,
            latestVersion: '',
            releaseNotes: '',
            downloadUrl: '',
            fileSize: 0,
            deviceModel: DEVICE_MODEL,

            downloadPath: '',
            downloadedBytes: 0,
            progress: 0,
            progressTimer: null as number | null,

            mirrors: MIRRORS,
            selectedMirror: 'ghproxy',
            currentMirror: MIRRORS[1],
            useMirror: true,
            unlockInstall: false,
        };
    },

    mounted() {
        this.checkForUpdates();
    },

    computed: {
        statusText(): string {
            switch (this.status) {
                case 'idle': return '准备就绪';
                case 'checking': return '正在检查更新…';
                case 'available': return `发现新版本 v${this.latestVersion}`;
                case 'downloading': return '正在下载…';
                case 'installing': return '正在安装…';
                case 'updated': return '已是最新版本';
                case 'error': return '检查更新失败';
                default: return '';
            }
        },

        statusClass(): string {
            switch (this.status) {
                case 'idle': return 'status-idle';
                case 'checking': return 'status-checking';
                case 'available': return 'status-available';
                case 'updated': return 'status-updated';
                case 'downloading':
                case 'installing': return 'status-busy';
                default: return 'status-error';
            }
        },

        canInstall(): boolean {
            if (!this.latestVersion || !this.downloadUrl) { return false; }
            if (this.unlockInstall) { return true; }
            return this.compareVersions(this.latestVersion, this.currentVersion) > 0;
        },

        installButtonText(): string {
            if (!this.canInstall) { return '暂无更新'; }
            if (this.unlockInstall) {
                const cmp = this.compareVersions(this.latestVersion, this.currentVersion);
                return cmp < 0 ? '回退' : '安装';
            }
            return '安装';
        },

        busy(): boolean {
            return this.status === 'checking' || this.status === 'downloading' || this.status === 'installing';
        },

        formattedFileSize(): string {
            return this.formatSize(this.fileSize);
        },

        downloadedText(): string {
            return `${this.formatSize(this.downloadedBytes)} / ${this.formatSize(this.fileSize)}`;
        },

        progressWidth(): string {
            return `${Math.max(0, Math.min(100, this.progress))}%`;
        },
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        formatSize(size: number): string {
            if (!size || size <= 0) { return '--'; }
            if (size < 1024) { return `${size} B`; }
            if (size < 1024 * 1024) { return `${(size / 1024).toFixed(1)} KB`; }
            return `${(size / 1024 / 1024).toFixed(1)} MB`;
        },

        compareVersions(v1: string, v2: string): number {
            const a = String(v1 || '').replace(/^v/i, '').split('.').map((x) => Number(x) || 0);
            const b = String(v2 || '').replace(/^v/i, '').split('.').map((x) => Number(x) || 0);
            for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
                if ((a[i] || 0) > (b[i] || 0)) { return 1; }
                if ((a[i] || 0) < (b[i] || 0)) { return -1; }
            }
            return 0;
        },

        async curlJson(url: string, timeoutSec: number): Promise<any> {
            const cmd =
                `curl -s -k -L --connect-timeout 6 --max-time ${timeoutSec} ` +
                `-A 'Pentool/${APP_VERSION}' -H 'Accept: application/vnd.github+json' ` +
                shellQuote(url);
            const raw = await withTimeout(exec(cmd), CHECK_TIMEOUT, '');
            if (!raw) { return null; }
            try {
                return JSON.parse(raw);
            } catch {
                return null;
            }
        },

        async checkForUpdates() {
            if (this.busy) { return; }
            this.status = 'checking';
            this.errorMessage = '';
            this.hint = '正在连接 GitHub…';
            this.$forceUpdate();

            try {
                const repo = `${GITHUB_OWNER}/${RELEASE_REPO}`;
                let data = await this.curlJson(`https://api.github.com/repos/${repo}/releases/latest`, 10);
                if (!data || !data.tag_name) {
                    // 没有 Release 时尝试 tags，至少能显示最新版本号
                    const tags = await this.curlJson(`https://api.github.com/repos/${repo}/tags?per_page=1`, 8);
                    if (Array.isArray(tags) && tags.length && tags[0].name) {
                        this.latestVersion = String(tags[0].name).replace(/^v/i, '');
                        this.releaseNotes = '仓库暂无 Release 资源，只有标签版本。';
                        this.downloadUrl = '';
                        this.fileSize = 0;
                        const cmp = this.compareVersions(this.latestVersion, this.currentVersion);
                        this.status = cmp > 0 ? 'available' : 'updated';
                        this.hint = cmp > 0 ? '发现新标签，但暂无安装包' : '当前已是最新版本';
                        return;
                    }
                    this.status = 'updated';
                    this.hint = '仓库暂无发布版本，当前已是最新';
                    return;
                }

                this.latestVersion = String(data.tag_name).replace(/^v/i, '');
                this.releaseNotes = data.body || '暂无更新说明';
                this.downloadUrl = '';
                this.fileSize = 0;

                const assets = Array.isArray(data.assets) ? data.assets : [];
                const exact = `miniapp_${this.deviceModel}_v${this.latestVersion}.amr`;
                let asset = assets.find((item: any) => item && item.name === exact);
                if (!asset) {
                    const deviceRe = new RegExp(`miniapp_${this.deviceModel}_v[0-9.]+\\.amr$`, 'i');
                    asset = assets.find((item: any) => item && deviceRe.test(String(item.name || '')));
                }
                if (!asset) {
                    asset = assets.find((item: any) => item && /\.amr$/i.test(String(item.name || '')));
                }

                if (asset) {
                    this.downloadUrl = String(asset.browser_download_url || '');
                    this.fileSize = Number(asset.size) || 0;
                }

                const cmp = this.compareVersions(this.latestVersion, this.currentVersion);
                if (cmp > 0) {
                    this.status = 'available';
                    this.hint = asset ? `发现新版本 v${this.latestVersion}` : '有新版本，但没有可下载的 .amr 安装包';
                } else {
                    this.status = 'updated';
                    this.hint = `已是最新版本 v${this.currentVersion}`;
                }
            } catch (e) {
                this.status = 'error';
                this.errorMessage = String(e || '网络连接失败');
                this.hint = this.errorMessage;
                showError(`检查更新失败：${this.errorMessage}`);
            } finally {
                this.$forceUpdate();
            }
        },

        selectMirror(mirrorId: string) {
            const mirror = this.mirrors.find((item) => item.id === mirrorId);
            if (!mirror) { return; }
            this.selectedMirror = mirrorId;
            this.currentMirror = mirror;
            this.useMirror = mirror.enabled;
            this.$forceUpdate();
        },

        toggleUnlock() {
            this.unlockInstall = !this.unlockInstall;
            this.$forceUpdate();
        },

        mirrorUrl(url: string): Promise<string> {
            return Promise.resolve().then(() => {
                if (!this.useMirror || !this.currentMirror.enabled) { return url; }
                const pattern = this.currentMirror.urlPattern || '{url}';
                return pattern.replace('{url}', url);
            });
        },

        clearProgressTimer() {
            if (this.progressTimer !== null) {
                clearInterval(this.progressTimer);
                this.progressTimer = null;
            }
        },

        async readDownloadedSize(): Promise<number> {
            try {
                const raw = await withTimeout(
                    exec(`wc -c < ${shellQuote(this.downloadPath)} 2>/dev/null`),
                    3000,
                    ''
                );
                return Number(String(raw || '').trim()) || 0;
            } catch {
                return 0;
            }
        },

        startProgressTimer() {
            this.clearProgressTimer();
            this.progressTimer = setInterval(async () => {
                const size = await this.readDownloadedSize();
                this.downloadedBytes = size;
                if (this.fileSize > 0) {
                    this.progress = Math.min(100, Math.round((size / this.fileSize) * 100));
                }
                this.$forceUpdate();
            }, 800) as unknown as number;
        },

        async downloadUpdate() {
            if (this.busy || !this.canInstall) {
                if (!this.canInstall) { showError('没有可安装的更新'); }
                return;
            }
            this.status = 'downloading';
            this.progress = 0;
            this.downloadedBytes = 0;
            this.hint = '正在准备下载…';
            this.$forceUpdate();

            try {
                const url = await this.mirrorUrl(this.downloadUrl);
                this.downloadPath = `/userdisk/pentool_update_${Date.now()}.amr`;
                await exec(`rm -f ${shellQuote(this.downloadPath)}`);

                this.startProgressTimer();
                this.hint = '正在下载更新包…';
                this.$forceUpdate();

                const cmd =
                    `curl -k -L --connect-timeout 10 --max-time 280 ` +
                    `-A 'Pentool/${APP_VERSION}' ` +
                    `-o ${shellQuote(this.downloadPath)} ` +
                    `-w '%{http_code} %{size_download}' ` +
                    shellQuote(url);
                const meta = await withTimeout(exec(cmd), DOWNLOAD_TIMEOUT, '');
                this.clearProgressTimer();

                const parts = String(meta || '').trim().split(/\s+/);
                const httpCode = Number(parts[0]) || 0;
                const size = await this.readDownloadedSize();
                this.downloadedBytes = size;
                this.progress = 100;

                if (!size || size <= 0 || (httpCode >= 400 && httpCode !== 0)) {
                    throw new Error(`下载失败（HTTP ${httpCode || '超时'}）`);
                }

                this.status = 'installing';
                this.hint = '下载完成，正在安装…';
                this.$forceUpdate();

                const result = await withTimeout(installAmrPackage(this.downloadPath), 30000, '安装超时');
                this.status = 'updated';
                this.hint = '安装完成，正在重启应用…';
                showSuccess('更新已安装，正在重启应用');
                exec(`rm -f ${shellQuote(this.downloadPath)} 2>/dev/null; true`).catch(() => undefined);
                // 原生库只有重新拉起应用进程才会加载新版
                exec(`miniapp_cli start ${APP_ID} > /dev/null 2>&1 &`).catch(() => undefined);
                setTimeout(() => {
                    try { this.$page.finish(); } catch { /* 忽略 */ }
                }, 800);
            } catch (e) {
                this.clearProgressTimer();
                this.status = 'error';
                this.errorMessage = String(e || '下载失败');
                this.hint = this.errorMessage;
                showError(`更新失败：${this.errorMessage}`);
            } finally {
                this.$forceUpdate();
            }
        },

        openGitHub() {
            showSuccess(`github.com/${GITHUB_OWNER}/${RELEASE_REPO}/releases`);
        },
    },
});

export default update;
