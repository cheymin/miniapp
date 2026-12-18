<template>
    <div>
        <div v-if="checking" class="wrapper center-box">
            <text class="hint">正在启动...</text>
        </div>

        <div v-else-if="locked" class="wrapper lock-screen">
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

        <div v-else class="wrapper">
            <div v-if="showStartupCover" class="startup-cover" :style="{ opacity: startupCoverOpacity }">
                <image class="startup-icon" :src="appIcon" :style="{ transform: 'scale(' + startupIconScale + ')' }"></image>
                <text class="startup-text">正在启动...</text>
            </div>

            <image v-if="bgUrl" class="desktop-image-bg" :src="bgUrl" resize="cover" />
            <div class="desktop-image-bg-overlay"></div>

            <slider class="desktop-slider" vertical="true" infinite="false" :index="sliderIndex" auto-play="false" :scrollable="!lockDesktop" show-indicators="false" @change="onSliderChange">
                <!-- 第 1 页：应用栏 -->
                <div class="page">
                    <scroller class="apps-h-scroller" scroll-direction="horizontal" show-scrollbar="false" over-scroll="160" over-fling="160">
                        <div class="h-app-list">
                            <div class="calculator-card">
                                <div class="calculator-inner">
                                    <div class="sys-title-row">
                                        <text class="sys-title">Pentool</text>
                                    </div>
                                    <text class="sys-version">当前版本 {{ version }}</text>
                                    <div class="btn-update" @click="openApp('update')">
                                        <text class="btn-update-txt">检查更新</text>
                                    </div>
                                </div>
                            </div>
                            <div v-for="(app, index) in apps" :key="'app-' + app.key" class="h-app-item" @click="openApp(app.key)">
                                <image class="app-icon" :src="app.icon" resize="cover"></image>
                                <text class="app-label">{{ app.name }}</text>
                            </div>
                        </div>
                    </scroller>
                </div>

                <!-- 第 2 页：消息与时钟 -->
                <div class="page">
                    <div class="screen2-container">
                        <div class="messages-section">
                            <scroller class="msg-list" over-scroll="20" over-fling="20">
                                <div class="msg-item" v-for="(msg, index) in desktopMessages" :key="'msg-' + index" @click="handleMessageClick(msg)">
                                    <div class="msg-icon-box" :style="{ backgroundColor: msg.color }">
                                        <text class="msg-icon-txt">{{ msg.icon }}</text>
                                    </div>
                                    <div class="msg-content">
                                        <div class="msg-title-row">
                                            <text class="msg-title">{{ msg.title }}</text>
                                            <text class="msg-time">{{ msg.time }}</text>
                                        </div>
                                        <text class="msg-desc" lines="1">{{ msg.desc }}</text>
                                    </div>
                                </div>
                            </scroller>
                        </div>
                        <div class="clock-section">
                            <div class="clock-widget">
                                <text class="time-text">{{ clockTime }}</text>
                                <div class="date-row">
                                    <text class="date-text">{{ clockDate }}</text>
                                </div>
                                <div class="account-status-row" @click="openApp('appSettings')">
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
                    </div>
                </div>

                <!-- 第 3 页：媒体与快捷控制 -->
                <div class="page">
                    <div class="media-card">
                        <image class="bg-image" resize="cover" :src="bgUrl" />
                        <div class="bg-overlay"></div>
                        <div class="media-content">
                            <div class="media-left">
                                <div class="info-area">
                                    <image class="cover" :src="cover" @click="openApp('music')" />
                                    <div class="text-area">
                                        <text class="song-title">音乐播放器</text>
                                        <text class="song-subtitle">网易云 / 歌曲海 · 点击进入音乐</text>
                                    </div>
                                </div>
                                <div class="progress-area">
                                    <div class="progress-bar">
                                        <div class="progress-current"></div>
                                    </div>
                                    <div class="time-text-box">
                                        <text class="time-text-small">Pentool {{ version }}</text>
                                        <text class="time-text-small">{{ statusDesc }}</text>
                                    </div>
                                </div>
                                <div class="control-area">
                                    <text class="btn-text" @click="openApp('music')">音乐</text>
                                    <text class="btn-text" @click="openApp('browser')">浏览器</text>
                                    <text class="btn-text" @click="openApp('transfer')">快传</text>
                                    <text class="btn-text" @click="openApp('appSettings')">设置</text>
                                </div>
                            </div>
                            <div class="media-right">
                                <div class="lyric-mask empty-lyric">
                                    <text class="lyric-line">上滑 / 下滑切换桌面</text>
                                    <text class="lyric-line lyric-active">Pentool 桌面</text>
                                    <text class="lyric-line">{{ statusDesc }}</text>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </slider>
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
};
</script>
