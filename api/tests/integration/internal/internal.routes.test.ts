import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { generateApiToken, hashToken } from '../../../src/shared/auth/token.js';

vi.mock('../../../src/config/env.js', async (importOriginal) => {
  const original = await importOriginal() as Record<string, unknown>;
  return {
    ...original,
    loadEnv: vi.fn(() => ({
      API_PORT: 3800,
      API_HOST: '0.0.0.0',
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'test-jwt-secret-not-a-known-default-value-32c',
      LEGACY_ADMIN_AUTH: true,
      R2_ACCOUNT_ID: 'test-account',
      R2_ACCESS_KEY_ID: 'test-key',
      R2_SECRET_ACCESS_KEY: 'test-secret',
      R2_BUCKET_NAME: 'test-bucket',
      R2_PUBLIC_URL: 'https://pub-test.r2.dev',
      IMAGEFLOW_URL: 'http://localhost:8080',
      IMAGEFLOW_SECURITY_KEY: undefined,
      IMAGEFLOW_ALLOW_UNSIGNED: true,
      CORS_ORIGINS: ['http://localhost:3801'],
      RATE_LIMIT_MAX: 1000,
      RATE_LIMIT_WINDOW_MS: 60000,
    })),
  };
});

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    organization: { findUnique: vi.fn(), findFirst: vi.fn(), upsert: vi.fn(), create: vi.fn(), update: vi.fn() },
    auditEvent: { count: vi.fn() },
    apiToken: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn(), update: vi.fn() },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

const SECRET = 'provisioning-secret-for-tests';
const auth = { Authorization: `Bearer ${SECRET}` };
const org = { id: 'org-9', externalId: 'env-1', name: 'Acme / Production', slug: 'acme-production' };

