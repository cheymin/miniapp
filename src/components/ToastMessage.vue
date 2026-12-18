<template>
    <div v-if="isVisible" class="toast-mask" @click="onToastClick">
        <div :class="'toast-dialog toast-' + type" @click.stop>
            <div class="toast-head">
                <text :class="'toast-badge toast-badge-' + type">{{ badge }}</text>
                <text class="toast-title">{{ title }}</text>
            </div>
            <text class="toast-text">{{ message }}</text>
            <div class="toast-actions">
                <text class="toast-btn" @click.stop="onToastClick">确定</text>
            </div>
        </div>
    </div>
</template>

<style lang="less" scoped>
.toast-mask {
    position: fixed;
    left: 0;
    top: 0;
    right: 0;
    bottom: 0;
    width: 560px;
    height: 170px;
    background-color: rgba(0, 0, 0, 0.62);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
}

.toast-dialog {
    width: 300px;
    max-height: 150px;
    padding: 10px 12px;
    background-color: #1c1c1e;
    border-width: 1px;
    border-color: #3a3a3c;
    border-radius: 14px;
    display: flex;
    flex-direction: column;
}

.toast-head {
    display: flex;
    flex-direction: row;
    align-items: center;
}

.toast-badge {
    height: 18px;
    line-height: 18px;
    padding: 0 7px;
    margin-right: 6px;
    font-size: 9px;
    font-weight: bold;
    border-radius: 6px;
    color: #ffffff;
    background-color: #0a84ff;
}

.toast-badge-success {
    background-color: #34c759;
}

.toast-badge-error {
    background-color: #ff453a;
}

.toast-badge-warning {
    background-color: #ff9f0a;
}

.toast-badge-info {
    background-color: #0a84ff;
}

.toast-title {
    font-size: 13px;
    font-weight: bold;
    color: #f5f5f7;
}

.toast-text {
    margin-top: 6px;
    font-size: 11px;
    line-height: 17px;
    color: #c7c7cc;
}

.toast-actions {
    margin-top: 8px;
    display: flex;
    flex-direction: row;
    justify-content: flex-end;
}

.toast-btn {
    height: 24px;
    padding: 0 16px;
    line-height: 24px;
    text-align: center;
    font-size: 11px;
    font-weight: bold;
    color: #ffffff;
    background-color: #0a84ff;
    border-radius: 8px;
}
</style>

<script>
import ToastMessageComponent from './ToastMessage';
export default ToastMessageComponent;
</script>
