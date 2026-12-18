/**
 * Nightly backups (spec 058 §5): every organization (one per Admin environment)
 * exported as a package with media, gzipped, to the private backup bucket at
 * `<tenant>/<environment>/<YYYY-MM-DD>.loomwork.json.gz`, kept BACKUP_RETENTION_DAYS.
 */
import { gzipSync, gunzipSync } from 'node:zlib';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';
import { getBackupBucket, type BackupBucket } from '../../shared/storage/backup-bucket.js';
import { exportPackage } from './export.service.js';
import { backupKeyInfo, backupKeyOf } from './backup-key.service.js';
import { restoreWithSafety, type RestoreOptions } from './restore.service.js';
import type { ImportReport, LoomworkPackage } from './package.types.js';

export const DEFAULT_BACKUP_RETENTION_DAYS = 30;
const SUFFIX = '.loomwork.json.gz';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY_MS = 86_400_000;

export interface NightlyRunResult {
  exported: number;
  failed: number;
  deleted: number;
  /** false when no backup bucket is configured (nothing was done) */
  configured?: false;
}

export interface NightlyBackupItem {
  key: string;
  date: string;
  size: number;
}

/** A real calendar date in YYYY-MM-DD form, and nothing else (keys are built from it). */
export function isValidNightlyDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function nightlyRetentionDays(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.BACKUP_RETENTION_DAYS);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_BACKUP_RETENTION_DAYS;
}

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const safe = (v: unknown): string | null => (typeof v === 'string' && SAFE_SEGMENT.test(v) ? v : null);

/** `<tenant>/<environment>/` from settings.provisioning, or `_unassigned/<org slug>/`. */
export function backupPrefix(org: { slug: string; settings?: unknown }): string {
  const p = asObject(asObject(org.settings).provisioning);
  const tenant = safe(p.tenant_slug);
  const environment = safe(p.environment_slug);
  if (tenant && environment) return `${tenant}/${environment}/`;
  return `_unassigned/${safe(org.slug) ?? encodeURIComponent(org.slug)}/`;
}

export const nightlyKey = (prefix: string, date: string) => `${prefix}${date}${SUFFIX}`;

/** The date of a nightly backup directly under the prefix, or null for anything else. */
function dateOf(prefix: string, key: string): string | null {
  if (!key.startsWith(prefix)) return null;
  const name = key.slice(prefix.length);
  if (!name.endsWith(SUFFIX)) return null;
  const date = name.slice(0, -SUFFIX.length);
  return isValidNightlyDate(date) ? date : null;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

export async function runNightlyBackups(
  options: {
    now?: Date;
    bucket?: BackupBucket | null;
    retentionDays?: number;
    log?: (message: string) => void;
  } = {}
): Promise<NightlyRunResult> {
  const bucket = options.bucket === undefined ? getBackupBucket() : options.bucket;
  const log = options.log ?? ((m: string) => console.log(m));
  if (!bucket) {
    log('Nightly backups: BACKUP_S3_* is not configured; skipping');
    return { exported: 0, failed: 0, deleted: 0, configured: false };
  }

  const now = options.now ?? new Date();
  const today = day(now);
  const cutoff = day(new Date(Date.parse(`${today}T00:00:00Z`) - (options.retentionDays ?? nightlyRetentionDays()) * DAY_MS));
  const result: NightlyRunResult = { exported: 0, failed: 0, deleted: 0 };

  const orgs = await prisma.organization.findMany({ select: { id: true, name: true, slug: true, settings: true, backupKey: true }, orderBy: { createdAt: 'asc' } });
  for (const org of orgs) {
    const prefix = backupPrefix(org);
    const key = nightlyKey(prefix, today);
    try {
      // Spec 064 §8: with a backup password set, the night's backup holds personal data and secrets too,
      // encrypted to its public key. Without one it holds neither.
      const backupKey = backupKeyOf(org.backupKey);
      const pkg = await exportPackage(org.id, { includeMedia: 'inline', complete: true, ...(backupKey && { level: 'everything' as const, backupKey }) });
      const raw = Buffer.from(JSON.stringify(pkg));
      const body = gzipSync(raw);
      await bucket.put(key, body);
      result.exported++;
      recordAuditEvent({
        organizationId: org.id,
        actorType: 'system',
        actorLabel: 'backups-nightly',
        action: 'data.backup.nightly_created',
        resourceType: 'nightly_backup',
        resourceId: today,
        resourceName: key,
        metadata: { size: body.length, uncompressed: raw.length, encrypted: !!backupKey, ...(backupKey && { key_fingerprint: backupKey.fingerprint }) },
      });
    } catch (error) {
      result.failed++;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Nightly backup of ${org.slug} failed: ${message}`);
      recordAuditEvent({
        organizationId: org.id,
        actorType: 'system',
        actorLabel: 'backups-nightly',
        action: 'data.backup.nightly_failed',
        outcome: 'failure',
        resourceType: 'nightly_backup',
        resourceId: today,
        resourceName: key,
        metadata: { error: message.slice(0, 200) },
      });
      continue; // keep this environment's older backups when today's failed
    }

    try {
      let deleted = 0;
      for (const object of await bucket.list(prefix)) {
        const date = dateOf(prefix, object.key);
        if (date && date < cutoff) {
          await bucket.delete(object.key);
          deleted++;
        }
      }
      result.deleted += deleted;
      if (deleted) {
        recordAuditEvent({
          organizationId: org.id,
          actorType: 'system',
          actorLabel: 'backups-nightly',
          action: 'data.backup.nightly_pruned',
          resourceType: 'nightly_backup',
          metadata: { deleted, cutoff },
        });
      }
    } catch (error) {
      console.error(`Nightly backup retention for ${org.slug} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  return result;
}

async function prefixFor(organizationId: string): Promise<string> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { slug: true, settings: true } });
  if (!org) throw ApiError.notFound('Organization');
  return backupPrefix(org);
}

