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
        <div class="container iv">
            <div class="iv-stage" @touchstart="onTouchStart" @touchmove="onTouchMove" @touchend="onTouchEnd"
                @touchcancel="onTouchEnd">
                <div class="iv-top">
                    <text class="iv-back" @click="goBack">‹ 返回</text>
                    <text class="iv-name">{{ images.length ? (index + 1) + ' / ' + images.length : '—' }} · {{ currentName }}</text>
                    <text class="iv-zoom">{{ zoomPercent }}%</text>
                </div>

                <div class="iv-canvas">
                    <image v-if="currentUrl" :key="currentUrl" class="iv-image" :src="currentUrl"
                        :style="imageStyle" resize="contain" @load="onImageLoad" @error="onImageError" />
                    <text v-if="spinner && !imageError" class="iv-loading">加载中…</text>
                    <text v-if="imageError" class="iv-error">图片解码失败{{ '\n' }}{{ current }}</text>
                    <text v-if="!currentUrl && !scanning" class="iv-empty">没有图片</text>
                </div>

                <!-- 预加载相邻图片，翻页时不再等解码 -->
                <image v-if="prevUrl" class="iv-preload" :src="prevUrl" />
                <image v-if="nextUrl" class="iv-preload" :src="nextUrl" />

                <text class="iv-tip">{{ scale > 1 ? '拖动查看细节' : '左右滑动切换 · 右侧按钮缩放' }}</text>
            </div>

            <div class="iv-controls">
                <text :class="'iv-btn' + (scale >= 4 ? ' iv-btn-off' : '')" @click="zoomIn">＋</text>
                <text class="iv-btn" @click="resetZoom">1:1</text>
                <text :class="'iv-btn' + (scale <= 1 ? ' iv-btn-off' : '')" @click="zoomOut">－</text>
                <text :class="'iv-btn iv-btn-nav' + (index <= 0 ? ' iv-btn-off' : '')" @click="prev">↑</text>
                <text :class="'iv-btn iv-btn-nav' + (index >= images.length - 1 ? ' iv-btn-off' : '')" @click="next">↓</text>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('imageView.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import imageView from './imageView';
export default {
    ...imageView,
    components: {
        ToastMessage
    }
}
</script>
