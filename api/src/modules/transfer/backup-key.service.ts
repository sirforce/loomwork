/**
 * The backup key of an environment (spec 064 §8): the public half of a key pair derived from a backup password.
 * Nightly backups encrypt personal data and secrets to it. Nothing stored here can decrypt: restoring those
 * sections needs the password again.
 */
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { deriveBackupKey, type BackupKey } from './package-crypto.js';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A stored value as a backup key, or null when it is not one. */
export function backupKeyOf(value: unknown): BackupKey | null {
  if (!isObj(value)) return null;
  const { public_key, salt, n, r, p, hint, fingerprint, set_at } = value;
  if (typeof public_key !== 'string' || typeof salt !== 'string' || typeof fingerprint !== 'string') return null;
  const raw = Buffer.from(public_key, 'base64');
  if (raw.length !== 32 || createHash('sha256').update(raw).digest('hex').slice(0, 16) !== fingerprint) return null;
  if (!Number.isInteger(n) || (n as number) < 2 ** 14 || (n as number) > 2 ** 20 || r !== 8 || p !== 1) return null;
  if (Buffer.from(salt, 'base64').length !== 16) return null;
  return {
    public_key, salt, n: n as number, r: 8, p: 1, hint: typeof hint === 'string' && hint ? hint.slice(0, 200) : null, fingerprint,
    set_at: typeof set_at === 'string' ? set_at : new Date().toISOString(),
  };
}

/** What may be shown of a key: which one it is, its hint and when it was set. */
export const backupKeyInfo = (key: BackupKey | null) => (key ? { hint: key.hint, fingerprint: key.fingerprint, set_at: key.set_at } : null);

/** Set the backup password: derive the key pair, keep the public half, drop the rest. */
export async function setBackupPassword(organizationId: string, password: string, hint?: string | null, cost?: { n?: number }): Promise<BackupKey> {
  const key = deriveBackupKey(password, hint, cost);
  await prisma.organization.update({ where: { id: organizationId }, data: { backupKey: key as unknown as Prisma.InputJsonValue } });
  return key;
}

/** Give an environment a key that was derived elsewhere (the tenant's other environments share one password). */
export async function setBackupKey(organizationId: string, value: unknown): Promise<BackupKey> {
  const key = backupKeyOf(value);
  if (!key) throw ApiError.validationError({ key: ['Not a valid backup key'] });
  await prisma.organization.update({ where: { id: organizationId }, data: { backupKey: key as unknown as Prisma.InputJsonValue } });
  return key;
}

/** Remove the key: nightly backups made from now on hold no personal data and no secrets. */
export async function clearBackupKey(organizationId: string): Promise<void> {
  // Prisma needs DbNull to store SQL NULL in a Json column
  await prisma.$executeRaw`UPDATE "Organization" SET "backupKey" = NULL WHERE id = ${organizationId}`;
}
