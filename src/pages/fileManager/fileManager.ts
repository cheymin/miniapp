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
import { showError, showSuccess, showWarning } from '../../components/ToastMessage';
import { openSystemInput } from '../../utils/systemInput';
import { normalizeImageUrl } from '../../utils/imageUtils';
import { installAmrPackage } from '../../utils/appRegistry';
import type { FileEntry } from '../../utils/nativeShell';
import {
    baseName,
    copy,
    exists,
    exec,
    joinPath,
    list,
    mkdir,
    parentPath,
    readText,
    remove,
    rename,
    shellQuote,
} from '../../utils/nativeShell';

import icBack from '../../../images/files/files_ic2_back.png';
import icRefresh from '../../../images/files/files_ic2_refresh.png';
import icUp from '../../../images/files/files_ic2_up.png';
import icHome from '../../../images/files/files_ic2_home.png';
import icPlay from '../../../images/files/files_ic2_play.png';
import icEdit from '../../../images/files/files_ic2_edit.png';
import icCopy from '../../../images/files/files_ic2_copy.png';
import icDel from '../../../images/files/files_ic2_del.png';
import icClose from '../../../images/files/files_ic2_close.png';
import icFolderPlus from '../../../images/files/files_ic2_folder_plus.png';
import icPaste from '../../../images/files/files_ic2_paste.png';
import icTagFolder from '../../../images/files/files_ic2_tag_folder.png';
import icTagDoc from '../../../images/files/files_ic2_tag_doc.png';
import icTagImg from '../../../images/files/files_ic2_tag_img.png';
import icTagVideo from '../../../images/files/files_ic2_tag_video.png';
import icTagArm from '../../../images/files/files_ic2_tag_arm.png';
import icTagFile from '../../../images/files/files_ic2_tag_file.png';

export type fileManagerOptions = {
    path?: string;
};

const IMAGE_PATTERN = /\.(jpe?g|png|webp|bmp|gif|heic|avif)$/i;
const TEXT_PATTERN = /\.(txt|md|json|log|ini|conf|cfg|xml|html|css|js|ts|vue|yaml|yml|sh|csv)$/i;
const VIDEO_PATTERN = /\.(mp4|mkv|mov|avi|webm|flv|ts|m3u8)$/i;
const AMR_PATTERN = /\.amr$/i;
const ZIP_PATTERN = /\.(zip)$/i;
const TAR_PATTERN = /\.(tar|tar\.gz|tgz|tar\.bz2|tbz2)$/i;

