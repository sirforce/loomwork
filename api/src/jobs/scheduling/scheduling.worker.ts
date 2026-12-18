import { Worker, Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { schedulingService } from '../../modules/scheduling/scheduling.service.js';
import type { ScheduleProcessingJobData, ScheduleProcessingJobResult } from './scheduling.types.js';

let schedulingWorker: Worker<ScheduleProcessingJobData, ScheduleProcessingJobResult> | null = null;

/**
 * Process schedule job
 */
async function processScheduleJob(
  _job: Job<ScheduleProcessingJobData>
): Promise<ScheduleProcessingJobResult> {
  const result = await schedulingService.processPendingSchedules();

  return result;
}

/**
 * Start the scheduling worker
 */
export function startSchedulingWorker(): Worker<
  ScheduleProcessingJobData,
  ScheduleProcessingJobResult
> {
  if (schedulingWorker) {
    return schedulingWorker;
  }

  schedulingWorker = new Worker<ScheduleProcessingJobData, ScheduleProcessingJobResult>(
    QUEUE_NAMES.SCHEDULING,
    processScheduleJob,
    {
      connection: getRedisConnection(),
      concurrency: 1, // Only one schedule processing at a time
    }
  );

  schedulingWorker.on('completed', (job, result) => {
    if (result.processed > 0) {
      console.log(
        `Schedule processing job ${job.id} completed: ${result.processed} schedules processed, ${result.published} published, ${result.unpublished} unpublished, ${result.failed} failed`
      );
    }
  });

  schedulingWorker.on('failed', (job, error) => {
    console.error(`Schedule processing job ${job?.id} failed:`, error);
  });

  return schedulingWorker;
}

/**
 * Stop the scheduling worker
 */
export async function stopSchedulingWorker(): Promise<void> {
  if (schedulingWorker) {
    await schedulingWorker.close();
    schedulingWorker = null;
  }
}
