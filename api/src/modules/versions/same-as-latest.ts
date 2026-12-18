import type { VersionStatus } from '@prisma/client';
import { seoData } from '../seo/seo-write.js';

/**
 * Would a new version be a copy of the latest one? True when no field changed, the SEO fields merge to what is
 * stored, and the latest version already has the status the save asks for. Editors save on a timer and on every
 * click of Save; without this each of those recorded a version that said "No changes".
 */
export function sameAsLatest(
  latest: { seo: unknown; status: VersionStatus; isDraft: boolean } | null | undefined,
  changedFields: string[],
  seo: Parameters<typeof seoData>[1],
  status: VersionStatus,
  isDraft: boolean
): boolean {
  if (!latest || changedFields.length > 0) return false;
  if (latest.status !== status || latest.isDraft !== isDraft) return false;
  const merged = seoData(latest.seo, seo).seo ?? null;
  return JSON.stringify(merged) === JSON.stringify(latest.seo ?? null);
}
