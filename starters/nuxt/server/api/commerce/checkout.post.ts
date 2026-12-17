/**
 * POST { provider, lines, email?, locale? } → a checkout session (`POST /v2/commerce/checkout/`). The success and
 * cancel URLs are this site's /shop/thanks and /shop/cart; with LOOMWORK_DEMO=true checkout is refused unless the
 * CMS is in provider test mode, so a demo can never take a real payment.
 */
import { handleCheckout } from '../../../shared/loomwork/commerce';

export default defineEventHandler(async (event) =>
  sendCommerce(event, await handleCheckout(commerceFor(event), await readCommerceBody(event), { siteUrl: commerceSiteUrl(event), demo: siteConfig().demo }))
);
