import { Queue } from 'bullmq';
import { getRedisConnection, contentJobOptions, QUEUE_NAMES } from '../queue.config.js';
import type { ContentJobData, ContentJobResult } from './content.types.js';

let contentQueue: Queue<ContentJobData, ContentJobResult> | null = null;

/**
 * Get or create the content queue
 */
export function getContentQueue(): Queue<ContentJobData, ContentJobResult> {
  if (contentQueue) {
    return contentQueue;
  }

  contentQueue = new Queue<ContentJobData, ContentJobResult>(QUEUE_NAMES.CONTENT, {
    connection: getRedisConnection(),
    defaultJobOptions: contentJobOptions,
  });

  return contentQueue;
}

/**
 * Close the content queue
 */
export async function closeContentQueue(): Promise<void> {
  if (contentQueue) {
    await contentQueue.close();
    contentQueue = null;
  }
}

/**
 * Add a content job to the queue
 */
export async function addContentJob(
  jobName: string,
  data: ContentJobData
): Promise<string> {
  const queue = getContentQueue();
  const job = await queue.add(jobName, data);
  return job.id || '';
}
