/**
 * Environment variables (SvelteKit 3). All private: read on the server when the
 * app starts, importable only from server code via `$app/env/private`.
 */
import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => value ?? '';

export const variables = defineEnvVars({
  // Required at runtime; validated by the loader on the first request so builds work without them.
  LOOMWORK_API_URL: { schema: optional, description: 'The Loomwork API, e.g. https://cms.example.com' },
  LOOMWORK_API_INTERNAL_URL: { schema: optional, description: 'Private address of the API for server-to-server calls, when the site reaches it over a private network' },
  LOOMWORK_READ_TOKEN: { schema: optional, description: 'An environment read key (published content)' },
  LOOMWORK_PREVIEW_TOKEN: { schema: optional, description: 'A write key for draft preview. Server-side only' },
  LOOMWORK_PREVIEW_SECRET: { schema: optional, description: 'Shared secret for /api/preview' },
  LOOMWORK_WEBHOOK_SECRET: { schema: optional, description: 'Secret of the Loomwork webhook that calls /api/revalidate' },
  SITE_URL: { schema: optional, description: "This site's public URL; replaces the CMS base_url in canonicals and text outputs" },
  // Launch features (spec 052): all optional, each off when unset.
  LOOMWORK_DEMO: { schema: optional, description: '"true" shows the demo banner, notices and "(Loomwork demo)" titles' },
  LOOMWORK_FORM_FILES: { schema: optional, description: 'File fields of forms: "upload" (the default; "off" on a demo site), "demo" (a file picker whose file is never sent) or "off" (a note)' },
  LOOMWORK_DEMO_FILES: { schema: optional, description: '"true" shows a file picker on file fields of forms, for demonstration; the chosen file is never sent' },
  LOOMWORK_DEMO_LINKS: { schema: optional, description: 'Demo footer "More demos": Label|https://url,Label|https://url (default: the showcase demos)' },
  LOOMWORK_SITE_ID: { schema: optional, description: 'A `site` property on analytics events, e.g. "saas"' },
  TURNSTILE_SITE_KEY: { schema: optional, description: 'Cloudflare Turnstile site key (public) for the form widget' },
  POSTHOG_KEY: { schema: optional, description: 'PostHog project key: cookieless analytics' },
  POSTHOG_HOST: { schema: optional, description: 'PostHog host (default https://us.i.posthog.com)' },
  PLAUSIBLE_DOMAIN: { schema: optional, description: 'Plausible site domain: cookieless analytics' },
  PLAUSIBLE_SRC: { schema: optional, description: 'Plausible script URL, for self-hosted Plausible' },
  GA4_MEASUREMENT_ID: { schema: optional, description: 'Google Analytics 4 measurement id (G-...). Loads after cookie consent' },
  GTM_CONTAINER_ID: { schema: optional, description: 'Google Tag Manager container id (GTM-...). Loads after cookie consent' },
  LOOMWORK_ADMIN_ORIGIN: { schema: optional, description: 'Admin UI origin allowed to frame this site (CSP frame-ancestors)' },
  LOOMWORK_TRUSTED_PROXY_HOPS: { schema: optional, description: 'How many reverse-proxy hops append X-Forwarded-For (default 1)' },
  LOOMWORK_TRUST_CF_CONNECTING_IP: { schema: optional, description: '"true" to trust CF-Connecting-IP (default off)' },
  LOOMWORK_REDIRECT_HOSTS: { schema: optional, description: 'Comma-separated hosts CMS redirects may target off-site' },
  LOOMWORK_MEDIA_ORIGIN: { schema: optional, description: 'Public media origin for CSP connect-src / img-src' },
});
