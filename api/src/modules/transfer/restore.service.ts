/**
 * The careful way to import a package (spec 064 §7.1), shared by the import route, stored backups and nightly
 * backups.
 */
import { checkedPackage, importPackage, type ImportOptions } from './import.service.js';
import { pickFromPackage } from './contents.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { createBackup, type BackupSummary } from './backup.service.js';
import { PACKAGE_FORMAT, type ImportReport, type LoomworkPackage } from './package.types.js';
import { verifyPackage } from './manifest.js';
import { checkPassword } from './package-crypto.js';

/** How long the backup made before a Replace restore is kept (spec 064 §7.1). */
export const SAFETY_BACKUP_DAYS = 7;

function willBeAccepted(pkg: LoomworkPackage, allowDamaged: boolean, password: string | undefined): boolean {
  if (!pkg || typeof pkg !== 'object' || pkg.format !== PACKAGE_FORMAT) return false;
  try {
    if (!(allowDamaged ? !!pkg.manifest || Number(pkg.version) === 1 : verifyPackage(pkg).ok)) return false;
    // A wrong password is refused by the import: no safety backup for a restore that will not happen
    return !(password && pkg.manifest?.encryption) || checkPassword(password, pkg.manifest.encryption);
  } catch {
    return false;
  }
}

export interface RestoreOptions extends ImportOptions {
  /** Spec 064 §7.1: back the target up before a Replace restore. On unless set to false. */
  safetyBackup?: boolean | undefined;
  /** Spec 064 §7.5: restore only these items (selectors from the package's contents), with what they need */
  items?: string[] | undefined;
  /** Tests only: a cheaper key derivation for the safety backup */
  cost?: { n?: number } | undefined;
}

/**
 * Import a package the careful way (spec 064 §7.1): a Replace restore that is not a preview first backs the
 * target up, kept for seven days, so a mistaken restore can be reversed. The package is checked before that, so
 * a damaged package leaves no safety backup behind.
 */
export async function restoreWithSafety(organizationId: string, original: LoomworkPackage, options: RestoreOptions, what: string): Promise<ImportReport> {
  let pkg = original;
  // Spec 064 §7.5: only the picked items, and what they need. Never a Replace: nothing else is touched.
  if (options.items !== undefined) {
    if (options.mode === 'replace') throw ApiError.validationError({ mode: ['Restoring picked items never replaces the environment. Leave the mode out, or use merge or skip_existing'] });
    pkg = pickFromPackage(checkedPackage(original, options.allowDamaged === true).pkg, options.items);
    const report = await importPackage(organizationId, pkg, { mode: options.mode ?? 'merge', dryRun: options.dryRun, checkContent: options.checkContent });
    report.picked = options.items.length;
    return report;
  }
  const mode = options.mode ?? 'merge';
  const wanted = mode === 'replace' && options.dryRun !== true && options.safetyBackup !== false;
  let safety: BackupSummary | null = null;
  // A package that will be refused (damaged, or not a package at all) leaves no safety backup behind
  if (wanted && willBeAccepted(pkg, options.allowDamaged === true, options.password)) {
    // Restoring encrypted sections replaces orders, submissions and secrets, so the safety backup has to hold
    // them too. It is encrypted with the password that was just typed: there is no other one to use.
    const withSensitive = !!options.password && !!pkg.manifest?.encryption;
    safety = await createBackup(organizationId, {
      label: `Before restore of ${what}`.slice(0, 200),
      includeMedia: true,
      kind: 'safety',
      expiresAt: new Date(Date.now() + SAFETY_BACKUP_DAYS * 86_400_000),
      ...(withSensitive && {
        level: 'everything' as const,
        password: options.password,
        hint: 'The same password as the backup that was restored',
        cost: options.cost,
      }),
    });
  }
  const report = await importPackage(organizationId, pkg, { mode: options.mode, dryRun: options.dryRun, allowDamaged: options.allowDamaged, replaceText: options.replaceText, password: options.password, optIn: options.optIn, apiBase: options.apiBase, checkContent: options.checkContent });
  if (safety) report.safety_backup = { id: safety.id, label: safety.label!, expires_at: safety.expires_at! };
  return report;
}
