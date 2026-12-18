/**
 * Safe URL and redirect-path helpers for CMS-provided links and redirect targets.
 * Framework-neutral and free of Node APIs (safe to import from shared markup helpers).
 */

/** Schemes editors may use in CMS link fields. Everything else (javascript:, data:, vbscript:, …) is refused. */
const SAFE_SCHEME = /^(https?:|mailto:|tel:)/i;

/**
 * A CMS-provided href or src that is safe to put in a link or image: http(s), mailto, tel, a same-site path
 * (`/` but not `//` or `/\`), or a fragment (`#…`). Empty or unsafe values become null.
 */
export function safeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const u = raw.trim();
  if (!u || u.length > 2000) return null;
  // Control characters and backslashes open redirects or break out of attributes
  if (/[\u0000-\u001F\u007F\\]/.test(u)) return null;
  if (u.startsWith('#')) return u;
  if (u.startsWith('/') && !u.startsWith('//')) return u;
  if (SAFE_SCHEME.test(u)) {
    try {
      if (/^https?:/i.test(u)) {
        const parsed = new URL(u);
        if (!parsed.hostname) return null;
      }
      return u;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * A same-origin path for a redirect (preview exit, form flash return, locale switch). Parses against `origin`,
 * requires the same origin, and refuses backslashes, control characters and protocol-relative URLs.
 * Falls back to `fallback` (default `/`) when the value is missing or unsafe.
 */
export function safeRedirectPath(raw: unknown, origin: string, fallback = '/'): string {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const path = raw.trim();
  if (path.length > 2000) return fallback;
  // Backslash (raw or percent-encoded) and controls: browsers treat `/\` like `//`
  if (/[\u0000-\u001F\u007F\\]/i.test(path) || /%(0[0-9a-f]|1[0-9a-f]|7f|5c)/i.test(path)) return fallback;
  if (!path.startsWith('/') || path.startsWith('//')) return fallback;
  try {
    const base = new URL(origin);
    const resolved = new URL(path, base);
    if (resolved.origin !== base.origin) return fallback;
    const out = `${resolved.pathname}${resolved.search}${resolved.hash}` || fallback;
    // URL parsing can decode `%5C` into `\`; refuse that result too
    if (/[\u0000-\u001F\u007F\\]/.test(out) || out.startsWith('//')) return fallback;
    return out;
  } catch {
    return fallback;
  }
}
