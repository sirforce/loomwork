import type { APIRoute } from 'astro';
import { LOOMWORK_READ_TOKEN } from 'astro:env/server';
import { demo, formsClient, formUploader } from '@/lib/cms';
import { demoButton } from '@/lib/loomwork/demo';
import { forwardHeaders, handleFormDefinition, handleSubmit } from '@/lib/loomwork/forms';
import { handleNativeMultipart, handleNativeSubmit, isNativePost, isSameOrigin, nativeHeaders } from '@/lib/loomwork/form-native';
import { isMultipart } from '@/lib/loomwork/form-upload';
import { sanitizeEndingHtml } from '@/lib/loomwork/html';
import { readBodyWithLimit, readJsonWithLimit } from '@/lib/loomwork/security';

/**
 * A CMS form for the browser (on demand): GET returns the published definition with a fresh started token (or
 * the built-in contact form); POST submits answers through the forms API with the server-held read key. The script
 * posts JSON; a form submitted without JavaScript posts urlencoded and is answered with a redirect to the form's
 * page (`form-native.ts`). An ending's rich text (spec 080) is sanitized here, before it reaches the page.
 * Cross-site posts are refused.
 */
export const prerender = false;

const BODY_LIMIT = 100_000;
/** An ending's rich text goes through the site's sanitizer; on a demo site its button follows the demo rule. */
const ENDING = { endingHtml: sanitizeEndingHtml, ...(demo && { endingButton: demoButton }) };

const json = (r: { status: number; body: unknown }) =>
  new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export const GET: APIRoute = async ({ params }) => json(await handleFormDefinition(formsClient(), params.key ?? ''));

export const POST: APIRoute = async ({ params, request, clientAddress }) => {
  const get = (k: string) => request.headers.get(k);
  if (!isSameOrigin(get)) return json({ status: 403, body: { ok: false, code: 'CROSS_SITE', message: 'Cross-site form posts are not accepted.' } });
  const forward = forwardHeaders(get, { clientAddress });
  const client = formsClient(forward);
  // a form with a file field, without JavaScript (spec 081): multipart, read with a cap of its own and one file
  // per file field of the step; the file is uploaded first, then the step is handled as any other
  if (isMultipart(get('content-type'))) {
    const r = await handleNativeMultipart(client, params.key ?? '', request, { secret: LOOMWORK_READ_TOKEN, get, url: request.url, upload: formUploader(forward), ...ENDING });
    return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
  }
  if (isNativePost(get('content-type'))) {
    const capped = await readBodyWithLimit(request, BODY_LIMIT);
    if ('tooLarge' in capped) return json({ status: 413, body: { ok: false, message: 'Too large.' } });
    if ('empty' in capped) return json({ status: 400, body: { ok: false, message: 'Empty body.' } });
    const body = new URLSearchParams(capped.text);
    const r = await handleNativeSubmit(client, params.key ?? '', body, { secret: LOOMWORK_READ_TOKEN, get, url: request.url, ...ENDING });
    return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
  }
  const parsed = await readJsonWithLimit(request, BODY_LIMIT);
  if (!parsed.ok) {
    return json({ status: parsed.tooLarge ? 413 : 400, body: { ok: false, message: parsed.tooLarge ? 'Too large.' : 'Invalid JSON.' } });
  }
  return json(await handleSubmit(client, params.key ?? '', parsed.value, ENDING));
};
