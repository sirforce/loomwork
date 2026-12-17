import { Queue } from 'bullmq';
import { getRedisConnection, mediaJobOptions, QUEUE_NAMES } from '../queue.config.js';
import type { MediaJobData, MediaJobResult } from './media.types.js';

let mediaQueue: Queue<MediaJobData, MediaJobResult> | null = null;

/**
 * Get or create the media queue
 */
export function getMediaQueue(): Queue<MediaJobData, MediaJobResult> {
  if (mediaQueue) {
    return mediaQueue;
  }

  mediaQueue = new Queue<MediaJobData, MediaJobResult>(QUEUE_NAMES.MEDIA, {
    connection: getRedisConnection(),
    defaultJobOptions: mediaJobOptions,
  });

  return mediaQueue;
}

/**
 * Close the media queue
 */
export async function closeMediaQueue(): Promise<void> {
  if (mediaQueue) {
    await mediaQueue.close();
    mediaQueue = null;
  }
}

/**
 * Add a media job to the queue
 */
export async function addMediaJob(
  jobName: string,
  data: MediaJobData
): Promise<string> {
  const queue = getMediaQueue();
  const job = await queue.add(jobName, data);
  return job.id || '';
}
