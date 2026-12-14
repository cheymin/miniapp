<template>
    <div>
        <div class="container about">
            <div class="ab-top">
                <text class="ab-back" @click="goBack">返回</text>
                <text class="ab-title">关于</text>
            </div>

            <div class="ab-body">
                <div class="ab-logo">
                    <text class="ab-logo-text">P</text>
                </div>

                <div class="ab-info">
                    <text class="ab-name">Pentool</text>
                    <text class="ab-version">版本 v{{ version }}</text>
                    <text class="ab-desc" lines="2">文件管理、图片视频、音乐下载、终端与快传的一体化工具箱。</text>

                    <div class="ab-tags">
                        <text class="ab-tag">文件管理</text>
                        <text class="ab-tag">音乐下载</text>
                        <text class="ab-tag">终端</text>
                        <text class="ab-tag">快传</text>
                        <text class="ab-tag">自带键盘</text>
                    </div>

                    <div class="ab-actions">
                        <text class="ab-btn" @click="openUpdate">检查更新</text>
                        <text class="ab-repo" lines="1">github.com/cheymin/miniapp</text>
                    </div>
                </div>
            </div>

            <text class="ab-footer">GPLv3 · 设置与数据仅保存在本机</text>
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
