<template>
    <div>
        <div class="container ai-set">
            <div class="as-sidebar">
                <div class="as-head">
                    <text class="as-title">AI 设置</text>
                    <text class="as-back" @click="goBack">返回</text>
                </div>
                <scroller class="as-nav-scroll" scroll-direction="vertical" :show-scrollbar="false">
                    <div v-for="item in navItems" :key="item.id"
                        :class="'as-nav-item' + (activeSection === item.id ? ' as-nav-item-active' : '')"
                        @click="selectNav(item.id)">
                        <div class="as-nav-icon">
                            <image class="as-nav-img" :src="item.icon" :style="{ width: '18px', height: '18px' }" />
                        </div>
                        <div class="as-nav-body">
                            <text class="as-nav-title">{{ item.title }}</text>
                            <text class="as-nav-sub" lines="1">{{ item.subtitle }}</text>
                        </div>
                    </div>
                </scroller>
                <text class="as-save-state">{{ saveState }}</text>
            </div>

            <div class="as-main">
                <div class="as-main-head">
                    <text class="as-main-title">{{ currentNav.title }}</text>
                    <text class="as-main-sub" lines="1">{{ currentNav.subtitle }}</text>
                </div>
                <scroller class="as-main-scroll" scroll-direction="vertical" :show-scrollbar="true">
                    <!-- 接口配置 -->
                    <div v-if="activeSection === 'api'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="editApiKey">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.ai" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">API 密钥</text>
                                    <text class="as-row-sub" lines="1">{{ keySummary }}</text>
                                </div>
                                <text class="as-row-value" lines="1">{{ apiKey ? '修改' : '设置' }}</text>
                            </div>
                            <div class="as-row as-row-line" @click="editBaseUrl">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.browser" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">基础 URL</text>
                                    <text class="as-row-sub" lines="1">{{ baseUrl || '例如 https://api.deepseek.com/' }}</text>
                                </div>
                                <text class="as-row-value">修改</text>
                            </div>
                        </div>
                        <text class="as-tip">修改后自动保存，立即用于下一次对话请求。</text>
                    </div>

                    <!-- 模型选择 -->
                    <div v-if="activeSection === 'model'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="editModelName">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.ai" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">当前模型</text>
                                    <text class="as-row-sub" lines="1">{{ modelSummary }}</text>
                                </div>
                                <text class="as-row-value">修改</text>
                            </div>
                            <div class="as-row as-row-line" @click="refreshModels">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.browser" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">获取可用模型</text>
                                    <text class="as-row-sub" lines="1">从当前基础 URL 拉取模型列表</text>
                                </div>
                                <text class="as-row-value">{{ modelsLoading ? '加载中…' : '刷新' }}</text>
                            </div>
                        </div>
                        <text class="as-tip">可用模型（点击切换）</text>
                        <div class="as-model-grid">
                            <text v-for="model in availableModels" :key="model"
                                :class="'as-model-chip' + (modelName === model ? ' as-model-chip-on' : '')"
                                @click="selectModel(model)">{{ model }}</text>
                            <text v-if="!availableModels.length" class="as-empty">还没有模型列表，点击上方“获取可用模型”</text>
                        </div>
                    </div>

                    <!-- 生成参数 -->
                    <div v-if="activeSection === 'params'" class="as-section">
                        <div class="as-card">
                            <div class="as-row" @click="editTemperature">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.settings" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">温度</text>
                                    <text class="as-row-sub" lines="1">越高回答越发散，范围 0 - 1</text>
                                </div>
                                <text class="as-row-value">{{ temperature.toFixed(1) }}</text>
                            </div>
                            <div class="as-row as-row-line" @click="editTopP">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.settings" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">Top-P</text>
                                    <text class="as-row-sub" lines="1">核采样阈值，范围 0 - 1</text>
                                </div>
                                <text class="as-row-value">{{ topP.toFixed(1) }}</text>
                            </div>
                            <div class="as-row as-row-line" @click="editMaxTokens">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.storage" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">最大长度</text>
                                    <text class="as-row-sub" lines="1">单次回复最大 Token 数</text>
                                </div>
                                <text class="as-row-value">{{ maxTokens }}</text>
                            </div>
                        </div>
                        <text class="as-tip">{{ paramsSummary }}</text>
                    </div>

                    <!-- 系统提示词 -->
                    <div v-if="activeSection === 'prompt'" class="as-section">
                        <div class="as-card">
                            <div class="as-prompt-row" @click="editSystemPrompt">
                                <div class="as-prompt-head">
                                    <div class="as-icon-box"><image class="as-icon" :src="icons.file" :style="{ width: '20px', height: '20px' }" /></div>
                                    <text class="as-row-title">系统提示词</text>
                                    <text class="as-row-value">修改</text>
                                </div>
                                <text class="as-prompt-text">{{ systemPrompt || '点击设置助手的角色与回答规则' }}</text>
                            </div>
                        </div>
                        <text class="as-tip">{{ promptSummary }}</text>
                    </div>

                    <!-- 存储 -->
                    <div v-if="activeSection === 'storage'" class="as-section">
                        <div class="as-card">
                            <div class="as-row">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.storage" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">对话 JSON 目录</text>
                                    <text class="as-row-sub" lines="1">/userdisk/.cheymin/chat</text>
                                </div>
                            </div>
                            <div class="as-row as-row-line">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.settings" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">API 配置 JSON</text>
                                    <text class="as-row-sub" lines="1">/userdisk/.cheymin/ai_settings.json</text>
                                </div>
                            </div>
                            <div class="as-row as-row-line" @click="migrateLegacy">
                                <div class="as-icon-box"><image class="as-icon" :src="icons.lock" :style="{ width: '20px', height: '20px' }" /></div>
                                <div class="as-row-body">
                                    <text class="as-row-title">迁移旧版数据库</text>
                                    <text class="as-row-sub" lines="1">{{ hasLegacy ? '检测到旧数据库，转换为 JSON 并保留备份' : '未检测到旧数据库，可点击重新检测' }}</text>
                                </div>
                                <text class="as-row-value">{{ migrating ? '迁移中…' : (hasLegacy ? '迁移' : '检测') }}</text>
                            </div>
                        </div>
                        <text class="as-tip">对话与配置全部以 JSON 文件保存，不再使用 SQLite 数据库。</text>
                    </div>
                </scroller>
            </div>
        </div>
        <Loading />
        <ToastMessage />
    </div>
</template>

<style lang="less" scoped>
@import url('aiSettings.less');
</style>

<script>
import aiSettings from './aiSettings';
import Loading from '../../components/Loading.vue';
import ToastMessage from '../../components/ToastMessage.vue';
export default {
    ...aiSettings,
    components: {
        Loading,
        ToastMessage
    }
};
</script>
