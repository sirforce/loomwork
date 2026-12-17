/**
 * The per-tenant audit retention setting (spec 056): preview, update, sync.
 */
import { prisma } from '@/lib/db';
import { isProvisioningEnabled, previewAuditRetention, setAuditRetention } from '@/lib/cms-provisioning';
import { isAuditRetention, isShorterRetention, retentionCutoff, type AuditRetention } from './retention';

export interface RetentionPreview {
  retention: string;
  cutoff: string | null;
  /** Admin audit entries of the tenant that the next prune would delete */
  admin: number;
  /** API audit events per environment; count null when the API could not be asked */
  api: Array<{ environmentId: string; name: string; count: number | null }>;
  total: number;
}

export async function previewRetention(tenantId: string, retention: AuditRetention, now: Date = new Date()): Promise<RetentionPreview> {
  const cutoff = retentionCutoff(retention, now);
  if (!cutoff) return { retention, cutoff: null, admin: 0, api: [], total: 0 };

  const [admin, environments] = await Promise.all([
    prisma.auditLog.count({ where: { tenantId, timestamp: { lt: cutoff } } }),
    prisma.environment.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  const api = isProvisioningEnabled()
    ? await Promise.all(
        environments.map(async (env) => ({
          environmentId: env.id,
          name: env.name,
          count: await previewAuditRetention(env.id, retention).catch(() => null),
        }))
      )
    : [];
  const total = admin + api.reduce((sum, e) => sum + (e.count ?? 0), 0);
  return { retention, cutoff: cutoff.toISOString(), admin, api, total };
}

export interface RetentionActor {
  userId: string;
  email?: string | null;
  isSuperAdmin: boolean;
}

export type UpdateRetentionResult =
  | { ok: true; retention: AuditRetention; previous: string; synced: string[]; failed: string[] }
  | { ok: false; status: number; error: string };

/** Owners and super admins only. Shortening needs the tenant name typed. */
export async function updateTenantRetention(input: {
  tenantId: string;
  retention: unknown;
  confirmName?: string | undefined;
  actor: RetentionActor;
}): Promise<UpdateRetentionResult> {
  const { tenantId, retention, confirmName, actor } = input;
  if (!isAuditRetention(retention)) return { ok: false, status: 400, error: 'Unknown retention period' };

  if (!actor.isSuperAdmin) {
    const membership = await prisma.tenantMember.findFirst({ where: { tenantId, userId: actor.userId }, select: { role: true } });
    if (membership?.role !== 'OWNER') {
      return { ok: false, status: 403, error: 'Only owners and super admins can change audit retention' };
    }
  }

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true, auditRetention: true } });
  if (!tenant) return { ok: false, status: 404, error: 'Tenant not found' };

  if (isShorterRetention(tenant.auditRetention, retention) && confirmName?.trim() !== tenant.name) {
    return { ok: false, status: 400, error: 'Type the tenant name to confirm: shorter retention permanently deletes older entries' };
  }

  await prisma.tenant.update({ where: { id: tenantId }, data: { auditRetention: retention } });

  const synced: string[] = [];
  const failed: string[] = [];
  if (isProvisioningEnabled()) {
    const environments = await prisma.environment.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } });
    for (const env of environments) {
      try {
        await setAuditRetention(env.id, retention, actor.email ?? undefined);
        synced.push(env.id);
      } catch (error) {
        console.error(`[audit] failed to sync retention to environment ${env.id}:`, error instanceof Error ? error.message : error);
        failed.push(env.id);
      }
    }
  }

  return { ok: true, retention, previous: tenant.auditRetention, synced, failed };
}
