<template>
    <div>
        <div class="root">
            <scroller class="sidebar" show-scrollbar="false" over-scroll="60" over-fling="60">
                <div class="sidebar-content">
                    <div class="sidebar-head">
                        <text class="header-title">设置</text>
                        <text class="btn-back" @click="goBack">返回</text>
                    </div>

                    <div class="search-bar" @click="editSearch">
                        <image class="search-icon" :src="icons.search" resize="contain"></image>
                        <text class="search-text" lines="1">{{ searchKeyword || '搜索软件设置项' }}</text>
                        <text v-if="searchKeyword" class="search-clear" @click.stop="clearSearch">清除</text>
                    </div>

                    <div class="card">
                        <div v-for="(item, i) in filteredNavs" :key="item.id">
                            <div class="item" @click="selectNav(item.id)" :style="{ backgroundColor: activeSection === item.id ? '#4f378b' : 'transparent' }">
                                <div class="icon-box" :style="{ backgroundColor: bgFor(item.id) }">
                                    <image class="icon-img" :src="item.icon" resize="contain"></image>
                                </div>
                                <div class="item-body">
                                    <text class="item-title">{{ item.title }}</text>
                                    <text class="item-subtitle" v-if="item.subtitle">{{ item.subtitle }}</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider" v-if="i < filteredNavs.length - 1"></div>
                        </div>
                        <text v-if="!filteredNavs.length" class="nav-empty">没有匹配的设置</text>
                    </div>
                </div>
            </scroller>

            <scroller class="main-panel" show-scrollbar="false" over-scroll="60" over-fling="60">
                <div class="main-content">
                    <!-- 设备信息 -->
                    <div v-if="activeSection === 'info' && matchRow('设备 型号 电量 存储 内存 ip 系统 设备id 状态 信息')" class="page">
                        <text class="section-title">系统运行状态</text>
                        <div class="card">
                            <div class="info-grid">
                                <div class="info-cell">
                                    <text class="info-label">设备型号</text>
                                    <text class="info-value" lines="1">{{ device.model || '--' }}</text>
                                </div>
                                <div class="info-cell">
                                    <text class="info-label">当前电量</text>
                                    <text class="info-value">{{ batteryText }}</text>
                                </div>
                                <div class="info-cell">
                                    <text class="info-label">存储空间</text>
                                    <text class="info-value" lines="1">{{ storageText }}</text>
                                </div>
                                <div class="info-cell">
                                    <text class="info-label">运行内存</text>
                                    <text class="info-value" lines="1">{{ memoryText }}</text>
                                </div>
                                <div class="info-cell">
                                    <text class="info-label">IP 地址</text>
                                    <text class="info-value" lines="1">{{ device.ip || '--' }}</text>
                                </div>
                                <div class="info-cell">
                                    <text class="info-label">系统版本</text>
                                    <text class="info-value" lines="1">{{ device.system || '--' }}</text>
                                </div>
                                <div class="info-cell" style="width: 100%">
                                    <text class="info-label">设备 ID</text>
                                    <text class="info-value" lines="1">{{ device.deviceId || '--' }}</text>
                                </div>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="loadDeviceInfo">
                                <div class="item-body">
                                    <text class="item-title">刷新设备状态</text>
                                    <text class="item-subtitle">{{ infoLoading ? '读取中…' : '重新读取电量、存储与内存' }}</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 外观 -->
                    <div v-if="activeSection === 'appearance' && matchRow('外观 桌面 背景 图片 个性化 壁纸')" class="page">
                        <text class="section-title">个性化</text>
                        <div class="card">
                            <div class="item" @click="editDesktopBackground">
                                <div class="icon-box" :style="{ backgroundColor: '#ff9500' }"><image class="icon-img" :src="icons.gallery" /></div>
                                <div class="item-body">
                                    <text class="item-title">桌面背景图片</text>
                                    <text class="item-subtitle" lines="1">{{ desktopBackground || '默认 Loli 深色壁纸' }}</text>
                                </div>
                                <text class="item-value">修改</text>
                                <text class="arrow">›</text>
                            </div>
                            <div v-if="desktopBackground" class="divider"></div>
                            <div v-if="desktopBackground" class="item" @click="clearDesktopBackground">
                                <div class="icon-box" :style="{ backgroundColor: '#4f378b' }"><image class="icon-img" :src="icons.settings" /></div>
                                <div class="item-body">
                                    <text class="item-title">恢复默认背景</text>
                                    <text class="item-subtitle">清除自定义桌面背景</text>
                                </div>
                                <text class="item-value">清除</text>
                            </div>
                        </div>
                    </div>

                    <!-- 应用锁 -->
                    <div v-if="activeSection === 'security' && matchRow('安全 应用锁 密码 锁定 解锁')" class="page">
                        <text class="section-title">启动与安全</text>
                        <div class="card">
                            <div class="item" @click="editPassword">
                                <div class="icon-box" :style="{ backgroundColor: '#e0554d' }"><image class="icon-img" :src="icons.lock" /></div>
                                <div class="item-body">
                                    <text class="item-title">应用锁</text>
                                    <text class="item-subtitle">{{ hasPassword ? '已开启，启动时需要密码' : '未设置启动密码' }}</text>
                                </div>
                                <div class="toggle" :style="{ backgroundColor: hasPassword ? '#7c3aed' : '#232428' }" @click.stop="togglePasswordLock">
                                    <div class="toggle-thumb" :style="{ transform: hasPassword ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                            <div v-if="hasPassword" class="divider"></div>
                            <div v-if="hasPassword" class="item" @click="clearPassword">
                                <div class="icon-box" :style="{ backgroundColor: '#232428' }"><image class="icon-img" :src="icons.lock" /></div>
                                <div class="item-body">
                                    <text class="item-title">清除密码</text>
                                    <text class="item-subtitle">关闭应用锁</text>
                                </div>
                                <text class="item-value">清除</text>
                            </div>
                        </div>
                    </div>

                    <!-- AI -->
                    <div v-if="activeSection === 'ai' && matchRow('ai 助手 模型 接口 api 密钥 地址 温度 提示词 存储')" class="page">
                        <text class="section-title">AI 助手配置</text>
                        <div class="card">
                            <div class="item" @click="openAiSettings('api')">
                                <div class="icon-box" :style="{ backgroundColor: '#1677ff' }"><image class="icon-img" :src="icons.ai" /></div>
                                <div class="item-body">
                                    <text class="item-title">接口配置</text>
                                    <text class="item-subtitle">API 密钥与基础 URL</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="openAiSettings('model')">
                                <div class="icon-box" :style="{ backgroundColor: '#7c3aed' }"><image class="icon-img" :src="icons.browser" /></div>
                                <div class="item-body">
                                    <text class="item-title">模型选择</text>
                                    <text class="item-subtitle">当前模型与可用模型列表</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="openAiSettings('params')">
                                <div class="icon-box" :style="{ backgroundColor: '#34c759' }"><image class="icon-img" :src="icons.settings" /></div>
                                <div class="item-body">
                                    <text class="item-title">生成参数</text>
                                    <text class="item-subtitle">温度、Top-P 与最大长度</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="openAiSettings('prompt')">
                                <div class="icon-box" :style="{ backgroundColor: '#ff9500' }"><image class="icon-img" :src="icons.file" /></div>
                                <div class="item-body">
                                    <text class="item-title">系统提示词</text>
                                    <text class="item-subtitle">助手角色与回答规则</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="openAiSettings('storage')">
                                <div class="icon-box" :style="{ backgroundColor: '#ff2d55' }"><image class="icon-img" :src="icons.storage" /></div>
                                <div class="item-body">
                                    <text class="item-title">对话存储</text>
                                    <text class="item-subtitle">JSON 文件目录与旧库迁移</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 图库 -->
                    <div v-if="activeSection === 'gallery' && matchRow('图库 图片 目录 查看器 工具条 滑动 切换')" class="page">
                        <text class="section-title">图库与图片</text>
                        <div class="card">
                            <div class="item" @click="editGalleryDir">
                                <div class="icon-box" :style="{ backgroundColor: '#ff9500' }"><image class="icon-img" :src="icons.gallery" /></div>
                                <div class="item-body">
                                    <text class="item-title">图库默认目录</text>
                                    <text class="item-subtitle" lines="1">{{ galleryDir }}</text>
                                </div>
                                <text class="item-value">修改</text>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="toggleViewerBarAutoHide">
                                <div class="icon-box" :style="{ backgroundColor: '#5856d6' }"><image class="icon-img" :src="icons.settings" /></div>
                                <div class="item-body">
                                    <text class="item-title">工具条自动隐藏</text>
                                    <text class="item-subtitle">无操作后自动隐藏查看器工具条</text>
                                </div>
                                <div class="toggle" :style="{ backgroundColor: viewerBarAutoHide ? '#7c3aed' : '#232428' }">
                                    <div class="toggle-thumb" :style="{ transform: viewerBarAutoHide ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="cycleViewerBar">
                                <div class="icon-box" :style="{ backgroundColor: '#5856d6' }"><image class="icon-img" :src="icons.settings" /></div>
                                <div class="item-body">
                                    <text class="item-title">自动隐藏时间</text>
                                    <text class="item-subtitle">点击切换隐藏时间或永久隐藏</text>
                                </div>
                                <text class="item-value">{{ viewerBarLabel }}</text>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="toggleViewerSwipe">
                                <div class="icon-box" :style="{ backgroundColor: '#34c759' }"><image class="icon-img" :src="icons.browser" /></div>
                                <div class="item-body">
                                    <text class="item-title">滑动切换图片</text>
                                    <text class="item-subtitle">关闭后只能用右侧按钮翻页</text>
                                </div>
                                <div class="toggle" :style="{ backgroundColor: viewerSwipe ? '#7c3aed' : '#232428' }">
                                    <div class="toggle-thumb" :style="{ transform: viewerSwipe ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 音乐 -->
                    <div v-if="activeSection === 'music' && matchRow('音乐 下载 目录 音源 网易云 歌曲海')" class="page">
                        <text class="section-title">音乐下载</text>
                        <div class="card">
                            <div class="item" @click="editMusicDownloadDir">
                                <div class="icon-box" :style="{ backgroundColor: '#e0554d' }"><image class="icon-img" :src="icons.music" /></div>
                                <div class="item-body">
                                    <text class="item-title">下载目录</text>
                                    <text class="item-subtitle" lines="1">{{ musicDownloadDir }}</text>
                                </div>
                                <text class="item-value">修改</text>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="toggleMusicSource">
                                <div class="icon-box" :style="{ backgroundColor: '#ff6b00' }"><image class="icon-img" :src="icons.music" /></div>
                                <div class="item-body">
                                    <text class="item-title">默认音源</text>
                                    <text class="item-subtitle">开启歌曲海，关闭网易云</text>
                                </div>
                                <div class="toggle" :style="{ backgroundColor: musicSource === 'gqh' ? '#7c3aed' : '#232428' }">
                                    <div class="toggle-thumb" :style="{ transform: musicSource === 'gqh' ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 快传 -->
                    <div v-if="activeSection === 'transfer' && matchRow('快传 局域网 共享 目录 端口 网页')" class="page">
                        <text class="section-title">局域网快传</text>
                        <div class="card">
                            <div class="item" @click="openTransfer">
                                <div class="icon-box" :style="{ backgroundColor: '#1677ff' }"><image class="icon-img" :src="icons.transfer" /></div>
                                <div class="item-body">
                                    <text class="item-title">文件快传</text>
                                    <text class="item-subtitle">同网设备上传、下载与管理文件</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="editTransferRoot">
                                <div class="icon-box" :style="{ backgroundColor: '#34c759' }"><image class="icon-img" :src="icons.file" /></div>
                                <div class="item-body">
                                    <text class="item-title">共享目录</text>
                                    <text class="item-subtitle" lines="1">{{ transferRoot }}</text>
                                </div>
                                <text class="item-value">修改</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="editTransferPort">
                                <div class="icon-box" :style="{ backgroundColor: '#7c3aed' }"><image class="icon-img" :src="icons.settings" /></div>
                                <div class="item-body">
                                    <text class="item-title">监听端口</text>
                                    <text class="item-subtitle">重启快传服务后生效</text>
                                </div>
                                <text class="item-value">{{ transferPort }}</text>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- WebUI -->
                    <div v-if="activeSection === 'webui' && matchRow('webui 网页 局域网 7890 ai')" class="page">
                        <text class="section-title">WebUI</text>
                        <div class="card">
                            <div class="item" @click="openWebUI">
                                <div class="icon-box" :style="{ backgroundColor: '#1677ff' }"><image class="icon-img" :src="icons.browser" /></div>
                                <div class="item-body">
                                    <text class="item-title">打开 WebUI</text>
                                    <text class="item-subtitle">局域网简化版 Pentool，默认 7890 端口</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item" @click="editWebuiPort">
                                <div class="icon-box" :style="{ backgroundColor: '#7c3aed' }"><image class="icon-img" :src="icons.settings" /></div>
                                <div class="item-body">
                                    <text class="item-title">默认端口</text>
                                    <text class="item-subtitle">下次启动 WebUI 时生效</text>
                                </div>
                                <text class="item-value">{{ webuiPort }}</text>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 输入 -->
                    <div v-if="activeSection === 'input' && matchRow('输入 键盘 系统 自带 拼音')" class="page">
                        <text class="section-title">输入法</text>
                        <div class="card">
                            <div class="item" @click="toggleKeyboard">
                                <div class="icon-box" :style="{ backgroundColor: '#5856d6' }"><image class="icon-img" :src="icons.keyboard" /></div>
                                <div class="item-body">
                                    <text class="item-title">输入键盘</text>
                                    <text class="item-subtitle">开启自带键盘，关闭系统键盘</text>
                                </div>
                                <div class="toggle" :style="{ backgroundColor: keyboardMode === 'builtin' ? '#7c3aed' : '#232428' }">
                                    <div class="toggle-thumb" :style="{ transform: keyboardMode === 'builtin' ? 'translateX(13px)' : 'translateX(0px)' }"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 存储 -->
                    <div v-if="activeSection === 'storage' && matchRow('存储 清理 缓存 空间')" class="page">
                        <text class="section-title">存储空间</text>
                        <div class="card">
                            <div class="item" @click="clearCache">
                                <div class="icon-box" :style="{ backgroundColor: '#ff2d55' }"><image class="icon-img" :src="icons.storage" /></div>
                                <div class="item-body">
                                    <text class="item-title">清理播放缓存</text>
                                    <text class="item-subtitle">删除临时抽帧与旧版缓存</text>
                                </div>
                                <text class="item-value">清理</text>
                            </div>
                        </div>
                    </div>

                    <!-- 更新 -->
                    <div v-if="activeSection === 'update' && matchRow('更新 版本 软件 检查 安装包 github')" class="page">
                        <div class="update-header">
                            <text class="app-brand">Pentool</text>
                            <text class="app-version">当前版本：v{{ version }}</text>
                            <div class="update-btn" @click="openUpdate">
                                <text class="update-btn-txt">打开更新页面</text>
                            </div>
                        </div>
                        <text class="section-title">更新说明</text>
                        <div class="card">
                            <div class="item" @click="openUpdate">
                                <div class="icon-box" :style="{ backgroundColor: '#ff9500' }"><image class="icon-img" :src="icons.update" /></div>
                                <div class="item-body">
                                    <text class="item-title">软件更新</text>
                                    <text class="item-subtitle">检查最近 5 个版本并下载 .amr 安装</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                        </div>
                    </div>

                    <!-- 关于 -->
                    <div v-if="activeSection === 'about' && matchRow('关于 版本 致谢 开源 pentool')" class="page">
                        <text class="section-title">关于</text>
                        <div class="card">
                            <div class="item" @click="openAbout">
                                <div class="icon-box" :style="{ backgroundColor: '#5856d6' }"><image class="icon-img" :src="icons.about" /></div>
                                <div class="item-body">
                                    <text class="item-title">Pentool</text>
                                    <text class="item-subtitle">关于页面、致谢与开源声明</text>
                                </div>
                                <text class="arrow">›</text>
                            </div>
                            <div class="divider"></div>
                            <div class="item">
                                <div class="icon-box" :style="{ backgroundColor: '#4f378b' }"><image class="icon-img" :src="icons.about" /></div>
                                <div class="item-body">
                                    <text class="item-title">当前版本</text>
                                    <text class="item-subtitle">设置只保存在本机，不会上传</text>
                                </div>
                                <text class="item-value">v{{ version }}</text>
                            </div>
                        </div>
                    </div>
                </div>
            </scroller>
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
