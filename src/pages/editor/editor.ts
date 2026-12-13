// 简单文本编辑器：逐行编辑，避免依赖设备自带输入法的多行能力。

import { defineComponent } from 'vue';
import { showError, showSuccess, showWarning } from '../../components/ToastMessage';
import { openSystemInput } from '../../utils/systemInput';
import { baseName, exec, readText, shellQuote } from '../../utils/nativeShell';

export type editorOptions = {
    path?: string;
};

const MAX_RENDER_LINES = 1500;
const CHUNK_SIZE = 3000;

const editor = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<editorOptions>,
            path: '',
            name: '',
            lines: [] as string[],
            selected: 0,
            loading: true,
            dirty: false,
            saving: false,
            status: '',
        };
    },

    computed: {
        visibleLines(): string[] {
            return this.lines.slice(0, MAX_RENDER_LINES);
        },

        summary(): string {
            const chars = this.lines.reduce((total, line) => total + line.length + 1, 0);
            return `${this.lines.length} 行 · ${chars} 字符${this.dirty ? ' · 未保存' : ''}`;
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as editorOptions;
        this.path = (options.path || '').trim();
        if (!this.path) {
            this.status = '缺少文件路径';
            this.loading = false;
            return;
        }
        this.name = baseName(this.path);
        this.load();
    },

    methods: {
        async load() {
            this.loading = true;
            this.$forceUpdate();
            try {
                const raw = await readText(this.path);
                this.lines = (raw || '').split('\n');
                if (!this.lines.length) { this.lines = ['']; }
                this.selected = 0;
                this.dirty = false;
            } catch (e) {
                this.status = String(e || '读取失败');
                showError(this.status);
            } finally {
                this.loading = false;
                this.$forceUpdate();
            }
        },

        selectLine(index: number) {
            this.selected = index;
            this.$forceUpdate();
        },

        editLine(index: number) {
            if (index < 0 || index >= this.lines.length) { return; }
            this.selected = index;
            openSystemInput(
                () => this.lines[index],
                (value) => {
                    this.lines[index] = value;
                    this.dirty = true;
                    this.$forceUpdate();
                }
            );
        },

        addLine() {
            const index = Math.min(this.lines.length, this.selected + 1);
            this.lines.splice(index, 0, '');
            this.selected = index;
            this.dirty = true;
            this.$forceUpdate();
            this.editLine(index);
        },

        deleteLine() {
            if (this.lines.length <= 1) {
                this.lines = [''];
            } else {
                this.lines.splice(this.selected, 1);
                if (this.selected >= this.lines.length) {
                    this.selected = this.lines.length - 1;
                }
            }
            this.dirty = true;
            this.$forceUpdate();
        },

        async save() {
            if (this.saving) { return; }
            this.saving = true;
            this.status = '正在保存…';
            this.$forceUpdate();
            try {
                const content = this.lines.join('\n');
                await exec(`: > ${shellQuote(this.path)}`);
                for (let offset = 0; offset < content.length; offset += CHUNK_SIZE) {
                    const chunk = content.slice(offset, offset + CHUNK_SIZE);
                    await exec(`printf '%s' ${shellQuote(chunk)} >> ${shellQuote(this.path)}`);
                }
                this.dirty = false;
                this.status = '已保存';
                showSuccess('已保存');
            } catch (e) {
                this.status = String(e || '保存失败');
                showError(this.status);
            } finally {
                this.saving = false;
                this.$forceUpdate();
            }
        },

        goBack() {
            if (this.dirty) {
                showWarning('有未保存的修改，已放弃');
            }
            this.$page.finish();
        },
    },
});

export default editor;
