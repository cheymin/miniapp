<template>
    <div>
        <div class="container about">
            <div class="ab-orb ab-orb1"></div>
            <div class="ab-orb ab-orb2"></div>

            <div class="ab-top">
                <text class="ab-back" @click="goBack">‹ 返回</text>
                <text class="ab-title">关于</text>
                <div class="ab-version-pill">
                    <div class="ab-version-dot"></div>
                    <text class="ab-version-text">v{{ version }}</text>
                </div>
            </div>

            <div class="ab-main">
                <div class="ab-hero">
                    <div class="ab-logo-wrap">
                        <div class="ab-logo-ring"></div>
                        <div class="ab-logo">
                            <text class="ab-logo-text">P</text>
                        </div>
                    </div>
                    <div class="ab-hero-info">
                        <text class="ab-name">Pentool</text>
                        <text class="ab-desc">文件管理、图片视频、音乐、终端、快传与 AI 的一体化工具箱</text>
                        <div class="ab-tags">
                            <text class="ab-tag">文件管理</text>
                            <text class="ab-tag">图库</text>
                            <text class="ab-tag">音乐</text>
                            <text class="ab-tag">终端</text>
                            <text class="ab-tag">快传</text>
                            <text class="ab-tag">AI 助手</text>
                        </div>
                    </div>
                </div>

                <div class="ab-panel">
                    <div class="ab-row ab-row-primary" @click="openUpdate">
                        <div class="ab-row-dot ab-dot-blue"></div>
                        <div class="ab-row-body">
                            <text class="ab-row-title">检查更新</text>
                            <text class="ab-row-sub">最近 5 个版本可选下载</text>
                        </div>
                        <text class="ab-row-value">前往</text>
                    </div>
                    <div class="ab-row">
                        <div class="ab-row-dot ab-dot-purple"></div>
                        <div class="ab-row-body">
                            <text class="ab-row-title">项目仓库</text>
                            <text class="ab-row-sub" lines="1">github.com/cheymin/miniapp</text>
                        </div>
                        <text class="ab-row-value">GitHub</text>
                    </div>
                    <div class="ab-row">
                        <div class="ab-row-dot ab-dot-green"></div>
                        <div class="ab-row-body">
                            <text class="ab-row-title">开源许可</text>
                            <text class="ab-row-sub">GPLv3 · 欢迎学习与改进</text>
                        </div>
                        <text class="ab-row-value">GPLv3</text>
                    </div>
                    <div class="ab-row">
                        <div class="ab-row-dot ab-dot-orange"></div>
                        <div class="ab-row-body">
                            <text class="ab-row-title">本地存储</text>
                            <text class="ab-row-sub">设置、对话与记录仅保存在本机</text>
                        </div>
                        <text class="ab-row-value">本机</text>
                    </div>
                </div>
            </div>

            <text class="ab-footer">Pentool · 设置与数据仅保存在本机 · 开源 GPLv3</text>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('about.less');
</style>

<script>
import about from './about';
export default {
    ...about
}
</script>
