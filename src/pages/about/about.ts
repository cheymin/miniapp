// 关于页：应用信息、版本与更新入口。

import { defineComponent } from 'vue';
import { APP_VERSION } from '../../utils/appInfo';

export type aboutOptions = {};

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
