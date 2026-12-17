import type { APIRoute } from 'astro';
import { siteConfig } from '../../lib/loomwork/analytics';

/**
 * Public run-time configuration for the browser: which analytics providers are on (POSTHOG_KEY, POSTHOG_HOST,
 * LOOMWORK_SITE_ID, PLAUSIBLE_DOMAIN, GA4_MEASUREMENT_ID, GTM_CONTAINER_ID) and the Turnstile site key.
 */
export const GET: APIRoute = () =>
  new Response(JSON.stringify(siteConfig(process.env)), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } });
