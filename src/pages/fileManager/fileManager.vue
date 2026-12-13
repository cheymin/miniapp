<template>
    <div>
        <div class="container fm">
            <div class="fm-top">
                <text class="fm-path" @click="editPath">{{ currentPath }}</text>
                <text class="fm-btn" @click="load(currentPath)">刷新</text>
            </div>

            <div class="fm-toolbar">
                <text class="fm-btn" @click="openSelected">打开</text>
                <text class="fm-btn" @click="editSelected">编辑</text>
                <text class="fm-btn" @click="goUp">上级</text>
                <text class="fm-btn" @click="createFolder">新建</text>
                <text class="fm-btn" @click="renameSelected">改名</text>
                <text class="fm-btn" @click="copySelected">复制</text>
                <text class="fm-btn" @click="paste">粘贴</text>
                <text class="fm-btn fm-btn-danger" @click="askDelete">删除</text>
            </div>

            <scroller class="fm-list" scroll-direction="vertical">
                <div v-for="item in entries" :key="item.path" :class="'fm-row' + rowClass(item)" @click="select(item)">
                    <text :class="'fm-badge ' + (item.dir ? 'fm-badge-dir' : 'fm-badge-file')">{{ item.dir ? '夹' : '文' }}</text>
                    <text class="fm-name">{{ item.name }}</text>
                    <text class="fm-size">{{ item.dir ? '目录' : formatSize(item.size) }}</text>
                </div>
                <text v-if="!entries.length" class="fm-empty">{{ loading ? '读取中...' : '当前目录为空' }}</text>
            </scroller>

            <div v-if="previewVisible" class="fm-mask">
                <div class="fm-dialog">
                    <text class="fm-dialog-title">{{ previewTitle }}</text>
                    <scroller class="fm-preview" scroll-direction="vertical">
                        <text class="fm-preview-text">{{ previewText }}</text>
                    </scroller>
                    <text class="fm-btn fm-dialog-btn" @click="previewVisible = false">关闭</text>
                </div>
            </div>

            <div v-if="deleteVisible" class="fm-mask">
                <div class="fm-dialog fm-dialog-small">
                    <text class="fm-dialog-title">确认删除</text>
                    <text class="fm-dialog-text">{{ selected ? selected.name : '' }}</text>
                    <div class="fm-dialog-actions">
                        <text class="fm-btn" @click="deleteVisible = false">取消</text>
                        <text class="fm-btn fm-btn-danger" @click="confirmDelete">删除</text>
                    </div>
                </div>
            </div>

            <div v-if="amrVisible" class="fm-mask">
                <div class="fm-dialog fm-amr">
                    <text class="fm-dialog-title">应用安装包</text>
                    <div class="fm-amr-body">
                        <image v-if="amrIcon" class="fm-amr-icon" :src="amrIcon" :style="{ width: '42px', height: '42px' }" resize="contain" />
                        <div v-else class="fm-amr-icon fm-amr-icon-empty">
                            <text class="fm-amr-icon-text">应</text>
                        </div>
                        <div class="fm-amr-info">
                            <text class="fm-amr-name">{{ amrName }}</text>
                            <text class="fm-amr-line">AppID：{{ amrAppid }}</text>
                            <text class="fm-amr-line">版本：{{ amrVersion }}</text>
                        </div>
                    </div>
                    <text v-if="amrBusy" class="fm-dialog-text">处理中…</text>
                    <div class="fm-dialog-actions">
                        <text class="fm-btn" @click="cancelAmr">取消</text>
                        <text class="fm-btn fm-btn-primary" @click="installAmr">安装</text>
                    </div>
                </div>
            </div>

            <div v-if="archiveVisible" class="fm-mask">
                <div class="fm-dialog">
                    <text class="fm-dialog-title">{{ archiveTitle }}</text>
                    <scroller class="fm-preview" scroll-direction="vertical">
                        <text v-for="(entry, index) in archiveEntries" :key="index" class="fm-archive-row">{{ entry }}</text>
                        <text v-if="archiveBusy" class="fm-dialog-text">读取中…</text>
                    </scroller>
                    <div class="fm-dialog-actions">
                        <text class="fm-btn" @click="closeArchive">{{ extracting ? '停止' : '取消' }}</text>
                        <text v-if="!extracting" class="fm-btn fm-btn-primary" @click="extractArchive">解压到…</text>
                        <text v-else class="fm-dialog-text">正在解压…</text>
                    </div>
                </div>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('fileManager.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import fileManager from './fileManager';
export default {
    ...fileManager,
    components: {
        ToastMessage
    }
}
</script>
