import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the webhook queue
vi.mock('../../../src/jobs/webhooks/webhook.queue.js', () => ({
  getWebhookQueue: vi.fn(() => ({
    add: vi.fn(),
  })),
}));

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    webhook: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    webhookDelivery: {
      findMany: vi.fn(),
      create: vi.fn(),
      count: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { WebhooksService } from '../../../src/modules/webhooks/webhooks.service.js';
import { getWebhookQueue } from '../../../src/jobs/webhooks/webhook.queue.js';

describe('WebhooksService', () => {
  let service: WebhooksService;
  const orgId = 'org-1';

  beforeEach(() => {
    vi.clearAllMocks();
    service = new WebhooksService();
  });

  describe('list', () => {
    it('lists all webhooks for organization', async () => {
      const mockWebhooks = [
        {
          id: 'whk-1',
          name: 'Test Webhook',
          url: 'https://example.com/webhook',
          events: ['PAGE_PUBLISHED', 'POST_ALL'],
          secret: 'secret123',
          isActive: true,
          organizationId: orgId,
          createdAt: new Date('2024-01-15'),
          updatedAt: new Date('2024-01-15'),
          deliveries: [
            { deliveredAt: new Date('2024-01-20') },
          ],
        },
      ];

      vi.mocked(prisma.webhook.findMany).mockResolvedValue(mockWebhooks as never);

      const result = await service.list(orgId);

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('Test Webhook');
      expect(result[0].events).toContain('page.published');
      expect(result[0].events).toContain('post.all');
      expect(result[0].last_delivery_at).toBe('2024-01-20T00:00:00.000Z');
    });

    it('returns empty array when no webhooks exist', async () => {
      vi.mocked(prisma.webhook.findMany).mockResolvedValue([]);

      const result = await service.list(orgId);

      expect(result).toHaveLength(0);
    });
  });

  describe('get', () => {
    it('returns webhook by ID', async () => {
      const mockWebhook = {
        id: 'whk-1',
        name: 'Test Webhook',
        url: 'https://example.com/webhook',
        events: ['PAGE_PUBLISHED'],
        secret: 'secret123',
        isActive: true,
        organizationId: orgId,
        createdAt: new Date('2024-01-15'),
        updatedAt: new Date('2024-01-15'),
      };

      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(mockWebhook as never);

      const result = await service.get(orgId, 'whk-1');

      expect(result.id).toBe('whk-1');
      expect(result.name).toBe('Test Webhook');
    });

    it('throws NOT_FOUND when webhook does not exist', async () => {
      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(null);

      await expect(service.get(orgId, 'not-found')).rejects.toThrow('Webhook not found');
    });
  });

  describe('create', () => {
    it('creates a new webhook', async () => {
      const mockWebhook = {
        id: 'whk-new',
        name: 'New Webhook',
        url: 'https://example.com/new',
        events: ['PAGE_PUBLISHED', 'POST_PUBLISHED'],
        secret: 'mysecret',
        isActive: true,
        organizationId: orgId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.mocked(prisma.webhook.create).mockResolvedValue(mockWebhook as never);

      const result = await service.create(orgId, {
        name: 'New Webhook',
        url: 'https://example.com/new',
        events: ['page.published', 'post.published'],
        secret: 'mysecret',
      });

      expect(result.name).toBe('New Webhook');
      expect(result.is_active).toBe(true);
      expect(prisma.webhook.create).toHaveBeenCalledWith({
        data: {
          organizationId: orgId,
          name: 'New Webhook',
          url: 'https://example.com/new',
          events: ['PAGE_PUBLISHED', 'POST_PUBLISHED'],
          secret: 'mysecret',
          isActive: true,
          includeAnswers: false,
        },
      });
    });

    it('refuses non-http(s) and (in production) private destinations', async () => {
      await expect(
        service.create(orgId, { name: 'Bad', url: 'ftp://example.com/hook', events: ['page.published'] })
      ).rejects.toThrow(/http and https/i);
      expect(prisma.webhook.create).not.toHaveBeenCalled();

      const prev = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        await expect(
          service.create(orgId, { name: 'Bad', url: 'https://127.0.0.1/hook', events: ['page.published'] })
        ).rejects.toThrow(/not allowed/i);
        // Plain http is refused in production
        await expect(
          service.create(orgId, { name: 'Bad', url: 'http://example.com/hook', events: ['page.published'] })
        ).rejects.toThrow(/https is required/i);
        // WEBHOOK_ALLOWED_HOSTS is the complete list when set
        process.env.WEBHOOK_ALLOWED_HOSTS = '.sites.example';
        await expect(
          service.create(orgId, { name: 'Bad', url: 'https://elsewhere.example/hook', events: ['page.published'] })
        ).rejects.toThrow(/not allowed/i);
        expect(prisma.webhook.create).not.toHaveBeenCalled();
      } finally {
        delete process.env.WEBHOOK_ALLOWED_HOSTS;
        process.env.NODE_ENV = prev;
      }
    });
  });

  describe('update', () => {
    it('updates an existing webhook', async () => {
      const existingWebhook = {
        id: 'whk-1',
        name: 'Old Name',
        url: 'https://example.com/old',
        events: ['PAGE_PUBLISHED'],
        secret: 'oldsecret',
        isActive: true,
        organizationId: orgId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const updatedWebhook = {
        ...existingWebhook,
        name: 'New Name',
        isActive: false,
      };

      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(existingWebhook as never);
      vi.mocked(prisma.webhook.update).mockResolvedValue(updatedWebhook as never);

      const result = await service.update(orgId, 'whk-1', {
        name: 'New Name',
        is_active: false,
      });

      expect(result.name).toBe('New Name');
      expect(result.is_active).toBe(false);
    });

    it('throws NOT_FOUND when webhook does not exist', async () => {
      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(null);

      await expect(
        service.update(orgId, 'not-found', { name: 'New Name' })
      ).rejects.toThrow('Webhook not found');
    });
  });

  describe('delete', () => {
    it('deletes a webhook', async () => {
      const mockWebhook = {
        id: 'whk-1',
        organizationId: orgId,
      };

      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(mockWebhook as never);
      vi.mocked(prisma.webhook.delete).mockResolvedValue({} as never);

      await service.delete(orgId, 'whk-1');

      expect(prisma.webhook.delete).toHaveBeenCalledWith({
        where: { id: 'whk-1' },
      });
    });

    it('throws NOT_FOUND when webhook does not exist', async () => {
      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(null);

      await expect(service.delete(orgId, 'not-found')).rejects.toThrow('Webhook not found');
    });
  });

  describe('getDeliveries', () => {
    it('returns paginated delivery history', async () => {
      const mockWebhook = { id: 'whk-1', organizationId: orgId };
      const mockDeliveries = [
        {
          id: 'del-1',
          webhookId: 'whk-1',
          event: 'page.published',
          payload: { event: 'page.published', data: {} },
          statusCode: 200,
          response: null,
          attempts: 1,
          deliveredAt: new Date('2024-01-20'),
          createdAt: new Date('2024-01-20'),
        },
      ];

      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(mockWebhook as never);
      vi.mocked(prisma.webhookDelivery.findMany).mockResolvedValue(mockDeliveries as never);
      vi.mocked(prisma.webhookDelivery.count).mockResolvedValue(1);

      const result = await service.getDeliveries(orgId, 'whk-1', 1, 20);

      expect(result.meta.count).toBe(1);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].status_code).toBe(200);
    });
  });

  describe('trigger', () => {
    it('queues webhook delivery for matching webhooks', async () => {
      const mockWebhooks = [
        { id: 'whk-1', events: ['PAGE_PUBLISHED'] },
        { id: 'whk-2', events: ['PAGE_ALL'] },
      ];

      vi.mocked(prisma.webhook.findMany).mockResolvedValue(mockWebhooks as never);
      const mockQueue = { add: vi.fn() };
      vi.mocked(getWebhookQueue).mockReturnValue(mockQueue as never);

      await service.trigger(orgId, 'page.published', { slug: 'test-page' });

      expect(mockQueue.add).toHaveBeenCalledTimes(2);
      expect(mockQueue.add).toHaveBeenCalledWith('deliver', expect.objectContaining({
        webhookId: 'whk-1',
        event: 'page.published',
      }));
      expect(mockQueue.add).toHaveBeenCalledWith('deliver', expect.objectContaining({
        webhookId: 'whk-2',
        event: 'page.published',
      }));
    });

    it('does not queue when no webhooks match', async () => {
      vi.mocked(prisma.webhook.findMany).mockResolvedValue([]);
      const mockQueue = { add: vi.fn() };
      vi.mocked(getWebhookQueue).mockReturnValue(mockQueue as never);

      await service.trigger(orgId, 'page.published', { slug: 'test-page' });

      expect(mockQueue.add).not.toHaveBeenCalled();
    });
  });

  describe('test', () => {
    it('queues test delivery for existing webhook', async () => {
      const mockWebhook = { id: 'whk-1', organizationId: orgId };
      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(mockWebhook as never);
      const mockQueue = { add: vi.fn() };
      vi.mocked(getWebhookQueue).mockReturnValue(mockQueue as never);

      const result = await service.test(orgId, 'whk-1', 'page.published');

      expect(result.message).toContain('queued');
      expect(mockQueue.add).toHaveBeenCalledWith('deliver', expect.objectContaining({
        webhookId: 'whk-1',
        event: 'page.published',
        isTest: true,
      }));
    });
  });
});

