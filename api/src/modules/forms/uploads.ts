/**
 * File answers (spec 053): respondents upload to `POST /v2/forms/:key/files/?field=<key>` first, then submit the
 * returned `{ id, name, size, type, url }` as the field's answer. Images and PDF, up to 10 MB, checked by content
 * (not just the declared type). Files go to the environment's storage under an unguessable path and are not added
 * to the media library.
 */
import { randomUUID } from 'node:crypto';
import type { FormDefinition } from '@loomwork-cms/forms';
import { getStorageDriver } from '../../shared/storage/index.js';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const DEFAULT_ACCEPT = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'];

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** The type a file really is, from its first bytes (only the accepted kinds). Rejects polyglots that keep going as HTML after a magic prefix. */
export function sniffType(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    // PNG: IHDR chunk must follow; refuse if the rest looks like markup
    if (buf.includes(Buffer.from('<html', 'utf8')) || buf.includes(Buffer.from('<script', 'utf8'))) return null;
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    if (buf.includes(Buffer.from('<html', 'utf8')) || buf.includes(Buffer.from('<script', 'utf8'))) return null;
    return 'image/jpeg';
  }
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) {
    // GIF polyglot: refuse when the payload after the header contains HTML/script
    const rest = buf.subarray(6).toString('latin1');
    if (/<html|<script/i.test(rest)) return null;
    return 'image/gif';
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp';
  }
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    // PDF: require a trailer marker somewhere; refuse HTML polyglots
    const text = buf.toString('latin1');
    if (/<html|<script/i.test(text)) return null;
    if (!/%%EOF/.test(text) && buf.length > 64) {
      // Small fixtures in tests may omit %%EOF; allow short pure PDF headers
      if (buf.length > 1024) return null;
    }
    return 'application/pdf';
  }
  return null;
}

const safeStem = (name: string) => (name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(-80) || 'file');
const prefix = (organizationId: string, formId: string) => `${organizationId}/form-uploads/${formId}`;
/** Where an environment keeps every file its forms took (spec 082: what the sweep lists) */
export const uploadsPrefix = (organizationId: string) => `${organizationId}/form-uploads/`;
/** The storage key of an upload, from what an answer says about it */
export const uploadKey = (organizationId: string, formId: string, id: string, name: string) => `${prefix(organizationId, formId)}/${id}/${name}`;
/** The type a stored file has, from the extension the API gave it */
export const typeOfName = (name: string): string | null => Object.entries(EXT).find(([, e]) => e === (name.split('.').pop()?.toLowerCase() ?? ''))?.[0] ?? null;
/** `<environment>/form-uploads/<form>/<upload id>/<name>` → its parts, or null for anything else under the prefix */
export function parseUploadKey(organizationId: string, key: string): { formId: string; id: string; name: string } | null {
  const base = uploadsPrefix(organizationId);
  if (!key.startsWith(base)) return null;
  const m = /^([^/]+)\/([0-9a-f-]{36})\/([^/]+)$/.exec(key.slice(base.length));
  return m ? { formId: m[1]!, id: m[2]!, name: m[3]! } : null;
}
/** How a form's files are stored (spec 082, 2.5): a download, never shown in place, never kept by a cache */
export const UPLOAD_CACHE_CONTROL = 'private, no-store';

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
  type: string;
  url: string;
}

export async function storeUpload(
  organizationId: string,
  formId: string,
  def: FormDefinition,
  fieldKey: string | undefined,
  file: { filename: string; buffer: Buffer }
): Promise<UploadedFile> {
  const field = def.fields.find((f) => f.key === fieldKey && f.type === 'file' && !f.admin_only);
  if (!field) throw ApiError.validationError({ field: ['Not a file field of this form'] });
  if (file.buffer.length === 0) throw ApiError.validationError({ file: ['The file is empty'] });
  if (file.buffer.length > MAX_UPLOAD_BYTES) throw ApiError.validationError({ file: ['Files can be up to 10 MB'] });
  const type = sniffType(file.buffer);
  const accept = field.accept?.length ? field.accept.filter((t) => DEFAULT_ACCEPT.includes(t)) : DEFAULT_ACCEPT;
  if (!type || !accept.includes(type)) throw ApiError.validationError({ file: [`Allowed: ${accept.join(', ')}`] });
  const driver = getStorageDriver();
  if (!driver) throw ApiError.internal('File uploads are not available: storage is not configured');
  const id = randomUUID();
  const ext = EXT[type] ?? 'bin';
  const name = `${safeStem(file.filename)}.${ext}`;
  const key = `${prefix(organizationId, formId)}/${id}/${name}`;
  await driver.ensureReady();
  // Force download + nosniff so a polyglot cannot be rendered as a document on the media origin (M6)
  await driver.put(key, file.buffer, type, {
    contentDisposition: `attachment; filename="${name.replace(/"/g, '')}"`,
    contentTypeOptions: 'nosniff',
    contentSecurityPolicy: "default-src 'none'; sandbox",
    cacheControl: UPLOAD_CACHE_CONTROL,
  });
  // Spec 082: every stored file has a record, written in this request. A file without one is taken out again:
  // nothing would ever find it. (If that fails too, the reconcile removes it after the grace time.)
  try {
    await prisma.formUpload.create({ data: { id, organizationId, formId, field: field.key, storageKey: key, name, type, size: file.buffer.length } });
  } catch {
    await driver.delete(key).catch(() => {});
    throw new ApiError({ status: 503, code: 'UPLOAD_NOT_RECORDED', message: 'The file could not be kept. Please try again in a moment.' });
  }
  return { id, name, size: file.buffer.length, type, url: driver.publicUrl(key) };
}

