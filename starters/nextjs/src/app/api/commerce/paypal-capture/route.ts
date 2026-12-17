import { commerceClient } from '@/lib/cms';
import { commerceForwardHeaders, handlePaypalCapture } from '@/lib/loomwork/commerce';
import { readJson, respond } from '@/lib/commerce-http';

/** POST { order_id, token } → captures an approved PayPal order (`POST /v2/commerce/checkout/paypal/capture/`). */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await readJson(req);
  return respond(await handlePaypalCapture(commerceClient(commerceForwardHeaders((k) => req.headers.get(k))), body));
}
