import type { APIRoute } from 'astro';
import { commerceClient, demo, siteUrl } from '@/lib/cms';
import { readJson, respond } from '@/lib/commerce-http';
import { commerceForwardHeaders, handleCheckout } from '@/lib/loomwork/commerce';

/**
 * POST { provider, lines, email?, locale? } → a checkout session (`POST /v2/commerce/checkout/`). The success and cancel
 * URLs are this site's /shop/thanks and /shop/cart (from SITE_URL); demo sites refuse checkout unless the CMS is in
 * test mode.
 */
export const prerender = false;

export const POST: APIRoute = async ({ request, clientAddress }) =>
  respond(await handleCheckout(commerceClient(commerceForwardHeaders((k) => request.headers.get(k), { clientAddress })), await readJson(request), { siteUrl, demo }));