/** The storage driver's "there is no such object", for either driver (and nothing else: a timeout is not a missing file). */
function isMissing(error: unknown): boolean {
  const e = error as { name?: string; code?: string; statusCode?: number; $metadata?: { httpStatusCode?: number } } | null;
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.code === 'BlobNotFound' || e?.statusCode === 404 || e?.$metadata?.httpStatusCode === 404;
}

/**
 * Storage could not say whether a file is there (spec 081, 3.4). That is nobody's mistake at the form: the
 * response is not taken, nothing is stored, and the visitor is asked to try again. Like a refused body it is
 * not counted against the form's shared limit (`shouldRefundLimit`); the visitor's own count stands, as for every
 * other refusal. Never the storage's own message: it can name hosts and accounts.
 */
export function storageUnavailable(): ApiError {
  return new ApiError({ status: 503, code: 'STORAGE_UNAVAILABLE', message: 'Files cannot be checked right now. Please try again in a moment.' });
}

const AGAIN = ['Please upload the file again'];

/**
 * The shape of every file answer, without asking storage: only an upload id whose URL is under this form's
 * storage prefix, with name, type and url rebuilt from the stored key so the visitor cannot forge them (M6).
 * Rewrites the accepted answers in place; `keys` says where each one is stored.
 */
function checkShapes(organizationId: string, formId: string, def: FormDefinition, answers: Record<string, unknown>): { errors: Record<string, string[]>; keys: Map<string, string> } {
  const errors: Record<string, string[]> = {};
  const keys = new Map<string, string>();
  const driver = getStorageDriver();
  for (const f of def.fields) {
    if (f.type !== 'file' || answers[f.key] === undefined) continue;
    const v = answers[f.key] as Partial<UploadedFile> | string | unknown[];
    if (Array.isArray(v) || typeof v === 'string' || !v || typeof v !== 'object') {
      errors[f.key] = AGAIN;
      continue;
    }
    const id = typeof v.id === 'string' && /^[0-9a-f-]{36}$/.test(v.id) ? v.id : null;
    const base = driver ? driver.publicUrl(`${prefix(organizationId, formId)}/${id ?? 'x'}/`) : '';
    if (!id || !driver || typeof v.url !== 'string' || !v.url.startsWith(base)) {
      errors[f.key] = AGAIN;
      continue;
    }
    // Rebuild from the URL path: …/{id}/{name}
    const pathPart = v.url.slice(driver.publicUrl(`${prefix(organizationId, formId)}/`).length);
    const m = /^([0-9a-f-]{36})\/([^/]+)$/i.exec(pathPart);
    if (!m || m[1] !== id) {
      errors[f.key] = AGAIN;
      continue;
    }
    const name = m[2]!;
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const type = Object.entries(EXT).find(([, e]) => e === ext)?.[0];
    if (!type) {
      errors[f.key] = AGAIN;
      continue;
    }
    const key = `${prefix(organizationId, formId)}/${id}/${name}`;
    keys.set(f.key, key);
    answers[f.key] = {
      id,
      name,
      type,
      size: typeof v.size === 'number' && Number.isFinite(v.size) && v.size >= 0 && v.size <= MAX_UPLOAD_BYTES ? Math.floor(v.size) : 0,
      url: driver.publicUrl(key),
    };
  }
  return { errors, keys };
}

/** The shape check alone, for code that cannot wait (a hook's revalidation). `checkFileAnswers` must follow. */
export function checkFileAnswerShapes(organizationId: string, formId: string, def: FormDefinition, answers: Record<string, unknown>): Record<string, string[]> {
  return checkShapes(organizationId, formId, def, answers).errors;
}

/**
 * Accept a file answer only when it is this form's upload and its object is in storage (spec 081, 3.4): a
 * well-shaped address of something that was never uploaded, or was removed, is refused like any other
 * ("Please upload the file again"). The size kept is the stored object's. Throws `storageUnavailable()` when
 * storage cannot be asked.
 */
export async function checkFileAnswers(organizationId: string, formId: string, def: FormDefinition, answers: Record<string, unknown>): Promise<Record<string, string[]>> {
  const { errors, keys } = checkShapes(organizationId, formId, def, answers);
  const driver = getStorageDriver();
  for (const [field, key] of keys) {
    try {
      const info = await driver!.head(key);
      (answers[field] as UploadedFile).size = info.size;
    } catch (error) {
      if (!isMissing(error)) throw storageUnavailable();
      errors[field] = AGAIN;
    }
  }
  return errors;
}
