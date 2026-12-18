/**
 * Bull Board Queue Monitoring
 *
 * Provides a web UI for monitoring job queues at /admin/queues
 */

import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { FastifyAdapter } from '@bull-board/fastify';
import type { FastifyInstance } from 'fastify';

import { getContentQueue } from './content/content.queue.js';
import { getSearchQueue } from './search/search.queue.js';
import { getMediaQueue } from './media/media.queue.js';
import { getWebhookQueue } from './webhooks/webhook.queue.js';
import { getDeadLetterQueue } from './dead-letter/dead-letter.queue.js';

/**
 * Register Bull Board monitoring UI with Fastify.
 *
 * Not mounted by the API by default: the board has no authentication.
 * Call this only behind a reverse proxy that requires auth, or do not call it.
 */
export async function registerQueueMonitoring(
  app: FastifyInstance,
  basePath = '/admin/queues'
): Promise<void> {
  const serverAdapter = new FastifyAdapter();
  serverAdapter.setBasePath(basePath);

  createBullBoard({
    queues: [
      new BullMQAdapter(getContentQueue()),
      new BullMQAdapter(getSearchQueue()),
      new BullMQAdapter(getMediaQueue()),
      new BullMQAdapter(getWebhookQueue()),
      new BullMQAdapter(getDeadLetterQueue()),
    ],
    serverAdapter,
  });

  // Register the Bull Board routes
  await app.register(serverAdapter.registerPlugin(), {
    prefix: basePath,
  });

  console.log(`Queue monitoring UI available at ${basePath}`);
}
