import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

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
  transpilePackages: ['@loomwork/forms'],
  // Use Turbopack (Next.js 16 default)
  turbopack: {},
  // Trailing-slash redirects are handled in src/middleware.ts so that
  // /api/cms/ proxy requests keep the slash the CMS API requires.
  skipTrailingSlashRedirect: true,
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
    ],
  },
};

export default nextConfig;
