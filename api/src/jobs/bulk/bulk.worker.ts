/**
 * Runs bulk operations (spec 017, wired up in spec 051). The work, and what makes it safe to retry, is in
 * BulkService.run: a retried job carries on with the items still pending.
 */
import { Worker, type Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { bulkService } from '../../modules/bulk/bulk.service.js';
import type { BulkOperationJobData, BulkOperationJobResult } from './bulk.types.js';

let bulkWorker: Worker<BulkOperationJobData, BulkOperationJobResult> | null = null;

export async function processBulkJob(job: Pick<Job<BulkOperationJobData>, 'data'>): Promise<BulkOperationJobResult> {
  return bulkService.run(job.data.bulkOperationId);
}

export function startBulkWorker(): Worker<BulkOperationJobData, BulkOperationJobResult> {
  if (bulkWorker) return bulkWorker;
  bulkWorker = new Worker<BulkOperationJobData, BulkOperationJobResult>(QUEUE_NAMES.BULK_OPERATIONS, processBulkJob, {
    connection: getRedisConnection(),
    concurrency: 3,
  });
  bulkWorker.on('completed', (job, result) => {
    console.log(`Bulk operation job ${job.id}: ${result.status}, ${result.successCount} succeeded, ${result.failureCount} failed`);
  });
  bulkWorker.on('failed', (job, error) => {
    console.error(`Bulk operation job ${job?.id} failed:`, error.message);
    // Out of attempts: the operation must not read "in progress" for ever
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) void bulkService.abandon(job.data.bulkOperationId).catch(() => {});
  });
  return bulkWorker;
}

export async function stopBulkWorker(): Promise<void> {
  if (bulkWorker) {
    await bulkWorker.close();
    bulkWorker = null;
  }
}
