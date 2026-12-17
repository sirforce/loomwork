import type { APIRoute } from 'astro';
import { formsClient } from '../../../../lib/cms';
import { handleEvent } from '../../../../lib/loomwork/forms';

/** Form funnel counters from the shared form controller: `{ "type": "view" | "start" }`, forwarded to the forms API. */
export const POST: APIRoute = async ({ params, request }) => {
  const r = await handleEvent(formsClient(), params.key ?? '', await request.json().catch(() => null));
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
};
