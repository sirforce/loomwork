import { Worker, UnrecoverableError, type Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { runShareCardsJob } from '../../modules/share-cards/request.js';
import { OrganizationMismatchError, type ReconcileResult } from '../../modules/share-cards/reconcile.js';
import type { ShareCardsJobData } from './share-cards.queue.js';

let worker: Worker<ShareCardsJobData, ReconcileResult> | null = null;

export async function processShareCards(job: Pick<Job<ShareCardsJobData>, 'data'>): Promise<ReconcileResult> {
  try {
    return await runShareCardsJob(job.data);
  } catch (error) {
    // Another organization's item: refuse for good, no retry
    if (error instanceof OrganizationMismatchError) throw new UnrecoverableError(error.message);
    throw error;
  }
}

export function createShareCardsWorker(): Worker<ShareCardsJobData, ReconcileResult> {
  if (worker) return worker;
  // One at a time: drawing is CPU work, and runs for one organization then never overlap in this process
  worker = new Worker<ShareCardsJobData, ReconcileResult>(QUEUE_NAMES.SHARE_CARDS, processShareCards, { connection: getRedisConnection(), concurrency: 1 });
  worker.on('completed', (_job, result) => {
    if (result?.drawn || result?.removed) console.log(`Share cards: drew ${result.drawn}, removed ${result.removed}, skipped ${result.skipped}`);
  });
  worker.on('failed', (_job, err) => console.error(`Share cards failed: ${err.message}`));
  return worker;
}

export async function closeShareCardsWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
