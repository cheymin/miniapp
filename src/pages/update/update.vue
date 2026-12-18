<template>
    <div>
        <scroller class="container upd" scroll-direction="vertical" :show-scrollbar="true">
            <div class="upd-head">
                <text class="upd-back" @click="goBack">返回</text>
                <text class="upd-title">软件更新</text>
                <text class="upd-ver">当前 v{{ currentVersion }}</text>
            </div>

            <div class="upd-card">
                <div class="upd-status-row">
                    <text class="upd-label">状态</text>
                    <text :class="'upd-status ' + statusClass">{{ statusText }}</text>
                </div>
                <text class="upd-hint">{{ hint || '点击检查更新，从 GitHub Release 获取新版本' }}</text>
                <div v-if="selectedVersion" class="upd-line">
                    <text class="upd-line-label">已选版本</text>
                    <text class="upd-line-value">v{{ selectedVersion }}</text>
                </div>
                <div v-if="selectedVersion && fileSize > 0" class="upd-line">
                    <text class="upd-line-label">安装包</text>
                    <text class="upd-line-value">{{ deviceModel }} · {{ formattedFileSize }}</text>
                </div>
                <div v-if="status === 'downloading'" class="upd-progress">
                    <div class="upd-progress-track">
                        <div class="upd-progress-fill" :style="{ width: progressWidth }"></div>
                    </div>
                    <text class="upd-progress-text">{{ downloadedText }} · {{ progress }}%</text>
                </div>
                <div class="upd-btn-row">
                    <text :class="'upd-btn ' + (busy ? 'upd-btn-disabled' : '')"
                        @click="checkForUpdates">检查更新</text>
                    <text :class="'upd-btn upd-btn-main ' + (canInstall && !busy ? '' : 'upd-btn-disabled')"
                        @click="downloadUpdate">{{ installButtonText }}</text>
                </div>
            </div>

            <div class="upd-card">
                <div class="upd-releases-head">
                    <text class="upd-card-title">选择版本</text>
                    <text class="upd-releases-count">最近 {{ releases.length }} 个版本</text>
                </div>
                <div v-for="rel in releases" :key="rel.version"
                    :class="'upd-release' + (selectedVersion === rel.version ? ' upd-release-active' : '')"
                    @click="selectRelease(rel.version)">
                    <div class="upd-release-main">
                        <text class="upd-release-version">v{{ rel.version }}</text>
                        <text class="upd-release-meta">{{ formatDate(rel.publishedAt) }}{{ rel.fileSize > 0 ? ' · ' + formatSize(rel.fileSize) : ' · 无安装包' }}</text>
                    </div>
                    <text :class="releaseTagClass(rel.version)">{{ releaseTag(rel.version) }}</text>
                </div>
                <text v-if="!releases.length && !busy" class="upd-tip">暂无可选版本，点击“检查更新”重新拉取</text>
            </div>

            <div class="upd-card">
                <text class="upd-card-title">下载线路</text>
                <div class="upd-mirrors">
                    <text v-for="mirror in mirrors" :key="mirror.id"
                        :class="'upd-mirror' + (selectedMirror === mirror.id ? ' upd-mirror-active' : '')"
                        @click="selectMirror(mirror.id)">{{ mirror.buttonName }}</text>
                </div>
                <text class="upd-tip">设备型号 {{ deviceModel }} · 仓库 {{ 'cheymin/miniapp' }}</text>
            </div>

            <div v-if="releaseNotes" class="upd-card">
                <text class="upd-card-title">更新说明</text>
                <text class="upd-notes">{{ releaseNotes }}</text>
            </div>

            <div class="upd-card">
                <text class="upd-card-title">高级</text>
                <div class="upd-row" @click="openGitHub">
                    <div class="upd-row-main">
                        <text class="upd-row-title">GitHub 页面</text>
                        <text class="upd-row-desc">查看全部版本与安装包</text>
                    </div>
                    <text class="upd-row-action">打开</text>
                </div>
            </div>

            <text class="upd-footer">下载与安装全部在本机完成，不上传任何配置。</text>
        </scroller>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('update.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import update from './update';
export default {
    ...update,
    components: {
        ToastMessage
    }
}
</script>
