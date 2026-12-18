<template>
    <div>
        <div class="app">
            <div class="path-row">
                <div class="nav-ic-btn" @click="goBack"><image class="nav-ic" :src="icn('back')"></image></div>
                <div class="nav-ic-btn" @click="load(currentPath)"><image class="nav-ic" :src="icn('refresh')"></image></div>
                <div class="nav-ic-btn" @click="goUp"><image class="nav-ic" :src="icn('up')"></image></div>
                <div class="path-box" @click="editPath">
                    <text class="path-txt" lines="1">{{ currentPath }}</text>
                </div>
                <div class="nav-ic-btn" @click="load('/userdisk')"><image class="nav-ic" :src="icn('home')"></image></div>
            </div>

            <scroller class="file-scroller" scroll-direction="vertical" show-scrollbar="false" over-scroll="40" over-fling="40">
                <div v-for="item in entries" :key="item.path"
                     :class="['file-item', selected && selected.path === item.path ? 'file-selected' : '']"
                     @click="select(item)">
                    <image class="tag-ic" :src="getTagIcon(item)" resize="contain"></image>
                    <text :class="['file-name', selected && selected.path === item.path ? 'text-selected' : '']" lines="1">{{ item.name }}</text>
                    <text class="file-size">{{ item.dir ? '目录' : formatSize(item.size) }}</text>
                </div>
                <text v-if="!entries.length" class="fm-empty">{{ loading ? '读取中...' : '当前目录为空' }}</text>
                <div style="height: 8px"></div>
            </scroller>

            <div v-if="selected" class="dock">
                <scroller class="dock-actions" scroll-direction="horizontal" show-scrollbar="false">
                    <div class="dock-actions-inner">
                        <div class="dock-btn dock-btn-primary" @click="openSelected">
                            <image class="dock-ic" :src="icn('play')"></image>
                            <text class="dock-btn-txt dock-btn-txt-dark">{{ selected.dir ? '打开' : '打开' }}</text>
                        </div>
                        <div v-if="!selected.dir" class="dock-btn dock-btn-tonal" @click="editSelected">
                            <image class="dock-ic" :src="icn('edit')"></image>
                            <text class="dock-btn-txt dock-btn-txt-light">编辑</text>
                        </div>
                        <div class="dock-btn" @click="renameSelected">
                            <image class="dock-ic" :src="icn('edit')"></image>
                            <text class="dock-btn-txt">改名</text>
                        </div>
                        <div class="dock-btn" @click="copySelected">
                            <image class="dock-ic" :src="icn('copy')"></image>
                            <text class="dock-btn-txt">复制</text>
                        </div>
                        <div class="dock-btn dock-btn-red" @click="askDelete">
                            <image class="dock-ic" :src="icn('del')"></image>
                            <text class="dock-btn-txt red-text">删除</text>
                        </div>
                        <div class="dock-btn" @click="selected = null">
                            <image class="dock-ic" :src="icn('close')"></image>
                            <text class="dock-btn-txt">取消</text>
                        </div>
                    </div>
                </scroller>
            </div>
            <div v-else class="dock">
                <div class="dock-actions-static">
                    <div class="dock-btn" @click="createFolder">
                        <image class="dock-ic" :src="icn('folderPlus')"></image>
                        <text class="dock-btn-txt">新建</text>
                    </div>
                    <div :class="['dock-btn', clipPath ? 'dock-btn-tonal' : 'btn-disabled']" @click="paste">
                        <image class="dock-ic" :src="icn('paste')"></image>
                        <text :class="['dock-btn-txt', clipPath ? 'dock-btn-txt-light' : 'text-disabled']">粘贴</text>
                    </div>
                    <div class="dock-btn" @click="goUp">
                        <image class="dock-ic" :src="icn('up')"></image>
                        <text class="dock-btn-txt">上级</text>
                    </div>
                </div>
            </div>

            <div v-if="previewVisible" class="confirm-mask">
                <div class="confirm-box confirm-box-wide">
                    <text class="confirm-title">{{ previewTitle }}</text>
                    <scroller class="fm-preview" scroll-direction="vertical">
                        <text class="fm-preview-text">{{ previewText }}</text>
                    </scroller>
                    <div class="confirm-actions">
                        <div class="confirm-btn" @click="previewVisible = false">
                            <text class="confirm-btn-text">关闭</text>
                        </div>
                    </div>
                </div>
            </div>

            <div v-if="deleteVisible" class="confirm-mask">
                <div class="confirm-box">
                    <text class="confirm-title">确认删除</text>
                    <text class="confirm-msg">{{ '确定删除 ' + (selected ? selected.name : '') + ' 吗？' }}</text>
                    <div class="confirm-actions">
                        <div class="confirm-btn" @click="deleteVisible = false">
                            <text class="confirm-btn-text">取消</text>
                        </div>
                        <div class="confirm-btn confirm-btn-danger" @click="confirmDelete">
                            <text class="confirm-btn-text confirm-btn-danger-text">删除</text>
                        </div>
                    </div>
                </div>
            </div>

            <div v-if="amrVisible" class="confirm-mask">
                <div class="confirm-box confirm-box-wide">
                    <text class="confirm-title">应用安装包</text>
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
                    <text v-if="amrBusy" class="confirm-msg">处理中…</text>
                    <div class="confirm-actions">
                        <div class="confirm-btn" @click="cancelAmr">
                            <text class="confirm-btn-text">取消</text>
                        </div>
                        <div class="confirm-btn confirm-btn-primary" @click="installAmr">
                            <text class="confirm-btn-text confirm-btn-primary-text">安装</text>
                        </div>
                    </div>
                </div>
            </div>

            <div v-if="archiveVisible" class="confirm-mask">
                <div class="confirm-box confirm-box-wide">
                    <text class="confirm-title">{{ archiveTitle }}</text>
                    <scroller class="fm-preview" scroll-direction="vertical">
                        <text v-for="(entry, index) in archiveEntries" :key="index" class="fm-archive-row">{{ entry }}</text>
                        <text v-if="archiveBusy" class="confirm-msg">读取中…</text>
                    </scroller>
                    <div class="confirm-actions">
                        <div class="confirm-btn" @click="closeArchive">
                            <text class="confirm-btn-text">{{ extracting ? '停止' : '取消' }}</text>
                        </div>
                        <div v-if="!extracting" class="confirm-btn confirm-btn-primary" @click="extractArchive">
                            <text class="confirm-btn-text confirm-btn-primary-text">解压到…</text>
                        </div>
                        <text v-else class="confirm-msg">正在解压…</text>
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
