/**
 * File uploads in forms (spec 081): the server side of the site's own upload route, and how a form post that
 * carries files is read. The browser never talks to the CMS and never sees the read key: it sends one file to
 * `POST /api/forms/<key>/files?field=<field key>` on this site, which passes that file on with
 * `client.forms.uploadFile` and the visitor's address (so the API's per-visitor limit counts the visitor), and
 * answers the upload (`{ id, name, size, type, url }`), which is then the field's answer.
 *
 * Bounded on purpose, because this is a public endpoint that takes bytes: same-origin only; the body is refused by
 * its `Content-Length` before any of it is read, and the read stops at the cap when the length was not declared
 * (or lied); exactly one file, in the part named `file`; nothing but that file and the field key is sent on.
 * Framework-neutral: Web streams, `Response.formData()` and Web Crypto only. Server only (it holds no secret itself,
 * but nothing here is for the browser).
 */
import {
  FILE_MAX_BYTES,
  FILE_RATE_LIMITED,
  FILE_TOO_LARGE,
  FILE_TYPE_REFUSED,
  FILE_UPLOAD_FAILED,
  FORM_KEY,
  fileFields,
  isFormUpload,
  type FormDefinition,
  type FormFilesMode,
  type FormUpload,
  type FormVisitor,
} from './forms';

/** The upload route's largest body: one file and the multipart wrapping around it. */
export const UPLOAD_BODY_MAX = FILE_MAX_BYTES + 64 * 1024;
/** A form post without files (the answers of one step and the carried state). */
export const NATIVE_BODY_MAX = 256 * 1024;
/** A form post with files (no JavaScript): each file field of the form may bring one file. */
export const nativeBodyMax = (def: FormDefinition | null | undefined, files: FormFilesMode): number =>
  NATIVE_BODY_MAX + (files === 'upload' && def ? fileFields(def).length * FILE_MAX_BYTES : 0);

/** Said when the server in front of the route refused the body below the 10 MB the route itself allows. */
export const FILE_TOO_LARGE_HERE = 'This file is too large for this site. Please choose a smaller one.';

const FIELD_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** The part of `client.forms` the route uses (so tests can pass a fake). */
export interface UploadApi {
  uploadFile(key: string, field: string, file: Blob, options?: { filename?: string } & FormVisitor): Promise<FormUpload>;
}

export type UploadResult =
  | { status: 200; body: { ok: true; file: FormUpload } }
  | { status: number; body: { ok: false; code: string; message: string } };

const refuse = (status: number, code: string, message: string): UploadResult => ({ status, body: { ok: false, code, message } });

// =============================================================================
// Reading a body, never more than a cap
// =============================================================================

/**
 * A small body over its cap (a form post, JSON) is read to its end and thrown away, up to this many bytes in all,
 * so that the browser gets the refusal instead of a broken connection. A large one (an upload) is cut at once.
 */
const DRAIN_MAX = 1024 * 1024;

/** Read on without keeping anything, up to `limit` bytes; then let go of the stream. */
async function discard(reader: ReadableStreamDefaultReader<Uint8Array>, limit: number): Promise<void> {
  try {
    for (let seen = 0; seen <= limit; ) {
      const { done, value } = await reader.read();
      if (done) return;
      seen += value.byteLength;
    }
    await reader.cancel();
  } catch {
    /* the client went away: nothing to answer */
  }
}

/**
 * A request body as bytes, or `'too_large'`. A declared `Content-Length` over the cap is refused without keeping a
 * byte; otherwise the stream is read chunk by chunk and given up as soon as it passes the cap, so at most `max`
 * bytes (plus one chunk) are ever held, whatever the client claims. What is over the cap is never kept: the stream
 * is cancelled (after reading a small body to its end, see `DRAIN_MAX`).
 */
