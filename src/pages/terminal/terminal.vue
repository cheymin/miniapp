<!--
    Copyright (C) 2025 Langning Chen

    This file is part of miniapp.

    miniapp is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    miniapp is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with miniapp.  If not, see <https://www.gnu.org/licenses/>.
-->

<template>
    <div>
        <div class="container term">
            <div class="term-head">
                <text class="term-title">Terminal</text>
                <text class="term-cwd">{{ cwd }}</text>
                <text @click="clearOutput" class="term-head-btn">清</text>
                <text @click="goBack" class="term-head-btn">返</text>
            </div>

            <scroller ref="outputScroller" class="term-output" scroll-direction="vertical"
                :show-scrollbar="true">
                <text v-for="(line, index) in lines" :key="index"
                    :class="'term-line term-line-' + line.type">{{ line.text }}</text>
            </scroller>

            <div v-if="busy" class="term-busy-row">
                <text class="term-busy">执行中（可中断）…</text>
                <text class="term-kill" @click="interrupt">中断</text>
            </div>

            <div class="term-input-row">
                <div class="term-linebox" @click="editCommand">
                    <text class="term-prompt" lines="1">{{ prompt }}</text>
                    <text :class="'term-draft' + (draft ? '' : ' term-draft-empty')" lines="1">{{ draft || '点击输入命令' }}</text>
                    <text v-if="!busy" class="term-caret">▌</text>
                </div>
                <text class="term-action" @click="historyUp">↑</text>
                <text class="term-action" @click="historyDown">↓</text>
                <text :class="'term-action term-action-run' + (busy ? ' term-action-disabled' : '')"
                    @click="submit">执行</text>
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
}
</script>
