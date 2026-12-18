import { gzipSync, gunzipSync } from 'node:zlib';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { exportPackage } from './export.service.js';
import { restoreWithSafety, type RestoreOptions } from './restore.service.js';
import { CONTENT_KINDS, type KindCounts, type LoomworkPackage, type ImportReport, type VerifyReport, type BackupLevel } from './package.types.js';
import { verifyPackage } from './manifest.js';
import { holdsOf } from './complete.js';

export interface BackupSummary {
  id: string;
  label: string | null;
  includes_media: boolean;
  size: number;
  counts: KindCounts;
  created_at: string;
  /** `safety`: made automatically before a Replace restore, and removed when it expires */
  kind: 'manual' | 'safety';
  expires_at: string | null;
  /** content, media, history, schedules, settings, integrations. Empty for backups made before spec 064. */
  holds: string[];
  last_verified_at: string | null;
  last_verified_ok: boolean | null;
  /** Has sections encrypted with a backup password. The password is not stored anywhere. */
  encrypted: boolean;
  /** The hint the person wrote for that password */
  hint: string | null;
}

const summary = (b: { id: string; label: string | null; includesMedia: boolean; size: number; counts: unknown; createdAt: Date; kind: string; expiresAt: Date | null; holds: string[]; lastVerifiedAt: Date | null; lastVerifiedOk: boolean | null; encrypted: boolean; hint: string | null }): BackupSummary => ({
  id: b.id,
  label: b.label,
  includes_media: b.includesMedia,
  size: b.size,
  counts: b.counts as KindCounts,
  created_at: b.createdAt.toISOString(),
  kind: b.kind === 'safety' ? 'safety' : 'manual',
  expires_at: b.expiresAt?.toISOString() ?? null,
  holds: b.holds ?? [],
  last_verified_at: b.lastVerifiedAt?.toISOString() ?? null,
  last_verified_ok: b.lastVerifiedOk,
  encrypted: b.encrypted === true,
  hint: b.hint ?? null,
});

const summarySelect = { id: true, label: true, includesMedia: true, size: true, counts: true, createdAt: true, kind: true, expiresAt: true, holds: true, lastVerifiedAt: true, lastVerifiedOk: true, encrypted: true, hint: true } as const;

/**
 * Store a complete package of the environment as a backup (spec 064): content, version history, schedules,
 * settings and integrations, never a secret.
 */
export async function createBackup(
  organizationId: string,
  options: {
    label?: string | undefined;
    includeMedia?: boolean | undefined;
    kind?: 'manual' | 'safety';
    expiresAt?: Date;
    /** Spec 064 §6: what the backup holds beside content. The two upper levels need `password`. */
    level?: BackupLevel | undefined;
    /** Used once to encrypt, never stored */
    password?: string | undefined;
    hint?: string | null | undefined;
    cost?: { n?: number } | undefined;
  }
): Promise<BackupSummary> {
  const pkg = await exportPackage(organizationId, {
    includeMedia: options.includeMedia ? 'inline' : 'reference',
    complete: true,
    level: options.level,
    password: options.password,
    hint: options.hint,
    cost: options.cost,
  });
  const raw = Buffer.from(JSON.stringify(pkg));
  const counts = Object.fromEntries(CONTENT_KINDS.map((k) => [k, pkg[k].length])) as KindCounts;
  const backup = await prisma.contentBackup.create({
    data: {
      organizationId,
      label: options.label ?? null,
      includesMedia: options.includeMedia === true,
      size: raw.length,
      counts,
      data: gzipSync(raw),
      kind: options.kind ?? 'manual',
      holds: holdsOf(pkg),
      encrypted: !!pkg.manifest?.encryption,
      hint: pkg.manifest?.encryption?.hint ?? null,
      ...(options.expiresAt && { expiresAt: options.expiresAt }),
    },
    select: summarySelect,
  });
  return summary(backup);
}

export async function listBackups(organizationId: string): Promise<BackupSummary[]> {
  // Safety backups are kept for a few days only. Backups a person made never expire.
  await prisma.contentBackup.deleteMany({ where: { organizationId, expiresAt: { lt: new Date() } } });
  const rows = await prisma.contentBackup.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    select: summarySelect,
  });
  return rows.map(summary);
}

async function findBackup(organizationId: string, id: string) {
  const backup = await prisma.contentBackup.findFirst({ where: { id, organizationId } });
  if (!backup) throw ApiError.notFound('Backup', id);
  return backup;
}

export async function getBackupPackage(organizationId: string, id: string): Promise<LoomworkPackage> {
  const backup = await findBackup(organizationId, id);
  return JSON.parse(gunzipSync(backup.data).toString('utf8')) as LoomworkPackage;
}

/** Check a stored backup against its checksums and remember the result, so the list can show it. */
export async function verifyBackup(organizationId: string, id: string): Promise<VerifyReport> {
  const report = verifyPackage(await getBackupPackage(organizationId, id));
  await prisma.contentBackup.updateMany({ where: { id, organizationId }, data: { lastVerifiedAt: new Date(), lastVerifiedOk: report.ok } });
  return report;
}

/** Restore a backup. Defaults to replace mode: the environment returns to the backup's state. */
export async function restoreBackup(organizationId: string, id: string, options: RestoreOptions): Promise<ImportReport> {
  const backup = await findBackup(organizationId, id);
  const pkg = JSON.parse(gunzipSync(backup.data).toString('utf8')) as LoomworkPackage;
  return restoreWithSafety(organizationId, pkg, { ...options, mode: options.mode ?? (options.items ? undefined : 'replace') }, backup.label || `the backup of ${backup.createdAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`);
}

export async function deleteBackup(organizationId: string, id: string): Promise<void> {
  await findBackup(organizationId, id);
  await prisma.contentBackup.delete({ where: { id } });
}
