/**
 * Daily audit prune (spec 056): deletes API audit events older than each
 * organization's retention. Pruned events cannot be recovered.
 */
import { Queue } from 'bullmq';
import { getRedisConnection, auditPruneJobOptions, QUEUE_NAMES } from '../queue.config.js';

export interface AuditPruneJobData {
  /** Prune one organization only; all of them when absent */
  organizationId?: string;
}
export interface AuditPruneJobResult {
  organizations: number;
  deleted: number;
}

/** Every day at 03:30 UTC */
export const AUDIT_PRUNE_SCHEDULE = '30 3 * * *';
const DAILY = 'daily-audit-prune';

let queue: Queue<AuditPruneJobData, AuditPruneJobResult> | null = null;

export function getAuditPruneQueue(): Queue<AuditPruneJobData, AuditPruneJobResult> {
  if (!queue) {
    queue = new Queue<AuditPruneJobData, AuditPruneJobResult>(QUEUE_NAMES.AUDIT_PRUNE, {
      connection: getRedisConnection(),
      defaultJobOptions: auditPruneJobOptions,
    });
  }
  return queue;
}

export async function closeAuditPruneQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}

/** (Re)schedule the daily prune; safe to call on every worker start. */
export async function scheduleAuditPrune(): Promise<void> {
  const q = getAuditPruneQueue();
  for (const job of await q.getRepeatableJobs()) {
    if (job.name === DAILY) await q.removeRepeatableByKey(job.key);
  }
  await q.add(DAILY, {}, { repeat: { pattern: AUDIT_PRUNE_SCHEDULE } });
}

/** Run a prune now. */
export async function triggerAuditPrune(organizationId?: string): Promise<string> {
  const job = await getAuditPruneQueue().add('manual-audit-prune', { ...(organizationId && { organizationId }) });
  return job.id ?? '';
}
