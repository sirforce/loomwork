/**
 * Pages the site adds itself: /contact (the CMS contact page, if there is one, with the CMS form), /privacy, /demo
 * (where buy, book and sign-up buttons lead on demo sites) and /forms/<key>. Framework-neutral.
 */
import { applyDemo, CONTACT_PATH, DEMO_PATH, demoChrome, demoSeo, PRIVACY_PATH, SHOWCASE_DEMOS } from './demo';
import type { Link } from './content';
import { buildPageModel, chrome, type Chrome, type DataSource, type PageModel } from './page-model';
import { resolveRoute } from './routing';
import { listingSeo, type ResolvedSeo } from './seo';
import type { SiteIndex } from './site-index';
import { imageUrl, productPath, toMajorString, type ProductDetail } from './commerce';
import { safeUrl } from './urls';

/** Paths served by the site's own pages; the content catch-all leaves them alone. */
export const SITE_PATHS = [CONTACT_PATH, PRIVACY_PATH, DEMO_PATH];
export const FORMS_BASE = '/forms';

export const isSitePath = (path: string) => SITE_PATHS.includes(path.replace(/\/+$/, '') || '/') || path.startsWith(`${FORMS_BASE}/`);

/**
 * Where /favicon.ico leads: the site's logo (the icon every page names) when it is a safe https URL or a path on
 * the site, else the starter's own icon.
 */
export function faviconTarget(logo: string | null | undefined, fallback: string): string {
  const safe = safeUrl(logo);
  return safe && (safe.startsWith('https://') || (safe.startsWith('/') && !safe.startsWith('//'))) ? safe : fallback;
}

/** Header and footer for a site page (default locale). */
export function siteChrome(index: SiteIndex, path: string, demo: boolean, demoLinks: Link[] = SHOWCASE_DEMOS): Chrome {
  const own = chrome(index, { kind: 'page', locale: index.defaultLocale, path }, null);
  return demo ? demoChrome(own, index, demoLinks) : own;
}

/** Head tags for a site page, from the site settings; demo titles on demo sites. */
export function siteSeo(index: SiteIndex, opts: { title: string; path: string; description?: string; demo: boolean; noindex?: boolean }): ResolvedSeo {
  const seo = listingSeo(index.site, { title: opts.title, path: opts.path, locale: index.defaultLocale, type: 'WebPage', description: opts.description ?? null, noindex: opts.noindex });
  return opts.demo ? demoSeo(seo, index.name) : seo;
}

/**
 * Head tags for a product page (/shop/<slug>): the API's resolved `seo` for the product when it has one (og:type
 * product, its price, image and canonical URL), else built here from the product itself (spec 062).
 */
export function productSeo(index: SiteIndex, product: ProductDetail, opts: { demo: boolean }): ResolvedSeo {
  const api = product.seo as ResolvedSeo | null | undefined;
  if (api && typeof api === 'object' && (Array.isArray(api.meta_tags) || api.open_graph)) {
    // The page renders its own Product JSON-LD (offers, variants); the API's would be a second, poorer Product node
    const json_ld = Array.isArray(api.json_ld) ? api.json_ld.filter((n) => !['Product', 'ProductGroup'].includes(String((n as { '@type'?: unknown })['@type']))) : api.json_ld;
    const own = { ...api, json_ld } as ResolvedSeo;
    return opts.demo ? demoSeo(own, index.name) : own;
  }
  const seo = siteSeo(index, { title: product.title, path: productPath(product.slug), demo: opts.demo, description: product.summary ?? undefined });
  const first = product.images?.[0];
  const image = imageUrl(first) ?? seo.open_graph?.image ?? null;
  const alt = (first && typeof first === 'object' && first.alt) || (image ? product.title : null);
  const variant = product.variants?.[0];
  return {
    ...seo,
    open_graph: {
      ...seo.open_graph,
      type: 'product',
      image,
      image_alt: alt,
      ...(variant && { product: { price_amount: toMajorString(variant.price, variant.currency), price_currency: variant.currency.toUpperCase() } }),
    },
    twitter: { ...seo.twitter, card: image ? 'summary_large_image' : 'summary', image, image_alt: alt },
  } as ResolvedSeo;
}

/** The CMS's contact page at /contact, when it has one (with demo notices applied). */
export async function contactPageModel(index: SiteIndex, ds: DataSource, demo: boolean, path = CONTACT_PATH, demoLinks: Link[] = SHOWCASE_DEMOS): Promise<PageModel | null> {
  const route = resolveRoute(index, path);
  if (!route || route.kind !== 'page') return null;
  const model = await buildPageModel(index, route, ds);
  if (!model) return null;
  return demo ? applyDemo(model, index, demoLinks) : model;
}
