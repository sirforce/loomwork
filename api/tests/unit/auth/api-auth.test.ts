import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import { apiAuth, resetLastUsedAtThrottle } from '../../../src/shared/middleware/api-auth.js';
import { hashToken, generateApiToken } from '../../../src/shared/auth/token.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    apiToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('API Auth Middleware', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    vi.clearAllMocks();
    resetLastUsedAtThrottle();
    app = Fastify();

    // Register a test route with the middleware
    app.register(async (instance) => {
      instance.get('/protected', {
        preHandler: apiAuth(),
      }, async (request) => {
        return {
          organization: request.organization,
          tokenType: request.tokenType,
        };
      });

      instance.get('/read-only', {
        preHandler: apiAuth('READ'),
      }, async () => ({ success: true }));

      instance.post('/write-only', {
        preHandler: apiAuth('WRITE'),
      }, async () => ({ success: true }));
    });

    await app.ready();
  });

  it('rejects requests without token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
    });

    expect(response.statusCode).toBe(401);
    const body = JSON.parse(response.body);
    expect(body.code).toBe('INVALID_TOKEN');
  });

  it('accepts token from Authorization header', async () => {
    const token = generateApiToken('READ');
    const hashedToken = hashToken(token);

    const mockToken = {
      id: 'token-1',
      token: hashedToken,
      type: 'READ',
      organizationId: 'org-1',
      expiresAt: null,
      lastUsedAt: null,
      organization: {
        id: 'org-1',
        name: 'Test Org',
        slug: 'test-org',
      },
    };

    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(mockToken as never);
    vi.mocked(prisma.apiToken.update).mockResolvedValue(mockToken as never);

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.organization.id).toBe('org-1');
    expect(body.tokenType).toBe('READ');
  });

  it('accepts token from query param for read operations', async () => {
    const token = generateApiToken('READ');
    const hashedToken = hashToken(token);

    const mockToken = {
      id: 'token-1',
      token: hashedToken,
      type: 'READ',
      organizationId: 'org-1',
      expiresAt: null,
      lastUsedAt: null,
      organization: {
        id: 'org-1',
        name: 'Test Org',
        slug: 'test-org',
      },
    };

    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(mockToken as never);
    vi.mocked(prisma.apiToken.update).mockResolvedValue(mockToken as never);

    const response = await app.inject({
      method: 'GET',
      url: `/protected?auth_token=${token}`,
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects invalid token format', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        Authorization: 'Bearer invalid_token',
      },
    });

    expect(response.statusCode).toBe(401);
    const body = JSON.parse(response.body);
    expect(body.code).toBe('INVALID_TOKEN');
  });

  it('rejects non-existent token', async () => {
    const token = generateApiToken('READ');

    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(null);

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects expired token', async () => {
    const token = generateApiToken('READ');
    const hashedToken = hashToken(token);

    const mockToken = {
      id: 'token-1',
      token: hashedToken,
      type: 'READ',
      organizationId: 'org-1',
      expiresAt: new Date('2020-01-01'), // Expired
      lastUsedAt: null,
      organization: {
        id: 'org-1',
        name: 'Test Org',
        slug: 'test-org',
      },
    };

    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(mockToken as never);

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(401);
    const body = JSON.parse(response.body);
    expect(body.message).toContain('expired');
  });

  it('rejects read token for write-only route', async () => {
    const token = generateApiToken('READ');
    const hashedToken = hashToken(token);

    const mockToken = {
      id: 'token-1',
      token: hashedToken,
      type: 'READ',
      organizationId: 'org-1',
      expiresAt: null,
      lastUsedAt: null,
      organization: {
        id: 'org-1',
        name: 'Test Org',
        slug: 'test-org',
      },
    };

    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(mockToken as never);

    const response = await app.inject({
      method: 'POST',
      url: '/write-only',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(403);
    const body = JSON.parse(response.body);
    expect(body.code).toBe('INSUFFICIENT_PERMISSIONS');
  });

  it('accepts write token for read-only route', async () => {
    const token = generateApiToken('WRITE');
    const hashedToken = hashToken(token);

    const mockToken = {
      id: 'token-1',
      token: hashedToken,
      type: 'WRITE',
      organizationId: 'org-1',
      expiresAt: null,
      lastUsedAt: null,
      organization: {
        id: 'org-1',
        name: 'Test Org',
        slug: 'test-org',
      },
    };

    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(mockToken as never);
    vi.mocked(prisma.apiToken.update).mockResolvedValue(mockToken as never);

    const response = await app.inject({
      method: 'GET',
      url: '/read-only',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
  });

  it('updates lastUsedAt on successful auth, at most once a minute', async () => {
    const token = generateApiToken('READ');
    const hashedToken = hashToken(token);

    const mockToken = {
      id: 'token-throttle',
      token: hashedToken,
      type: 'READ',
      organizationId: 'org-1',
      expiresAt: null,
      lastUsedAt: null,
      organization: {
        id: 'org-1',
        name: 'Test Org',
        slug: 'test-org',
      },
    };

    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(mockToken as never);
    vi.mocked(prisma.apiToken.update).mockResolvedValue(mockToken as never);

    await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { Authorization: `Bearer ${token}` },
    });
    await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(prisma.apiToken.update).toHaveBeenCalledTimes(1);
    expect(prisma.apiToken.update).toHaveBeenCalledWith({
      where: { id: 'token-throttle' },
      data: { lastUsedAt: expect.any(Date) },
    });
  });

  it('rejects a write key in the query string', async () => {
    const write = generateApiToken('WRITE');
    const response = await app.inject({
      method: 'GET',
      url: `/protected?auth_token=${write}`,
    });
    expect(response.statusCode).toBe(401);
    expect(JSON.parse(response.body).message).toMatch(/Authorization header/);
  });
});

