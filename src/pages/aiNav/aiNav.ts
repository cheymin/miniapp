// 对话导航：按分支树展示当前对话全部节点，高亮分叉与当前路径，点击直达。

import { defineComponent } from 'vue';
import { AI } from 'langningchen';
import { ConversationNode } from '../../@types/langningchen';
import { showError } from '../../components/ToastMessage';
import { formatTime } from '../../utils/timeUtils';

interface NavNode {
    id: string;
    role: number;
    content: string;
    timestamp: string;
    depth: number;
    siblingIndex: number;
    siblingTotal: number;
    childCount: number;
    onPath: boolean;
    isCurrent: boolean;
    isBranchChild: boolean;
    isFork: boolean;
    isLast: boolean;
}

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<null>,
            messages: [] as NavNode[],
            aiInitialized: false,
            branchCount: 0,
        };
    },

    computed: {
        nodeCount(): number {
            return this.messages.length;
        },

        summaryText(): string {
            return `共 ${this.messages.length} 条消息 · ${this.branchCount} 个分支点`;
        },
    },

    async mounted() {
        try {
            AI.initialize();
            this.aiInitialized = true;
            this.refreshTree();
        } catch (e) {
            showError(e as string || '初始化失败');
        }
    },

    methods: {
        refreshTree() {
            try {
                const all: ConversationNode[] = AI.getConversationTree();
                const map: Record<string, ConversationNode> = Object.create(null);
                all.forEach((node) => { map[node.id] = node; });
                const pathIds: Record<string, boolean> = Object.create(null);
                AI.getCurrentPath().forEach((node) => { pathIds[node.id] = true; });
                const currentId = AI.getCurrentNodeId();
                const rootId = AI.getRootNodeId();

                const result: NavNode[] = [];
                let forks = 0;

                const visit = (id: string, depth: number, siblingIndex: number, siblingTotal: number, isLast: boolean) => {
                    const node = map[id];
                    if (!node) { return; }
                    const children = (node.childIds || []).filter((cid) => !!map[cid]);
                    const isFork = children.length > 1;
                    if (isFork) { forks += 1; }
                    result.push({
                        id: node.id,
                        role: node.role,
                        content: node.content || '',
                        timestamp: node.timestamp,
                        depth,
                        siblingIndex,
                        siblingTotal,
                        childCount: children.length,
                        onPath: !!pathIds[node.id],
                        isCurrent: node.id === currentId,
                        isBranchChild: siblingTotal > 1,
                        isFork,
                        isLast,
                    });
                    children.forEach((cid, index) => {
                        visit(cid, depth + 1, index + 1, children.length, index === children.length - 1);
                    });
                };

                // 跳过根系统提示节点，把它的子节点作为顶层
                let startIds: string[] = [];
                const root = map[rootId];
                if (root && root.role === 2) {
                    startIds = (root.childIds || []).filter((cid) => !!map[cid]);
                }
                if (!startIds.length) {
                    startIds = all.filter((node) => (!node.parentId || !map[node.parentId]) && node.role !== 2).map((node) => node.id);
                }
                startIds.forEach((id, index) => visit(id, 0, index + 1, startIds.length, index === startIds.length - 1));

                this.messages = result;
                this.branchCount = forks;
                this.$forceUpdate();
            } catch (e) {
                showError(e as string || '读取对话树失败');
            }
        },

        jumpToMessage(messageId: string) {
            if (!this.aiInitialized) return;
            try {
                AI.switchToNode(messageId);
                $falcon.trigger<string>('jump', messageId);
                this.$page.finish();
            } catch (e) {
                showError(e as string || '跳转到消息失败');
            }
        },

        roleLabel(role: number): string {
            if (role === 0) { return '用户'; }
            if (role === 1) { return '助手'; }
            return '系统';
        },

        roleClass(role: number): string {
            if (role === 0) { return 'nav-role nav-role-user'; }
            if (role === 1) { return 'nav-role nav-role-ai'; }
            return 'nav-role nav-role-sys';
        },

        indentStyle(depth: number): any {
            const level = Math.max(0, Math.min(depth, 6));
            return { marginLeft: `${level * 12}px` };
        },

        prefixOf(node: NavNode): string {
            if (node.depth === 0) { return node.isLast ? '●' : '●'; }
            return node.isLast ? '└─' : '├─';
        },

        formatNodeTime(timestamp: string): string {
            const value = Number(timestamp) || 0;
            return formatTime(value > 1e12 ? value / 1000 : value);
        },
    }
});
