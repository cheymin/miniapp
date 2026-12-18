<template>
    <div>
        <div class="container br">
            <div class="browser-shell">
                <div class="toolbar">
                    <text class="nav-button" @click="goBackPage">退出</text>
                    <text :class="'nav-button' + (canGoBack ? '' : ' nav-button-disabled')" @click="goBack">‹</text>
                    <text :class="'nav-button' + (canGoForward ? '' : ' nav-button-disabled')" @click="goForward">›</text>
                    <text class="nav-button" @click="reload">刷</text>
                    <div class="url-field" @click="openInput">
                        <text class="url-text" lines="1">{{ displayUrl || '输入网址或搜索关键词' }}</text>
                    </div>
                    <text class="nav-button" @click="openHome">主</text>
                    <text class="nav-button" @click="openInput">输</text>
                </div>

                <div v-if="loading || progress > 0" class="progress-track">
                    <div class="progress-bar" :style="{ width: progressWidth }"></div>
                </div>

                <div v-if="isStart" class="start-page">
                    <text class="start-title">Pentool 浏览器</text>
                    <text class="start-sub">输入网址或关键词 · 支持文本阅读与链接跳转</text>
                    <div class="quick-grid">
                        <div v-for="item in quickLinks" :key="item.url" class="quick-item"
                            @click="openLinkUrl(item.url)">
                            <text class="quick-name">{{ item.text }}</text>
                            <text class="quick-host" lines="1">{{ item.host }}</text>
                        </div>
                    </div>
                </div>

                <scroller v-else class="browser-content" scroll-direction="vertical" :show-scrollbar="true">
                    <text class="page-title">{{ title || '加载中…' }}</text>
                    <text class="page-meta" lines="1">{{ error ? error : url }}</text>
                    <text v-if="content" class="page-text">{{ content }}</text>
                    <text v-if="!content && !loading && !error" class="page-empty">页面没有可显示的文本内容</text>

                    <div v-if="links.length" class="links-section">
                        <text class="links-title">页面链接（{{ links.length }}）</text>
                        <div v-for="(link, index) in links" :key="index + ':' + link.url" class="link-row"
                            @click="openLink(index)">
                            <div class="link-main">
                                <text class="link-text" lines="1">{{ link.text }}</text>
                                <text class="link-host" lines="1">{{ link.host }}</text>
                            </div>
                            <text class="arrow">›</text>
                        </div>
                    </div>
                </scroller>

                <div class="status-strip">
                    <text class="status-text" lines="1">{{ statusText }}</text>
                </div>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('browser.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import browser from './browser';
export default {
    ...browser,
    components: {
        ToastMessage
    }
}
</script>
