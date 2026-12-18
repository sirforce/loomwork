/** POST { order_id, token } → captures an approved PayPal order (`POST /v2/commerce/checkout/paypal/capture/`). */
import { commerce } from '#lib/server/loomwork';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request, url, getClientAddress }) => {
  let connection: string | null = null;
  try { connection = getClientAddress(); } catch { /* adapter without address */ }
  return commerce('paypal-capture', request, url.origin, connection);
};
