import { commerceClient } from '@/lib/cms';
import { handleOrderStatus } from '@/lib/loomwork/commerce';
import { respond } from '@/lib/commerce-http';

/** GET ?order=&token= → `{ status, test_mode }` (`GET /v2/commerce/orders/:id/status/`); no personal data. */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  return respond(await handleOrderStatus(commerceClient(), url.searchParams.get('order'), url.searchParams.get('token')));
}
