/**
 * The site's upload route for file fields (spec 081): POST /api/forms/<key>/files?field=<field key>, multipart with
 * one part named `file`. The browser sends the file here, never to the CMS; the server passes that one file on with
 * the server-held key and the visitor's address, and answers the upload object, which is the field's answer.
 *
 * Same-origin only, like the submit route. With LOOMWORK_FORM_FILES=demo or off the route answers 404: a site that
 * does not take files has no upload endpoint. The body is bounded twice: by adapter-node's BODY_SIZE_LIMIT before
 * this code runs (512 KB unless set; the Dockerfile and `pnpm start` set 11M so that a 10 MB file fits), and here,
 * where a Content-Length over 10 MB (+64 KB) is refused before a byte is read and the stream is abandoned at the cap.
 */
import { formVisitor } from '#lib/loomwork/forms';
import { isSameOrigin } from '#lib/loomwork/form-native';
import { handleUpload, UPLOAD_HEADERS } from '#lib/loomwork/form-upload';
import { formFiles, forms } from '#lib/server/loomwork';
import * as env from '$app/env/private';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, url, getClientAddress }) => {
  const get = (name: string) => request.headers.get(name);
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
  const result = await handleUpload(forms(), params.key, { get, body: request.body, field: url.searchParams.get('field') }, { mode: formFiles(), sameOrigin: isSameOrigin, visitor });
  return new Response(JSON.stringify(result.body), { status: result.status, headers: UPLOAD_HEADERS });
};
