// 自带键盘页：QWERTY + 数字/符号，插到光标位置。

import { defineComponent } from 'vue';
import { submitKeyboardResult } from '../../utils/keyboard';

export type keyboardOptions = {};

const LETTER_ROWS: string[][] = [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['⇧', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '⌫'],
    ['123', '←', '空格', '→', '清', '取消', '确定'],
];

const NUMBER_ROWS: string[][] = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['-', '/', ':', ';', '(', ')', '¥', '&', '@', '"'],
    ['#+=', '.', ',', '?', '!', "'", '⌫'],
    ['ABC', '←', '空格', '→', '清', '取消', '确定'],
];

const SYMBOL_ROWS: string[][] = [
    ['[', ']', '{', '}', '#', '%', '^', '*', '+', '='],
    ['_', '\\', '|', '~', '<', '>', '€', '£', '·', '"'],
    ['123', '.', ',', '?', '!', "'", '⌫'],
    ['ABC', '←', '空格', '→', '清', '取消', '确定'],
];

const keyboard = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<keyboardOptions>,
            value: '',
            cursor: 0,
            shift: false,
            layer: 'abc' as 'abc' | 'num' | 'sym',
            placeholder: '请输入',
            maxlength: 2048,
            requestId: '',
            finished: false,
        };
    },

    computed: {
        rows(): string[][] {
            if (this.layer === 'num') { return NUMBER_ROWS; }
            if (this.layer === 'sym') { return SYMBOL_ROWS; }
            return LETTER_ROWS;
        },

        display(): string {
            const raw = this.value;
            const caret = `${raw.slice(0, this.cursor)}|${raw.slice(this.cursor)}`;
            if (caret.length <= 64) { return caret; }
            const windowSize = 60;
            let start = Math.max(0, this.cursor - 30);
            if (start + windowSize > raw.length) {
                start = Math.max(0, raw.length - windowSize);
            }
            const end = Math.min(raw.length, start + windowSize);
            const prefix = start > 0 ? '…' : '';
            const suffix = end < raw.length ? '…' : '';
            return `${prefix}${raw.slice(start, this.cursor)}|${raw.slice(this.cursor, end)}${suffix}`;
        },

        hint(): string {
            return this.value ? `${this.value.length}/${this.maxlength}` : this.placeholder;
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as any;
        this.requestId = String(options.id || '');
        this.value = String(options.value || '');
        this.cursor = this.value.length;
        this.placeholder = String(options.placeholder || '请输入');
        this.maxlength = Number(options.maxlength) > 0 ? Number(options.maxlength) : 2048;
        if (!this.requestId) { this.$page.finish(); }
    },

    unmounted() {
        // 系统返回键退出页面时按取消处理，避免调用方一直等待
        if (this.finished) { return; }
        this.finished = true;
        submitKeyboardResult(this.requestId, { confirmed: false, text: '' });
    },

    methods: {
        labelOf(key: string): string {
            if (key.length === 1 && key >= 'a' && key <= 'z') {
                return this.shift ? key.toUpperCase() : key;
            }
            return key;
        },

        keyClass(key: string): string {
            if (key === '空格') { return 'kb-key kb-key-space'; }
            if (key === '确定') { return 'kb-key kb-key-ok'; }
            if (key === '取消') { return 'kb-key kb-key-cancel'; }
            if (key === '123' || key === 'ABC' || key === '#+=') { return 'kb-key kb-key-layer'; }
            if (key === '⇧' || key === '⌫' || key === '←' || key === '→' || key === '清') {
                return 'kb-key kb-key-special';
            }
            return 'kb-key';
        },

        insert(text: string) {
            if (!text) { return; }
            if (this.value.length + text.length > this.maxlength) { return; }
            this.value = this.value.slice(0, this.cursor) + text + this.value.slice(this.cursor);
            this.cursor += text.length;
            this.$forceUpdate();
        },

        press(key: string) {
            if (key === '⇧') {
                this.shift = !this.shift;
            } else if (key === '⌫') {
                if (this.cursor > 0) {
                    this.value = this.value.slice(0, this.cursor - 1) + this.value.slice(this.cursor);
                    this.cursor -= 1;
                }
            } else if (key === '←') {
                if (this.cursor > 0) { this.cursor -= 1; }
            } else if (key === '→') {
                if (this.cursor < this.value.length) { this.cursor += 1; }
            } else if (key === '空格') {
                this.insert(' ');
            } else if (key === '清') {
                this.value = '';
                this.cursor = 0;
            } else if (key === '123') {
                this.layer = 'num';
                this.shift = false;
            } else if (key === '#+=') {
                this.layer = 'sym';
                this.shift = false;
            } else if (key === 'ABC') {
                this.layer = 'abc';
                this.shift = false;
            } else if (key === '取消') {
                this.cancel();
                return;
            } else if (key === '确定') {
                this.confirm();
                return;
            } else {
                const text = this.labelOf(key);
                this.insert(text);
                if (key >= 'a' && key <= 'z') { this.shift = false; }
            }
            this.$forceUpdate();
        },

        finish(confirmed: boolean) {
            if (this.finished) { return; }
            this.finished = true;
            let closed = false;
            const close = () => {
                if (closed) { return; }
                closed = true;
                this.$page.finish();
            };
            // 写结果失败或 native 无响应时也要能退出
            setTimeout(close, 1500);
            submitKeyboardResult(this.requestId, {
                confirmed,
                text: confirmed ? this.value : '',
            }).then(close, close);
        },

        confirm() {
            this.finish(true);
        },

        cancel() {
            this.finish(false);
        },
    },
});

export default keyboard;
