/**
 * H3 (API side): POST /v2/internal/.../tokens accepts expires_at and updates it
 * on re-register. apiAuth already rejects expired tokens.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { createOrganization } from './fixtures.js';

const SECRET = 'test-provisioning-secret-for-db-tests-only';

describe('Internal token registration with expires_at (database)', () => {
  let app: FastifyInstance;
  let externalId: string;

  beforeAll(async () => {
    process.env.PROVISIONING_SECRET = SECRET;
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    delete process.env.PROVISIONING_SECRET;
  });

  beforeEach(async () => {
    externalId = 'env-' + Math.random().toString(36).slice(2, 10);
    await prisma.organization.create({
      data: { name: 'Env', slug: externalId, externalId },
    });
  });

  const auth = { Authorization: `Bearer ${SECRET}` };

  it('registers a token with expires_at and rejects it after expiry', async () => {
    const token = generateApiToken('WRITE');
    const expires = new Date(Date.now() + 60_000).toISOString();

    const created = await request(app.server)
      .post(`/v2/internal/organizations/${externalId}/tokens`)
      .set(auth)
      .send({ token, type: 'WRITE', name: 'Primary', expires_at: expires });
    expect(created.status).toBe(201);
    expect(created.body.data.expires_at).toBe(expires);

    await request(app.server).get('/v2/admin/overview/').set('Authorization', `Bearer ${token}`).expect(200);

    // Expire it
    await prisma.apiToken.update({
      where: { token: hashToken(token) },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await request(app.server).get('/v2/admin/overview/').set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('updates expires_at on re-register of the same token', async () => {
    const token = generateApiToken('READ');
    await request(app.server)
      .post(`/v2/internal/organizations/${externalId}/tokens`)
      .set(auth)
      .send({ token, type: 'READ', name: 'Read' })
      .expect(201);

    const later = new Date(Date.now() + 3_600_000).toISOString();
    const updated = await request(app.server)
      .post(`/v2/internal/organizations/${externalId}/tokens`)
      .set(auth)
      .send({ token, type: 'READ', name: 'Read', expires_at: later });
    expect(updated.status).toBe(200);
    expect(updated.body.data.expires_at).toBe(later);

    const cleared = await request(app.server)
      .post(`/v2/internal/organizations/${externalId}/tokens`)
      .set(auth)
      .send({ token, type: 'READ', name: 'Read', expires_at: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.expires_at).toBeNull();
  });
});
