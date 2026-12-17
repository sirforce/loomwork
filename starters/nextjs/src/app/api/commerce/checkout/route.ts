import { commerceClient } from '@/lib/cms';
import { config } from '@/lib/config';
import { commerceForwardHeaders, handleCheckout } from '@/lib/loomwork/commerce';
import { readJson, respond } from '@/lib/commerce-http';

/**
 * POST { provider, lines, email?, locale? } → a checkout session (`POST /v2/commerce/checkout/`). The success and cancel
 * URLs are this site's /shop/thanks and /shop/cart; demo sites refuse checkout unless the CMS is in test mode.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await readJson(req);
  return respond(await handleCheckout(commerceClient(commerceForwardHeaders((k) => req.headers.get(k))), body, { siteUrl: config.siteUrl, demo: config.demo }));
}
