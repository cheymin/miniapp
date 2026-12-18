<template>
    <div>
        <div class="container nav-page">
            <div class="nav-head">
                <text class="nav-title">对话导航</text>
                <text class="nav-summary" lines="1">{{ summaryText }}</text>
            </div>
            <scroller class="nav-scroller" scroll-direction="vertical" :show-scrollbar="true">
                <text v-if="!messages.length" class="nav-empty">当前对话还没有消息</text>
                <div v-for="node in messages" :key="node.id" class="nav-row" :style="indentStyle(node.depth)"
                    @click="jumpToMessage(node.id)">
                    <div :class="'nav-card' + (node.onPath ? ' nav-card-path' : '') + (node.isCurrent ? ' nav-card-current' : '') + (node.isBranchChild ? ' nav-card-branch' : '')">
                        <div class="nav-card-head">
                            <text class="nav-prefix">{{ prefixOf(node) }}</text>
                            <text :class="roleClass(node.role)">{{ roleLabel(node.role) }}</text>
                            <text v-if="node.isBranchChild" class="nav-tag nav-tag-branch">分支 {{ node.siblingIndex }}/{{ node.siblingTotal }}</text>
                            <text v-if="node.isFork" class="nav-tag nav-tag-fork">分叉 ×{{ node.childCount }}</text>
                            <text v-if="node.isCurrent" class="nav-tag nav-tag-current">当前</text>
                            <text class="nav-time">{{ formatNodeTime(node.timestamp) }}</text>
                        </div>
                        <text class="nav-content" lines="2">{{ node.content || '（空）' }}</text>
                    </div>
                </div>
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
}
</script>
