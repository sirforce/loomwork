/**
 * Path rules shared by the three server-side proxies (/api/cms, /api/commerce, /api/forms).
 *
 * Next decodes every catch-all segment after splitting on "/", so `/api/cms/admin%2Fwebhooks` arrives as the single
 * segment "admin/webhooks" and `x%2F..%2F..%2Fmetrics` as "x/../../metrics". Joined into a URL those reach API
 * routes that the role table and the visitor rules, which look at whole segments, never saw. So:
 *   - every segment must be a plain name (no slash, backslash, percent sign, dots-only or control characters);
 *   - the role, the visitor rules, the key choice and the upstream URL all use those same validated segments;
 *   - the upstream URL is checked once more after it is built: it must be exactly the prefix plus the segments.
 */

/** A plain path segment: starts with a letter, digit, `_` or `-`; dots only inside (file names, never `.` or `..`). */
export const PROXY_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** The content API's "any page type" segment (a lone asterisk between /v2/pages/ and the slug), allowed only where a proxy asks for it. */
const WILDCARD = '*';

export function isSafeProxyPath(path: readonly string[], opts: { wildcard?: boolean } = {}): boolean {
  return path.every((segment) => PROXY_SEGMENT.test(segment) || (opts.wildcard === true && segment === WILDCARD));
}

/**
 * The upstream URL for validated segments, or null when the result is not exactly `<prefix>/<segments>` on the
 * base's origin (which can only happen when a segment was not validated first).
 */
export function upstreamUrl(base: string, prefix: string, path: readonly string[], trailingSlash: boolean): URL | null {
  if (!isSafeProxyPath(path, { wildcard: true })) return null;
  const pathname = `${prefix}${path.length ? `/${path.join('/')}` : ''}${trailingSlash ? '/' : ''}`;
  let url: URL;
  let origin: string;
  try {
    origin = new URL(base).origin;
    url = new URL(pathname, base);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname !== pathname) return null;
  return url;
}

/** Content routes whose drafts the Admin UI reads with `preview=1` (the API serves drafts to write keys only). */
const PREVIEW_AREAS = new Set(['pages', 'posts', 'content']);
/** Areas outside `admin/` whose reads the API also gives only to a write key */
// (`schedules`, spec 083: the environment's schedules name content that is not public)
const WRITE_KEY_AREAS = new Set(['workflows', 'bulk', 'preview', 'schedules']);

/**
 * Whether a content proxy request is sent with the environment's write key. Writes and the API's admin routes
 * need it; so do draft previews, but only on content routes: `preview=1` on any other path gets the read key.
 */
export function cmsNeedsWriteKey(method: string, path: readonly string[], query: URLSearchParams): boolean {
  if (method !== 'GET' && method !== 'HEAD') return true;
  if (path[0] === 'admin') return true;
  // Spec 051: review state, bulk operations and preview links are unpublished information: never with a read key
  if (WRITE_KEY_AREAS.has(path[0] ?? '')) return true;
  // ...and so are review notes (spec 071)
  // ...and who is editing an item (spec 076)
  // ...and an item's version history, which holds its drafts, and its schedule (spec 083)
  if (path[0] === 'content' && (path[3] === 'workflow' || path[3] === 'preview' || path[3] === 'notes' || path[3] === 'presence' || path[3] === 'versions' || path[3] === 'schedule')) return true;
  const preview = query.get('preview');
  return (preview === '1' || preview === 'true') && PREVIEW_AREAS.has(path[0] ?? '');
}

/** Upstream content types that a browser would run as a document on the Admin origin. */
const ACTIVE_TYPES = /^(text\/html|application\/xhtml\+xml|image\/svg\+xml)\b/i;

/**
 * Headers for a proxied response. The body comes from the content API and is data, never a page: it is not
 * sniffed, an HTML or SVG body is served as text, and if a browser opens it directly it runs sandboxed.
 */
export function proxyResponseHeaders(upstream: Headers, extra: Record<string, string> = {}): Headers {
  const type = upstream.get('Content-Type') || 'application/json';
  const out = new Headers({
    'Content-Type': ACTIVE_TYPES.test(type.trim()) ? 'text/plain; charset=utf-8' : type,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
    ...extra,
  });
  const disposition = upstream.get('Content-Disposition');
  if (disposition) out.set('Content-Disposition', disposition);
  // An answer the API marked as never to be stored (one that holds a secret shown once) stays so
  if (/\bno-store\b/i.test(upstream.get('Cache-Control') ?? '')) out.set('Cache-Control', 'no-store');
  return out;
}
