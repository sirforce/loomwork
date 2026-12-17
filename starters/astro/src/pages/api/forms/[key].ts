import type { APIRoute } from 'astro';
import { LOOMWORK_READ_TOKEN } from 'astro:env/server';
import { formsClient } from '@/lib/cms';
import { forwardHeaders, handleFormDefinition, handleSubmit } from '@/lib/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin, nativeHeaders } from '@/lib/loomwork/form-native';

/**
 * A CMS form for the browser (on demand): GET returns the published definition with a fresh started token (or
 * the built-in contact form); POST submits answers through the forms API with the server-held read key. The script
 * posts JSON; a form submitted without JavaScript posts urlencoded and is answered with a redirect to the form's
 * page (`form-native.ts`). Cross-site posts are refused.
 */
export const prerender = false;

const json = (r: { status: number; body: unknown }) =>
  new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export const GET: APIRoute = async ({ params }) => json(await handleFormDefinition(formsClient(), params.key ?? ''));

export const POST: APIRoute = async ({ params, request }) => {
  const get = (k: string) => request.headers.get(k);
  if (Number(request.headers.get('content-length') ?? 0) > 100_000) return json({ status: 413, body: { ok: false, message: 'Too large.' } });
  if (!isSameOrigin(get)) return json({ status: 403, body: { ok: false, code: 'CROSS_SITE', message: 'Cross-site form posts are not accepted.' } });
  const client = formsClient(forwardHeaders(get));
  if (isNativePost(get('content-type'))) {
    const form = await request.formData().catch(() => null);
    const body = new URLSearchParams();
    for (const [k, v] of form ?? []) if (typeof v === 'string') body.append(k, v);
    const r = await handleNativeSubmit(client, params.key ?? '', body, { secret: LOOMWORK_READ_TOKEN, get, url: request.url });
    return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
  }
  const body = await request.json().catch(() => null);
  return json(await handleSubmit(client, params.key ?? '', body));
};
