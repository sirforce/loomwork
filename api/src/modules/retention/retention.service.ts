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
import { prisma } from '../../shared/database/client.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';
import { fileAnswers, removeUploadsNow, uploadsInUse } from '../forms/upload-sweep.js';

const days = z.number().int().min(1).max(3650).nullable();
export const retentionSchema = z.object({
  form_submissions_days: days.default(null),
  test_orders_days: days.default(null),
  /** Spec 082: the files of responses older than this are deleted; the responses stay, their answers say "expired". */
  form_uploads_days: days.default(null),
});
export type Retention = z.infer<typeof retentionSchema>;

const DAY = 86_400_000;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function retentionOf(settings: unknown): Retention {
  const raw = isObj(settings) && isObj(settings.retention) ? settings.retention : {};
  const parsed = retentionSchema.safeParse(raw);
  return parsed.success ? parsed.data : { form_submissions_days: null, test_orders_days: null, form_uploads_days: null };
}

export async function readRetention(organizationId: string): Promise<Retention> {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } });
  return retentionOf(org.settings);
}

/** Set the retention, keeping every other setting. */
export async function setRetention(organizationId: string, given: z.input<typeof retentionSchema>): Promise<Retention> {
  const retention = retentionSchema.parse(given);
  return prisma.$transaction(async (tx) => {
    const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } });
    const settings = isObj(org.settings) ? org.settings : {};
    await tx.organization.update({
      where: { id: organizationId },
      data: { settings: { ...settings, retention } },
    });
    return retention;
  });
}

type Upload = { formId: string; id: string; name: string };
/** The uploads among a response's or a draft's answers. */
const uploadsOf = (formId: string | null, answers: unknown): Upload[] => (formId ? fileAnswers(answers).filter((f) => f.live).map((f) => ({ formId, id: f.id, name: f.name })) : []);

export interface PruneResult {
  organizations: Array<{ organizationId: string; submissions: number; orders: number; files: number }>;
}

export async function pruneRetention(opts: { now?: Date; organizationId?: string } = {}): Promise<PruneResult> {
  const now = opts.now ?? new Date();
  const orgs = await prisma.organization.findMany({
    where: { ...(opts.organizationId && { id: opts.organizationId }) },
    select: { id: true, settings: true },
  });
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
      // Spec 082: the files go with what held them, then and there. A draft's file can also be the answer of a
      // response that stays (one that was sent back to its respondent), so what is still in use is read again
      // after the rows are gone. Whatever cannot be removed now is the sweep's.
      const candidates: Upload[] = old.flatMap((s) => uploadsOf(s.formId, s.answers));
      const ids = old.map((s) => s.id);
      const staleDrafts = { form: { organizationId: org.id }, OR: [...(ids.length ? [{ submissionId: { in: ids } }] : []), { submissionId: null, createdAt: { lt: cutoff } }] };
      for (const d of await prisma.formDraft.findMany({ where: staleDrafts, select: { formId: true, answers: true } })) candidates.push(...uploadsOf(d.formId, d.answers));
      if (old.length) {
        await prisma.$transaction([
          prisma.formDraft.deleteMany({ where: { submissionId: { in: ids } } }),
          prisma.formSubmission.deleteMany({ where: { id: { in: ids } } }), // events cascade
        ]);
        submissions = old.length;
      }
      // Partial entries never submitted
      await prisma.formDraft.deleteMany({ where: { form: { organizationId: org.id }, submissionId: null, createdAt: { lt: cutoff } } });
      if (candidates.length) {
        try {
          const use = await uploadsInUse(org.id, [...new Set(candidates.map((c) => c.formId))]);
          const unused = [...new Map(candidates.filter((c) => !use.byForm.get(c.formId)?.has(c.id)).map((c) => [c.id, c])).values()];
          files = await removeUploadsNow(org.id, unused);
        } catch {
          // The entries are deleted; their files are left to the sweep
        }
      }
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
