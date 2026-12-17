import type { APIRoute } from 'astro';
import { formsClient } from '@/lib/cms';
import { handleEvent } from '@/lib/loomwork/forms';

/** Form funnel counters: `{ "type": "view" | "start" }`, forwarded to the forms API (on demand). */
export const prerender = false;

export const POST: APIRoute = async ({ params, request }) => {
  const r = await handleEvent(formsClient(), params.key ?? '', await request.json().catch(() => null));
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
};
