import { Queue } from 'bullmq';
import { getRedisConnection, webhookJobOptions, QUEUE_NAMES } from '../queue.config.js';
import type { WebhookPayload, WebhookEventString } from '../../modules/webhooks/webhooks.types.js';

/**
 * Webhook job data structure
 */
export interface WebhookJobData {
  webhookId: string;
  event: WebhookEventString;
  payload: WebhookPayload;
  isTest: boolean;
}

/**
 * Webhook job result
 */
export interface WebhookJobResult {
  statusCode?: number | null;
  responseTime?: number;
  delivered?: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  noRetry?: boolean;
}

let webhookQueue: Queue<WebhookJobData, WebhookJobResult> | null = null;

/**
 * Get or create the webhook queue
 */
export function getWebhookQueue(): Queue<WebhookJobData, WebhookJobResult> {
  if (webhookQueue) {
    return webhookQueue;
  }

  webhookQueue = new Queue<WebhookJobData, WebhookJobResult>(QUEUE_NAMES.WEBHOOKS, {
    connection: getRedisConnection(),
    defaultJobOptions: webhookJobOptions,
  });

  return webhookQueue;
}

/**
 * Close the webhook queue
 */
export async function closeWebhookQueue(): Promise<void> {
  if (webhookQueue) {
    await webhookQueue.close();
    webhookQueue = null;
  }
}

/**
 * Add a webhook job to the queue
 */
export async function addWebhookJob(
  jobName: string,
  data: WebhookJobData
): Promise<string> {
  const queue = getWebhookQueue();
  const job = await queue.add(jobName, data);
  return job.id || '';
}
