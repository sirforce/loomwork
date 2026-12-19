/**
 * Text outputs for spec 039: Markdown, robots.txt, llms.txt, sitemaps, and
 * redirect matching. All pure.
 */
import { decodeEntities } from './resolve-seo.js';
import type { SiteSettings } from './seo.types.js';

// =============================================================================
// HTML -> Markdown (small, dependency-free; covers what rich text editors emit)
// =============================================================================

interface HtmlNode {
  tag: string | null; // null for text
  attrs: Record<string, string>;
  text?: string;
  children: HtmlNode[];
}

const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'embed', 'track']);
const BLOCK = new Set([
  'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'hr', 'table', 'li', 'dl', 'dt', 'dd',
]);
const BR = '\u0000';

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of raw.matchAll(/([\w:-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attrs[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function parseHtml(html: string): HtmlNode[] {
  const root: HtmlNode = { tag: '#root', attrs: {}, children: [] };
  const stack: HtmlNode[] = [root];
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template)[^>]*>[\s\S]*?<\/\1>/gi, '');
  for (const m of cleaned.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+|<)/g)) {
    const top = stack[stack.length - 1]!;
    if (m[4] !== undefined) {
      top.children.push({ tag: null, attrs: {}, text: m[4], children: [] });
      continue;
    }
    const tag = m[2]!.toLowerCase();
    if (m[1]) {
      const idx = stack.map((n) => n.tag).lastIndexOf(tag);
      if (idx > 0) stack.length = idx;
      continue;
    }
    const node: HtmlNode = { tag, attrs: parseAttrs(m[3] ?? ''), children: [] };
    top.children.push(node);
    if (!VOID.has(tag) && !/\/\s*$/.test(m[3] ?? '')) stack.push(node);
  }
  return root.children;
}

function rawText(nodes: HtmlNode[]): string {
  return nodes.map((n) => (n.tag === null ? decodeEntities(n.text ?? '') : n.tag === 'br' ? '\n' : rawText(n.children))).join('');
}

function inline(nodes: HtmlNode[]): string {
  let out = '';
  for (const n of nodes) {
    if (n.tag === null) {
      out += decodeEntities(n.text ?? '').replace(/\s+/g, ' ');
      continue;
    }
    const inner = () => inline(n.children).replace(/\s+/g, ' ').trim();
    switch (n.tag) {
      case 'br': out += BR; break;
      case 'strong': case 'b': { const t = inner(); if (t) out += `**${t}**`; break; }
      case 'em': case 'i': { const t = inner(); if (t) out += `*${t}*`; break; }
      case 'code': out += `\`${rawText(n.children)}\``; break;
      case 'a': {
        const t = inner();
        const href = n.attrs.href;
        out += href && !href.startsWith('javascript:') ? `[${t || href}](${href})` : t;
        break;
      }
      case 'img': {
        if (n.attrs.src) out += `![${n.attrs.alt ?? ''}](${n.attrs.src})`;
        break;
      }
      default: out += inline(n.children);
    }
  }
  return out;
}

function finishInline(s: string): string {
  return s.replace(/[ \t]+/g, ' ').replace(/ ?\u0000 ?/g, '  \n').trim();
}