describe('Internal provisioning routes (spec 049)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.PROVISIONING_SECRET = SECRET;
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    delete process.env.PROVISIONING_SECRET;
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.organization.findUnique).mockResolvedValue(org as never);
    vi.mocked(prisma.organization.findFirst).mockResolvedValue(null as never);
  });

  describe('authentication', () => {
    it('rejects requests without the shared secret', async () => {
      await request(app.server).put('/v2/internal/organizations/env-1').send({ name: 'x', slug: 'x' }).expect(401);
    });

    it('rejects a wrong secret', async () => {
      await request(app.server)
        .put('/v2/internal/organizations/env-1')
        .set('Authorization', 'Bearer nope')
        .send({ name: 'x', slug: 'x' })
        .expect(401);
    });
  });

  describe('PUT /v2/internal/organizations/:externalId', () => {
    it('creates or updates the organization for an environment', async () => {
      vi.mocked(prisma.organization.upsert).mockResolvedValue(org as never);

      const res = await request(app.server)
        .put('/v2/internal/organizations/env-1')
        .set(auth)
        .send({ name: 'Acme / Production', slug: 'acme-production' })
        .expect(200);

      expect(res.body.data).toMatchObject({ id: 'org-9', external_id: 'env-1', slug: 'acme-production' });
      expect(prisma.organization.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { externalId: 'env-1' },
          create: expect.objectContaining({ externalId: 'env-1', name: 'Acme / Production', slug: 'acme-production' }),
          update: { name: 'Acme / Production' },
        })
      );
    });

    it('stores the tenant and environment slugs in settings.provisioning, keeping other settings (spec 058)', async () => {
      vi.mocked(prisma.organization.upsert).mockResolvedValue({
        ...org,
        settings: { locales: ['en'], retention: { forms: 7 }, provisioning: { other: 1 } },
      } as never);
      vi.mocked(prisma.organization.update).mockResolvedValue(org as never);

      await request(app.server)
        .put('/v2/internal/organizations/env-1')
        .set(auth)
        .send({ name: 'Acme / Production', slug: 'acme-production', tenant_slug: 'acme', environment_slug: 'production' })
        .expect(200);

      expect(prisma.organization.update).toHaveBeenCalledWith({
        where: { id: 'org-9' },
        data: {
          settings: {
            locales: ['en'],
            retention: { forms: 7 },
            provisioning: { other: 1, tenant_slug: 'acme', environment_slug: 'production' },
          },
        },
      });
    });

    it('remembers which tenant the environment belongs to when it is told, and never forgets it when it is not (spec 078)', async () => {
      vi.mocked(prisma.organization.upsert).mockResolvedValue(org as never);
      await request(app.server).put('/v2/internal/organizations/env-1').set(auth).send({ name: 'Acme / Production', slug: 'acme-production', tenant_id: 'tenant_acme' }).expect(200);
      const told = vi.mocked(prisma.organization.upsert).mock.calls.at(-1)![0];
      expect(told.create).toMatchObject({ tenantExternalId: 'tenant_acme' });
      expect(told.update).toMatchObject({ tenantExternalId: 'tenant_acme' });

      await request(app.server).put('/v2/internal/organizations/env-1').set(auth).send({ name: 'Acme / Production', slug: 'acme-production' }).expect(200);
      const untold = vi.mocked(prisma.organization.upsert).mock.calls.at(-1)![0];
      expect(untold.update).not.toHaveProperty('tenantExternalId');
      await request(app.server).put('/v2/internal/organizations/env-1').set(auth).send({ name: 'Acme / Production', slug: 'acme-production', tenant_id: '../other' }).expect(422);
    });

    it('leaves settings alone when the slugs are absent or unchanged', async () => {
      vi.mocked(prisma.organization.upsert).mockResolvedValue(org as never);
      await request(app.server).put('/v2/internal/organizations/env-1').set(auth).send({ name: 'Acme / Production', slug: 'acme-production' }).expect(200);

      vi.mocked(prisma.organization.upsert).mockResolvedValue({
        ...org,
        settings: { provisioning: { tenant_slug: 'acme', environment_slug: 'production' } },
      } as never);
      await request(app.server)
        .put('/v2/internal/organizations/env-1')
        .set(auth)
        .send({ name: 'Acme / Production', slug: 'acme-production', tenant_slug: 'acme', environment_slug: 'production' })
        .expect(200);
      expect(prisma.organization.update).not.toHaveBeenCalled();
    });

    it('rejects slugs that are not path-safe', async () => {
      await request(app.server)
        .put('/v2/internal/organizations/env-1')
        .set(auth)
        .send({ name: 'x', slug: 'x', tenant_slug: '../etc', environment_slug: 'production' })
        .expect(422);
    });

    it('picks a free slug when another organization already uses it', async () => {
      vi.mocked(prisma.organization.findFirst)
        .mockResolvedValueOnce({ id: 'other', externalId: 'env-x' } as never)
        .mockResolvedValueOnce(null as never);
      vi.mocked(prisma.organization.upsert).mockResolvedValue({ ...org, slug: 'acme-production-2' } as never);

      await request(app.server)
        .put('/v2/internal/organizations/env-1')
        .set(auth)
        .send({ name: 'Acme / Production', slug: 'acme-production' })
        .expect(200);

      expect(prisma.organization.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ create: expect.objectContaining({ slug: 'acme-production-2' }) })
      );
    });
  });

  describe('POST /v2/internal/organizations/:externalId/tokens', () => {
    it('registers a token by storing its hash', async () => {
      const token = generateApiToken('WRITE');
      vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(null as never);
      vi.mocked(prisma.apiToken.create).mockResolvedValue({ id: 't1' } as never);

      await request(app.server)
        .post('/v2/internal/organizations/env-1/tokens')
        .set(auth)
        .send({ token, type: 'WRITE', name: 'Default Write Key' })
        .expect(201);

      expect(prisma.apiToken.create).toHaveBeenCalledWith({
        data: {
          name: 'Default Write Key',
          token: hashToken(token),
          tokenPrefix: token.slice(0, 12),
          type: 'WRITE',
          organizationId: 'org-9',
        },
      });
    });

    it('is idempotent for a token already registered to the same organization', async () => {
      const token = generateApiToken('READ');
      vi.mocked(prisma.apiToken.findUnique).mockResolvedValue({ id: 't1', organizationId: 'org-9' } as never);

      await request(app.server)
        .post('/v2/internal/organizations/env-1/tokens')
        .set(auth)
        .send({ token, type: 'READ', name: 'Again' })
        .expect(200);
      expect(prisma.apiToken.create).not.toHaveBeenCalled();
    });

    it('refuses a token registered to another organization', async () => {
      vi.mocked(prisma.apiToken.findUnique).mockResolvedValue({ id: 't1', organizationId: 'org-other' } as never);
      await request(app.server)
        .post('/v2/internal/organizations/env-1/tokens')
        .set(auth)
        .send({ token: generateApiToken('READ'), type: 'READ', name: 'x' })
        .expect(409);
    });

    it('rejects malformed tokens and type mismatches (validation error)', async () => {
      await request(app.server)
        .post('/v2/internal/organizations/env-1/tokens')
        .set(auth)
        .send({ token: 'cms_read_nothex', type: 'READ', name: 'x' })
        .expect(422);
      await request(app.server)
        .post('/v2/internal/organizations/env-1/tokens')
        .set(auth)
        .send({ token: generateApiToken('READ'), type: 'WRITE', name: 'x' })
        .expect(422);
    });

    it('404s for an environment that was never provisioned', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(null as never);
      await request(app.server)
        .post('/v2/internal/organizations/env-404/tokens')
        .set(auth)
        .send({ token: generateApiToken('READ'), type: 'READ', name: 'x' })
        .expect(404);
    });
  });

  describe('DELETE /v2/internal/organizations/:externalId/tokens/:hash', () => {
    it('revokes the token within that organization only', async () => {
      vi.mocked(prisma.apiToken.deleteMany).mockResolvedValue({ count: 1 } as never);
      await request(app.server)
        .delete(`/v2/internal/organizations/env-1/tokens/${'a'.repeat(64)}`)
        .set(auth)
        .expect(204);
      expect(prisma.apiToken.deleteMany).toHaveBeenCalledWith({
        where: { token: 'a'.repeat(64), organizationId: 'org-9' },
      });
    });
  });

  describe('audit retention (spec 056)', () => {
    it('stores the retention for the environment', async () => {
      vi.mocked(prisma.organization.update).mockResolvedValue({ ...org, auditRetention: '90d' } as never);
      const res = await request(app.server)
        .put('/v2/internal/organizations/env-1/audit-retention')
        .set(auth)
        .send({ retention: '90d' })
        .expect(200);
      expect(res.body.data).toEqual({ retention: '90d' });
      expect(prisma.organization.update).toHaveBeenCalledWith({ where: { id: 'org-9' }, data: { auditRetention: '90d' } });
    });

    it('rejects values outside 30d, 60d, 90d, 180d, 365d, 730d and forever', async () => {
      await request(app.server)
        .put('/v2/internal/organizations/env-1/audit-retention')
        .set(auth)
        .send({ retention: '7d' })
        .expect(422);
      expect(prisma.organization.update).not.toHaveBeenCalled();
    });

    it('counts the entries a retention would prune at the next run', async () => {
      vi.mocked(prisma.auditEvent.count).mockResolvedValue(42 as never);
      const res = await request(app.server)
        .get('/v2/internal/organizations/env-1/audit-retention/preview?retention=30d')
        .set(auth)
        .expect(200);
      expect(res.body.data).toMatchObject({ retention: '30d', count: 42 });
      const where = vi.mocked(prisma.auditEvent.count).mock.calls[0][0]!.where as { organizationId: string; timestamp: { lt: Date } };
      expect(where.organizationId).toBe('org-9');
      expect(where.timestamp.lt).toBeInstanceOf(Date);
    });

    it('counts nothing for forever', async () => {
      const res = await request(app.server)
        .get('/v2/internal/organizations/env-1/audit-retention/preview?retention=forever')
        .set(auth)
        .expect(200);
      expect(res.body.data).toMatchObject({ retention: 'forever', count: 0 });
      expect(prisma.auditEvent.count).not.toHaveBeenCalled();
    });
  });
});
