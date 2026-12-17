import { commerceClient } from '@/lib/cms';
import { commerceForwardHeaders, handleQuote } from '@/lib/loomwork/commerce';
import { readJson, respond } from '@/lib/commerce-http';

/** POST { lines } → the cart re-priced by the CMS (`POST /v2/commerce/quote/`) with the server-held key. */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await readJson(req);
  return respond(await handleQuote(commerceClient(commerceForwardHeaders((k) => req.headers.get(k))), body));
}
