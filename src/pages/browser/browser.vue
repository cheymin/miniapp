<template>
    <div>
        <div class="container br">
            <div class="browser-shell">
                <div class="toolbar">
                    <text class="nav-button nav-exit" @click="goBackPage">退出</text>
                    <text :class="'nav-button' + (canGoBack ? '' : ' nav-button-disabled')" @click="goBack">‹</text>
                    <text :class="'nav-button' + (canGoForward ? '' : ' nav-button-disabled')" @click="goForward">›</text>
                    <text class="nav-button" @click="reload">↻</text>
                    <div class="url-field" @click="openInput">
                        <text class="url-lock">●</text>
                        <text class="url-text" lines="1">{{ displayUrl || '搜索或输入网址' }}</text>
                    </div>
                    <text class="nav-button" @click="openHome">⌂</text>
                    <text class="nav-button nav-input-btn" @click="openInput">输入</text>
                </div>

                <div v-if="loading || progress > 0" class="progress-track">
                    <div class="progress-bar" :style="{ width: progressWidth }"></div>
                </div>

                <!-- 起始页 -->
                <div v-if="isStart" class="start-page">
                    <div class="start-head">
                        <div class="start-logo"><text class="start-logo-txt">P</text></div>
                        <div class="start-head-info">
                            <text class="start-title">Pentool 浏览器</text>
                            <text class="start-sub">输入网址或关键词，开始阅读</text>
                        </div>
                    </div>
                    <div class="quick-grid">
                        <div v-for="item in quickLinks" :key="item.url" class="quick-item"
                            @click="openLinkUrl(item.url)">
                            <div class="quick-badge"><text class="quick-badge-txt">{{ item.text.charAt(0) }}</text></div>
                            <div class="quick-body">
                                <text class="quick-name">{{ item.text }}</text>
                                <text class="quick-host" lines="1">{{ item.host }}</text>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 网页内容 -->
                <scroller v-else class="browser-content" scroll-direction="vertical" :show-scrollbar="true">
                    <div class="page-head">
                        <text class="page-title">{{ title || '加载中…' }}</text>
                        <text v-if="description" class="page-desc">{{ description }}</text>
                        <div class="page-meta-row">
                            <text class="page-host" lines="1">{{ displayHost }}</text>
                            <text v-if="error" class="page-error-tag">加载失败</text>
                        </div>
                    </div>

                    <div v-if="error" class="error-card">
                        <text class="error-text">{{ error }}</text>
                        <text class="error-retry" @click="reload">重试</text>
                    </div>

                    <image v-if="pageImage" class="page-image" :src="pageImage" resize="contain" />

                    <div v-if="images.length" class="images-grid">
                        <div v-for="(img, index) in images" :key="index + ':' + img.url" class="image-cell">
                            <image v-if="img.src" class="thumb" :src="img.src" resize="cover" />
                            <div v-else class="thumb-placeholder"><text class="thumb-placeholder-txt">图片加载中…</text></div>
                            <text v-if="img.alt" class="thumb-alt" lines="1">{{ img.alt }}</text>
                        </div>
                    </div>

                    <div v-if="videos.length" class="videos-section">
                        <div class="videos-head">
                            <text class="videos-title">页面视频</text>
                            <text class="videos-count">{{ videos.length }} 个</text>
                        </div>
                        <div v-for="(video, index) in videos" :key="index + ':' + video.url" class="video-row"
                            @click="playVideo(index)">
                            <div class="video-icon"><text class="video-icon-txt">▶</text></div>
                            <div class="video-main">
                                <text class="video-title" lines="1">{{ video.title }}</text>
                                <text class="video-host" lines="1">{{ video.host }}</text>
                            </div>
                            <text class="video-play-btn">播放</text>
                        </div>
                    </div>

                    <div v-if="blocks.length" class="blocks">
                        <text v-for="(block, index) in blocks" :key="index" :class="blockClass(block)">{{ block.text }}</text>
                    </div>

                    <text v-if="!blocks.length && !images.length && !videos.length && !pageImage && !loading && !error" class="page-empty">页面没有可显示的内容</text>

                    <div v-if="links.length" class="links-section">
                        <div class="links-head">
                            <text class="links-title">页面链接</text>
                            <text class="links-count">{{ links.length }} 个</text>
                        </div>
                        <div v-for="(link, index) in links" :key="index + ':' + link.url" class="link-row"
                            @click="openLink(index)">
                            <div class="link-icon"><text class="link-icon-txt">↗</text></div>
                            <div class="link-main">
                                <text class="link-text" lines="1">{{ link.text }}</text>
                                <text class="link-host" lines="1">{{ link.host }}</text>
                            </div>
                            <text class="arrow">›</text>
                        </div>
                    </div>
                    <div class="content-bottom"></div>
                </scroller>

                <div class="status-strip">
                    <text class="status-text" lines="1">{{ statusText }}</text>
                    <text class="status-brand">Pentool</text>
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
