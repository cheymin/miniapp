<template>
    <div>
        <div class="container home" @touchstart="onTouchStart" @touchmove="onTouchMove" @touchend="onTouchEnd"
            @touchcancel="onTouchEnd">
            <div v-if="checking" class="center-box">
                <text class="hint">正在启动...</text>
            </div>

            <div v-else-if="locked" class="center-box">
                <div class="lock-card">
                    <text class="lock-time">{{ clockTime }}</text>
                    <text class="lock-hint">应用已锁定</text>
                    <text class="unlock-btn" @click="unlock">输入密码解锁</text>
                </div>
            </div>

            <div v-else class="pager">
                <image v-if="bgUrl" class="desktop-bg" :src="bgUrl" :style="bgStyle" resize="cover" />
                <div v-if="bgUrl" class="desktop-bg-overlay"></div>
                <div class="glow glow-a"></div>
                <div class="glow glow-b"></div>

                <div :class="pageClass + ' page page-clock'" :style="clockStyle">
                    <text class="clock-time">{{ clockTime }}</text>
                    <text class="clock-date">{{ clockDate }}</text>
                    <div class="clock-brand-row">
                        <text class="clock-brand">Pentool</text>
                        <text class="clock-version">v{{ version }}</text>
                    </div>
                    <text class="clock-status">{{ statusText }}</text>
                    <text class="swipe-hint" :style="{ opacity: String(1 - swipeProgress) }">↑ 上滑查看应用</text>
                </div>

                <div :class="pageClass + ' page page-apps'" :style="appsStyle">
                    <div class="apps-head">
                        <text class="apps-title">应用</text>
                        <text class="apps-time">{{ clockTime }}</text>
                        <text class="apps-back" @click="goPage(0)">下滑返回</text>
                    </div>
                    <div class="apps-grid">
                        <div v-for="(app, index) in apps" :key="appsKey + ':' + app.key"
                            :class="'app-item' + (pressedKey === app.key ? ' app-item-pressed' : '')"
                            :style="{ animationDelay: (index * 26) + 'ms' }"
                            @touchstart.stop="pressStart(app.key)"
                            @touchend.stop="pressEnd"
                            @touchcancel.stop="pressEnd"
                            @click.stop="openApp(app.key)">
                            <div :class="'app-icon ' + app.theme">
                                <text v-if="app.glyph" class="app-glyph">{{ app.glyph }}</text>
                                <image v-else class="app-img" :src="app.icon" :width="20" :height="20" />
                            </div>
                            <text class="app-name">{{ app.name }}</text>
                        </div>
                    </div>
                </div>

                <div class="dots dots-clock" :style="{ opacity: String(1 - swipeProgress) }">
                    <text :class="page === 0 ? 'dot dot-active' : 'dot'" @click="goPage(0)"></text>
                    <text :class="page === 1 ? 'dot dot-active' : 'dot'" @click="goPage(1)"></text>
                </div>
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
