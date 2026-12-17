import { Worker, type Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { pruneAuditEvents } from '../../modules/audit/audit.service.js';
import type { AuditPruneJobData, AuditPruneJobResult } from './audit-prune.queue.js';

let worker: Worker<AuditPruneJobData, AuditPruneJobResult> | null = null;

async function processAuditPrune(job: Job<AuditPruneJobData>): Promise<AuditPruneJobResult> {
  const result = await pruneAuditEvents({ ...(job.data.organizationId && { organizationId: job.data.organizationId }) });
  return {
    organizations: result.organizations.length,
    deleted: result.organizations.reduce((sum, o) => sum + o.deleted, 0) + (result.unscoped?.deleted ?? 0),
  };
}

export function createAuditPruneWorker(): Worker<AuditPruneJobData, AuditPruneJobResult> {
  if (worker) return worker;
  worker = new Worker<AuditPruneJobData, AuditPruneJobResult>(QUEUE_NAMES.AUDIT_PRUNE, processAuditPrune, {
    connection: getRedisConnection(),
    concurrency: 1,
  });
  worker.on('completed', (_job, result) => {
    if (result?.deleted) console.log(`Audit prune: deleted ${result.deleted} event(s) across ${result.organizations} organization(s)`);
  });
  worker.on('failed', (_job, err) => console.error(`Audit prune failed: ${err.message}`));
  return worker;
}

export async function closeAuditPruneWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
