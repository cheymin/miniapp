<template>
    <div>
        <div class="settings-root">
            <div class="sidebar">
                <div class="sidebar-head">
                    <text class="header-title">设置</text>
                    <text class="sidebar-version">v{{ version }}</text>
                    <text class="btn-back" @click="goBack">返回</text>
                </div>

                <div class="search-bar" @click="editSearch">
                    <text class="search-icon">搜</text>
                    <text :class="'search-text' + (searchKeyword ? '' : ' search-placeholder')" lines="1">{{ searchKeyword || '搜索设置项' }}</text>
                    <text v-if="searchKeyword" class="search-clear" @click.stop="clearSearch">清</text>
                </div>

                <scroller class="nav-scroll" scroll-direction="vertical" :show-scrollbar="false">
                    <div class="nav-list">
                        <div v-for="item in filteredNavs" :key="item.id"
                            :class="'nav-item' + (activeSection === item.id ? ' nav-item-active' : '')"
                            @click="selectNav(item.id)">
                            <div class="nav-icon-box">
                                <image class="nav-icon-img" :src="item.icon" :style="{ width: '20px', height: '20px' }" />
                            </div>
                            <div class="nav-item-body">
                                <text class="nav-item-title">{{ item.title }}</text>
                                <text class="nav-item-subtitle" lines="1">{{ item.subtitle }}</text>
                            </div>
                            <text class="arrow">›</text>
                        </div>
                        <text v-if="!filteredNavs.length" class="nav-empty">没有匹配的设置</text>
                    </div>
                </scroller>
            </div>

            <div class="main-panel">
                <div class="main-header">
                    <text class="main-title">{{ currentNav.title }}</text>
                    <text class="main-sub" lines="1">{{ currentNav.subtitle }}</text>
                    <text v-if="activeSection === 'info'" class="main-action" @click="loadDeviceInfo">{{ infoLoading ? '读取中…' : '刷新' }}</text>
                </div>

                <scroller class="main-content" scroll-direction="vertical" :show-scrollbar="true">
                    <!-- 设备信息 -->
                    <div v-if="activeSection === 'info' && matchRow('设备 型号 电量 存储 内存 ip 系统 设备id 状态 信息')" class="section-wrap">
                        <text class="section-title">系统运行状态</text>
                        <div class="section-card info-card">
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
                                    <text class="info-value" lines="1">{{ storageText }}</text>
                                </div>
                                <div class="info-cell">
                                    <text class="info-label">运行内存</text>
                                    <text class="info-value" lines="1">{{ memoryText }}</text>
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

                    <!-- 外观 -->
                    <div v-if="activeSection === 'appearance' && matchRow('外观 桌面 背景 图片 个性化 壁纸')" class="section-wrap">
                        <text class="section-title">桌面与个性化</text>
                        <div class="section-card">
                            <div class="item-row" @click="editDesktopBackground">
                                <div class="icon-box"><image class="icon-img" :src="icons.gallery" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">桌面背景图片</text>
                                    <text class="item-subtitle" lines="1">{{ desktopBackground || '默认 Loli 深色壁纸' }}</text>
                                </div>
                                <text class="item-value">修改</text>
                            </div>
                            <div v-if="desktopBackground" class="item-row item-divided" @click="clearDesktopBackground">
                                <div class="icon-box"><image class="icon-img" :src="icons.settings" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">恢复默认背景</text>
                                    <text class="item-subtitle">清除自定义桌面背景</text>
                                </div>
                                <text class="item-value">清除</text>
                            </div>
                        </div>
                    </div>

                    <!-- 应用锁 -->
                    <div v-if="activeSection === 'security' && matchRow('安全 应用锁 密码 锁定 解锁')" class="section-wrap">
                        <text class="section-title">启动与安全</text>
                        <div class="section-card">
                            <div class="item-row" @click="editPassword">
                                <div class="icon-box"><image class="icon-img" :src="icons.lock" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">应用锁</text>
                                    <text class="item-subtitle">{{ hasPassword ? '已开启，启动时需要密码' : '未设置启动密码' }}</text>
                                </div>
                                <text class="item-value">{{ hasPassword ? '修改' : '设置' }}</text>
                            </div>
                            <div v-if="hasPassword" class="item-row item-divided" @click="clearPassword">
                                <div class="icon-box"><image class="icon-img" :src="icons.lock" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">清除密码</text>
                                    <text class="item-subtitle">关闭应用锁</text>
                                </div>
                                <text class="item-value">清除</text>
                            </div>
                        </div>
                    </div>

                    <!-- AI -->
                    <div v-if="activeSection === 'ai' && matchRow('ai 助手 模型 接口 api 密钥 地址 温度 提示词 存储')" class="section-wrap">
                        <text class="section-title">AI 助手配置</text>
                        <div class="section-card">
                            <div class="item-row" @click="openAiSettings('api')">
                                <div class="icon-box"><image class="icon-img" :src="icons.ai" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">接口配置</text>
                                    <text class="item-subtitle">API 密钥与基础 URL</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="item-row item-divided" @click="openAiSettings('model')">
                                <div class="icon-box"><image class="icon-img" :src="icons.browser" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">模型选择</text>
                                    <text class="item-subtitle">当前模型与可用模型列表</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="item-row item-divided" @click="openAiSettings('params')">
                                <div class="icon-box"><image class="icon-img" :src="icons.settings" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">生成参数</text>
                                    <text class="item-subtitle">温度、Top-P 与最大长度</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="item-row item-divided" @click="openAiSettings('prompt')">
                                <div class="icon-box"><image class="icon-img" :src="icons.file" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">系统提示词</text>
                                    <text class="item-subtitle">助手角色与回答规则</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="item-row item-divided" @click="openAiSettings('storage')">
                                <div class="icon-box"><image class="icon-img" :src="icons.storage" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">对话存储</text>
                                    <text class="item-subtitle">JSON 文件目录与旧库迁移</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 图库 -->
                    <div v-if="activeSection === 'gallery' && matchRow('图库 图片 目录 查看器 工具条 滑动 切换')" class="section-wrap">
                        <text class="section-title">图库与图片</text>
                        <div class="section-card">
                            <div class="item-row" @click="editGalleryDir">
                                <div class="icon-box"><image class="icon-img" :src="icons.gallery" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">图库默认目录</text>
                                    <text class="item-subtitle" lines="1">{{ galleryDir }}</text>
                                </div>
                                <text class="item-value">修改</text>
                            </div>
                            <div class="item-row item-divided" @click="cycleViewerBar">
                                <div class="icon-box"><image class="icon-img" :src="icons.settings" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">查看器工具条</text>
                                    <text class="item-subtitle">无操作后自动隐藏</text>
                                </div>
                                <text class="item-value">{{ viewerBarLabel }}</text>
                                <text class="arrow">›</text>
                            </div>
                            <div class="item-row item-divided" @click="toggleViewerSwipe">
                                <div class="icon-box"><image class="icon-img" :src="icons.browser" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">滑动切换图片</text>
                                    <text class="item-subtitle">关闭后只能用右侧按钮翻页</text>
                                </div>
                                <div :class="'toggle' + (viewerSwipe ? ' toggle-on' : '')">
                                    <div class="toggle-thumb"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 音乐 -->
                    <div v-if="activeSection === 'music' && matchRow('音乐 下载 目录 音源 网易云 歌曲海')" class="section-wrap">
                        <text class="section-title">音乐下载</text>
                        <div class="section-card">
                            <div class="item-row" @click="editMusicDownloadDir">
                                <div class="icon-box"><image class="icon-img" :src="icons.music" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">下载目录</text>
                                    <text class="item-subtitle" lines="1">{{ musicDownloadDir }}</text>
                                </div>
                                <text class="item-value">修改</text>
                            </div>
                            <div class="item-row item-divided" @click="toggleMusicSource">
                                <div class="icon-box"><image class="icon-img" :src="icons.music" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">默认音源</text>
                                    <text class="item-subtitle">点击切换网易云 / 歌曲海</text>
                                </div>
                                <text class="item-value">{{ musicSourceLabel }}</text>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 快传 -->
                    <div v-if="activeSection === 'transfer' && matchRow('快传 局域网 共享 目录 端口 网页')" class="section-wrap">
                        <text class="section-title">局域网快传</text>
                        <div class="section-card">
                            <div class="item-row" @click="openTransfer">
                                <div class="icon-box"><image class="icon-img" :src="icons.transfer" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">局域网快传 / 网页设置</text>
                                    <text class="item-subtitle">同网设备上传下载，网页里改 API Key</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="item-row item-divided" @click="editTransferRoot">
                                <div class="icon-box"><image class="icon-img" :src="icons.file" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">共享目录</text>
                                    <text class="item-subtitle" lines="1">{{ transferRoot }}</text>
                                </div>
                                <text class="item-value">修改</text>
                            </div>
                            <div class="item-row item-divided" @click="editTransferPort">
                                <div class="icon-box"><image class="icon-img" :src="icons.settings" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">监听端口</text>
                                    <text class="item-subtitle">重启快传服务后生效</text>
                                </div>
                                <text class="item-value">{{ transferPort }}</text>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 输入 -->
                    <div v-if="activeSection === 'input' && matchRow('输入 键盘 系统 自带 拼音')" class="section-wrap">
                        <text class="section-title">输入法</text>
                        <div class="section-card">
                            <div class="item-row" @click="toggleKeyboard">
                                <div class="icon-box"><image class="icon-img" :src="icons.keyboard" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">输入键盘</text>
                                    <text class="item-subtitle">系统键盘与自带键盘切换</text>
                                </div>
                                <text class="item-value">{{ keyboardLabel }}</text>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 存储 -->
                    <div v-if="activeSection === 'storage' && matchRow('存储 清理 缓存 空间')" class="section-wrap">
                        <text class="section-title">存储空间</text>
                        <div class="section-card">
                            <div class="item-row" @click="clearCache">
                                <div class="icon-box"><image class="icon-img" :src="icons.storage" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">清理播放缓存</text>
                                    <text class="item-subtitle">删除临时抽帧与旧版缓存</text>
                                </div>
                                <text class="item-value">清理</text>
                            </div>
                        </div>
                    </div>

                    <!-- 更新 -->
                    <div v-if="activeSection === 'update' && matchRow('更新 版本 软件 检查 安装包 github')" class="section-wrap">
                        <text class="section-title">软件版本</text>
                        <div class="update-brand">
                            <text class="app-brand">Pentool</text>
                            <text class="app-version">当前版本 v{{ version }}</text>
                            <text class="update-status">从 GitHub Release 获取安装包</text>
                        </div>
                        <div class="section-card">
                            <div class="item-row" @click="openUpdate">
                                <div class="icon-box"><image class="icon-img" :src="icons.update" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">检查更新</text>
                                    <text class="item-subtitle">下载 .amr 并调用系统安装</text>
                                </div>
                                <text class="item-value">打开</text>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 关于 -->
                    <div v-if="activeSection === 'about' && matchRow('关于 版本 致谢 开源 pentool')" class="section-wrap">
                        <text class="section-title">关于</text>
                        <div class="section-card">
                            <div class="item-row" @click="openAbout">
                                <div class="icon-box"><image class="icon-img" :src="icons.about" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">Pentool</text>
                                    <text class="item-subtitle">关于页面、致谢与开源声明</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="item-row item-divided">
                                <div class="icon-box"><image class="icon-img" :src="icons.about" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="item-body">
                                    <text class="item-title">当前版本</text>
                                    <text class="item-subtitle">设置只保存在本机，不会上传</text>
                                </div>
                                <text class="item-value">v{{ version }}</text>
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
