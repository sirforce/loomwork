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
  // Kit's own form-post origin check compares against an origin adapter-node guesses (https unless ORIGIN is set), so
  // it refuses same-site posts over plain http. The one route that takes form posts (/api/forms/<key>/submit) checks
  // Sec-Fetch-Site / Origin itself, proxy-aware and the same in every starter (#lib/loomwork/form-native).
  plugins: [sveltekit({ adapter: adapter(), csrf: { trustedOrigins: ['*'] } })],
  server: { port: 4201, strictPort: true },
  preview: { port: 4201, strictPort: true },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
