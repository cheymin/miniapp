<!--
    Copyright (C) 2025 Langning Chen

    This file is part of miniapp.

    miniapp is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    miniapp is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with miniapp.  If not, see <https://www.gnu.org/licenses/>.
-->

<template>
    <div>
        <scroller class="container settings" scroll-direction="vertical" :show-scrollbar="true">
            <div class="group">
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

            <div class="group">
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

            <div class="group">
                <text class="group-title">图库与图片</text>
                <div class="card">
                    <div class="row" @click="editGalleryDir">
                        <div class="row-icon icon-gallery"><text class="row-icon-text">图</text></div>
                        <div class="row-main">
                            <text class="row-title">图库默认目录</text>
                            <text class="row-desc">{{ galleryDir }}</text>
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

            <div class="group">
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
                            <text class="row-desc">{{ transferRoot }}</text>
                        </div>
                        <text class="row-action">修改</text>
                    </div>
                </div>
            </div>

            <div class="group">
                <text class="group-title">音乐</text>
                <div class="card">
                    <div class="row" @click="editMusicDownloadDir">
                        <div class="row-icon icon-music"><text class="row-icon-text">音</text></div>
                        <div class="row-main">
                            <text class="row-title">下载目录</text>
                            <text class="row-desc">{{ musicDownloadDir }}</text>
                        </div>
                        <text class="row-action">修改</text>
                    </div>
                </div>
            </div>

            <div class="group">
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

            <div class="group">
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

            <div class="group">
                <text class="group-title">关于</text>
                <div class="card">
                    <div class="row" @click="openAbout">
                        <div class="row-icon icon-info"><text class="row-icon-text">版</text></div>
                        <div class="row-main">
                            <text class="row-title">Pentool</text>
                            <text class="row-desc">版本 v{{ version }}</text>
                        </div>
                        <text class="row-action">查看</text>
                    </div>
                </div>
            </div>

            <text class="footer-hint">设置只保存在本机，不会上传。</text>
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
