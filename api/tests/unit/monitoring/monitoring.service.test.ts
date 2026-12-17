import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MonitoringService, getMonitoringService } from '../../../src/modules/monitoring/monitoring.service.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    $queryRaw: vi.fn(),
  },
}));

// Mock Redis
vi.mock('../../../src/shared/redis/client.js', () => ({
  redis: {
    status: 'ready',
    ping: vi.fn(),
  },
  connectRedis: vi.fn(),
}));

import { prisma } from '../../../src/shared/database/client.js';
import { redis, connectRedis } from '../../../src/shared/redis/client.js';

describe('MonitoringService', () => {
  let service: MonitoringService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new MonitoringService();
  });

  describe('getLiveness', () => {
    it('returns ok status', () => {
      const result = service.getLiveness();

      expect(result.status).toBe('ok');
      expect(result.timestamp).toBeDefined();
      expect(new Date(result.timestamp).getTime()).not.toBeNaN();
    });

    it('returns ISO timestamp', () => {
      const result = service.getLiveness();

      // Check ISO format
      expect(result.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}Z$/);
    });
  });

  describe('getReadiness', () => {
    it('returns healthy when all checks pass', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValue([{ '?column?': 1 }]);
      vi.mocked(redis.ping).mockResolvedValue('PONG');

      const result = await service.getReadiness();

      expect(result.status).toBe('healthy');
      expect(result.checks.database.status).toBe('healthy');
      expect(result.checks.redis.status).toBe('healthy');
      expect(result.version).toBeDefined();
      expect(result.uptime_seconds).toBeGreaterThanOrEqual(0);
    });

    it('returns unhealthy when database fails', async () => {
      vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error('Connection failed'));
      vi.mocked(redis.ping).mockResolvedValue('PONG');

      const result = await service.getReadiness();

      expect(result.status).toBe('unhealthy');
      expect(result.checks.database.status).toBe('unhealthy');
      expect(result.checks.database.error).toBe('Connection failed');
      expect(result.checks.redis.status).toBe('healthy');
    });

    it('returns degraded when redis fails but database is healthy', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValue([{ '?column?': 1 }]);
      vi.mocked(redis.ping).mockRejectedValue(new Error('Redis connection failed'));

      const result = await service.getReadiness();

      expect(result.status).toBe('degraded');
      expect(result.checks.database.status).toBe('healthy');
      expect(result.checks.redis.status).toBe('unhealthy');
      expect(result.checks.redis.error).toBe('Redis connection failed');
    });

    it('returns unhealthy when both database and redis fail', async () => {
      vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error('DB down'));
      vi.mocked(redis.ping).mockRejectedValue(new Error('Redis down'));

      const result = await service.getReadiness();

      expect(result.status).toBe('unhealthy');
      expect(result.checks.database.status).toBe('unhealthy');
      expect(result.checks.redis.status).toBe('unhealthy');
    });

    it('includes latency measurements', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValue([{ '?column?': 1 }]);
      vi.mocked(redis.ping).mockResolvedValue('PONG');

      const result = await service.getReadiness();

      expect(result.checks.database.latency_ms).toBeGreaterThanOrEqual(0);
      expect(result.checks.redis.latency_ms).toBeGreaterThanOrEqual(0);
    });

    it('connects redis if not ready', async () => {
      // Override redis status for this test
      const originalStatus = (redis as any).status;
      (redis as any).status = 'wait';

      vi.mocked(prisma.$queryRaw).mockResolvedValue([{ '?column?': 1 }]);
      vi.mocked(redis.ping).mockResolvedValue('PONG');
      vi.mocked(connectRedis).mockResolvedValue();

      await service.getReadiness();

      expect(connectRedis).toHaveBeenCalled();

      // Restore
      (redis as any).status = originalStatus;
    });
  });

  describe('getMetrics', () => {
    it('returns prometheus format metrics', async () => {
      const metrics = await service.getMetrics();

      expect(typeof metrics).toBe('string');
      // Should contain some standard metrics
      expect(metrics).toContain('http_request_duration_seconds');
      expect(metrics).toContain('http_requests_total');
    });

    it('returns correct content type', () => {
      const contentType = service.getMetricsContentType();

      expect(contentType).toContain('text/plain');
    });
  });

  describe('recordHttpRequest', () => {
    it('records request metrics without error', () => {
      expect(() => {
        service.recordHttpRequest('GET', '/v2/pages/', 200, 0.05);
      }).not.toThrow();
    });

    it('handles different methods', () => {
      expect(() => {
        service.recordHttpRequest('POST', '/v2/pages/', 201, 0.1);
        service.recordHttpRequest('PUT', '/v2/pages/1/', 200, 0.08);
        service.recordHttpRequest('DELETE', '/v2/pages/1/', 204, 0.03);
      }).not.toThrow();
    });

    it('handles error status codes', () => {
      expect(() => {
        service.recordHttpRequest('GET', '/v2/pages/', 404, 0.02);
        service.recordHttpRequest('GET', '/v2/pages/', 500, 0.01);
      }).not.toThrow();
    });
  });

  describe('incrementActiveConnections and decrementActiveConnections', () => {
    it('increments and decrements without error', () => {
      expect(() => {
        service.incrementActiveConnections();
        service.incrementActiveConnections();
        service.decrementActiveConnections();
      }).not.toThrow();
    });
  });

  describe('recordDbQuery', () => {
    it('records successful query metrics', () => {
      expect(() => {
        service.recordDbQuery('SELECT', 'pages', 0.005, true);
      }).not.toThrow();
    });

    it('records failed query metrics', () => {
      expect(() => {
        service.recordDbQuery('INSERT', 'posts', 0.01, false);
      }).not.toThrow();
    });
  });

  describe('recordRedisCommand', () => {
    it('records redis command metrics', () => {
      expect(() => {
        service.recordRedisCommand('GET', 0.001);
        service.recordRedisCommand('SET', 0.002);
        service.recordRedisCommand('HGET', 0.001);
      }).not.toThrow();
    });
  });

  describe('recordJobProcessed', () => {
    it('records completed jobs', () => {
      expect(() => {
        service.recordJobProcessed('content', 'completed');
      }).not.toThrow();
    });

    it('records failed jobs', () => {
      expect(() => {
        service.recordJobProcessed('media', 'failed');
      }).not.toThrow();
    });
  });

  describe('recordJobDuration', () => {
    it('records job duration', () => {
      expect(() => {
        service.recordJobDuration('content', 'process-write', 5.5);
      }).not.toThrow();
    });
  });

  describe('setQueueDepth', () => {
    it('sets queue depth for different statuses', () => {
      expect(() => {
        service.setQueueDepth('content', 'waiting', 10);
        service.setQueueDepth('content', 'active', 2);
        service.setQueueDepth('content', 'delayed', 5);
      }).not.toThrow();
    });
  });

  describe('recordContentOperation', () => {
    it('records content operations', () => {
      expect(() => {
        service.recordContentOperation('create', 'page', 'production');
        service.recordContentOperation('update', 'post', 'staging');
        service.recordContentOperation('delete', 'collection_item', 'development');
      }).not.toThrow();
    });
  });

  describe('recordApiRequest', () => {
    it('records API requests', () => {
      expect(() => {
        service.recordApiRequest('tenant-1', 'read', '/v2/pages/');
        service.recordApiRequest('tenant-2', 'write', '/v2/posts/');
      }).not.toThrow();
    });
  });

  describe('recordWebhookDelivery', () => {
    it('records webhook deliveries', () => {
      expect(() => {
        service.recordWebhookDelivery('success');
        service.recordWebhookDelivery('failed');
        service.recordWebhookDelivery('retrying');
      }).not.toThrow();
    });
  });
});

describe('getMonitoringService', () => {
  it('returns a singleton instance', () => {
    const service1 = getMonitoringService();
    const service2 = getMonitoringService();

    expect(service1).toBe(service2);
  });

  it('returns a MonitoringService instance', () => {
    const service = getMonitoringService();

    expect(service).toBeInstanceOf(MonitoringService);
  });
});