function blocks(nodes: HtmlNode[]): string[] {
  const out: string[] = [];
  let buffer: HtmlNode[] = [];
  const flush = () => {
    const text = finishInline(inline(buffer));
    if (text) out.push(text);
    buffer = [];
  };
  for (const n of nodes) {
    if (n.tag === null || !BLOCK.has(n.tag)) {
      buffer.push(n);
      continue;
    }
    flush();
    const tag = n.tag;
    if (/^h[1-6]$/.test(tag)) {
      const t = finishInline(inline(n.children)).replace(/ {2}\n/g, ' ');
      if (t) out.push(`${'#'.repeat(Number(tag[1]))} ${t}`);
    } else if (tag === 'p' || tag === 'figcaption' || tag === 'dt' || tag === 'dd') {
      const t = finishInline(inline(n.children));
      if (t) out.push(t);
    } else if (tag === 'ul' || tag === 'ol') {
      const items = n.children.filter((c) => c.tag === 'li');
      const lines = items.map((li, i) => {
        const marker = tag === 'ol' ? `${i + 1}. ` : '- ';
        const parts = blocks(li.children);
        const [first = '', ...rest] = parts;
        return [marker + first, ...rest.map((r) => r.replace(/^/gm, '  '))].join('\n');
      });
      if (lines.length) out.push(lines.join('\n'));
    } else if (tag === 'blockquote') {
      const t = blocks(n.children).join('\n\n');
      if (t) out.push(t.replace(/^/gm, '> '));
    } else if (tag === 'pre') {
      out.push(`\`\`\`\n${rawText(n.children).replace(/\n+$/, '')}\n\`\`\``);
    } else if (tag === 'hr') {
      out.push('---');
    } else if (tag === 'table') {
      const rows: HtmlNode[] = [];
      const collect = (ns: HtmlNode[]) => ns.forEach((c) => (c.tag === 'tr' ? rows.push(c) : c.tag && collect(c.children)));
      collect(n.children);
      const cells = rows.map((r) => r.children.filter((c) => c.tag === 'td' || c.tag === 'th').map((c) => finishInline(inline(c.children)).replace(/\|/g, '\\|')));
      if (cells.length) {
        const width = Math.max(...cells.map((c) => c.length));
        const line = (c: string[]) => `| ${[...c, ...Array(width - c.length).fill('')].join(' | ')} |`;
        out.push([line(cells[0]!), line(Array(width).fill('---')), ...cells.slice(1).map(line)].join('\n'));
      }
    } else {
      out.push(...blocks(n.children));
    }
  }
  flush();
  return out;
}

export function htmlToMarkdown(html: string): string {
  return blocks(parseHtml(html)).join('\n\n');
}

const looksLikeHtml = (s: string) => /<[a-z][\s\S]*>/i.test(s);

