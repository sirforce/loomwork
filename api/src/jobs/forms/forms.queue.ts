/**
 * Form processing queue (spec 053): pipeline runs, retries of failed steps, delayed steps, and a sweep that
 * resumes due delays and sends review reminders.
 *
 * The queue is used when Valkey/Redis is available (FORMS_PIPELINE=queue, or REDIS_URL set outside tests).
 * Otherwise pipelines run inline in the API process, and the API runs the sweep on a timer.
 */
import { Queue, type JobsOptions } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';

export type FormsJobData =
  | { kind: 'run'; submissionId: string; from?: string }
  | { kind: 'retry-step'; submissionId: string; step: string; attempt: number }
  | { kind: 'sweep' };

export const STEP_RETRY_ATTEMPTS = 3;

const options: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { count: 200 },
  removeOnFail: { count: 1000 },
};

let queue: Queue<FormsJobData> | null = null;

export function getFormsQueue(): Queue<FormsJobData> {
  if (!queue) queue = new Queue<FormsJobData>(QUEUE_NAMES.FORMS, { connection: getRedisConnection(), defaultJobOptions: options });
  return queue;
}

export async function closeFormsQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}

/** 'queue' when Redis is meant to be there, else 'inline'. */
export function formsPipelineMode(env: NodeJS.ProcessEnv = process.env): 'queue' | 'inline' {
  if (env.FORMS_PIPELINE === 'queue' || env.FORMS_PIPELINE === 'inline') return env.FORMS_PIPELINE;
  if (env.NODE_ENV === 'test') return 'inline';
  return env.REDIS_URL ? 'queue' : 'inline';
}

/** Add a job, giving up after `timeoutMs` (an unreachable Redis would otherwise wait forever). */
export async function addFormsJob(name: string, data: FormsJobData, opts: JobsOptions = {}, timeoutMs = 3000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      getFormsQueue().add(name, data, opts),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('queue timeout')), timeoutMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The recurring sweep (every minute): resumes due delays and sends review reminders. */
export async function startFormsSweep(): Promise<void> {
  const q = getFormsQueue();
  for (const job of await q.getRepeatableJobs()) if (job.name === 'forms-sweep') await q.removeRepeatableByKey(job.key);
  await q.add('forms-sweep', { kind: 'sweep' }, { repeat: { pattern: '* * * * *' } });
}
