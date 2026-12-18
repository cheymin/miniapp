// 自带键盘页：移植 LoliAPP tools_keyboard 的布局与模式（英/中/九/数/符），左侧预览与光标。

import { defineComponent } from 'vue';
import { submitKeyboardResult } from '../../utils/keyboard';
import { lookupPinyin, lookupT9, type PinyinCandidate } from '../../utils/pinyinDict';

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

const T9_ROWS: string[][] = [
    ['1', '2 ABC', '3 DEF'],
    ['4 GHI', '5 JKL', '6 MNO'],
    ['7 PQRS', '8 TUV', '9 WXYZ'],
    ['清', '0', '⌫'],
];

const MODE_TABS = [
    { id: 'en', label: '英' },
    { id: 'cn', label: '中' },
    { id: 't9', label: '九' },
    { id: 'num', label: '数' },
    { id: 'sym', label: '符' },
];

const keyboard = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<keyboardOptions>,
            value: '',
            cursor: 0,
            shift: false,
            mode: 'en' as 'en' | 'cn' | 't9' | 'num' | 'sym',
            placeholder: '请输入',
            maxlength: 2048,
            requestId: '',
            finished: false,
            composing: '',
            t9Digits: '',
            modeTabs: MODE_TABS,
        };
    },

    computed: {
        rows(): string[][] {
            if (this.mode === 'num') { return NUMBER_ROWS; }
            if (this.mode === 'sym') { return SYMBOL_ROWS; }
            if (this.mode === 't9') { return T9_ROWS; }
            return LETTER_ROWS;
        },

        display(): string {
            return `${this.value.slice(0, this.cursor)}|${this.value.slice(this.cursor)}`;
        },

        hint(): string {
            const modeLabel = this.mode === 'cn' ? '中' : this.mode === 't9' ? '九' : this.mode === 'num' ? '数' : this.mode === 'sym' ? '符' : '英';
            const base = this.value ? `${this.value.length}/${this.maxlength}` : this.placeholder;
            return `${modeLabel} · ${base}`;
        },

        candidates(): PinyinCandidate[] {
            if (this.mode === 't9') {
                return this.t9Digits ? lookupT9(this.t9Digits, 12) : [];
            }
            if (this.mode !== 'cn' || !this.composing) { return []; }
            return lookupPinyin(this.composing, 12);
        },

        composingText(): string {
            if (this.mode === 't9') { return this.t9Digits; }
            if (this.mode === 'cn') { return this.composing || '拼音'; }
            return '';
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

        tabClass(id: string): string {
            return 'kb-tab' + (this.mode === id ? ' kb-tab-on' : '');
        },

        setMode(mode: 'en' | 'cn' | 't9' | 'num' | 'sym') {
            if (this.mode === 'cn' || this.mode === 't9') { this.commitBest(); }
            this.mode = mode;
            this.composing = '';
            this.t9Digits = '';
            this.shift = false;
            this.$forceUpdate();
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
            if (this.mode === 't9') {
                if (!this.t9Digits) { return; }
                const raw = this.t9Digits;
                this.t9Digits = '';
                this.insert(raw);
                return;
            }
            if (!this.composing) { return; }
            const raw = this.composing;
            this.composing = '';
            this.insert(raw);
        },

        selectCandidate(candidate: PinyinCandidate) {
            if (!candidate) { return; }
            if (this.mode === 't9') {
                if (this.insert(candidate.text)) { this.t9Digits = ''; }
                this.$forceUpdate();
                return;
            }
            if (this.insert(candidate.text)) {
                this.composing = this.composing.slice(candidate.consume);
            }
            this.$forceUpdate();
        },

        commitBest() {
            if (this.mode === 't9') {
                const list = this.candidates;
                if (list.length) { this.selectCandidate(list[0]); }
                else { this.commitComposingRaw(); }
                return;
            }
            if (this.mode !== 'cn' || !this.composing) { return; }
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
            } else if (this.mode === 'en') {
                this.mode = 'cn';
                this.composing = '';
            } else if (this.mode === 't9') {
                this.commitBest();
                this.mode = 'en';
            } else {
                this.mode = 'en';
            }
            this.t9Digits = '';
            this.$forceUpdate();
        },

        press(key: string) {
            if (key === '中/英') {
                this.toggleMode();
                return;
            }
            if (key === '⇧') {
                this.shift = !this.shift;
                this.$forceUpdate();
                return;
            }
            if (key === '⌫') {
                if (this.mode === 'cn' && this.composing) {
                    this.composing = this.composing.slice(0, -1);
                } else if (this.mode === 't9' && this.t9Digits) {
                    this.t9Digits = this.t9Digits.slice(0, -1);
                } else if (this.cursor > 0) {
                    this.value = this.value.slice(0, this.cursor - 1) + this.value.slice(this.cursor);
                    this.cursor -= 1;
                }
                this.$forceUpdate();
                return;
            }
            if (key === '←') {
                if (this.composing || this.t9Digits) { this.commitBest(); }
                if (this.cursor > 0) { this.cursor -= 1; }
                this.$forceUpdate();
                return;
            }
            if (key === '→') {
                if (this.composing || this.t9Digits) { this.commitBest(); }
                if (this.cursor < this.value.length) { this.cursor += 1; }
                this.$forceUpdate();
                return;
            }
            if (key === '空格') {
                if (this.mode === 'cn' && this.composing) {
                    this.commitBest();
                } else if (this.mode === 't9' && this.t9Digits) {
                    this.commitBest();
                } else {
                    this.insert(' ');
                }
                return;
            }
            if (key === '清') {
                this.value = '';
                this.cursor = 0;
                this.composing = '';
                this.t9Digits = '';
                this.$forceUpdate();
                return;
            }
            if (key === '123') {
                this.commitBest();
                this.mode = 'num';
                this.shift = false;
                this.$forceUpdate();
                return;
            }
            if (key === '#+=') {
                this.commitBest();
                this.mode = 'sym';
                this.shift = false;
                this.$forceUpdate();
                return;
            }
            if (key === 'ABC') {
                this.commitBest();
                this.mode = 'en';
                this.shift = false;
                this.$forceUpdate();
                return;
            }

            if (this.mode === 't9') {
                const digit = key.charAt(0);
                if (digit >= '0' && digit <= '9') {
                    if (this.t9Digits.length < 12) { this.t9Digits += digit; }
                    this.$forceUpdate();
                }
                return;
            }

            const isLetter = key.length === 1 && key >= 'a' && key <= 'z';
            if (isLetter && this.mode === 'cn') {
                if (this.composing.length < 24) { this.composing += key; }
            } else {
                if (this.composing) { this.commitBest(); }
                this.insert(isLetter && this.shift ? key.toUpperCase() : this.labelOf(key));
                if (isLetter) { this.shift = false; }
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
