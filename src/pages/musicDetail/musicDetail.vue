<template>
    <div>
        <div class="container md">
            <image v-if="picUrl" class="md-bg" :src="picUrl" resize="cover" />
            <div class="md-shade"></div>

            <div class="md-left">
                <div class="md-cover-wrap">
                    <image v-if="picUrl" class="md-cover" :src="picUrl" resize="cover" />
                    <div v-else class="md-cover md-cover-empty">
                        <text class="md-cover-text">♪</text>
                    </div>
                </div>
            </div>

            <div class="md-right">
                <div class="md-head">
                    <div class="md-pill" @click="goBack">
                        <text class="md-pill-icon">‹</text>
                    </div>
                    <text class="md-head-label">歌曲详情</text>
                    <text class="md-head-meta">{{ sourceLabel }} · {{ durationText }}</text>
                </div>

                <text class="md-name" lines="1">{{ name }}</text>
                <text class="md-artist" lines="1">{{ artist || '未知歌手' }} · {{ album || '未知专辑' }}</text>

                <div v-if="downloading || downloadProgress > 0" class="md-progress">
                    <div class="md-progress-track">
                        <div class="md-progress-fill" :style="{ width: progressWidth }"></div>
                    </div>
                    <text class="md-progress-text" lines="1">{{ progressText }}</text>
                </div>
                <text v-else class="md-hint" lines="1">{{ status || '在线播放 · 支持下载到本地' }}</text>

                <div class="md-actions">
                    <div class="md-primary" @click="openPlayer">
                        <text class="md-primary-text">▶ 播放</text>
                    </div>
                    <div class="md-ghost" :class="{ 'md-ghost-busy': downloading }" @click="download">
                        <text class="md-ghost-text">{{ downloading ? '↓ 下载中' : '↓ 下载' }}</text>
                    </div>
                    <text v-if="downloadedPath" class="md-saved" lines="1">已保存 · {{ savedName }}</text>
                </div>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('musicDetail.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import musicDetail from './musicDetail';
export default {
    ...musicDetail,
    components: {
        ToastMessage
    }
};
</script>
