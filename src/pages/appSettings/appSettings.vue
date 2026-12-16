<template>
    <div>
        <scroller class="container settings" scroll-direction="vertical" :show-scrollbar="true">
            <div class="settings-head">
                <text class="settings-title">设置</text>
                <text class="settings-version">v{{ version }}</text>
                <text class="settings-back" @click="goBack">返回</text>
            </div>

            <div class="search-bar" @click="editSearch">
                <div class="search-icon"><text class="search-icon-text">搜</text></div>
                <text :class="'search-text' + (searchKeyword ? '' : ' search-placeholder')" lines="1">{{ searchKeyword || '搜索设置项' }}</text>
                <text v-if="searchKeyword" class="search-clear" @click.stop="clearSearch">清</text>
            </div>

            <div v-if="match('状态与信息 设备信息 刷新')" class="group">
                <div class="group-head">
                    <text class="group-title">状态与信息</text>
                    <text class="group-action" @click="loadDeviceInfo">{{ infoLoading ? '读取中…' : '刷新' }}</text>
                </div>
                <div class="card info-card">
                    <div class="info-row">
                        <div class="info-cell">
                            <text class="info-label">设备型号</text>
                            <text class="info-value" lines="1">{{ device.model || '--' }}</text>
                        </div>
                        <div class="info-cell">
                            <text class="info-label">当前电量</text>
                            <text class="info-value">{{ batteryText }}</text>
                        </div>
                    </div>
                    <div class="info-row info-line">
                        <div class="info-cell">
                            <text class="info-label">存储空间</text>
                            <text class="info-value">{{ storageText }}</text>
                        </div>
                        <div class="info-cell">
                            <text class="info-label">运行内存</text>
                            <text class="info-value">{{ memoryText }}</text>
                        </div>
                    </div>
                    <div class="info-row info-line">
                        <div class="info-cell">
                            <text class="info-label">IP 地址</text>
                            <text class="info-value" lines="1">{{ device.ip || '--' }}</text>
                        </div>
                        <div class="info-cell">
                            <text class="info-label">系统版本</text>
                            <text class="info-value" lines="1">{{ device.system || '--' }}</text>
                        </div>
                    </div>
                    <div class="info-row info-line">
                        <div class="info-cell info-cell-wide">
                            <text class="info-label">设备 ID</text>
                            <text class="info-value" lines="1">{{ device.deviceId || '--' }}</text>
                        </div>
                    </div>
                </div>
            </div>

            <div v-if="match('外观 个性化 桌面背景 图片')" class="group">
                <text class="group-title">外观</text>
                <div class="card">
                    <div class="row" @click="editDesktopBackground">
                        <div class="row-icon icon-bg"><text class="row-icon-text">图</text></div>
                        <div class="row-main">
                            <text class="row-title">桌面背景图片</text>
                            <text class="row-desc" lines="1">{{ desktopBackground || '默认深色背景' }}</text>
                        </div>
                        <text class="row-action">修改</text>
                    </div>
                    <div v-if="desktopBackground" class="row row-line" @click="clearDesktopBackground">
                        <div class="row-icon icon-danger"><text class="row-icon-text">清</text></div>
                        <div class="row-main">
                            <text class="row-title">恢复默认背景</text>
                            <text class="row-desc">清除自定义桌面背景</text>
                        </div>
                        <text class="row-action">清除</text>
                    </div>
                </div>
            </div>

            <div v-if="match('安全 应用锁 密码')" class="group">
                <text class="group-title">安全</text>
                <div class="card">
                    <div class="row" @click="editPassword">
                        <div class="row-icon icon-lock"><text class="row-icon-text">锁</text></div>
                        <div class="row-main">
                            <text class="row-title">应用锁</text>
                            <text class="row-desc">{{ hasPassword ? '已开启，启动时需要密码' : '未设置启动密码' }}</text>
                        </div>
                        <text class="row-action">{{ hasPassword ? '修改' : '设置' }}</text>
                    </div>
                    <div v-if="hasPassword" class="row row-line" @click="clearPassword">
                        <div class="row-icon icon-danger"><text class="row-icon-text">清</text></div>
                        <div class="row-main">
                            <text class="row-title">清除密码</text>
                            <text class="row-desc">关闭应用锁</text>
                        </div>
                        <text class="row-action">清除</text>
                    </div>
                </div>
            </div>

            <div v-if="match('AI 助手 模型 接口 api')" class="group">
                <text class="group-title">AI 助手</text>
                <div class="card">
                    <div class="row" @click="openAiSettings">
                        <div class="row-icon icon-ai"><text class="row-icon-text">AI</text></div>
                        <div class="row-main">
                            <text class="row-title">模型与接口</text>
                            <text class="row-desc">API 密钥、基础 URL、模型参数</text>
                        </div>
                        <text class="row-action">›</text>
                    </div>
                </div>
            </div>

            <div v-if="match('图库 图片 默认目录 查看器 工具条 滑动')" class="group">
                <text class="group-title">图库与图片</text>
                <div class="card">
                    <div class="row" @click="editGalleryDir">
                        <div class="row-icon icon-gallery"><text class="row-icon-text">图</text></div>
                        <div class="row-main">
                            <text class="row-title">图库默认目录</text>
                            <text class="row-desc" lines="1">{{ galleryDir }}</text>
                        </div>
                        <text class="row-action">修改</text>
                    </div>
                    <div class="row row-line" @click="cycleViewerBar">
                        <div class="row-icon icon-viewer"><text class="row-icon-text">条</text></div>
                        <div class="row-main">
                            <text class="row-title">查看器工具条</text>
                            <text class="row-desc">无操作后自动隐藏</text>
                        </div>
                        <text class="row-action">{{ viewerBarLabel }}</text>
                    </div>
                    <div class="row row-line" @click="toggleViewerSwipe">
                        <div class="row-icon icon-swipe"><text class="row-icon-text">滑</text></div>
                        <div class="row-main">
                            <text class="row-title">滑动切换图片</text>
                            <text class="row-desc">关闭后只能用右侧按钮翻页</text>
                        </div>
                        <text class="row-action">{{ viewerSwipe ? '已开启' : '已关闭' }}</text>
                    </div>
                </div>
            </div>

            <div v-if="match('文件快传 局域网 共享目录 网页')" class="group">
                <text class="group-title">文件快传</text>
                <div class="card">
                    <div class="row" @click="openTransfer">
                        <div class="row-icon icon-transfer"><text class="row-icon-text">传</text></div>
                        <div class="row-main">
                            <text class="row-title">局域网快传 / 网页设置</text>
                            <text class="row-desc">同网设备上传下载，网页里改 API Key</text>
                        </div>
                        <text class="row-action">›</text>
                    </div>
                    <div class="row row-line" @click="editTransferRoot">
                        <div class="row-icon icon-cache"><text class="row-icon-text">夹</text></div>
                        <div class="row-main">
                            <text class="row-title">共享目录</text>
                            <text class="row-desc" lines="1">{{ transferRoot }}</text>
                        </div>
                        <text class="row-action">修改</text>
                    </div>
                </div>
            </div>

            <div v-if="match('音乐 下载目录 音源')" class="group">
                <text class="group-title">音乐</text>
                <div class="card">
                    <div class="row" @click="editMusicDownloadDir">
                        <div class="row-icon icon-music"><text class="row-icon-text">音</text></div>
                        <div class="row-main">
                            <text class="row-title">下载目录</text>
                            <text class="row-desc" lines="1">{{ musicDownloadDir }}</text>
                        </div>
                        <text class="row-action">修改</text>
                    </div>
                </div>
            </div>

            <div v-if="match('输入 键盘 系统 自带')" class="group">
                <text class="group-title">输入</text>
                <div class="card">
                    <div class="row" @click="toggleKeyboard">
                        <div class="row-icon icon-keyboard"><text class="row-icon-text">键</text></div>
                        <div class="row-main">
                            <text class="row-title">输入键盘</text>
                            <text class="row-desc">系统键盘与自带键盘切换</text>
                        </div>
                        <text class="row-action">{{ keyboardMode === 'builtin' ? '自带键盘' : '系统键盘' }}</text>
                    </div>
                </div>
            </div>

            <div v-if="match('存储 清理 缓存')" class="group">
                <text class="group-title">存储</text>
                <div class="card">
                    <div class="row" @click="clearCache">
                        <div class="row-icon icon-cache"><text class="row-icon-text">清</text></div>
                        <div class="row-main">
                            <text class="row-title">清理播放缓存</text>
                            <text class="row-desc">删除临时抽帧与旧版缓存</text>
                        </div>
                        <text class="row-action">清理</text>
                    </div>
                </div>
            </div>

            <div v-if="match('关于 版本 更新 软件 检查')" class="group">
                <text class="group-title">关于与更新</text>
                <div class="card">
                    <div class="row" @click="openUpdate">
                        <div class="row-icon icon-update"><text class="row-icon-text">新</text></div>
                        <div class="row-main">
                            <text class="row-title">软件版本</text>
                            <text class="row-desc">当前 v{{ version }}，检查 GitHub 更新</text>
                        </div>
                        <text class="row-action">检查</text>
                    </div>
                    <div class="row row-line" @click="openAbout">
                        <div class="row-icon icon-info"><text class="row-icon-text">版</text></div>
                        <div class="row-main">
                            <text class="row-title">Pentool</text>
                            <text class="row-desc">关于页面、致谢与开源声明</text>
                        </div>
                        <text class="row-action">查看</text>
                    </div>
                </div>
            </div>

            <text v-if="!match('状态与信息') && searchKeyword && !hasSearchResult" class="footer-hint">没有找到匹配的设置项</text>
            <text v-else class="footer-hint">设置只保存在本机，不会上传。</text>
        </scroller>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('appSettings.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import appSettings from './appSettings';
export default {
    ...appSettings,
    components: {
        ToastMessage
    }
}
</script>
