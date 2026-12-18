<template>
    <div>
        <div class="container mp">
            <image v-if="picUrl" class="mp-bg" :src="picUrl"
                :style="{ width: screenWidth + 'px', height: screenHeight + 'px' }" resize="cover" />
            <div class="mp-bg-mask"></div>

            <div class="mp-left">
                <div class="mp-cover-wrap">
                    <image v-if="picUrl" class="mp-cover" :src="picUrl" resize="cover" />
                    <div v-else class="mp-cover mp-cover-empty">
                        <text class="mp-cover-note">♪</text>
                    </div>
                </div>
                <text class="mp-source">{{ sourceLabel }} · 原生音频</text>
            </div>

            <div class="mp-right">
                <div class="mp-head">
                    <text class="mp-back" @click="goBack">返回</text>
                    <text class="mp-now">正在播放</text>
                    <text class="mp-album" lines="1">{{ album || '未知专辑' }}</text>
                </div>
                <text class="mp-title" lines="1">{{ name }}</text>
                <text class="mp-artist" lines="1">{{ artist || '未知歌手' }}</text>
                <text class="mp-lyric" lines="1">{{ currentLyric || (sourceLabel + ' · 原生音频') }}</text>

                <div class="mp-track-hit" @touchstart="onTrackStart" @touchmove="onTrackMove"
                    @touchend="onTrackEnd" @touchcancel="onTrackEnd">
                    <div class="mp-track">
                        <div class="mp-track-fill" :style="{ width: progressWidth }"></div>
                        <div class="mp-track-thumb" :style="{ left: progressWidth }"></div>
                    </div>
                </div>
                <div class="mp-time-row">
                    <text class="mp-time">{{ currentText }}</text>
                    <text class="mp-time">{{ totalText }}</text>
                </div>

                <div class="mp-controls">
                    <text class="mp-side-btn" @click="seekBy(-10000)">-10s</text>
                    <div class="mp-play-btn" @click="togglePlay">
                        <image class="mp-play-icon" :src="playing ? pauseIcon : playIcon" resize="contain" />
                    </div>
                    <text class="mp-side-btn" @click="seekBy(10000)">+10s</text>
                    <text v-if="playError" class="mp-error" lines="1">{{ playError }}</text>
                    <text v-else-if="status" class="mp-status" lines="1">{{ status }}</text>
                </div>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('musicPlayer.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import musicPlayer from './musicPlayer';
export default {
    ...musicPlayer,
    components: {
        ToastMessage
    }
};
</script>
