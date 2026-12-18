// 终端页：真 PTY 交互式终端（/dev/ptmx + /bin/sh -i），右侧 Loli 风格键盘直接向终端发送按键。
// 支持交互式命令、提示符、Ctrl-C、Tab、方向键、中文输入与窗口尺寸自适应。

import { defineComponent } from 'vue';
import { Shell } from 'langningchen';
import { showError, showWarning } from '../../components/ToastMessage';
import { openSystemInput } from '../../utils/systemInput';
import { lookupPinyin, type PinyinCandidate } from '../../utils/pinyinDict';
import { exec } from '../../utils/nativeShell';

export type terminalOptions = {};

interface TermLine {
    type: 'sys' | 'cmd' | 'out' | 'err' | 'rc';
    text: string;
}

const MAX_LINES = 800;
const POLL_INTERVAL = 90;

const LETTER_ROWS: string[][] = [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['⇧', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '⌫'],
    ['中/英', '123', '空格', '执行'],
];

const NUMBER_ROWS: string[][] = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['-', '/', ':', ';', '(', ')', '¥', '&', '@', '"'],
    ['#+=', '.', ',', '?', '!', "'", '⌫'],
    ['中/英', 'ABC', '空格', '执行'],
];

const SYMBOL_ROWS: string[][] = [
    ['[', ']', '{', '}', '#', '%', '^', '*', '+', '='],
    ['_', '\\', '|', '~', '<', '>', '€', '£', '·', '"'],
    ['123', '.', ',', '?', '!', "'", '⌫'],
    ['中/英', 'ABC', '空格', '执行'],
];

