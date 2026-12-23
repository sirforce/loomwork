/**
 * The site's own form endpoint: the browser posts here, and the server forwards to the CMS forms API with
 * the server-held key (so no key reaches the browser). API errors come back as field errors and messages.
 * The script posts JSON; a form submitted without JavaScript posts urlencoded and is answered with a redirect back
 * to its page (shared/loomwork/form-native.ts). An ending's rich text (spec 080) is sanitized here, before it reaches
 * the page; on a demo site its button follows the demo rule. Cross-site posts are refused.
 */
import { demoButton } from '../../../../shared/loomwork/demo';
import { formVisitor, submitForm } from '../../../../shared/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin } from '../../../../shared/loomwork/form-native';
import { sanitizeEndingHtml } from '../../../../shared/loomwork/sanitize';

/** Hard byte cap on form bodies (chunked requests omit Content-Length). */
const FORM_BODY_LIMIT = 100_000;

export default defineEventHandler(async (event) => {
  const key = getRouterParam(event, 'key') ?? '';
  const get = (name: string) => getRequestHeader(event, name);
  if (!isSameOrigin(get)) {
    setResponseStatus(event, 403);
    return { ok: false, code: 'CROSS_SITE', message: 'Cross-site form posts are not accepted.' };
  }
  const connection = getRequestIP(event, { xForwardedFor: false }) ?? getRequestIP(event) ?? null;
  const visitor = formVisitor(get, {
    connection,
    env: {
      LOOMWORK_TRUSTED_PROXY_HOPS: process.env.LOOMWORK_TRUSTED_PROXY_HOPS,
      LOOMWORK_TRUST_CF_CONNECTING_IP: process.env.LOOMWORK_TRUST_CF_CONNECTING_IP,
    },
  });
  const ending = { endingHtml: sanitizeEndingHtml, ...(siteConfig().demo && { endingButton: demoButton }) };
  if (isNativePost(get('content-type'))) {
    const raw = (await readRawBody(event, 'utf8').catch(() => '')) ?? '';
    if (raw.length > 200_000) {
      setResponseStatus(event, 413);
      return { ok: false, code: 'BAD_REQUEST', message: 'The form could not be read. Please reload the page and try again.' };
    }
    const body = new URLSearchParams(raw);
    const r = await handleNativeSubmit(useForms(), key, body, { secret: loomworkSettings().readToken, get, url: getRequestURL(event).href, visitor, loadForm: formOnPage, ...ending });
    setResponseStatus(event, r.status);
    setResponseHeader(event, 'cache-control', 'no-store');
    if (r.location) setResponseHeader(event, 'location', r.location);
    if (r.cookies.length) appendResponseHeader(event, 'set-cookie', r.cookies);
    return r.text ?? null;
  }
  const raw = (await readRawBody(event, 'utf8').catch(() => '')) ?? '';
  if (raw.length > FORM_BODY_LIMIT) {
    setResponseStatus(event, 413);
    return { ok: false, code: 'BAD_REQUEST', message: 'The form could not be read. Please reload the page and try again.' };
  }
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  const result = await submitForm(useForms(), key, body, visitor, ending);
  setResponseStatus(event, result.status);
  return result.body;
});
