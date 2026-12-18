<template>
    <div>
        <div class="container ai">
            <div class="ai-head">
                <text class="ai-title">AI 助手</text>
                <text :class="'ai-state' + (isStreaming ? ' ai-state-busy' : '')">{{ isStreaming ? '生成中…' : '就绪' }}</text>
            </div>

            <div v-if="nativeStale" class="migration-card">
                <div class="migration-info">
                    <text class="migration-title">检测到旧版原生组件</text>
                    <text class="migration-desc" lines="1">请完全退出应用后重新打开以加载新版本</text>
                </div>
            </div>

            <div v-if="hasLegacy" class="migration-card">
                <div class="migration-info">
                    <text class="migration-title">检测到旧版数据库</text>
                    <text class="migration-desc" lines="1">点击迁移后会把旧对话与 API 设置转成 JSON</text>
                </div>
                <text :class="'migration-btn' + (migrating ? ' migration-btn-busy' : '')"
                    @click="migrateLegacy">{{ migrating ? '迁移中…' : '迁移到 JSON' }}</text>
            </div>

            <div class="ai-body">
                <scroller ref="messageScroller" class="messages-scroller" scroll-direction="vertical"
                    :show-scrollbar="true">
                    <div v-for="message in displayMessages" :key="message.id"
                        :ref="'msgrow_' + message.id"
                        :class="'message-row' + (message.role === 0 ? ' message-row-user' : '')">
                        <div class="message-col">
                            <text :class="'message message-' + message.role + (highlightMessageId === message.id ? ' message-highlight' : '')">{{ message.content }}</text>
                            <text v-if="![0, 1, 6].includes(message.stopReason)" class="stop-reason-warning">{{
                                getStopReasonText(message.stopReason) }}</text>
                            <div v-if="message.role === 0 || message.role === 1"
                                :class="message.role === 0 ? 'message-actions-user' : 'message-actions'">
                                <text v-if="message.role === 0" @click="editUserMessage(message.id)"
                                    :class="'mini-btn' + (isStreaming ? ' mini-btn-disabled' : '')">编</text>
                                <text v-if="message.role === 1" @click="regenerateMessage(message.id)"
                                    :class="'mini-btn' + (isStreaming ? ' mini-btn-disabled' : '')">重</text>
                                <text @click="switchVariant(message.id, -1)"
                                    :class="'mini-btn' + ((canGoVariant(message.id, -1) && !isStreaming) ? '' : ' mini-btn-disabled')">左</text>
                                <text class="action-text">{{ getVariantInfo(message.id) }}</text>
                                <text @click="switchVariant(message.id, 1)"
                                    :class="'mini-btn' + ((canGoVariant(message.id, 1) && !isStreaming) ? '' : ' mini-btn-disabled')">右</text>
                            </div>
                        </div>
                    </div>
                    <div ref="bottomAnchor" class="bottom-anchor"></div>
                </scroller>

                <div class="side-buttons">
                    <text @click="openHistory"
                        :class="'square-btn' + (isStreaming ? ' square-btn-disabled' : '')">历</text>
                    <text @click="openMessageNavigation"
                        :class="'square-btn' + (isStreaming ? ' square-btn-disabled' : '')">导</text>
                    <text @click="scrollToBottom" class="square-btn">底</text>
                </div>
            </div>

            <div class="ai-input-row">
                <text :class="'ai-input' + (isStreaming ? ' ai-input-disabled' : '')"
                    @click="openInput">{{ currentInput || '输入消息…' }}</text>
                <text v-if="!isStreaming" @click="sendMessage(currentInput)"
                    :class="'send-btn' + (canSendMessage ? ' send-btn-on' : '')">发</text>
                <text v-else @click="stopGeneration" class="send-btn send-btn-stop">停</text>
            </div>
        </div>

        <Loading />
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('ai.less');
</style>

<script>
import Loading from '../../components/Loading.vue';
import ToastMessage from '../../components/ToastMessage.vue';
import ai from './ai';
export default {
    ...ai,
    components: {
        Loading,
        ToastMessage
    }
}
</script>
