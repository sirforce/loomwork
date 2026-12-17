import { Queue } from 'bullmq';
import { getRedisConnection, scheduleJobOptions, QUEUE_NAMES } from '../queue.config.js';
import type { ScheduleProcessingJobData, ScheduleProcessingJobResult } from './scheduling.types.js';

let schedulingQueue: Queue<ScheduleProcessingJobData, ScheduleProcessingJobResult> | null = null;

/**
 * Get or create the scheduling queue
 */
export function getSchedulingQueue(): Queue<ScheduleProcessingJobData, ScheduleProcessingJobResult> {
  if (schedulingQueue) {
    return schedulingQueue;
  }

  schedulingQueue = new Queue<ScheduleProcessingJobData, ScheduleProcessingJobResult>(
    QUEUE_NAMES.SCHEDULING,
    {
      connection: getRedisConnection(),
      defaultJobOptions: scheduleJobOptions,
    }
  );

  return schedulingQueue;
}

/**
 * Close the scheduling queue
 */
export async function closeSchedulingQueue(): Promise<void> {
  if (schedulingQueue) {
    await schedulingQueue.close();
    schedulingQueue = null;
  }
}

/**
 * Schedule the recurring schedule processing job
 * Runs every minute
 */
export async function startScheduleProcessing(): Promise<void> {
  const queue = getSchedulingQueue();

  // Remove any existing repeatable job
  const repeatableJobs = await queue.getRepeatableJobs();
  for (const job of repeatableJobs) {
    if (job.name === 'process-schedules') {
      await queue.removeRepeatableByKey(job.key);
    }
  }

  // Add the recurring job to process schedules every minute
  await queue.add(
    'process-schedules',
    {},
    {
      repeat: {
        pattern: '* * * * *', // Every minute
      },
    }
  );
}

/**
 * Trigger an immediate schedule processing
 */
export async function triggerScheduleProcessing(): Promise<string> {
  const queue = getSchedulingQueue();
  const job = await queue.add('manual-process', {});
  return job.id || '';
}
