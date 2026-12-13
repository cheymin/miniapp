<template>
    <div>
        <div class="container music">
            <div class="mu-top">
                <text class="mu-btn" @click="goBack">返回</text>
                <text class="mu-title">音乐</text>
                <text class="mu-sub">{{ keyword ? '搜索：' + keyword : '热歌榜' }}</text>
                <text class="mu-btn" @click="search">搜索</text>
                <text class="mu-btn" @click="loadHot">刷新</text>
            </div>

            <scroller class="mu-list" scroll-direction="vertical">
                <div v-for="(item, index) in songs" :key="item.id + ':' + index"
                    :class="'mu-row' + (index === currentIndex ? ' mu-row-active' : '')" @click="playAt(index)">
                    <text class="mu-index">{{ index + 1 }}</text>
                    <image v-if="picOf(item)" class="mu-cover" :src="picOf(item)" :style="{ width: '24px', height: '24px' }" resize="cover" />
                    <div v-else class="mu-cover mu-cover-empty">
                        <text class="mu-cover-text">♪</text>
                    </div>
                    <div class="mu-main">
                        <text class="mu-name">{{ item.name }}</text>
                        <text class="mu-artist">{{ item.artist || '未知歌手' }}</text>
                    </div>
                    <text class="mu-dur">{{ formatTime(item.duration) }}</text>
                </div>
                <text v-if="loading" class="mu-empty">{{ loadingText }}</text>
                <text v-else-if="!songs.length" class="mu-empty">没有歌曲，点击右上角搜索</text>
            </scroller>

            <text class="mu-lyric">{{ lyricText }}</text>

            <div class="mu-player">
                <text class="mu-pbtn" @click="prev">上一</text>
                <text class="mu-pbtn mu-play" @click="togglePlay">{{ preparing ? '…' : (playing ? '暂停' : '播放') }}</text>
                <text class="mu-pbtn" @click="next">下一</text>
                <div class="mu-now">
                    <text class="mu-now-name">{{ currentName }}</text>
                    <text class="mu-now-artist">{{ currentArtist }}</text>
                </div>
                <div class="mu-progress">
                    <div class="mu-progress-fill" :style="{ width: progressPercent + '%' }"></div>
                </div>
                <text class="mu-time">{{ positionText }}</text>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('music.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import music from './music';
export default {
    ...music,
    components: {
        ToastMessage
    }
}
</script>
