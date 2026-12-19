/**
 * Imports of a site from a blog export file (spec 074). The work, and what makes it safe to retry or to carry on
 * after a cancel, is in ImportsService.run: only rows still pending are worked. One import at a time per worker:
 * an import fetches files from someone else's site, and should not do so in parallel with itself.
 *
 * The same queue runs a daily clean-up: imports never started (7 days) and old reports (30 days).
 */
import { Queue, Worker, type Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { importsService } from '../../modules/blog-import/imports.service.js';

export interface ContentImportJobData {
  importId?: string;
}
export interface ContentImportJobResult {
  status: string;
  processed: number;
}

/** Every day at 04:20 UTC */
export const IMPORT_PURGE_SCHEDULE = '20 4 * * *';
const DAILY = 'daily-import-purge';

let queue: Queue<ContentImportJobData, ContentImportJobResult> | null = null;
let worker: Worker<ContentImportJobData, ContentImportJobResult> | null = null;

export function getContentImportQueue(): Queue<ContentImportJobData, ContentImportJobResult> {
  if (!queue) {
    queue = new Queue<ContentImportJobData, ContentImportJobResult>(QUEUE_NAMES.CONTENT_IMPORT, {
      connection: getRedisConnection(),
      defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: { count: 100 }, removeOnFail: { count: 50 } },
    });
  }
  return queue;
}

export async function closeContentImportQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}

/** One job per start of an import: a cancelled import that is started again gets a new one */
export async function queueContentImport(importId: string): Promise<string> {
  const job = await getContentImportQueue().add('run-import', { importId }, { jobId: `import-${importId}-${Date.now().toString(36)}` });
  return job.id ?? '';
}

/** (Re)schedule the daily clean-up; safe to call on every worker start. */
export async function scheduleImportPurge(): Promise<void> {
  const q = getContentImportQueue();
  for (const job of await q.getRepeatableJobs()) {
    if (job.name === DAILY) await q.removeRepeatableByKey(job.key);
  }
  await q.add(DAILY, {}, { repeat: { pattern: IMPORT_PURGE_SCHEDULE } });
}

export async function processContentImport(job: Pick<Job<ContentImportJobData>, 'data'>): Promise<ContentImportJobResult> {
  if (!job.data.importId) {
    const { deleted } = await importsService.purge();
    return { status: 'PURGED', processed: deleted };
  }
  const result = await importsService.run(job.data.importId);
  // Another run has this import and is alive. If it dies, nobody else would pick the import up: look again
  // once it would count as quiet.
  if (result.status === 'BUSY') await requeueLater(job.data.importId);
  return result;
}

const LOOK_AGAIN_MS = 11 * 60_000;
let requeueLater: (importId: string) => Promise<unknown> = async (importId) =>
  getContentImportQueue().add('run-import', { importId }, { jobId: `import-${importId}-again-${Date.now().toString(36)}`, delay: LOOK_AGAIN_MS });
/** Tests: capture instead of queueing */
export function setImportRequeue(fn: typeof requeueLater): void {
  requeueLater = fn;
}

export function createContentImportWorker(): Worker<ContentImportJobData, ContentImportJobResult> {
  if (worker) return worker;
  worker = new Worker<ContentImportJobData, ContentImportJobResult>(QUEUE_NAMES.CONTENT_IMPORT, processContentImport, {
    connection: getRedisConnection(),
    concurrency: 1,
    // An import can take a long time: the lock is renewed while it works
    lockDuration: 120_000,
  });
  worker.on('completed', (job, r) => console.log(`Content import job ${job.id}: ${r.status}, ${r.processed} item(s)`));
  worker.on('failed', (job, err) => {
    console.error(`Content import job ${job?.id} failed: ${err.message}`);
    // Out of attempts: the import must not read "running" for ever
    if (job?.data.importId && job.attemptsMade >= (job.opts.attempts ?? 1)) void importsService.abandon(job.data.importId).catch(() => {});
  });
  return worker;
}

export async function closeContentImportWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
