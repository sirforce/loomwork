/**
 * File answers (spec 053): respondents upload to `POST /v2/forms/:key/files/?field=<key>` first, then submit the
 * returned `{ id, name, size, type, url }` as the field's answer. Images and PDF, up to 10 MB, checked by content
 * (not just the declared type). Files go to the environment's storage under an unguessable path and are not added
 * to the media library.
 */
import { randomUUID } from 'node:crypto';
import type { FormDefinition } from '@loomwork/forms';
import { getStorageDriver } from '../../shared/storage/index.js';
import { ApiError } from '../../shared/errors/api-error.js';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const DEFAULT_ACCEPT = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'];

/** The type a file really is, from its first bytes (only the accepted kinds). */
export function sniffType(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

const safeName = (name: string) => (name.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(-100) || 'file');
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
  const name = safeName(file.filename);
  const key = `${prefix(organizationId, formId)}/${id}/${name}`;
  await driver.ensureReady();
  await driver.put(key, file.buffer, type);
  return { id, name, size: file.buffer.length, type, url: driver.publicUrl(key) };
}

/** Errors for file answers that were not uploaded to this form (an answer must be an upload's object). */
export function checkFileAnswers(organizationId: string, formId: string, def: FormDefinition, answers: Record<string, unknown>): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  const driver = getStorageDriver();
  for (const f of def.fields) {
    if (f.type !== 'file' || answers[f.key] === undefined) continue;
    const v = answers[f.key] as Partial<UploadedFile> | string;
    const ok =
      typeof v === 'object' &&
      v !== null &&
      typeof v.id === 'string' &&
      /^[0-9a-f-]{36}$/.test(v.id) &&
      typeof v.url === 'string' &&
      driver !== null &&
      v.url.startsWith(driver.publicUrl(`${prefix(organizationId, formId)}/${v.id}/`));
    if (!ok) errors[f.key] = ['Please upload the file again'];
  }
  return errors;
}
