/**
 * Job processing module exports
 */

// Queue configuration
export { getRedisConnection, QUEUE_NAMES } from './queue.config.js';
export type { QueueName } from './queue.config.js';

// Content queue
export { getContentQueue, closeContentQueue, addContentJob } from './content/content.queue.js';
export { createContentWorker, closeContentWorker } from './content/content.worker.js';
export type {
  ContentType,
  ContentAction,
  ContentJobData,
  ContentJobResult,
  ContentCreateJob,
  ContentUpdateJob,
  ContentDeleteJob,
} from './content/content.types.js';

// Search queue
export { getSearchQueue, closeSearchQueue, addSearchJob } from './search/search.queue.js';
export { createSearchWorker, closeSearchWorker } from './search/search.worker.js';
export type {
  SearchAction,
  SearchJobData,
  SearchJobResult,
  SearchIndexJob,
  SearchBulkReindexJob,
} from './search/search.types.js';

// Media queue
export { getMediaQueue, closeMediaQueue, addMediaJob } from './media/media.queue.js';
export { createMediaWorker, closeMediaWorker } from './media/media.worker.js';
export type {
  MediaAction,
  MediaJobData,
  MediaJobResult,
  MediaUploadJob,
  MediaProcessJob,
  MediaDeleteJob,
  MediaOptimizeJob,
} from './media/media.types.js';

// Webhook queue
export { getWebhookQueue, closeWebhookQueue, addWebhookJob } from './webhooks/webhook.queue.js';
export { createWebhookWorker, closeWebhookWorker } from './webhooks/webhook.worker.js';
export type { WebhookJobData, WebhookJobResult } from './webhooks/webhook.queue.js';

// Dead letter queue
export { getDeadLetterQueue, closeDeadLetterQueue, addToDeadLetter } from './dead-letter/dead-letter.queue.js';
export { createDeadLetterWorker, closeDeadLetterWorker } from './dead-letter/dead-letter.worker.js';
export type { DeadLetterJobData, DeadLetterJobResult } from './dead-letter/dead-letter.types.js';

// Monitoring
export { registerQueueMonitoring } from './monitoring.js';
