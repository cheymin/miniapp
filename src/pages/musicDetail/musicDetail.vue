<template>
    <div>
        <div class="container md">
            <div class="md-top">
                <text class="md-back" @click="goBack">‹ 返回</text>
                <text class="md-title">歌曲详情</text>
                <text class="md-source">{{ sourceLabel }} · {{ durationText }}</text>
            </div>

            <div class="md-body">
                <div class="md-cover-wrap">
                    <image v-if="picUrl" class="md-cover" :src="picUrl" resize="cover" />
                    <div v-else class="md-cover md-cover-empty">
                        <text class="md-cover-text">♪</text>
                    </div>
                </div>

                <div class="md-info">
                    <text class="md-name" lines="1">{{ name }}</text>
                    <text class="md-meta" lines="1">{{ artist || '未知歌手' }} · {{ album || '未知专辑' }}</text>

                    <div v-if="downloading || downloadProgress > 0" class="md-progress">
                        <div class="md-progress-track">
                            <div class="md-progress-fill" :style="{ width: progressWidth }"></div>
                        </div>
                        <text class="md-progress-text" lines="1">{{ progressText }}</text>
                    </div>
                    <text v-else class="md-hint" lines="1">{{ status || '在线播放 · 支持下载到本地' }}</text>

                    <div class="md-actions">
                        <div class="md-play" @click="openPlayer">
                            <text class="md-play-icon">▶</text>
                            <text class="md-play-text">播放</text>
                        </div>
                        <div :class="'md-download' + (downloading ? ' md-download-busy' : '')" @click="download">
                            <text class="md-download-icon">↓</text>
                            <text class="md-download-text">{{ downloading ? '下载中' : '下载' }}</text>
                        </div>
                    </div>
                    <text v-if="downloadedPath" class="md-path" lines="1">已保存：{{ downloadedPath }}</text>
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
