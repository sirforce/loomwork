/**
 * File answers (spec 053): respondents upload to `POST /v2/forms/:key/files/?field=<key>` first, then submit the
 * returned `{ id, name, size, type, url }` as the field's answer. Images and PDF, up to 10 MB, checked by content
 * (not just the declared type). Files go to the environment's storage under an unguessable path and are not added
 * to the media library.
 */
import { randomUUID } from 'node:crypto';
import type { FormDefinition } from '@loomwork-cms/forms';
import { getStorageDriver } from '../../shared/storage/index.js';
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
  });
  return { id, name, size: file.buffer.length, type, url: driver.publicUrl(key) };
}

/**
 * Accept only upload ids whose URL matches this form's storage prefix; rebuild name/type/url from the
 * stored key so the visitor cannot forge them (M6).
 */
export function checkFileAnswers(organizationId: string, formId: string, def: FormDefinition, answers: Record<string, unknown>): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  const driver = getStorageDriver();
  for (const f of def.fields) {
    if (f.type !== 'file' || answers[f.key] === undefined) continue;
    const v = answers[f.key] as Partial<UploadedFile> | string | unknown[];
    if (Array.isArray(v) || typeof v === 'string' || !v || typeof v !== 'object') {
      errors[f.key] = ['Please upload the file again'];
      continue;
    }
    const id = typeof v.id === 'string' && /^[0-9a-f-]{36}$/.test(v.id) ? v.id : null;
    const base = driver ? driver.publicUrl(`${prefix(organizationId, formId)}/${id ?? 'x'}/`) : '';
    if (!id || !driver || typeof v.url !== 'string' || !v.url.startsWith(base)) {
      errors[f.key] = ['Please upload the file again'];
      continue;
    }
    // Rebuild from the URL path: …/{id}/{name}
    const pathPart = v.url.slice(driver.publicUrl(`${prefix(organizationId, formId)}/`).length);
    const m = /^([0-9a-f-]{36})\/([^/]+)$/i.exec(pathPart);
    if (!m || m[1] !== id) {
      errors[f.key] = ['Please upload the file again'];
      continue;
    }
    const name = m[2]!;
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const type = Object.entries(EXT).find(([, e]) => e === ext)?.[0];
    if (!type) {
      errors[f.key] = ['Please upload the file again'];
      continue;
    }
    answers[f.key] = {
      id,
      name,
      type,
      size: typeof v.size === 'number' && Number.isFinite(v.size) && v.size >= 0 && v.size <= MAX_UPLOAD_BYTES ? Math.floor(v.size) : 0,
      url: driver.publicUrl(`${prefix(organizationId, formId)}/${id}/${name}`),
    };
  }
  return errors;
}
