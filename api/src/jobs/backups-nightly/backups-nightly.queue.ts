/**
 * Nightly backups (spec 058 §5): every environment, as a package with media,
 * to the private backup bucket (BACKUP_S3_*). Does nothing when not configured.
 */
import { Queue } from 'bullmq';
import { getRedisConnection, backupsNightlyJobOptions, QUEUE_NAMES } from '../queue.config.js';
import type { NightlyRunResult } from '../../modules/transfer/nightly.service.js';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface BackupsNightlyJobData {}
export type BackupsNightlyJobResult = NightlyRunResult;

/** Job name, as the spec calls it */
export const BACKUPS_NIGHTLY_JOB = 'backups:nightly';
/** Every day at 02:30 UTC */
export const BACKUPS_NIGHTLY_SCHEDULE = '30 2 * * *';

let queue: Queue<BackupsNightlyJobData, BackupsNightlyJobResult> | null = null;

export function getBackupsNightlyQueue(): Queue<BackupsNightlyJobData, BackupsNightlyJobResult> {
  if (!queue) {
    queue = new Queue<BackupsNightlyJobData, BackupsNightlyJobResult>(QUEUE_NAMES.BACKUPS_NIGHTLY, {
      connection: getRedisConnection(),
      defaultJobOptions: backupsNightlyJobOptions,
    });
  }
  return queue;
}

export async function closeBackupsNightlyQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}

/** (Re)schedule the nightly run; safe to call on every worker start. */
export async function scheduleBackupsNightly(): Promise<void> {
  const q = getBackupsNightlyQueue();
  for (const job of await q.getRepeatableJobs()) {
    if (job.name === BACKUPS_NIGHTLY_JOB) await q.removeRepeatableByKey(job.key);
  }
  await q.add(BACKUPS_NIGHTLY_JOB, {}, { repeat: { pattern: BACKUPS_NIGHTLY_SCHEDULE, tz: 'UTC' } });
}

/** Run the backups now. */
export async function triggerBackupsNightly(): Promise<string> {
  const job = await getBackupsNightlyQueue().add('manual-backups-nightly', {});
  return job.id ?? '';
}
