import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock bullmq
vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () { return {
    add: vi.fn().mockResolvedValue({ id: 'test-dlq-job-id' }),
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
  QUEUE_NAMES: {
    CONTENT: 'content',
    MEDIA: 'media',
    WEBHOOKS: 'webhooks',
    SEARCH: 'search',
    DEAD_LETTER: 'dead-letter',
  },
}));

import {
  getDeadLetterQueue,
  closeDeadLetterQueue,
  addToDeadLetter,
} from '../../../src/jobs/dead-letter/dead-letter.queue.js';

describe('Dead Letter Queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await closeDeadLetterQueue();
  });

  describe('getDeadLetterQueue', () => {
    it('returns a queue instance', () => {
      const queue = getDeadLetterQueue();
      expect(queue).toBeDefined();
    });

    it('returns the same instance on subsequent calls', () => {
      const queue1 = getDeadLetterQueue();
      const queue2 = getDeadLetterQueue();
      expect(queue1).toBe(queue2);
    });
  });

  describe('addToDeadLetter', () => {
    it('adds a failed job to the dead letter queue', async () => {
      const jobId = await addToDeadLetter(
        'content',
        'original-job-123',
        'create',
        { type: 'page', organizationId: 'org-1' },
        'Connection refused',
        3,
        'org-1'
      );

      expect(jobId).toBe('test-dlq-job-id');
    });
  });
});
