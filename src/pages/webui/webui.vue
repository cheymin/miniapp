<template>
    <div>
        <div class="container wu">
            <div class="wu-top">
                <text class="wu-btn" @click="goBack">返回</text>
                <text class="wu-title">WebUI</text>
                <text :class="'wu-state' + (running ? ' wu-state-on' : '')">{{ running ? '运行中' : '已停止' }}</text>
                <text class="wu-btn" @click="refresh">刷新</text>
            </div>

            <div class="wu-body">
                <div class="wu-card">
                    <text class="wu-label">同局域网设备在浏览器打开</text>
                    <text v-if="running && url" class="wu-url">{{ url }}</text>
                    <text v-else class="wu-url wu-url-off">{{ busy ? '正在启动…' : '服务未开启' }}</text>
                    <text class="wu-hint">网页端是简化版 Pentool：可直接和笔上的 AI 助手对话（记录保存在笔上）、修改 API 与获取模型列表、查看设备信息。</text>
                </div>

                <div class="wu-meta">
                    <text class="wu-meta-item">端口 {{ port || portTarget }}</text>
                    <text class="wu-meta-item">版本 v{{ version }}</text>
                </div>

                <text v-if="error" class="wu-error">{{ error }}</text>

                <div class="wu-actions">
                    <text v-if="!running" class="wu-btn wu-btn-primary" @click="startServer(false)">开启 WebUI</text>
                    <text v-else class="wu-btn wu-btn-danger" @click="stopServer">停止 WebUI</text>
                </div>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('webui.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import webui from './webui';
export default {
    ...webui,
    components: {
        ToastMessage
    }
};
</script>
