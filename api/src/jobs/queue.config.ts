import type { ConnectionOptions, JobsOptions } from 'bullmq';
import { loadEnv } from '../config/env.js';
import { redisOptionsFromUrl } from '../shared/redis/options.js';

/**
 * Get Redis connection options from environment
 */
export function getRedisConnection(): ConnectionOptions {
  return {
    ...redisOptionsFromUrl(loadEnv().REDIS_URL),
    maxRetriesPerRequest: null, // Required for BullMQ
  };
}

/**
 * Default job options for all queues
 */
export const defaultJobOptions: JobsOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 1000, // 1s, 2s, 4s
  },
  removeOnComplete: {
    count: 100, // Keep last 100 completed jobs
  },
  removeOnFail: {
    count: 1000, // Keep last 1000 failed jobs
  },
};

/**
 * Job options for content operations (high priority)
 */
export const contentJobOptions: JobsOptions = {
  ...defaultJobOptions,
  attempts: 3,
};

/**
 * Job options for media processing (more retries for external downloads)
 */
export const mediaJobOptions: JobsOptions = {
  ...defaultJobOptions,
  attempts: 5,
  backoff: {
    type: 'exponential',
    delay: 2000, // 2s, 4s, 8s, 16s, 32s
  },
};

/**
 * Job options for webhooks
 */
export const webhookJobOptions: JobsOptions = {
  attempts: 5,
  backoff: {
    type: 'exponential',
    delay: 1000, // 1s, 2s, 4s, 8s, 16s
  },
  removeOnComplete: {
    count: 1000,
  },
  removeOnFail: {
    count: 5000,
  },
};

/**
 * Job options for search indexing
 */
export const searchJobOptions: JobsOptions = {
  ...defaultJobOptions,
  attempts: 3,
};

/**
 * Job options for version cleanup (runs daily)
 */
export const versionCleanupJobOptions: JobsOptions = {
  ...defaultJobOptions,
  attempts: 2,
  removeOnComplete: {
    count: 10,
  },
  removeOnFail: {
    count: 50,
  },
};

/**
 * Job options for schedule processing (runs every minute)
 */
export const scheduleJobOptions: JobsOptions = {
  ...defaultJobOptions,
  attempts: 1, // Don't retry failed schedule processing
  removeOnComplete: {
    count: 60, // Keep last hour of jobs
  },
  removeOnFail: {
    count: 100,
  },
};

/**
 * Job options for the daily audit prune (spec 056)
 */
export const auditPruneJobOptions: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 60_000 },
  removeOnComplete: { count: 30 },
  removeOnFail: { count: 100 },
};

/**
 * Job options for the nightly backups to the private bucket (spec 058 §5).
 * No automatic retry: a run is a whole pass over every environment, and a
 * second pass would overwrite the same keys; the next night tries again.
 */
export const backupsNightlyJobOptions: JobsOptions = {
  attempts: 1,
  removeOnComplete: { count: 30 },
  removeOnFail: { count: 100 },
};

/**
 * Queue names
 */
export const QUEUE_NAMES = {
  CONTENT: 'content',
  MEDIA: 'media',
  WEBHOOKS: 'webhooks',
  SEARCH: 'search',
  DEAD_LETTER: 'dead-letter',
  VERSION_CLEANUP: 'version-cleanup',
  SCHEDULING: 'scheduling',
  BULK_OPERATIONS: 'bulk-operations',
  FORMS: 'forms',
  AUDIT_PRUNE: 'audit-prune',
  RETENTION_PRUNE: 'retention-prune', // Spec 058: demo personal data retention
  FORM_UPLOAD_SWEEP: 'form-upload-sweep', // Spec 082: files of forms that nothing uses, or that expired
  BACKUPS_NIGHTLY: 'backups-nightly',
  SHARE_CARDS: 'share-cards', // Spec 070: generated share images
  CONTENT_IMPORT: 'content-import', // Spec 074: a site imported from a blog export file
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
