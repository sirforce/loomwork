import { Worker, Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import type { DeadLetterJobData, DeadLetterJobResult } from './dead-letter.types.js';

let deadLetterWorker: Worker<DeadLetterJobData, DeadLetterJobResult> | null = null;

/**
 * Process dead letter jobs
 * This is mainly for logging and alerting purposes
 */
async function processDeadLetterJob(job: Job<DeadLetterJobData>): Promise<DeadLetterJobResult> {
  const { originalQueue, originalJobId, originalJobName, failedReason, attemptsMade, organizationId } = job.data;

  // Log the failed job
  console.error(`Dead letter job received`, {
    originalQueue,
    originalJobId,
    originalJobName,
    failedReason,
    attemptsMade,
    organizationId,
    deadLetterJobId: job.id,
  });

  // In a real implementation, you might:
  // 1. Send alerts to monitoring systems (PagerDuty, Slack, etc.)
  // 2. Store in a database for analysis
  // 3. Send email notifications to admins
  // 4. Attempt automatic recovery for certain job types

  // For now, just mark as logged
  return { processed: true, action: 'logged' };
}

/**
 * Create the dead letter worker
 */
export function createDeadLetterWorker(): Worker<DeadLetterJobData, DeadLetterJobResult> {
  if (deadLetterWorker) {
    return deadLetterWorker;
  }

  deadLetterWorker = new Worker<DeadLetterJobData, DeadLetterJobResult>(
    QUEUE_NAMES.DEAD_LETTER,
    processDeadLetterJob,
    {
      connection: getRedisConnection(),
      concurrency: 1, // Process one at a time
    }
  );

  deadLetterWorker.on('completed', (job) => {
    console.log(`Dead letter job processed: ${job.id}`);
  });

  deadLetterWorker.on('failed', (job, err) => {
    console.error(`Dead letter job failed: ${job?.id}`, err.message);
  });

  return deadLetterWorker;
}

/**
 * Close the dead letter worker
 */
export async function closeDeadLetterWorker(): Promise<void> {
  if (deadLetterWorker) {
    await deadLetterWorker.close();
    deadLetterWorker = null;
  }
}
