// 浏览器页：Loli 风格工具栏 + 结构化阅读器。
// 无原生 WebView 时，用 curl 拉取页面并解析为标题/段落/列表/图片/链接。

import { defineComponent } from 'vue';
import { openSystemInput } from '../../utils/systemInput';
import { exec, readText, shellQuote } from '../../utils/nativeShell';
import { withTimeout } from '../../utils/async';
import { normalizeImageUrl } from '../../utils/imageUtils';

export type browserOptions = {
    url?: string;
};

interface BrowserLink {
    text: string;
    url: string;
    host: string;
}

interface BrowserBlock {
    type: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'quote' | 'code';
    text: string;
}

interface BrowserImage {
    url: string;
    alt: string;
}

const UA = 'Mozilla/5.0 (Linux; armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const START_URL = 'about:start';
const QUICK_LINKS: BrowserLink[] = [
    { text: '百度', url: 'https://m.baidu.com/', host: 'm.baidu.com' },
    { text: 'Bing', url: 'https://www.bing.com/', host: 'www.bing.com' },
    { text: 'GitHub', url: 'https://github.com/', host: 'github.com' },
    { text: '网易云音乐', url: 'https://music.163.com/', host: 'music.163.com' },
    { text: '歌曲海', url: 'https://www.gequhai.com/', host: 'www.gequhai.com' },
    { text: '哔哩哔哩', url: 'https://m.bilibili.com/', host: 'm.bilibili.com' },
];

function decodeEntities(value: string): string {
    return String(value || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, code) => {
            const num = Number(code);
            return Number.isFinite(num) && num > 0 && num < 65536 ? String.fromCharCode(num) : '';
        })
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
            const num = parseInt(code, 16);
            return Number.isFinite(num) && num > 0 && num < 65536 ? String.fromCharCode(num) : '';
        });
}