describe('Webhook Signature', () => {
  it('generates valid signature', async () => {
    const { generateSignature, verifySignature } = await import(
      '../../../src/modules/webhooks/signature.js'
    );

    const payload = '{"event":"page.published"}';
    const timestamp = 1705764600;
    const secret = 'test-secret-key';

    const signature = generateSignature(payload, timestamp, secret);

    expect(signature).toMatch(/^[a-f0-9]{64}$/);
    expect(verifySignature(payload, timestamp, `sha256=${signature}`, secret)).toBe(true);
  });

  it('rejects invalid signature', async () => {
    const { verifySignature } = await import(
      '../../../src/modules/webhooks/signature.js'
    );

    const payload = '{"event":"page.published"}';
    const timestamp = 1705764600;
    const secret = 'test-secret-key';

    expect(verifySignature(payload, timestamp, 'sha256=invalid', secret)).toBe(false);
  });

  it('validates timestamp within window', async () => {
    const { isTimestampValid } = await import(
      '../../../src/modules/webhooks/signature.js'
    );

    const now = Math.floor(Date.now() / 1000);

    expect(isTimestampValid(now)).toBe(true);
    expect(isTimestampValid(now - 60)).toBe(true); // 1 minute ago
    expect(isTimestampValid(now - 299)).toBe(true); // Just under 5 minutes
    expect(isTimestampValid(now - 301)).toBe(false); // Just over 5 minutes
  });
});

describe('Webhook Types', () => {
  it('converts event strings to Prisma format', async () => {
    const { eventStringsToPrisma } = await import(
      '../../../src/modules/webhooks/webhooks.types.js'
    );

    const events = eventStringsToPrisma(['page.published', 'post.all']);

    expect(events).toContain('PAGE_PUBLISHED');
    expect(events).toContain('POST_ALL');
  });

  it('converts Prisma events to string format', async () => {
    const { prismaToEventStrings } = await import(
      '../../../src/modules/webhooks/webhooks.types.js'
    );

    const events = prismaToEventStrings(['PAGE_PUBLISHED', 'POST_ALL'] as never);

    expect(events).toContain('page.published');
    expect(events).toContain('post.all');
  });

  it('validates event strings', async () => {
    const { isValidEvent, areValidEvents } = await import(
      '../../../src/modules/webhooks/webhooks.types.js'
    );

    expect(isValidEvent('page.published')).toBe(true);
    expect(isValidEvent('invalid.event')).toBe(false);
    expect(areValidEvents(['page.published', 'post.all'])).toBe(true);
    expect(areValidEvents(['page.published', 'invalid'])).toBe(false);
  });
});
