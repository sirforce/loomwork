/**
 * The site's own form endpoint: the browser posts here, and the server forwards to the CMS forms API with
 * the server-held key (so no key reaches the browser). API errors come back as field errors and messages.
 * The script posts JSON; a form submitted without JavaScript posts urlencoded and is answered with a redirect back
 * to its page (#lib/loomwork/form-native). Cross-site posts are refused.
 */
import { json } from '@sveltejs/kit';
import { formVisitor, submitForm } from '#lib/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin, nativeHeaders } from '#lib/loomwork/form-native';
import { formOnPage, forms, settings } from '#lib/server/loomwork';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
  const get = (name: string) => request.headers.get(name);
  if (!isSameOrigin(get)) return json({ ok: false, code: 'CROSS_SITE', message: 'Cross-site form posts are not accepted.' }, { status: 403 });
  const visitor = formVisitor(get);
  if (isNativePost(get('content-type'))) {
    const form = await request.formData().catch(() => null);
    const body = new URLSearchParams();
    for (const [k, v] of form ?? []) if (typeof v === 'string') body.append(k, v);
    const r = await handleNativeSubmit(forms(), params.key, body, { secret: settings().readToken, get, url: request.url, visitor, loadForm: formOnPage });
    return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
  }
  const body = await request.json().catch(() => null);
  const result = await submitForm(forms(), params.key, body, visitor);
  return json(result.body, { status: result.status, headers: { 'cache-control': 'private, no-store' } });
};
