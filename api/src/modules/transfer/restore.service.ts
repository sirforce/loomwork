/**
 * The careful way to import a package (spec 064 §7.1), shared by the import route, stored backups and nightly
 * backups.
 */
import { importPackage, type ImportOptions } from './import.service.js';
import { createBackup, type BackupSummary } from './backup.service.js';
import { PACKAGE_FORMAT, type ImportReport, type LoomworkPackage } from './package.types.js';
import { verifyPackage } from './manifest.js';

/** How long the backup made before a Replace restore is kept (spec 064 §7.1). */
export const SAFETY_BACKUP_DAYS = 7;

function willBeAccepted(pkg: LoomworkPackage, allowDamaged: boolean): boolean {
  if (!pkg || typeof pkg !== 'object' || pkg.format !== PACKAGE_FORMAT) return false;
  try {
    return allowDamaged ? !!pkg.manifest || Number(pkg.version) === 1 : verifyPackage(pkg).ok;
  } catch {
    return false;
  }
}

export interface RestoreOptions extends ImportOptions {
  /** Spec 064 §7.1: back the target up before a Replace restore. On unless set to false. */
  safetyBackup?: boolean | undefined;
}

/**
 * Import a package the careful way (spec 064 §7.1): a Replace restore that is not a preview first backs the
 * target up, kept for seven days, so a mistaken restore can be reversed. The package is checked before that, so
 * a damaged package leaves no safety backup behind.
 */
export async function restoreWithSafety(organizationId: string, pkg: LoomworkPackage, options: RestoreOptions, what: string): Promise<ImportReport> {
  const mode = options.mode ?? 'merge';
  const wanted = mode === 'replace' && options.dryRun !== true && options.safetyBackup !== false;
  let safety: BackupSummary | null = null;
  // A package that will be refused (damaged, or not a package at all) leaves no safety backup behind
  if (wanted && willBeAccepted(pkg, options.allowDamaged === true)) {
    safety = await createBackup(organizationId, {
      label: `Before restore of ${what}`.slice(0, 200),
      includeMedia: true,
      kind: 'safety',
      expiresAt: new Date(Date.now() + SAFETY_BACKUP_DAYS * 86_400_000),
    });
  }
  const report = await importPackage(organizationId, pkg, { mode: options.mode, dryRun: options.dryRun, allowDamaged: options.allowDamaged, replaceText: options.replaceText });
  if (safety) report.safety_backup = { id: safety.id, label: safety.label!, expires_at: safety.expires_at! };
  return report;
}
