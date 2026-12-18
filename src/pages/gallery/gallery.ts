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
import { openSystemInput } from '../../utils/systemInput';
import { list } from '../../utils/nativeShell';
import { normalizeImageUrl, clearImageUrlCache } from '../../utils/imageUtils';
import { getCachedScreenSize, getScreenSize } from '../../utils/device';
import { loadSettings, saveSettings } from '../../utils/settingsStore';

export type galleryOptions = {
    path?: string;
    pickFor?: string;
};

interface GalleryItem {
    path: string;
    url: string;
    name: string;
    mtime: number;
}

const IMAGE_PATTERN = /\.(jpe?g|png|webp|bmp|gif)$/i;
const MAX_IMAGES = 400;
// 分批上屏：一次只创建 16 个原生图片视图，避免 200+ 张封面同时请求把解码器打满
const BATCH_SIZE = 16;
const BATCH_INTERVAL = 80;
const COLUMNS = 4;
const GRID_PADDING = 8;
const CELL_GAP = 4;

const gallery = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<galleryOptions>,
            root: '/userdisk',
            pickFor: '',
            images: [] as GalleryItem[],
            loading: false,
            visibleCount: 0,
            screenWidth: getCachedScreenSize().width,
            screenHeight: getCachedScreenSize().height,
            batchTimer: null as number | null,
        };
    },

    computed: {
        visibleImages(): GalleryItem[] {
            return this.images.slice(0, this.visibleCount);
        },

        cellWidth(): number {
            return Math.floor((this.screenWidth - GRID_PADDING * 2) / COLUMNS) - CELL_GAP;
        },

        cellHeight(): number {
            return Math.round(this.cellWidth * 0.62);
        },

        cellStyle(): any {
            return {
                width: `${this.cellWidth + CELL_GAP}px`,
            };
        },

        thumbStyle(): any {
            return {
                width: `${this.cellWidth}px`,
                height: `${this.cellHeight}px`,
            };
        },

        nameStyle(): any {
            return {
                width: `${this.cellWidth}px`,
            };
        },

        progressText(): string {
            if (this.loading) { return '扫描中…'; }
            if (!this.images.length) { return '0 张'; }
            return `${this.images.length} 张`;
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as galleryOptions;
        this.root = (options.path || '').trim();
        this.pickFor = String(options.pickFor || '');
        clearImageUrlCache();
        getScreenSize().then((size) => {
            this.screenWidth = size.width;
            this.screenHeight = size.height;
        }).catch(() => undefined);
        this.prepare(options);
    },

    unmounted() {
        this.stopBatch();
    },

    methods: {
        async prepare(options: galleryOptions) {
            if (!this.root) {
                const settings = await loadSettings();
                this.root = settings.galleryDir;
            }
            this.scan();
        },

        editPath() {
            openSystemInput(
                () => this.root,
                (value) => {
                    const target = value.trim();
                    if (!target) { return; }
                    this.root = target;
                    saveSettings({ galleryDir: target }).catch(() => undefined);
                    this.scan();
                },
                (value) => {
                    if (!value.trim()) { return '请输入目录路径'; }
                }
            );
        },

        async collect(dir: string, depth: number, result: GalleryItem[]) {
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
                    await this.collect(entry.path, depth - 1, result);
                } else if (IMAGE_PATTERN.test(entry.name)) {
                    result.push({
                        path: entry.path,
                        url: normalizeImageUrl(entry.path),
                        name: entry.name,
                        mtime: entry.mtime,
                    });
                }
            }
        },

        async scan() {
            const root = this.root.trim();
            if (!root) { return; }
            this.loading = true;
            this.stopBatch();
            this.images = [];
            this.visibleCount = 0;
            this.$forceUpdate();

            try {
                const result: GalleryItem[] = [];
                await this.collect(root, 2, result);
                // 新照片排在前面更像相册
                result.sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path));
                this.images = result;
                if (!result.length) {
                    showError('该目录下没有图片');
                    return;
                }
                this.pumpBatches();
            } catch (e) {
                showError(e as string || '扫描失败');
            } finally {
                this.loading = false;
                this.$forceUpdate();
            }
        },

        pumpBatches() {
            this.stopBatch();
            this.visibleCount = Math.min(BATCH_SIZE, this.images.length);
            this.$forceUpdate();
            if (this.visibleCount >= this.images.length) { return; }

            this.batchTimer = setTimeout(() => {
                this.batchTimer = null;
                if (this.visibleCount >= this.images.length) { return; }
                this.visibleCount = Math.min(this.visibleCount + BATCH_SIZE, this.images.length);
                this.$forceUpdate();
                this.pumpBatches();
            }, BATCH_INTERVAL) as unknown as number;
        },

        stopBatch() {
            if (this.batchTimer !== null) {
                clearTimeout(this.batchTimer);
                this.batchTimer = null;
            }
        },

        shortName(path: string): string {
            const normalized = path.replace('file://', '');
            const parts = normalized.split('/');
            return parts[parts.length - 1] || normalized;
        },

        async openImage(index: number) {
            const item = this.images[index];
            if (!item) { return; }
            if (this.pickFor === 'desktopBackground') {
                try {
                    await saveSettings({ desktopBackground: item.path });
                    // 成功提示交给设置页 onShow 显示，避免页面销毁时提示组件竞态
                    this.$page.finish();
                } catch (e) {
                    showError(String(e || '设置背景失败'));
                }
                return;
            }
            // 传原始路径，查看器自己负责归一化，避免二次拼接 file://
            $falcon.navTo('imageView', { path: item.path, index });
        },

        goBack() {
            this.$page.finish();
        },
    },
});

export default gallery;
