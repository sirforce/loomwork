import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock env
vi.mock('../../../src/config/env.js', () => ({
  loadEnv: vi.fn().mockReturnValue({
    REDIS_URL: 'redis://:testpassword@localhost:6379',
  }),
}));

import {
  getRedisConnection,
  defaultJobOptions,
  contentJobOptions,
  mediaJobOptions,
  webhookJobOptions,
  searchJobOptions,
  QUEUE_NAMES,
} from '../../../src/jobs/queue.config.js';

describe('Queue Configuration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getRedisConnection', () => {
    it('returns Redis connection options', () => {
      const connection = getRedisConnection();

      expect(connection.host).toBe('localhost');
      expect(connection.port).toBe(6379);
      expect(connection.password).toBe('testpassword');
      expect(connection.maxRetriesPerRequest).toBeNull();
    });
  });

  describe('QUEUE_NAMES', () => {
    it('defines all queue names', () => {
      expect(QUEUE_NAMES.CONTENT).toBe('content');
      expect(QUEUE_NAMES.MEDIA).toBe('media');
      expect(QUEUE_NAMES.WEBHOOKS).toBe('webhooks');
      expect(QUEUE_NAMES.SEARCH).toBe('search');
      expect(QUEUE_NAMES.DEAD_LETTER).toBe('dead-letter');
    });
  });

  describe('defaultJobOptions', () => {
    it('has correct default settings', () => {
      expect(defaultJobOptions.attempts).toBe(3);
      expect(defaultJobOptions.backoff).toEqual({
        type: 'exponential',
        delay: 1000,
      });
      expect(defaultJobOptions.removeOnComplete).toEqual({ count: 100 });
      expect(defaultJobOptions.removeOnFail).toEqual({ count: 1000 });
    });
  });

  describe('contentJobOptions', () => {
    it('has correct content job settings', () => {
      expect(contentJobOptions.attempts).toBe(3);
    });
  });

  describe('mediaJobOptions', () => {
    it('has more retries for external downloads', () => {
      expect(mediaJobOptions.attempts).toBe(5);
      expect(mediaJobOptions.backoff).toEqual({
        type: 'exponential',
        delay: 2000,
      });
    });
  });

  describe('webhookJobOptions', () => {
    it('has webhook-specific settings', () => {
      expect(webhookJobOptions.attempts).toBe(5);
      expect(webhookJobOptions.removeOnComplete).toEqual({ count: 1000 });
      expect(webhookJobOptions.removeOnFail).toEqual({ count: 5000 });
    });
  });

  describe('searchJobOptions', () => {
    it('has search job settings', () => {
      expect(searchJobOptions.attempts).toBe(3);
    });
  });
});
