import { Worker, Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { prisma } from '../../shared/database/client.js';
import { bulkService } from '../../modules/bulk/bulk.service.js';
import type { BulkOperationJobData, BulkOperationJobResult } from './bulk.types.js';
import type { BulkResultItem } from '../../modules/bulk/bulk.types.js';

let bulkWorker: Worker<BulkOperationJobData, BulkOperationJobResult> | null = null;

/**
 * Process a bulk operation job
 */
async function processBulkJob(
  job: Job<BulkOperationJobData>
): Promise<BulkOperationJobResult> {
  const { bulkOperationId } = job.data;

  const operation = await prisma.bulkOperation.findUnique({
    where: { id: bulkOperationId },
  });

  if (!operation || operation.status === 'CANCELLED') {
    return { processedItems: 0, successCount: 0, failureCount: 0 };
  }

  // Mark as in progress
  await bulkService.startBulkOperation(bulkOperationId);

  const results: BulkResultItem[] = [];
  let successCount = 0;
  let failureCount = 0;

  const params = operation.parameters as Record<string, unknown> | null;

  for (const [i, contentId] of operation.contentIds.entries()) {
    // Check for cancellation
    const isCancelled = await bulkService.isOperationCancelled(bulkOperationId);
    if (isCancelled) {
      break;
    }

    try {
      await bulkService.processItem(
        operation.organizationId,
        operation.operation,
        operation.contentType,
        contentId,
        params
      );

      results.push({ content_id: contentId, status: 'success' });
      successCount++;
    } catch (error) {
      results.push({
        content_id: contentId,
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      failureCount++;
    }

    // Update progress
    await bulkService.updateProgress(
      bulkOperationId,
      i + 1,
      successCount,
      failureCount,
      results
    );

    // Report progress to job
    await job.updateProgress(((i + 1) / operation.contentIds.length) * 100);
  }

  // Complete the operation
  await bulkService.completeBulkOperation(
    bulkOperationId,
    successCount,
    failureCount,
    results
  );

  return { processedItems: results.length, successCount, failureCount };
}

/**
 * Start the bulk operations worker
 */
export function startBulkWorker(): Worker<BulkOperationJobData, BulkOperationJobResult> {
  if (bulkWorker) {
    return bulkWorker;
  }

  bulkWorker = new Worker<BulkOperationJobData, BulkOperationJobResult>(
    QUEUE_NAMES.BULK_OPERATIONS,
    processBulkJob,
    {
      connection: getRedisConnection(),
      concurrency: 3, // Process up to 3 bulk operations concurrently
    }
  );

  bulkWorker.on('completed', (job, result) => {
    console.log(
      `Bulk operation job ${job.id} completed: ${result.processedItems} items, ` +
        `${result.successCount} success, ${result.failureCount} failures`
    );
  });

  bulkWorker.on('failed', (job, error) => {
    console.error(`Bulk operation job ${job?.id} failed:`, error);
  });

  return bulkWorker;
}

/**
 * Stop the bulk operations worker
 */
export async function stopBulkWorker(): Promise<void> {
  if (bulkWorker) {
    await bulkWorker.close();
    bulkWorker = null;
  }
}
