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
            error: '',
            portTarget: 8080,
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
        this.stopServer(true);
        // 网页里可能改过 API Key，下次进设置/音乐时重新读文件
        invalidateSettings();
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
            if (result.error) { this.error = String(result.error); }
            this.$forceUpdate();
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
            this.running = false;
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
