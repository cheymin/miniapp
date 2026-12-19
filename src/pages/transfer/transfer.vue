<template>
    <div>
        <div class="container tf">
            <div class="tf-top">
                <text class="tf-btn" @click="goBack">返回</text>
                <text class="tf-title">文件快传</text>
                <text class="tf-state">{{ running ? '运行中' : '已停止' }}</text>
                <text class="tf-btn" @click="openWebUI">WebUI</text>
                <text class="tf-btn" @click="openSettings">设置</text>
                <text class="tf-btn" @click="refresh">刷新</text>
            </div>

            <div class="tf-body">
                <scroller class="tf-scroll" scroll-direction="vertical" :show-scrollbar="true">
                    <div class="tf-card">
                        <text class="tf-label">同局域网设备在浏览器打开</text>
                        <text v-if="running && url" class="tf-url">{{ url }}</text>
                        <text v-else class="tf-url tf-url-off">{{ busy ? '正在启动…' : '服务未开启' }}</text>
                        <text class="tf-hint">支持上传文件或整个文件夹到笔（保留目录结构）、下载、重命名、删除共享目录里的文件，并可新建文件夹。</text>
                    </div>

                    <div class="tf-meta">
                        <text class="tf-meta-item">端口 {{ port || portTarget }}</text>
                        <text class="tf-meta-item">目录 {{ root }}</text>
                    </div>

                    <div v-if="uploading" class="tf-upload">
                        <div class="tf-upload-head">
                            <text class="tf-upload-title">正在上传到词典笔…</text>
                            <text class="tf-upload-percent">{{ uploadPercent }}%</text>
                        </div>
                        <div class="tf-upload-track">
                            <div class="tf-upload-fill" :style="{ width: uploadPercent + '%' }"></div>
                        </div>
                        <text class="tf-upload-sub">{{ formatSize(uploadReceived) }} / {{ formatSize(uploadTotal) }}</text>
                    </div>

                    <div class="tf-switch-row" @click="toggleAllowFolder">
                        <div class="tf-switch-body">
                            <text class="tf-switch-title">网页端上传文件夹</text>
                            <text class="tf-switch-sub">开启后网页上可直接选择整个文件夹上传</text>
                        </div>
                        <div class="tf-toggle" :style="{ backgroundColor: allowFolder ? '#0a84ff' : '#2c2c2e' }">
                            <div class="tf-toggle-thumb" :style="{ transform: allowFolder ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                        </div>
                    </div>

                    <text v-if="error" class="tf-error">{{ error }}</text>

                    <div class="tf-actions">
                        <text v-if="!running" class="tf-btn tf-btn-primary" @click="startServer">开启快传</text>
                        <text v-else class="tf-btn tf-btn-danger" @click="stopServer(false)">停止快传</text>
                    </div>
                    <div class="tf-bottom-space"></div>
                </scroller>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('transfer.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import transfer from './transfer';
export default {
    ...transfer,
    components: {
        ToastMessage
    }
}
</script>
