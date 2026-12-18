/**
 * Baseline security headers for www.loomwork.link (M6). Applied in middleware so both SSR and static
 * responses from the Node adapter get them. CSP allows CMS media, Turnstile, PostHog, Pagefind and
 * self-hosted scripts/styles (including the inline theme bootstrap).
 */

export interface SecurityHeaderOptions {
  /** When true (production), send HSTS. */
  production?: boolean;
  /** Extra https origins for img-src / media (CMS media CDN). */
  mediaOrigins?: string[];
  /** PostHog ingest host, if configured. */
  posthogHost?: string | null;
  /** Turnstile is on the contact form. */
  turnstile?: boolean;
}

const DEFAULT_MEDIA = ['https://media.loomwork.link'];

export function securityHeaders(options: SecurityHeaderOptions = {}): Record<string, string> {
  const media = [...DEFAULT_MEDIA, ...(options.mediaOrigins ?? [])].filter(Boolean);
  const connect = ["'self'", ...media];
  if (options.posthogHost) {
    try {
      connect.push(new URL(options.posthogHost).origin);
    } catch {
      /* ignore bad host */
    }
  }
  if (options.turnstile) connect.push('https://challenges.cloudflare.com');

  const script = ["'self'", "'unsafe-inline'"];
  const frame = ["'self'", 'https://www.youtube.com', 'https://www.youtube-nocookie.com', 'https://player.vimeo.com'];
  if (options.turnstile) {
    script.push('https://challenges.cloudflare.com');
    frame.push('https://challenges.cloudflare.com');
  }

  const csp = [
    `default-src 'self'`,
    `base-uri 'self'`,
    `object-src 'none'`,
    `form-action 'self'`,
    `frame-ancestors 'self'`,
    `script-src ${script.join(' ')}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: https: ${media.includes('http:') ? '' : ''}`.trim(),
    `font-src 'self' data:`,
    `connect-src ${connect.join(' ')}`,
    `frame-src ${frame.join(' ')}`,
    `media-src 'self' https:`,
  ].join('; ');

  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy': csp,
    'X-Frame-Options': 'SAMEORIGIN',
  };
  if (options.production) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}
