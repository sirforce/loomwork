import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { resetEnvCache } from '../../../src/config/env.js';
import { resetConfigCache } from '../../../src/config/index.js';
import { hashPassword } from '../../../src/shared/auth/password.js';
import { hashToken } from '../../../src/shared/auth/token.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    apiToken: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
      update: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { resetLoginAttempts } from '../../../src/modules/admin/auth.routes.js';

describe('API Token Management', () => {
  let app: FastifyInstance;
  let authToken: string;

  beforeAll(async () => {
    process.env.LEGACY_ADMIN_AUTH = 'true';
    process.env.JWT_SECRET = 'test-jwt-secret-not-a-known-default-value-32c';
    resetEnvCache();
    resetConfigCache();
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    resetLoginAttempts();

    // Setup auth token by logging in
    const passwordHash = await hashPassword('secure-password-123');

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      email: 'admin@example.com',
      password: passwordHash,
      organizationId: 'org-1',
      role: 'ADMIN',
      isActive: true,
      name: 'Admin User',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);

    const loginResponse = await request(app.server)
      .post('/v2/admin/auth/login')
      .send({
        email: 'admin@example.com',
        password: 'secure-password-123',
      });

    authToken = loginResponse.body.token;
  });

  describe('GET /v2/admin/tokens', () => {
    it('lists all tokens for organization', async () => {
      vi.mocked(prisma.apiToken.findMany).mockResolvedValue([
        {
          id: 'token-1',
          name: 'Read Token',
          type: 'READ',
          organizationId: 'org-1',
          createdAt: new Date('2024-01-01'),
          expiresAt: null,
          lastUsedAt: new Date('2024-01-15'),
        },
        {
          id: 'token-2',
          name: 'Write Token',
          type: 'WRITE',
          organizationId: 'org-1',
          createdAt: new Date('2024-01-02'),
          expiresAt: new Date('2025-01-01'),
          lastUsedAt: null,
        },
      ] as never);

      const response = await request(app.server)
        .get('/v2/admin/tokens')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.tokens).toHaveLength(2);
      expect(response.body.tokens[0]).toHaveProperty('id', 'token-1');
      expect(response.body.tokens[0]).toHaveProperty('name', 'Read Token');
      expect(response.body.tokens[0]).toHaveProperty('type', 'READ');
      expect(response.body.tokens[0]).not.toHaveProperty('token'); // Hash should not be exposed
    });

    it('rejects unauthenticated requests', async () => {
      const response = await request(app.server)
        .get('/v2/admin/tokens')
        .expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });
  });

  describe('POST /v2/admin/tokens', () => {
    it('creates a new read token', async () => {
      vi.mocked(prisma.apiToken.create).mockImplementation(async (args) => {
        return {
          id: 'token-new',
          name: args.data.name,
          type: args.data.type,
          token: args.data.token,
          organizationId: 'org-1',
          createdAt: new Date(),
          expiresAt: args.data.expiresAt ?? null,
          lastUsedAt: null,
        } as never;
      });

      const response = await request(app.server)
        .post('/v2/admin/tokens')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'My Read Token',
          type: 'READ',
        })
        .expect(201);

      expect(response.body).toHaveProperty('token');
      expect(response.body.token).toMatch(/^cms_read_[a-f0-9]{32}$/);
      expect(response.body.apiToken.name).toBe('My Read Token');
      expect(response.body.apiToken.type).toBe('READ');
    });

    it('creates a new write token', async () => {
      vi.mocked(prisma.apiToken.create).mockImplementation(async (args) => {
        return {
          id: 'token-new',
          name: args.data.name,
          type: args.data.type,
          token: args.data.token,
          organizationId: 'org-1',
          createdAt: new Date(),
          expiresAt: args.data.expiresAt ?? null,
          lastUsedAt: null,
        } as never;
      });

      const response = await request(app.server)
        .post('/v2/admin/tokens')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'My Write Token',
          type: 'WRITE',
        })
        .expect(201);

      expect(response.body.token).toMatch(/^cms_write_[a-f0-9]{32}$/);
      expect(response.body.apiToken.type).toBe('WRITE');
    });

    it('creates token with expiration', async () => {
      const expiresAt = new Date('2025-12-31');

      vi.mocked(prisma.apiToken.create).mockImplementation(async (args) => {
        return {
          id: 'token-new',
          name: args.data.name,
          type: args.data.type,
          token: args.data.token,
          organizationId: 'org-1',
          createdAt: new Date(),
          expiresAt: args.data.expiresAt ?? null,
          lastUsedAt: null,
        } as never;
      });

      const response = await request(app.server)
        .post('/v2/admin/tokens')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Expiring Token',
          type: 'READ',
          expiresAt: expiresAt.toISOString(),
        })
        .expect(201);

      expect(response.body.apiToken).toHaveProperty('expiresAt');
    });

    it('requires ADMIN or OWNER role', async () => {
      // Login as VIEWER
      const viewerPasswordHash = await hashPassword('viewer-password-123');

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-viewer',
        email: 'viewer@example.com',
        password: viewerPasswordHash,
        organizationId: 'org-1',
        role: 'VIEWER',
        isActive: true,
        name: 'Viewer User',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const loginResponse = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({
          email: 'viewer@example.com',
          password: 'viewer-password-123',
        });

      const viewerToken = loginResponse.body.token;

      const response = await request(app.server)
        .post('/v2/admin/tokens')
        .set('Authorization', `Bearer ${viewerToken}`)
        .send({
          name: 'Should Fail',
          type: 'READ',
        })
        .expect(403);

      expect(response.body.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('validates token type', async () => {
      const response = await request(app.server)
        .post('/v2/admin/tokens')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Invalid Token',
          type: 'INVALID',
        })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('DELETE /v2/admin/tokens/:id', () => {
    it('deletes a token', async () => {
      vi.mocked(prisma.apiToken.findUnique).mockResolvedValue({
        id: 'token-1',
        name: 'Token to Delete',
        type: 'READ',
        organizationId: 'org-1',
        createdAt: new Date(),
      } as never);

      vi.mocked(prisma.apiToken.delete).mockResolvedValue({
        id: 'token-1',
      } as never);

      const response = await request(app.server)
        .delete('/v2/admin/tokens/token-1')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.message).toContain('deleted');
    });

    it('returns 404 for non-existent token', async () => {
      vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(null);

      const response = await request(app.server)
        .delete('/v2/admin/tokens/nonexistent')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });

    it('prevents deleting tokens from other organizations', async () => {
      vi.mocked(prisma.apiToken.findUnique).mockResolvedValue({
        id: 'token-1',
        name: 'Other Org Token',
        type: 'READ',
        organizationId: 'other-org', // Different org
        createdAt: new Date(),
      } as never);

      const response = await request(app.server)
        .delete('/v2/admin/tokens/token-1')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });
});
