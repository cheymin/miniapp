<template>
    <div class="container kb">
        <div class="kb-left">
            <text class="kb-hint" lines="1">{{ hint }}</text>
            <scroller class="kb-value" scroll-direction="vertical" :show-scrollbar="false">
                <text class="kb-text">{{ display }}</text>
            </scroller>
            <div class="kb-cursor-row">
                <text class="kb-arrow" @click="press('←')">←</text>
                <text class="kb-pos">{{ cursor }}/{{ value.length }}</text>
                <text class="kb-arrow" @click="press('→')">→</text>
            </div>
            <div class="kb-left-actions">
                <text class="kb-left-btn" @click="cancel">取消</text>
                <text class="kb-left-btn kb-left-ok" @click="confirm">确定</text>
            </div>
        </div>

        <div class="kb-right">
            <div class="kb-tabs">
                <text v-for="tab in modeTabs" :key="tab.id" :class="tabClass(tab.id)"
                    @click="setMode(tab.id)">{{ tab.label }}</text>
            </div>

            <div class="kb-candidates">
                <text class="kb-composing" lines="1">{{ composingText }}</text>
                <scroller class="kb-cand-scroll" scroll-direction="horizontal" :show-scrollbar="false">
                    <text v-for="(item, index) in candidates" :key="index" class="kb-cand"
                        @click="selectCandidate(item)">{{ item.text }}</text>
                </scroller>
                <text v-if="composing || t9Digits" class="kb-cand-raw" @click="commitComposingRaw">原</text>
            </div>

            <div class="kb-rows">
                <div v-for="(row, rowIndex) in rows" :key="rowIndex" class="kb-row">
                    <text v-for="(key, keyIndex) in row" :key="rowIndex + '-' + keyIndex"
                        :class="keyClass(key)" @click="press(key)">{{ labelOf(key) }}</text>
                </div>
            </div>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('keyboard.less');
</style>

<script>
import keyboard from './keyboard';
export default keyboard;
</script>
