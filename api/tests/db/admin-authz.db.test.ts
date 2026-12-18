/**
 * Decision 8: a read key may only GET the content model. Overview and other
 * admin GETs need a write key. Legacy register is gone.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { createOrganization, createPageType } from './fixtures.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

describe('Admin route authorization (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let read: string;
  let write: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    orgId = (await createOrganization('authz')).id;
    await createPageType(orgId, 'landing');
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
  });

  it('lets a read key GET page-types and collections only', async () => {
    await request(app.server).get('/v2/admin/page-types/').set('Authorization', `Bearer ${read}`).expect(200);
    await request(app.server).get('/v2/admin/collections/').set('Authorization', `Bearer ${read}`).expect(200);
  });

  it('refuses a read key on overview and other admin GETs', async () => {
    await request(app.server).get('/v2/admin/overview/').set('Authorization', `Bearer ${read}`).expect(403);
    await request(app.server).get('/v2/admin/seo/audit/').set('Authorization', `Bearer ${read}`).expect(403);
    await request(app.server).get('/v2/admin/redirects/').set('Authorization', `Bearer ${read}`).expect(403);
  });

  it('allows a write key on overview', async () => {
    await request(app.server).get('/v2/admin/overview/').set('Authorization', `Bearer ${write}`).expect(200);
  });

  it('does not register open organization registration', async () => {
    const res = await request(app.server).post('/v2/admin/auth/register').send({
      organizationName: 'Evil',
      organizationSlug: 'evil',
      email: 'evil@example.com',
      password: 'password12345',
      name: 'Evil',
    });
    expect(res.status).toBe(404);
  });

  it('does not register JWT-only admin auth when LEGACY_ADMIN_AUTH is off', async () => {
    const res = await request(app.server).post('/v2/admin/auth/login').send({
      email: 'anyone@example.com',
      password: 'password12345',
    });
    expect(res.status).toBe(404);
  });

  it('refuses a write key in the query string', async () => {
    const res = await request(app.server).get(`/v2/admin/overview/?auth_token=${write}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Authorization header/i);
  });
});
