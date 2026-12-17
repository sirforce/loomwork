/**
 * Credit and licence fields of a media record (spec 063): what ImageObject / VideoObject `creditText`, `creator`,
 * `license` and `acquireLicensePage` are built from. Set on import from a package, editable in the Admin UI, and
 * part of export and backup.
 */
import { z } from 'zod';

export const MEDIA_CREDIT_KEYS = ['credit', 'creator', 'creator_url', 'license', 'license_url', 'acquire_license_page'] as const;
export type MediaCreditKey = (typeof MEDIA_CREDIT_KEYS)[number];
export type MediaCredits = Record<MediaCreditKey, string | null>;

/** Database column for each API field. */
const COLUMNS = {
  credit: 'credit',
  creator: 'creator',
  creator_url: 'creatorUrl',
  license: 'license',
  license_url: 'licenseUrl',
  acquire_license_page: 'acquireLicensePage',
} as const satisfies Record<MediaCreditKey, string>;
export type MediaCreditColumns = { [K in MediaCreditKey as (typeof COLUMNS)[K]]: string | null };

const URL_KEYS = new Set<MediaCreditKey>(['creator_url', 'license_url', 'acquire_license_page']);
const isHttpUrl = (v: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol);
  } catch {
    return false;
  }
};

const text = z
  .string()
  .max(500)
  .nullable()
  .transform((v) => (v === null || v.trim() === '' ? null : v.trim()));
const url = text.refine((v) => v === null || isHttpUrl(v), { message: 'must be an http(s) URL' });

/** PATCH /v2/media/:id/ body: any of the six fields; "" or null clears one. */
export const mediaCreditsSchema = z
  .object({
    credit: text.optional(),
    creator: text.optional(),
    creator_url: url.optional(),
    license: text.optional(),
    license_url: url.optional(),
    acquire_license_page: url.optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, { message: 'Nothing to update' });

export type MediaCreditsInput = z.infer<typeof mediaCreditsSchema>;

/** Prisma data for an edit: only the fields sent. */
export function creditsData(input: { [K in MediaCreditKey]?: string | null | undefined }): Partial<MediaCreditColumns> {
  const out: Partial<MediaCreditColumns> = {};
  for (const key of MEDIA_CREDIT_KEYS) {
    if (key in input && input[key] !== undefined) (out as Record<string, string | null>)[COLUMNS[key]] = input[key] ?? null;
  }
  return out;
}

/** API output (snake_case) from a record. */
export function creditsOf(m: MediaCreditColumns): MediaCredits {
  return {
    credit: m.credit,
    creator: m.creator,
    creator_url: m.creatorUrl,
    license: m.license,
    license_url: m.licenseUrl,
    acquire_license_page: m.acquireLicensePage,
  };
}

/** Columns from a package media entry (export/backup or a sample pack); invalid values are dropped. */
export function creditsFromPackage(entry: Record<string, unknown>): MediaCreditColumns {
  const out = {} as Record<string, string | null>;
  for (const key of MEDIA_CREDIT_KEYS) {
    const v = entry[key];
    const ok = typeof v === 'string' && v.trim() !== '' && v.length <= 500 && (!URL_KEYS.has(key) || isHttpUrl(v.trim()));
    out[COLUMNS[key]] = ok ? (v as string).trim() : null;
  }
  return out as MediaCreditColumns;
}
