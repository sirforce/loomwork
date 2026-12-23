/**
 * File uploads in forms (spec 081), the server side. The browser never talks to the CMS and never sees the read
 * key: it posts one file to the site's own route (`POST /api/forms/<key>/files?field=<field key>`), which passes it
 * on to the forms API and answers the upload the API made, `{ id, name, size, type, url }`. That object is the
 * field's answer when the form is sent. The route exists only where the site uploads files
 * (`LOOMWORK_FORM_FILES=upload`): otherwise it answers 404.
 *
 * What bounds a request: the same-origin check, a declared length over the cap refused before a byte is read, a
 * streamed read that stops at the cap (10 MB plus the multipart overhead), exactly one part named `file`, and the
 * API's own limits (size, type by content, uploads per visitor). Framework-neutral and free of Node APIs.
 */
import { FILE_MAX_BYTES, FILE_RATE_LIMITED, FILE_TOO_LARGE, FILE_TYPE_REFUSED, FILE_UPLOAD_FAILED, FORM_KEY, isFormUpload, toFormUpload, type FormDefinition, type FormFilesMode, type FormUpload, type HandlerResult } from './forms';

/** The most the upload route reads: one file of the largest size, and the multipart wrapping around it. */
export const UPLOAD_BODY_MAX = FILE_MAX_BYTES + 64 * 1024;
/** A field key as the form builder writes them. */
export const FIELD_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** The most a form post without JavaScript may weigh: every file field of the form at its largest, and the answers. */
export function nativeBodyMax(def: FormDefinition | null | undefined, mode: FormFilesMode): number {
  const files = mode === 'upload' ? (def?.fields ?? []).filter((f) => f.type === 'file' && !f.admin_only).length : 0;
  return files * FILE_MAX_BYTES + 256 * 1024;
}

/**
 * Read a request body with a hard cap: a declared length over it is refused without reading, and a body that
 * turns out longer (chunked, or a wrong length) stops being read at the cap.
 */
export async function readBytesWithLimit(req: Request, limit: number): Promise<{ bytes: Uint8Array<ArrayBuffer> } | { tooLarge: true } | { empty: true }> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > limit) return { tooLarge: true };
  if (!req.body) return { empty: true };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  if (!total) return { empty: true };
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return { bytes };
}

export const isMultipart = (contentType: string | null | undefined): boolean => /^multipart\/form-data\s*;/i.test(contentType ?? '');

/** The parts of a multipart body that has been read (and bounded) already; null when it does not parse. */
export async function parseMultipart(bytes: Uint8Array<ArrayBuffer>, contentType: string): Promise<FormData | null> {
  try {
    return await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
  } catch {
    return null;
  }
}

const isFile = (v: FormDataEntryValue): v is File => typeof v !== 'string';

/**
 * Passes one file on to the forms API; resolves to the upload, rejects with something that has a `status` (and the
 * API's answer as `body`). A site builds it from its forms client, which holds the read key and the visitor's
 * forwarded address: `(key, field, file, filename) => client.forms.uploadFile(key, field, file, { filename })`.
 */
export type UploadFile = (key: string, field: string, file: Blob, filename: string) => Promise<FormUpload>;

const refuse = (status: number, code: string, message: string): HandlerResult => ({ status, body: { ok: false, code, message } });

/** What the API said about the file, when it said it for people (`details.errors.file`). */
function fileMessage(body: unknown): string | null {
  const b = body as { details?: { errors?: { file?: unknown } }; errors?: { file?: unknown } } | null | undefined;
  const v = b?.details?.errors?.file ?? b?.errors?.file;
  const m = Array.isArray(v) ? v.find((x) => typeof x === 'string') : v;
  return typeof m === 'string' && m.trim() ? m.trim().slice(0, 300) : null;
}

/** An error from the upload into this site's words. Never the API's internals: a 5xx is "could not be uploaded". */
export function mapUploadError(e: unknown): HandlerResult {
  const err = (e ?? {}) as { status?: unknown; body?: unknown };
  const status = typeof err.status === 'number' ? err.status : 0;
  if (status === 413) return refuse(413, 'TOO_LARGE', fileMessage(err.body) ?? FILE_TOO_LARGE);
  if (status === 422) return refuse(422, 'FILE_REFUSED', fileMessage(err.body) ?? FILE_TYPE_REFUSED);
  if (status === 429) return refuse(429, 'RATE_LIMITED', FILE_RATE_LIMITED);
  if (status === 404) return refuse(404, 'NOT_FOUND', 'This form does not take this file.');
  if (status === 400) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  return refuse(502, 'UPLOAD_FAILED', FILE_UPLOAD_FAILED);
}

export interface UploadOptions {
  /** The site's switch (`formFilesMode`): anything but `upload` and the route does not exist (404). */
  mode: FormFilesMode;
  /** The result of the same check the submit route makes (`isSameOrigin` of form-native.ts). */
  sameOrigin: boolean;
  upload: UploadFile;
}

/**
 * The site's upload route. One file per request, in a part named `file`; every other part is dropped and nothing
 * but the file and the field key is passed on. Answers `{ ok: true, file }` or `{ ok: false, code, message }`.
 */
export async function handleFileUpload(req: Request, key: string, field: string | null | undefined, o: UploadOptions): Promise<HandlerResult> {
  if (o.mode !== 'upload') return refuse(404, 'NOT_FOUND', 'Not found.');
  if (!o.sameOrigin) return refuse(403, 'CROSS_SITE', 'Cross-site form posts are not accepted.');
  if (!FORM_KEY.test(key) || !field || !FIELD_KEY.test(field)) return refuse(404, 'NOT_FOUND', 'This form does not take this file.');
  const contentType = req.headers.get('content-type');
  if (!isMultipart(contentType)) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  const read = await readBytesWithLimit(req, UPLOAD_BODY_MAX);
  if ('tooLarge' in read) return refuse(413, 'TOO_LARGE', FILE_TOO_LARGE);
  if ('empty' in read) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  const parts = await parseMultipart(read.bytes, contentType!);
  if (!parts) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  const files = [...parts.entries()].filter((entry): entry is [string, File] => isFile(entry[1]));
  // exactly one file, and it is the part named `file`
  if (files.length !== 1 || files[0]![0] !== 'file') return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  const file = files[0]![1];
  if (file.size > FILE_MAX_BYTES) return refuse(413, 'TOO_LARGE', FILE_TOO_LARGE);
  if (file.size === 0) return refuse(400, 'BAD_REQUEST', FILE_UPLOAD_FAILED);
  try {
    const made = await o.upload(key, field, file, file.name.slice(0, 255));
    if (!isFormUpload(made)) return refuse(502, 'UPLOAD_FAILED', FILE_UPLOAD_FAILED);
    return { status: 200, body: { ok: true, file: toFormUpload(made) } };
  } catch (e) {
    return mapUploadError(e);
  }
}

/** The file parts of a parsed multipart body, by part name: the first with content for each name, the rest dropped. */
export function fileParts(parts: FormData): Map<string, File> {
  const out = new Map<string, File>();
  for (const [name, value] of parts.entries()) if (isFile(value) && value.size > 0 && !out.has(name)) out.set(name, value);
  return out;
}

/** The text parts of a parsed multipart body, as a urlencoded post would carry them. */
export function textParts(parts: FormData): URLSearchParams {
  const out = new URLSearchParams();
  for (const [name, value] of parts.entries()) if (typeof value === 'string') out.append(name, value);
  return out;
}
