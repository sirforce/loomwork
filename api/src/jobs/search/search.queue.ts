import { Queue } from 'bullmq';
import { getRedisConnection, searchJobOptions, QUEUE_NAMES } from '../queue.config.js';
import type { SearchJobData, SearchJobResult } from './search.types.js';

let searchQueue: Queue<SearchJobData, SearchJobResult> | null = null;

/**
 * Get or create the search queue
 */
export function getSearchQueue(): Queue<SearchJobData, SearchJobResult> {
  if (searchQueue) {
    return searchQueue;
  }

  searchQueue = new Queue<SearchJobData, SearchJobResult>(QUEUE_NAMES.SEARCH, {
    connection: getRedisConnection(),
    defaultJobOptions: searchJobOptions,
  });

  return searchQueue;
}

/**
 * Close the search queue
 */
export async function closeSearchQueue(): Promise<void> {
  if (searchQueue) {
    await searchQueue.close();
    searchQueue = null;
  }
}

/**
 * Add a search index job to the queue
 */
export async function addSearchJob(
  jobName: string,
  data: SearchJobData
): Promise<string> {
  const queue = getSearchQueue();
  const job = await queue.add(jobName, data);
  return job.id || '';
}