const terminal = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<terminalOptions>,
            lines: [] as TermLine[],
            currentLine: '',
            currentChars: [] as string[],
            cursorPos: 0,
            ptyStarted: false,
            ptyRunning: false,
            nativeStale: false,
            pollTimer: null as number | null,
            busyTick: 0,

            kbMode: 'terminal' as 'system' | 'normal' | 'terminal',
            layer: 'abc' as 'abc' | 'num' | 'sym',
            shift: false,
            cnMode: false,
            composing: '',
            ctrlArmed: false,
            fnKeys: ['Ctrl', 'Esc', 'Tab', '↑', '↓', '←', '→', '中断'],
        };
    },

    computed: {
        prompt(): string {
            return 'PTY';
        },

        rows(): string[][] {
            if (this.layer === 'num') { return NUMBER_ROWS; }
            if (this.layer === 'sym') { return SYMBOL_ROWS; }
            return LETTER_ROWS;
        },

        candidates(): PinyinCandidate[] {
            if (!this.cnMode || !this.composing) { return []; }
            return lookupPinyin(this.composing, 10);
        },

        displayDraft(): string {
            if (this.composing) { return `拼音：${this.composing}`; }
            if (!this.ptyRunning) { return '终端未连接'; }
            return '直接输入，或点此用系统键盘';
        },

        statusLabel(): string {
            if (!this.ptyRunning) { return '终端已断开'; }
            return 'PTY 交互终端';
        },

        modeHint(): string {
            if (this.kbMode === 'system') { return '使用系统输入法输入命令'; }
            if (this.cnMode) { return '中文拼音'; }
            return this.shift ? '大写锁定' : '英文输入';
        },
    },

    mounted() {
        this.pushLine('sys', 'Pentool 交互终端（PTY）');
        this.pushLine('sys', '支持交互式命令、Tab 补全、方向键与 Ctrl 组合键');
        this.startPty();
    },

    unmounted() {
        this.onUnload();
    },

    methods: {
        goBack() {
            this.onUnload();
            this.$page.finish();
        },

        onUnload() {
            this.stopPoll();
            if (this.ptyStarted) {
                try { (Shell as any).ptyStop(); } catch { /* 忽略 */ }
            }
            this.ptyStarted = false;
            this.ptyRunning = false;
        },

        startPty() {
            try {
                if (!(Shell as any).ptyStart) {
                    this.nativeStale = true;
                    this.$forceUpdate();
                    throw new Error('检测到旧版原生库仍在运行，请点“重启应用”后重试');
                }
                this.nativeStale = false;
                (Shell as any).ptyStart('/userdisk');
                this.ptyStarted = true;
                this.ptyRunning = true;
                this.currentChars = [];
                this.currentLine = '';
                this.cursorPos = 0;
                this.startPoll();
                this.$forceUpdate();
            } catch (e) {
                this.ptyRunning = false;
                const message = String(e || '终端启动失败');
                this.pushLine('err', message);
                showError(message);
            }
        },

        restartApp() {
            exec(`sh -c 'sleep 2; miniapp_cli start 8001749644971194' > /dev/null 2>&1 &`).catch(() => undefined);
            setTimeout(() => {
                try { $falcon.closeApp(); } catch { /* 忽略 */ }
            }, 300);
        },

        restart() {
            this.stopPoll();
            try { (Shell as any).ptyStop(); } catch { /* 忽略 */ }
            this.ptyStarted = false;
            this.ptyRunning = false;
            this.currentChars = [];
            this.currentLine = '';
            this.cursorPos = 0;
            this.pushLine('sys', '正在重新启动终端…');
            this.startPty();
        },

        startPoll() {
            this.stopPoll();
            this.pollTimer = setTimeout(() => this.poll(), POLL_INTERVAL) as unknown as number;
        },

        stopPoll() {
            if (this.pollTimer !== null) {
                clearTimeout(this.pollTimer);
                this.pollTimer = null;
            }
        },

        async poll() {
            if (!this.ptyStarted) { return; }
            try {
                const chunk = (Shell as any).ptyRead();
                if (chunk) {
                    this.consumeOutput(String(chunk));
                    this.busyTick = 0;
                }
                this.busyTick += 1;
                if (this.busyTick >= 5) {
                    this.busyTick = 0;
                    const alive = !!(Shell as any).ptyAlive();
                    if (!alive && this.ptyRunning) {
                        this.ptyRunning = false;
                        this.flushCurrentLine();
                        this.pushLine('sys', '[终端进程已退出]');
                        this.$forceUpdate();
                        return;
                    }
                }
            } catch (e) {
                this.ptyRunning = false;
                this.pushLine('err', String(e || '终端读取失败'));
                this.$forceUpdate();
                return;
            }
            if (this.ptyStarted) {
                this.pollTimer = setTimeout(() => this.poll(), POLL_INTERVAL) as unknown as number;
            }
        },

        flushCurrentLine() {
            const text = this.currentChars.join('');
            if (text.length || this.currentLine.length) {
                if (this.lines.length >= MAX_LINES) { this.lines.shift(); }
                this.lines.push({ type: 'out', text: text || ' ' });
            }
            this.currentChars = [];
            this.currentLine = '';
            this.cursorPos = 0;
        },

        consumeOutput(chunk: string) {
            const chars = this.currentChars;
            let cursor = this.cursorPos;
            const text = String(chunk || '');
            for (let i = 0; i < text.length; i += 1) {
                const ch = text.charAt(i);
                if (ch === '\u001b') {
                    const next = text.charAt(i + 1);
                    if (next === '[') {
                        i += 2;
                        while (i < text.length) {
                            const code = text.charCodeAt(i);
                            if (code >= 0x40 && code <= 0x7e) { break; }
                            i += 1;
                        }
                    } else if (next === ']') {
                        i += 2;
                        while (i < text.length) {
                            if (text.charAt(i) === '\u0007') { break; }
                            if (text.charAt(i) === '\u001b' && text.charAt(i + 1) === '\\') { i += 1; break; }
                            i += 1;
                        }
                    } else {
                        i += 1;
                    }
                    continue;
                }
                if (ch === '\r') {
                    cursor = 0;
                    continue;
                }
                if (ch === '\n') {
                    const line = chars.join('');
                    if (this.lines.length >= MAX_LINES) { this.lines.shift(); }
                    this.lines.push({ type: 'out', text: line });
                    chars.length = 0;
                    cursor = 0;
                    continue;
                }
                if (ch === '\b' || ch === '\u007f') {
                    if (cursor > 0) {
                        cursor -= 1;
                        if (cursor < chars.length) { chars.splice(cursor, 1); }
                    }
                    continue;
                }
                if (ch === '\t') {
                    const spaces = 8 - (cursor % 8);
                    for (let s = 0; s < spaces; s += 1) {
                        if (cursor < chars.length) { chars[cursor] = ' '; } else { chars.push(' '); }
                        cursor += 1;
                    }
                    continue;
                }
                const code = ch.charCodeAt(0);
                if (code < 32) { continue; }
                if (cursor < chars.length) { chars[cursor] = ch; } else { chars.push(ch); }
                cursor += 1;
            }
            this.currentChars = chars;
            this.cursorPos = cursor;
            this.currentLine = chars.join('');
            this.$forceUpdate();
            this.scrollToBottom();
        },

        pushLine(type: TermLine['type'], text: string) {
            String(text || '').split('\n').forEach((part) => {
                if (this.lines.length >= MAX_LINES) { this.lines.shift(); }
                this.lines.push({ type, text: part.length ? part : ' ' });
            });
            this.$forceUpdate();
            this.scrollToBottom();
        },

        scrollToBottom() {
            const doScroll = () => {
                const anchor = this.$refs.bottomAnchor as any;
                const scroller = this.$refs.outputScroller as any;
                const dom: any = (typeof $dom !== 'undefined' ? $dom : (globalThis as any).$dom);
                try {
                    if (dom && typeof dom.scrollToElement === 'function' && anchor) {
                        dom.scrollToElement(anchor, { offset: 0, animated: false });
                    } else if (scroller && typeof scroller.scrollTo === 'function') {
                        scroller.scrollTo({ offset: 1000000, x: 0, y: 1000000, animated: false });
                    }
                } catch {
                    // 忽略滚动异常
                }
            };
            [0, 50, 160].forEach((delay) => setTimeout(doScroll, delay));
        },

        clearOutput() {
            this.lines = [];
            this.$forceUpdate();
            this.sendRaw('\u000c');
        },

        sendRaw(data: string) {
            if (!data) { return; }
            if (!this.ptyRunning) {
                showWarning('终端未连接，请点击右上角“重”');
                return;
            }
            try {
                (Shell as any).ptyWrite(data);
            } catch (e) {
                showError(String(e || '发送失败'));
            }
        },

        editCommand() {
            openSystemInput(
                () => '',
                (value) => {
                    if (value) { this.sendRaw(value + '\r'); }
                }
            );
        },

        setKbMode(mode: 'system' | 'normal' | 'terminal') {
            this.kbMode = mode;
            this.composing = '';
            this.ctrlArmed = false;
            this.$forceUpdate();
        },

        openSysKeyboard() {
            this.editCommand();
        },

        backspace() {
            if (this.cnMode && this.composing) {
                this.composing = this.composing.slice(0, -1);
                this.$forceUpdate();
                return;
            }
            this.sendRaw('\u007f');
        },

        commitComposingRaw() {
            if (!this.composing) { return; }
            const raw = this.composing;
            this.composing = '';
            this.sendRaw(raw);
            this.$forceUpdate();
        },

        selectCandidate(candidate: PinyinCandidate) {
            if (!candidate) { return; }
            this.sendRaw(candidate.text);
            this.composing = this.composing.slice(candidate.consume);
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

        toggleShift() {
            this.shift = !this.shift;
            this.$forceUpdate();
        },

        toggleCn() {
            if (this.cnMode) {
                this.commitBest();
                this.cnMode = false;
            } else {
                this.cnMode = true;
                this.composing = '';
            }
            this.$forceUpdate();
        },

        labelOf(key: string): string {
            if (key.length === 1 && key >= 'a' && key <= 'z') {
                return this.shift ? key.toUpperCase() : key;
            }
            return key;
        },

        keyClass(key: string): string {
            if (key === '空格') { return 'kb-key kb-key-space'; }
            if (key === '执行') { return 'kb-key kb-key-enter'; }
            if (key === '⇧') { return 'kb-key kb-key-shift' + (this.shift ? ' kb-key-shift-on' : ''); }
            if (key === '⌫') { return 'kb-key kb-key-del'; }
            if (key === '123' || key === 'ABC' || key === '#+=' || key === '中/英') {
                return 'kb-key kb-key-layer' + (key === '中/英' && this.cnMode ? ' kb-key-layer-on' : '');
            }
            return 'kb-key';
        },

        pressKey(key: string) {
            if (key === '执行') {
                if (this.composing) { this.commitBest(); }
                this.sendRaw('\r');
                return;
            }
            if (key === '中/英') {
                this.toggleCn();
                return;
            }
            if (key === '⇧') {
                this.toggleShift();
                return;
            }
            if (key === '⌫') {
                this.backspace();
                return;
            }
            if (key === '空格') {
                if (this.cnMode && this.composing) {
                    this.commitBest();
                } else {
                    this.sendRaw(' ');
                }
                return;
            }
            if (key === '123') {
                if (this.composing) { this.commitBest(); }
                this.layer = 'num';
                this.shift = false;
                this.$forceUpdate();
                return;
            }
            if (key === '#+=') {
                if (this.composing) { this.commitBest(); }
                this.layer = 'sym';
                this.shift = false;
                this.$forceUpdate();
                return;
            }
            if (key === 'ABC') {
                if (this.composing) { this.commitBest(); }
                this.layer = 'abc';
                this.shift = false;
                this.$forceUpdate();
                return;
            }

            if (this.ctrlArmed) {
                this.ctrlArmed = false;
                const lower = key.toLowerCase();
                if (lower.length === 1) {
                    const code = lower.charCodeAt(0) & 0x1f;
                    this.sendRaw(String.fromCharCode(code));
                }
                this.$forceUpdate();
                return;
            }

            const isLetter = key.length === 1 && key >= 'a' && key <= 'z';
            if (isLetter && this.cnMode) {
                if (this.composing.length < 24) { this.composing += key; }
            } else {
                if (this.composing) { this.commitBest(); }
                this.sendRaw(isLetter && this.shift ? key.toUpperCase() : this.labelOf(key));
                if (isLetter) { this.shift = false; }
            }
            this.$forceUpdate();
        },

        pressFn(key: string) {
            if (key === 'Ctrl') {
                this.ctrlArmed = !this.ctrlArmed;
                this.$forceUpdate();
                return;
            }
            if (key === '中断') {
                this.sendRaw('\u0003');
                return;
            }
            if (key === 'Esc') {
                if (this.composing) { this.composing = ''; } else { this.sendRaw('\u001b'); }
                this.$forceUpdate();
                return;
            }
            if (key === 'Tab') {
                if (this.composing) { this.commitBest(); } else { this.sendRaw('\t'); }
                return;
            }
            if (key === '↑') { this.sendRaw('\u001b[A'); return; }
            if (key === '↓') { this.sendRaw('\u001b[B'); return; }
            if (key === '←') { this.sendRaw('\u001b[D'); return; }
            if (key === '→') { this.sendRaw('\u001b[C'); return; }
        },

        fnClass(key: string): string {
            if (key === '中断') { return 'fn-key fn-key-kill'; }
            if (key === 'Ctrl' && this.ctrlArmed) { return 'fn-key fn-key-on'; }
            return 'fn-key';
        },
    },
});

export default terminal;
