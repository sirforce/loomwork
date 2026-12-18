/**
 * Baseline security headers for every response. Framing stays possible for the configured Admin origin so the
 * Admin UI can show the site in a preview iframe (`frame-ancestors 'self' <admin>`). A deliberately narrow CSP:
 * enough to block the worst XSS vectors without breaking framework inline scripts, Turnstile, analytics or media.
 */
export interface SecurityHeaderOptions {
  /** Admin UI origin allowed to frame this site (e.g. https://cms.example.com). */
  adminOrigin?: string | null;
  /** Extra script hosts (Turnstile, analytics). */
  scriptHosts?: string[];
  /** Extra connect hosts (API, PostHog, Turnstile). */
  connectHosts?: string[];
  /** Extra image hosts (CMS media / storage). */
  imgHosts?: string[];
  /** Extra frame hosts (YouTube, Vimeo, Spotify, Mixcloud, payment widgets). */
  frameHosts?: string[];
  /** Production: send HSTS. */
  production?: boolean;
}

const DEFAULT_SCRIPT = ['https://challenges.cloudflare.com', 'https://www.googletagmanager.com', 'https://www.google-analytics.com', 'https://plausible.io'];
const DEFAULT_CONNECT = ['https://challenges.cloudflare.com', 'https://www.google-analytics.com', 'https://www.googletagmanager.com', 'https://us.i.posthog.com', 'https://eu.i.posthog.com', 'https://plausible.io'];
const DEFAULT_FRAME = [
  'https://www.youtube.com',
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://open.spotify.com',
  'https://player-widget.mixcloud.com',
  'https://www.paypal.com',
  'https://www.sandbox.paypal.com',
];

function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

function hosts(list: Array<string | null | undefined>): string {
  return [...new Set(list.filter((h): h is string => !!h))].join(' ');
}

/** Build the Content-Security-Policy value. Inline styles stay allowed (theme tokens, form/motion markup). */
export function contentSecurityPolicy(opts: SecurityHeaderOptions = {}): string {
  const admin = originOf(opts.adminOrigin);
  const script = hosts(['\'self\'', ...DEFAULT_SCRIPT, ...(opts.scriptHosts ?? [])]);
  const connect = hosts(['\'self\'', ...DEFAULT_CONNECT, ...(opts.connectHosts ?? [])]);
  const img = hosts(['\'self\'', 'data:', 'blob:', 'https:', ...(opts.imgHosts ?? [])]);
  const frame = hosts(['\'self\'', ...DEFAULT_FRAME, ...(opts.frameHosts ?? [])]);
  const ancestors = hosts(['\'self\'', admin]);
  return [
    "default-src 'self'",
    `base-uri 'self'`,
    `object-src 'none'`,
    `form-action 'self'`,
    `frame-ancestors ${ancestors}`,
    // Framework hydration and the consent bootstrap need unsafe-inline; hashes/nonces are host-specific.
    `script-src ${script} 'unsafe-inline'`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src ${img}`,
    `font-src 'self' data:`,
    `connect-src ${connect}`,
    `frame-src ${frame}`,
    `media-src 'self' https: blob:`,
    `worker-src 'self' blob:`,
  ].join('; ');
}

/** Headers to set on every response. Does not set X-Frame-Options (CSP frame-ancestors is the framing control). */
export function securityHeaders(opts: SecurityHeaderOptions = {}): Record<string, string> {
  const out: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(self), usb=(), interest-cohort=()',
    'Content-Security-Policy': contentSecurityPolicy(opts),
  };
  if (opts.production) out['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return out;
}
