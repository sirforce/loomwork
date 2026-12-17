import type { APIRoute } from 'astro';
import { siteConfig } from '@/lib/loomwork/analytics';

/**
 * Public, run-time configuration for the browser: which analytics providers are on (and their public ids) and the
 * Turnstile site key. Read from the server's environment on each request, so prerendered pages follow the deployed
 * environment without a rebuild.
 */
export const prerender = false;

export const GET: APIRoute = () =>
  new Response(JSON.stringify(siteConfig(process.env)), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } });
