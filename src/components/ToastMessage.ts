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

export type ToastType = 'error' | 'warning' | 'success' | 'info';

let toastInstance: any = null;

function showToast(message: string, type: ToastType = 'error', duration: number = 3000) {
    if (toastInstance) {
        toastInstance.show(message, type, duration);
    }
}

export function showError(message: string, duration: number = 3000) {
    showToast(message, 'error', duration);
}

export function showWarning(message: string, duration: number = 3000) {
    showToast(message, 'warning', duration);
}

export function showSuccess(message: string, duration: number = 3000) {
    showToast(message, 'success', duration);
}

export function showInfo(message: string, duration: number = 3000) {
    showToast(message, 'info', duration);
}

const ToastMessage = defineComponent({
    data() {
        return {
            isVisible: false,
            message: '',
            type: 'error' as ToastType,
            timeoutId: null as number | null,
        };
    },

    computed: {
        title(): string {
            if (this.type === 'success') { return '操作成功'; }
            if (this.type === 'warning') { return '提示'; }
            if (this.type === 'info') { return '信息'; }
            return '出错了';
        },

        badge(): string {
            if (this.type === 'success') { return '成功'; }
            if (this.type === 'warning') { return '注意'; }
            if (this.type === 'info') { return '提示'; }
            return '错误';
        },
    },

    mounted() {
        toastInstance = this;
    },

    destroyed() {
        if (toastInstance === this) {
            toastInstance = null;
        }
        if (this.timeoutId !== null) {
            clearTimeout(this.timeoutId);
        }
    },

    methods: {
        show(message: string, type: ToastType = 'error', duration: number = 3000) {
            if (this.timeoutId !== null) {
                clearTimeout(this.timeoutId);
                this.timeoutId = null;
            }
            this.message = String(message || '');
            this.type = type;
            this.isVisible = true;
            this.$forceUpdate();
            if (duration > 0) {
                this.timeoutId = setTimeout(() => {
                    this.hide();
                }, Math.max(1800, duration)) as any;
            }
        },

        hide() {
            if (this.timeoutId !== null) {
                clearTimeout(this.timeoutId);
                this.timeoutId = null;
            }
            this.isVisible = false;
            this.$forceUpdate();
        },

        onToastClick() {
            this.hide();
        }
    }
});

export default ToastMessage;
