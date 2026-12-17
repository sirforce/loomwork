/** POST { lines } → the cart re-priced by the CMS (`POST /v2/commerce/quote/`) with the server-held key (spec 057). */
import { handleQuote } from '../../../shared/loomwork/commerce';

export default defineEventHandler(async (event) => sendCommerce(event, await handleQuote(commerceFor(event), await readCommerceBody(event))));