function hostOf(url: string): string {
    const match = /^https?:\/\/([^\/?#]+)/i.exec(String(url || ''));
    return match ? match[1] : '';
}

function normalizeInput(raw: string): string {
    const value = String(raw || '').trim();
    if (!value) { return START_URL; }
    const lower = value.toLowerCase();
    if (lower === START_URL || lower === 'about:blank') { return START_URL; }
    if (/^(https?:\/\/|about:)/i.test(value)) { return value; }
    if (/^localhost(:\d+)?([\/?#].*)?$/i.test(value)) { return `http://${value}`; }
    if (value.indexOf(' ') < 0 && /^[\w.-]+\.[a-z]{2,}(:\d+)?([\/?#].*)?$/i.test(value)) {
        return `https://${value}`;
    }
    if (value.indexOf('://') >= 0 && value.indexOf(' ') < 0) { return value; }
    return `https://m.baidu.com/s?word=${encodeURIComponent(value)}`;
}

function normalizePath(path: string): string {
    const parts = path.split('/');
    const out: string[] = [];
    for (const part of parts) {
        if (!part || part === '.') { continue; }
        if (part === '..') {
            out.pop();
        } else {
            out.push(part);
        }
    }
    return `/${out.join('/')}`;
}

function resolveUrl(base: string, href: string): string {
    const raw = decodeEntities(String(href || '').trim());
    if (!raw) { return ''; }
    const lower = raw.toLowerCase();
    if (lower.startsWith('#') || lower.startsWith('javascript:') || lower.startsWith('mailto:') || lower.startsWith('tel:') || lower.startsWith('data:')) {
        return '';
    }
    if (/^https?:\/\//i.test(raw)) { return raw; }
    if (raw.startsWith('//')) {
        const proto = /^(https?:)/i.exec(base);
        return `${proto ? proto[1] : 'https:'}${raw}`;
    }
    const baseMatch = /^(https?:\/\/[^\/]+)(\/[^?#]*)?/i.exec(base);
    if (!baseMatch) { return ''; }
    const origin = baseMatch[1];
    const basePath = baseMatch[2] || '/';

    if (raw.startsWith('/')) { return `${origin}${raw}`; }
    if (raw.startsWith('?')) { return `${origin}${basePath}${raw}`; }

    let pathPart = raw;
    let suffix = '';
    const hashIndex = pathPart.indexOf('#');
    if (hashIndex >= 0) {
        suffix = pathPart.slice(hashIndex);
        pathPart = pathPart.slice(0, hashIndex);
    }
    const queryIndex = pathPart.indexOf('?');
    if (queryIndex >= 0) {
        suffix = pathPart.slice(queryIndex) + suffix;
        pathPart = pathPart.slice(0, queryIndex);
    }
    const baseDir = basePath.endsWith('/') ? basePath : basePath.slice(0, basePath.lastIndexOf('/') + 1);
    const combined = normalizePath(baseDir + pathPart);
    return `${origin}${combined}${suffix}`;
}

function extractTitle(html: string, fallbackUrl: string): string {
    const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    if (match) {
        const title = decodeEntities(match[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
        if (title) { return title.slice(0, 80); }
    }
    return hostOf(fallbackUrl) || '新标签页';
}

function extractDescription(html: string): string {
    const patterns = [
        /<meta[^>]+name\s*=\s*["']description["'][^>]+content\s*=\s*["']([^"']*)["']/i,
        /<meta[^>]+content\s*=\s*["']([^"']*)["'][^>]+name\s*=\s*["']description["']/i,
        /<meta[^>]+property\s*=\s*["']og:description["'][^>]+content\s*=\s*["']([^"']*)["']/i,
    ];
    for (const re of patterns) {
        const match = re.exec(html);
        if (match && match[1]) {
            const text = decodeEntities(match[1]).replace(/\s+/g, ' ').trim();
            if (text) { return text.slice(0, 160); }
        }
    }
    return '';
}

function extractBlocks(html: string): BrowserBlock[] {
    let text = String(html || '');
    text = text.replace(/<!--[\s\S]*?-->/g, ' ');
    text = text.replace(/<(script|style|noscript|svg|canvas|iframe|template|head|select|option)\b[\s\S]*?<\/\1>/gi, ' ');
    text = text.replace(/<h1\b[^>]*>/gi, '\n§H1§').replace(/<\/h1>/gi, '\n');
    text = text.replace(/<h2\b[^>]*>/gi, '\n§H2§').replace(/<\/h2>/gi, '\n');
    text = text.replace(/<h[3-6]\b[^>]*>/gi, '\n§H3§').replace(/<\/h[3-6]>/gi, '\n');
    text = text.replace(/<li\b[^>]*>/gi, '\n§LI§').replace(/<\/li>/gi, '\n');
    text = text.replace(/<blockquote\b[^>]*>/gi, '\n§Q§').replace(/<\/blockquote>/gi, '\n');
    text = text.replace(/<pre\b[^>]*>/gi, '\n§PRE§').replace(/<\/pre>/gi, '\n');
    text = text.replace(/<br\s*\/?>/gi, '\n');
    text = text.replace(/<img\b[^>]*>/gi, ' ');
    text = text.replace(/<\/(p|div|section|article|main|header|footer|aside|tr|td|th|ul|ol|table|nav|figure|figcaption|dt|dd)>/gi, '\n');
    text = text.replace(/<(p|div|section|article|main|header|footer|aside|tr|td|th|ul|ol|table|nav|figure|figcaption|dt|dd)\b[^>]*>/gi, '\n');
    text = text.replace(/<[^>]+>/g, ' ');
    text = decodeEntities(text);

    const blocks: BrowserBlock[] = [];
    const seen: Record<string, boolean> = Object.create(null);
    const lines = text.split('\n');
    for (const line of lines) {
        if (blocks.length >= 220) { break; }
        let value = line.replace(/[ \t\r\f\v\u00a0]+/g, ' ').trim();
        if (!value) { continue; }
        let type: BrowserBlock['type'] = 'p';
        if (value.indexOf('§H1§') === 0) { type = 'h1'; value = value.slice(4).trim(); }
        else if (value.indexOf('§H2§') === 0) { type = 'h2'; value = value.slice(4).trim(); }
        else if (value.indexOf('§H3§') === 0) { type = 'h3'; value = value.slice(4).trim(); }
        else if (value.indexOf('§LI§') === 0) { type = 'li'; value = value.slice(4).trim(); }
        else if (value.indexOf('§Q§') === 0) { type = 'quote'; value = value.slice(3).trim(); }
        else if (value.indexOf('§PRE§') === 0) { type = 'code'; value = value.slice(5).trim(); }
        if (!value) { continue; }
        if (value.length > 1600) { value = value.slice(0, 1600); }
        const dedupeKey = `${type}:${value}`;
        if (seen[dedupeKey]) { continue; }
        seen[dedupeKey] = true;
        blocks.push({ type, text: value });
    }
    return blocks;
}

function extractImages(html: string, baseUrl: string): BrowserImage[] {
    const images: BrowserImage[] = [];
    const seen: Record<string, boolean> = Object.create(null);
    const re = /<img\b[^>]*>/gi;
    let match: RegExpExecArray | null = re.exec(html);
    while (match && images.length < 8) {
        const tag = match[0];
        const attrs: Record<string, string> = Object.create(null);
        const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
        let am: RegExpExecArray | null = attrRe.exec(tag);
        while (am) {
            attrs[am[1].toLowerCase()] = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] || ''));
            am = attrRe.exec(tag);
        }
        const rawSrc = attrs['data-src'] || attrs['data-original'] || attrs['src'] || '';
        const url = resolveUrl(baseUrl, rawSrc);
        if (url && /^https?:\/\//i.test(url) && !seen[url] && !/\.svg(?:[?#]|$)/i.test(url)) {
            seen[url] = true;
            images.push({ url, alt: decodeEntities(attrs['alt'] || '').slice(0, 40) });
        }
        match = re.exec(html);
    }
    return images;
}

function extractLinks(html: string, baseUrl: string): BrowserLink[] {
    const links: BrowserLink[] = [];
    const seen: Record<string, boolean> = Object.create(null);
    const re = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null = re.exec(html);
    while (match && links.length < 50) {
        const href = match[1] !== undefined ? match[1] : (match[2] !== undefined ? match[2] : match[3]);
        const inner = match[4] || '';
        const text = decodeEntities(inner.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
        const url = resolveUrl(baseUrl, href || '');
        if (url && /^https?:\/\//i.test(url) && !seen[url] && text.length >= 1) {
            seen[url] = true;
            links.push({
                text: (text || hostOf(url)).slice(0, 60),
                url,
                host: hostOf(url),
            });
        }
        match = re.exec(html);
    }
    return links;
}

const browser = defineComponent({
    data() {
        return {
            $page: {} as FalconPage<browserOptions>,
            url: START_URL,
            displayUrl: '',
            title: 'Pentool 浏览器',
            description: '',
            blocks: [] as BrowserBlock[],
            images: [] as BrowserImage[],
            pageImage: '',
            links: [] as BrowserLink[],
            isStart: true,
            loading: false,
            progress: 0,
            statusText: '起始页',
            error: '',
            history: [] as string[],
            historyIndex: -1,
            progressTimer: null as number | null,
            progressHideTimer: null as number | null,
            quickLinks: QUICK_LINKS,
        };
    },

    computed: {
        canGoBack(): boolean {
            return this.historyIndex > 0;
        },

        canGoForward(): boolean {
            return this.historyIndex >= 0 && this.historyIndex < this.history.length - 1;
        },

        progressWidth(): string {
            return `${Math.max(0, Math.min(100, this.progress))}%`;
        },

        displayHost(): string {
            return hostOf(this.url) || 'Pentool';
        },
    },

    mounted() {
        const page = this.$page as any;
        const options = (page.loadOptions || page.options || {}) as browserOptions;
        const initial = options && options.url ? normalizeInput(options.url) : START_URL;
        this.navigate(initial, true);
    },

    unmounted() {
        this.stopProgress();
    },

    methods: {
        goBackPage() {
            this.$page.finish();
        },

        stopProgress() {
            if (this.progressTimer !== null) {
                clearInterval(this.progressTimer);
                this.progressTimer = null;
            }
            if (this.progressHideTimer !== null) {
                clearTimeout(this.progressHideTimer);
                this.progressHideTimer = null;
            }
        },

        startProgress() {
            this.stopProgress();
            this.progress = 6;
            this.progressTimer = setInterval(() => {
                if (!this.loading) { return; }
                const step = this.progress < 60 ? 9 : (this.progress < 85 ? 3 : 1);
                this.progress = Math.min(92, this.progress + step);
                this.$forceUpdate();
            }, 220) as unknown as number;
        },

        finishProgress() {
            if (this.progressTimer !== null) {
                clearInterval(this.progressTimer);
                this.progressTimer = null;
            }
            this.progress = 100;
            this.$forceUpdate();
            this.progressHideTimer = setTimeout(() => {
                if (!this.loading) {
                    this.progress = 0;
                    this.$forceUpdate();
                }
            }, 300) as unknown as number;
        },

        showStartPage() {
            this.url = START_URL;
            this.displayUrl = '';
            this.title = 'Pentool 浏览器';
            this.description = '';
            this.blocks = [];
            this.images = [];
            this.pageImage = '';
            this.links = [];
            this.isStart = true;
            this.error = '';
            this.statusText = '输入网址或关键词开始浏览';
            this.loading = false;
            this.stopProgress();
            this.progress = 0;
            this.$forceUpdate();
        },

        pushHistory(url: string) {
            const list = this.history.slice(0, this.historyIndex + 1);
            list.push(url);
            this.history = list;
            this.historyIndex = list.length - 1;
        },

        async navigate(raw: string, recordHistory = true) {
            const target = normalizeInput(raw);
            if (target === START_URL) {
                this.showStartPage();
                if (recordHistory) { this.pushHistory(START_URL); }
                return;
            }

            this.loading = true;
            this.error = '';
            this.isStart = false;
            this.url = target;
            this.displayUrl = target;
            this.title = hostOf(target) || '加载中…';
            this.description = '';
            this.blocks = [];
            this.images = [];
            this.pageImage = '';
            this.links = [];
            this.statusText = '正在加载…';
            this.startProgress();
            this.$forceUpdate();

            const stamp = Date.now();
            const bodyPath = `/tmp/cheymin-browser-${stamp}.html`;
            const headerPath = `/tmp/cheymin-browser-${stamp}.hdr`;
            try {
                const cmd =
                    `curl -s -k -L --connect-timeout 8 --max-time 25 ` +
                    `-A ${shellQuote(UA)} ` +
                    `-H 'Accept-Language: zh-CN,zh;q=0.9' ` +
                    `-H 'Accept-Encoding: identity' ` +
                    `-D ${shellQuote(headerPath)} ` +
                    `-o ${shellQuote(bodyPath)} ` +
                    `-w '%{http_code}\t%{url_effective}\t%{content_type}\t%{size_download}' ` +
                    shellQuote(target);
                const meta = await withTimeout(exec(cmd), 32000, '');
                const parts = String(meta || '').split('\t');
                const httpCode = Number(parts[0]) || 0;
                const effectiveUrl = String(parts[1] || target).trim() || target;
                const contentType = String(parts[2] || '').toLowerCase();
                const downloaded = Number(parts[3]) || 0;

                if (httpCode === 0) {
                    throw new Error('无法连接网站或请求超时');
                }

                const rawBody = downloaded > 0 ? await readText(bodyPath) : '';

                if (httpCode >= 400) {
                    this.title = `HTTP ${httpCode}`;
                    this.error = `页面返回错误状态 HTTP ${httpCode}`;
                    this.blocks = [{ type: 'p', text: `目标地址：${effectiveUrl}` }];
                    this.statusText = `加载失败 · HTTP ${httpCode}`;
                } else if (contentType.indexOf('image/') >= 0) {
                    this.title = '图片预览';
                    this.pageImage = normalizeImageUrl(effectiveUrl, true);
                    this.blocks = [{ type: 'p', text: effectiveUrl }];
                    this.links = [{ text: '图片直链', url: effectiveUrl, host: hostOf(effectiveUrl) }];
                    this.statusText = '图片内容';
                } else if (
                    contentType.indexOf('html') >= 0 ||
                    contentType.indexOf('xhtml') >= 0 ||
                    (!contentType && /^\s*</.test(rawBody))
                ) {
                    const html = rawBody || '';
                    this.title = extractTitle(html, effectiveUrl);
                    this.description = extractDescription(html);
                    this.blocks = extractBlocks(html);
                    this.images = extractImages(html, effectiveUrl).map((img) => ({
                        url: normalizeImageUrl(img.url, true),
                        alt: img.alt,
                    }));
                    this.links = extractLinks(html, effectiveUrl);
                    if (!this.blocks.length && !this.images.length) {
                        this.blocks = [{ type: 'p', text: '页面内容可能由 JavaScript 动态生成，当前阅读模式没有解析到正文。' }];
                    }
                    this.statusText = `加载完成 · ${this.blocks.length} 段 · ${this.images.length} 图 · ${this.links.length} 链接`;
                } else if (
                    contentType.indexOf('text/') >= 0 ||
                    contentType.indexOf('json') >= 0 ||
                    contentType.indexOf('xml') >= 0 ||
                    contentType.indexOf('javascript') >= 0
                ) {
                    this.title = hostOf(effectiveUrl) || '文本页面';
                    const raw = decodeEntities(rawBody).slice(0, 16000);
                    this.blocks = raw.split('\n').filter((line) => line.trim()).map((line) => ({ type: 'code', text: line }));
                    this.statusText = `加载完成 · ${downloaded} 字节`;
                } else {
                    this.title = hostOf(effectiveUrl) || '不支持的内容';
                    this.blocks = [{ type: 'p', text: `暂不支持的内容类型：${contentType || '未知'}` }];
                    this.statusText = '不支持的内容类型';
                }

                this.url = effectiveUrl;
                this.displayUrl = effectiveUrl;
                if (recordHistory) { this.pushHistory(effectiveUrl); }
            } catch (e) {
                this.error = String(e || '加载失败');
                this.title = '加载失败';
                this.blocks = [];
                this.images = [];
                this.links = [];
                this.statusText = this.error;
            } finally {
                this.loading = false;
                this.finishProgress();
                exec(`rm -f ${shellQuote(bodyPath)} ${shellQuote(headerPath)} 2>/dev/null; true`).catch(() => undefined);
                this.$forceUpdate();
            }
        },

        goBack() {
            if (!this.canGoBack) { return; }
            this.historyIndex -= 1;
            this.navigate(this.history[this.historyIndex], false);
        },

        goForward() {
            if (!this.canGoForward) { return; }
            this.historyIndex += 1;
            this.navigate(this.history[this.historyIndex], false);
        },

        reload() {
            if (this.url === START_URL) {
                this.showStartPage();
                return;
            }
            this.navigate(this.url, false);
        },

        openHome() {
            this.showStartPage();
            this.pushHistory(START_URL);
        },

        openInput() {
            openSystemInput(
                () => (this.url === START_URL ? '' : this.url),
                (value) => {
                    const target = value.trim();
                    if (target) { this.navigate(target, true); }
                },
                (value) => {
                    if (!value.trim()) { return '请输入网址或关键词'; }
                }
            );
        },

        openLink(index: number) {
            const link = this.links[index];
            if (!link) { return; }
            this.navigate(link.url, true);
        },

        openLinkUrl(url: string) {
            this.navigate(url, true);
        },

        blockClass(block: BrowserBlock): string {
            return `page-block page-block-${block.type}`;
        },
    },
});

export default browser;
