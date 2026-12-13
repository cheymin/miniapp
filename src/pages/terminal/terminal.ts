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
import { exec, shellQuote } from '../../utils/nativeShell';

export type terminalOptions = {};

interface TermLine {
    type: 'sys' | 'cmd' | 'out' | 'err' | 'rc';
    text: string;
}

const MAX_LINES = 400;
const MAX_HISTORY = 100;
const RC_MARK = '__CHEYMIN_RC__:';
const PWD_MARK = '__CHEYMIN_PWD__:';
const OUT_PATH = '/tmp/cheymin-term-out.log';
const PID_PATH = '/tmp/cheymin-term.pid';
const POLL_INTERVAL = 300;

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
            history: [] as string[],
            historyIndex: -1,
            historyDraft: '',
            lines: [] as TermLine[],
            startedAt: 0,
            pollTimer: null as number | null,
            killRequested: false,
        };
    },

    computed: {
        prompt(): string {
            return `${this.user}@${this.host}:${this.cwd}$`;
        },
    },

    mounted() {
        this.pushLine('sys', 'Cheymin Terminal —— 输入命令后按“确定”执行');
        this.pushLine('sys', '支持 cd / 管道 / 重定向；↑ ↓ 调历史，help 查看帮助');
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
                const scroller = this.$refs.outputScroller as any;
                if (!scroller) { return; }
                try {
                    if (typeof scroller.scrollTo === 'function') {
                        scroller.scrollTo({ offset: 1000000, x: 0, y: 1000000, animated: false });
                    } else if (scroller.$el && typeof scroller.$el.scrollTo === 'function') {
                        scroller.$el.scrollTo({ offset: 1000000, x: 0, y: 1000000, animated: false });
                    }
                } catch {
                    // 忽略滚动异常
                }
            };
            [0, 60, 200].forEach((delay) => setTimeout(doScroll, delay));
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
                    this.historyIndex = -1;
                    this.$forceUpdate();
                }
            );
        },

        async submit() {
            const command = (this.draft || '').trim();
            if (!command || this.busy) { return; }
            this.draft = '';
            this.historyIndex = -1;
            await this.run(command);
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
            this.$forceUpdate();
        },

        localHelp() {
            this.pushLine('sys', 'cd <路径>        切换目录（支持 ~ 和 ..）');
            this.pushLine('sys', 'ls / cat / ps     普通 Shell 命令');
            this.pushLine('sys', 'history           查看历史命令');
            this.pushLine('sys', 'clear             清屏');
            this.pushLine('sys', 'up / down         调出上一条 / 下一条历史');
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
            if (cmd === 'up') {
                this.historyUp();
                return;
            }
            if (cmd === 'down') {
                this.historyDown();
                return;
            }

            if (this.history[this.history.length - 1] !== cmd) {
                this.history.push(cmd);
                if (this.history.length > MAX_HISTORY) { this.history.shift(); }
            }

            this.pushLine('cmd', `${this.prompt} ${cmd}`);
            this.busy = true;
            this.killRequested = false;
            this.startedAt = Date.now();
            this.$forceUpdate();

            // 后台执行 + 轮询输出：交互式命令不会把界面卡在“执行中”，可随时中断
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
            const body: string[] = [];
            String(output || '').split('\n').forEach((line) => {
                if (line.indexOf(RC_MARK) === 0) {
                    rc = Number(line.slice(RC_MARK.length)) || 0;
                    return;
                }
                if (line.indexOf(PWD_MARK) === 0) {
                    const value = line.slice(PWD_MARK.length).trim();
                    if (value.charAt(0) === '/') { nextCwd = value.replace(/\/+$/, '') || '/'; }
                    return;
                }
                body.push(line);
            });

            const text = body.join('\n').replace(/\s+$/, '');
            if (text) { this.pushLine('out', text); }
            this.cwd = nextCwd;

            const cost = Date.now() - this.startedAt;
            if (this.killRequested) {
                this.pushLine('rc', `[已中断 · ${cost}ms]`);
            } else if (rc !== 0) {
                this.pushLine('rc', `[exit ${rc} · ${cost}ms]`);
            }

            this.busy = false;
            this.killRequested = false;
            this.pollTimer = null;
            this.$forceUpdate();
        },

        async interrupt() {
            if (!this.busy) { return; }
            this.killRequested = true;
            const pidRaw = await exec(`cat ${shellQuote(PID_PATH)} 2>/dev/null`);
            const pid = (pidRaw || '').trim();
            if (pid) {
                await exec(
                    `kill -9 -${pid} 2>/dev/null; ` +
                    `pkill -9 -P ${pid} 2>/dev/null; ` +
                    `kill -9 ${pid} 2>/dev/null; true`
                );
            }
            this.pushLine('sys', '正在中断…');
        },
    },
});

export default terminal;
