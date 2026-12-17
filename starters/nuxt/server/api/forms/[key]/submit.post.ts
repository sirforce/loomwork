/**
 * The site's own form endpoint: the browser posts here, and the server forwards to the CMS forms API with
 * the server-held key (so no key reaches the browser). API errors come back as field errors and messages.
 * The script posts JSON; a form submitted without JavaScript posts urlencoded and is answered with a redirect back
 * to its page (shared/loomwork/form-native.ts). Cross-site posts are refused.
 */
import { formVisitor, submitForm } from '../../../../shared/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin } from '../../../../shared/loomwork/form-native';

export default defineEventHandler(async (event) => {
  const key = getRouterParam(event, 'key') ?? '';
  const get = (name: string) => getRequestHeader(event, name);
  if (!isSameOrigin(get)) {
    setResponseStatus(event, 403);
    return { ok: false, code: 'CROSS_SITE', message: 'Cross-site form posts are not accepted.' };
  }
  const visitor = formVisitor(get);
  if (isNativePost(get('content-type'))) {
    const raw = (await readRawBody(event, 'utf8').catch(() => '')) ?? '';
    const body = new URLSearchParams(raw.length <= 200_000 ? raw : '');
    const r = await handleNativeSubmit(useForms(), key, body, { secret: loomworkSettings().readToken, get, url: getRequestURL(event).href, visitor, loadForm: formOnPage });
    setResponseStatus(event, r.status);
    setResponseHeader(event, 'cache-control', 'no-store');
    if (r.location) setResponseHeader(event, 'location', r.location);
    if (r.cookies.length) appendResponseHeader(event, 'set-cookie', r.cookies);
    return r.text ?? null;
  }
  const body = await readBody(event).catch(() => null);
  const result = await submitForm(useForms(), key, body, visitor);
  setResponseStatus(event, result.status);
  return result.body;
});
