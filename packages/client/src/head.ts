import type { SeoBlock } from './types.js';

/** A framework-neutral head element: render it with your framework, or as HTML with renderHeadTags. */
export type HeadTag =
  | { tag: 'title'; children: string }
  | { tag: 'meta'; attrs: Record<string, string> }
  | { tag: 'link'; attrs: Record<string, string> }
  | { tag: 'script'; attrs: { type: 'application/ld+json' }; children: string };

const present = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/**
 * JSON for a <script> body: "<" is escaped so content can never close the
 * script element, while the result stays valid JSON.
 */
export function safeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

/** Turn a resolved SEO block into head elements, skipping empty values. */
export function headTags(seo: SeoBlock): HeadTag[] {
  const tags: HeadTag[] = [];
  const meta = (key: 'name' | 'property', id: string, content: unknown) => {
    if (present(content)) tags.push({ tag: 'meta', attrs: { [key]: id, content } });
  };

  if (present(seo.title)) tags.push({ tag: 'title', children: seo.title });

  // Prefer the API's ready-made tag lists when present (newer APIs)
  if (seo.meta_tags || seo.link_tags) {
    for (const m of seo.meta_tags ?? []) {
      if (!present(m.content)) continue;
      const attrs: Record<string, string> = m.property ? { property: m.property } : { name: m.name ?? '' };
      tags.push({ tag: 'meta', attrs: { ...attrs, content: m.content } });
    }
    for (const l of seo.link_tags ?? []) {
      if (!present(l.href)) continue;
      tags.push({ tag: 'link', attrs: { rel: l.rel, ...(l.hreflang && { hreflang: l.hreflang }), href: l.href } });
    }
    for (const node of seo.json_ld ?? []) {
      tags.push({ tag: 'script', attrs: { type: 'application/ld+json' }, children: safeJsonLd(node) });
    }
    return tags;
  }
  meta('name', 'description', seo.description);
  meta('name', 'robots', seo.robots);
  if (present(seo.canonical)) tags.push({ tag: 'link', attrs: { rel: 'canonical', href: seo.canonical } });

  const og = seo.open_graph;
  if (og) {
    meta('property', 'og:title', og.title);
    meta('property', 'og:description', og.description);
    meta('property', 'og:url', og.url);
    meta('property', 'og:type', og.type);
    meta('property', 'og:image', og.image);
    meta('property', 'og:image:alt', og.image_alt);
    meta('property', 'og:site_name', og.site_name);
    meta('property', 'og:locale', og.locale);
    if (og.article) {
      meta('property', 'article:published_time', og.article.published_time);
      meta('property', 'article:modified_time', og.article.modified_time);
      meta('property', 'article:author', og.article.author);
      meta('property', 'article:section', og.article.section);
      for (const tag of og.article.tags ?? []) meta('property', 'article:tag', tag);
    }
    if (og.product) {
      meta('property', 'product:price:amount', og.product.price_amount);
      meta('property', 'product:price:currency', og.product.price_currency);
    }
  }
  const tw = seo.twitter;
  if (tw) {
    meta('name', 'twitter:card', tw.card);
    meta('name', 'twitter:site', tw.site);
    meta('name', 'twitter:title', tw.title);
    meta('name', 'twitter:description', tw.description);
    meta('name', 'twitter:image', tw.image);
    meta('name', 'twitter:image:alt', tw.image_alt);
  }
  for (const alt of seo.alternates ?? []) {
    if (present(alt.href) && present(alt.hreflang)) {
      tags.push({ tag: 'link', attrs: { rel: 'alternate', hreflang: alt.hreflang, href: alt.href } });
    }
  }
  for (const node of seo.json_ld ?? []) {
    tags.push({ tag: 'script', attrs: { type: 'application/ld+json' }, children: safeJsonLd(node) });
  }
  return tags;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Head elements as an HTML string, for template-based sites. */
export function renderHeadTags(seo: SeoBlock): string {
  return headTags(seo)
    .map((t) => {
      if (t.tag === 'title') return `<title>${escapeHtml(t.children)}</title>`;
      if (t.tag === 'script') return `<script type="application/ld+json">${t.children}</script>`;
      const attrs = Object.entries(t.attrs)
        .map(([k, v]) => `${k}="${escapeHtml(v)}"`)
        .join(' ');
      return `<${t.tag} ${attrs}>`;
    })
    .join('\n');
}
