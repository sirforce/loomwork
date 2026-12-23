/**
 * Every background worker the worker process runs, with its recurring schedule.
 * `src/jobs/worker.ts` starts them all; a test checks the list (spec 058 §8b:
 * scheduling and version cleanup were once never started).
 */
import { closeContentImportQueue, closeContentImportWorker, createContentImportWorker, scheduleImportPurge } from './content-import/index.js';
import type { Worker } from 'bullmq';
import { createContentWorker, closeContentWorker } from './content/content.worker.js';
import { createSearchWorker, closeSearchWorker } from './search/search.worker.js';
import { createMediaWorker, closeMediaWorker } from './media/media.worker.js';
import { createWebhookWorker, closeWebhookWorker } from './webhooks/webhook.worker.js';
import { createDeadLetterWorker, closeDeadLetterWorker } from './dead-letter/dead-letter.worker.js';
import { createFormsWorker, closeFormsWorker } from './forms/forms.worker.js';
import { startFormsSweep } from './forms/forms.queue.js';
import { createAuditPruneWorker, closeAuditPruneWorker, scheduleAuditPrune, closeAuditPruneQueue } from './audit-prune/index.js';
import { startSchedulingWorker, stopSchedulingWorker, startScheduleProcessing, closeSchedulingQueue } from './scheduling/index.js';
import { startVersionCleanupWorker, stopVersionCleanupWorker, scheduleVersionCleanup, closeVersionCleanupQueue } from './version-cleanup/index.js';
import { createRetentionPruneWorker, closeRetentionPruneWorker, scheduleRetentionPrune, closeRetentionPruneQueue } from './retention-prune/index.js';
import { createFormUploadSweepWorker, closeFormUploadSweepWorker, scheduleFormUploadSweep, closeFormUploadSweepQueue } from './form-upload-sweep/index.js';
import { createBackupsNightlyWorker, closeBackupsNightlyWorker, scheduleBackupsNightly, closeBackupsNightlyQueue } from './backups-nightly/index.js';
import { startBulkWorker, stopBulkWorker, closeBulkQueue } from './bulk/index.js';
import { createShareCardsWorker, closeShareCardsWorker, closeShareCardsQueue } from './share-cards/index.js';
import { QUEUE_NAMES, type QueueName } from './queue.config.js';

export interface WorkerEntry {
  name: string;
  description?: string;
  /** Jobs on this queue go to the dead letter queue after their last retry */
  deadLetterQueue?: QueueName;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  start: () => Worker<any, any> | void;
  /** (Re)schedule recurring jobs; safe on every start */
  schedule?: () => Promise<void>;
  close: () => Promise<void>;
}

