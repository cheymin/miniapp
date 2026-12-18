// WebUI 页：在设备上开启简化版网页应用（默认 7890 端口），网页端可直接使用 AI 助手、设置与设备信息。

import { defineComponent } from 'vue';
import { WebUI } from 'langningchen';
import { showError, showSuccess } from '../../components/ToastMessage';
import { APP_VERSION } from '../../utils/appInfo';
import { loadSettings } from '../../utils/settingsStore';

export type webuiOptions = {};

const webui = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<webuiOptions>,
            server: null as any,
            running: false,
            busy: false,
            url: '',
            port: 0,
            portTarget: 7890,
            version: APP_VERSION,
            error: '',
        };
    },

    mounted() {
        loadSettings(true).then((settings) => {
            this.portTarget = settings.webuiPort || 7890;
            this.startServer(true);
        }).catch(() => this.startServer(true));
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        applyStatus(result: any) {
            if (!result) { return; }
            this.running = !!result.running;
            this.port = Number(result.port) || 0;
            this.url = result.url || '';
            if (result.error) { this.error = String(result.error); }
            this.$forceUpdate();
        },

        async startServer(quiet = false) {
            if (this.busy) { return; }
            this.busy = true;
            this.error = '';
            this.$forceUpdate();
            try {
                if (!this.server) { this.server = WebUI; }
                const result = this.server.start(this.portTarget || 7890, APP_VERSION);
                this.applyStatus(result);
                if (result && result.ok) {
                    if (!quiet) { showSuccess('WebUI 已开启'); }
                } else {
                    this.error = (result && result.error) || '启动失败';
                    if (!quiet) { showError(this.error); }
                }
            } catch (e) {
                this.error = String(e || '启动失败');
                showError(this.error);
            } finally {
                this.busy = false;
                this.$forceUpdate();
            }
        },

        refresh() {
            if (!this.server) { return; }
            try { this.applyStatus(this.server.status()); } catch (e) { this.error = String(e || '读取状态失败'); }
        },

        stopServer() {
            if (!this.server) { return; }
            try { this.server.stop(); } catch { /* 忽略 */ }
            this.running = false;
            this.url = '';
            this.error = '';
            showSuccess('WebUI 已关闭');
            this.$forceUpdate();
        },
    },
});

export default webui;