export async function readCapped(body: ReadableStream<Uint8Array> | null | undefined, max: number, contentLength?: string | null): Promise<Uint8Array<ArrayBuffer> | 'too_large'> {
  const declared = Number(contentLength);
  if (contentLength && Number.isFinite(declared) && declared > max) {
    if (body) await (declared <= DRAIN_MAX ? discard(body.getReader(), declared) : body.cancel().catch(() => {}));
    return 'too_large';
  }
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      chunks.length = 0;
      await discard(reader, Math.max(0, DRAIN_MAX - size));
      return 'too_large';
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** What a multipart (or urlencoded) form body holds: its text parts, and its file parts by name, in order. */
export interface PostedForm {
  fields: URLSearchParams;
  files: Map<string, Blob[]>;
}

/** Parse bytes already read (and capped) as a form body. Null when it is not one. */
export async function parseForm(bytes: Uint8Array<ArrayBuffer>, contentType: string | null | undefined): Promise<PostedForm | null> {
  const type = contentType ?? '';
  const fields = new URLSearchParams();
  const files = new Map<string, Blob[]>();
  if (/^application\/x-www-form-urlencoded/i.test(type)) {
    for (const [k, v] of new URLSearchParams(new TextDecoder().decode(bytes))) fields.append(k, v);
    return { fields, files };
  }
  if (!/^multipart\/form-data/i.test(type)) return null;
  let data: FormData;
  try {
    data = await new Response(bytes, { headers: { 'content-type': type } }).formData();
  } catch {
    return null;
  }
  for (const [k, v] of data) {
    if (typeof v === 'string') fields.append(k, v);
    else files.set(k, [...(files.get(k) ?? []), v]);
  }
  return { fields, files };
}

/**
 * A form post (urlencoded or multipart) read up to `max` bytes and parsed: `'too_large'`, or null when it is not a
 * form body.
 */
export async function readFormPost(req: { get: (name: string) => string | null | undefined; body: ReadableStream<Uint8Array> | null | undefined }, max: number): Promise<PostedForm | 'too_large' | null> {
  const bytes = await readCapped(req.body, max, req.get('content-length')).catch(() => null);
  if (bytes === 'too_large') return 'too_large';
  return bytes ? parseForm(bytes, req.get('content-type')) : null;
}

// =============================================================================
// The upload route
// =============================================================================

/** A message the API wrote for people about this file (`details.errors.file`, or `.field` for a wrong field key). */
function apiFileMessage(body: unknown): string | null {
  const errors = (body as { details?: { errors?: Record<string, unknown> } } | null)?.details?.errors;
  if (!errors || typeof errors !== 'object') return null;
  for (const key of ['file', 'field']) {
    const v = errors[key];
    const first = Array.isArray(v) ? v[0] : v;
    if (typeof first === 'string' && first.trim()) return first.trim().slice(0, 300);
  }
  return null;
}

/** An error of the API's upload route as the site says it. Nothing of a 5xx or of the network reaches the visitor. */
export function mapUploadError(e: unknown): UploadResult {
  const err = (e ?? {}) as { status?: unknown; body?: unknown };
  const status = typeof err.status === 'number' ? err.status : 0;
  if (status === 413) return refuse(413, 'TOO_LARGE', apiFileMessage(err.body) ?? FILE_TOO_LARGE);
  if (status === 422 || status === 400 || status === 415) return refuse(422, 'FILE_REFUSED', apiFileMessage(err.body) ?? FILE_TYPE_REFUSED);
  if (status === 429) return refuse(429, 'RATE_LIMITED', FILE_RATE_LIMITED);
  if (status === 404) return refuse(404, 'NOT_FOUND', 'This form is not available.');
  return refuse(502, 'UPLOAD_FAILED', FILE_UPLOAD_FAILED);
}

/** Pass one file on to the API for one field; the API's answer, checked for shape, or its error in the site's words. */
export async function uploadOne(api: UploadApi, key: string, field: string, file: Blob, visitor?: FormVisitor): Promise<UploadResult> {
  if (file.size > FILE_MAX_BYTES) return refuse(413, 'TOO_LARGE', FILE_TOO_LARGE);
  const name = (file as { name?: unknown }).name;
  try {
    const got = await api.uploadFile(key, field, file, { filename: typeof name === 'string' && name ? name.slice(0, 255) : 'file', ...visitor });
    return isFormUpload(got) ? { status: 200, body: { ok: true, file: { id: got.id, name: got.name, size: got.size, type: got.type, url: got.url } } } : refuse(502, 'UPLOAD_FAILED', FILE_UPLOAD_FAILED);
  } catch (e) {
    return mapUploadError(e);
  }
}

export interface UploadRequest {
  /** Request headers (same-origin check, content type and length). */
  get: (name: string) => string | null | undefined;
  /** The request body as a stream: it is read here, and only up to the cap. */
  body: ReadableStream<Uint8Array> | null | undefined;
  /** `?field=`: the file field's key. */
  field: string | null | undefined;
}

export interface UploadOptions {
  /** `formFilesMode(env)`: anything but `upload` and the route does not exist (404). */
  mode: FormFilesMode;
  /** Is this POST from a page of this site? The same check as the submit route (`isSameOrigin`). */
  sameOrigin: (get: UploadRequest['get']) => boolean;
  visitor?: FormVisitor;
}

/**
 * The site's upload route: `POST /api/forms/<key>/files?field=<field key>`, multipart, one part named `file`.
 * Whether the key names a file field of the form is the API's check (it answers 422, shown at the field).
 */
export async function handleUpload(api: UploadApi, key: string, req: UploadRequest, o: UploadOptions): Promise<UploadResult> {
  // a site that does not take files has no upload endpoint at all
  if (o.mode !== 'upload') return refuse(404, 'NOT_FOUND', 'Not found.');
  if (!o.sameOrigin(req.get)) return refuse(403, 'CROSS_SITE', 'Cross-site uploads are not accepted.');
  if (!FORM_KEY.test(key)) return refuse(404, 'NOT_FOUND', 'This form is not available.');
  if (!req.field || !FIELD_KEY.test(req.field)) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  const type = req.get('content-type');
  if (!/^multipart\/form-data/i.test(type ?? '')) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  // a server or adapter in front of this code may have a lower body limit of its own and fail the read with 413
  // (SvelteKit's adapter-node, BODY_SIZE_LIMIT): the file is then too large for this site, whatever its size
  const bytes = await readCapped(req.body, UPLOAD_BODY_MAX, req.get('content-length')).catch((e: unknown) => ((e as { status?: unknown } | null)?.status === 413 ? ('limited' as const) : null));
  if (bytes === 'too_large') return refuse(413, 'TOO_LARGE', FILE_TOO_LARGE);
  if (bytes === 'limited') return refuse(413, 'TOO_LARGE', FILE_TOO_LARGE_HERE);
  const posted = bytes ? await parseForm(bytes, type) : null;
  if (!posted) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  // exactly one file, in the part named `file`: a second file, or a file under another name, is refused outright
  const all = [...posted.files.values()].flat();
  const file = posted.files.get('file')?.[0];
  if (all.length !== 1 || !file || file.size === 0) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  return uploadOne(api, key, req.field, file, o.visitor);
}

/** Response headers of the upload route: never cached. */
export const UPLOAD_HEADERS = { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' } as const;
