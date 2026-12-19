<template>
    <div>
        <div class="container ai-set">
            <div class="as-sidebar">
                <div class="as-head">
                    <text class="as-title">设置</text>
                    <text class="as-back" @click="goBack">返回</text>
                </div>

                <div class="as-search" @click="editSearch">
                    <image class="as-search-icon" :src="icons.search" resize="contain"></image>
                    <text class="as-search-text" lines="1">{{ searchKeyword || '搜索设置项' }}</text>
                    <text v-if="searchKeyword" class="as-search-clear" @click.stop="clearSearch">清除</text>
                </div>

                <scroller class="as-nav-scroll" scroll-direction="vertical" :show-scrollbar="false">
                    <div v-for="item in filteredNavs" :key="item.id"
                        :class="'as-nav-item' + (activeSection === item.id ? ' as-nav-item-active' : '')"
                        @click="selectNav(item.id)">
                        <div class="as-nav-icon">
                            <image class="as-nav-img" :src="item.icon" :style="{ width: '18px', height: '18px' }" />
                        </div>
                        <div class="as-nav-body">
                            <text class="as-nav-title">{{ item.title }}</text>
                            <text class="as-nav-sub" lines="1">{{ item.subtitle }}</text>
                        </div>
                    </div>
                    <text v-if="!filteredNavs.length" class="as-empty">没有匹配的设置</text>
                </scroller>
                <text class="as-save-state">v{{ version }}</text>
            </div>

            <div class="as-main">
                <div class="as-main-head">
                    <text class="as-main-title">{{ currentNav.title }}</text>
                    <text class="as-main-sub" lines="1">{{ currentNav.subtitle }}</text>
                </div>
                <scroller class="as-main-scroll" scroll-direction="vertical" :show-scrollbar="true">
                    <!-- 设备信息 -->
                    <div v-if="activeSection === 'info'" class="as-section">
                        <div class="as-card">
                            <div class="st-info-grid">
                                <div class="st-info-cell">
                                    <text class="st-info-label">设备型号</text>
                                    <text class="st-info-value" lines="1">{{ device.model || '--' }}</text>
                                </div>
                                <div class="st-info-cell">
                                    <text class="st-info-label">当前电量</text>
                                    <text class="st-info-value">{{ batteryText }}</text>
                                </div>
                                <div class="st-info-cell">
                                    <text class="st-info-label">存储空间</text>
                                    <text class="st-info-value" lines="1">{{ storageText }}</text>
                                </div>
                                <div class="st-info-cell">
                                    <text class="st-info-label">运行内存</text>
                                    <text class="st-info-value" lines="1">{{ memoryText }}</text>
                                </div>
                                <div class="st-info-cell">
                                    <text class="st-info-label">IP 地址</text>
                                    <text class="st-info-value" lines="1">{{ device.ip || '--' }}</text>
                                </div>
                                <div class="st-info-cell">
                                    <text class="st-info-label">系统版本</text>
                                    <text class="st-info-value" lines="1">{{ device.system || '--' }}</text>
                                </div>
                                <div class="st-info-cell st-info-wide">
                                    <text class="st-info-label">设备 ID</text>
                                    <text class="st-info-value" lines="1">{{ device.deviceId || '--' }}</text>
                                </div>
                            </div>
                            <div class="as-row as-row-line" @click="loadDeviceInfo">
                                <div class="as-row-body">
                                    <text class="as-row-title">刷新设备状态</text>
                                    <text class="as-row-sub">{{ infoLoading ? '读取中…' : '重新读取电量、存储与内存' }}</text>
                                </div>
                                <text class="as-row-value">刷新</text>
                            </div>
                        </div>
                    </div>

                    <!-- 外观 -->
                    <div v-if="activeSection === 'appearance'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="editDesktopBackground">
                                <div class="as-row-body">
                                    <text class="as-row-title">桌面背景图片</text>
                                    <text class="as-row-sub" lines="1">{{ desktopBackground || '默认 Loli 深色壁纸' }}</text>
                                </div>
                                <text class="as-row-value">修改</text>
                            </div>
                            <div v-if="desktopBackground" class="as-row as-row-line" @click="clearDesktopBackground">
                                <div class="as-row-body">
                                    <text class="as-row-title">恢复默认背景</text>
                                    <text class="as-row-sub">清除自定义桌面背景</text>
                                </div>
                                <text class="as-row-value">清除</text>
                            </div>
                        </div>
                        <text class="as-tip">背景图片从图库中选择，选择后立即生效。</text>
                    </div>

                    <!-- 应用锁 -->
                    <div v-if="activeSection === 'security'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="togglePasswordLock">
                                <div class="as-row-body">
                                    <text class="as-row-title">应用锁</text>
                                    <text class="as-row-sub">{{ hasPassword ? '已开启，启动时需要密码' : '未设置启动密码' }}</text>
                                </div>
                                <div class="st-toggle" :style="{ backgroundColor: hasPassword ? '#0a84ff' : '#2c2c2e' }">
                                    <div class="st-toggle-thumb" :style="{ transform: hasPassword ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                            <div v-if="hasPassword" class="as-row as-row-line" @click="editPassword">
                                <div class="as-row-body">
                                    <text class="as-row-title">修改密码</text>
                                    <text class="as-row-sub">重新设置启动密码</text>
                                </div>
                                <text class="as-row-value">修改</text>
                            </div>
                            <div v-if="hasPassword" class="as-row as-row-line" @click="clearPassword">
                                <div class="as-row-body">
                                    <text class="as-row-title">清除密码</text>
                                    <text class="as-row-sub">关闭应用锁</text>
                                </div>
                                <text class="as-row-value">清除</text>
                            </div>
                        </div>
                    </div>

                    <!-- AI -->
                    <div v-if="activeSection === 'ai'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="openAiSettings('api')">
                                <div class="as-row-body">
                                    <text class="as-row-title">接口配置</text>
                                    <text class="as-row-sub">API 密钥与基础 URL</text>
                                </div>
                                <text class="as-row-value">›</text>
                            </div>
                            <div class="as-row as-row-line" @click="openAiSettings('model')">
                                <div class="as-row-body">
                                    <text class="as-row-title">模型选择</text>
                                    <text class="as-row-sub">当前模型与可用模型列表</text>
                                </div>
                                <text class="as-row-value">›</text>
                            </div>
                            <div class="as-row as-row-line" @click="openAiSettings('params')">
                                <div class="as-row-body">
                                    <text class="as-row-title">生成参数</text>
                                    <text class="as-row-sub">温度、Top-P 与最大长度</text>
                                </div>
                                <text class="as-row-value">›</text>
                            </div>
                            <div class="as-row as-row-line" @click="openAiSettings('prompt')">
                                <div class="as-row-body">
                                    <text class="as-row-title">系统提示词</text>
                                    <text class="as-row-sub">助手角色与回答规则</text>
                                </div>
                                <text class="as-row-value">›</text>
                            </div>
                            <div class="as-row as-row-line" @click="openAiSettings('storage')">
                                <div class="as-row-body">
                                    <text class="as-row-title">对话存储</text>
                                    <text class="as-row-sub">JSON 文件目录与旧库迁移</text>
                                </div>
                                <text class="as-row-value">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 图库 -->
                    <div v-if="activeSection === 'gallery'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="editGalleryDir">
                                <div class="as-row-body">
                                    <text class="as-row-title">图库默认目录</text>
                                    <text class="as-row-sub" lines="1">{{ galleryDir }}</text>
                                </div>
                                <text class="as-row-value">修改</text>
                            </div>
                            <div class="as-row as-row-line" @click="toggleViewerBarAutoHide">
                                <div class="as-row-body">
                                    <text class="as-row-title">工具条自动隐藏</text>
                                    <text class="as-row-sub">无操作后自动隐藏查看器工具条</text>
                                </div>
                                <div class="st-toggle" :style="{ backgroundColor: viewerBarAutoHide ? '#0a84ff' : '#2c2c2e' }">
                                    <div class="st-toggle-thumb" :style="{ transform: viewerBarAutoHide ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                            <div class="as-row as-row-line" @click="cycleViewerBar">
                                <div class="as-row-body">
                                    <text class="as-row-title">自动隐藏时间</text>
                                    <text class="as-row-sub">点击切换隐藏时间或永久隐藏</text>
                                </div>
                                <text class="as-row-value">{{ viewerBarLabel }}</text>
                            </div>
                            <div class="as-row as-row-line" @click="toggleViewerSwipe">
                                <div class="as-row-body">
                                    <text class="as-row-title">滑动切换图片</text>
                                    <text class="as-row-sub">关闭后只能用右侧按钮翻页</text>
                                </div>
                                <div class="st-toggle" :style="{ backgroundColor: viewerSwipe ? '#0a84ff' : '#2c2c2e' }">
                                    <div class="st-toggle-thumb" :style="{ transform: viewerSwipe ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 音乐 -->
                    <div v-if="activeSection === 'music'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="editMusicDownloadDir">
                                <div class="as-row-body">
                                    <text class="as-row-title">下载目录</text>
                                    <text class="as-row-sub" lines="1">{{ musicDownloadDir }}</text>
                                </div>
                                <text class="as-row-value">修改</text>
                            </div>
                            <div class="as-row as-row-line" @click="toggleMusicSource">
                                <div class="as-row-body">
                                    <text class="as-row-title">默认音源</text>
                                    <text class="as-row-sub">开启歌曲海，关闭网易云</text>
                                </div>
                                <div class="st-toggle" :style="{ backgroundColor: musicSource === 'gqh' ? '#0a84ff' : '#2c2c2e' }">
                                    <div class="st-toggle-thumb" :style="{ transform: musicSource === 'gqh' ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 快传 -->
                    <div v-if="activeSection === 'transfer'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="openTransfer">
                                <div class="as-row-body">
                                    <text class="as-row-title">文件快传</text>
                                    <text class="as-row-sub">同网设备上传、下载与管理文件</text>
                                </div>
                                <text class="as-row-value">打开</text>
                            </div>
                            <div class="as-row as-row-line" @click="editTransferRoot">
                                <div class="as-row-body">
                                    <text class="as-row-title">共享目录</text>
                                    <text class="as-row-sub" lines="1">{{ transferRoot }}</text>
                                </div>
                                <text class="as-row-value">修改</text>
                            </div>
                            <div class="as-row as-row-line" @click="editTransferPort">
                                <div class="as-row-body">
                                    <text class="as-row-title">监听端口</text>
                                    <text class="as-row-sub">重启快传服务后生效</text>
                                </div>
                                <text class="as-row-value">{{ transferPort }}</text>
                            </div>
                            <div class="as-row as-row-line" @click="toggleTransferFolder">
                                <div class="as-row-body">
                                    <text class="as-row-title">允许上传文件夹</text>
                                    <text class="as-row-sub">开启后网页端可直接选择整个文件夹上传</text>
                                </div>
                                <div class="st-toggle" :style="{ backgroundColor: transferAllowFolder ? '#0a84ff' : '#2c2c2e' }">
                                    <div class="st-toggle-thumb" :style="{ transform: transferAllowFolder ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- WebUI -->
                    <div v-if="activeSection === 'webui'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="openWebUI">
                                <div class="as-row-body">
                                    <text class="as-row-title">打开 WebUI</text>
                                    <text class="as-row-sub">局域网简化版 Pentool，默认 7890 端口</text>
                                </div>
                                <text class="as-row-value">打开</text>
                            </div>
                            <div class="as-row as-row-line" @click="editWebuiPort">
                                <div class="as-row-body">
                                    <text class="as-row-title">默认端口</text>
                                    <text class="as-row-sub">下次启动 WebUI 时生效</text>
                                </div>
                                <text class="as-row-value">{{ webuiPort }}</text>
                            </div>
                        </div>
                    </div>

                    <!-- 输入 -->
                    <div v-if="activeSection === 'input'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="toggleKeyboard">
                                <div class="as-row-body">
                                    <text class="as-row-title">输入键盘</text>
                                    <text class="as-row-sub">开启自带键盘，关闭系统键盘</text>
                                </div>
                                <div class="st-toggle" :style="{ backgroundColor: keyboardMode === 'builtin' ? '#0a84ff' : '#2c2c2e' }">
                                    <div class="st-toggle-thumb" :style="{ transform: keyboardMode === 'builtin' ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                            <div class="as-row as-row-line" @click="refreshDictStatus">
                                <div class="as-row-body">
                                    <text class="as-row-title">词库状态</text>
                                    <text class="as-row-sub" lines="1">{{ dictStatusText }}</text>
                                </div>
                                <text class="as-row-value">检测</text>
                            </div>
                            <div class="as-row as-row-line" @click="importDict">
                                <div class="as-row-body">
                                    <text class="as-row-title">导入词库</text>
                                    <text class="as-row-sub" lines="1">从文件复制到 {{ dictDir }}</text>
                                </div>
                                <text class="as-row-value">导入</text>
                            </div>
                            <div class="as-row as-row-line" @click="downloadPreset('lite')">
                                <div class="as-row-body">
                                    <text class="as-row-title">下载精简词库</text>
                                    <text class="as-row-sub" lines="1">雾凇拼音 8105 + base · 约 16.7MB</text>
                                </div>
                                <text class="as-row-value">{{ dictDownload.active && dictDownload.presetId === 'lite' ? '下载中' : '下载' }}</text>
                            </div>
                            <div class="as-row as-row-line" @click="downloadPreset('full')">
                                <div class="as-row-body">
                                    <text class="as-row-title">下载完整词库</text>
                                    <text class="as-row-sub" lines="1">万象拼音 jichu + zi + shici · 约 68.2MB</text>
                                </div>
                                <text class="as-row-value">{{ dictDownload.active && dictDownload.presetId === 'full' ? '下载中' : '下载' }}</text>
                            </div>
                            <div v-if="dictDownload.active || dictDownload.message" class="st-dict-progress">
                                <div class="st-dict-track">
                                    <div class="st-dict-fill" :style="{ width: (dictDownload.percent || 0) + '%' }"></div>
                                </div>
                                <text class="st-dict-text" lines="2">{{ dictDownload.message }} · {{ formatDictSize(dictDownload.downloaded) }} / {{ formatDictSize(dictDownload.total) }} ({{ dictDownload.percent }}%)</text>
                            </div>
                        </div>
                        <text class="as-tip">支持 Rime 词库（.dict.yaml，带声调也可）和简单格式（拼音 制表符 词1 词2）。可直接一键下载精简/完整词库（优先镜像源），也可以把词库文件推送到 {{ dictDir }} 目录后点“导入词库”。</text>
                    </div>

                    <!-- 存储 -->
                    <div v-if="activeSection === 'storage'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="clearCache">
                                <div class="as-row-body">
                                    <text class="as-row-title">清理播放缓存</text>
                                    <text class="as-row-sub">删除临时抽帧与旧版缓存</text>
                                </div>
                                <text class="as-row-value">清理</text>
                            </div>
                        </div>
                    </div>

                    <!-- 更新 -->
                    <div v-if="activeSection === 'update'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="openUpdate">
                                <div class="as-row-body">
                                    <text class="as-row-title">Pentool v{{ version }}</text>
                                    <text class="as-row-sub">检查最近 5 个版本并下载 .amr 安装</text>
                                </div>
                                <text class="as-row-value">更新</text>
                            </div>
                        </div>
                        <text class="as-tip">下载走镜像源，安装包保存在 /userdisk/.cheymin/downloads。</text>
                    </div>

                    <!-- 关于 -->
                    <div v-if="activeSection === 'about'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="openAbout">
                                <div class="as-row-body">
                                    <text class="as-row-title">Pentool</text>
                                    <text class="as-row-sub">关于页面、致谢与开源声明</text>
                                </div>
                                <text class="as-row-value">›</text>
                            </div>
                            <div class="as-row as-row-line">
                                <div class="as-row-body">
                                    <text class="as-row-title">当前版本</text>
                                    <text class="as-row-sub">设置只保存在本机，不会上传</text>
                                </div>
                                <text class="as-row-value">v{{ version }}</text>
                            </div>
                        </div>
                    </div>
                </scroller>
            </div>
        </div>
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
