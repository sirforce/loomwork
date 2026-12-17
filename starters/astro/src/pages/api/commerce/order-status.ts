import type { APIRoute } from 'astro';
import { commerceClient } from '@/lib/cms';
import { respond } from '@/lib/commerce-http';
import { handleOrderStatus } from '@/lib/loomwork/commerce';

/** GET ?order=&token= → `{ status, test_mode }` (`GET /v2/commerce/orders/:id/status/`); no personal data. */
export const prerender = false;

export const GET: APIRoute = async ({ url }) =>
  respond(await handleOrderStatus(commerceClient(), url.searchParams.get('order'), url.searchParams.get('token')));
