/**
 * The site's own form endpoint: the browser posts here, and the server forwards to the CMS forms API with
 * the server-held key (so no key reaches the browser). API errors come back as field errors and messages.
 * The script posts JSON; a form submitted without JavaScript posts urlencoded and is answered with a redirect back
 * to its page (shared/loomwork/form-native.ts). An ending's rich text (spec 080) is sanitized here, before it reaches
 * the page; on a demo site its button follows the demo rule. Cross-site posts are refused.
 *
 * Every body is bounded before it is buffered (Nitro sets no limit of its own): JSON at 100,000 bytes, a form post
 * at 256 KB, and a multipart post of a form with file fields, where the site takes files (spec 081), at 10 MB per
 * file field more. Only the file of a file field on the step being posted is read on; the rest is dropped.
 */
import { demoButton } from '../../../../shared/loomwork/demo';
import { formVisitor, submitForm } from '../../../../shared/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin } from '../../../../shared/loomwork/form-native';
import { nativeBodyMax, readCapped, readFormPost, uploadOne } from '../../../../shared/loomwork/form-upload';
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
  const tooLarge = () => {
    setResponseStatus(event, 413);
    // what was not read is not read later either: the connection is closed after the answer
    setResponseHeader(event, 'connection', 'close');
    return { ok: false, code: 'BAD_REQUEST', message: 'The form could not be read. Please reload the page and try again.' };
  };
  const type = get('content-type');
  if (isNativePost(type)) {
    // a multipart post may carry files, where the site takes them: its cap follows the form's file fields
    const mode = formFiles();
    const withFiles = mode === 'upload' && /^multipart\//i.test(type ?? '');
    const published = withFiles ? await getForm(key).catch(() => null) : null;
    const posted = await readFormPost({ get, body: requestBody(event) }, nativeBodyMax(published?.definition, mode));
    if (posted === 'too_large') return tooLarge();
    if (!posted) {
      setResponseStatus(event, 400);
      return { ok: false, code: 'BAD_REQUEST', message: 'The form could not be read. Please reload the page and try again.' };
    }
    const r = await handleNativeSubmit(useForms(), key, posted.fields, {
      secret: loomworkSettings().readToken,
      get,
      url: getRequestURL(event).href,
      visitor,
      loadForm: formOnPage,
      ...ending,
      ...(withFiles && { files: posted.files, upload: (field: string, file: Blob) => uploadOne(useForms(), key, field, file, visitor) }),
    });
    setResponseStatus(event, r.status);
    setResponseHeader(event, 'cache-control', 'no-store');
    if (r.location) setResponseHeader(event, 'location', r.location);
    if (r.cookies.length) appendResponseHeader(event, 'set-cookie', r.cookies);
    return r.text ?? null;
  }
  const bytes = await readCapped(requestBody(event), FORM_BODY_LIMIT, get('content-length')).catch(() => new Uint8Array(0));
  if (bytes === 'too_large') return tooLarge();
  const raw = new TextDecoder().decode(bytes);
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
