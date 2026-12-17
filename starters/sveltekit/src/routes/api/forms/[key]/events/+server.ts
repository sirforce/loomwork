/** `view` and `start` events for a form's completion funnel, forwarded with the server-held key. */
import { forwardFormEvent } from '#lib/loomwork/forms';
import { forms } from '#lib/server/loomwork';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => null);
  const { status } = await forwardFormEvent(forms(), params.key, body);
  return new Response(null, { status, headers: { 'cache-control': 'private, no-store' } });
};
