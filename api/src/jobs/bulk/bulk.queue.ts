import { Queue } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import type { BulkOperationJobData, BulkOperationJobResult } from './bulk.types.js';

let bulkQueue: Queue<BulkOperationJobData, BulkOperationJobResult> | null = null;

/**
 * Get or create the bulk operations queue
 */
export function getBulkQueue(): Queue<BulkOperationJobData, BulkOperationJobResult> {
  if (bulkQueue) {
    return bulkQueue;
  }

  bulkQueue = new Queue<BulkOperationJobData, BulkOperationJobResult>(
    QUEUE_NAMES.BULK_OPERATIONS,
    {
      connection: getRedisConnection(),
      defaultJobOptions: {
        // A retry carries on with the items still pending (BulkService.run)
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 50 },
      },
    }
  );

  return bulkQueue;
}

/**
 * Close the bulk operations queue
 */
export async function closeBulkQueue(): Promise<void> {
  if (bulkQueue) {
    await bulkQueue.close();
    bulkQueue = null;
  }
}

/**
 * Add a bulk operation to the queue
 */
export async function queueBulkOperation(bulkOperationId: string): Promise<string> {
  const queue = getBulkQueue();
  // One job per operation, however often it is queued
  const job = await queue.add('process-bulk', { bulkOperationId }, { jobId: `bulk-${bulkOperationId}` });
  return job.id || '';
}
