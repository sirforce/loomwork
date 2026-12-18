import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { resetEnvCache } from '../../../src/config/env.js';
import { resetConfigCache } from '../../../src/config/index.js';
import { hashPassword } from '../../../src/shared/auth/password.js';
import { generateApiToken } from '../../../src/shared/auth/token.js';

// Mock the webhook queue
vi.mock('../../../src/jobs/webhooks/webhook.queue.js', () => ({
  getWebhookQueue: vi.fn(() => ({
    add: vi.fn(),
  })),
}));

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    apiToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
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
import { resetLoginAttempts } from '../../../src/modules/admin/auth.routes.js';

describe('Webhook Routes', () => {
  let app: FastifyInstance;
  let adminToken: string;
  let passwordHash: string;

  beforeAll(async () => {
    process.env.LEGACY_ADMIN_AUTH = 'true';
    process.env.JWT_SECRET = 'test-jwt-secret-not-a-known-default-value-32c';
    resetEnvCache();
    resetConfigCache();
    passwordHash = await hashPassword('adminpassword1234');
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  async function loginAsAdmin(): Promise<string> {
    const mockUser = {
      id: 'user-1',
      email: 'admin@example.com',
      organizationId: 'org-1',
      role: 'ADMIN',
      name: 'Admin User',
      password: passwordHash,
      isActive: true,
      organization: {
        id: 'org-1',
        name: 'Test Org',
        slug: 'test-org',
      },
    };

    vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser as never);

    const loginResponse = await request(app.server)
      .post('/v2/admin/auth/login')
      .send({ email: 'admin@example.com', password: 'adminpassword1234' });

    return loginResponse.body.token || '';
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    resetLoginAttempts();
    adminToken = await loginAsAdmin();
  });

  describe('POST /v2/admin/webhooks', () => {
    it('creates a new webhook', async () => {
      const mockWebhook = {
        id: 'whk-new',
        name: 'Test Webhook',
        url: 'https://example.com/webhook',
        events: ['PAGE_PUBLISHED', 'POST_ALL'],
        secret: 'my-secure-secret-key',
        isActive: true,
        organizationId: 'org-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.mocked(prisma.webhook.create).mockResolvedValue(mockWebhook as never);

      const response = await request(app.server)
        .post('/v2/admin/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Test Webhook',
          url: 'https://example.com/webhook',
          events: ['page.published', 'post.all'],
          secret: 'my-secure-secret-key',
        })
        .expect(201);

      expect(response.body.data.name).toBe('Test Webhook');
      expect(response.body.data.events).toContain('page.published');
      expect(response.body.data.is_active).toBe(true);
    });

    it('rejects invalid events', async () => {
      const response = await request(app.server)
        .post('/v2/admin/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Test Webhook',
          url: 'https://example.com/webhook',
          events: ['invalid.event'],
        })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects unauthenticated requests', async () => {
      const response = await request(app.server)
        .post('/v2/admin/webhooks')
        .send({
          name: 'Test Webhook',
          url: 'https://example.com/webhook',
          events: ['page.published'],
        })
        .expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });
  });

  describe('GET /v2/admin/webhooks', () => {
    it('lists all webhooks', async () => {
      const mockWebhooks = [
        {
          id: 'whk-1',
          name: 'Webhook 1',
          url: 'https://example.com/webhook1',
          events: ['PAGE_PUBLISHED'],
          isActive: true,
          organizationId: 'org-1',
          createdAt: new Date(),
          updatedAt: new Date(),
          deliveries: [],
        },
      ];

      vi.mocked(prisma.webhook.findMany).mockResolvedValue(mockWebhooks as never);

      const response = await request(app.server)
        .get('/v2/admin/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].name).toBe('Webhook 1');
    });
  });

  describe('GET /v2/admin/webhooks/:id', () => {
    it('returns a single webhook', async () => {
      const mockWebhook = {
        id: 'whk-1',
        name: 'Test Webhook',
        url: 'https://example.com/webhook',
        events: ['PAGE_PUBLISHED'],
        isActive: true,
        organizationId: 'org-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(mockWebhook as never);

      const response = await request(app.server)
        .get('/v2/admin/webhooks/whk-1')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.data.id).toBe('whk-1');
      expect(response.body.data.name).toBe('Test Webhook');
    });

    it('returns 404 for non-existent webhook', async () => {
      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .get('/v2/admin/webhooks/not-found')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });

  describe('PATCH /v2/admin/webhooks/:id', () => {
    it('updates a webhook', async () => {
      const existingWebhook = {
        id: 'whk-1',
        name: 'Old Name',
        url: 'https://example.com/webhook',
        events: ['PAGE_PUBLISHED'],
        secret: null,
        isActive: true,
        organizationId: 'org-1',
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

      const response = await request(app.server)
        .patch('/v2/admin/webhooks/whk-1')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'New Name',
          is_active: false,
        })
        .expect(200);

      expect(response.body.data.name).toBe('New Name');
      expect(response.body.data.is_active).toBe(false);
    });
  });

  describe('DELETE /v2/admin/webhooks/:id', () => {
    it('deletes a webhook', async () => {
      const mockWebhook = {
        id: 'whk-1',
        organizationId: 'org-1',
      };

      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(mockWebhook as never);
      vi.mocked(prisma.webhook.delete).mockResolvedValue({} as never);

      await request(app.server)
        .delete('/v2/admin/webhooks/whk-1')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      expect(prisma.webhook.delete).toHaveBeenCalled();
    });
  });

  describe('GET /v2/admin/webhooks/:id/deliveries', () => {
    it('returns delivery history', async () => {
      const mockWebhook = { id: 'whk-1', organizationId: 'org-1' };
      const mockDeliveries = [
        {
          id: 'del-1',
          webhookId: 'whk-1',
          event: 'page.published',
          payload: {},
          statusCode: 200,
          response: null,
          attempts: 1,
          deliveredAt: new Date(),
          createdAt: new Date(),
        },
      ];

      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(mockWebhook as never);
      vi.mocked(prisma.webhookDelivery.findMany).mockResolvedValue(mockDeliveries as never);
      vi.mocked(prisma.webhookDelivery.count).mockResolvedValue(1);

      const response = await request(app.server)
        .get('/v2/admin/webhooks/whk-1/deliveries')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.meta.count).toBe(1);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].status_code).toBe(200);
    });
  });

  describe('POST /v2/admin/webhooks/:id/test', () => {
    it('queues a test webhook', async () => {
      const mockWebhook = {
        id: 'whk-1',
        organizationId: 'org-1',
      };

      vi.mocked(prisma.webhook.findFirst).mockResolvedValue(mockWebhook as never);

      const response = await request(app.server)
        .post('/v2/admin/webhooks/whk-1/test')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ event: 'page.published' })
        .expect(200);

      expect(response.body.message).toContain('queued');
    });

    it('rejects invalid event type', async () => {
      const response = await request(app.server)
        .post('/v2/admin/webhooks/whk-1/test')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ event: 'invalid.event' })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('API key access (Admin UI proxy)', () => {
    const asKey = (type: 'READ' | 'WRITE') => {
      vi.mocked(prisma.apiToken.update).mockReturnValue(Promise.resolve({}) as never);
      vi.mocked(prisma.apiToken.findUnique).mockResolvedValue({
        id: 'tok-1',
        type,
        expiresAt: null,
        organization: { id: 'org-1' },
      } as never);
      return generateApiToken(type);
    };

    it('lists webhooks with a write key, scoped to its organization', async () => {
      const token = asKey('WRITE');
      vi.mocked(prisma.webhook.findMany).mockResolvedValue([] as never);

      // Write keys must use the Authorization header (not ?auth_token=)
      await request(app.server)
        .get('/v2/admin/webhooks')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(prisma.webhook.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-1' }) })
      );
    });

    it('refuses a read key, since webhooks hold signing secrets', async () => {
      const token = asKey('READ');
      await request(app.server)
        .get('/v2/admin/webhooks')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    });

    it('creates a webhook with a write key', async () => {
      const token = asKey('WRITE');
      vi.mocked(prisma.webhook.create).mockResolvedValue({
        id: 'whk-9',
        name: 'Deploy hook',
        url: 'https://example.com/hook',
        events: ['PAGE_PUBLISHED'],
        isActive: true,
        secret: 's',
        organizationId: 'org-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      await request(app.server)
        .post('/v2/admin/webhooks')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Deploy hook', url: 'https://example.com/hook', events: ['page.published'] })
        .expect(201);
    });
  });
});
