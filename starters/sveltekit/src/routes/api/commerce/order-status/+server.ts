/** GET ?order=&token= → `{ status, test_mode }` (`GET /v2/commerce/orders/:id/status/`); no personal data. */
import { commerce } from '#lib/server/loomwork';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request, url, getClientAddress }) => {
  let connection: string | null = null;
  try { connection = getClientAddress(); } catch { /* adapter without address */ }
  return commerce('order-status', request, url.origin, connection);
};
