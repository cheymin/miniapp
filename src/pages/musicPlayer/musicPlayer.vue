<template>
    <div>
        <div class="container mp">
            <image v-if="picUrl" class="mp-bg" :src="picUrl"
                :style="{ width: screenWidth + 'px', height: screenHeight + 'px' }" resize="cover" />
            <div class="mp-shade"></div>

            <div class="mp-left">
                <div class="mp-cover-wrap">
                    <image v-if="picUrl" class="mp-cover" :src="picUrl" resize="cover" />
                    <div v-else class="mp-cover mp-cover-empty">
                        <text class="mp-cover-note">♪</text>
                    </div>
                </div>
            </div>

            <div class="mp-right">
                <div class="mp-head">
                    <div class="mp-pill" @click="goBack">
                        <text class="mp-pill-icon">‹</text>
                    </div>
                    <text class="mp-now">正在播放</text>
                    <text class="mp-album" lines="1">{{ album || '未知专辑' }}</text>
                </div>

                <text class="mp-title" lines="1">{{ name }}</text>
                <text class="mp-artist" lines="1">{{ artist || '未知歌手' }}</text>

                <div class="mp-lyric-box">
                    <text class="mp-lyric" lines="1">{{ currentLyric || (playError || status || (sourceLabel + ' · 原生音频')) }}</text>
                    <text class="mp-lyric-next" lines="1">{{ nextLyric }}</text>
                </div>

                <div class="mp-seek" @touchstart="onTrackStart" @touchmove="onTrackMove"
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

                <div class="mp-bar">
                    <div class="mp-tbtn" @click="cycleMode">
                        <text class="mp-tbtn-text">{{ modeText }}</text>
                    </div>
                    <div class="mp-ibtn" @click="playPrev">
                        <text class="mp-ibtn-icon">‹‹</text>
                    </div>
                    <div class="mp-play" @click="togglePlay">
                        <image class="mp-play-icon" :src="playing ? pauseIcon : playIcon" resize="contain" />
                    </div>
                    <div class="mp-ibtn" @click="playNext">
                        <text class="mp-ibtn-icon">››</text>
                    </div>
                    <div class="mp-tbtn" @click="cycleSpeed">
                        <text class="mp-tbtn-text">{{ speedText }}</text>
                    </div>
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
