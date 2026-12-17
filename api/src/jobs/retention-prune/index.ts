/**
 * Daily retention prune (spec 058 §3): deletes form submissions and test orders
 * older than each environment's `settings.retention`. Pruned data cannot be recovered.
 */
import { Queue, Worker, type Job } from 'bullmq';
import { getRedisConnection, auditPruneJobOptions, QUEUE_NAMES } from '../queue.config.js';
import { pruneRetention } from '../../modules/retention/retention.service.js';

export interface RetentionPruneJobData {
  organizationId?: string;
}
export interface RetentionPruneJobResult {
  organizations: number;
  submissions: number;
  orders: number;
}

/** Every day at 04:00 UTC */
export const RETENTION_PRUNE_SCHEDULE = '0 4 * * *';
const DAILY = 'daily-retention-prune';

let queue: Queue<RetentionPruneJobData, RetentionPruneJobResult> | null = null;
let worker: Worker<RetentionPruneJobData, RetentionPruneJobResult> | null = null;

export function getRetentionPruneQueue(): Queue<RetentionPruneJobData, RetentionPruneJobResult> {
  if (!queue) {
    queue = new Queue<RetentionPruneJobData, RetentionPruneJobResult>(QUEUE_NAMES.RETENTION_PRUNE, {
      connection: getRedisConnection(),
      defaultJobOptions: auditPruneJobOptions,
    });
  }
  return queue;
}

export async function closeRetentionPruneQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}

/** (Re)schedule the daily prune; safe to call on every worker start. */
export async function scheduleRetentionPrune(): Promise<void> {
  const q = getRetentionPruneQueue();
  for (const job of await q.getRepeatableJobs()) {
    if (job.name === DAILY) await q.removeRepeatableByKey(job.key);
  }
  await q.add(DAILY, {}, { repeat: { pattern: RETENTION_PRUNE_SCHEDULE } });
}

export async function processRetentionPrune(job: Pick<Job<RetentionPruneJobData>, 'data'>): Promise<RetentionPruneJobResult> {
  const result = await pruneRetention({ ...(job.data.organizationId && { organizationId: job.data.organizationId }) });
  return {
    organizations: result.organizations.length,
    submissions: result.organizations.reduce((n, o) => n + o.submissions, 0),
    orders: result.organizations.reduce((n, o) => n + o.orders, 0),
  };
}

export function createRetentionPruneWorker(): Worker<RetentionPruneJobData, RetentionPruneJobResult> {
  if (worker) return worker;
  worker = new Worker<RetentionPruneJobData, RetentionPruneJobResult>(QUEUE_NAMES.RETENTION_PRUNE, processRetentionPrune, {
    connection: getRedisConnection(),
    concurrency: 1,
  });
  worker.on('completed', (_job, r) => {
    if (r?.organizations) console.log(`Retention prune: ${r.submissions} submission(s), ${r.orders} test order(s) in ${r.organizations} environment(s)`);
  });
  worker.on('failed', (_job, err) => console.error(`Retention prune failed: ${err.message}`));
  return worker;
}

export async function closeRetentionPruneWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
