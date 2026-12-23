// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  telemetry: false,
  // banners.css: notification banners (spec 061); social.css: social links and the share bar (spec 062); shared core
  css: ['~/assets/site.css', '~/assets/theme.css', '~~/shared/loomwork/banners.css', '~~/shared/loomwork/social.css'],

  // Server-only settings: never exposed to the browser. Set with NUXT_* or the
  // LOOMWORK_* variables read in server/utils/loomwork.ts. Demo mode, Turnstile
  // and analytics are read from the environment at request time
  // (shared/loomwork/site.ts publicSiteConfig) and only public values reach the page.
  runtimeConfig: {
    loomwork: {
      apiUrl: '',
      readToken: '',
      previewToken: '',
      previewSecret: '',
      webhookSecret: '',
      siteUrl: '',
      /** Admin UI origin allowed to frame this site (CSP frame-ancestors). */
      adminOrigin: '',
    },
  },

  // X-Powered-By is taken off in server/plugins/no-powered-by.ts (rendered pages) and server/middleware/security-headers.ts (Nuxt has no poweredByHeader option).

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },

  routeRules: {
    // Text outputs are proxied from the API and cached for five minutes
    // (stale-while-revalidate); the revalidation webhook clears the cache.
    '/robots.txt': { swr: 300 },
    '/sitemap.xml': { swr: 300 },
    '/sitemaps/**': { swr: 300 },
    '/llms.txt': { swr: 300 },
    '/llms-full.txt': { swr: 300 },
    '/rss.xml': { swr: 300 },
    // Preview, revalidation and the view endpoint must never be cached.
    '/api/**': { headers: { 'cache-control': 'private, no-store' } },
    // Pages are rendered on demand. The data behind them is cached in memory and
    // purged by the webhook, and server/middleware/cache-headers.ts lets a CDN
    // cache published pages for a minute. On Vercel or Netlify you can switch on
    // ISR instead, for example: '/**': { isr: 60 } (see README: preview bypass).
  },

  // No app manifest: this site prerenders nothing and its route rules are server-only (caching headers), so the
  // browser has no use for /_nuxt/builds/meta/<id>.json. Fetching it during client-side navigation (and the hourly
  // outdated-build check) logged [NUXT_E5002] "Could not fetch the app manifest" whenever a full page load
  // aborted the request, which the end-to-end suite saw now and then in the shop flow.
  experimental: { appManifest: false },

  nitro: {
    preset: process.env.NITRO_PRESET || 'node-server',
  },

  typescript: { strict: true },
});
