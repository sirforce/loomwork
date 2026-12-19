/** Form processing worker (spec 053). */
import { Worker, type Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import type { FormsJobData } from './forms.queue.js';

let worker: Worker<FormsJobData> | null = null;

async function process(job: Job<FormsJobData>): Promise<unknown> {
  // Imported lazily so the worker module stays light to load
  const runner = await import('../../modules/forms/runner.js');
  const d = job.data;
  // A job with `from` continues a delay: only when the response still waits there (it may have been rerun since)
  if (d.kind === 'run') return d.from !== undefined ? runner.resumeDelayNow(d.submissionId, d.from) : runner.runPipelineNow(d.submissionId);
  if (d.kind === 'retry-step') return runner.retryStepNow(d.submissionId, d.step, d.attempt);
  return runner.sweepPipelines(new Date());
}

export function createFormsWorker(): Worker<FormsJobData> {
  if (worker) return worker;
  worker = new Worker<FormsJobData>(QUEUE_NAMES.FORMS, process, { connection: getRedisConnection(), concurrency: 5 });
  return worker;
}

export async function closeFormsWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