const fileManager = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<fileManagerOptions>,
            currentPath: '/userdisk',
            entries: [] as FileEntry[],
            selected: null as FileEntry | null,
            loading: false,
            clipPath: '',
            previewVisible: false,
            previewTitle: '',
            previewText: '',
            deleteVisible: false,

            amrVisible: false,
            amrBusy: false,
            amrName: '',
            amrAppid: '',
            amrVersion: '',
            amrIcon: '',
            amrPath: '',

            archiveVisible: false,
            archiveBusy: false,
            archivePath: '',
            archiveTitle: '',
            archiveEntries: [] as string[],
            extracting: false,
            extractCanceled: false,
            extractTarget: '',
            extractTimer: null as number | null,
            extractPidFile: '/tmp/cheymin-extract.pid',
            extractLog: '/tmp/cheymin-extract.log',
        };
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as fileManagerOptions;
        this.currentPath = (options.path || '/userdisk').trim() || '/userdisk';
        this.load(this.currentPath);
    },

    unmounted() {
        if (this.extracting) {
            this.extractCanceled = true;
            this.killExtract().catch(() => undefined);
        }
        if (this.extractTimer !== null) {
            clearTimeout(this.extractTimer);
            this.extractTimer = null;
        }
    },

    methods: {
        rowClass(item: FileEntry): string {
            return this.selected && this.selected.path === item.path ? ' fm-row-active' : '';
        },

        icn(name: string): string {
            const map: Record<string, string> = {
                back: icBack, refresh: icRefresh, up: icUp, home: icHome,
                play: icPlay, edit: icEdit, copy: icCopy, del: icDel,
                close: icClose, folderPlus: icFolderPlus, paste: icPaste,
            };
            return map[name] || icTagFile;
        },

        getTagIcon(item: FileEntry): string {
            if (item.dir) { return icTagFolder; }
            if (AMR_PATTERN.test(item.name)) { return icTagArm; }
            if (IMAGE_PATTERN.test(item.name)) { return icTagImg; }
            if (VIDEO_PATTERN.test(item.name)) { return icTagVideo; }
            if (TEXT_PATTERN.test(item.name)) { return icTagDoc; }
            return icTagFile;
        },

        formatSize(size: number): string {
            if (!size) { return '0 B'; }
            if (size < 1024) { return `${size} B`; }
            if (size < 1024 * 1024) { return `${(size / 1024).toFixed(1)} K`; }
            if (size < 1024 * 1024 * 1024) { return `${(size / 1024 / 1024).toFixed(1)} M`; }
            return `${(size / 1024 / 1024 / 1024).toFixed(1)} G`;
        },

        async load(path: string) {
            this.loading = true;
            this.selected = null;
            this.$forceUpdate();
            try {
                this.entries = await list(path);
                this.currentPath = path;
            } catch (e) {
                showError(String(e || '目录读取失败'));
            } finally {
                this.loading = false;
                this.$forceUpdate();
            }
        },

        select(item: FileEntry) {
            this.selected = item;
            this.$forceUpdate();
        },

        editPath() {
            openSystemInput(
                () => this.currentPath,
                (value) => {
                    const target = value.trim();
                    if (target) { this.load(target); }
                },
                (value) => {
                    if (!value.trim()) { return '请输入路径'; }
                }
            );
        },

        goUp() {
            this.load(parentPath(this.currentPath));
        },

        goBack() {
            this.$page.finish();
        },

        requireSelected(): FileEntry | null {
            if (!this.selected) {
                showError('请先选择一个文件');
                return null;
            }
            return this.selected;
        },

        async openSelected() {
            const item = this.requireSelected();
            if (!item) { return; }

            if (item.dir) {
                this.load(item.path);
                return;
            }
            if (AMR_PATTERN.test(item.name)) {
                this.parseAmr(item);
                return;
            }
            if (ZIP_PATTERN.test(item.name) || TAR_PATTERN.test(item.name)) {
                this.openArchive(item);
                return;
            }
            if (IMAGE_PATTERN.test(item.name)) {
                $falcon.navTo('imageView', { path: item.path });
                return;
            }
            if (TEXT_PATTERN.test(item.name)) {
                this.openEditor(item);
                return;
            }
            if (VIDEO_PATTERN.test(item.name)) {
                $falcon.navTo('videoPlayer', { path: item.path });
                return;
            }

            showSuccess(`${item.name}  ${this.formatSize(item.size)}`);
        },

        openEditor(item: FileEntry) {
            $falcon.navTo('editor', { path: item.path });
        },

        editSelected() {
            const item = this.requireSelected();
            if (!item) { return; }
            if (item.dir) {
                showError('目录不能编辑');
                return;
            }
            if (!TEXT_PATTERN.test(item.name)) {
                showWarning('该文件不是文本文件');
                return;
            }
            this.openEditor(item);
        },

        async parseAmr(item: FileEntry) {
            this.amrPath = item.path;
            this.amrName = item.name;
            this.amrAppid = '';
            this.amrVersion = '';
            this.amrIcon = '';
            this.amrBusy = true;
            this.amrVisible = true;
            this.$forceUpdate();

            try {
                const raw = await exec(`unzip -p ${shellQuote(item.path)} manifest.json 2>/dev/null`);
                if (!raw || raw.trim().charAt(0) !== '{') {
                    throw new Error('不是有效的 .amr 安装包（缺少 manifest.json）');
                }
                const manifest = JSON.parse(raw);
                this.amrAppid = String(manifest.appid || manifest.appId || '未知');
                this.amrName = String(manifest.appName || manifest.name || item.name);
                this.amrVersion = String(manifest.version || '-');

                const iconCandidates: string[] = [];
                const rawIcon = String(manifest.icon || '').trim();
                if (rawIcon && rawIcon.indexOf('..') < 0 && rawIcon.charAt(0) !== '/') {
                    iconCandidates.push(rawIcon);
                }
                if (iconCandidates.indexOf('app_icon.png') < 0) { iconCandidates.push('app_icon.png'); }
                const iconDir = '/userdisk/.cheymin/amr_icons';
                await exec(`mkdir -p ${shellQuote(iconDir)}`);
                for (const icon of iconCandidates) {
                    const temp = `${iconDir}/preview-${Date.now()}.png`;
                    await exec(`unzip -p ${shellQuote(item.path)} ${shellQuote(icon)} > ${shellQuote(temp)} 2>/dev/null`);
                    const sizeRaw = await exec(`stat -c '%s' ${shellQuote(temp)} 2>/dev/null`);
                    if (Number((sizeRaw || '').trim()) > 0) {
                        this.amrIcon = normalizeImageUrl(temp);
                        break;
                    }
                    await exec(`rm -f ${shellQuote(temp)} 2>/dev/null; true`);
                }
            } catch (e) {
                showError(String(e || '解析安装包失败'));
            } finally {
                this.amrBusy = false;
                this.$forceUpdate();
            }
        },

        cancelAmr() {
            this.amrVisible = false;
            this.amrBusy = false;
            this.$forceUpdate();
        },

        async installAmr() {
            if (this.amrBusy || !this.amrPath) { return; }
            this.amrBusy = true;
            this.$forceUpdate();
            try {
                await installAmrPackage(this.amrPath);
                showSuccess('安装完成');
                this.amrVisible = false;
            } catch (e) {
                showError(String(e || '安装失败'));
            } finally {
                this.amrBusy = false;
                this.$forceUpdate();
            }
        },

        archiveName(path: string): string {
            return path.replace(/\.(zip|tar|tar\.gz|tgz|tar\.bz2|tbz2)$/i, '');
        },

        async openArchive(item: FileEntry) {
            this.archivePath = item.path;
            this.archiveTitle = item.name;
            this.archiveEntries = [];
            this.archiveBusy = true;
            this.archiveVisible = true;
            this.$forceUpdate();

            try {
                let raw = '';
                if (ZIP_PATTERN.test(item.name)) {
                    raw = await exec(`unzip -l ${shellQuote(item.path)} 2>/dev/null | head -n 300`);
                    raw.split('\n').forEach((line) => {
                        const match = /^\s*(\d+)\s+\S+\s+\S+\s+(.+)$/.exec(line);
                        if (match && match[2]) { this.archiveEntries.push(match[2].trim()); }
                    });
                } else {
                    raw = await exec(`tar -tf ${shellQuote(item.path)} 2>/dev/null | head -n 300`);
                    this.archiveEntries = (raw || '').split('\n').map((line) => line.trim()).filter(Boolean);
                }
                if (!this.archiveEntries.length) {
                    this.archiveEntries = ['（无法读取条目，仍可直接解压）'];
                }
            } catch (e) {
                showError(String(e || '读取压缩包失败'));
            } finally {
                this.archiveBusy = false;
                this.$forceUpdate();
            }
        },

        closeArchive() {
            if (this.extracting) {
                this.cancelExtract();
                return;
            }
            this.archiveVisible = false;
            this.archiveBusy = false;
            this.$forceUpdate();
        },

        extractArchive() {
            if (this.extracting) { return; }
            const path = this.archivePath;
            if (!path) { return; }
            const suggestion = joinPath(this.currentPath, baseName(this.archiveName(path)));
            openSystemInput(
                () => suggestion,
                (value) => {
                    const target = value.trim() || suggestion;
                    this.doExtract(path, target);
                },
                (value) => {
                    if (!value.trim()) { return '请输入解压目录'; }
                }
            );
        },

        async doExtract(path: string, target: string) {
            if (this.extracting) { return; }
            this.extractCanceled = false;
            this.extractTarget = target;
            this.archiveBusy = true;
            this.extracting = true;
            this.$forceUpdate();
            try {
                const isZip = ZIP_PATTERN.test(path);
                const command = isZip
                    ? `unzip -o ${shellQuote(path)} -d ${shellQuote(target)}`
                    : `tar -xf ${shellQuote(path)} -C ${shellQuote(target)}`;
                // 解压放到后台执行，记下真实 pid；取消时可以直接 kill 掉，避免“返回了还在解压”
                await exec(
                    `rm -f ${shellQuote(this.extractPidFile)} ${shellQuote(this.extractLog)}; ` +
                    `mkdir -p ${shellQuote(target)}; ` +
                    `${command} > ${shellQuote(this.extractLog)} 2>&1 & ` +
                    `echo $! > ${shellQuote(this.extractPidFile)}`
                );
                this.pollExtract();
            } catch (e) {
                this.extracting = false;
                this.archiveBusy = false;
                showError(String(e || '解压失败'));
                this.$forceUpdate();
            }
        },

        async killExtract() {
            const pidRaw = await exec(`cat ${shellQuote(this.extractPidFile)} 2>/dev/null`);
            const pid = (pidRaw || '').trim();
            if (pid) {
                await exec(`kill -9 ${pid} 2>/dev/null; true`);
            }
            await exec(`rm -f ${shellQuote(this.extractPidFile)}`);
        },

        async cancelExtract() {
            this.extractCanceled = true;
            this.extracting = false;
            this.archiveBusy = false;
            if (this.extractTimer !== null) {
                clearTimeout(this.extractTimer);
                this.extractTimer = null;
            }
            await this.killExtract().catch(() => undefined);
            this.archiveVisible = false;
            showWarning('已停止解压');
            this.$forceUpdate();
        },

        async pollExtract() {
            if (!this.extracting) { return; }
            const pidRaw = await exec(`cat ${shellQuote(this.extractPidFile)} 2>/dev/null`);
            const pid = (pidRaw || '').trim();
            let alive = false;
            if (pid) {
                const check = await exec(`kill -0 ${pid} 2>/dev/null && echo yes`);
                alive = (check || '').indexOf('yes') >= 0;
            }
            if (alive) {
                this.extractTimer = setTimeout(() => this.pollExtract(), 500) as unknown as number;
                return;
            }

            const canceled = this.extractCanceled;
            const target = this.extractTarget;
            this.extracting = false;
            this.archiveBusy = false;
            this.extractTimer = null;

            const verified = await exec(`ls -1 ${shellQuote(target)} 2>/dev/null | head -n 3`);
            const logText = await exec(`tail -n 6 ${shellQuote(this.extractLog)} 2>/dev/null`);
            await exec(`rm -f ${shellQuote(this.extractPidFile)} ${shellQuote(this.extractLog)}`);

            if (canceled) {
                this.$forceUpdate();
                return;
            }
            if (!(verified || '').trim()) {
                showError(String(logText || '').trim() || '解压失败');
            } else {
                showSuccess(`已解压到 ${target}`);
                this.archiveVisible = false;
                this.load(this.currentPath);
            }
            this.$forceUpdate();
        },

        createFolder() {
            openSystemInput(
                () => '',
                async (value) => {
                    const name = value.trim();
                    if (!name) { return; }
                    try {
                        await mkdir(joinPath(this.currentPath, name));
                        showSuccess('已创建');
                        this.load(this.currentPath);
                    } catch (e) {
                        showError(String(e || '创建失败'));
                    }
                },
                (value) => {
                    if (!value.trim()) { return '请输入目录名'; }
                    if (value.includes('/')) { return '目录名不能包含 /'; }
                }
            );
        },

        renameSelected() {
            const item = this.requireSelected();
            if (!item) { return; }
            openSystemInput(
                () => item.name,
                async (value) => {
                    const name = value.trim();
                    if (!name || name === item.name) { return; }
                    try {
                        await rename(item.path, joinPath(this.currentPath, name));
                        showSuccess('已重命名');
                        this.load(this.currentPath);
                    } catch (e) {
                        showError(String(e || '重命名失败'));
                    }
                },
                (value) => {
                    if (!value.trim()) { return '请输入新名称'; }
                    if (value.includes('/')) { return '名称不能包含 /'; }
                }
            );
        },

        copySelected() {
            const item = this.requireSelected();
            if (!item) { return; }
            this.clipPath = item.path;
            showSuccess(`已复制：${item.name}`);
        },

        async paste() {
            if (!this.clipPath) {
                showError('剪贴板为空');
                return;
            }
            const name = baseName(this.clipPath);
            let target = joinPath(this.currentPath, name);
            let index = 1;
            while (await exists(target)) {
                target = joinPath(this.currentPath, `${name}_copy${index}`);
                index += 1;
            }
            try {
                await copy(this.clipPath, target);
                showSuccess('已粘贴');
                this.load(this.currentPath);
            } catch (e) {
                showError(String(e || '粘贴失败'));
            }
        },

        askDelete() {
            if (!this.requireSelected()) { return; }
            this.deleteVisible = true;
        },

        async confirmDelete() {
            const item = this.selected;
            this.deleteVisible = false;
            if (!item) { return; }
            try {
                await remove(item.path);
                showSuccess('已删除');
                this.load(this.currentPath);
            } catch (e) {
                showError(String(e || '删除失败'));
            }
        },
    },
});

export default fileManager;
