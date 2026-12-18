/**
 * Shared security helpers for the starters: placeholder secrets, security headers, body size caps.
 * Framework-neutral where possible; Node crypto is used only for secret compares.
 */
import { timingSafeEqual } from 'node:crypto';

/** Values that look like unreplaced `.env.example` placeholders. */
const PLACEHOLDER = /change-me|xxxxxxxx|your-secret|replace-me|todo|changeme/i;

export function isPlaceholderSecret(value: string | null | undefined): boolean {
  if (value === null || value === undefined) return true;
  const v = value.trim();
  if (!v) return true;
  return PLACEHOLDER.test(v) || /^(x{8,}|changeme)$/i.test(v);
}

/** Constant-time compare for preview / webhook secrets. Empty expected always fails. */
export function secretsEqual(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface SecurityHeadersOptions {
  /** Production: send HSTS. */
  production?: boolean;
  /** Admin UI origin allowed to frame this site (preview iframe). */
  adminOrigin?: string | null;
  /** Extra CSP sources (Turnstile, analytics, media). */
  csp?: {
    scriptSrc?: string[];
    styleSrc?: string[];
    imgSrc?: string[];
    connectSrc?: string[];
    frameSrc?: string[];
    fontSrc?: string[];
  };
}

function joinCsp(directive: string, sources: string[]): string {
  return `${directive} ${[...new Set(sources.filter(Boolean))].join(' ')}`;
}

/**
 * Baseline security headers. Framing uses frame-ancestors (not X-Frame-Options: DENY) so the Admin UI
 * can embed the site when `adminOrigin` is set. CSP stays deliberately narrow: directives that would
 * need nonces for Next.js inline scripts are omitted rather than set incorrectly.
 */
export function securityHeaders(opts: SecurityHeadersOptions = {}): Record<string, string> {
  const admin = opts.adminOrigin?.replace(/\/+$/, '') || null;
  let adminOrigin: string | null = null;
  if (admin) {
    try {
      adminOrigin = new URL(admin).origin;
    } catch {
      adminOrigin = null;
    }
  }
  const frameAncestors = adminOrigin ? `'self' ${adminOrigin}` : "'self'";
  const csp = opts.csp ?? {};
  const directives = [
    joinCsp('base-uri', ["'self'"]),
    joinCsp('object-src', ["'none'"]),
    joinCsp('form-action', ["'self'"]),
    joinCsp('frame-ancestors', frameAncestors.split(/\s+/)),
  ];
  // Only add fetch directives when we have a correct list; a wrong script-src breaks the demos
  if (csp.scriptSrc?.length) directives.push(joinCsp('script-src', ["'self'", ...csp.scriptSrc]));
  if (csp.styleSrc?.length) directives.push(joinCsp('style-src', ["'self'", "'unsafe-inline'", ...csp.styleSrc]));
  else directives.push(joinCsp('style-src', ["'self'", "'unsafe-inline'"]));
  if (csp.imgSrc?.length) directives.push(joinCsp('img-src', ["'self'", 'data:', 'https:', ...csp.imgSrc]));
  else directives.push(joinCsp('img-src', ["'self'", 'data:', 'https:']));
  if (csp.fontSrc?.length) directives.push(joinCsp('font-src', ["'self'", 'data:', ...csp.fontSrc]));
  else directives.push(joinCsp('font-src', ["'self'", 'data:']));
  if (csp.connectSrc?.length) directives.push(joinCsp('connect-src', ["'self'", ...csp.connectSrc]));
  if (csp.frameSrc?.length) directives.push(joinCsp('frame-src', ["'self'", ...csp.frameSrc]));

  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Content-Security-Policy': directives.join('; '),
  };
  if (opts.production) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

/** Read a request body with a hard byte cap (chunked requests included). Returns null when over the limit. */
export async function readBodyWithLimit(req: Request, limit: number): Promise<{ text: string } | { tooLarge: true } | { empty: true }> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > limit) return { tooLarge: true };
  if (!req.body) return { empty: true };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > limit) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  if (!chunks.length) return { empty: true };
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { text: new TextDecoder().decode(merged) };
}

/** Parse JSON from a capped body; null when empty, invalid or too large. */
export async function readJsonWithLimit(req: Request, limit: number): Promise<{ ok: true; value: unknown } | { ok: false; tooLarge?: boolean }> {
  const body = await readBodyWithLimit(req, limit);
  if ('tooLarge' in body) return { ok: false, tooLarge: true };
  if ('empty' in body) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(body.text) };
  } catch {
    return { ok: false };
  }
}
