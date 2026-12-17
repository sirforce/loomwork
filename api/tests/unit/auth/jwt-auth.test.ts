import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import { jwtAuth, JWT_EXPIRES_IN } from '../../../src/shared/middleware/jwt-auth.js';
import { UserRole } from '@prisma/client';

describe('JWT Auth Middleware', () => {
  let app: FastifyInstance;
  const JWT_SECRET = 'test-secret-key-for-testing-only';

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();

    // Register JWT plugin
    await app.register(jwt, {
      secret: JWT_SECRET,
    });

    // Register test routes
    app.register(async (instance) => {
      instance.get('/protected', {
        preHandler: jwtAuth(),
      }, async (request) => {
        return { user: request.user };
      });

      instance.get('/admin-only', {
        preHandler: jwtAuth(['OWNER', 'ADMIN']),
      }, async (request) => {
        return { user: request.user };
      });

      instance.get('/editor-plus', {
        preHandler: jwtAuth(['OWNER', 'ADMIN', 'EDITOR']),
      }, async (request) => {
        return { user: request.user };
      });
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
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
    });

    expect(response.statusCode).toBe(401);
    const body = JSON.parse(response.body);
    expect(body.code).toBe('INVALID_TOKEN');
  });

  it('accepts valid JWT token', async () => {
    const token = createToken({
      sub: 'user-123',
      org: 'org-456',
      role: 'ADMIN',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.user.id).toBe('user-123');
    expect(body.user.organizationId).toBe('org-456');
    expect(body.user.role).toBe('ADMIN');
  });

  it('rejects expired JWT token', async () => {
    // Create a token with exp in the past
    const expiredTime = Math.floor(Date.now() / 1000) - 3600; // 1 hour ago
    const token = app.jwt.sign({
      sub: 'user-123',
      org: 'org-456',
      role: 'ADMIN',
      iat: expiredTime - 3600,
      exp: expiredTime,
    });

    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects invalid JWT token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        Authorization: 'Bearer invalid.token.here',
      },
    });

    expect(response.statusCode).toBe(401);
  });

  it('allows OWNER for admin-only route', async () => {
    const token = createToken({
      sub: 'user-123',
      org: 'org-456',
      role: 'OWNER',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/admin-only',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
  });

  it('allows ADMIN for admin-only route', async () => {
    const token = createToken({
      sub: 'user-123',
      org: 'org-456',
      role: 'ADMIN',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/admin-only',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects EDITOR for admin-only route', async () => {
    const token = createToken({
      sub: 'user-123',
      org: 'org-456',
      role: 'EDITOR',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/admin-only',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(403);
    const body = JSON.parse(response.body);
    expect(body.code).toBe('INSUFFICIENT_PERMISSIONS');
  });

  it('rejects VIEWER for admin-only route', async () => {
    const token = createToken({
      sub: 'user-123',
      org: 'org-456',
      role: 'VIEWER',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/admin-only',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(403);
  });

  it('allows EDITOR for editor-plus route', async () => {
    const token = createToken({
      sub: 'user-123',
      org: 'org-456',
      role: 'EDITOR',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/editor-plus',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects malformed Authorization header', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        Authorization: 'NotBearer token',
      },
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('JWT_EXPIRES_IN', () => {
  it('exports default expiration time', () => {
    expect(JWT_EXPIRES_IN).toBe('7d');
  });
});
