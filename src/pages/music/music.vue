<template>
    <div>
        <div class="container music">
            <div class="mu-top">
                <div class="mu-pill" @click="goBack">
                    <text class="mu-pill-icon">‹</text>
                </div>
                <div class="mu-head">
                    <text class="mu-title">音乐</text>
                    <text class="mu-sub">{{ listTitle }} · {{ songs.length }} 首</text>
                </div>
                <div class="mu-pill mu-pill-wide" @click="refresh">
                    <text class="mu-pill-text">刷新</text>
                </div>
                <div class="mu-pill mu-pill-accent" @click="search">
                    <text class="mu-pill-text mu-pill-text-accent">搜索</text>
                </div>
            </div>

            <div class="mu-chips">
                <div class="mu-chip" :class="{ 'mu-chip-on': source === 'netease' }" @click="switchSource('netease')">
                    <text class="mu-chip-text" :class="{ 'mu-chip-text-on': source === 'netease' }">网易云</text>
                </div>
                <div class="mu-chip" :class="{ 'mu-chip-on': source === 'gqh' }" @click="switchSource('gqh')">
                    <text class="mu-chip-text" :class="{ 'mu-chip-text-on': source === 'gqh' }">歌曲海</text>
                </div>
                <text class="mu-chips-tip">点卡片进入详情</text>
            </div>

            <scroller class="mu-list" scroll-direction="vertical">
                <div v-for="(item, index) in songs" :key="item.id + ':' + index"
                    class="mu-card" @click="openSong(index)">
                    <text class="mu-order">{{ index + 1 }}</text>
                    <image v-if="picOf(item)" class="mu-cover" :src="picOf(item)"
                        :style="{ width: '30px', height: '30px' }" resize="cover" />
                    <div v-else class="mu-cover mu-cover-empty">
                        <text class="mu-cover-text">♪</text>
                    </div>
                    <div class="mu-main">
                        <text class="mu-name" lines="1">{{ item.name }}</text>
                        <text class="mu-artist" lines="1">{{ item.artist || '未知歌手' }}</text>
                    </div>
                    <text class="mu-dur">{{ formatTime(item.duration) }}</text>
                </div>
                <text v-if="loading" class="mu-empty">{{ loadingText }}</text>
                <text v-else-if="!songs.length" class="mu-empty">{{ hint || '没有歌曲' }}</text>
            </scroller>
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
