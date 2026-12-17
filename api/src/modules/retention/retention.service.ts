/**
 * Personal data retention per environment (spec 058 §3): `settings.retention`
 * with `form_submissions_days` and `test_orders_days` (null keeps everything).
 * The showcase sets 7 days on its demo tenants; a daily worker job prunes.
 *
 * Pruned: form submissions older than the limit, with their timeline events,
 * save-and-continue drafts and uploaded files; test-mode orders older than the
 * limit, with their events. Live orders are never pruned here.
 */
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { getStorageDriver } from '../../shared/storage/index.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';

const days = z.number().int().min(1).max(3650).nullable();
export const retentionSchema = z.object({
  form_submissions_days: days.default(null),
  test_orders_days: days.default(null),
});
export type Retention = z.infer<typeof retentionSchema>;

const DAY = 86_400_000;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function retentionOf(settings: unknown): Retention {
  const raw = isObj(settings) && isObj(settings.retention) ? settings.retention : {};
  const parsed = retentionSchema.safeParse(raw);
  return parsed.success ? parsed.data : { form_submissions_days: null, test_orders_days: null };
}

export async function readRetention(organizationId: string): Promise<Retention> {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } });
  return retentionOf(org.settings);
}

/** Set the retention, keeping every other setting. */
export async function setRetention(organizationId: string, retention: Retention): Promise<Retention> {
  return prisma.$transaction(async (tx) => {
    const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } });
    const settings = isObj(org.settings) ? org.settings : {};
    await tx.organization.update({
      where: { id: organizationId },
      data: { settings: { ...settings, retention } as Prisma.InputJsonValue },
    });
    return retention;
  });
}

/** Storage keys of uploaded files in a submission's answers. */
function fileKeys(organizationId: string, formId: string | null, answers: unknown): string[] {
  if (!formId || !isObj(answers)) return [];
  const keys: string[] = [];
  for (const value of Object.values(answers)) {
    for (const v of Array.isArray(value) ? value : [value]) {
      if (isObj(v) && typeof v.id === 'string' && /^[0-9a-f-]{36}$/.test(v.id) && typeof v.name === 'string' && !v.name.includes('/')) {
        keys.push(`${organizationId}/form-uploads/${formId}/${v.id}/${v.name}`);
      }
    }
  }
  return keys;
}

export interface PruneResult {
  organizations: Array<{ organizationId: string; submissions: number; orders: number; files: number }>;
}

export async function pruneRetention(opts: { now?: Date; organizationId?: string } = {}): Promise<PruneResult> {
  const now = opts.now ?? new Date();
  const orgs = await prisma.organization.findMany({
    where: { ...(opts.organizationId && { id: opts.organizationId }) },
    select: { id: true, settings: true },
  });
  const driver = getStorageDriver();
  const result: PruneResult = { organizations: [] };

  for (const org of orgs) {
    const retention = retentionOf(org.settings);
    let submissions = 0;
    let orders = 0;
    let files = 0;

    if (retention.form_submissions_days) {
      const cutoff = new Date(now.getTime() - retention.form_submissions_days * DAY);
      const old = await prisma.formSubmission.findMany({
        where: { organizationId: org.id, createdAt: { lt: cutoff } },
        select: { id: true, formId: true, answers: true },
      });
      if (old.length) {
        const ids = old.map((s) => s.id);
        await prisma.$transaction([
          prisma.formDraft.deleteMany({ where: { submissionId: { in: ids } } }),
          prisma.formSubmission.deleteMany({ where: { id: { in: ids } } }), // events cascade
        ]);
        submissions = old.length;
        for (const key of old.flatMap((s) => fileKeys(org.id, s.formId, s.answers))) {
          try {
            await driver?.delete(key);
            if (driver) files++;
          } catch {
            // Already gone or storage unavailable: the entry itself is deleted
          }
        }
      }
      // Partial entries never submitted
      await prisma.formDraft.deleteMany({ where: { form: { organizationId: org.id }, submissionId: null, createdAt: { lt: cutoff } } });
    }

    if (retention.test_orders_days) {
      const cutoff = new Date(now.getTime() - retention.test_orders_days * DAY);
      const deleted = await prisma.order.deleteMany({ where: { organizationId: org.id, testMode: true, createdAt: { lt: cutoff } } });
      orders = deleted.count;
    }

    if (submissions || orders) {
      result.organizations.push({ organizationId: org.id, submissions, orders, files });
      recordAuditEvent({
        organizationId: org.id,
        actorType: 'system',
        actorLabel: 'retention',
        action: 'retention.pruned',
        outcome: 'success',
        metadata: { submissions, orders, files, ...retention },
      });
    }
  }
  return result;
}
