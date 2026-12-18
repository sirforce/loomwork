import { Worker, Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { prisma } from '../../shared/database/client.js';
import { generateWebhookHeaders } from '../../modules/webhooks/signature.js';
import { WebhooksService } from '../../modules/webhooks/webhooks.service.js';
import type { WebhookJobData, WebhookJobResult } from './webhook.queue.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';
import { outboundRequest, OutboundRequestError } from '../../shared/net/index.js';

/** Spec 056: a delivery that ends up failing (no retries left) is audited. */
function auditFailedDelivery(
  webhook: { id: string; organizationId: string; name?: string | null },
  event: string,
  status: number | null,
  attempts: number,
  error: string | null
): void {
  recordAuditEvent({
    organizationId: webhook.organizationId,
    actorType: 'system',
    actorLabel: 'webhooks',
    action: 'webhook.delivery.failed',
    outcome: 'failure',
    resourceType: 'webhook',
    resourceId: webhook.id,
    resourceName: webhook.name ?? null,
    metadata: { event, status, attempts, error },
  });
}

const DELIVERY_TIMEOUT_MS = 30000; // 30 seconds

let webhookWorker: Worker<WebhookJobData, WebhookJobResult> | null = null;

/**
 * Process webhook delivery
 */
async function processWebhookJob(job: Job<WebhookJobData>): Promise<WebhookJobResult> {
  const { webhookId, event, payload, isTest } = job.data;
  const webhooksService = new WebhooksService();

  // Get webhook details
  const webhook = await prisma.webhook.findUnique({
    where: { id: webhookId },
  });

  if (!webhook) {
    // Webhook was deleted, skip
    return { skipped: true, reason: 'Webhook not found' };
  }

  if (!webhook.isActive && !isTest) {
    // Webhook is inactive, skip (unless it's a test)
    return { skipped: true, reason: 'Webhook inactive' };
  }

  const payloadString = JSON.stringify(payload);
  const headers = generateWebhookHeaders(payloadString, event, webhook.secret, `${job.id ?? 'job'}`);

  const startTime = Date.now();
  let statusCode: number | null = null;
  let error: string | null = null;

  try {
    const response = await outboundRequest(webhook.url, {
      method: 'POST',
      headers,
      body: payloadString,
      timeoutMs: DELIVERY_TIMEOUT_MS,
      // Delivery does not need the body; keep a tiny cap so a huge response cannot fill memory
      maxResponseBytes: 0,
      onOversize: 'truncate',
      maxRedirects: 0,
    });

    statusCode = response.status;

    // 2xx is success - continue to recording
    if (response.status >= 200 && response.status < 300) {
      // Success case handled after try block
    } else if (response.status >= 400 && response.status < 500) {
      // 4xx client errors - don't retry (same messages as before: no response body)
      error = `Client error: ${response.status}`;
      await webhooksService.recordDelivery(
        webhookId,
        event,
        payload,
        statusCode,
        job.attemptsMade + 1,
        error,
        false
      );
      auditFailedDelivery(webhook, event, statusCode, job.attemptsMade + 1, error);
      return { statusCode, error, delivered: false, noRetry: true };
    } else {
      // 5xx server errors - retry
      error = `Server error: ${response.status}`;
      throw new Error(error);
    }
  } catch (err) {
    if (err instanceof OutboundRequestError && (err.code === 'BLOCKED' || err.code === 'INVALID_URL')) {
      // Blocked destinations fail this delivery without retrying (clear history entry, no worker crash)
      error = 'Destination not allowed';
      await webhooksService.recordDelivery(webhookId, event, payload, null, job.attemptsMade + 1, error, false);
      auditFailedDelivery(webhook, event, null, job.attemptsMade + 1, error);
      return { statusCode: null, error, delivered: false, noRetry: true };
    }
    if (err instanceof OutboundRequestError) {
      error = err.code === 'TIMEOUT' ? 'Connection timeout' : err.message;
    } else if (err instanceof Error) {
      if (err.name === 'AbortError') error = 'Connection timeout';
      else if (!error) error = err.message;
    } else {
      error = 'Unknown error';
    }

    // Record failed delivery
    await webhooksService.recordDelivery(
      webhookId,
      event,
      payload,
      statusCode,
      job.attemptsMade + 1,
      error,
      false
    );

    if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
      auditFailedDelivery(webhook, event, statusCode, job.attemptsMade + 1, error);
    }

    // Throw to trigger retry
    throw new Error(error ?? 'Unknown error');
  }

  const responseTime = Date.now() - startTime;

  // Record successful delivery
  await webhooksService.recordDelivery(
    webhookId,
    event,
    payload,
    statusCode,
    job.attemptsMade + 1,
    null,
    true
  );

  return {
    statusCode,
    responseTime,
    delivered: true,
  };
}

/**
 * Create and start the webhook worker
 */
export function createWebhookWorker(): Worker<WebhookJobData, WebhookJobResult> {
  if (webhookWorker) {
    return webhookWorker;
  }

  webhookWorker = new Worker<WebhookJobData, WebhookJobResult>(
    QUEUE_NAMES.WEBHOOKS,
    processWebhookJob,
    {
      connection: getRedisConnection(),
      concurrency: 10, // Process up to 10 webhooks concurrently
    }
  );

  webhookWorker.on('completed', (job, result) => {
    if (result?.delivered) {
      console.log(`Webhook ${job.data.webhookId} delivered successfully`);
    } else if (result?.skipped) {
      console.log(`Webhook ${job.data.webhookId} skipped: ${result.reason}`);
    }
  });

  webhookWorker.on('failed', (job, err) => {
    console.error(`Webhook ${job?.data.webhookId} failed: ${err.message}`);
  });

  return webhookWorker;
}

/**
 * Close the webhook worker
 */
export async function closeWebhookWorker(): Promise<void> {
  if (webhookWorker) {
    await webhookWorker.close();
    webhookWorker = null;
  }
}
