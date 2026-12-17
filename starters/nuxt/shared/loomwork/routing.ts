/**
 * URL patterns, locales and redirects. Pure functions, no I/O.
 *
 * Routes come from content: every page type and collection has a
 * `schema.seo.url_pattern` such as "/brew-guides/{slug}", "/cafes/{fields.slug}"
 * or "/faq#{fields.slug}" (an anchor on another page). Posts use the site's
 * `posts.url_pattern` (default "/blog/{slug}").
 */

/** Read a dotted path ("fields.slug") from an object. */
export function getPath(obj: unknown, path: string): unknown {
  let cur: any = obj;
  for (const part of path.split('.')) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}

/**
 * Fill a url pattern from an item. `{slug}`, `{locale}` and `{fields.x}` are
 * supported; collection items keep their fields at the top level, so
 * `{fields.x}` falls back to `x`.
 */
export function fillPattern(pattern: string, item: Record<string, unknown>): string | null {
  let missing = false;
  const out = pattern.replace(/\{([^}]+)\}/g, (_, key: string) => {
    let v = getPath(item, key);
    if (v == null && key.startsWith('fields.')) v = getPath(item, key.slice(7));
    if (v == null || v === '') {
      missing = true;
      return '';
    }
    return encodeURIComponent(String(v));
  });
  return missing ? null : out;
}

/** Path and fragment of a filled pattern. */
export function splitFragment(url: string): { path: string; fragment: string | null } {
  const i = url.indexOf('#');
  return i < 0 ? { path: url, fragment: null } : { path: url.slice(0, i), fragment: url.slice(i + 1) };
}

/** "/brew-guides/{slug}" → "/brew-guides"; "/faq#{x}" → "/faq"; "/{slug}" → "/" */
export function patternParent(pattern: string): string {
  const { path, fragment } = splitFragment(pattern);
  if (fragment !== null) return normalizePath(path);
  const i = path.indexOf('{');
  const fixed = i < 0 ? path : path.slice(0, i);
  return normalizePath(fixed.replace(/\/[^/]*$/, '') || '/');
}

/** Whether the pattern describes an anchor on another page rather than its own route. */
export const isAnchorPattern = (pattern: string) => pattern.includes('#');

export function normalizePath(path: string): string {
  if (!path) return '/';
  let p = path.split('?')[0]?.split('#')[0] ?? '';
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/{2,}/g, '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  return p;
}

/** Split a locale prefix off a path: "/fr/journal/x" → { locale: "fr", path: "/journal/x" }. */
export function splitLocale(path: string, locales: string[], defaultLocale: string): { locale: string; path: string } {
  const p = normalizePath(path);
  const first = p.split('/')[1];
  if (first && first !== defaultLocale && locales.includes(first)) {
    return { locale: first, path: normalizePath(p.slice(first.length + 1)) };
  }
  return { locale: defaultLocale, path: p };
}

/** Add a locale prefix for non-default locales. */
export function localizePath(path: string, locale: string, defaultLocale: string): string {
  if (!path.startsWith('/') || locale === defaultLocale) return path;
  return path === '/' ? `/${locale}` : `/${locale}${path}`;
}

/** An absolute URL on the site's base URL → a local path (with fragment and query). Other URLs pass through. */
export function toLocalHref(href: string, baseUrl?: string): string {
  if (!href) return href;
  if (baseUrl) {
    const base = baseUrl.replace(/\/+$/, '');
    if (href === base) return '/';
    if (href.startsWith(`${base}/`) || href.startsWith(`${base}#`) || href.startsWith(`${base}?`)) {
      const rest = href.slice(base.length);
      return rest.startsWith('/') ? rest : `/${rest}`;
    }
  }
  return href;
}

/** Localize an internal link inside content (leaves external, mailto, tel and anchors alone). */
export function localizeHref(href: string, locale: string, defaultLocale: string, locales: string[]): string {
  if (!href || !href.startsWith('/') || href.startsWith('//')) return href;
  const { locale: already } = splitLocale(href, locales, defaultLocale);
  if (already !== defaultLocale) return href;
  return localizePath(href, locale, defaultLocale);
}

export interface RedirectRule {
  from: string;
  to: string;
  status: number;
}

/**
 * Match a path against redirect rules: exact rules first, then wildcard rules
 * (most specific first), with each `*` in `to` replaced by the matched text.
 * Mirrors the API's own matching so the site and `/v2/seo/redirects/?path=` agree.
 */
