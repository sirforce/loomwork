import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock bullmq
vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () { return {
    add: vi.fn().mockResolvedValue({ id: 'test-job-id' }),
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
  contentJobOptions: {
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

import { getContentQueue, closeContentQueue, addContentJob } from '../../../src/jobs/content/content.queue.js';
import type { ContentCreateJob } from '../../../src/jobs/content/content.types.js';

describe('Content Queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await closeContentQueue();
  });

  describe('getContentQueue', () => {
    it('returns a queue instance', () => {
      const queue = getContentQueue();
      expect(queue).toBeDefined();
    });

    it('returns the same instance on subsequent calls', () => {
      const queue1 = getContentQueue();
      const queue2 = getContentQueue();
      expect(queue1).toBe(queue2);
    });
  });

  describe('addContentJob', () => {
    it('adds a job to the queue', async () => {
      const jobData: ContentCreateJob = {
        type: 'page',
        action: 'create',
        organizationId: 'org-1',
        requestId: 'req-1',
        data: {
          slug: 'test-page',
          status: 'draft',
          fields: { title: 'Test Page' },
        },
      };

      const jobId = await addContentJob('create', jobData);
      expect(jobId).toBe('test-job-id');
    });
  });

  describe('closeContentQueue', () => {
    it('closes the queue', async () => {
      getContentQueue();
      await closeContentQueue();
      // Getting queue again should create a new instance
      const newQueue = getContentQueue();
      expect(newQueue).toBeDefined();
    });
  });
});
