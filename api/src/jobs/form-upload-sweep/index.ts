/**
 * Daily sweep of form uploads (spec 082): removes files nothing uses after the grace time, expires the files of
 * responses past `retention.form_uploads_days`, and brings the upload records and the storage back in line.
 * Removed files cannot be recovered.
 */
import { Queue, Worker, type Job } from 'bullmq';
import { getRedisConnection, auditPruneJobOptions, QUEUE_NAMES } from '../queue.config.js';
import { sweepAllFormUploads, type SweepTotals } from '../../modules/forms/upload-sweep.js';

export interface FormUploadSweepJobData {
  organizationId?: string;
}
export type FormUploadSweepJobResult = SweepTotals;

/** Every day at 04:40 UTC, after the retention prune (04:00); `FORM_UPLOAD_SWEEP_SCHEDULE` changes it. */
export const FORM_UPLOAD_SWEEP_SCHEDULE = '40 4 * * *';
const CRON = /^(\S+\s+){4}\S+$/;
export const sweepSchedule = (env: Record<string, string | undefined> = process.env): string => {
  const set = env.FORM_UPLOAD_SWEEP_SCHEDULE?.trim();
  return set && CRON.test(set) ? set : FORM_UPLOAD_SWEEP_SCHEDULE;
};
const DAILY = 'daily-form-upload-sweep';

let queue: Queue<FormUploadSweepJobData, FormUploadSweepJobResult> | null = null;
let worker: Worker<FormUploadSweepJobData, FormUploadSweepJobResult> | null = null;

export function getFormUploadSweepQueue(): Queue<FormUploadSweepJobData, FormUploadSweepJobResult> {
  if (!queue) {
    queue = new Queue<FormUploadSweepJobData, FormUploadSweepJobResult>(QUEUE_NAMES.FORM_UPLOAD_SWEEP, {
      connection: getRedisConnection(),
      defaultJobOptions: auditPruneJobOptions,
    });
  }
  return queue;
}

export async function closeFormUploadSweepQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}

/** (Re)schedule the daily sweep; safe to call on every worker start. */
export async function scheduleFormUploadSweep(): Promise<void> {
  const q = getFormUploadSweepQueue();
  for (const job of await q.getRepeatableJobs()) {
    if (job.name === DAILY) await q.removeRepeatableByKey(job.key);
  }
  await q.add(DAILY, {}, { repeat: { pattern: sweepSchedule() } });
}

export async function processFormUploadSweep(job: Pick<Job<FormUploadSweepJobData>, 'data'>): Promise<FormUploadSweepJobResult> {
  return sweepAllFormUploads({ ...(job.data.organizationId && { organizationId: job.data.organizationId }) });
}

export function createFormUploadSweepWorker(): Worker<FormUploadSweepJobData, FormUploadSweepJobResult> {
  if (worker) return worker;
  worker = new Worker<FormUploadSweepJobData, FormUploadSweepJobResult>(QUEUE_NAMES.FORM_UPLOAD_SWEEP, processFormUploadSweep, {
    connection: getRedisConnection(),
    concurrency: 1,
  });
  worker.on('completed', (_job, r) => {
    if (r && (r.removed || r.expired || r.adopted || r.marked_missing || r.failed || r.stopped_early)) {
      console.log(`Form upload sweep: ${r.removed} removed (${r.bytes} bytes), ${r.expired} expired, ${r.adopted} adopted, ${r.marked_missing} marked missing, ${r.failed} failed, ${r.stopped_early} environment(s) stopped early`);
    }
  });
  worker.on('failed', (_job, err) => console.error(`Form upload sweep failed: ${err.message}`));
  return worker;
}

export async function closeFormUploadSweepWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
