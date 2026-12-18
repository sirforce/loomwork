/**
 * The tenant's backup password (spec 064 §8). An owner sets it once; from it the API derives a key pair and only
 * the public half is kept, on the tenant and on each of its environments. Nightly backups then hold orders, form
 * submissions and secrets too, encrypted to that key. Nothing stored can decrypt them: restoring needs the
 * password again, and a lost password cannot be recovered.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { deriveBackupKey, isProvisioningEnabled, pushBackupKey, removeBackupKey, type BackupKey } from '@/lib/cms-provisioning';

export const MIN_BACKUP_PASSWORD = 12;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface BackupKeyInfo {
  hint: string | null;
  fingerprint: string;
  set_at: string;
}

/** The key kept in the tenant's settings, if any. */
export function tenantBackupKey(settings: unknown): BackupKey | null {
  const key = isObj(settings) ? settings.backup_key : null;
  return isObj(key) && typeof key.public_key === 'string' && typeof key.fingerprint === 'string' ? (key as unknown as BackupKey) : null;
}

export const backupKeyInfo = (key: BackupKey | null): BackupKeyInfo | null => (key ? { hint: key.hint ?? null, fingerprint: key.fingerprint, set_at: key.set_at } : null);

export type BackupPasswordResult =
  | { ok: true; key: BackupKeyInfo | null; synced: string[]; failed: string[] }
  | { ok: false; status: number; error: string };

async function ownerOnly(tenantId: string, actor: { userId: string; isSuperAdmin: boolean }): Promise<BackupPasswordResult | null> {
  if (actor.isSuperAdmin) return null;
  const membership = await prisma.tenantMember.findFirst({ where: { tenantId, userId: actor.userId }, select: { role: true } });
  return membership?.role === 'OWNER' ? null : { ok: false, status: 403, error: 'Only owners and super admins can set the backup password' };
}

export async function setTenantBackupPassword(input: {
  tenantId: string;
  password: unknown;
  confirm: unknown;
  hint: unknown;
  actor: { userId: string; email?: string | null; isSuperAdmin: boolean };
}): Promise<BackupPasswordResult> {
  const { tenantId, actor } = input;
  const denied = await ownerOnly(tenantId, actor);
  if (denied) return denied;

  const password = typeof input.password === 'string' ? input.password : '';
  const hint = typeof input.hint === 'string' && input.hint.trim() ? input.hint.trim() : null;
  if (password.length < MIN_BACKUP_PASSWORD) return { ok: false, status: 400, error: `The backup password needs at least ${MIN_BACKUP_PASSWORD} characters` };
  if (input.confirm !== password) return { ok: false, status: 400, error: 'The two passwords are not the same' };
  if (hint && hint.length > 200) return { ok: false, status: 400, error: 'The hint can be at most 200 characters' };
  if (hint && hint.toLowerCase().includes(password.toLowerCase())) return { ok: false, status: 400, error: 'The hint is stored unencrypted, so it must not contain the password' };
  if (!isProvisioningEnabled()) return { ok: false, status: 409, error: 'The Admin UI is not connected to the API (PROVISIONING_SECRET), so the backup password cannot be set' };

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  if (!tenant) return { ok: false, status: 404, error: 'Tenant not found' };
  const environments = await prisma.environment.findMany({ where: { tenantId }, select: { id: true }, orderBy: { createdAt: 'asc' } });
  if (environments.length === 0) return { ok: false, status: 409, error: 'This tenant has no environments yet' };

  // The API derives the key for the first environment; the others get the same public half, never the password
  let key: BackupKey | null = null;
  const synced: string[] = [];
  const failed: string[] = [];
  for (const env of environments) {
    try {
      if (!key) key = await deriveBackupKey(env.id, password, hint, actor.email ?? undefined);
      else await pushBackupKey(env.id, key, actor.email ?? undefined);
      synced.push(env.id);
    } catch (error) {
      console.error(`[backups] failed to set the backup key on environment ${env.id}:`, error instanceof Error ? error.message : error);
      failed.push(env.id);
    }
  }
  if (!key) return { ok: false, status: 502, error: 'The API could not set the backup password. Nothing was changed.' };

  const settings = { ...(isObj(tenant.settings) ? tenant.settings : {}), backup_key: key };
  await prisma.tenant.update({ where: { id: tenantId }, data: { settings: settings as unknown as Prisma.InputJsonValue } });
  return { ok: true, key: backupKeyInfo(key), synced, failed };
}

/** Remove the key: nightly backups from now on hold no personal data and no secrets. Older ones keep needing their password. */
export async function clearTenantBackupPassword(input: { tenantId: string; actor: { userId: string; email?: string | null; isSuperAdmin: boolean } }): Promise<BackupPasswordResult> {
  const { tenantId, actor } = input;
  const denied = await ownerOnly(tenantId, actor);
  if (denied) return denied;
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  if (!tenant) return { ok: false, status: 404, error: 'Tenant not found' };

  const synced: string[] = [];
  const failed: string[] = [];
  if (isProvisioningEnabled()) {
    for (const env of await prisma.environment.findMany({ where: { tenantId }, select: { id: true } })) {
      try {
        await removeBackupKey(env.id, actor.email ?? undefined);
        synced.push(env.id);
      } catch (error) {
        console.error(`[backups] failed to remove the backup key from environment ${env.id}:`, error instanceof Error ? error.message : error);
        failed.push(env.id);
      }
    }
  }
  const { backup_key: _removed, ...rest } = isObj(tenant.settings) ? tenant.settings : {};
  await prisma.tenant.update({ where: { id: tenantId }, data: { settings: rest as Prisma.InputJsonValue } });
  return { ok: true, key: null, synced, failed };
}
