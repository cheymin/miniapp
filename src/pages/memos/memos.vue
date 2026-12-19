<template>
    <div>
        <div class="container mm">
            <div class="mm-head">
                <text class="mm-back" @click="goBack">‹ 返回</text>
                <text class="mm-title">Memos</text>
                <text :class="'mm-state' + (configured && syncOk ? ' mm-state-on' : '')">{{ statusText }}</text>
                <text class="mm-btn" @click="syncNow">{{ syncing ? '同步中' : '同步' }}</text>
                <text class="mm-btn" @click="openConfig">账号</text>
            </div>

            <div v-if="showLogin || !configured" class="mm-login">
                <div class="mm-card">
                    <text class="mm-login-title">{{ configured ? 'Memos 账号与实例' : '连接 Memos 实例' }}</text>
                    <div class="mm-form-row" @click="editBaseUrl">
                        <text class="mm-form-label">上游地址</text>
                        <text class="mm-form-value" lines="1">{{ baseUrl || '例如 https://memos.example.com' }}</text>
                    </div>
                    <div class="mm-form-row" @click="editUsername">
                        <text class="mm-form-label">用户名</text>
                        <text class="mm-form-value" lines="1">{{ username || '请输入用户名' }}</text>
                    </div>
                    <div class="mm-form-row" @click="editPassword">
                        <text class="mm-form-label">密码</text>
                        <text class="mm-form-value" lines="1">{{ password ? '••••••••' : '请输入密码' }}</text>
                    </div>
                    <div class="mm-form-actions">
                        <div class="mm-connect" @click="connect">
                            <text class="mm-connect-text">{{ connecting ? '连接中…' : '登录并连接' }}</text>
                        </div>
                        <div v-if="configured" class="mm-logout" @click="logout">
                            <text class="mm-logout-text">退出登录</text>
                        </div>
                    </div>
                    <text class="mm-tip">登录后令牌与记录保存在本机，断网也能继续记录，联网后自动同步到上游实例。</text>
                </div>
            </div>

            <div v-else class="mm-body">
                <div class="mm-input-row">
                    <text class="mm-input" lines="1" @click="compose">{{ draft || '记点什么…' }}</text>
                    <text :class="'mm-send' + (draft.trim() ? ' mm-send-on' : '')" @click="submitDraft">发送</text>
                </div>
                <scroller class="mm-list" scroll-direction="vertical" :show-scrollbar="true">
                    <div v-for="memo in memos" :key="memo.id" class="mm-item">
                        <text v-if="memoText(memo.content)" class="mm-item-text">{{ memoText(memo.content) }}</text>
                        <div v-if="imageMap[memo.id] && imageMap[memo.id].length" class="mm-images">
                            <image v-for="(img, imgIdx) in imageMap[memo.id]" :key="imgIdx" class="mm-image" :src="img" resize="cover" />
                        </div>
                        <div class="mm-item-foot">
                            <text class="mm-item-time">{{ formatTime(memo.updatedAt) }}{{ memo.pending ? ' · 待同步' : '' }}</text>
                            <text class="mm-item-action" @click.stop="editMemo(memo)">编辑</text>
                            <text class="mm-item-action mm-item-danger" @click.stop="removeMemo(memo)">删除</text>
                        </div>
                    </div>
                    <text v-if="!memos.length" class="mm-empty">还没有记录，点击上方输入框写一条吧</text>
                </scroller>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('memos.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import memos from './memos';
export default {
    ...memos,
    components: {
        ToastMessage
    }
};
</script>
