import type { APIRoute } from 'astro';
import { LOOMWORK_READ_TOKEN } from 'astro:env/server';
import { formsClient, formUploader } from '../../../lib/cms';
import { NEWSLETTER_FALLBACK } from '../../../lib/forms';
import { handleFormDefinition, handleSubmit } from '../../../lib/loomwork/forms';
import { handleNativeMultipart, handleNativeSubmit, isNativePost, isSameOrigin, nativeHeaders } from '../../../lib/loomwork/form-native';
import { isMultipart } from '../../../lib/loomwork/form-upload';
import { readBodyWithLimit } from '../../../lib/read-body';
import { sanitizeEndingHtml } from '../../../lib/safe-html';
import { visitorForwardHeaders } from '../../../lib/visitor-ip';

/**
 * A CMS form for the browser: GET returns the published definition with a fresh started token (or the built-in
 * contact form); POST submits the answers through the forms API with the server-held read key, forwarding the
 * visitor's address for rate limits and Turnstile. Keys never reach the browser. The script posts JSON; a form
 * submitted without JavaScript posts urlencoded and is answered with a redirect to the form's page
 * (`form-native.ts`). An ending's rich text (spec 080) is sanitized here, before it reaches the page. Cross-site
 * posts are refused.
 */
const MAX_BODY = 100_000;
const json = (r: { status: number; body: unknown }) =>
  new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const unavailable = () => json({ status: 503, body: { ok: false, code: 'UNAVAILABLE', message: 'Forms are not available right now. Please try again later.' } });

export const GET: APIRoute = async ({ params }) => {
  try {
    return json(await handleFormDefinition(formsClient(), params.key ?? ''));
  } catch {
    return unavailable();
  }
};

export const POST: APIRoute = async ({ params, request, clientAddress }) => {
  const get = (k: string) => request.headers.get(k);
  if (!isSameOrigin(get)) return json({ status: 403, body: { ok: false, code: 'CROSS_SITE', message: 'Cross-site form posts are not accepted.' } });
  // a form with a file field, without JavaScript (spec 081): multipart, read with a cap of its own and one file
  // per file field of the step; the file is uploaded first, then the step is handled as any other
  if (isMultipart(get('content-type'))) {
    try {
      const forward = visitorForwardHeaders(get, { clientAddress });
      const r = await handleNativeMultipart(formsClient(forward), params.key ?? '', request, {
        secret: LOOMWORK_READ_TOKEN,
        get,
        url: request.url,
        fallback: (key) => (key === NEWSLETTER_FALLBACK.key ? NEWSLETTER_FALLBACK : null),
        endingHtml: sanitizeEndingHtml,
        upload: formUploader(forward),
      });
      return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
    } catch {
      return unavailable();
    }
  }
  const limited = await readBodyWithLimit(request, MAX_BODY);
  if (!limited.ok) return json({ status: 413, body: { ok: false, message: 'Too large.' } });
  try {
    const client = formsClient(visitorForwardHeaders(get, { clientAddress }));
    if (isNativePost(get('content-type'))) {
      const body = new URLSearchParams(limited.text);
      const r = await handleNativeSubmit(client, params.key ?? '', body, {
        secret: LOOMWORK_READ_TOKEN,
        get,
        url: request.url,
        fallback: (key) => (key === NEWSLETTER_FALLBACK.key ? NEWSLETTER_FALLBACK : null),
        endingHtml: sanitizeEndingHtml,
      });
      return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
    }
    let parsed: unknown = null;
    try {
      parsed = limited.text ? JSON.parse(limited.text) : null;
    } catch {
      parsed = null;
    }
    return json(await handleSubmit(client, params.key ?? '', parsed, { endingHtml: sanitizeEndingHtml }));
  } catch {
    return unavailable();
  }
};