/** Plain strings from page / collection fields in order, skipping URLs and references. */
function fieldsToMarkdown(fields: unknown, key?: string): string[] {
  if (typeof fields === 'string') {
    if (key === 'title' || key === 'slug' || key === 'seo') return [];
    const v = fields.trim();
    if (!v || /^https?:\/\/\S+$/.test(v) || /^\/v2\//.test(v)) return [];
    return [looksLikeHtml(v) ? htmlToMarkdown(v) : v].filter(Boolean);
  }
  if (Array.isArray(fields)) return fields.flatMap((f) => fieldsToMarkdown(f));
  if (fields && typeof fields === 'object') {
    return Object.entries(fields).flatMap(([k, v]) => (k === 'seo' || k === 'meta' ? [] : fieldsToMarkdown(v, k)));
  }
  return [];
}

export interface MarkdownItem {
  title: string;
  url: string | null;
  description: string | null;
  body?: string | null;
  fields: Record<string, unknown>;
  faq?: Array<{ question: string; answer: string }> | null;
}

/** An item as clean Markdown, for agents and llms-full.txt. */
export function itemToMarkdown(item: MarkdownItem): string {
  const parts = [`# ${item.title}`];
  if (item.url) parts.push(`URL: ${item.url}`);
  if (item.description) parts.push(`> ${item.description.replace(/\n/g, ' ')}`);
  if (item.body) {
    const md = htmlToMarkdown(item.body);
    if (md) parts.push(md);
  } else {
    parts.push(...fieldsToMarkdown(item.fields));
  }
  if (item.faq?.length) {
    parts.push('## FAQ');
    for (const q of item.faq) parts.push(`### ${q.question}`, q.answer);
  }
  return `${parts.join('\n\n')}\n`;
}

// =============================================================================
// robots.txt and llms.txt
// =============================================================================

const base = (site: SiteSettings) => (site.base_url ? site.base_url.replace(/\/+$/, '') : null);

export function buildRobotsTxt(site: SiteSettings): string {
  if (site.noindex) return 'User-agent: *\nDisallow: /\n';
  // Groups by user agent, in order: "*" first, then AI crawlers (sorted: stored JSON doesn't keep key order),
  // then agents that only appear in custom rules
  const groups = new Map<string, string[]>([['*', ['Allow: /']]]);
  for (const [agent, rule] of Object.entries(site.ai_crawlers ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    groups.set(agent, [`${rule === 'disallow' ? 'Disallow' : 'Allow'}: /`]);
  }
  for (const rule of site.robots?.rules ?? []) {
    const lines = groups.get(rule.user_agent) ?? [];
    for (const p of rule.allow ?? []) lines.push(`Allow: ${p}`);
    for (const p of rule.disallow ?? []) lines.push(`Disallow: ${p}`);
    if (lines.length) groups.set(rule.user_agent, lines);
  }
  const blocks = [...groups].map(([agent, lines]) => [`User-agent: ${agent}`, ...lines].join('\n'));
  // eslint-disable-next-line no-control-regex
  const extra = (site.robots?.extra ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
  if (extra) blocks.push(extra);
  const b = base(site);
  if (b) blocks.push(`Sitemap: ${b}/sitemap.xml`);
  return `${blocks.join('\n\n')}\n`;
}

export interface LlmsSection {
  title: string;
  entries: Array<{ title: string; url: string | null; description: string | null }>;
}

function llmsHeader(site: SiteSettings): string[] {
  const parts = [`# ${site.name || 'Site'}`];
  if (site.llms?.summary) parts.push(`> ${site.llms.summary.replace(/\n+/g, ' ')}`);
  return parts;
}

export function buildLlmsTxt(site: SiteSettings, sections: LlmsSection[]): string {
  const parts = llmsHeader(site);
  for (const section of sections) {
    const lines = section.entries
      .filter((e) => e.url)
      .map((e) => `- [${e.title.replace(/[[\]]/g, '')}](${e.url})${e.description ? `: ${e.description.replace(/\n+/g, ' ')}` : ''}`);
    if (lines.length) parts.push(`## ${section.title}`, lines.join('\n'));
  }
  return `${parts.join('\n\n')}\n`;
}

export function buildLlmsFullTxt(site: SiteSettings, documents: string[]): string {
  const header = llmsHeader(site).join('\n\n');
  const body = documents.map((d) => d.trim()).filter(Boolean).join('\n\n---\n\n');
  return `${header}${body ? `\n\n${body}` : ''}\n`;
}

// =============================================================================
// Sitemaps
// =============================================================================

export const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function buildSitemapIndex(entries: Array<{ loc: string; lastmod?: string | null }>): string {
  const body = entries
    .map((e) => `<sitemap><loc>${escapeXml(e.loc)}</loc>${e.lastmod ? `<lastmod>${escapeXml(e.lastmod)}</lastmod>` : ''}</sitemap>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}${body ? '\n' : ''}</sitemapindex>\n`;
}

export interface SitemapEntry {
  loc: string;
  lastmod?: string | null;
  changefreq?: string | null;
  priority?: number | null;
  alternates?: Array<{ hreflang: string; href: string }>;
  images?: Array<{ loc: string; title?: string | null }>;
  /** Google video sitemap entries (spec 063). */
  videos?: Array<{
    thumbnail_loc: string;
    title: string;
    description: string;
    content_loc: string;
    duration?: number | null;
    publication_date?: string | null;
  }>;
}

export function buildSitemap(entries: SitemapEntry[]): string {
  const body = entries
    .map((e) => {
      let xml = `<url><loc>${escapeXml(e.loc)}</loc>`;
      if (e.lastmod) xml += `<lastmod>${escapeXml(e.lastmod)}</lastmod>`;
      if (e.changefreq) xml += `<changefreq>${escapeXml(e.changefreq)}</changefreq>`;
      if (e.priority !== null && e.priority !== undefined) xml += `<priority>${e.priority}</priority>`;
      for (const a of e.alternates ?? []) {
        xml += `<xhtml:link rel="alternate" hreflang="${escapeXml(a.hreflang)}" href="${escapeXml(a.href)}"/>`;
      }
      for (const img of e.images ?? []) {
        xml += `<image:image><image:loc>${escapeXml(img.loc)}</image:loc>${img.title ? `<image:title>${escapeXml(img.title)}</image:title>` : ''}</image:image>`;
      }
      for (const v of e.videos ?? []) {
        xml += '<video:video>';
        xml += `<video:thumbnail_loc>${escapeXml(v.thumbnail_loc)}</video:thumbnail_loc>`;
        xml += `<video:title>${escapeXml(v.title)}</video:title>`;
        xml += `<video:description>${escapeXml(v.description)}</video:description>`;
        xml += `<video:content_loc>${escapeXml(v.content_loc)}</video:content_loc>`;
        if (typeof v.duration === 'number' && v.duration > 0) xml += `<video:duration>${Math.max(1, Math.min(28800, Math.round(v.duration)))}</video:duration>`;
        if (v.publication_date) xml += `<video:publication_date>${escapeXml(v.publication_date)}</video:publication_date>`;
        xml += '</video:video>';
      }
      return `${xml}</url>`;
    })
    .join('\n');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n' +
    `${body}${body ? '\n' : ''}</urlset>\n`
  );
}

// =============================================================================
// Redirect matching
// =============================================================================

export interface RedirectRule {
  id: string;
  from: string;
  to: string;
  status: number;
}

/** Paths longer than this are refused at lookup (and wildcards cannot be made to hang on them). */
export const MAX_REDIRECT_PATH_LENGTH = 2048;
/** At most this many `*` in a `from` pattern. Matching is linear in path length × segments. */
export const MAX_REDIRECT_WILDCARDS = 2;

export function normalizePath(path: string): string {
  const p = path.split('?')[0]!.split('#')[0]!;
  const withSlash = p.startsWith('/') ? p : `/${p}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
}

/**
 * Match a path against a `from` pattern with up to {@link MAX_REDIRECT_WILDCARDS} `*` wildcards.
 * Linear in the length of the path: each `*` takes the shortest stretch that lets the rest match
 * (standard non-backtracking wildcard match), so a pathological pattern cannot hang the event loop.
 */
export function matchWildcard(pattern: string, path: string): string[] | null {
  const stars = (pattern.match(/\*/g) ?? []).length;
  if (stars > MAX_REDIRECT_WILDCARDS) return null;
  const parts = pattern.split('*');
  if (parts.length === 1) return path === pattern ? [] : null;

  // First literal must be a prefix; last literal (if any) must be a suffix
  const head = parts[0]!;
  const tail = parts[parts.length - 1]!;
  if (!path.startsWith(head)) return null;
  if (tail && !path.endsWith(tail)) return null;
  if (head.length + (tail === head && parts.length === 2 ? 0 : tail.length) > path.length) return null;

  const captures: string[] = [];
  let cursor = head.length;
  const end = path.length - tail.length;

  for (let i = 1; i < parts.length - 1; i++) {
    const lit = parts[i]!;
    if (lit === '') {
      // Adjacent wildcards: the earlier one takes nothing (shortest), the next continues
      captures.push('');
      continue;
    }
    const at = path.indexOf(lit, cursor);
    if (at === -1 || at > end) return null;
    captures.push(path.slice(cursor, at));
    cursor = at + lit.length;
  }
  if (cursor > end) return null;
  captures.push(path.slice(cursor, end));
  return captures;
}

/** The redirect for a path: exact matches first, then the most specific wildcard. */
export function matchRedirect(rules: RedirectRule[], path: string): { id: string; to: string; status: number } | null {
  if (path.length > MAX_REDIRECT_PATH_LENGTH) return null;
  const target = normalizePath(path);
  const exact = rules.find((r) => !r.from.includes('*') && normalizePath(r.from) === target);
  if (exact) return { id: exact.id, to: exact.to, status: exact.status };
  const wildcards = rules
    .filter((r) => {
      const stars = (r.from.match(/\*/g) ?? []).length;
      return stars >= 1 && stars <= MAX_REDIRECT_WILDCARDS;
    })
    .sort((a, b) => b.from.indexOf('*') - a.from.indexOf('*') || b.from.length - a.from.length);
  for (const r of wildcards) {
    const captures = matchWildcard(r.from, target) ?? matchWildcard(r.from, `${target}/`);
    if (captures) {
      let i = 0;
      const to = r.to.replace(/\*/g, () => captures[i++] ?? '');
      return { id: r.id, to, status: r.status };
    }
  }
  return null;
}
