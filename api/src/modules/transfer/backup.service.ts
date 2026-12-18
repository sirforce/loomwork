import { gzipSync, gunzipSync } from 'node:zlib';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { exportPackage } from './export.service.js';
import { importPackage, type ImportOptions } from './import.service.js';
import { CONTENT_KINDS, type KindCounts, type LoomworkPackage, type ImportReport } from './package.types.js';

export interface BackupSummary {
  id: string;
  label: string | null;
  includes_media: boolean;
  size: number;
  counts: KindCounts;
  created_at: string;
}

const summary = (b: { id: string; label: string | null; includesMedia: boolean; size: number; counts: unknown; createdAt: Date }): BackupSummary => ({
  id: b.id,
  label: b.label,
  includes_media: b.includesMedia,
  size: b.size,
  counts: b.counts as KindCounts,
  created_at: b.createdAt.toISOString(),
});

const summarySelect = { id: true, label: true, includesMedia: true, size: true, counts: true, createdAt: true } as const;

/** Store a full package of the organization's content as a backup. */
export async function createBackup(
  organizationId: string,
  options: { label?: string | undefined; includeMedia?: boolean | undefined }
): Promise<BackupSummary> {
  const pkg = await exportPackage(organizationId, { includeMedia: options.includeMedia ? 'inline' : 'reference' });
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
    },
    select: summarySelect,
  });
  return summary(backup);
}

export async function listBackups(organizationId: string): Promise<BackupSummary[]> {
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

/** Restore a backup. Defaults to replace mode: the environment returns to the backup's state. */
export async function restoreBackup(organizationId: string, id: string, options: ImportOptions): Promise<ImportReport> {
  const pkg = await getBackupPackage(organizationId, id);
  return importPackage(organizationId, pkg, { mode: options.mode ?? 'replace', dryRun: options.dryRun, allowDamaged: options.allowDamaged });
}

export async function deleteBackup(organizationId: string, id: string): Promise<void> {
  await findBackup(organizationId, id);
  await prisma.contentBackup.delete({ where: { id } });
}
