/**
 * One guard for every URL that comes from the CMS (links, buttons, navigation, images, media, redirects) and for
 * every redirect target taken from a request. Content editors and query strings are not trusted to supply a scheme:
 * only http, https, mailto, tel, site paths, relative paths and fragments pass. Pure functions, safe in the browser.
 */

/** Control characters (browsers strip tab and newline from URLs, so `java\tscript:` runs) and backslashes (`/\host` is `//host`). */
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u001f\u007f\\]/;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const SAFE_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

/**
 * A CMS-provided href or src as it may be rendered, or null when it must not be.
 * Allowed: `http:`, `https:`, `mailto:`, `tel:`, site paths (`/about`), relative paths, queries and fragments.
 * Refused: every other scheme (`javascript:`, `data:`, `vbscript:`, `blob:` ...), protocol-relative URLs (`//host`),
 * and anything with a control character or a backslash.
 */
export function safeUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const u = url.trim();
  if (!u || UNSAFE_CHARS.test(u)) return null;
  if (u.startsWith('//')) return null;
  const scheme = SCHEME.exec(u)?.[1]?.toLowerCase();
  if (!scheme) return u;
  if (!SAFE_SCHEMES.has(scheme)) return null;
  // http(s) URLs must name a host: "https:evil" and "http:/x" are parsed leniently by browsers
  if ((scheme === 'http' || scheme === 'https') && !/^https?:\/\/[^/?#\s]/i.test(u)) return null;
  return u;
}

/** `safeUrl`, with a fallback for attributes that must have a value. */
export const safeHref = (url: unknown, fallback = '#'): string => safeUrl(url) ?? fallback;

/**
 * A same-site path for a redirect (leaving preview, returning to a form's page): the path, query and fragment of
 * `target` when it resolves to this site's own origin, else `fallback`. The target is parsed against the origin the
 * way a browser would, so `/\evil.example`, `//evil.example`, `/%09/evil.example` and absolute URLs are refused.
 */
export function sameOriginPath(target: unknown, fallback = '/'): string {
  if (typeof target !== 'string' || !target.startsWith('/') || target.length > 2000) return fallback;
  if (UNSAFE_CHARS.test(target)) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    return fallback;
  }
  // an encoded tab, newline or backslash is decoded by some servers and proxies before the browser sees Location
  if (UNSAFE_CHARS.test(decoded) || decoded.startsWith('//')) return fallback;
  const base = 'http://site.invalid';
  let parsed: URL;
  try {
    parsed = new URL(target, base);
  } catch {
    return fallback;
  }
  if (parsed.origin !== base) return fallback;
  const out = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  return out.startsWith('/') && !out.startsWith('//') ? out : fallback;
}

/** Keys whose string values are URLs: `href`, `url`, `src`, `link`, `website`, and names ending in one (`cta_url`). */
const URL_KEY = /(^|_)(url|href|src|link|website)$/i;
export const isUrlKey = (key: string): boolean => URL_KEY.test(key);

/**
 * Where a CMS redirect rule may send a visitor: a site path, or an absolute http(s) URL when `allowExternal` is set
 * or its host is listed in `hosts`. Null for anything else (the rule is then ignored).
 */
export function safeRedirectTarget(to: unknown, opts: { allowExternal?: boolean; hosts?: string[] } = {}): string | null {
  const u = safeUrl(to);
  if (!u) return null;
  if (u.startsWith('/')) return sameOriginPath(u, '') || null;
  if (!/^https?:\/\//i.test(u)) return null;
  if (opts.allowExternal) return u;
  try {
    const host = new URL(u).hostname.toLowerCase();
    return (opts.hosts ?? []).some((h) => h.toLowerCase() === host) ? u : null;
  } catch {
    return null;
  }
}
