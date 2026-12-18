<template>
    <div>
        <div class="container term-root">
            <!-- 左侧终端 -->
            <div class="term-panel">
                <div class="term-statusbar">
                    <div :class="'st-dot' + (ptyRunning ? '' : ' st-dot-busy')"></div>
                    <text class="st-label" lines="1">{{ statusLabel }}</text>
                    <text class="st-btn" @click="restart">重</text>
                    <text class="st-btn" @click="clearOutput">清</text>
                    <text class="st-btn" @click="goBack">返</text>
                </div>

                <div v-if="nativeStale" class="term-stale">
                    <text class="term-stale-text" lines="2">当前仍加载着旧版原生库，需要重启应用才能启用 PTY 终端</text>
                    <text class="term-stale-btn" @click="restartApp">重启应用</text>
                </div>

                <scroller ref="outputScroller" class="term-screen" scroll-direction="vertical"
                    :show-scrollbar="true">
                    <text v-for="(line, index) in lines" :key="index"
                        :class="'term-line term-line-' + line.type">{{ line.text }}</text>
                    <text v-if="currentLine" class="term-line term-line-out">{{ currentLine }}</text>
                    <div ref="bottomAnchor" class="term-anchor"></div>
                </scroller>

                <div class="input-preview" @click="editCommand">
                    <text class="input-prompt" lines="1">{{ prompt }}</text>
                    <text class="input-text" lines="1">{{ displayDraft }}</text>
                    <text v-if="ptyRunning" class="input-kill" @click.stop="pressFn('中断')">中断</text>
                </div>
            </div>

            <!-- 右侧键盘 -->
            <div class="kb-panel">
                <div class="kb-mode-row">
                    <text :class="'kb-mode-btn' + (kbMode === 'system' ? ' kb-mode-on' : '')"
                        @click="setKbMode('system')">系统</text>
                    <text :class="'kb-mode-btn' + (kbMode === 'normal' ? ' kb-mode-on' : '')"
                        @click="setKbMode('normal')">普通</text>
                    <text :class="'kb-mode-btn' + (kbMode === 'terminal' ? ' kb-mode-on' : '')"
                        @click="setKbMode('terminal')">终端</text>
                    <text class="kb-mode-hint" lines="1">{{ modeHint }}</text>
                </div>

                <div v-if="kbMode === 'system'" class="kb-placeholder">
                    <text class="kb-placeholder-t">点击下方按钮打开系统键盘</text>
                    <text class="kb-open-btn" @click="openSysKeyboard">打开系统键盘</text>
                </div>

                <div v-else class="kb-body">
                    <div v-if="kbMode === 'terminal'" class="fn-row">
                        <text v-for="(key, idx) in fnKeys" :key="idx"
                            :class="fnClass(key)" @click="pressFn(key)">{{ key }}</text>
                    </div>

                    <div class="kb-candidates">
                        <text class="kb-composing" lines="1">{{ composing || (cnMode ? '拼音' : '') }}</text>
                        <scroller class="kb-cand-scroll" scroll-direction="horizontal" :show-scrollbar="false">
                            <text v-for="(item, index) in candidates" :key="index" class="kb-cand"
                                @click="selectCandidate(item)">{{ item.text }}</text>
                        </scroller>
                        <text v-if="composing" class="kb-cand-raw" @click="commitComposingRaw">原</text>
                    </div>

                    <div class="kb-rows">
                        <div v-for="(row, rowIndex) in rows" :key="rowIndex" class="kb-row">
                            <text v-for="(key, keyIndex) in row" :key="rowIndex + '-' + keyIndex"
                                :class="keyClass(key)" @click="pressKey(key)">{{ labelOf(key) }}</text>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('terminal.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import terminal from './terminal';
export default {
    ...terminal,
    components: {
        ToastMessage
    }
};
</script>
