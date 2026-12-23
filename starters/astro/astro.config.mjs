// @ts-check
import { defineConfig, envField } from 'astro/config';
import node from '@astrojs/node';
import { loomworkRedirects } from './src/integrations/redirects.mjs';
import { imageConfig } from './src/integrations/images.mjs';

/**
 * Prerendered by default: `astro build` writes every content page to dist/client at build time;
 * rebuild it when content changes (see README: rebuild on webhook). The Node adapter
 * (standalone) serves those files plus the few on-demand routes: the form submit proxy
 * (/api/forms/*), the run-time site config (/api/site-config), /privacy, /forms/<key>, and the shop
 * (/shop/*, /api/commerce/*: spec 057).
 *
 * Set LOOMWORK_ADAPTER=node to render every page on request instead (cached in memory), with
 * draft preview (/api/preview) and the revalidation webhook (/api/revalidate). Swap in another
 * adapter (Netlify, Vercel, Cloudflare) the same way.
 */
// .env files are read by Astro for the app; the config needs a few values earlier.
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(file);
  } catch {
    /* no such file */
  }
}
const env = process.env;
const server = env.LOOMWORK_ADAPTER === 'node';

const images = imageConfig(env);

/** Routes that only exist with a server adapter. */
const serverRoutes = {
  name: 'loomwork-server-routes',
  hooks: {
    'astro:config:setup': ({ injectRoute }) => {
      injectRoute({ pattern: '/api/preview', entrypoint: './src/server/preview.ts', prerender: false });
      injectRoute({ pattern: '/api/exit-preview', entrypoint: './src/server/exit-preview.ts', prerender: false });
      injectRoute({ pattern: '/api/revalidate', entrypoint: './src/server/revalidate.ts', prerender: false });
    },
  },
};

export default defineConfig({
  site: env.SITE_URL || 'http://localhost:4101',
  output: server ? 'server' : 'static',
  adapter: node({ mode: 'standalone' }),
  server: { port: 4101 },
  // Behind a TLS-terminating proxy the server sees http and the browser's Origin is https, so Astro's own check
  // refused no-JavaScript form posts. The form route checks the origin itself (isSameOrigin, proxy-aware).
  security: { checkOrigin: false },
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  image: images.image,
  vite: images.vite,
  env: {
    schema: {
      LOOMWORK_API_URL: envField.string({ context: 'server', access: 'secret', default: 'http://localhost:3960' }),
      // Private address of the API for server-to-server calls at run time (a build still uses LOOMWORK_API_URL)
      LOOMWORK_API_INTERNAL_URL: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_READ_TOKEN: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_PREVIEW_TOKEN: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_PREVIEW_SECRET: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_WEBHOOK_SECRET: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_BUILD_HOOK_URL: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_CACHE_TTL: envField.number({ context: 'server', access: 'secret', default: 300 }),
      LOOMWORK_PAGE_TYPES: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_COLLECTIONS: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_DEMO: envField.string({ context: 'server', access: 'secret', default: '' }),
      // "true": file fields of forms show a file picker for demonstration; the chosen file is never sent
      LOOMWORK_DEMO_FILES: envField.string({ context: 'server', access: 'secret', default: '' }),
      // What a form's file fields do (spec 081): upload (the default; off on a demo site), demo or off
      LOOMWORK_FORM_FILES: envField.string({ context: 'server', access: 'secret', default: '' }),
      LOOMWORK_DEMO_LINKS: envField.string({ context: 'server', access: 'secret', default: '' }),
      SITE_URL: envField.string({ context: 'server', access: 'secret', default: '' }),
    },
  },
  integrations: [loomworkRedirects({ apiUrl: env.LOOMWORK_API_URL, token: env.LOOMWORK_READ_TOKEN }), ...(server ? [serverRoutes] : [])],
});
