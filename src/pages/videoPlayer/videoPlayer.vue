<template>
    <div>
        <div class="container vp">
            <div class="vp-stage" @click="toggleControls">
                <canvas ref="videoCanvas" class="vp-canvas" :width="screenWidth" :height="screenHeight"
                    :style="canvasStyle" />

                <div v-if="!hasFrame && !error" class="vp-blank">
                    <text class="vp-blank-text">{{ message || '正在加载视频...' }}</text>
                </div>

                <text v-if="hintText && controlsVisible" class="vp-hint">{{ hintText }}</text>

                <div v-if="error" class="vp-error">
                    <text class="vp-error-title">播放失败</text>
                    <text class="vp-error-text">{{ error }}</text>
                    <div class="vp-error-actions">
                        <text class="vp-btn vp-btn-primary" @click="retry">重试</text>
                        <text class="vp-btn" @click="goBack">返回</text>
                    </div>
                </div>

                <div v-if="controlsVisible && !error" class="vp-top">
                    <text class="vp-back" @click="goBack">‹</text>
                    <text class="vp-title">{{ title }}</text>
                    <text v-if="sourceLabel" class="vp-source">{{ sourceLabel }}</text>
                </div>

                <div v-if="controlsVisible && !error" class="vp-seek-row" @touchstart="beginSeek"
                    @touchmove="updateSeek" @touchend="endSeek" @touchcancel="endSeek" @click="seekTap">
                    <div class="vp-seek-track">
                        <div class="vp-seek-fill" :style="{ width: displayPercent + '%' }"></div>
                        <div class="vp-seek-thumb" :style="{ left: displayPercent + '%' }"></div>
                    </div>
                </div>

                <div v-if="controlsVisible && !error" class="vp-bar">
                    <text class="vp-btn vp-btn-play" @click="togglePlay">{{ playing ? '暂停' : '播放' }}</text>
                    <text class="vp-btn" @click="seekBy(-10)">-10s</text>
                    <text class="vp-btn" @click="seekBy(10)">+10s</text>
                    <text class="vp-time">{{ timeText }}</text>
                    <text class="vp-btn vp-btn-danger" @click="goBack">关闭</text>
                </div>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('videoPlayer.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import videoPlayer from './videoPlayer';
export default {
    ...videoPlayer,
    computed: {
        ...videoPlayer.computed,
        canvasStyle() {
            return {
                width: `${this.screenWidth}px`,
                height: `${this.screenHeight}px`,
            };
        },
    },
    components: {
        ToastMessage
    }
}
</script>
