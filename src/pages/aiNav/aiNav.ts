// 对话导航页：按当前选中的分支路径纵向展示节点摘要，
// 分支节点通过左右箭头切换兄弟分支并查看该分支后续内容，点击卡片跳转到对应消息。

import { defineComponent } from 'vue';
import { AI } from 'langningchen';
import { ROLE, type ConversationNode } from '../../@types/langningchen';

export type aiNavOptions = {};

interface NavRow {
    id: string;
    roleLabel: string;
    roleClass: string;
    excerpt: string;
    time: string;
    childCount: number;
    isFork: boolean;
    isCurrent: boolean;
    siblingIndex: number;
    siblingTotal: number;
}

const EXCERPT_LIMIT = 46;

const aiNav = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<aiNavOptions>,
            nodeMap: {} as Record<string, ConversationNode>,
            rootId: '',
            currentNodeId: '',
            selectedLeafId: '',
            rows: [] as NavRow[],
        };
    },

    computed: {
        forkCount(): number {
            return this.rows.filter((row) => row.isFork).length;
        },

        summary(): string {
            return `当前分支 ${this.rows.length} 条消息 · ${this.forkCount} 个分叉点`;
        },
    },

    mounted() {
        this.load();
    },

    methods: {
        goBack() {
            this.$page.finish();
        },

        async load() {
            try {
                if (typeof (AI as any).initialize === 'function') {
                    (AI as any).initialize();
                }
                const tree = await (AI as any).getConversationTree() as ConversationNode[];
                const map: Record<string, ConversationNode> = {};
                for (const node of tree || []) {
                    if (node && node.id) { map[node.id] = node; }
                }
                this.nodeMap = map;
                this.rootId = await (AI as any).getRootNodeId() as string;
                this.currentNodeId = await (AI as any).getCurrentNodeId() as string;
                const start = this.currentNodeId || this.rootId;
                this.selectedLeafId = this.deepestLeaf(start);
                this.buildPath();
            } catch (e) {
                this.rows = [];
            }
            this.$forceUpdate();
        },

        deepestLeaf(startId: string): string {
            let id = startId;
            if (!id || !this.nodeMap[id]) {
                const firstTop = this.topLevelIds()[0];
                if (!firstTop) { return ''; }
                id = firstTop;
            }
            const visited: Record<string, boolean> = {};
            let guard = 0;
            while (id && this.nodeMap[id] && guard < 500) {
                guard += 1;
                if (visited[id]) { break; }
                visited[id] = true;
                const node = this.nodeMap[id];
                if (node.role === ROLE.ROLE_SYSTEM || node.role === 2) {
                    const tops = this.topLevelIds();
                    if (!tops.length) { return id; }
                    id = tops[tops.length - 1];
                    continue;
                }
                const children = (node.childIds || []).filter((cid) => !!this.nodeMap[cid]);
                if (!children.length) { return id; }
                id = children[children.length - 1];
            }
            return id;
        },

        topLevelIds(): string[] {
            const root = this.nodeMap[this.rootId];
            if (!root) {
                const systemIds = Object.keys(this.nodeMap).filter((id) => {
                    const n = this.nodeMap[id];
                    return n && !n.parentId;
                });
                return systemIds;
            }
            if (root.role === 1 || root.role === 0) {
                return [root.id];
            }
            return (root.childIds || []).filter((cid) => !!this.nodeMap[cid]);
        },

        siblingsOf(nodeId: string): string[] {
            const node = this.nodeMap[nodeId];
            if (!node) { return []; }
            const parent = node.parentId ? this.nodeMap[node.parentId] : null;
            if (!parent) {
                const top = this.topLevelIds();
                return top.indexOf(nodeId) >= 0 ? top : [nodeId];
            }
            if (parent.role === ROLE.ROLE_SYSTEM || parent.role === 2) {
                return (parent.childIds || []).filter((cid) => !!this.nodeMap[cid]);
            }
            const list = (parent.childIds || []).filter((cid) => !!this.nodeMap[cid]);
            return list.length ? list : [nodeId];
        },

        buildPath() {
            const rows: NavRow[] = [];
            const chain: string[] = [];
            let id = this.selectedLeafId;
            const visited: Record<string, boolean> = {};
            let guard = 0;
            while (id && this.nodeMap[id] && guard < 500) {
                guard += 1;
                if (visited[id]) { break; }
                visited[id] = true;
                const node = this.nodeMap[id];
                if (node.role === ROLE.ROLE_SYSTEM || node.role === 2) { break; }
                chain.push(id);
                id = node.parentId || '';
            }
            chain.reverse();
            for (const nodeId of chain) {
                const node = this.nodeMap[nodeId];
                if (!node) { continue; }
                const siblings = this.siblingsOf(nodeId);
                const idx = siblings.indexOf(nodeId);
                const childCount = (node.childIds || []).filter((cid) => !!this.nodeMap[cid]).length;
                rows.push({
                    id: node.id,
                    roleLabel: node.role === 0 ? '我' : 'AI',
                    roleClass: node.role === 0 ? 'user' : 'assistant',
                    excerpt: this.excerpt(node.content || ''),
                    time: this.formatTime(Number(node.timestamp) || 0),
                    childCount,
                    isFork: childCount > 1,
                    isCurrent: node.id === this.currentNodeId,
                    siblingIndex: idx < 0 ? 0 : idx,
                    siblingTotal: siblings.length || 1,
                });
            }
            this.rows = rows;
            this.$forceUpdate();
        },

        excerpt(content: string): string {
            const text = String(content || '').replace(/\s+/g, ' ').trim();
            if (!text) { return '（空消息）'; }
            if (text.length <= EXCERPT_LIMIT) { return text; }
            return `${text.slice(0, EXCERPT_LIMIT)}…`;
        },

        formatTime(timestamp: number): string {
            if (!timestamp || timestamp <= 0) { return ''; }
            const ms = timestamp > 1e12 ? timestamp : timestamp * 1000;
            const date = new Date(ms);
            if (Number.isNaN(date.getTime())) { return ''; }
            const pad = (n: number) => String(n).padStart(2, '0');
            return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
        },

        switchSibling(index: number, delta: number) {
            const row = this.rows[index];
            if (!row) { return; }
            const siblings = this.siblingsOf(row.id);
            if (siblings.length <= 1) { return; }
            const currentIdx = siblings.indexOf(row.id);
            const targetIdx = currentIdx + delta;
            if (targetIdx < 0 || targetIdx >= siblings.length) { return; }
            const targetId = siblings[targetIdx];
            this.selectedLeafId = this.deepestLeaf(targetId);
            this.buildPath();
        },

        resetToCurrent() {
            const start = this.currentNodeId || this.rootId;
            this.selectedLeafId = this.deepestLeaf(start);
            this.buildPath();
        },

        jump(index: number) {
            const row = this.rows[index];
            if (!row) { return; }
            try {
                if (typeof (AI as any).switchToNode === 'function') {
                    (AI as any).switchToNode(row.id);
                }
            } catch {
                // 忽略切换异常
            }
            try {
                $falcon.trigger('jump', row.id);
            } catch {
                // 忽略事件异常
            }
            this.$page.finish();
        },
    },
});

export default aiNav;
