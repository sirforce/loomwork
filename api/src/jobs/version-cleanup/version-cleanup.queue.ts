import { Queue } from 'bullmq';
import { getRedisConnection, versionCleanupJobOptions, QUEUE_NAMES } from '../queue.config.js';
import type { VersionCleanupJobData, VersionCleanupJobResult } from './version-cleanup.types.js';

let versionCleanupQueue: Queue<VersionCleanupJobData, VersionCleanupJobResult> | null = null;

/**
 * Get or create the version cleanup queue
 */
export function getVersionCleanupQueue(): Queue<VersionCleanupJobData, VersionCleanupJobResult> {
  if (versionCleanupQueue) {
    return versionCleanupQueue;
  }

  versionCleanupQueue = new Queue<VersionCleanupJobData, VersionCleanupJobResult>(
    QUEUE_NAMES.VERSION_CLEANUP,
    {
      connection: getRedisConnection(),
      defaultJobOptions: versionCleanupJobOptions,
    }
  );

  return versionCleanupQueue;
}

/**
 * Close the version cleanup queue
 */
export async function closeVersionCleanupQueue(): Promise<void> {
  if (versionCleanupQueue) {
    await versionCleanupQueue.close();
    versionCleanupQueue = null;
  }
}

/**
 * Schedule the daily version cleanup job
 * Runs at 3:00 AM UTC every day
 */
export async function scheduleVersionCleanup(): Promise<void> {
  const queue = getVersionCleanupQueue();

  // Remove any existing repeatable job
  const repeatableJobs = await queue.getRepeatableJobs();
  for (const job of repeatableJobs) {
    if (job.name === 'daily-cleanup') {
      await queue.removeRepeatableByKey(job.key);
    }
  }

  // Add the daily cleanup job
  await queue.add(
    'daily-cleanup',
    {},
    {
      repeat: {
        pattern: '0 3 * * *', // Every day at 3:00 AM
      },
    }
  );
}

/**
 * Trigger an immediate version cleanup
 */
export async function triggerVersionCleanup(
  organizationId?: string
): Promise<string> {
  const queue = getVersionCleanupQueue();
  const job = await queue.add('manual-cleanup', { organizationId });
  return job.id || '';
}
