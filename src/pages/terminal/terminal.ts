// 终端页：移植 LoliAPP ShellTool 的双栏布局（左侧终端 + 右侧键盘）。
// 支持终端/普通/系统三种键盘模式、拼音候选、Ctrl/Esc/Tab/方向键、历史记录与中断。

import { defineComponent } from 'vue';
import { showError } from '../../components/ToastMessage';
import { openSystemInput } from '../../utils/systemInput';
import { exec, readText, shellQuote, writeText } from '../../utils/nativeShell';
import { lookupPinyin, type PinyinCandidate } from '../../utils/pinyinDict';

export type terminalOptions = {};

interface TermLine {
    type: 'sys' | 'cmd' | 'out' | 'err' | 'rc';
    text: string;
}

const MAX_LINES = 600;
const MAX_HISTORY = 100;
const RC_MARK = '__CHEYMIN_RC__:';
const PWD_MARK = '__CHEYMIN_PWD__:';
const OUT_PATH = '/tmp/cheymin-term-out.log';
const PID_PATH = '/tmp/cheymin-term.pid';
const HISTORY_PATH = '/userdisk/.cheymin/terminal_history.json';
const POLL_INTERVAL = 260;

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

function stripAnsi(value: string): string {
    return String(value || '').replace(/\u001b\[[0-9;]*m/g, '');
}

const terminal = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<terminalOptions>,
            cwd: '/userdisk',
            user: 'root',
            host: 'cheymin',
            busy: false,
            draft: '',
            cursor: 0,
            history: [] as string[],
            historyIndex: -1,
            historyDraft: '',
            lines: [] as TermLine[],
            startedAt: 0,
            pollTimer: null as number | null,
            killRequested: false,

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
            return `${this.user}@${this.host}:${this.cwd}$`;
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
            return this.draft || '';
        },

        statusLabel(): string {
            if (this.busy) { return '执行中'; }
            return '终端就绪';
        },

        modeHint(): string {
            if (this.kbMode === 'system') { return '使用系统输入法输入命令'; }
            if (this.cnMode) { return '中文拼音'; }
            return this.shift ? '大写锁定' : '英文输入';
        },
    },

    mounted() {
        this.pushLine('sys', 'Pentool Terminal —— Loli 风格终端');
        this.pushLine('sys', '支持 cd / 管道 / 重定向；Ctrl-C 中断，↑↓ 历史，help 帮助');
        this.loadHistory();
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
            if (this.pollTimer !== null) {
                clearTimeout(this.pollTimer);
                this.pollTimer = null;
            }
            if (!this.busy) { return; }
            this.busy = false;
            const pidFile = shellQuote(PID_PATH);
            exec(
                `p=$(cat ${pidFile} 2>/dev/null); ` +
                `[ -n "$p" ] && { kill -9 -$p 2>/dev/null; pkill -9 -P $p 2>/dev/null; kill -9 $p 2>/dev/null; }; ` +
                `rm -f ${pidFile} ${shellQuote(OUT_PATH)}; true`
            ).catch(() => undefined);
        },

        async loadHistory() {
            try {
                const raw = await readText(HISTORY_PATH);
                if (!raw || raw.charAt(0) !== '[') { return; }
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    this.history = parsed.filter((item) => typeof item === 'string').slice(-MAX_HISTORY);
                }
            } catch {
                // 首次运行没有历史文件
            }
        },

        saveHistory() {
            writeText(HISTORY_PATH, JSON.stringify(this.history.slice(-MAX_HISTORY))).catch(() => undefined);
        },

        pushLine(type: TermLine['type'], text: string) {
            const raw = stripAnsi(text);
            raw.split('\n').forEach((part) => {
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
        },

        editCommand() {
            if (this.busy) { return; }
            openSystemInput(
                () => this.draft,
                (value) => {
                    this.draft = value;
                    this.cursor = value.length;
                    this.historyIndex = -1;
                    this.$forceUpdate();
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

        insertText(text: string) {
            if (!text) { return; }
            const at = Math.max(0, Math.min(this.cursor, this.draft.length));
            this.draft = this.draft.slice(0, at) + text + this.draft.slice(at);
            this.cursor = at + text.length;
            this.$forceUpdate();
        },

        backspace() {
            if (this.cnMode && this.composing) {
                this.composing = this.composing.slice(0, -1);
                this.$forceUpdate();
                return;
            }
            if (this.cursor <= 0) { return; }
            const at = this.cursor;
            this.draft = this.draft.slice(0, at - 1) + this.draft.slice(at);
            this.cursor = at - 1;
            this.$forceUpdate();
        },

        moveCursor(delta: number) {
            if (this.composing) { this.commitBest(); }
            const next = this.cursor + delta;
            if (next >= 0 && next <= this.draft.length) {
                this.cursor = next;
                this.$forceUpdate();
            }
        },

        commitComposingRaw() {
            if (!this.composing) { return; }
            const raw = this.composing;
            this.composing = '';
            this.insertText(raw);
        },

        selectCandidate(candidate: PinyinCandidate) {
            if (!candidate) { return; }
            this.insertText(candidate.text);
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
                this.submit();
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
                    this.insertText(' ');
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
                if (key === 'c') { this.interrupt(); }
                else if (key === 'l') { this.clearOutput(); }
                else if (key === 'u') { this.draft = ''; this.cursor = 0; }
                this.$forceUpdate();
                return;
            }

            const isLetter = key.length === 1 && key >= 'a' && key <= 'z';
            if (isLetter && this.cnMode) {
                if (this.composing.length < 24) { this.composing += key; }
            } else {
                if (this.composing) { this.commitBest(); }
                this.insertText(isLetter && this.shift ? key.toUpperCase() : this.labelOf(key));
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
                this.interrupt();
                return;
            }
            if (key === 'Esc') {
                if (this.composing) { this.composing = ''; }
                else { this.draft = ''; this.cursor = 0; }
                this.$forceUpdate();
                return;
            }
            if (key === 'Tab') {
                if (this.composing) { this.commitBest(); }
                this.insertText('  ');
                return;
            }
            if (key === '↑') { this.historyUp(); return; }
            if (key === '↓') { this.historyDown(); return; }
            if (key === '←') { this.moveCursor(-1); return; }
            if (key === '→') { this.moveCursor(1); return; }
        },

        fnClass(key: string): string {
            if (key === '中断') { return 'fn-key fn-key-kill'; }
            if (key === 'Ctrl' && this.ctrlArmed) { return 'fn-key fn-key-on'; }
            return 'fn-key';
        },

        historyUp() {
            if (this.busy || !this.history.length) { return; }
            if (this.historyIndex < 0) {
                this.historyDraft = this.draft;
                this.historyIndex = this.history.length - 1;
            } else if (this.historyIndex > 0) {
                this.historyIndex -= 1;
            }
            this.draft = this.history[this.historyIndex];
            this.cursor = this.draft.length;
            this.composing = '';
            this.$forceUpdate();
        },

        historyDown() {
            if (this.busy || this.historyIndex < 0) { return; }
            if (this.historyIndex < this.history.length - 1) {
                this.historyIndex += 1;
                this.draft = this.history[this.historyIndex];
            } else {
                this.historyIndex = -1;
                this.draft = this.historyDraft;
            }
            this.cursor = this.draft.length;
            this.composing = '';
            this.$forceUpdate();
        },

        localHelp() {
            this.pushLine('sys', 'cd <路径>        切换目录（支持 ~ 和 ..）');
            this.pushLine('sys', 'ls / cat / ps     普通 Shell 命令');
            this.pushLine('sys', 'history           查看历史命令');
            this.pushLine('sys', 'clear             清屏');
            this.pushLine('sys', '↑ ↓               调出上一条 / 下一条历史');
            this.pushLine('sys', 'Ctrl + C          中断当前命令');
        },

        async submit() {
            if (this.busy) { return; }
            if (this.composing) { this.commitBest(); }
            const command = (this.draft || '').trim();
            if (!command) { return; }
            this.draft = '';
            this.cursor = 0;
            this.historyIndex = -1;
            this.ctrlArmed = false;
            await this.run(command);
        },

        async run(command: string) {
            const cmd = command.trim();
            if (!cmd || this.busy) { return; }

            if (cmd === 'clear' || cmd === 'cls') {
                this.clearOutput();
                return;
            }
            if (cmd === 'help') {
                this.pushLine('cmd', `${this.prompt} ${cmd}`);
                this.localHelp();
                return;
            }
            if (cmd === 'history') {
                this.pushLine('cmd', `${this.prompt} ${cmd}`);
                if (!this.history.length) { this.pushLine('out', '(空)'); }
                this.history.forEach((item, index) => {
                    this.pushLine('out', `${String(index + 1).padStart(3, ' ')}  ${item}`);
                });
                return;
            }

            if (this.history[this.history.length - 1] !== cmd) {
                this.history.push(cmd);
                if (this.history.length > MAX_HISTORY) { this.history.shift(); }
                this.saveHistory();
            }

            this.pushLine('cmd', `${this.prompt} ${cmd}`);
            this.busy = true;
            this.killRequested = false;
            this.startedAt = Date.now();
            this.$forceUpdate();

            const script = [
                `cd ${shellQuote(this.cwd)} 2>/dev/null`,
                `${cmd} < /dev/null > ${shellQuote(OUT_PATH)} 2>&1`,
                `__cheymin_rc=$?`,
                `echo "${RC_MARK}$__cheymin_rc" >> ${shellQuote(OUT_PATH)}`,
                `echo "${PWD_MARK}$(pwd)" >> ${shellQuote(OUT_PATH)}`,
            ].join('; ');

            try {
                await exec(
                    `rm -f ${shellQuote(OUT_PATH)} ${shellQuote(PID_PATH)}; ` +
                    `sh -c ${shellQuote(script)} >/dev/null 2>&1 & ` +
                    `echo $! > ${shellQuote(PID_PATH)}`
                );
                this.pollTimer = setTimeout(() => this.pollRun(), POLL_INTERVAL) as unknown as number;
            } catch (e) {
                this.busy = false;
                this.pushLine('err', String(e || '命令执行失败'));
                showError('命令执行失败');
                this.$forceUpdate();
            }
        },

        async pollRun() {
            if (!this.busy) { return; }
            const pidRaw = await exec(`cat ${shellQuote(PID_PATH)} 2>/dev/null`);
            const pid = (pidRaw || '').trim();
            let alive = false;
            if (pid) {
                const check = await exec(`kill -0 ${pid} 2>/dev/null && echo yes`);
                alive = (check || '').indexOf('yes') >= 0;
            }
            if (alive) {
                this.pollTimer = setTimeout(() => this.pollRun(), POLL_INTERVAL) as unknown as number;
                return;
            }

            const output = await exec(`cat ${shellQuote(OUT_PATH)} 2>/dev/null`);
            await exec(`rm -f ${shellQuote(OUT_PATH)} ${shellQuote(PID_PATH)}`);

            let rc = 0;
            let nextCwd = this.cwd;
            const kept: string[] = [];
            String(output || '').split('\n').forEach((line) => {
                if (line.indexOf(RC_MARK) === 0) {
                    rc = Number(line.slice(RC_MARK.length)) || 0;
                    return;
                }
                if (line.indexOf(PWD_MARK) === 0) {
                    const pwd = line.slice(PWD_MARK.length).trim();
                    if (pwd) { nextCwd = pwd; }
                    return;
                }
                kept.push(line);
            });

            const text = kept.join('\n').replace(/\n+$/, '');
            if (text) { this.pushLine(rc === 0 ? 'out' : 'err', text); }
            if (rc !== 0) { this.pushLine('rc', `[退出码 ${rc}]`); }
            this.cwd = nextCwd;
            this.busy = false;
            this.$forceUpdate();
            this.scrollToBottom();
        },

        interrupt() {
            if (!this.busy) { return; }
            this.killRequested = true;
            this.pushLine('sys', '^C 正在中断当前命令…');
            const pidFile = shellQuote(PID_PATH);
            exec(
                `p=$(cat ${pidFile} 2>/dev/null); ` +
                `[ -n "$p" ] && { kill -INT -$p 2>/dev/null; pkill -INT -P $p 2>/dev/null; sleep 0.2; ` +
                `kill -9 -$p 2>/dev/null; pkill -9 -P $p 2>/dev/null; kill -9 $p 2>/dev/null; }; true`
            ).then(() => {
                this.busy = false;
                this.$forceUpdate();
            }).catch(() => {
                this.busy = false;
                this.$forceUpdate();
            });
        },
    },
});

export default terminal;
