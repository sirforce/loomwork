import { Worker } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { runNightlyBackups } from '../../modules/transfer/nightly.service.js';
import type { BackupsNightlyJobData, BackupsNightlyJobResult } from './backups-nightly.queue.js';

let worker: Worker<BackupsNightlyJobData, BackupsNightlyJobResult> | null = null;

export async function processBackupsNightly(): Promise<BackupsNightlyJobResult> {
  return runNightlyBackups();
}

export function createBackupsNightlyWorker(): Worker<BackupsNightlyJobData, BackupsNightlyJobResult> {
  if (worker) return worker;
  worker = new Worker<BackupsNightlyJobData, BackupsNightlyJobResult>(QUEUE_NAMES.BACKUPS_NIGHTLY, processBackupsNightly, {
    connection: getRedisConnection(),
    concurrency: 1,
  });
  worker.on('completed', (_job, result) => {
    if (result && result.configured !== false) {
      console.log(`Nightly backups: ${result.exported} exported, ${result.failed} failed, ${result.deleted} expired deleted`);
    }
  });
  worker.on('failed', (_job, err) => console.error(`Nightly backups failed: ${err.message}`));
  return worker;
}

export async function closeBackupsNightlyWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
