/**
 * The share-cards queue (spec 070). A request is a job whose id names the organization (and item) and a
 * ten-second window, delayed to the end of that window: BullMQ ignores a second add with the same id, so a storm
 * of saves is one job per organization per window, and a change that lands while a job runs gets the next one.
 */
import { Queue, type JobsOptions } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';

export interface ShareCardsJobData {
  organizationId: string;
  item?: { kind: 'page' | 'post' | 'collection_item'; id: string };
  force?: boolean;
}

export const SHARE_CARDS_WINDOW_MS = 10_000;

const options: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { count: 200 },
  removeOnFail: { count: 500 },
};

let queue: Queue<ShareCardsJobData> | null = null;

export function getShareCardsQueue(): Queue<ShareCardsJobData> {
  if (!queue) queue = new Queue<ShareCardsJobData>(QUEUE_NAMES.SHARE_CARDS, { connection: getRedisConnection(), defaultJobOptions: options });
  return queue;
}

export async function closeShareCardsQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}

/** The job id and delay for a request made at `now`. Ids hold no colon (BullMQ refuses those). */
export function shareCardsJob(data: ShareCardsJobData, now = Date.now()): { id: string; delay: number } {
  const window = Math.floor(now / SHARE_CARDS_WINDOW_MS);
  const scope = data.item ? `${data.item.kind}.${data.item.id}` : 'all';
  return {
    id: `${data.organizationId}.${scope}.${data.force ? 'force' : 'sync'}.${window}`,
    delay: (window + 1) * SHARE_CARDS_WINDOW_MS - now,
  };
}

/** Add a request, giving up after `timeoutMs` (an unreachable Redis would otherwise wait forever). */
export async function addShareCardsJob(data: ShareCardsJobData, timeoutMs = 3000, now = Date.now()): Promise<boolean> {
  const { id, delay } = shareCardsJob(data, now);
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      getShareCardsQueue().add('reconcile', data, { jobId: id, delay }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('queue timeout')), timeoutMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
