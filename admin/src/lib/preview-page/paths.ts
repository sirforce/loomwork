/**
 * The addresses of the public preview page (spec 083, step 3). They are the only pages of the Admin UI that
 * answer without a session and show a tenant's content, so what counts as one is decided here, exactly, and
 * nowhere else: `/preview/<token>`, the five actions under it, and `/preview/return`. Anything else that starts
 * with `/preview` is an ordinary Admin path and needs a session.
 */
export const PREVIEW_TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

/** What a reviewer's browser posts (JSON, same origin), and the link that starts a member's sign-in */
export const PREVIEW_POSTS = ['unlock', 'code', 'verify', 'feedback'] as const;
export type PreviewPost = (typeof PREVIEW_POSTS)[number];
const SIGN_IN = 'sign-in';
/** Where a member comes back to after signing in; the link they were opening is in a cookie, not the address */
export const PREVIEW_RETURN = '/preview/return';

export interface PreviewPath {
  /** Null for `/preview/return` */
  token: string | null;
  action: 'page' | PreviewPost | 'sign-in' | 'return';
}

/** The preview page address this path is, or null. Exact: no prefixes, no extra segments, no encoded characters. */
export function previewPath(pathname: string): PreviewPath | null {
  if (pathname === PREVIEW_RETURN) return { token: null, action: 'return' };
  const parts = pathname.split('/');
  // ['', 'preview', token] or ['', 'preview', token, action]
  if (parts.length < 3 || parts.length > 4 || parts[0] !== '' || parts[1] !== 'preview') return null;
  const token = parts[2] ?? '';
  if (!PREVIEW_TOKEN.test(token)) return null;
  if (parts.length === 3) return { token, action: 'page' };
  const action = parts[3];
  if (action === SIGN_IN) return { token, action: 'sign-in' };
  return (PREVIEW_POSTS as readonly string[]).includes(action ?? '') ? { token, action: action as PreviewPost } : null;
}

type OriginEnv = Record<string, string | undefined>;

/**
 * Whether a request to a preview address may go on. Reading is a GET; the four actions are POSTs of JSON from
 * this site's own pages. A form on another site cannot send JSON, and a script there cannot send it without
 * this site's permission, which it never gets: so nothing can be posted here from elsewhere, with or without
 * anyone's cookies. (The actions use no Admin session anyway: see `member.ts` for the one exception.)
 */
export function allowPreviewRequest(
  request: { method: string; nextUrl: { origin: string }; headers: Headers },
  path: PreviewPath,
  env: OriginEnv = { NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL, BETTER_AUTH_URL: process.env.BETTER_AUTH_URL, ADMIN_PUBLIC_URL: process.env.ADMIN_PUBLIC_URL }
): { ok: true } | { ok: false; status: number; error: string } {
  const method = request.method.toUpperCase();
  const reads = path.action === 'page' || path.action === 'sign-in' || path.action === 'return';
  if (reads) return method === 'GET' || method === 'HEAD' ? { ok: true } : { ok: false, status: 405, error: 'Method not allowed' };
  if (method !== 'POST') return { ok: false, status: 405, error: 'Method not allowed' };

  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return { ok: false, status: 415, error: 'Content-Type must be application/json' };
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (origin) {
    let sent: string;
    try {
      sent = new URL(origin).origin;
    } catch {
      return { ok: false, status: 403, error: 'Cross-origin request refused' };
    }
    const own = [request.nextUrl.origin];
    for (const value of Object.values(env)) {
      try {
        if (value) own.push(new URL(value).origin);
      } catch {
        // not an address: ignore
      }
    }
    if (!own.includes(sent)) return { ok: false, status: 403, error: 'Cross-origin request refused' };
  } else if (fetchSite && fetchSite !== 'same-origin') {
    return { ok: false, status: 403, error: 'Cross-origin request refused' };
  }
  return { ok: true };
}

/**
 * Where this installation's media is stored, as the server is configured: each an address that ends in "/"
 * (the storage's public address with its container or folder). Only what is under one of these is a picture of
 * this installation; the same host may serve other things. The API's own address is not one of them.
 */
export function mediaBases(env: OriginEnv = process.env): string[] {
  const out = new Set<string>();
  for (const value of [env.AZURE_STORAGE_PUBLIC_URL, env.S3_PUBLIC_URL]) {
    try {
      if (!value) continue;
      const url = new URL(value);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
      out.add(`${url.origin}${url.pathname.replace(/\/+$/, '')}/`);
    } catch {
      // not an address
    }
  }
  return [...out];
}

/**
 * Headers every answer from a preview address carries: nothing is kept, indexed, framed or told to other sites.
 * The content policy is the page's own, tighter than the Admin UI's: pictures only from this site and this
 * installation's media storage (the Admin UI allows any https host), no frames, and nothing connects elsewhere.
 * (`script-src` keeps `'unsafe-inline'`: the framework's start-up scripts are inline and the app has no nonce.
 * The page puts no stored markup into the document, so this is a second line of defence that is missing, not a
 * hole; recorded in spec 083.)
 */
export function previewPageHeaders(env: OriginEnv = process.env): Record<string, string> {
  const media = mediaBases(env);
  const csp = [
    "default-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    // The framework's own start-up scripts are inline; development also evaluates
    `script-src 'self' 'unsafe-inline'${env.NODE_ENV === 'production' ? '' : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${media.join(' ')}`.trim(),
    "font-src 'self' data:",
    "connect-src 'self'",
  ].join('; ');
  return {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': csp,
  };
}
