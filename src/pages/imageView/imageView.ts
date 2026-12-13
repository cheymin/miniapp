// Copyright (C) 2025 Langning Chen
//
// This file is part of miniapp.
//
// miniapp is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// miniapp is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with miniapp.  If not, see <https://www.gnu.org/licenses/>.

import { defineComponent } from 'vue';
import { showError } from '../../components/ToastMessage';
import { list, statPath, parentPath, baseName } from '../../utils/nativeShell';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { getCachedScreenSize, getScreenSize } from '../../utils/device';
import { loadSettings } from '../../utils/settingsStore';

export type imageViewOptions = {
    path?: string;
    index?: number;
};

const IMAGE_PATTERN = /\.(jpe?g|png|webp|bmp|gif)$/i;
const MAX_IMAGES = 500;
// 不设常规上限：最大 100 倍，最小 0.05 倍（缩略查看）
const MAX_SCALE = 100;
const MIN_SCALE = 0.05;
const SCALE_FACTOR = 1.25;
const SWIPE_THRESHOLD = 36;
const TAP_THRESHOLD = 8;
const CONTROLS_WIDTH = 46;

const imageView = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<imageViewOptions>,
            path: '',
            images: [] as string[],
            index: 0,
            scanning: false,

            screenWidth: getCachedScreenSize().width,
            screenHeight: getCachedScreenSize().height,

            scale: 1,
            offsetX: 0,
            offsetY: 0,
            imageLoaded: false,
            imageError: false,
            spinner: false,
            spinnerTimer: null as number | null,

            dragging: false,
            dragStartX: 0,
            dragStartY: 0,
            dragOriginX: 0,
            dragOriginY: 0,
            dragDeltaX: 0,
            dragDeltaY: 0,

            barVisible: true,
            barHideMs: 2000,
            swipeEnabled: true,
            barTimer: null as number | null,
            settingsReady: false,
        };
    },

    computed: {
        current(): string {
            return this.images[this.index] || '';
        },
        currentUrl(): string {
            return this.current ? normalizeImageUrl(this.current) : '';
        },
        prevUrl(): string {
            const path = this.images[this.index - 1];
            return path ? normalizeImageUrl(path) : '';
        },
        nextUrl(): string {
            const path = this.images[this.index + 1];
            return path ? normalizeImageUrl(path) : '';
        },
        currentName(): string {
            return this.current ? baseName(this.current) : '';
        },
        zoomPercent(): number {
            return Math.round(this.scale * 100);
        },
        stageWidth(): number {
            return Math.max(120, this.screenWidth - CONTROLS_WIDTH);
        },
        stageHeight(): number {
            return this.screenHeight;
        },

        // 关键修复：不用 position:absolute + 负偏移，改为正常流里的
        // 明确宽高 + transform。Falcon 的 <image> 只设属性、没有样式宽高时
        // 在部分固件上会退化成 0x0，看起来就是“图片不显示”。
        imageStyle(): any {
            return {
                width: `${this.stageWidth}px`,
                height: `${this.stageHeight}px`,
                transform: `translate(${Math.round(this.offsetX)}px, ${Math.round(this.offsetY)}px) scale(${this.scale})`,
            };
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as imageViewOptions;
        this.path = (options.path || '/userdisk').trim() || '/userdisk';
        getScreenSize().then((size) => {
            this.screenWidth = size.width;
            this.screenHeight = size.height;
        }).catch(() => undefined);
        this.scan(options.index || 0);
        this.applySettings();
    },

    unmounted() {
        if (this.spinnerTimer !== null) {
            clearTimeout(this.spinnerTimer);
            this.spinnerTimer = null;
        }
        if (this.barTimer !== null) {
            clearTimeout(this.barTimer);
            this.barTimer = null;
        }
    },

    methods: {
        async applySettings() {
            const settings = await loadSettings();
            this.barHideMs = settings.viewerBarHideMs;
            this.swipeEnabled = settings.viewerSwipe;
            this.settingsReady = true;
            // 永久隐藏（0）时直接收起，点按画面仍可临时唤出
            this.barVisible = this.barHideMs !== 0;
            this.scheduleBarHide();
            this.$forceUpdate();
        },

        scheduleBarHide() {
            if (this.barTimer !== null) {
                clearTimeout(this.barTimer);
                this.barTimer = null;
            }
            // 永久隐藏：不自动出现，也不自动收起；点一下画面仍可临时唤出
            if (this.barHideMs <= 0) { return; }
            if (!this.barVisible) { return; }
            this.barTimer = setTimeout(() => {
                this.barTimer = null;
                if (this.dragging) {
                    this.scheduleBarHide();
                    return;
                }
                this.barVisible = false;
                this.$forceUpdate();
            }, this.barHideMs) as unknown as number;
        },

        revealBar() {
            this.barVisible = true;
            this.scheduleBarHide();
            this.$forceUpdate();
        },

        toggleBar() {
            if (this.barVisible) {
                this.barVisible = false;
                if (this.barTimer !== null) {
                    clearTimeout(this.barTimer);
                    this.barTimer = null;
                }
            } else {
                this.barVisible = true;
                this.scheduleBarHide();
            }
            this.$forceUpdate();
        },

        maxOffsetX(): number {
            return Math.max(0, (this.stageWidth * (this.scale - 1)) / 2);
        },
        maxOffsetY(): number {
            return Math.max(0, (this.stageHeight * (this.scale - 1)) / 2);
        },

        resetView() {
            this.scale = 1;
            this.offsetX = 0;
            this.offsetY = 0;
            this.dragDeltaX = 0;
            this.dragDeltaY = 0;
        },

        resetImageState() {
            this.imageLoaded = false;
            this.imageError = false;
            this.resetView();
            this.startSpinnerWatch();
            this.$forceUpdate();
        },

        // 个别固件不会派发 image 的 load 事件，用定时器兜底隐藏“加载中”
        startSpinnerWatch() {
            if (this.spinnerTimer !== null) {
                clearTimeout(this.spinnerTimer);
                this.spinnerTimer = null;
            }
            this.spinner = true;
            this.spinnerTimer = setTimeout(() => {
                this.spinnerTimer = null;
                this.spinner = false;
                this.$forceUpdate();
            }, 900) as unknown as number;
        },

        async collectImages(dir: string, depth: number, result: string[]) {
            if (depth < 0 || result.length >= MAX_IMAGES) { return; }
            let entries;
            try {
                entries = await list(dir);
            } catch {
                return;
            }
            for (const entry of entries) {
                if (result.length >= MAX_IMAGES) { return; }
                if (entry.dir) {
                    if (entry.name.charAt(0) === '.') { continue; }
                    await this.collectImages(entry.path, depth - 1, result);
                } else if (IMAGE_PATTERN.test(entry.name)) {
                    result.push(entry.path);
                }
            }
        },

        async scan(initialIndex: number) {
            const path = this.path.trim();
            if (!path) {
                showError('请先选择图片');
                return;
            }

            this.scanning = true;
            this.images = [];
            this.index = 0;
            this.resetImageState();

            try {
                const info = await statPath(path);
                if (!info) {
                    showError('路径不存在或无法读取');
                    return;
                }

                const files: string[] = [];
                if (info.dir) {
                    await this.collectImages(path, 2, files);
                    files.sort();
                    if (!files.length) {
                        showError('该目录下没有找到图片');
                        return;
                    }
                    this.images = files;
                    this.index = Math.min(Math.max(initialIndex, 0), files.length - 1);
                } else if (IMAGE_PATTERN.test(info.name)) {
                    await this.collectImages(parentPath(path), 0, files);
                    files.sort();
                    this.images = files;
                    const found = files.indexOf(path);
                    this.index = found >= 0 ? found : 0;
                } else {
                    showError('该文件不是图片');
                    return;
                }

                this.resetImageState();
            } catch (e) {
                showError(e as string || '扫描失败');
            } finally {
                this.scanning = false;
                this.$forceUpdate();
            }
        },

        onImageLoad() {
            this.imageLoaded = true;
            this.imageError = false;
            this.spinner = false;
            if (this.spinnerTimer !== null) {
                clearTimeout(this.spinnerTimer);
                this.spinnerTimer = null;
            }
            this.$forceUpdate();
        },

        onImageError() {
            this.imageError = true;
            this.imageLoaded = false;
            this.spinner = false;
            this.$forceUpdate();
        },

        dismissBar() {
            if (!this.barVisible) { return; }
            this.barVisible = false;
            if (this.barTimer !== null) {
                clearTimeout(this.barTimer);
                this.barTimer = null;
            }
            this.$forceUpdate();
        },

        prev() {
            if (this.index <= 0) { return; }
            this.index -= 1;
            this.resetImageState();
            this.dismissBar();
        },

        next() {
            if (this.index >= this.images.length - 1) { return; }
            this.index += 1;
            this.resetImageState();
            this.dismissBar();
        },

        zoomIn() {
            if (this.scale >= MAX_SCALE) { return; }
            this.scale = Math.min(MAX_SCALE, this.scale * SCALE_FACTOR);
            this.clampOffsets();
            this.dismissBar();
            this.$forceUpdate();
        },

        zoomOut() {
            if (this.scale <= MIN_SCALE) { return; }
            this.scale = Math.max(MIN_SCALE, this.scale / SCALE_FACTOR);
            this.clampOffsets();
            this.dismissBar();
            this.$forceUpdate();
        },

        resetZoom() {
            this.resetView();
            this.$forceUpdate();
        },

        clampOffsets() {
            const maxX = this.maxOffsetX();
            const maxY = this.maxOffsetY();
            this.offsetX = Math.min(maxX, Math.max(-maxX, this.offsetX));
            this.offsetY = Math.min(maxY, Math.max(-maxY, this.offsetY));
        },

        point(event: any): { x: number; y: number } {
            const list = (event && (event.touches || event.changedTouches)) || [];
            const item = list[0] || (event && event.detail) || {};
            const x = item.clientX !== undefined ? item.clientX : (item.pageX !== undefined ? item.pageX : item.screenX);
            const y = item.clientY !== undefined ? item.clientY : (item.pageY !== undefined ? item.pageY : item.screenY);
            return { x: Number(x) || 0, y: Number(y) || 0 };
        },

        onTouchStart(event: any) {
            const point = this.point(event);
            this.dragging = true;
            this.dragStartX = point.x;
            this.dragStartY = point.y;
            this.dragOriginX = this.offsetX;
            this.dragOriginY = this.offsetY;
            this.dragDeltaX = 0;
            this.dragDeltaY = 0;
        },

        onTouchMove(event: any) {
            if (!this.dragging) { return; }
            const point = this.point(event);
            this.dragDeltaX = point.x - this.dragStartX;
            this.dragDeltaY = point.y - this.dragStartY;

            if (this.scale > 1) {
                const maxX = this.maxOffsetX();
                const maxY = this.maxOffsetY();
                this.offsetX = Math.min(maxX, Math.max(-maxX, this.dragOriginX + this.dragDeltaX));
                this.offsetY = Math.min(maxY, Math.max(-maxY, this.dragOriginY + this.dragDeltaY));
            }
            this.$forceUpdate();
        },

        onTouchEnd(event: any) {
            if (!this.dragging) { return; }
            this.dragging = false;

            const point = this.point(event);
            const deltaX = point.x ? point.x - this.dragStartX : this.dragDeltaX;
            const deltaY = Math.abs(point.y ? point.y - this.dragStartY : this.dragDeltaY);
            const tap = Math.abs(deltaX) < TAP_THRESHOLD && deltaY < TAP_THRESHOLD;

            // 未放大且允许滑动时左右滑动切图；放大后只做平移
            if (this.scale <= 1.01) {
                if (this.swipeEnabled) {
                    if (deltaX <= -SWIPE_THRESHOLD) {
                        this.next();
                    } else if (deltaX >= SWIPE_THRESHOLD) {
                        this.prev();
                    }
                }
                this.offsetX = 0;
                this.offsetY = 0;
            }
            // 只有“点一下画面”才唤出/收起工具条；缩放、拖动、切图都不弹
            if (tap) {
                this.toggleBar();
            } else if (Math.abs(deltaX) >= SWIPE_THRESHOLD && this.scale <= 1.01) {
                this.dismissBar();
            } else {
                this.scheduleBarHide();
            }
            this.$forceUpdate();
        },

        goBack() {
            this.$page.finish();
        },
    },
});

export default imageView;
