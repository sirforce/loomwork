import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import { jwtAuth, JWT_EXPIRES_IN } from '../../../src/shared/middleware/jwt-auth.js';

vi.mock('../../../src/config/index.js', () => ({
  getConfig: () => ({ legacyAdminAuth: true, isProduction: false, isTest: true }),
}));

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('JWT Auth Middleware', () => {
  let app: FastifyInstance;
  const JWT_SECRET = 'test-secret-key-for-testing-only-32c';

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-123',
      organizationId: 'org-456',
      role: 'ADMIN',
      isActive: true,
    } as never);

    app = Fastify();
    await app.register(jwt, { secret: JWT_SECRET });

    app.register(async (instance) => {
      instance.get('/protected', { preHandler: jwtAuth() }, async (request) => ({ user: request.user }));
      instance.get('/admin-only', { preHandler: jwtAuth(['OWNER', 'ADMIN']) }, async (request) => ({ user: request.user }));
      instance.get('/editor-plus', { preHandler: jwtAuth(['OWNER', 'ADMIN', 'EDITOR']) }, async (request) => ({ user: request.user }));
    });

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  function createToken(payload: object): string {
    return app.jwt.sign(payload, { expiresIn: '1h' });
  }

  it('rejects requests without token', async () => {
    const response = await app.inject({ method: 'GET', url: '/protected' });
    expect(response.statusCode).toBe(401);
    expect(JSON.parse(response.body).code).toBe('INVALID_TOKEN');
  });

  it('accepts a valid JWT when the user is active in the claimed organization', async () => {
    const token = createToken({ sub: 'user-123', org: 'org-456', role: 'ADMIN' });
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).user).toEqual({
      id: 'user-123',
      organizationId: 'org-456',
      role: 'ADMIN',
    });
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-123' },
      select: { id: true, organizationId: true, role: true, isActive: true },
    });
  });

  it('rejects when the user is inactive, deleted or in another organization', async () => {
    const token = createToken({ sub: 'user-123', org: 'org-456', role: 'ADMIN' });

    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    expect((await app.inject({ method: 'GET', url: '/protected', headers: { Authorization: `Bearer ${token}` } })).statusCode).toBe(401);

    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'user-123', organizationId: 'org-456', role: 'ADMIN', isActive: false,
    } as never);
    expect((await app.inject({ method: 'GET', url: '/protected', headers: { Authorization: `Bearer ${token}` } })).statusCode).toBe(401);

    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'user-123', organizationId: 'other-org', role: 'ADMIN', isActive: true,
    } as never);
    expect((await app.inject({ method: 'GET', url: '/protected', headers: { Authorization: `Bearer ${token}` } })).statusCode).toBe(401);
  });

  it('uses the role from the database, not the JWT claim', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-123', organizationId: 'org-456', role: 'VIEWER', isActive: true,
    } as never);
    const token = createToken({ sub: 'user-123', org: 'org-456', role: 'OWNER' });

    const allowed = await app.inject({ method: 'GET', url: '/protected', headers: { Authorization: `Bearer ${token}` } });
    expect(allowed.statusCode).toBe(200);
    expect(JSON.parse(allowed.body).user.role).toBe('VIEWER');

    const denied = await app.inject({ method: 'GET', url: '/admin-only', headers: { Authorization: `Bearer ${token}` } });
    expect(denied.statusCode).toBe(403);
  });

  it('rejects an expired JWT', async () => {
    const expiredTime = Math.floor(Date.now() / 1000) - 3600;
    const token = app.jwt.sign({
      sub: 'user-123', org: 'org-456', role: 'ADMIN', iat: expiredTime - 3600, exp: expiredTime,
    });
    const response = await app.inject({
      method: 'GET', url: '/protected', headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(401);
  });

  it('rejects an API key sent as a Bearer token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { Authorization: `Bearer cms_write_${'a'.repeat(32)}` },
    });
    expect(response.statusCode).toBe(401);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('exports JWT_EXPIRES_IN', () => {
    expect(JWT_EXPIRES_IN).toBe('7d');
  });
});
