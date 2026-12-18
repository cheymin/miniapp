<template>
    <div>
        <div class="container md">
            <div class="md-top">
                <text class="md-back" @click="goBack">返回</text>
                <text class="md-title">歌曲详情</text>
                <text class="md-source">{{ sourceLabel }} · {{ durationText }}</text>
            </div>

            <div class="md-body">
                <image v-if="picUrl" class="md-cover" :src="picUrl" resize="cover" />
                <div v-else class="md-cover md-cover-empty">
                    <text class="md-cover-text">♪</text>
                </div>

                <div class="md-info">
                    <text class="md-name" lines="1">{{ name }}</text>
                    <text class="md-meta" lines="1">{{ artist || '未知歌手' }} · {{ album || '未知专辑' }}</text>

                    <div class="md-player-row">
                        <text :class="'md-play-btn' + (playing ? ' md-play-btn-active' : '')"
                            @click="togglePlay">{{ playButtonText }}</text>
                        <text class="md-seek" @click="seekBy(-10000)">-10s</text>
                        <text class="md-seek" @click="seekBy(10000)">+10s</text>
                        <text class="md-play-time" lines="1">{{ playTimeText }}</text>
                    </div>
                    <div class="md-play-track" @click="seekBy(0)">
                        <div class="md-play-fill" :style="{ width: playProgressWidth }"></div>
                    </div>
                    <text v-if="playError" class="md-play-error" lines="1">{{ playError }}</text>

                    <div v-if="downloading || downloadProgress > 0" class="md-progress">
                        <div class="md-progress-track">
                            <div class="md-progress-fill" :style="{ width: progressWidth }"></div>
                        </div>
                        <text class="md-progress-text" lines="1">{{ progressText }}</text>
                    </div>

                    <div class="md-actions">
                        <text :class="'md-download' + (downloading ? ' md-download-busy' : '')"
                            @click="download">{{ downloading ? '下载中…' : '下载' }}</text>
                        <text class="md-status" lines="1">{{ status || '支持在线播放与下载' }}</text>
                    </div>
                    <text v-if="downloadedPath" class="md-path" lines="1">{{ downloadedPath }}</text>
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
