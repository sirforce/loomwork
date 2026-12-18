/** Spec 052: form submissions against a real database. */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { createOrganization } from './fixtures.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import { resetAutoreplyLimits } from '../../src/modules/forms/autoreply-limit.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

const body = { name: 'Ada', email: 'ada@example.com', message: 'Do you ship to Canada?', page_url: 'https://coffee.test/contact/' };

describe('Forms (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let read: string;
  let write: string;
  const realFetch = globalThis.fetch;
  let calls: Array<{ url: string; init?: RequestInit }>;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    resetVisitorLimits();
    resetAutoreplyLimits();
    orgId = (await createOrganization('forms')).id;
    await prisma.organization.update({ where: { id: orgId }, data: { settings: { site: { name: 'Ember & Oak' }, forms: { notify_to: 'info@loomwork.test' } } } });
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
    calls = [];
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-change-in-production-32chars');
    vi.stubEnv('FORMS_TOKEN_SECRET', 'test-secret');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), ...(init && { init }) });
      if (String(url).includes('turnstile')) {
        const token = (init!.body as URLSearchParams).get('response');
        return new Response(JSON.stringify({ success: token === 'good' }), { status: 200 });
      }
      if (String(url).includes('resend')) return new Response(JSON.stringify({ id: 'e1' }), { status: 200 });
      return realFetch(url, init);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const post = (b: object, key = read, form = 'contact') =>
    request(app.server).post(`/v2/forms/${form}/submissions/?auth_token=${key}`).send(b);

  it('stores a submission with a read key and returns 202, without storing the IP', async () => {
    const res = await post(body);
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ data: { received: true } });
    const rows = await prisma.formSubmission.findMany({ where: { organizationId: orgId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ form: 'contact', name: 'Ada', email: 'ada@example.com', pageUrl: 'https://coffee.test/contact/' });
    expect(JSON.stringify(rows[0])).not.toContain('127.0.0.1');
  });

  it('rejects invalid input with field errors and bad form keys', async () => {
    const res = await post({ email: 'nope', message: '' });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body.details?.errors ?? res.body.details ?? {})).toEqual(expect.arrayContaining(['email', 'message']));
    expect((await post(body, read, 'Bad_Key')).status).toBe(400);
  });

  it('accepts the honeypot silently without storing or sending', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubEnv('FORMS_FROM', 'Forms <forms@loomwork.test>');
    const res = await post({ ...body, website: 'http://spam.test' });
    expect(res.status).toBe(202);
    expect(await prisma.formSubmission.count()).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('requires a passing Turnstile token when the secret is set', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
    expect((await post(body)).body.code).toBe('TURNSTILE_FAILED');
    expect((await post({ ...body, turnstile_token: 'bad' })).status).toBe(403);
    expect((await post({ ...body, turnstile_token: 'good' })).status).toBe(202);
    expect(await prisma.formSubmission.count()).toBe(1);
  });

  it('emails the environment notify address through Resend and records it', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubEnv('FORMS_FROM', 'Forms <forms@loomwork.test>');
    vi.stubEnv('FORMS_NOTIFY_TO', 'fallback@loomwork.test');
    await post(body);
    const sent = calls.find((c) => c.url.includes('resend'))!;
    const payload = JSON.parse(sent.init!.body as string);
    expect(payload.to).toEqual(['info@loomwork.test']);
    expect(payload.reply_to).toBe('ada@example.com');
    expect(payload.subject).toBe('[Ember & Oak] contact from Ada');
    const row = await prisma.formSubmission.findFirstOrThrow();
    expect(row.notifiedAt).not.toBeNull();
  });

  it('records a failed send without failing the request', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubEnv('FORMS_FROM', 'f@loomwork.test');
    vi.stubGlobal('fetch', async () => new Response('nope', { status: 500 }));
    expect((await post(body)).status).toBe(202);
    const row = await prisma.formSubmission.findFirstOrThrow();
    expect(row.notifiedAt).toBeNull();
    expect(row.notifyError).toContain('500');
  });

  it('rate limits after 5 submissions from one IP', async () => {
    for (let i = 0; i < 5; i++) expect((await post(body)).status).toBe(202);
    expect((await post(body)).status).toBe(429);
  });

  it('lists submissions for a write key only', async () => {
    await post(body);
    await post({ ...body, name: 'Grace' }, read, 'contact');
    expect((await request(app.server).get(`/v2/admin/forms/submissions/?auth_token=${read}`)).status).toBe(403);
    const res = await request(app.server).get(`/v2/admin/forms/submissions/?form=contact`).set({ authorization: `Bearer ${write}` });
    expect(res.status).toBe(200);
    expect(res.body.meta.count).toBe(2);
    expect(res.body.data[0]).toMatchObject({ form: 'contact', email: expect.stringMatching(/@/) });
  });

  it('refuses unpublished form keys other than contact (L7)', async () => {
    expect((await post(body, read, 'any-key-i-like')).status).toBe(404);
  });
});
