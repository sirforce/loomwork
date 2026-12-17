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
  poweredByHeader: false,
};

export default config;
