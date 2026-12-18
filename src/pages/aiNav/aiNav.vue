<template>
    <div>
        <div class="container nv">
            <div class="nv-top">
                <text class="nv-btn" @click="goBack">返回</text>
                <text class="nv-title">对话导航</text>
                <text class="nv-btn" @click="resetToCurrent">回到当前</text>
            </div>
            <text class="nv-summary">{{ summary }}</text>
            <text class="nv-hint">点击卡片跳转到消息，左右箭头切换分支并查看该分支后续</text>

            <scroller class="nv-scroll" scroll-direction="vertical" :show-scrollbar="false">
                <div v-if="!rows.length" class="nv-empty">
                    <text class="nv-empty-text">当前对话还没有可导航的消息</text>
                </div>

                <div v-for="(row, index) in rows" :key="row.id"
                    :class="'nv-card' + (row.isCurrent ? ' nv-card-current' : '') + ' nv-card-' + row.roleClass"
                    @click="jump(index)">
                    <div class="nv-card-head">
                        <text :class="'nv-role nv-role-' + row.roleClass">{{ row.roleLabel }}</text>
                        <text v-if="row.isFork" class="nv-fork">分叉 {{ row.childCount }}</text>
                        <text v-if="row.isCurrent" class="nv-current">当前</text>
                        <text class="nv-time">{{ row.time }}</text>
                    </div>
                    <text class="nv-excerpt" lines="2">{{ row.excerpt }}</text>
                    <div v-if="row.siblingTotal > 1" class="nv-branch" @click.stop>
                        <text :class="'nv-arrow' + (row.siblingIndex <= 0 ? ' nv-arrow-off' : '')"
                            @click.stop="switchSibling(index, -1)">‹</text>
                        <text class="nv-branch-label">分支 {{ row.siblingIndex + 1 }} / {{ row.siblingTotal }}</text>
                        <text :class="'nv-arrow' + (row.siblingIndex >= row.siblingTotal - 1 ? ' nv-arrow-off' : '')"
                            @click.stop="switchSibling(index, 1)">›</text>
                    </div>
                </div>
                <div class="nv-bottom-space"></div>
            </scroller>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('aiNav.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import aiNav from './aiNav';
export default {
    ...aiNav,
    components: {
        ToastMessage
    }
};
</script>
