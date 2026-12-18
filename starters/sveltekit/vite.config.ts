import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

/**
 * SvelteKit 3 takes its configuration here (there is no svelte.config.js).
 *
 * adapter-node builds a standalone Node server (build/index.js) that runs
 * anywhere: Docker, Azure App Service or Container Apps, a VPS.
 * Other hosts: install the adapter and swap the import, e.g.
 *   pnpm add -D @sveltejs/adapter-vercel      → import adapter from '@sveltejs/adapter-vercel'
 *   pnpm add -D @sveltejs/adapter-netlify     → import adapter from '@sveltejs/adapter-netlify'
 *   pnpm add -D @sveltejs/adapter-cloudflare  → import adapter from '@sveltejs/adapter-cloudflare'
 * See README.md (Deploy) for the settings each one needs.
 */
export default defineConfig({
  // CSRF: trust no extra origins. Form and commerce JSON POSTs check Sec-Fetch-Site / Origin themselves
  // (#lib/loomwork/form-native isSameOrigin). Set ORIGIN when behind a TLS-terminating proxy so Kit's own
  // form-urlencoded check matches the public site.
  plugins: [
    sveltekit({
      adapter: adapter(),
      csrf: { trustedOrigins: [] },
      csp: {
        mode: 'auto',
        directives: {
          'default-src': ['self'],
          'base-uri': ['self'],
          'object-src': ['none'],
          'form-action': ['self'],
          // Admin preview iframe: LOOMWORK_ADMIN_ORIGIN is applied at runtime in hooks.server.ts.
          'frame-ancestors': ['self'],
          'script-src': ['self', 'https://challenges.cloudflare.com', 'https://www.googletagmanager.com', 'https://www.google-analytics.com', 'https://plausible.io'],
          'style-src': ['self', 'unsafe-inline'],
          'img-src': ['self', 'data:', 'blob:', 'https:'],
          'font-src': ['self', 'data:'],
          'connect-src': ['self', 'https://challenges.cloudflare.com', 'https://www.google-analytics.com', 'https://www.googletagmanager.com', 'https://us.i.posthog.com', 'https://eu.i.posthog.com', 'https://plausible.io'],
          'frame-src': [
            'self',
            'https://www.youtube.com',
            'https://www.youtube-nocookie.com',
            'https://player.vimeo.com',
            'https://open.spotify.com',
            'https://player-widget.mixcloud.com',
            'https://www.paypal.com',
            'https://www.sandbox.paypal.com',
          ],
          'media-src': ['self', 'https:', 'blob:'],
          'worker-src': ['self', 'blob:'],
        },
      },
    }),
  ],
  server: { port: 4201, strictPort: true },
  preview: { port: 4201, strictPort: true },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
