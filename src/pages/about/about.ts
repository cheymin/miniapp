// 关于页：应用信息、版本与更新入口。

import { defineComponent } from 'vue';

export type aboutOptions = {};

const APP_VERSION = '3.3.1';

const about = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<aboutOptions>,
            version: APP_VERSION,
        };
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        openUpdate() {
            $falcon.navTo('update', {});
        },
    },
});

export default about;
