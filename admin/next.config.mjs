import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Storage / CDN hosts the media library and rich-text images may load from (Azurite, Azure Blob, S3, local API). */
function mediaHosts() {
  const hosts = new Set(['localhost', '127.0.0.1']);
  // The sample gallery (Settings → Samples) links its preview images from the index's own host
  const samplesIndex = process.env.SAMPLES_INDEX_URL?.trim() || 'https://www.loomwork.link/samples/index.json';
  for (const raw of [
    process.env.AZURE_STORAGE_PUBLIC_URL,
    process.env.S3_PUBLIC_URL,
    process.env.CMS_API_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    samplesIndex,
  ]) {
    if (!raw) continue;
    try {
      hosts.add(new URL(raw).hostname);
    } catch {
      // ignore bad values
    }
  }
  return [...hosts];
}

// Spec 069: the sign-in captcha's script and frame come from its provider. Which provider is chosen at run time
// (AUTH_CAPTCHA_PROVIDER) and this policy is fixed when the app is built, so all three are allowed.
const CAPTCHA_HOSTS = ['https://challenges.cloudflare.com', 'https://www.google.com', 'https://www.gstatic.com', 'https://www.recaptcha.net', 'https://js.hcaptcha.com', 'https://newassets.hcaptcha.com', 'https://api.hcaptcha.com'];

const imgHosts = mediaHosts();
// Images may come from any https host: media storage or a CDN, tenant logos, profile pictures, sample previews.
// (The sites' own policy does the same.) Plain http only for the known hosts, which covers local development.
// On any port of those hosts: a host without a port in a policy means port 80 only, and local media storage is
// on another one (Azurite on 10000), so its images, generated share cards among them, were refused.
const imgSrc = ["'self'", 'data:', 'blob:', 'https:', ...imgHosts.flatMap((h) => [`http://${h}`, `http://${h}:*`])].join(' ');
const connectSrc = [
  "'self'",
  ...imgHosts.map((h) => `https://${h}`),
  ...imgHosts.map((h) => `http://${h}`),
  'https://accounts.google.com',
  ...CAPTCHA_HOSTS,
  ...(process.env.NEXT_PUBLIC_POSTHOG_HOST
    ? [process.env.NEXT_PUBLIC_POSTHOG_HOST.replace(/\/$/, ''), 'https://*.posthog.com']
    : []),
].join(' ');

// Theme and banner previews are in-page React, not iframes of customer sites. frame-ancestors blocks clickjacking;
// frame-src allows Google sign-in popups / iframes if the provider uses them.
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  `frame-src 'self' https://accounts.google.com ${CAPTCHA_HOSTS.join(' ')}`,
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com ${CAPTCHA_HOSTS.join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${imgSrc}`,
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
  "worker-src 'self' blob:",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker images build a self-contained server (admin/Dockerfile sets
  // NEXT_OUTPUT=standalone); local `next start` keeps the default output.
  ...(process.env.NEXT_OUTPUT === 'standalone' && {
    output: 'standalone',
    // Trace dependencies from the pnpm workspace root
    outputFileTracingRoot: path.join(here, '..'),
  }),
  // The form engine (spec 053) is a workspace package; `pnpm build` and `pnpm dev`
  // build its dist first (see package.json).
  transpilePackages: ['@loomwork-cms/forms'],
  // Use Turbopack (Next.js 16 default)
  turbopack: {},
  // Trailing-slash redirects are handled in src/middleware.ts so that
  // /api/cms/ proxy requests keep the slash the CMS API requires.
  skipTrailingSlashRedirect: true,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
  // next/image is unused in the Admin UI; keep the optimizer closed to unused third-party hosts
  images: {
    remotePatterns: [],
  },
  async headers() {
    const security = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
      { key: 'Content-Security-Policy', value: csp },
    ];
    if (process.env.NODE_ENV === 'production') {
      security.push({
        key: 'Strict-Transport-Security',
        value: 'max-age=63072000; includeSubDomains; preload',
      });
    }
    return [{ source: '/:path*', headers: security }];
  },
};

export default nextConfig;
