import type { APIRoute } from 'astro';
import { commerceClient } from '@/lib/cms';
import { readJson, respond } from '@/lib/commerce-http';
import { commerceForwardHeaders, handlePaypalCapture } from '@/lib/loomwork/commerce';

/** POST { order_id, token } → captures an approved PayPal order (`POST /v2/commerce/checkout/paypal/capture/`). */
export const prerender = false;

export const POST: APIRoute = async ({ request, clientAddress }) =>
  respond(await handlePaypalCapture(commerceClient(commerceForwardHeaders((k) => request.headers.get(k), { clientAddress })), await readJson(request)));