export async function listNightlyBackups(
  organizationId: string,
  bucket: BackupBucket | null = getBackupBucket()
): Promise<{ configured: boolean; items: NightlyBackupItem[]; backup_key: ReturnType<typeof backupKeyInfo> }> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { backupKey: true } });
  const backup_key = backupKeyInfo(backupKeyOf(org?.backupKey));
  if (!bucket) return { configured: false, items: [], backup_key };
  const prefix = await prefixFor(organizationId);
  const items: NightlyBackupItem[] = [];
  for (const object of await bucket.list(prefix)) {
    const date = dateOf(prefix, object.key);
    if (date) items.push({ key: object.key, date, size: object.size });
  }
  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { configured: true, items, backup_key };
}

/** Restore a nightly backup. Defaults to replace mode, like a stored backup. */
export async function restoreNightlyBackup(
  organizationId: string,
  date: string,
  options: RestoreOptions,
  bucket: BackupBucket | null = getBackupBucket()
): Promise<ImportReport> {
  if (!isValidNightlyDate(date)) throw ApiError.validationError({ date: ['Expected a date as YYYY-MM-DD'] });
  if (!bucket) throw ApiError.conflict('Nightly backups are not configured');
  const key = nightlyKey(await prefixFor(organizationId), date);
  const body = await bucket.get(key);
  if (!body) throw ApiError.notFound('Nightly backup', date);
  const pkg = JSON.parse(gunzipSync(body).toString('utf8')) as LoomworkPackage;
  return restoreWithSafety(organizationId, pkg, { ...options, mode: options.mode ?? (options.items ? undefined : 'replace') }, `the nightly backup of ${date}`);
}

/** The package of a nightly backup, for checking it (spec 064). */
export async function getNightlyPackage(
  organizationId: string,
  date: string,
  bucket: BackupBucket | null = getBackupBucket()
): Promise<LoomworkPackage> {
  if (!isValidNightlyDate(date)) throw ApiError.validationError({ date: ['Expected a date as YYYY-MM-DD'] });
  if (!bucket) throw ApiError.conflict('Nightly backups are not configured');
  const body = await bucket.get(nightlyKey(await prefixFor(organizationId), date));
  if (!body) throw ApiError.notFound('Nightly backup', date);
  return JSON.parse(gunzipSync(body).toString('utf8')) as LoomworkPackage;
}
