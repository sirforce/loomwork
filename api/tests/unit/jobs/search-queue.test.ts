import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock bullmq
vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () { return {
    add: vi.fn().mockResolvedValue({ id: 'test-search-job-id' }),
    close: vi.fn().mockResolvedValue(undefined),
  }; }),
  Worker: vi.fn().mockImplementation(function () { return {
    on: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  }; }),
}));

// Mock queue config
vi.mock('../../../src/jobs/queue.config.js', () => ({
  getRedisConnection: vi.fn().mockReturnValue({
    host: 'localhost',
    port: 6379,
    maxRetriesPerRequest: null,
  }),
  searchJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
  },
  QUEUE_NAMES: {
    CONTENT: 'content',
    MEDIA: 'media',
    WEBHOOKS: 'webhooks',
    SEARCH: 'search',
    DEAD_LETTER: 'dead-letter',
  },
}));

import { getSearchQueue, closeSearchQueue, addSearchJob } from '../../../src/jobs/search/search.queue.js';
import type { SearchIndexJob } from '../../../src/jobs/search/search.types.js';

describe('Search Queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await closeSearchQueue();
  });

  describe('getSearchQueue', () => {
    it('returns a queue instance', () => {
      const queue = getSearchQueue();
      expect(queue).toBeDefined();
    });

    it('returns the same instance on subsequent calls', () => {
      const queue1 = getSearchQueue();
      const queue2 = getSearchQueue();
      expect(queue1).toBe(queue2);
    });
  });

  describe('addSearchJob', () => {
    it('adds an index job to the queue', async () => {
      const jobData: SearchIndexJob = {
        type: 'page',
        id: 'page-1',
        action: 'create',
        organizationId: 'org-1',
      };

      const jobId = await addSearchJob('index', jobData);
      expect(jobId).toBe('test-search-job-id');
    });
  });
});
