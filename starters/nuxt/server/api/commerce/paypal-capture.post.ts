/** POST { order_id, token } → captures an approved PayPal order (`POST /v2/commerce/checkout/paypal/capture/`). */
import { handlePaypalCapture } from '../../../shared/loomwork/commerce';

export default defineEventHandler(async (event) => sendCommerce(event, await handlePaypalCapture(commerceFor(event), await readCommerceBody(event))));
