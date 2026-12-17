import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock bullmq
vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () { return {
    add: vi.fn().mockResolvedValue({ id: 'test-media-job-id' }),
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
  mediaJobOptions: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 2000 },
  },
  QUEUE_NAMES: {
    CONTENT: 'content',
    MEDIA: 'media',
    WEBHOOKS: 'webhooks',
    SEARCH: 'search',
    DEAD_LETTER: 'dead-letter',
  },
}));

import { getMediaQueue, closeMediaQueue, addMediaJob } from '../../../src/jobs/media/media.queue.js';
import type { MediaUploadJob } from '../../../src/jobs/media/media.types.js';

describe('Media Queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await closeMediaQueue();
  });

  describe('getMediaQueue', () => {
    it('returns a queue instance', () => {
      const queue = getMediaQueue();
      expect(queue).toBeDefined();
    });

    it('returns the same instance on subsequent calls', () => {
      const queue1 = getMediaQueue();
      const queue2 = getMediaQueue();
      expect(queue1).toBe(queue2);
    });
  });

  describe('addMediaJob', () => {
    it('adds an upload job to the queue', async () => {
      const jobData: MediaUploadJob = {
        action: 'upload',
        organizationId: 'org-1',
        requestId: 'req-1',
        data: {
          fileName: 'test.jpg',
          mimeType: 'image/jpeg',
          fileSize: 1024,
          sourceUrl: 'https://example.com/image.jpg',
        },
      };

      const jobId = await addMediaJob('upload', jobData);
      expect(jobId).toBe('test-media-job-id');
    });
  });
});
