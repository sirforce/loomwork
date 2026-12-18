/**
 * Head tags. Every page, post and collection item carries a resolved `seo`
 * block from the API; this file only adapts it:
 *  - `listingSeo` builds a block for routes that have no item of their own (blog
 *    archives, generated collection indexes), from the site settings;
 *  - `rewriteOrigin` swaps the site's `base_url` for the URL the starter is
 *    served from (SITE_URL), so canonicals and sitemaps point at this deployment.
 */
import type { SeoBlock } from '@loomwork-cms/client';
import type { Site } from './types';

export { headTags, renderHeadTags, safeJsonLd } from '@loomwork-cms/client';

/** Replace one origin with another in every string of a value (deep). */
export function rewriteOrigin<T>(value: T, from: string | undefined, to: string | undefined): T {
  if (!from || !to) return value;
  const a = from.replace(/\/+$/, '');
  const b = to.replace(/\/+$/, '');
  if (a === b) return value;
  const walk = (v: any): any => {
    if (typeof v === 'string') return v === a || v.startsWith(`${a}/`) || v.startsWith(`${a}#`) ? b + v.slice(a.length) : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value);
}

/** Text outputs (robots.txt, sitemaps, llms.txt, feeds): replace the base URL. */
export function rewriteText(text: string, from: string | undefined, to: string | undefined): string {
  if (!from || !to) return text;
  const a = from.replace(/\/+$/, '');
  const b = to.replace(/\/+$/, '');
  return a === b ? text : text.split(a).join(b);
}

/**
 * An seo block for a route without its own item, built only from site settings:
 * the title follows the site's title separator, the image is the site default,
 * and the JSON-LD has the WebSite node and a CollectionPage for the route.
 */
export function listingSeo(site: Site, opts: { title: string; path: string; locale: string; description?: string; noindex?: boolean }): SeoBlock {
  const base = (site.base_url ?? '').replace(/\/+$/, '');
  const sep = site.title_separator ?? ' | ';
  const name = site.name ?? '';
  const url = `${base}${opts.path === '/' ? '/' : opts.path}`;
  const title = name && opts.title !== name ? `${opts.title}${sep}${name}` : opts.title;
  const description = opts.description ?? (site.llms as { summary?: string } | undefined)?.summary?.slice(0, 160) ?? null;
  const image = (site.default_og_image as string | undefined) ?? null;
  const robots = [site.noindex || opts.noindex ? 'noindex, nofollow' : 'index, follow', 'max-image-preview:large'].join(', ');
  return {
    title,
    description,
    canonical: url,
    robots,
    open_graph: { title, description, url, type: 'website', image, image_alt: null, site_name: name || null, locale: opts.locale },
    twitter: { card: image ? 'summary_large_image' : 'summary', site: (site.twitter_site as string | undefined) ?? null, title, description, image },
    alternates: null,
    json_ld: [
      { '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${base}/#website`, name, url: `${base}/`, inLanguage: opts.locale },
      { '@context': 'https://schema.org', '@type': 'CollectionPage', '@id': `${url}#main`, name: opts.title, url, inLanguage: opts.locale },
    ],
  };
}
