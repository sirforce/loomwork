/**
 * The site's own form endpoint: the browser posts here, and the server forwards to the CMS forms API with
 * the server-held key (so no key reaches the browser). API errors come back as field errors and messages.
 * The script posts JSON; a form submitted without JavaScript posts urlencoded and is answered with a redirect back
 * to its page (#lib/loomwork/form-native). An ending's rich text (spec 080) is sanitized here, before it reaches the
 * page; on a demo site its button follows the demo rule. Cross-site posts are refused.
 */
import { json } from '@sveltejs/kit';
import { demoButton } from '#lib/loomwork/demo';
import { formVisitor, submitForm } from '#lib/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin, nativeHeaders } from '#lib/loomwork/form-native';
import { sanitizeEndingHtml } from '#lib/loomwork/sanitize';
import { formOnPage, forms, settings, siteConfig } from '#lib/server/loomwork';
import * as env from '$app/env/private';
import type { RequestHandler } from './$types';

/** Hard byte cap on form bodies (chunked requests omit Content-Length). */
const FORM_BODY_LIMIT = 100_000;

export const POST: RequestHandler = async ({ params, request, getClientAddress }) => {
  const get = (name: string) => request.headers.get(name);
  if (!isSameOrigin(get)) return json({ ok: false, code: 'CROSS_SITE', message: 'Cross-site form posts are not accepted.' }, { status: 403 });
  let connection: string | null = null;
  try {
    connection = getClientAddress();
  } catch {
    /* adapter without address */
  }
  const visitor = formVisitor(get, {
    connection,
    env: {
      LOOMWORK_TRUSTED_PROXY_HOPS: env.LOOMWORK_TRUSTED_PROXY_HOPS,
      LOOMWORK_TRUST_CF_CONNECTING_IP: env.LOOMWORK_TRUST_CF_CONNECTING_IP,
    },
  });
  const ending = { endingHtml: sanitizeEndingHtml, ...(siteConfig().demo && { endingButton: demoButton }) };
  if (isNativePost(get('content-type'))) {
    const form = await request.formData().catch(() => null);
    const body = new URLSearchParams();
    let size = 0;
    for (const [k, v] of form ?? []) {
      if (typeof v === 'string') {
        size += k.length + v.length;
        if (size > 200_000) break;
        body.append(k, v);
      }
    }
    if (size > 200_000) return json({ ok: false, code: 'BAD_REQUEST', message: 'The form could not be read. Please reload the page and try again.' }, { status: 413 });
    const r = await handleNativeSubmit(forms(), params.key, body, { secret: settings().readToken, get, url: request.url, visitor, loadForm: formOnPage, ...ending });
    return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
  }
  const raw = await request.text().catch(() => '');
  if (raw.length > FORM_BODY_LIMIT) {
    return json({ ok: false, code: 'BAD_REQUEST', message: 'The form could not be read. Please reload the page and try again.' }, { status: 413 });
  }
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  const result = await submitForm(forms(), params.key, body, visitor, ending);
  return json(result.body, { status: result.status, headers: { 'cache-control': 'private, no-store' } });
};