export function workerRegistry(): WorkerEntry[] {
  return [
    { name: 'content', description: 'concurrency 5', deadLetterQueue: QUEUE_NAMES.CONTENT, start: createContentWorker, close: closeContentWorker },
    { name: 'search', description: 'concurrency 10', deadLetterQueue: QUEUE_NAMES.SEARCH, start: createSearchWorker, close: closeSearchWorker },
    { name: 'media', description: 'concurrency 3', deadLetterQueue: QUEUE_NAMES.MEDIA, start: createMediaWorker, close: closeMediaWorker },
    { name: 'webhooks', description: 'concurrency 10', deadLetterQueue: QUEUE_NAMES.WEBHOOKS, start: createWebhookWorker, close: closeWebhookWorker },
    { name: 'dead-letter', description: 'concurrency 1', start: createDeadLetterWorker, close: closeDeadLetterWorker },
    {
      name: 'bulk',
      description: 'bulk operations on content, concurrency 3 (spec 051)',
      deadLetterQueue: QUEUE_NAMES.BULK_OPERATIONS,
      start: startBulkWorker,
      close: async () => {
        await stopBulkWorker();
        await closeBulkQueue();
      },
    },
    {
      name: 'forms',
      description: 'pipeline runs, retries, delays, review reminders',
      deadLetterQueue: QUEUE_NAMES.FORMS,
      start: createFormsWorker,
      schedule: startFormsSweep,
      close: closeFormsWorker,
    },
    {
      name: 'share-cards',
      description: 'draws share images for items without one, concurrency 1 (spec 070)',
      deadLetterQueue: QUEUE_NAMES.SHARE_CARDS,
      start: createShareCardsWorker,
      close: async () => {
        await closeShareCardsWorker();
        await closeShareCardsQueue();
      },
    },
    {
      name: 'audit-prune',
      description: 'daily, 03:30 UTC (spec 056)',
      start: createAuditPruneWorker,
      schedule: scheduleAuditPrune,
      close: async () => {
        await closeAuditPruneWorker();
        await closeAuditPruneQueue();
      },
    },
    {
      name: 'content-import',
      description: 'imports from a blog export file, one at a time; daily clean-up of old imports at 04:20 UTC (spec 074)',
      deadLetterQueue: QUEUE_NAMES.CONTENT_IMPORT,
      start: createContentImportWorker,
      schedule: scheduleImportPurge,
      close: async () => {
        await closeContentImportWorker();
        await closeContentImportQueue();
      },
    },
    {
      name: 'retention-prune',
      description: 'daily, 04:00 UTC: form submissions and test orders past settings.retention (spec 058)',
      start: createRetentionPruneWorker,
      schedule: scheduleRetentionPrune,
      close: async () => {
        await closeRetentionPruneWorker();
        await closeRetentionPruneQueue();
      },
    },
    {
      name: 'form-upload-sweep',
      description: 'daily, 04:40 UTC (FORM_UPLOAD_SWEEP_SCHEDULE): form uploads nothing uses, expired files, records against storage (spec 082)',
      start: createFormUploadSweepWorker,
      schedule: scheduleFormUploadSweep,
      close: async () => {
        await closeFormUploadSweepWorker();
        await closeFormUploadSweepQueue();
      },
    },
    {
      name: 'backups-nightly',
      description: 'nightly, 02:30 UTC, to the private backup bucket when BACKUP_S3_* is set (spec 058 §5)',
      start: createBackupsNightlyWorker,
      schedule: scheduleBackupsNightly,
      close: async () => {
        await closeBackupsNightlyWorker();
        await closeBackupsNightlyQueue();
      },
    },
    {
      name: 'scheduling',
      description: 'publishes and unpublishes scheduled content, every minute (spec 014)',
      start: startSchedulingWorker,
      schedule: startScheduleProcessing,
      close: async () => {
        await stopSchedulingWorker();
        await closeSchedulingQueue();
      },
    },
    {
      name: 'version-cleanup',
      description: 'daily, 03:00 UTC (spec 013)',
      start: startVersionCleanupWorker,
      schedule: scheduleVersionCleanup,
      close: async () => {
        await stopVersionCleanupWorker();
        await closeVersionCleanupQueue();
      },
    },
  ];
}

export interface StartedWorkers {
  started: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  workers: Array<{ entry: WorkerEntry; worker: Worker<any, any> | void }>;
}

/** Start every worker, then schedule its recurring jobs. A failed schedule is reported, not fatal. */
export async function startWorkers(
  entries: WorkerEntry[] = workerRegistry(),
  onError: (message: string, error?: unknown) => void = (m, e) => console.error(m, e)
): Promise<StartedWorkers> {
  const workers = entries.map((entry) => ({ entry, worker: entry.start() }));
  for (const entry of entries) {
    if (!entry.schedule) continue;
    try {
      await entry.schedule();
    } catch (error) {
      onError(`Failed to schedule the ${entry.name} jobs`, error);
    }
  }
  return { started: entries.map((e) => e.name), workers };
}

export async function stopWorkers(entries: WorkerEntry[] = workerRegistry()): Promise<void> {
  await Promise.all(entries.map((e) => e.close()));
}
