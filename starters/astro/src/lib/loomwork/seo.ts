/**
 * <head> from the API's resolved `seo` block. Framework-neutral.
 *
 * The API returns ready-to-render `meta_tags` and `link_tags` alongside the structured
 * fields (spec 039). When they're present we use them as-is (they include tags such as
 * article:published_time and twitter:image:alt); otherwise we fall back to the client's
 * `headTags` helper, which builds the same tags from the structured fields.
 */
import { headTags, safeJsonLd, type HeadTag, type SeoBlock, type SiteSettings } from '@loomwork-cms/client';

export type MetaTag = { name?: string; property?: string; content: string };
export type LinkTag = { rel: string; href: string; hreflang?: string };

/** The seo block as the API actually returns it (a superset of the client's SeoBlock type). */
export type ResolvedSeo = SeoBlock & {
  url?: string | null;
  answer?: string | null;
  meta_tags?: MetaTag[];
  link_tags?: LinkTag[];
  open_graph?: (NonNullable<SeoBlock['open_graph']> & {
    article?: { published_time?: string | null; modified_time?: string | null; author?: string | null } | null;
  }) | null;
  twitter?: (NonNullable<SeoBlock['twitter']> & { image_alt?: string | null }) | null;
};

const present = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Head elements for a seo block: title, meta, link and JSON-LD script tags. */
export function headElements(seo: ResolvedSeo): HeadTag[] {
  if (!Array.isArray(seo.meta_tags) || !Array.isArray(seo.link_tags)) return headTags(seo);
  const tags: HeadTag[] = [];
  if (present(seo.title)) tags.push({ tag: 'title', children: seo.title });
  for (const m of seo.meta_tags) {
    if (!present(m.content)) continue;
    if (present(m.name)) tags.push({ tag: 'meta', attrs: { name: m.name, content: m.content } });
    else if (present(m.property)) tags.push({ tag: 'meta', attrs: { property: m.property, content: m.content } });
  }
  for (const l of seo.link_tags) {
    if (!present(l.rel) || !present(l.href)) continue;
    tags.push({ tag: 'link', attrs: { rel: l.rel, ...(present(l.hreflang) && { hreflang: l.hreflang }), href: l.href } });
  }
  for (const node of seo.json_ld ?? []) {
    tags.push({ tag: 'script', attrs: { type: 'application/ld+json' }, children: safeJsonLd(node) });
  }
  return tags;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Head elements as an HTML string (attribute values escaped, JSON-LD made script-safe). */
export function renderHead(seo: ResolvedSeo): string {
  return headElements(seo)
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

/** Add noindex to a seo block (used for draft previews). */
export function withNoindex(seo: ResolvedSeo): ResolvedSeo {
  const robots = 'noindex, nofollow';
  return {
    ...seo,
    robots,
    meta_tags: seo.meta_tags?.map((m) => (m.name === 'robots' ? { ...m, content: robots } : m)),
  };
}

/**
 * A seo block for pages the site builds itself (blog index, category, tag and author
 * listings, collection indexes): built only from the site settings, with the same
 * shape as the API's, so the same head renderer applies.
 */
export function listingSeo(
  site: SiteSettings,
  opts: { title: string; description?: string | null; path: string; locale: string; noindex?: boolean; type?: string }
): ResolvedSeo {
  const base = String(site.base_url ?? '').replace(/\/+$/, '');
  const siteName = String(site.name ?? '');
  const sep = String((site as { title_separator?: string }).title_separator ?? ' | ');
  const title = siteName && opts.title !== siteName ? `${opts.title}${sep}${siteName}` : opts.title;
  const url = base ? `${base}${opts.path === '/' ? '/' : opts.path}` : null;
  const description = opts.description ?? (site as { llms?: { summary?: string } }).llms?.summary ?? null;
  const image = present(site.default_og_image) ? site.default_og_image : null;
  const robots = opts.noindex || (site as { noindex?: boolean }).noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large';
  const crumbs = opts.path.split('/').filter(Boolean);
  const json_ld: Array<Record<string, unknown>> = [
    {
      '@context': 'https://schema.org',
      '@type': opts.type ?? 'CollectionPage',
      name: opts.title,
      ...(url && { url }),
      ...(description && { description }),
      inLanguage: opts.locale,
      ...(base && { isPartOf: { '@id': `${base}/#website` } }),
    },
  ];
  if (base && crumbs.length) {
    json_ld.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: siteName || 'Home', item: `${base}/` },
        ...crumbs.map((c, i) => ({
          '@type': 'ListItem',
          position: i + 2,
          name: i === crumbs.length - 1 ? opts.title : c,
          item: `${base}/${crumbs.slice(0, i + 1).join('/')}`,
        })),
      ],
    });
  }
  return {
    title,
    description,
    url,
    canonical: url,
    robots,
    open_graph: {
      title,
      description,
      url,
      type: 'website',
      image,
      image_alt: image ? siteName : null,
      site_name: siteName || null,
      locale: opts.locale,
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      site: (site.twitter_site as string | undefined) ?? null,
      title,
      description,
      image,
    },
    alternates: [],
    json_ld,
  };
}
