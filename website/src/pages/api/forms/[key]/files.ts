import type { APIRoute } from 'astro';
import { formFiles, formUploader } from '../../../../lib/cms';
import { isSameOrigin } from '../../../../lib/loomwork/form-native';
import { handleFileUpload } from '../../../../lib/loomwork/form-upload';
import { visitorForwardHeaders } from '../../../../lib/visitor-ip';

/**
 * A form's file upload (spec 081): `POST /api/forms/<key>/files?field=<field key>`, multipart with one part named
 * `file`. The browser posts the file here; this route passes it on to the forms API with the server-held read key
 * and the visitor's forwarded address, and answers the upload the API made (the field's answer when the form is
 * sent). Same-origin only. It exists only when the site uploads files (LOOMWORK_FORM_FILES=upload, and
 * LOOMWORK_DEMO_FILES not set): otherwise 404.
 *
 * What bounds the body: a declared Content-Length over 10 MB + 64 KB is refused before anything is read, and a
 * body without one (or with a wrong one) stops being read at that cap. The Node adapter streams the request, so
 * nothing more is buffered; a proxy in front is the place for a connection-level limit and timeouts on slow uploads.
 */
const json = (r: { status: number; body: unknown }) =>
  new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export const POST: APIRoute = async ({ params, request, url, clientAddress }) => {
  const get = (k: string) => request.headers.get(k);
  try {
    return json(
      await handleFileUpload(request, params.key ?? '', url.searchParams.get('field'), {
        mode: formFiles(),
        sameOrigin: isSameOrigin(get),
        upload: formUploader(visitorForwardHeaders(get, { clientAddress })),
      })
    );
  } catch {
    return json({ status: 502, body: { ok: false, code: 'UPLOAD_FAILED', message: 'The file could not be uploaded. Please try again.' } });
  }
};
