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
        <div class="container gallery">
            <div class="gallery-head">
                <text class="gallery-back" @click="goBack">返回</text>
                <div class="gallery-path" @click="editPath">
                    <text class="gallery-path-text">{{ root }}</text>
                </div>
                <text v-if="pickFor === 'desktopBackground'" class="gallery-count">选一张图片设为桌面背景</text>
                <text v-else class="gallery-count">{{ progressText }}</text>
                <text class="gallery-refresh" @click="scan">刷新</text>
            </div>

            <scroller class="gallery-scroll" scroll-direction="vertical" :show-scrollbar="true">
                <div class="gallery-grid">
                    <div v-for="(item, index) in visibleImages" :key="item.path" class="gallery-cell"
                        :style="cellStyle" @click="openImage(index)">
                        <image class="gallery-thumb" :src="item.url" :style="thumbStyle" resize="cover" />
                        <text class="gallery-name" :style="nameStyle">{{ shortName(item.name) }}</text>
                    </div>
                </div>
                <div v-if="images.length && visibleCount < images.length" class="gallery-more">
                    <text class="gallery-more-text">正在加载 {{ visibleCount }} / {{ images.length }}</text>
                </div>
                <text v-if="!loading && !images.length" class="gallery-empty">没有找到图片，点击路径换一个目录</text>
            </scroller>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('gallery.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import gallery from './gallery';
export default {
    ...gallery,
    components: {
        ToastMessage
    }
}
</script>
