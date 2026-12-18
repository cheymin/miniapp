// 更新页：拉取最近 5 个 GitHub Release，用户可自选版本下载安装。所有网络操作带超时。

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

interface ReleaseItem {
    version: string;
    title: string;
    publishedAt: string;
    notes: string;
    downloadUrl: string;
    fileSize: number;
    prerelease: boolean;
}

const MIRRORS: Mirror[] = [
    { id: 'github', name: 'GitHub 直连', buttonName: 'github', enabled: false, urlPattern: '{url}' },
    { id: 'ghproxy', name: 'ghproxy.net', buttonName: 'ghproxy', enabled: true, urlPattern: 'https://ghproxy.net/{url}' },
    { id: 'langningchen', name: 'langningchen 源', buttonName: 'langning', enabled: true, urlPattern: 'https://proxy.langningchen.com/{url}' },
];

const CHECK_TIMEOUT = 15000;
const DOWNLOAD_TIMEOUT = 300000;
const MAX_RELEASES = 5;

const update = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<UpdateOptions>,

            status: 'idle' as 'idle' | 'checking' | 'available' | 'downloading' | 'installing' | 'updated' | 'error',
            errorMessage: '',
            hint: '',

            currentVersion: APP_VERSION,
            latestVersion: '',
            selectedVersion: '',
            releaseNotes: '',
            downloadUrl: '',
            fileSize: 0,
            deviceModel: DEVICE_MODEL,
            releases: [] as ReleaseItem[],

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
                case 'available': return this.selectedVersion ? `已选择 v${this.selectedVersion}` : `发现新版本 v${this.latestVersion}`;
                case 'downloading': return '正在下载…';
                case 'installing': return '正在安装…';
                case 'updated': return `当前 v${this.currentVersion}`;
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
            return !!this.selectedVersion && !!this.downloadUrl;
        },

        installButtonText(): string {
            if (!this.canInstall) { return '无安装包'; }
            const cmp = this.compareVersions(this.selectedVersion, this.currentVersion);
            if (cmp > 0) { return '安装更新'; }
            if (cmp < 0) { return '回退安装'; }
            return '重新安装';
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

        formatDate(value: string): string {
            const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
            if (!match) { return ''; }
            return `${match[1]}-${match[2]}-${match[3]}`;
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

        pickAsset(assets: any[], version: string): any {
            if (!Array.isArray(assets)) { return null; }
            const exact = `miniapp_${this.deviceModel}_v${version}.amr`;
            let asset = assets.find((item: any) => item && item.name === exact);
            if (!asset) {
                const deviceRe = new RegExp(`miniapp_${this.deviceModel}_v[0-9.]+\\.amr$`, 'i');
                asset = assets.find((item: any) => item && deviceRe.test(String(item.name || '')));
            }
            if (!asset) {
                asset = assets.find((item: any) => item && /\.amr$/i.test(String(item.name || '')));
            }
            return asset || null;
        },

        selectRelease(version: string) {
            const release = this.releases.find((item) => item.version === version);
            if (!release) { return; }
            this.selectedVersion = release.version;
            this.releaseNotes = release.notes || '暂无更新说明';
            this.downloadUrl = release.downloadUrl;
            this.fileSize = release.fileSize;
            if (this.status !== 'downloading' && this.status !== 'installing' && this.status !== 'checking') {
                const cmp = this.compareVersions(release.version, this.currentVersion);
                if (cmp !== 0) {
                    this.status = 'available';
                    this.hint = release.downloadUrl
                        ? `已选择 v${release.version}，可下载安装`
                        : `v${release.version} 没有可下载的安装包`;
                } else {
                    this.status = 'updated';
                    this.hint = release.downloadUrl
                        ? `当前已是 v${release.version}，可重新安装`
                        : `当前已是最新版本 v${this.currentVersion}`;
                }
            }
            this.$forceUpdate();
        },

        releaseTag(version: string): string {
            if (version === this.currentVersion) { return '当前'; }
            return this.compareVersions(version, this.currentVersion) > 0 ? '新版本' : '旧版本';
        },

        releaseTagClass(version: string): string {
            if (version === this.currentVersion) { return 'upd-release-tag upd-release-tag-cur'; }
            return this.compareVersions(version, this.currentVersion) > 0
                ? 'upd-release-tag upd-release-tag-new'
                : 'upd-release-tag upd-release-tag-old';
        },

        async checkForUpdates() {
            if (this.busy) { return; }
            this.status = 'checking';
            this.errorMessage = '';
            this.hint = '正在连接 GitHub…';
            this.releases = [];
            this.selectedVersion = '';
            this.downloadUrl = '';
            this.fileSize = 0;
            this.$forceUpdate();

            try {
                const repo = `${GITHUB_OWNER}/${RELEASE_REPO}`;
                const list = await this.curlJson(`https://api.github.com/repos/${repo}/releases?per_page=10`, 12);
                const items: ReleaseItem[] = [];
                if (Array.isArray(list)) {
                    for (const data of list) {
                        if (!data || data.draft) { continue; }
                        const version = String(data.tag_name || '').replace(/^v/i, '');
                        if (!version) { continue; }
                        const asset = this.pickAsset(data.assets, version);
                        items.push({
                            version,
                            title: String(data.name || `v${version}`),
                            publishedAt: String(data.published_at || ''),
                            notes: String(data.body || ''),
                            downloadUrl: asset ? String(asset.browser_download_url || '') : '',
                            fileSize: asset ? (Number(asset.size) || 0) : 0,
                            prerelease: !!data.prerelease,
                        });
                        if (items.length >= MAX_RELEASES) { break; }
                    }
                }
                items.sort((a, b) => this.compareVersions(b.version, a.version));
                this.releases = items;

                if (!items.length) {
                    // 没有 Release 时尝试 tags，至少显示最新标签
                    const tags = await this.curlJson(`https://api.github.com/repos/${repo}/tags?per_page=1`, 8);
                    if (Array.isArray(tags) && tags.length && tags[0].name) {
                        this.latestVersion = String(tags[0].name).replace(/^v/i, '');
                        this.status = this.compareVersions(this.latestVersion, this.currentVersion) > 0 ? 'available' : 'updated';
                        this.hint = '仓库暂无 Release 安装包，只有标签版本';
                        return;
                    }
                    this.status = 'error';
                    this.errorMessage = '没有获取到任何版本信息';
                    this.hint = this.errorMessage;
                    return;
                }

                this.latestVersion = items[0].version;
                this.selectRelease(items[0].version);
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
                if (!this.canInstall) { showError('请选择带安装包的版本'); }
                return;
            }
            this.status = 'downloading';
            this.progress = 0;
            this.downloadedBytes = 0;
            this.hint = `正在下载 v${this.selectedVersion}…`;
            this.$forceUpdate();

            try {
                const url = await this.mirrorUrl(this.downloadUrl);
                this.downloadPath = `/userdisk/pentool_update_${Date.now()}.amr`;
                await exec(`rm -f ${shellQuote(this.downloadPath)}`);

                this.startProgressTimer();
                this.hint = `正在下载 v${this.selectedVersion}…`;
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
                this.hint = `v${this.selectedVersion} 下载完成，正在安装…`;
                this.$forceUpdate();

                await withTimeout(installAmrPackage(this.downloadPath), 30000, '安装超时');
                this.status = 'updated';
                this.hint = '安装完成，正在重启应用…';
                showSuccess('更新已安装，正在重启应用');
                exec(`rm -f ${shellQuote(this.downloadPath)} 2>/dev/null; true`).catch(() => undefined);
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
