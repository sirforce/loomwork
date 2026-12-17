/** GET ?order=&token= → `{ status, test_mode }` (`GET /v2/commerce/orders/:id/status/`); no personal data. */
import { handleOrderStatus } from '../../../shared/loomwork/commerce';

export default defineEventHandler(async (event) => {
  const q = getQuery(event);
  const one = (v: unknown) => (typeof v === 'string' ? v : null);
  return sendCommerce(event, await handleOrderStatus(commerceFor(event), one(q.order), one(q.token)));
});
