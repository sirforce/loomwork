/** POST { order_id, token } → captures an approved PayPal order (`POST /v2/commerce/checkout/paypal/capture/`). */
import { commerce } from '#lib/server/loomwork';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request, url }) => commerce('paypal-capture', request, url.origin);
