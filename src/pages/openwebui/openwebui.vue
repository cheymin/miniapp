<template>
    <div>
        <div class="container ow">
            <div class="ow-head">
                <text class="ow-back" @click="goBack">‹ 返回</text>
                <text class="ow-title">OpenWebUI</text>
                <text class="ow-state">{{ statusText }}</text>
                <text class="ow-model" lines="1" @click="pickModel">{{ model || '选择模型' }}</text>
                <text class="ow-btn" @click="newChat">新对话</text>
                <text class="ow-btn" @click="toggleChats">{{ showChats ? '返回' : '记录' }}</text>
                <text class="ow-btn" @click="openConfig">设置</text>
            </div>

            <!-- 对话历史 -->
            <div v-if="showChats" class="ow-chatlist">
                <scroller class="ow-chat-scroll" scroll-direction="vertical" :show-scrollbar="true">
                    <div v-for="chat in chats" :key="chat.id" :class="'ow-chat-row' + (chat.id === currentChatId ? ' ow-chat-row-on' : '')" @click="openChat(chat)">
                        <div class="ow-chat-main">
                            <text class="ow-chat-title" lines="1">{{ chat.title }}</text>
                            <text class="ow-chat-sub" lines="1">{{ formatTime(chat.updatedAt) }} · {{ chat.messages.length }} 条 · {{ chat.model || '默认模型' }}</text>
                        </div>
                        <text class="ow-chat-del" @click.stop="deleteChat(chat)">删除</text>
                    </div>
                    <text v-if="!chats.length" class="ow-empty">还没有本地对话记录</text>
                </scroller>
            </div>

            <!-- 登录 -->
            <div v-else-if="showLogin || !configured" class="ow-login">
                <div class="ow-card">
                    <text class="ow-login-title">{{ configured ? 'OpenWebUI 连接设置' : '连接 OpenWebUI' }}</text>
                    <div class="ow-form-row" @click="editBaseUrl">
                        <text class="ow-form-label">上游地址</text>
                        <text class="ow-form-value" lines="1">{{ baseUrl || '例如 https://openwebui.example.com' }}</text>
                    </div>
                    <div class="ow-form-row" @click="editEmail">
                        <text class="ow-form-label">邮箱</text>
                        <text class="ow-form-value" lines="1">{{ email || '请输入登录邮箱' }}</text>
                    </div>
                    <div class="ow-form-row" @click="editPassword">
                        <text class="ow-form-label">密码</text>
                        <text class="ow-form-value" lines="1">{{ password ? '••••••••' : '请输入密码' }}</text>
                    </div>
                    <div class="ow-form-actions">
                        <div class="ow-connect" @click="connect">
                            <text class="ow-connect-text">{{ connecting ? '连接中…' : '登录并连接' }}</text>
                        </div>
                        <div v-if="configured" class="ow-logout" @click="logout">
                            <text class="ow-logout-text">退出登录</text>
                        </div>
                    </div>
                    <text class="ow-tip">使用 OpenWebUI 账号登录，连接后可直接在笔上对话；对话记录保存在本机。</text>
                </div>
            </div>

            <!-- 对话 -->
            <div v-else class="ow-body">
                <scroller ref="msgScroller" class="ow-messages" scroll-direction="vertical" :show-scrollbar="true">
                    <div v-for="(msg, index) in messages" :key="index" :class="'ow-row' + (msg.role === 'user' ? ' ow-row-user' : '')">
                        <text :class="'ow-msg ow-msg-' + msg.role">{{ msg.content }}</text>
                    </div>
                    <text v-if="sending" class="ow-typing">正在思考…</text>
                    <text v-if="!messages.length && !sending" class="ow-empty">连接已就绪（{{ capabilityText }}），点击下方输入框开始对话</text>
                    <div ref="bottomAnchor" class="ow-anchor"></div>
                </scroller>
                <div class="ow-input-row">
                    <text class="ow-input" lines="1" @click="compose">{{ draft || '输入消息…' }}</text>
                    <text :class="'ow-send' + ((sending || !draft.trim()) ? '' : ' ow-send-on')" @click="send">{{ sending ? '…' : '发送' }}</text>
                </div>
            </div>

            <!-- 模型选择遮罩 -->
            <div v-if="showModels" class="ow-mask" @click="showModels = false">
                <div class="ow-model-card" @click.stop>
                    <text class="ow-model-title">选择模型</text>
                    <scroller class="ow-model-scroll" scroll-direction="vertical" :show-scrollbar="true">
                        <div v-for="item in models" :key="item" :class="'ow-model-row' + (item === model ? ' ow-model-row-on' : '')" @click="selectModel(item)">
                            <text class="ow-model-name" lines="1">{{ item }}</text>
                        </div>
                        <text v-if="!models.length" class="ow-empty">没有获取到模型，可点击下方手动输入</text>
                    </scroller>
                    <div class="ow-model-actions">
                        <text class="ow-btn" @click="refreshModels">刷新列表</text>
                        <text class="ow-btn" @click="manualModel">手动输入</text>
                        <text class="ow-btn" @click="showModels = false">关闭</text>
                    </div>
                </div>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('openwebui.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import openwebui from './openwebui';
export default {
    ...openwebui,
    components: {
        ToastMessage
    }
};
</script>
