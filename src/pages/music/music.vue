<template>
    <div>
        <div class="container music">
            <div class="mu-top">
                <text class="mu-btn" @click="goBack">返回</text>
                <text class="mu-title">音乐</text>
                <text class="mu-sub">{{ listTitle }}</text>
                <text class="mu-btn" @click="search">搜索</text>
                <text class="mu-btn" @click="refresh">刷新</text>
            </div>

            <div class="mu-sources">
                <text class="mu-source-label">音源</text>
                <text :class="'mu-source' + (source === 'netease' ? ' mu-source-active' : '')"
                    @click="switchSource('netease')">网易云</text>
                <text :class="'mu-source' + (source === 'gqh' ? ' mu-source-active' : '')"
                    @click="switchSource('gqh')">歌曲海</text>
                <text class="mu-source-tip">点击歌曲进入详情下载</text>
            </div>

            <scroller class="mu-list" scroll-direction="vertical">
                <div v-for="(item, index) in songs" :key="item.id + ':' + index"
                    class="mu-row" @click="openSong(index)">
                    <text class="mu-index">{{ index + 1 }}</text>
                    <image v-if="picOf(item)" class="mu-cover" :src="picOf(item)"
                        :style="{ width: '24px', height: '24px' }" resize="cover" />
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
