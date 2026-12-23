/**
 * URL and path helpers. Framework-neutral: shared by the Next.js and Astro starters.
 *
 * The API resolves every item's public URL (`seo.url`) from the type's `url_pattern`
 * and the site's `base_url`. The site turns those into local paths, so links work on
 * any host (localhost, preview deployments, production).
 */

/** Strip trailing slashes (but keep "/"). */
export function normalizePath(path: string): string {
  const p = path.split(/[?#]/)[0] || '/';
  const withSlash = p.startsWith('/') ? p : `/${p}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') || '/' : withSlash;
}

/**
 * Turn an absolute URL from the API into a local path (keeping any #fragment).
 * Returns null for URLs on another host.
 */
export function toLocalPath(url: string | null | undefined, baseUrl: string | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('/')) return url;
  const base = (baseUrl ?? '').replace(/\/+$/, '');
  if (base && (url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}#`))) {
    const rest = url.slice(base.length);
    return rest.startsWith('/') ? rest : `/${rest}`;
  }
  return null;
}

/** Split a locale prefix off a path: "/fr/journal/x" → { locale: "fr", path: "/journal/x" }. */
export function splitLocale(path: string, locales: string[], defaultLocale: string): { locale: string; path: string } {
  const clean = normalizePath(path);
  const first = clean.split('/')[1];
  if (first && first !== defaultLocale && locales.includes(first)) {
    const rest = clean.slice(first.length + 1);
    return { locale: first, path: rest || '/' };
  }
  return { locale: defaultLocale, path: clean };
}

/**
 * Pages the site serves in its default locale only: its own /privacy, /demo and /forms/<key>, and the shop
 * (/shop, a product, the cart) when the CMS has a commerce catalog. Links to them carry no locale prefix and they
 * offer no language switcher, so a visitor reading another locale is never sent to an address that does not exist.
 */
export function defaultLocaleOnly(path: string, commerce: boolean): boolean {
  const p = normalizePath(path);
  if (p === '/privacy' || p === '/demo' || /^\/forms\/[^/]+$/.test(p)) return true;
  return commerce && (p === '/shop' || p.startsWith('/shop/'));
}

/** Add a locale prefix to a local path for non-default locales. External URLs pass through. */
export function localizePath(path: string, locale: string, defaultLocale: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  if (locale === defaultLocale) return path;
  const [p, hash] = path.split('#');
  const localized = p === '/' || p === '' ? `/${locale}` : `/${locale}${p}`;
  return hash !== undefined ? `${localized}#${hash}` : localized;
}

/** The blog's base path from the site's post url_pattern ("/journal/{slug}" → "/journal"). */
export function postsBasePath(site: object): string {
  const pattern = ((site as { posts?: unknown }).posts as { url_pattern?: string } | undefined)?.url_pattern ?? '/blog/{slug}';
  const base = pattern.split('{')[0]!.replace(/\/+$/, '');
  return base || '/blog';
}

/** "/v2/pages/brew-guide/pour-over/" → { type: "brew-guide", slug: "pour-over" } */
export function parsePageRef(value: unknown): { type: string; slug: string } | null {
  if (typeof value !== 'string') return null;
  const m = /^\/v2\/pages\/([^/]+)\/([^/]+)\/?$/.exec(value);
  return m ? { type: decodeURIComponent(m[1]!), slug: decodeURIComponent(m[2]!) } : null;
}

/** Is this an internal path (not a full URL, mailto: or tel:)? */
export function isInternalHref(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//');
}
