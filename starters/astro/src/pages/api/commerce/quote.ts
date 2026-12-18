import type { APIRoute } from 'astro';
import { commerceClient } from '@/lib/cms';
import { readJson, respond } from '@/lib/commerce-http';
import { commerceForwardHeaders, handleQuote } from '@/lib/loomwork/commerce';

/** POST { lines } → the cart re-priced by the CMS (`POST /v2/commerce/quote/`) with the server-held key. */
export const prerender = false;

export const POST: APIRoute = async ({ request, clientAddress }) =>
  respond(await handleQuote(commerceClient(commerceForwardHeaders((k) => request.headers.get(k), { clientAddress })), await readJson(request)));
