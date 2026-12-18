// @ts-check
import { defineConfig, envField } from 'astro/config';
import node from '@astrojs/node';
import { loomworkPreflight } from './src/integrations/preflight.mjs';
import { rehypeHttpsLinks } from './src/integrations/https-links.mjs';

/**
 * www.loomwork.link runs on Loomwork: a Node server (standalone) that renders the marketing pages and the blog on
 * request from the Loomwork tenant's Production environment, cached in memory and cleared by a signed webhook
 * (/api/revalidate). The developer guide, the changelog, robots.txt and llms-full.txt are prerendered at build time
 * from the repository, and the sample packages are copied into /samples/ (scripts/prepare-samples.mjs).
 */
export const SITE_URL = 'https://www.loomwork.link';

export default defineConfig({
  site: SITE_URL,
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  // Behind a TLS-terminating proxy the server sees http and the browser's Origin is https, so Astro's own check
  // refused no-JavaScript form posts. The form route checks the origin itself (isSameOrigin, proxy-aware).
  security: { checkOrigin: false },
  // Pages end with a slash (the middleware redirects /features to /features/); API routes and files don't, so
  // the shared form controller can post to /api/forms/<key> and webhooks to /api/revalidate.
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  server: { port: 4321 },
  env: {
    schema: {
      LOOMWORK_API_URL: envField.string({ context: 'server', access: 'secret', default: '' }),
      // Private address of the API for server-to-server calls at run time (a build still uses LOOMWORK_API_URL)
      LOOMWORK_API_INTERNAL_URL: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_READ_TOKEN: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_WEBHOOK_SECRET: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_CACHE_TTL: envField.number({ context: 'server', access: 'secret', default: 300 }),
      // Local showcase only: "coffee.loomwork.link=http://localhost:4509,…" sends demo links to local ports
      LOOMWORK_LINK_ORIGINS: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_ADMIN_URL: envField.string({ context: 'server', access: 'secret', default: 'https://cms.loomwork.link' }),
      SHOWCASE_VISITOR_EMAIL: envField.string({ context: 'server', access: 'secret', default: 'demo@loomwork.link' }),
      SHOWCASE_VISITOR_PASSWORD_PUBLIC: envField.string({ context: 'server', access: 'secret', default: '' }),
    },
  },
  integrations: [loomworkPreflight()],
  markdown: {
    rehypePlugins: [rehypeHttpsLinks],
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark-default' },
      wrap: false,
    },
  },
});
