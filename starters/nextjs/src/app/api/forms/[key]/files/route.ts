import { formUploader } from '@/lib/cms';
import { config } from '@/lib/config';
import { forwardHeaders } from '@/lib/loomwork/forms';
import { isSameOrigin } from '@/lib/loomwork/form-native';
import { handleFileUpload } from '@/lib/loomwork/form-upload';

/**
 * A form's file upload (spec 081): `POST /api/forms/<key>/files?field=<field key>`, multipart with one part named
 * `file`. The browser posts the file here; this route passes it on to the forms API with the server-held read key
 * and the visitor's forwarded address, and answers the upload the API made (the field's answer when the form is
 * sent). Same-origin only. It exists only when the site uploads files (LOOMWORK_FORM_FILES=upload): otherwise 404.
 *
 * What bounds the body: a declared Content-Length over 10 MB + 64 KB is refused before anything is read, and a
 * body without one (or with a wrong one) stops being read at that cap. Next.js sets no limit of its own on a route
 * handler's body, so a proxy in front is the place for a connection-level limit and for timeouts on slow uploads.
 */
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ key: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const get = (k: string) => req.headers.get(k);
  const r = await handleFileUpload(req, (await params).key, new URL(req.url).searchParams.get('field'), {
    mode: config.formFiles,
    sameOrigin: isSameOrigin(get),
    upload: formUploader(forwardHeaders(get)),
  });
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}
