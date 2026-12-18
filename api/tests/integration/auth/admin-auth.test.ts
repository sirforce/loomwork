import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { resetEnvCache } from '../../../src/config/env.js';
import { resetConfigCache } from '../../../src/config/index.js';
import { hashPassword } from '../../../src/shared/auth/password.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    apiToken: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn((fn: (tx: unknown) => Promise<unknown>) => fn({
      organization: {
        create: vi.fn().mockResolvedValue({
          id: 'org-new',
          name: 'New Org',
          slug: 'new-org',
        }),
      },
      user: {
        create: vi.fn().mockResolvedValue({
          id: 'user-new',
          email: 'new@example.com',
          role: 'OWNER',
        }),
      },
    })),
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { resetLoginAttempts } from '../../../src/modules/admin/auth.routes.js';

describe('Admin Auth Endpoints', () => {
  let app: FastifyInstance;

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

  beforeEach(() => {
    vi.clearAllMocks();
    resetLoginAttempts();
  });

  describe('POST /v2/admin/auth/login', () => {
    it('returns JWT on valid credentials', async () => {
      const passwordHash = await hashPassword('secure-password-123');

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: passwordHash,
        organizationId: 'org-1',
        role: 'ADMIN',
        isActive: true,
        name: 'Test User',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const response = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({
          email: 'test@example.com',
          password: 'secure-password-123',
        })
        .expect(200);

      expect(response.body).toHaveProperty('token');
      expect(response.body).toHaveProperty('user');
      expect(response.body.user.email).toBe('test@example.com');
      expect(response.body.user).not.toHaveProperty('password');
    });

    it('rejects invalid credentials', async () => {
      const passwordHash = await hashPassword('secure-password-123');

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: passwordHash,
        organizationId: 'org-1',
        role: 'ADMIN',
        isActive: true,
        name: 'Test User',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const response = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({
          email: 'test@example.com',
          password: 'wrong-password',
        })
        .expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });

    it('rejects non-existent user', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);

      const response = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'any-password',
        })
        .expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });

    it('rejects inactive user', async () => {
      const passwordHash = await hashPassword('secure-password-123');

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: passwordHash,
        organizationId: 'org-1',
        role: 'ADMIN',
        isActive: false, // Inactive
        name: 'Test User',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const response = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({
          email: 'test@example.com',
          password: 'secure-password-123',
        })
        .expect(401);

      expect(response.body.message).toContain('deactivated');
    });

    it('validates required fields', async () => {
      const response = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({})
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /v2/admin/auth/me', () => {
    it('returns current user with valid JWT', async () => {
      // First login to get a token
      const passwordHash = await hashPassword('secure-password-123');

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: passwordHash,
        organizationId: 'org-1',
        role: 'ADMIN',
        isActive: true,
        name: 'Test User',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const loginResponse = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({
          email: 'test@example.com',
          password: 'secure-password-123',
        });

      const token = loginResponse.body.token;

      // Mock for /me endpoint
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        name: 'Test User',
        organizationId: 'org-1',
        role: 'ADMIN',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        organization: {
          id: 'org-1',
          name: 'Test Org',
          slug: 'test-org',
        },
      } as never);

      const response = await request(app.server)
        .get('/v2/admin/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body.user.id).toBe('user-1');
      expect(response.body.user.email).toBe('test@example.com');
      expect(response.body.user).not.toHaveProperty('password');
    });

    it('rejects request without token', async () => {
      const response = await request(app.server)
        .get('/v2/admin/auth/me')
        .expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });
  });

  describe('POST /v2/admin/auth/password', () => {
    it('changes password with valid current password', async () => {
      const currentHash = await hashPassword('current-password-123');

      // login, jwtAuth on /password, and the handler each call findUnique
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: currentHash,
        organizationId: 'org-1',
        role: 'ADMIN',
        isActive: true,
        name: 'Test User',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      vi.mocked(prisma.user.update).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
      } as never);

      // First login
      const loginResponse = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({
          email: 'test@example.com',
          password: 'current-password-123',
        });

      const token = loginResponse.body.token;

      const response = await request(app.server)
        .post('/v2/admin/auth/password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: 'current-password-123',
          newPassword: 'new-secure-password-456',
        })
        .expect(200);

      expect(response.body.message).toContain('success');
    });

    it('rejects when new password is too short', async () => {
      const currentHash = await hashPassword('current-password-123');

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: currentHash,
        organizationId: 'org-1',
        role: 'ADMIN',
        isActive: true,
        name: 'Test User',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const loginResponse = await request(app.server)
        .post('/v2/admin/auth/login')
        .send({
          email: 'test@example.com',
          password: 'current-password-123',
        });

      const token = loginResponse.body.token;

      const response = await request(app.server)
        .post('/v2/admin/auth/password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: 'current-password-123',
          newPassword: 'short',
        })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });
});
