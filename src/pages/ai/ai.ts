// AI 对话页：JSON 存储（/userdisk/.cheymin/chat）、旧库迁移、分支切换与对话导航。

import { defineComponent } from 'vue';
import { AI } from 'langningchen';
import { ROLE, ConversationNode, STOP_REASON } from '../../@types/langningchen';
import { showError, showSuccess } from '../../components/ToastMessage';
import { showLoading, hideLoading } from '../../components/Loading';
import { openSystemInput } from '../../utils/systemInput';

export type aiOptions = {};

const ai = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<aiOptions>,
            aiInitialized: false,
            currentInput: '',
            streamingContent: '',
            isStreaming: false,
            messages: [] as ConversationNode[],
            jumpToMessageId: '',
            highlightMessageId: '',
            hasLegacy: false,
            nativeStale: false,
            migrating: false,
            streamScrollTimer: null as number | null,
            currentConversationId: '',
        };
    },

    created() {
        this.$page.on('show', this.onPageShow);
    },
    destroyed() {
        this.$page.off('show', this.onPageShow);
    },
    unmounted() {
        this.$page.off('show', this.onPageShow);
        if (this.streamScrollTimer !== null) {
            clearTimeout(this.streamScrollTimer);
            this.streamScrollTimer = null;
        }
        hideLoading();
    },

    mounted() {
        try {
            AI.initialize();
            this.aiInitialized = true;
            this.refreshLegacyState();
            this.refreshMessages();
            AI.on('ai_stream', (data: string) => {
                if (data) { hideLoading(); }
                this.streamingContent += data;
                this.scheduleStreamScroll();
                this.$forceUpdate();
            });
            $falcon.on<string>('jump', this.jumpHandler);
        } catch (e) {
            showError(e as string || 'AI 初始化失败');
        }
    },

    computed: {
        displayMessages(): ConversationNode[] {
            let messages = this.messages.map((msg) => ({ ...msg, childIds: [...msg.childIds] }));
            if (this.jumpToMessageId) {
                const jumpIndex = messages.findIndex(msg => msg.id === this.jumpToMessageId);
                if (jumpIndex !== -1) {
                    messages = messages.slice(jumpIndex);
                }
            }

            if (this.isStreaming && this.streamingContent) {
                const lastMessage = messages[messages.length - 1];
                if (lastMessage && lastMessage.role === ROLE.ROLE_ASSISTANT) {
                    lastMessage.content = this.streamingContent;
                }
                else if (lastMessage) {
                    const tempId = `streaming_${Date.now()}`;
                    lastMessage.childIds.push(tempId);
                    const streamingMessage: ConversationNode = {
                        role: ROLE.ROLE_ASSISTANT,
                        content: this.streamingContent,
                        timestamp: new Date().toISOString(),
                        id: tempId,
                        parentId: lastMessage.id,
                        childIds: [],
                        stopReason: STOP_REASON.STOP_REASON_NONE
                    };
                    messages.push(streamingMessage);
                }
            }
            return messages;
        },
        canSendMessage(): boolean {
            return this.aiInitialized && !this.isStreaming && this.currentInput.trim().length > 0;
        }
    },

    methods: {
        scheduleStreamScroll() {
            if (this.streamScrollTimer !== null) { return; }
            this.streamScrollTimer = setTimeout(() => {
                this.streamScrollTimer = null;
                this.scrollToBottom();
            }, 180) as unknown as number;
        },

        scrollToBottom() {
            const doScroll = () => {
                const scroller = this.$refs.messageScroller as any;
                const anchor = this.$refs.bottomAnchor as any;
                const dom: any = (typeof $dom !== 'undefined' ? $dom : (globalThis as any).$dom);
                try {
                    if (dom && typeof dom.scrollToElement === 'function' && anchor) {
                        dom.scrollToElement(anchor, { offset: 0, animated: false });
                    } else if (scroller) {
                        if (typeof scroller.scrollTo === 'function') {
                            scroller.scrollTo({ offset: 100000, x: 0, y: 100000, animated: false });
                        } else if (scroller.$el && typeof scroller.$el.scrollTo === 'function') {
                            scroller.$el.scrollTo({ offset: 100000, x: 0, y: 100000, animated: false });
                        }
                    }
                } catch (e) {
                    // 忽略滚动异常，不影响对话
                }
            };
            [0, 60, 200, 500].forEach((delay) => setTimeout(doScroll, delay));
        },

        onPageShow() {
            this.refreshLegacyState();
            this.refreshMessages();
        },

        refreshLegacyState() {
            try {
                if (typeof (AI as any).hasLegacyData !== 'function') {
                    this.nativeStale = true;
                    this.hasLegacy = false;
                } else {
                    this.nativeStale = false;
                    this.hasLegacy = !!AI.hasLegacyData();
                }
            } catch {
                this.nativeStale = true;
                this.hasLegacy = false;
            }
            this.$forceUpdate();
        },

        async migrateLegacy() {
            if (this.migrating) { return; }
            this.migrating = true;
            this.$forceUpdate();
            try {
                const result = await AI.migrateLegacy();
                this.hasLegacy = !!AI.hasLegacyData();
                this.refreshMessages();
                if (result && result.migrated) {
                    showSuccess(`已迁移 ${result.conversations} 个对话、${result.nodes} 条消息到 JSON`);
                } else {
                    showError('未找到可迁移的数据');
                }
            } catch (e) {
                showError(e as string || '迁移失败');
            } finally {
                this.migrating = false;
                this.$forceUpdate();
            }
        },

        jumpHandler(e: { data: string; }) {
            const targetId = (e && e.data) || '';
            if (!targetId) { return; }
            try {
                if (typeof (AI as any).switchToNode === 'function') {
                    (AI as any).switchToNode(targetId);
                }
            } catch {
                // 忽略切换异常
            }
            this.jumpToMessageId = '';
            this.highlightMessageId = targetId;
            this.refreshMessages();
            this.scrollToMessage(targetId);
            this.$forceUpdate();
        },

        scrollToMessage(messageId: string) {
            const doScroll = () => {
                try {
                    let target: any = (this.$refs as any)['msgrow_' + messageId];
                    if (Array.isArray(target)) { target = target[0]; }
                    if (!target) { return; }
                    const dom = typeof $dom !== 'undefined' ? $dom : (globalThis as any).$dom;
                    if (dom && typeof dom.scrollToElement === 'function') {
                        dom.scrollToElement(target, { offset: -24, animated: false });
                    }
                } catch {
                    // 忽略滚动异常
                }
            };
            [60, 180, 360].forEach((delay) => setTimeout(doScroll, delay));
        },

        refreshMessages() {
            try {
                this.messages = AI.getCurrentPath().map((node: ConversationNode) => ({ ...node, childIds: [...node.childIds] }));
                this.currentConversationId = AI.getCurrentConversationId();
                this.$forceUpdate();
            } catch (e) {
                showError(e as string || '获取消息失败');
            }
        },
        getMessage(messageId: string): ConversationNode | undefined { return this.displayMessages.find(m => m.id === messageId); },

        async sendMessage(userMessage: string) {
            if (!this.aiInitialized || this.isStreaming || !userMessage?.trim()) return;
            userMessage = userMessage.trim();

            this.streamingContent = '';
            this.highlightMessageId = '';
            this.currentInput = '';
            this.$forceUpdate();

            AI.addUserMessage(userMessage).then(() => {
                this.refreshMessages();
                this.scrollToBottom();
                this.generateResponse();
            }).catch((e) => {
                showError(e as string || '添加用户消息失败');
            });
        },

        async generateResponse() {
            this.isStreaming = true;
            showLoading();
            AI.generateResponse().then(() => {
                this.refreshMessages();
                this.scrollToBottom();
            }).catch((e) => {
                showError(e as string || '生成响应失败');
            }).finally(() => {
                hideLoading();
                this.isStreaming = false;
                this.streamingContent = '';
                this.refreshMessages();
                this.$forceUpdate();
            });
        },

        stopGeneration() {
            if (this.isStreaming) {
                AI.stopGeneration();
                hideLoading();
                setTimeout(() => {
                    this.isStreaming = false;
                    this.streamingContent = '';
                    this.refreshMessages();
                    this.$forceUpdate();
                }, 100);
            }
        },

        openInput() {
            if (this.isStreaming) return;
            openSystemInput(
                () => this.currentInput,
                (value) => {
                    this.currentInput = value;
                    this.$forceUpdate();
                }
            );
        },

        openSettings() {
            if (this.isStreaming) return;
            $falcon.navTo('aiSettings', {});
        },

        openHistory() {
            if (this.isStreaming) return;
            $falcon.navTo('aiHistory', {});
        },

        openMessageNavigation() {
            if (this.isStreaming) return;
            $falcon.navTo('aiNav', {});
        },

        async regenerateMessage(messageId: string) {
            if (this.isStreaming) return;
            try {
                const message = this.getMessage(messageId);
                if (!message) { return; }
                AI.switchToNode(message.parentId);
                this.generateResponse();
            } catch (e) {
                showError(e as string || '切换消息失败');
            }
        },

        switchVariant(messageId: string, direction: number) {
            if (this.isStreaming) return;
            const message = this.getMessage(messageId);
            if (!message) { return; }
            const parentMessage = this.getMessage(message.parentId);
            if (!parentMessage) return;
            const currentIndex = parentMessage.childIds.indexOf(messageId);
            const newIndex = currentIndex + direction;
            if (newIndex >= 0 && newIndex < parentMessage.childIds.length) {
                try {
                    let newId = parentMessage.childIds[newIndex];
                    // 顺着该分支最后一个子节点下探，避免总是偏向第一条旧分支
                    while (true) {
                        const children = AI.getChildNodes(newId);
                        if (!children || !children.length) { break; }
                        newId = children[children.length - 1];
                    }
                    AI.switchToNode(newId);
                    this.highlightMessageId = '';
                    this.refreshMessages();
                    this.scrollToBottom();
                    this.$forceUpdate();
                } catch (e) {
                    showError(e as string || '切换消息失败');
                }
            }
        },

        getCurrentVariantInfo(messageId: string): string {
            return this.getVariantInfo(messageId);
        },

        canGoVariant(messageId: string, direction: number): boolean {
            if (this.isStreaming) return false;
            const message = this.getMessage(messageId);
            if (!message) { return false; }
            const parentMessage = this.getMessage(message.parentId);
            if (!parentMessage) return false;

            const currentIndex = parentMessage.childIds.indexOf(messageId);
            if (direction < 0) {
                return currentIndex > 0;
            } else {
                return currentIndex < parentMessage.childIds.length - 1;
            }
        },

        editUserMessage(messageId: string) {
            if (this.isStreaming) return;
            const message = this.getMessage(messageId);
            if (!message) { return; }
            openSystemInput(
                () => message.content,
                (newContent) => {
                    if (newContent.trim() !== message.content.trim()) {
                        try {
                            AI.switchToNode(message.parentId);
                            this.sendMessage(newContent);
                        } catch (e) {
                            showError(e as string || '编辑消息失败');
                        }
                    }
                }
            );
        },

        getVariantInfo(messageId: string): string {
            const message = this.getMessage(messageId);
            if (!message) { return '1/1'; }
            const parentMessage = this.getMessage(message.parentId);
            if (!parentMessage) return '1/1';

            const currentIndex = parentMessage.childIds.indexOf(messageId);
            return `${currentIndex + 1}/${parentMessage.childIds.length}`;
        },

        getStopReasonText(stopReason: STOP_REASON): string {
            switch (stopReason) {
                case STOP_REASON.STOP_REASON_LENGTH:
                    return '超出最大长度限制';
                case STOP_REASON.STOP_REASON_ERROR:
                    return '生成时出现错误';
                case STOP_REASON.STOP_REASON_CONTENT_FILTER:
                    return '内容被过滤';
                case STOP_REASON.STOP_REASON_USER_STOPPED:
                    return '用户手动停止';
                case STOP_REASON.STOP_REASON_STOP:
                    return '模型主动停止';
                case STOP_REASON.STOP_REASON_DONE:
                    return '生成完成';
                case STOP_REASON.STOP_REASON_NONE:
                    return '无';
                default:
                    return '未知';
            }
        },
    }
});

export default ai;
