import { Queue } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import type { DeadLetterJobData, DeadLetterJobResult } from './dead-letter.types.js';

let deadLetterQueue: Queue<DeadLetterJobData, DeadLetterJobResult> | null = null;

/**
 * Get or create the dead letter queue
 */
export function getDeadLetterQueue(): Queue<DeadLetterJobData, DeadLetterJobResult> {
  if (deadLetterQueue) {
    return deadLetterQueue;
  }

  deadLetterQueue = new Queue<DeadLetterJobData, DeadLetterJobResult>(QUEUE_NAMES.DEAD_LETTER, {
    connection: getRedisConnection(),
    defaultJobOptions: {
      attempts: 1, // Don't retry dead letter jobs
      removeOnComplete: {
        age: 60 * 60 * 24 * 30, // Keep for 30 days
      },
      removeOnFail: {
        age: 60 * 60 * 24 * 30, // Keep for 30 days
      },
    },
  });

  return deadLetterQueue;
}

/**
 * Close the dead letter queue
 */
export async function closeDeadLetterQueue(): Promise<void> {
  if (deadLetterQueue) {
    await deadLetterQueue.close();
    deadLetterQueue = null;
  }
}

/**
 * Add a failed job to the dead letter queue
 */
export async function addToDeadLetter(
  originalQueue: string,
  originalJobId: string,
  originalJobName: string,
  originalData: Record<string, unknown>,
  failedReason: string,
  attemptsMade: number,
  organizationId?: string
): Promise<string> {
  const queue = getDeadLetterQueue();
  const jobData: DeadLetterJobData = {
    originalQueue,
    originalJobId,
    originalJobName,
    originalData,
    failedReason,
    failedAt: new Date().toISOString(),
    attemptsMade,
  };

  if (organizationId) {
    jobData.organizationId = organizationId;
  }

  const job = await queue.add('failed-job', jobData);
  return job.id || '';
}
