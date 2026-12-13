// 自带键盘页：QWERTY + 数字/符号，插到光标位置。

import { defineComponent } from 'vue';
import { submitKeyboardResult } from '../../utils/keyboard';
import { lookupPinyin, type PinyinCandidate } from '../../utils/pinyinDict';

export type keyboardOptions = {};

const LETTER_ROWS: string[][] = [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['⇧', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '⌫'],
    ['中/英', '123', '空格', '清'],
];

const NUMBER_ROWS: string[][] = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['-', '/', ':', ';', '(', ')', '¥', '&', '@', '"'],
    ['#+=', '.', ',', '?', '!', "'", '⌫'],
    ['中/英', 'ABC', '空格', '清'],
];

const SYMBOL_ROWS: string[][] = [
    ['[', ']', '{', '}', '#', '%', '^', '*', '+', '='],
    ['_', '\\', '|', '~', '<', '>', '€', '£', '·', '"'],
    ['123', '.', ',', '?', '!', "'", '⌫'],
    ['中/英', 'ABC', '空格', '清'],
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
            mode: 'en' as 'en' | 'cn',
            composing: '',
        };
    },

    computed: {
        rows(): string[][] {
            if (this.layer === 'num') { return NUMBER_ROWS; }
            if (this.layer === 'sym') { return SYMBOL_ROWS; }
            return LETTER_ROWS;
        },

        display(): string {
            return `${this.value.slice(0, this.cursor)}|${this.value.slice(this.cursor)}`;
        },

        hint(): string {
            const base = this.value ? `${this.value.length}/${this.maxlength}` : this.placeholder;
            return `${this.mode === 'cn' ? '中' : '英'} · ${base}`;
        },

        candidates(): PinyinCandidate[] {
            if (this.mode !== 'cn' || !this.composing) { return []; }
            return lookupPinyin(this.composing, 12);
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
            if (key === '清') { return 'kb-key kb-key-special'; }
            if (key === '123' || key === 'ABC' || key === '#+=' || key === '中/英') {
                return 'kb-key kb-key-layer';
            }
            if (key === '⇧' || key === '⌫') { return 'kb-key kb-key-special'; }
            return 'kb-key';
        },

        insert(text: string): boolean {
            if (!text) { return false; }
            if (this.value.length + text.length > this.maxlength) { return false; }
            this.value = this.value.slice(0, this.cursor) + text + this.value.slice(this.cursor);
            this.cursor += text.length;
            this.$forceUpdate();
            return true;
        },

        commitComposingRaw() {
            if (!this.composing) { return; }
            const raw = this.composing;
            this.composing = '';
            this.insert(raw);
        },

        selectCandidate(candidate: PinyinCandidate) {
            if (!candidate) { return; }
            if (this.insert(candidate.text)) {
                this.composing = this.composing.slice(candidate.consume);
            }
            this.$forceUpdate();
        },

        commitBest() {
            const list = this.candidates;
            if (list.length) {
                this.selectCandidate(list[0]);
            } else {
                this.commitComposingRaw();
            }
        },

        toggleMode() {
            if (this.mode === 'cn') {
                this.commitBest();
                this.mode = 'en';
            } else {
                this.mode = 'cn';
                this.composing = '';
            }
        },

        press(key: string) {
            if (key === '中/英') {
                this.toggleMode();
                this.$forceUpdate();
                return;
            }
            if (key === '⇧') {
                this.shift = !this.shift;
            } else if (key === '⌫') {
                if (this.mode === 'cn' && this.composing) {
                    this.composing = this.composing.slice(0, -1);
                } else if (this.cursor > 0) {
                    this.value = this.value.slice(0, this.cursor - 1) + this.value.slice(this.cursor);
                    this.cursor -= 1;
                }
            } else if (key === '←') {
                if (this.composing) { this.commitBest(); }
                if (this.cursor > 0) { this.cursor -= 1; }
            } else if (key === '→') {
                if (this.composing) { this.commitBest(); }
                if (this.cursor < this.value.length) { this.cursor += 1; }
            } else if (key === '空格') {
                if (this.mode === 'cn' && this.composing) {
                    this.commitBest();
                } else {
                    this.insert(' ');
                }
            } else if (key === '清') {
                this.value = '';
                this.cursor = 0;
                this.composing = '';
            } else if (key === '123') {
                if (this.composing) { this.commitBest(); }
                this.layer = 'num';
                this.shift = false;
            } else if (key === '#+=') {
                if (this.composing) { this.commitBest(); }
                this.layer = 'sym';
                this.shift = false;
            } else if (key === 'ABC') {
                if (this.composing) { this.commitBest(); }
                this.layer = 'abc';
                this.shift = false;
            } else if (key === '取消') {
                this.cancel();
                return;
            } else if (key === '确定') {
                this.confirm();
                return;
            } else {
                const isLetter = key.length === 1 && key >= 'a' && key <= 'z';
                if (isLetter && this.mode === 'cn') {
                    if (this.composing.length < 24) { this.composing += key; }
                } else {
                    if (this.composing) { this.commitBest(); }
                    this.insert(isLetter && this.shift ? key.toUpperCase() : this.labelOf(key));
                    if (isLetter) { this.shift = false; }
                }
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
