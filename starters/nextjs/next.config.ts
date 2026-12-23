import type { NextConfig } from 'next';

/**
 * Images are optimised by Next.js (responsive srcset, modern formats). Only media
 * hosts you list are allowed, so the optimiser can't be used as an open proxy:
 * LOOMWORK_MEDIA_ORIGINS is a comma-separated list of origins (defaults to the API's).
 */
const origins = (process.env.LOOMWORK_MEDIA_ORIGINS || process.env.LOOMWORK_API_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const remotePatterns = origins.flatMap((origin) => {
  try {
    const u = new URL(origin);
    return [{ protocol: u.protocol.replace(':', '') as 'http' | 'https', hostname: u.hostname, ...(u.port && { port: u.port }), pathname: '/**' }];
  } catch {
    return [];
  }
});

const adminOrigin = (process.env.LOOMWORK_ADMIN_ORIGIN || process.env.ADMIN_PUBLIC_URL || '').replace(/\/+$/, '');
let adminFrame = "'self'";
if (adminOrigin) {
  try {
    adminFrame = `'self' ${new URL(adminOrigin).origin}`;
  } catch {
    /* ignore bad origin */
  }
}
const production = process.env.NODE_ENV === 'production';
const csp = [
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
  `frame-ancestors ${adminFrame}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://challenges.cloudflare.com",
  // No script-src: Next.js needs inline bootstraps; a wrong list breaks the demos.
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Content-Security-Policy', value: csp },
  ...(production ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
];

const config: NextConfig = {
  // The Dockerfile sets NEXT_OUTPUT=standalone for a small self-contained server.
  ...(process.env.NEXT_OUTPUT === 'standalone' && { output: 'standalone' as const }),
  images: {
    remotePatterns,
    // Local media servers (the demo stack) live on private addresses; production media shouldn't.
    dangerouslyAllowLocalIP: process.env.LOOMWORK_ALLOW_LOCAL_IMAGES === 'true',
    // Serve media straight from storage when the server can't reach it (e.g. the local showcase, where
    // media lives on the host's localhost); production media is public, so optimisation stays on there.
    unoptimized: process.env.LOOMWORK_IMAGES_UNOPTIMIZED === 'true',
  },
  // Read by src/components/Img.tsx: an image on any other host skips the optimiser instead of failing.
  env: { LOOMWORK_IMAGE_ORIGINS: origins.join(',') },
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default config;
