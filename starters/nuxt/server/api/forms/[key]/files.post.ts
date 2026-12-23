/**
 * The site's upload route for file fields (spec 081): POST /api/forms/<key>/files?field=<field key>, multipart with
 * one part named `file`. The browser sends the file here, never to the CMS; the server passes that one file on with
 * the server-held key and the visitor's address, and answers the upload object, which is the field's answer.
 *
 * Same-origin only, like the submit route. With LOOMWORK_FORM_FILES=demo or off the route answers 404: a site that
 * does not take files has no upload endpoint. The body is bounded here, not by Nitro (which sets no limit): a
 * Content-Length over 10 MB (+64 KB) is refused before a byte is read, and the stream is abandoned at the cap when
 * the length was not declared. A proxy in front can refuse earlier still (see the README).
 */
import { formVisitor } from '../../../../shared/loomwork/forms';
import { isSameOrigin } from '../../../../shared/loomwork/form-native';
import { handleUpload, UPLOAD_HEADERS } from '../../../../shared/loomwork/form-upload';

export default defineEventHandler(async (event) => {
  const get = (name: string) => getRequestHeader(event, name);
  const connection = getRequestIP(event, { xForwardedFor: false }) ?? getRequestIP(event) ?? null;
  const visitor = formVisitor(get, {
    connection,
    env: {
      LOOMWORK_TRUSTED_PROXY_HOPS: process.env.LOOMWORK_TRUSTED_PROXY_HOPS,
      LOOMWORK_TRUST_CF_CONNECTING_IP: process.env.LOOMWORK_TRUST_CF_CONNECTING_IP,
    },
  });
  const field = getQuery(event).field;
  const result = await handleUpload(
    useForms(),
    getRouterParam(event, 'key') ?? '',
    { get, body: requestBody(event), field: typeof field === 'string' ? field : null },
    { mode: formFiles(), sameOrigin: isSameOrigin, visitor }
  );
  setResponseStatus(event, result.status);
  setResponseHeaders(event, UPLOAD_HEADERS);
  // a body that was refused for its size is not read to its end: the connection is closed after the answer
  if (result.status === 413) setResponseHeader(event, 'connection', 'close');
  return result.body;
});
