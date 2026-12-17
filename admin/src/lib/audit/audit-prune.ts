/**
 * Admin audit prune (spec 056): deletes AuditLog entries older than each
 * tenant's retention, and records one audit.pruned entry per tenant. Run daily
 * with `pnpm --filter admin audit:prune`. Pruned entries cannot be recovered.
 */
import { prisma } from '@/lib/db';
import { isAuditRetention, retentionCutoff } from './retention';

export interface AdminPruneResult {
  tenants: Array<{ tenantId: string; retention: string; cutoff: string; deleted: number }>;
  unscoped?: { retention: string; cutoff: string; deleted: number };
}

async function recordPruned(tenantId: string | null, retention: string, cutoff: Date, deleted: number, now: Date) {
  await prisma.auditLog.create({
    data: {
      timestamp: now,
      actorType: 'SYSTEM',
      actorId: 'audit-prune',
      action: 'audit.pruned',
      category: 'SYSTEM',
      outcome: 'SUCCESS',
      resourceType: 'audit_log',
      tenantId,
      metadata: { deleted, retention, cutoff: cutoff.toISOString() },
    },
  });
}

export async function pruneAdminAuditLogs(options: { now?: Date; tenantId?: string } = {}): Promise<AdminPruneResult> {
  const now = options.now ?? new Date();
  const tenants = await prisma.tenant.findMany({
    where: { ...(options.tenantId && { id: options.tenantId }), NOT: { auditRetention: 'forever' } },
    select: { id: true, name: true, auditRetention: true },
  });

  const result: AdminPruneResult = { tenants: [] };
  for (const tenant of tenants) {
    const cutoff = retentionCutoff(tenant.auditRetention, now);
    if (!cutoff) continue;
    const { count } = await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id, timestamp: { lt: cutoff } } });
    await recordPruned(tenant.id, tenant.auditRetention, cutoff, count, now);
    result.tenants.push({ tenantId: tenant.id, retention: tenant.auditRetention, cutoff: cutoff.toISOString(), deleted: count });
  }

  // Entries without a tenant (failed sign-ins, super admin actions) follow AUDIT_RETENTION_UNSCOPED
  const unscoped = process.env.AUDIT_RETENTION_UNSCOPED;
  if (!options.tenantId && unscoped && isAuditRetention(unscoped)) {
    const cutoff = retentionCutoff(unscoped, now);
    if (cutoff) {
      const { count } = await prisma.auditLog.deleteMany({ where: { tenantId: null, timestamp: { lt: cutoff } } });
      await recordPruned(null, unscoped, cutoff, count, now);
      result.unscoped = { retention: unscoped, cutoff: cutoff.toISOString(), deleted: count };
    }
  }
  return result;
}
