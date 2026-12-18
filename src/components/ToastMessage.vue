<template>
    <div v-if="isVisible" class="toast-mask" @click="onToastClick">
        <div class="toast-dialog" @click.stop>
            <text class="toast-title">{{ title }}</text>
            <text class="toast-text">{{ message }}</text>
            <div class="toast-actions">
                <div class="toast-btn" @click.stop="onToastClick">
                    <text class="toast-btn-text">知道了</text>
                </div>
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
    background-color: rgba(0, 0, 0, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
}

.toast-dialog {
    width: 340px;
    max-height: 150px;
    background-color: #2a2a2e;
    border-radius: 28px;
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
}

.toast-title {
    color: #e4e2e6;
    font-size: 16px;
    font-weight: bold;
}

.toast-text {
    color: #bfc1c6;
    font-size: 12px;
    line-height: 18px;
    margin-top: 8px;
}

.toast-actions {
    flex-direction: row;
    justify-content: flex-end;
    margin-top: 10px;
}

.toast-btn {
    height: 32px;
    border-radius: 16px;
    padding-left: 16px;
    padding-right: 16px;
    align-items: center;
    justify-content: center;
    background-color: transparent;
}

.toast-btn:active {
    background-color: #333338;
}

.toast-btn-text {
    color: #a9c7e8;
    font-size: 12px;
    font-weight: bold;
}
</style>

<script>
import ToastMessageComponent from './ToastMessage';
export default ToastMessageComponent;
</script>
