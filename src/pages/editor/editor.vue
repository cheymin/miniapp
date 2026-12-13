<template>
    <div>
        <div class="container ed">
            <div class="ed-top">
                <text class="ed-btn" @click="goBack">返回</text>
                <text class="ed-name">{{ name }}</text>
                <text class="ed-summary">{{ summary }}</text>
                <text class="ed-btn" @click="addLine">加行</text>
                <text class="ed-btn ed-btn-danger" @click="deleteLine">删行</text>
                <text class="ed-btn ed-btn-primary" @click="save">{{ saving ? '保存中' : '保存' }}</text>
            </div>

            <scroller class="ed-list" scroll-direction="vertical">
                <div v-for="(line, index) in visibleLines" :key="index"
                    :class="'ed-row' + (index === selected ? ' ed-row-active' : '')"
                    @click="editLine(index)">
                    <text class="ed-no">{{ index + 1 }}</text>
                    <text class="ed-text">{{ line || ' ' }}</text>
                </div>
                <text v-if="loading" class="ed-hint">读取中…</text>
                <text v-if="lines.length > visibleLines.length" class="ed-hint">内容过长，仅显示前 {{ visibleLines.length }} 行</text>
                <text v-if="status" class="ed-hint">{{ status }}</text>
            </scroller>
        </div>
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('editor.less');
</style>

<script>
import ToastMessage from '../../components/ToastMessage.vue';
import editor from './editor';
export default {
    ...editor,
    components: {
        ToastMessage
    }
}
</script>
