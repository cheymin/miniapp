// 文件快传页：在设备上起一个 HTTP 服务，同局域网设备用浏览器访问。

import { defineComponent } from 'vue';
import { Transfer } from 'langningchen';
import { showError, showSuccess } from '../../components/ToastMessage';
import { getCachedScreenSize } from '../../utils/device';
import { loadSettings, invalidateSettings, saveSettings } from '../../utils/settingsStore';

export type transferOptions = {};

const transfer = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<transferOptions>,
            server: null as any,
            running: false,
            busy: false,
            url: '',
            port: 0,
            root: '',
            allowFolder: true,
            uploading: false,
            uploadReceived: 0,
            uploadTotal: 0,
            error: '',
            portTarget: 8080,
            statusTimer: null as any,
            screenWidth: getCachedScreenSize().width,
            screenHeight: getCachedScreenSize().height,
        };
    },

    mounted() {
        loadSettings(true).then((settings) => {
            this.portTarget = settings.transferPort;
            this.root = settings.transferRoot;
            this.allowFolder = settings.transferAllowFolder;
            this.startServer();
        }).catch(() => this.startServer());
    },

    unmounted() {
        this.stopStatusPolling();
        this.stopServer(true);
        // 网页里可能改过 API Key，下次进设置/音乐时重新读文件
        invalidateSettings();
    },

    computed: {
        uploadPercent(): number {
            if (!this.uploadTotal || this.uploadTotal <= 0) { return 0; }
            return Math.min(100, Math.round((this.uploadReceived / this.uploadTotal) * 100));
        },
    },

    methods: {
        async startServer() {
            if (this.busy) { return; }
            this.busy = true;
            this.error = '';
            this.$forceUpdate();
            try {
                if (!this.server) { this.server = Transfer; }
                const result = this.server.start(this.portTarget || 8080, this.root || '');
                this.applyStatus(result);
                if (result && result.ok) {
                    showSuccess('快传服务已开启');
                    this.startStatusPolling();
                } else {
                    this.error = (result && result.error) || '启动失败';
                    showError(this.error);
                }
            } catch (e) {
                this.error = String(e || '启动失败');
                showError(this.error);
            } finally {
                this.busy = false;
                this.$forceUpdate();
            }
        },

        applyStatus(result: any) {
            if (!result) { return; }
            this.running = !!result.running;
            this.port = Number(result.port) || 0;
            this.url = result.url || '';
            this.root = result.root || this.root;
            this.uploading = !!result.uploading;
            this.uploadReceived = Number(result.uploadReceived) || 0;
            this.uploadTotal = Number(result.uploadTotal) || 0;
            if (result.error) { this.error = String(result.error); }
            this.$forceUpdate();
        },

        startStatusPolling() {
            if (this.statusTimer) { return; }
            const self = this;
            this.statusTimer = setInterval(() => {
                if (!self.server) { return; }
                try {
                    const result = self.server.status();
                    const prevUploading = self.uploading;
                    const prevReceived = self.uploadReceived;
                    const prevTotal = self.uploadTotal;
                    const prevRunning = self.running;
                    self.applyStatus(result);
                    if (prevUploading !== self.uploading || prevReceived !== self.uploadReceived ||
                        prevTotal !== self.uploadTotal || prevRunning !== self.running) {
                        self.$forceUpdate();
                    }
                } catch (e) {
                    // 忽略轮询错误
                }
            }, 500);
        },

        stopStatusPolling() {
            if (this.statusTimer) {
                clearInterval(this.statusTimer);
                this.statusTimer = null;
            }
        },

        formatSize(bytes: number): string {
            const value = Number(bytes) || 0;
            if (value >= 1024 * 1024) { return `${(value / 1024 / 1024).toFixed(1)}MB`; }
            if (value >= 1024) { return `${Math.round(value / 1024)}KB`; }
            return `${value}B`;
        },

        refresh() {
            if (!this.server) { return; }
            try {
                this.applyStatus(this.server.status());
            } catch (e) {
                this.error = String(e || '读取状态失败');
            }
        },

        stopServer(quiet = false) {
            if (!this.server) { return; }
            try {
                this.server.stop();
            } catch {
                // 忽略
            }
            this.stopStatusPolling();
            this.running = false;
            this.uploading = false;
            this.uploadReceived = 0;
            this.uploadTotal = 0;
            this.url = '';
            if (!quiet) {
                showSuccess('快传服务已关闭');
                this.$forceUpdate();
            }
        },

        async toggleAllowFolder() {
            const next = !this.allowFolder;
            try {
                await saveSettings({ transferAllowFolder: next });
                this.allowFolder = next;
                this.$forceUpdate();
                showSuccess(next ? '已允许网页端上传文件夹，刷新网页生效' : '已禁止网页端上传文件夹');
            } catch (e) {
                showError(`保存失败: ${e}`);
            }
        },

        openSettings() {
            $falcon.navTo('appSettings', { section: 'transfer' });
        },

        openWebUI() {
            $falcon.navTo('webui', {});
        },

        goBack() {
            this.stopServer(true);
            this.$page.finish();
        },
    },
});

export default transfer;
