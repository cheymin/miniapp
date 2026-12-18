<template>
    <div>
        <div class="container home" @touchstart="onTouchStart" @touchmove="onTouchMove" @touchend="onTouchEnd"
            @touchcancel="onTouchEnd">
            <div v-if="checking" class="center-box">
                <text class="hint">正在启动...</text>
            </div>

            <div v-else-if="locked" class="lock-screen">
                <image class="lock-bg" :src="bgUrl" :style="{ width: screenWidth + 'px', height: screenHeight + 'px' }" resize="cover" />
                <div class="lock-mask"></div>
                <div class="lock-left">
                    <text class="lock-time-big">{{ clockTime }}</text>
                    <text class="lock-date-big">{{ clockDate }}</text>
                    <text class="lock-brand">PENTOOL · 安全锁定</text>
                </div>
                <div class="lock-card">
                    <div class="lock-icon-wrap">
                        <image class="lock-icon" :src="lockIcon" />
                    </div>
                    <text class="lock-title">应用已锁定</text>
                    <text class="lock-sub">验证密码后进入桌面</text>
                    <text class="lock-unlock-btn" @click="unlock">输入密码解锁</text>
                    <text class="lock-version">v{{ version }}</text>
                </div>
            </div>

            <div v-else class="pager">
                <image class="desktop-image-bg" :src="bgUrl" :style="bgStyle" resize="cover" />
                <div class="desktop-image-bg-overlay"></div>

                <!-- 第一屏：横向应用栏 + 消息区 + 时钟 -->
                <div class="page page-home" :style="homeStyle">
                    <div class="home-left" :style="{ width: leftWidth + 'px' }">
                        <div class="calculator-card">
                            <text class="sys-title">Pentool</text>
                            <text class="sys-version">当前版本 {{ version }}</text>
                            <text class="btn-update" @click.stop="openApp('update')">检查更新</text>
                        </div>

                        <scroller class="apps-h-scroller" scroll-direction="horizontal"
                            :show-scrollbar="false" :style="{ width: leftWidth + 'px' }">
                            <div class="h-app-list" :style="{ width: appListWidth + 'px' }">
                                <div v-for="(app, index) in apps" :key="appsKey + ':' + app.key"
                                    :class="'h-app-item' + (pressedKey === app.key ? ' h-app-item-press' : '')"
                                    @touchstart.stop="pressStart(app.key)"
                                    @touchend.stop="pressEnd"
                                    @touchcancel.stop="pressEnd"
                                    @click.stop="openApp(app.key)">
                                    <image class="app-icon" :src="app.icon" :style="{ width: '44px', height: '44px' }" />
                                    <text class="app-label">{{ app.name }}</text>
                                </div>
                            </div>
                        </scroller>

                        <div class="messages-section" @click.stop="openApp('settings')">
                            <div class="msg-list">
                                <div class="msg-item">
                                    <div class="msg-icon-box">
                                        <text class="msg-icon-txt">P</text>
                                    </div>
                                    <div class="msg-content">
                                        <div class="msg-title-row">
                                            <text class="msg-title">设备状态</text>
                                            <text class="msg-time">{{ batteryLabel }}</text>
                                        </div>
                                        <text class="msg-desc" lines="1">{{ statusDesc }}</text>
                                    </div>
                                    <div class="msg-avatar">
                                        <text class="msg-count-txt">›</text>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="clock-section">
                        <div class="clock-widget">
                            <text class="time-text">{{ clockTime }}</text>
                            <div class="date-row">
                                <text class="date-text">{{ clockDate }}</text>
                            </div>
                        </div>
                        <div class="account-status-row" @click.stop="openApp('settings')">
                            <div class="account-status-avatar">
                                <text class="account-status-avatar-txt">P</text>
                            </div>
                            <div class="account-status-info">
                                <text class="account-status-name">Pentool</text>
                                <text class="account-status-money">v{{ version }} · 电量 {{ batteryLabel }}</text>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 第二屏：媒体卡片 / 快捷入口 -->
                <div class="page page-media" :style="mediaStyle">
                    <div class="media-card">
                        <div class="media-left">
                            <image class="cover" :src="cover" :style="{ width: '88px', height: '88px' }" />
                            <div class="info-area">
                                <text class="song-title">音乐下载</text>
                                <text class="song-subtitle">网易云 / 歌曲海 · 点击歌曲进入详情下载</text>
                                <div class="progress-area">
                                    <div class="progress-bar">
                                        <div class="progress-fill"></div>
                                    </div>
                                    <div class="time-text-box">
                                        <text class="time-text-small">Pentool {{ version }} · 已就绪</text>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="control-area">
                            <text class="btn-text" @click.stop="openApp('music')">音乐</text>
                            <text class="btn-text" @click.stop="openApp('browser')">浏览器</text>
                            <text class="btn-text" @click.stop="openApp('transfer')">快传</text>
                            <text class="btn-text" @click.stop="openApp('settings')">设置</text>
                        </div>
                    </div>
                    <text class="desk-hint">上滑 / 下滑切换桌面</text>
                </div>
            </div>

            <div v-if="showStartupCover" :class="'startup-cover' + (startupLeaving ? ' startup-cover-out' : '')">
                <image class="startup-icon" :src="appIcon" :style="{ width: '54px', height: '54px' }" />
                <text class="startup-text">正在启动...</text>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('index.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import index from './index';
export default {
    ...index,
    components: {
        ToastMessage
    }
}
</script>
