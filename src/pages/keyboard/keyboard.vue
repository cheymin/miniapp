<template>
    <div class="container kb">
        <div class="kb-preview">
            <text class="kb-text" lines="1">{{ display }}</text>
            <text class="kb-hint">{{ hint }}</text>
            <text class="kb-cancel" @click="cancel">取消</text>
        </div>

        <div v-for="(row, rowIndex) in rows" :key="rowIndex" class="kb-row">
            <text v-for="(key, keyIndex) in row" :key="rowIndex + '-' + keyIndex"
                :class="keyClass(key)" @click="press(key)">{{ labelOf(key) }}</text>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('keyboard.less');
</style>
