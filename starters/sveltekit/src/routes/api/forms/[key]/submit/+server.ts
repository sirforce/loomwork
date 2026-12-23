/**
 * The site's own form endpoint: the browser posts here, and the server forwards to the CMS forms API with
 * the server-held key (so no key reaches the browser). API errors come back as field errors and messages.
 * The script posts JSON; a form submitted without JavaScript posts urlencoded and is answered with a redirect back
 * to its page (#lib/loomwork/form-native). An ending's rich text (spec 080) is sanitized here, before it reaches the
 * page; on a demo site its button follows the demo rule. Cross-site posts are refused.
 *
 * Every body is bounded before it is buffered: JSON at 100,000 bytes, a form post at 256 KB, and a multipart post
 * of a form with file fields, where the site takes files (spec 081), at 10 MB per file field more. adapter-node's
 * BODY_SIZE_LIMIT applies before any of this (see the README). Only the file of a file field on the step being
 * posted is read on; the rest is dropped.
 */
import { json } from '@sveltejs/kit';
import { demoButton } from '#lib/loomwork/demo';
import { formVisitor, submitForm } from '#lib/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin, nativeHeaders } from '#lib/loomwork/form-native';
import { nativeBodyMax, readCapped, readFormPost, uploadOne } from '#lib/loomwork/form-upload';
import { sanitizeEndingHtml } from '#lib/loomwork/sanitize';
import { formFiles, formOnPage, forms, getForm, settings, siteConfig } from '#lib/server/loomwork';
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
  const unreadable = (status: number) => json({ ok: false, code: 'BAD_REQUEST', message: 'The form could not be read. Please reload the page and try again.' }, { status });
  const type = get('content-type');
  if (isNativePost(type)) {
    // a multipart post may carry files, where the site takes them: its cap follows the form's file fields
    const mode = formFiles();
    const withFiles = mode === 'upload' && /^multipart\//i.test(type ?? '');
    const published = withFiles ? await getForm(params.key).catch(() => null) : null;
    const posted = await readFormPost({ get, body: request.body }, nativeBodyMax(published?.definition, mode));
    if (posted === 'too_large') return unreadable(413);
    if (!posted) return unreadable(400);
    const r = await handleNativeSubmit(forms(), params.key, posted.fields, {
      secret: settings().readToken,
      get,
      url: request.url,
      visitor,
      loadForm: formOnPage,
      ...ending,
      ...(withFiles && { files: posted.files, upload: (field: string, file: Blob) => uploadOne(forms(), params.key, field, file, visitor) }),
    });
    return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
  }
  const bytes = await readCapped(request.body, FORM_BODY_LIMIT, get('content-length')).catch(() => new Uint8Array(0));
  if (bytes === 'too_large') return unreadable(413);
  const raw = new TextDecoder().decode(bytes);
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  const result = await submitForm(forms(), params.key, body, visitor, ending);
  return json(result.body, { status: result.status, headers: { 'cache-control': 'private, no-store' } });
};