export function matchRedirect(rules: RedirectRule[], path: string): RedirectRule | null {
  const target = normalizePath(path);
  const exact = rules.find((r) => !r.from.includes('*') && normalizePath(r.from) === target);
  if (exact) return exact;
  const wildcards = rules
    .filter((r) => r.from.includes('*'))
    .sort((a, b) => b.from.indexOf('*') - a.from.indexOf('*') || b.from.length - a.from.length);
  for (const r of wildcards) {
    const re = new RegExp(`^${r.from.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('(.*)')}$`);
    const m = re.exec(target) ?? re.exec(`${target}/`);
    if (m) {
      let i = 1;
      return { from: r.from, to: r.to.replace(/\*/g, () => m[i++] ?? ''), status: r.status };
    }
  }
  return null;
}

/** One routable thing in the site. */
export type RouteTarget =
  | { kind: 'page'; pageType: string; slug: string }
  | { kind: 'item'; collection: string; id: number }
  | { kind: 'post'; slug: string };

export interface RouteTable {
  /** path → target, for pages, collection items with their own route, and nothing else (posts are matched by pattern) */
  paths: Map<string, RouteTarget>;
  /** parent path → page types / collections whose items live below it or are anchored on it */
  children: Map<string, Array<{ kind: 'pages'; pageType: string } | { kind: 'collection'; key: string; anchor: boolean }>>;
  postsPattern: string;
  postsBase: string;
}

/** Build the route table from page types, collections and their items (default locale). */
export function buildRouteTable(input: {
  pageTypes: Array<{ slug: string; schema: { seo?: { url_pattern?: string } } }>;
  collections: Array<{ key: string; schema: { seo?: { url_pattern?: string } } }>;
  pages: Record<string, Array<{ slug: string; fields?: Record<string, unknown> }>>;
  items: Record<string, Array<Record<string, unknown> & { meta: { id: number } }>>;
  postsPattern?: string;
}): RouteTable {
  const paths = new Map<string, RouteTarget>();
  const children: RouteTable['children'] = new Map();
  const addChild = (parent: string, entry: any) => {
    const list = children.get(parent) ?? [];
    list.push(entry);
    children.set(parent, list);
  };

  for (const pt of input.pageTypes) {
    const pattern = pt.schema.seo?.url_pattern ?? `/${pt.slug}/{slug}`;
    for (const page of input.pages[pt.slug] ?? []) {
      const url = fillPattern(pattern, page as Record<string, unknown>);
      if (url) {
        const { path } = splitFragment(url);
        const key = normalizePath(path);
        if (!paths.has(key)) paths.set(key, { kind: 'page', pageType: pt.slug, slug: page.slug });
      }
    }
    // A pattern with its own segment ("/brew-guides/{slug}") gets an index listing at its parent.
    if (pattern.includes('{') && patternParent(pattern) !== '/') addChild(patternParent(pattern), { kind: 'pages', pageType: pt.slug });
  }

  for (const c of input.collections) {
    const pattern = c.schema.seo?.url_pattern;
    if (!pattern) continue;
    const anchor = isAnchorPattern(pattern);
    addChild(patternParent(pattern), { kind: 'collection', key: c.key, anchor });
    if (anchor) continue;
    for (const item of input.items[c.key] ?? []) {
      const url = fillPattern(pattern, item);
      if (url) {
        const key = normalizePath(url);
        if (!paths.has(key)) paths.set(key, { kind: 'item', collection: c.key, id: item.meta.id });
      }
    }
  }

  const postsPattern = input.postsPattern ?? '/blog/{slug}';
  return { paths, children, postsPattern, postsBase: patternParent(postsPattern) };
}

/** The post slug for a path, when the path matches the posts pattern. */
export function matchPostPath(path: string, postsPattern: string): string | null {
  const re = new RegExp(
    `^${normalizePath(postsPattern)
      .split(/\{[^}]+\}/)
      .map((s) => s.replace(/[.+?^${}()|[\]\\*]/g, '\\$&'))
      .join('([^/]+)')}$`
  );
  const m = re.exec(normalizePath(path));
  return m?.[1] ? decodeURIComponent(m[1]) : null;
}

/** Blog sub-routes under the posts base: /category/x, /tag/x, /author/x. */
export function matchBlogFilter(path: string, postsBase: string): { kind: 'category' | 'tag' | 'author'; slug: string } | null {
  const base = postsBase === '/' ? '' : postsBase;
  const m = new RegExp(`^${base.replace(/[.+?^${}()|[\]\\]/g, '\\$&')}/(category|tag|author)/([^/]+)$`).exec(normalizePath(path));
  return m?.[2] ? { kind: m[1] as 'category' | 'tag' | 'author', slug: decodeURIComponent(m[2]) } : null;
}

export function postHref(slug: string, postsPattern: string): string {
  return fillPattern(postsPattern, { slug }) ?? `/blog/${slug}`;
}

export function blogFilterHref(postsBase: string, kind: 'category' | 'tag' | 'author', slug: string): string {
  return `${postsBase === '/' ? '' : postsBase}/${kind}/${encodeURIComponent(slug)}`;
}
