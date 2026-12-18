/**
 * What a short link may point at: a path on the Admin UI itself, never another site.
 *
 * `startsWith('/')` is not enough: browsers read `//host` and `/\host` as another host, and strip tabs and
 * newlines before they parse, so `/<tab>/host` is `//host` too. The target is checked when the link is created
 * and again when it is followed (links stored before this check existed are not trusted either).
 */
const MAX_LENGTH = 2048;
// Control characters (browsers strip tab, CR and LF from URLs; the rest have no place in a path) and backslashes
const FORBIDDEN = /[\u0000-\u001f\u007f\\]/;
const ENCODED_SEPARATOR = /%2f|%5c/i;

/** The target as a same-origin path (path, query and hash), or null when it could leave the site. */
export function safeShortLinkTarget(target: unknown, origin: string): string | null {
  if (typeof target !== 'string' || target.length === 0 || target.length > MAX_LENGTH) return null;
  if (!target.startsWith('/') || target.startsWith('//') || FORBIDDEN.test(target)) return null;

  let base: URL;
  let url: URL;
  try {
    base = new URL(origin);
    url = new URL(target, base);
  } catch {
    return null;
  }
  if (url.origin !== base.origin) return null;
  if (url.pathname.startsWith('//') || ENCODED_SEPARATOR.test(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Optional expiry: whole days, 1 to 365. */
export function validExpiresInDays(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 365;
}
