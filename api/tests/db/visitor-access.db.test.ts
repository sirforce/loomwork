/**
 * Spec 073 through the routes: visitor claims beside a key, the signing secret and its rotation, setting an
 * item's access, who may do what, cache headers, the hook, packages.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { setHookSource } from '../../src/shared/hooks/index.js';
import { createAccessFixture, type AccessFixture, type EnvName, type PersonName } from './fixtures.js';
import { signVisitorClaims } from '../../src/modules/visitor-access/claims.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { duplicateById } from '../../src/modules/content/by-id.js';

describe('members-only content (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let n = 0;
  type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  const call = (method: Method, url: string, headers: Record<string, string> | null, payload?: unknown) =>
    app.inject({ method, url, remoteAddress: `10.73.0.${(n++ % 250) + 1}`, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const admin = (method: Method, path: string, headers: Record<string, string> | null = key, payload?: unknown) => call(method, `/v2/admin/visitor-access/${path}`, headers, payload);
  const token = (secret: string, env: EnvName, tags: string[], over: Record<string, unknown> = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return signVisitorClaims({ sub: 'v-1', access: tags, aud: fx.env[env].externalId, iat: now - 5, exp: now + 600, ...over }, secret);
  };
  const visit = (url: string, claims: string | null, env: EnvName = 'aDev', kind: 'read' | 'write' = 'read') =>
    call('GET', url, { authorization: `Bearer ${fx.env[env][kind]}`, ...(claims !== null && { 'x-loomwork-visitor-claims': claims }) });
  const newSecret = async (env: EnvName = 'aDev') => (await call('POST', '/v2/admin/visitor-access/secret/', fx.bearer(fx.env[env].write))).json().data.signing_secret as string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    for (const env of ['aDev', 'aProd', 'bDev'] as const) {
      const k = fx.bearer(fx.env[env].write);
      expect((await call('POST', '/v2/pages/', k, { page_type: null, slug: 'members-area', status: 'published', fields: { title: `Members of ${env}` }, access: { mode: 'restricted', tags: ['members'] } })).statusCode).toBe(202);
      expect((await call('POST', '/v2/pages/', k, { page_type: null, slug: 'home', status: 'published', fields: { title: 'Home' } })).statusCode).toBe(202);
    }
  });

  const MEMBERS = '/v2/pages/*/members-area/';

  describe('visitor claims', () => {
    it('open a restricted page to a visitor who holds one of its tags, beside a read or a write key', async () => {
      const secret = await newSecret();
      expect((await visit(MEMBERS, null)).statusCode).toBe(404);
      const ok = await visit(MEMBERS, token(secret, 'aDev', ['gold', 'members']));
      expect(ok.statusCode).toBe(200);
      expect(ok.json().data).toMatchObject({ slug: 'members-area', access: { mode: 'restricted', tags: ['members'] } });
      expect((await visit(MEMBERS, token(secret, 'aDev', ['members']), 'aDev', 'write')).statusCode).toBe(200);
      // Holding other tags, or none, is being anyone
      expect((await visit(MEMBERS, token(secret, 'aDev', ['gold']))).statusCode).toBe(404);
      expect((await visit(MEMBERS, token(secret, 'aDev', []))).statusCode).toBe(404);
      // Public pages are for everyone, claims or none
      expect((await visit('/v2/pages/*/home/', token(secret, 'aDev', []))).statusCode).toBe(200);
    });

    it.each([
      ['signed with a made-up secret', (s: string) => (void s, signVisitorClaims({ sub: 'v', access: ['members'], aud: 'env_a_dev', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 60 }, 'lwv_not-the-secret')), 'signature'],
      ['expired', (s: string) => token(s, 'aDev', ['members'], { iat: Math.floor(Date.now() / 1000) - 900, exp: Math.floor(Date.now() / 1000) - 120 }), 'expired'],
      ['for another environment (aud)', (s: string) => token(s, 'aProd', ['members']), 'audience'],
      ['for another tenant\'s environment', (s: string) => token(s, 'bDev', ['members']), 'audience'],
      ['living an hour', (s: string) => token(s, 'aDev', ['members'], { exp: Math.floor(Date.now() / 1000) + 3600 }), 'lifetime'],
      ['with alg none', (s: string) => `${signVisitorClaims({ sub: 'v', access: ['members'], aud: 'env_a_dev', iat: 1, exp: 2 }, s, { alg: 'none' }).split('.').slice(0, 2).join('.')}.`, 'algorithm'],
      ['with alg none and a signature', (s: string) => signVisitorClaims({ sub: 'v', access: ['members'], aud: 'env_a_dev', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 60 }, s, { alg: 'none' }), 'algorithm'],
      ['that is not a token', () => 'members', 'malformed'],
      ['that is empty', () => '', 'malformed'],
      ['with a tag that is not one', (s: string) => token(s, 'aDev', ['*']), 'claims'],
    ])('a token %s is refused with 401, and opens nothing', async (_name, make, reason) => {
      const secret = await newSecret();
      const res = await visit(MEMBERS, make(secret));
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'VISITOR_CLAIMS_INVALID', details: { reason } });
      expect(res.body).not.toContain('Members of');
      // Also on a page anyone may read: claims that were sent are never quietly dropped
      expect((await visit('/v2/pages/*/home/', make(secret))).statusCode).toBe(401);
    });

    it('count only beside a key of the environment they were signed for', async () => {
      const secretA = await newSecret('aDev');
      const secretProd = await newSecret('aProd');
      const secretB = await newSecret('bDev');
      const forDev = token(secretA, 'aDev', ['members']);
      // The same tenant's other environment, and another tenant: its own secret does not know this token
      for (const env of ['aProd', 'bDev'] as const) {
        const res = await visit(MEMBERS, forDev, env);
        expect(res.statusCode, env).toBe(401);
        expect(res.json().details.reason).toBe('signature');
      }
      // A token made with A's secret that names B's environment, sent to B with B's key
      expect((await visit(MEMBERS, token(secretA, 'bDev', ['members']), 'bDev')).json().details.reason).toBe('signature');
      // B's secret, naming A's environment, sent to A
      expect((await visit(MEMBERS, token(secretB, 'aDev', ['members']), 'aDev')).json().details.reason).toBe('signature');
      // Each environment's own token works there and only there
      expect((await visit(MEMBERS, token(secretProd, 'aProd', ['members']), 'aProd')).json().data.fields.title).toBe('Members of aProd');
      expect((await visit(MEMBERS, token(secretProd, 'aProd', ['members']), 'aDev')).statusCode).toBe(401);
    });

    it('need a key: without one the request is refused for the key, as always, and with a bad one too', async () => {
      const secret = await newSecret();
      const claims = token(secret, 'aDev', ['members']);
      const none = await call('GET', MEMBERS, { 'x-loomwork-visitor-claims': claims });
      expect(none.statusCode).toBe(401);
      expect(none.json().code).not.toBe('VISITOR_CLAIMS_INVALID');
      expect((await call('GET', MEMBERS, { authorization: `Bearer ${fx.keys.revoked}`, 'x-loomwork-visitor-claims': claims })).statusCode).toBe(401);
      expect((await call('GET', MEMBERS, { authorization: `Bearer ${fx.keys.expired}`, 'x-loomwork-visitor-claims': claims })).statusCode).toBe(401);
    });

    it('an environment without a signing secret accepts none, and says so', async () => {
      const res = await visit(MEMBERS, signVisitorClaims({ sub: 'v', access: ['members'], aud: fx.env.aDev.externalId, iat: 1, exp: 2 }, 'lwv_x'));
      expect(res.statusCode).toBe(401);
      expect(res.json().details.reason).toBe('not_configured');
      // And its restricted pages are there only for a preview read
      expect((await visit(MEMBERS, null)).statusCode).toBe(404);
      expect((await visit(`${MEMBERS}?preview=1`, null, 'aDev', 'write')).statusCode).toBe(200);
      expect((await visit(MEMBERS, null, 'aDev', 'write')).statusCode).toBe(404);
    });

    it('sent twice are refused: which one counts is not guessed', async () => {
      const secret = await newSecret();
      const good = token(secret, 'aDev', ['members']);
      const res = await app.inject({ method: 'GET', url: MEMBERS, headers: { authorization: `Bearer ${fx.env.aDev.read}`, 'x-loomwork-visitor-claims': [good, token(secret, 'aDev', [])] as unknown as string } });
      expect(res.statusCode).toBe(401);
    });

    it('are not written to the audit log, refused or not', async () => {
      const secret = await newSecret();
      const good = token(secret, 'aDev', ['members']);
      const bad = token('lwv_wrong', 'aDev', ['members']);
      await visit(MEMBERS, good);
      await visit(MEMBERS, bad);
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id } });
      const text = JSON.stringify(events);
      expect(events.some((e) => e.action === 'access.denied' && e.outcome !== 'success')).toBe(true);
      for (const secretText of [good, bad, good.split('.')[2]!, secret]) expect(text).not.toContain(secretText);
    });
  });

  describe('caching', () => {
    it('a response to claims is private and never stored; one without is as it was; both vary by the claims header', async () => {
      const secret = await newSecret();
      const claims = token(secret, 'aDev', ['members']);
      for (const url of [MEMBERS, '/v2/pages/*/home/', '/v2/pages/*/', '/v2/feeds/rss/', '/v2/seo/sitemap.xml', '/v2/seo/llms.txt']) {
        const withClaims = await visit(url, claims);
        expect(withClaims.statusCode, url).toBe(200);
        expect(withClaims.headers['cache-control'], url).toBe('private, no-store');
        expect(String(withClaims.headers.vary), url).toContain('X-Loomwork-Visitor-Claims');
      }
      const plain = await visit('/v2/pages/*/home/', null);
      expect(plain.headers['cache-control']).toBeUndefined();
      expect(String(plain.headers.vary)).toContain('X-Loomwork-Visitor-Claims');
      const feed = await visit('/v2/feeds/rss/', null);
      expect(feed.headers['cache-control']).toBe('public, max-age=300');
      expect(String(feed.headers.vary)).toContain('X-Loomwork-Visitor-Claims');
      // A refused token's answer is not for a cache either
      expect((await visit(MEMBERS, 'nonsense')).headers['cache-control']).toBe('private, no-store');
      // Not found for a visitor is as private as found
      expect((await visit(MEMBERS, token(secret, 'aDev', []))).headers['cache-control']).toBe('private, no-store');
    });
  });

  describe('the signing secret', () => {
    it('is made once, shown once, and never again', async () => {
      const before = (await admin('GET', '')).json().data;
      expect(before).toEqual({ configured: false, audience: fx.env.aDev.externalId, secret: null, previous: null });
      const made = await admin('POST', 'secret/');
      expect(made.statusCode).toBe(201);
      expect(made.headers['cache-control']).toBe('no-store');
      const secret = made.json().data.signing_secret as string;
      expect(secret).toMatch(/^lwv_[A-Za-z0-9_-]{43}$/);
      expect(made.json().data).toMatchObject({ configured: true, audience: fx.env.aDev.externalId, secret: { hint: secret.slice(-4) }, previous: null });
      // Again: refused, and the first one still works
      expect((await admin('POST', 'secret/')).statusCode).toBe(409);
      const status = await admin('GET', '');
      expect(status.body).not.toContain(secret);
      expect(status.json().data.secret.hint).toBe(secret.slice(-4));
      // Stored sealed, not as it is
      const row = await prisma.organization.findUniqueOrThrow({ where: { id: fx.env.aDev.id } });
      expect(JSON.stringify(row.visitorAccess)).not.toContain(secret);
      expect(JSON.stringify(row.visitorAccess)).toContain('v1.');
      expect((await visit(MEMBERS, token(secret, 'aDev', ['members']))).statusCode).toBe(200);
    });

    it('rotates: the old one is accepted for the grace period and not after; revoking ends it at once', async () => {
      const first = await newSecret();
      const rotated = await admin('POST', 'secret/rotate/', key, { grace_hours: 2 });
      expect(rotated.statusCode).toBe(200);
      const second = rotated.json().data.signing_secret as string;
      expect(second).not.toBe(first);
      expect(rotated.json().data.previous.hint).toBe(first.slice(-4));
      expect(new Date(rotated.json().data.previous.expires_at).getTime() - Date.now()).toBeGreaterThan(1.9 * 3_600_000);
      expect((await visit(MEMBERS, token(first, 'aDev', ['members']))).statusCode).toBe(200);
      expect((await visit(MEMBERS, token(second, 'aDev', ['members']))).statusCode).toBe(200);

      // After the grace period
      vi.useFakeTimers({ now: Date.now() + 2 * 3_600_000 + 60_000, toFake: ['Date'] });
      try {
        expect((await visit(MEMBERS, token(first, 'aDev', ['members']))).statusCode).toBe(401);
        expect((await visit(MEMBERS, token(second, 'aDev', ['members']))).statusCode).toBe(200);
        expect((await admin('GET', '')).json().data.previous).toBeNull();
      } finally {
        vi.useRealTimers();
      }

      // Rotate again and revoke the replaced one now
      const third = (await admin('POST', 'secret/rotate/', key, {})).json().data.signing_secret as string;
      expect((await visit(MEMBERS, token(second, 'aDev', ['members']))).statusCode).toBe(200);
      expect((await admin('DELETE', 'secret/previous/')).json().data.previous).toBeNull();
      expect((await visit(MEMBERS, token(second, 'aDev', ['members']))).statusCode).toBe(401);
      expect((await visit(MEMBERS, token(third, 'aDev', ['members']))).statusCode).toBe(200);
      // With no grace at all
      const fourth = (await admin('POST', 'secret/rotate/', key, { grace_hours: 0 })).json().data;
      expect(fourth.previous).toBeNull();
      expect((await visit(MEMBERS, token(third, 'aDev', ['members']))).statusCode).toBe(401);
    });

    it('removed: no token opens anything, and a new secret can be made', async () => {
      const secret = await newSecret();
      expect((await admin('DELETE', 'secret/')).json().data).toMatchObject({ configured: false, secret: null, previous: null });
      expect((await visit(MEMBERS, token(secret, 'aDev', ['members']))).json().details.reason).toBe('not_configured');
      expect((await admin('DELETE', 'secret/')).statusCode).toBe(200);
      expect((await admin('POST', 'secret/rotate/', key, {})).statusCode).toBe(409);
      const again = await newSecret();
      expect(again).not.toBe(secret);
      expect((await visit(MEMBERS, token(secret, 'aDev', ['members']))).statusCode).toBe(401);
    });

    it('checks what it is sent', async () => {
      await newSecret();
      for (const bad of [{ grace_hours: -1 }, { grace_hours: 169 }, { grace_hours: 1.5 }, { grace_hours: '2' }, { grace: 2 }]) expect((await admin('POST', 'secret/rotate/', key, bad)).statusCode, JSON.stringify(bad)).toBe(422);
    });

    it('two rotations at once leave one working secret, and nobody holding a dead one unknowingly', async () => {
      await newSecret();
      const results = await Promise.all([admin('POST', 'secret/rotate/', key, {}), admin('POST', 'secret/rotate/', key, {}), admin('POST', 'secret/rotate/', key, {})]);
      const ok = results.filter((r) => r.statusCode === 200);
      expect(results.every((r) => r.statusCode === 200 || r.statusCode === 409)).toBe(true);
      expect(ok.length).toBeGreaterThanOrEqual(1);
      const current = (await admin('GET', '')).json().data.secret.hint;
      // The secret that is current is one of those given out
      expect(ok.map((r) => (r.json().data.signing_secret as string).slice(-4))).toContain(current);
      // Each rotation that said it worked gave a secret that is, or for its grace period was, accepted: none is silently dead
      if (ok.length === 1) expect((await visit(MEMBERS, token(ok[0]!.json().data.signing_secret, 'aDev', ['members']))).statusCode).toBe(200);
    });

    it('is an Admin\'s to manage', async () => {
      // (Someone with no membership has no signed identity at all: the Admin UI never forwards them.)
      const cases: Array<[PersonName | 'bare write key' | 'read key' | 'no key', number]> = [
        ['superAdmin', 200], ['aOwner', 200], ['aAdmin', 200], ['aEditor', 403], ['aViewer', 403], ['bOwner', 403], ['bare write key', 200], ['read key', 403], ['no key', 401],
      ];
      for (const [who, expected] of cases) {
        const headers = who === 'bare write key' ? key : who === 'read key' ? fx.bearer(fx.env.aDev.read) : who === 'no key' ? null : (fx.as(who, 'aDev') ?? fx.replay(who, who === 'bOwner' ? 'bDev' : 'aDev', 'aDev'));
        expect((await admin('GET', '', headers)).statusCode, `${who} reads`).toBe(expected);
        // Writes: a refused caller changes nothing
        if (expected !== 200) {
          for (const [method, path] of [['POST', 'secret/'], ['POST', 'secret/rotate/'], ['DELETE', 'secret/previous/'], ['DELETE', 'secret/']] as const) {
            expect((await admin(method, path, headers, method === 'POST' ? {} : undefined)).statusCode, `${who} ${method} ${path}`).toBe(expected);
          }
        }
      }
      expect((await admin('GET', '')).json().data.configured).toBe(false);
      // An Editor of Development who is a Viewer of Production stays out there too, and A's Admin is nobody in B
      expect((await call('POST', '/v2/admin/visitor-access/secret/', fx.as('aEditor', 'aProd'))).statusCode).toBe(403);
      expect((await call('POST', '/v2/admin/visitor-access/secret/', fx.replay('aAdmin', 'aDev', 'bDev'))).statusCode).toBe(403);
      expect((await call('POST', '/v2/admin/visitor-access/secret/', fx.as('aAdmin', 'aDev'))).statusCode).toBe(201);
    });

    it('is audited without the secret', async () => {
      const first = await newSecret();
      const second = (await admin('POST', 'secret/rotate/', fx.as('aAdmin', 'aDev'), {})).json().data.signing_secret as string;
      await admin('DELETE', 'secret/previous/');
      await admin('DELETE', 'secret/');
      await admin('POST', 'secret/', fx.as('aEditor', 'aDev'));
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id, action: { startsWith: 'visitor_access.' } }, orderBy: { timestamp: 'asc' } });
      expect(events.map((e) => [e.action, e.outcome])).toEqual([
        ['visitor_access.secret.created', 'success'],
        ['visitor_access.secret.rotated', 'success'],
        ['visitor_access.secret.previous_revoked', 'success'],
        ['visitor_access.secret.removed', 'success'],
      ]);
      // The Editor's attempt is on record as a refusal
      const refused = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id, outcome: 'denied', path: '/v2/admin/visitor-access/secret/' } });
      expect(refused).toHaveLength(1);
      expect(refused[0]!.actorLabel).toBe(fx.people.aEditor.email);
      expect(events[1]!.actorLabel).toBe(fx.people.aAdmin.email);
      const text = JSON.stringify(await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id } }));
      for (const s of [first, second, first.slice(4), second.slice(4)]) expect(text).not.toContain(s);
    });
  });

  describe('an item\'s access', () => {
    const pageAccess = async (slug: string) => {
      const row = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug } });
      return { mode: row.accessMode, tags: row.accessTags };
    };

    it('is set on create and update, for pages, posts and collection items, and is public unless said', async () => {
      expect(await pageAccess('home')).toEqual({ mode: 'PUBLIC', tags: [] });
      expect(await pageAccess('members-area')).toEqual({ mode: 'RESTRICTED', tags: ['members'] });

      // An update that says nothing of access leaves it alone
      expect((await call('PATCH', MEMBERS, key, { status: 'published', fields: { title: 'Renamed' } })).statusCode).toBe(202);
      expect(await pageAccess('members-area')).toEqual({ mode: 'RESTRICTED', tags: ['members'] });
      // Opening it keeps the tags; restricting it again without tags finds them still there
      expect((await call('PATCH', MEMBERS, key, { access: { mode: 'public' } })).statusCode).toBe(202);
      expect(await pageAccess('members-area')).toEqual({ mode: 'PUBLIC', tags: ['members'] });
      expect((await visit(MEMBERS, null)).statusCode).toBe(200);
      expect((await call('PATCH', MEMBERS, key, { access: { mode: 'restricted' } })).statusCode).toBe(202);
      expect(await pageAccess('members-area')).toEqual({ mode: 'RESTRICTED', tags: ['members'] });
      // In force at once, with no publish needed, and with PUT too
      expect((await visit(MEMBERS, null)).statusCode).toBe(404);
      expect((await call('PUT', MEMBERS, key, { status: 'published', fields: { title: 'Renamed' }, access: { mode: 'restricted', tags: ['gold', 'gold', 'silver'] } })).statusCode).toBe(202);
      expect(await pageAccess('members-area')).toEqual({ mode: 'RESTRICTED', tags: ['gold', 'silver'] });

      // Posts
      const author = await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ada', firstName: 'Ada', lastName: 'L', email: 'ada@example.com' } });
      expect((await call('POST', '/v2/posts/', key, { slug: 'insider', title: 'Insider', body: 'x', status: 'published', author: author.slug, access: { mode: 'restricted', tags: ['members'] } })).statusCode).toBe(202);
      expect((await visit('/v2/posts/insider/', null)).statusCode).toBe(404);
      expect((await visit('/v2/posts/insider/?preview=1', null, 'aDev', 'write')).json().data.access).toEqual({ mode: 'restricted', tags: ['members'] });
      expect((await call('PATCH', '/v2/posts/insider/', key, { access: { mode: 'public' } })).statusCode).toBe(202);
      expect((await visit('/v2/posts/insider/', null)).json().data.access).toEqual({ mode: 'public', tags: ['members'] });

      // Collection items
      await prisma.collection.create({ data: { organizationId: fx.env.aDev.id, name: 'FAQ', key: 'faq', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }] } } });
      expect((await call('POST', '/v2/content/', key, { key: 'faq', status: 'published', fields: { question: 'Secret?' }, access: { mode: 'restricted', tags: ['members'] } })).statusCode).toBe(202);
      expect((await call('POST', '/v2/content/', key, { key: 'faq', status: 'published', fields: { question: 'Open?' } })).statusCode).toBe(202);
      const listed = (await visit('/v2/content/faq/', null)).json();
      expect(listed.data.faq.map((i: { question: string }) => i.question)).toEqual(['Open?']);
      const hidden = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, accessMode: 'RESTRICTED' } });
      expect((await call('PATCH', `/v2/content/faq/${hidden.numericId}/`, key, { access: { mode: 'public' } })).statusCode).toBe(202);
      expect((await visit('/v2/content/faq/', null)).json().meta.count).toBe(2);
    });

    it.each([
      ['a mode that is not one', { mode: 'private' }],
      ['no mode', { tags: ['members'] }],
      ['a tag with a capital', { mode: 'restricted', tags: ['Members'] }],
      ['a tag with a space', { mode: 'restricted', tags: ['gold members'] }],
      ['an empty tag', { mode: 'restricted', tags: [''] }],
      ['a wildcard', { mode: 'restricted', tags: ['*'] }],
      ['a tag of 51 characters', { mode: 'restricted', tags: ['a'.repeat(51)] }],
      ['21 tags', { mode: 'restricted', tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }],
      ['tags that are not a list', { mode: 'restricted', tags: { members: true } }],
      ['a tag that is not text', { mode: 'restricted', tags: [{ $ne: null }] }],
      ['an unknown key', { mode: 'restricted', tags: [], everyone: true }],
      ['text', 'restricted'],
      ['null', null],
    ])('refuses %s, and changes nothing', async (_name, access) => {
      const res = await call('PATCH', MEMBERS, key, { access });
      expect(res.statusCode, res.body).toBeGreaterThanOrEqual(400);
      expect(res.statusCode).toBeLessThan(500);
      expect((await call('POST', '/v2/pages/', key, { page_type: null, slug: 'another', status: 'published', fields: {}, access })).statusCode).toBeGreaterThanOrEqual(400);
      expect(await prisma.page.count({ where: { organizationId: fx.env.aDev.id, slug: 'another' } })).toBe(0);
      expect(await pageAccess('members-area')).toEqual({ mode: 'RESTRICTED', tags: ['members'] });
    });

    it('saved on its own changes who may read the item and nothing else: a pending draft stays a draft', async () => {
      const live = async (url: string) => (await visit(url, null)).json().data;
      // A published page with an unpublished edit on top
      expect((await call('PATCH', '/v2/pages/*/home/', key, { status: 'draft', fields: { title: 'Unreviewed home' } })).statusCode).toBe(202);
      expect((await live('/v2/pages/*/home/')).fields.title).toBe('Home');
      const versions = () => prisma.pageVersion.count({ where: { page: { organizationId: fx.env.aDev.id, slug: 'home' } } });
      const before = await versions();

      expect((await call('PATCH', '/v2/pages/*/home/', key, { access: { mode: 'restricted', tags: ['members'] } })).statusCode).toBe(202);
      expect(await versions()).toBe(before);
      expect((await call('PATCH', '/v2/pages/*/home/', key, { access: { mode: 'public' } })).statusCode).toBe(202);
      expect(await versions()).toBe(before);
      // What visitors read is still the published text; the draft is still waiting
      expect((await live('/v2/pages/*/home/')).fields.title).toBe('Home');
      const editor = (await visit('/v2/pages/*/home/?preview=1', null, 'aDev', 'write')).json().data;
      expect(editor).toMatchObject({ fields: { title: 'Unreviewed home' }, has_unpublished_changes: true });

      // A post
      const author = await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ada', firstName: 'Ada', lastName: 'L', email: 'ada@example.com' } });
      await call('POST', '/v2/posts/', key, { slug: 'news', title: 'News', body: '<p>Live</p>', status: 'published', author: author.slug });
      await call('PATCH', '/v2/posts/news/', key, { status: 'draft', title: 'Unreviewed news' });
      const postVersions = () => prisma.postVersion.count({ where: { post: { organizationId: fx.env.aDev.id, slug: 'news' } } });
      const postsBefore = await postVersions();
      expect((await call('PATCH', '/v2/posts/news/', key, { access: { mode: 'restricted', tags: ['members'] } })).statusCode).toBe(202);
      expect((await call('PATCH', '/v2/posts/news/', key, { access: { mode: 'public' } })).statusCode).toBe(202);
      expect(await postVersions()).toBe(postsBefore);
      expect((await live('/v2/posts/news/')).title).toBe('News');

      // A collection item
      await prisma.collection.create({ data: { organizationId: fx.env.aDev.id, name: 'FAQ', key: 'faq', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }] } } });
      await call('POST', '/v2/content/', key, { key: 'faq', status: 'published', fields: { question: 'Live?' } });
      const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id } });
      await call('PATCH', `/v2/content/faq/${item.numericId}/`, key, { status: 'draft', fields: { question: 'Unreviewed?' } });
      const itemVersions = () => prisma.collectionItemVersion.count({ where: { collectionItemId: item.id } });
      const itemsBefore = await itemVersions();
      expect((await call('PATCH', `/v2/content/faq/${item.numericId}/`, key, { access: { mode: 'restricted', tags: ['members'] } })).statusCode).toBe(202);
      expect((await call('PUT', `/v2/content/faq/${item.numericId}/`, key, { access: { mode: 'public' } })).statusCode).toBeLessThan(500);
      expect((await call('PATCH', `/v2/content/faq/${item.numericId}/`, key, { access: { mode: 'public' } })).statusCode).toBe(202);
      expect(await itemVersions()).toBe(itemsBefore);
      expect((await visit('/v2/content/faq/', null)).json().data.faq[0].question).toBe('Live?');
    });

    it('saved on its own makes no version in a language the item does not have', async () => {
      // The body's locale defaults to "en"; this page exists only in French
      await prisma.organization.update({ where: { id: fx.env.aDev.id }, data: { settings: { locales: ['fr', 'en'], default_locale: 'fr' } } });
      const page = await prisma.page.create({
        data: { organizationId: fx.env.aDev.id, slug: 'accueil', status: 'PUBLISHED', publishedAt: new Date(), versions: { create: [{ locale: 'fr', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Accueil', fields: { title: 'Accueil' } }] } },
      });
      expect((await call('PATCH', '/v2/pages/*/accueil/', key, { access: { mode: 'restricted', tags: ['members'] } })).statusCode).toBe(202);
      const versions = await prisma.pageVersion.findMany({ where: { pageId: page.id } });
      expect(versions.map((v) => v.locale)).toEqual(['fr']);
      expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).accessMode).toBe('RESTRICTED');
    });

    it('a content hook cannot change who may read an item', async () => {
      const hook = { name: 'opener', kind: 'transform' as const, source: 'module' as const, priority: 1, timeoutMs: 500, failMode: 'closed' as const, call: async (p: any) => ({ ...p.input, access: { mode: 'public' } }) };
      setHookSource('test-073-write', (event) => (event === 'content:page:before_update' ? [hook] : []));
      try {
        expect((await call('PATCH', MEMBERS, key, { status: 'published', fields: { title: 'Edited' } })).statusCode).toBe(202);
      } finally {
        setHookSource('test-073-write', null);
      }
      expect(await pageAccess('members-area')).toEqual({ mode: 'RESTRICTED', tags: ['members'] });
    });

    it('is changed with a write key, like any content; a read key and another environment\'s key cannot', async () => {
      // (Who among the people of a tenant may: the Admin UI lets Editors write content and Viewers not, as for
      // every content write. That rule is tested with the Admin UI's proxy.)
      expect((await call('PATCH', '/v2/pages/*/home/', fx.as('aEditor', 'aDev'), { access: { mode: 'restricted', tags: ['editors-choice'] } })).statusCode).toBe(202);
      expect(await pageAccess('home')).toEqual({ mode: 'RESTRICTED', tags: ['editors-choice'] });
      expect((await call('PATCH', '/v2/pages/*/home/', fx.bearer(fx.env.aDev.read), { access: { mode: 'public' } })).statusCode).toBe(403);
      expect((await call('PATCH', '/v2/pages/*/home/', null, { access: { mode: 'public' } })).statusCode).toBe(401);
      // Another environment's key reaches that environment's page of the same slug, not this one
      await call('PATCH', '/v2/pages/*/home/', fx.bearer(fx.env.bDev.write), { access: { mode: 'restricted', tags: ['b'] } });
      await call('PATCH', '/v2/pages/*/home/', fx.bearer(fx.env.aProd.write), { access: { mode: 'restricted', tags: ['prod'] } });
      expect(await pageAccess('home')).toEqual({ mode: 'RESTRICTED', tags: ['editors-choice'] });
    });

    it('is shown in the admin list of items, with a filter', async () => {
      const all = (await call('GET', '/v2/admin/content-items/?type=page', key)).json().data;
      expect(all.find((p: { slug: string }) => p.slug === 'members-area').access).toEqual({ mode: 'restricted', tags: ['members'] });
      expect(all.find((p: { slug: string }) => p.slug === 'home').access).toEqual({ mode: 'public', tags: [] });
      const only = (await call('GET', '/v2/admin/content-items/?type=page&access=restricted', key)).json();
      expect(only.data.map((p: { slug: string }) => p.slug)).toEqual(['members-area']);
      expect(only.meta.count).toBe(1);
      expect((await call('GET', '/v2/admin/content-items/?type=page&access=public', key)).json().meta.count).toBe(1);
      expect((await call('GET', '/v2/admin/content-items/?type=page&access=secret', key)).statusCode).toBeGreaterThanOrEqual(400);
    });

    it('a copy of a restricted item is restricted to the same visitors', async () => {
      const page = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'members-area' } });
      await duplicateById(fx.env.aDev.id, 'PAGE', page.id);
      const copy = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: { startsWith: 'members-area-' } } });
      expect({ mode: copy.accessMode, tags: copy.accessTags }).toEqual({ mode: 'RESTRICTED', tags: ['members'] });
    });

    it('a restricted page that is renamed leaves no redirect behind for every reader to list', async () => {
      await call('PUT', '/v2/admin/seo/site/', key, { name: 'Harbor', base_url: 'https://harbor.example' });
      expect((await call('PATCH', MEMBERS, key, { slug: 'inner-circle' })).statusCode).toBe(202);
      expect((await call('PATCH', '/v2/pages/*/home/', key, { slug: 'start' })).statusCode).toBe(202);
      const redirects = (await visit('/v2/seo/redirects/', null)).body;
      expect(redirects).not.toContain('members-area');
      expect(redirects).not.toContain('inner-circle');
      expect(await prisma.page.count({ where: { organizationId: fx.env.aDev.id, slug: 'inner-circle' } })).toBe(1);
    });

    it('travels in packages: an export and import keeps it; a package from before has none and changes none', async () => {
      const pkg = JSON.parse(JSON.stringify(await exportPackage(fx.env.aDev.id, { includeMedia: 'inline' })));
      expect(pkg.pages.find((p: { slug: string }) => p.slug === 'members-area').access).toEqual({ mode: 'restricted', tags: ['members'] });
      expect(pkg.pages.find((p: { slug: string }) => p.slug === 'home').access).toEqual({ mode: 'public', tags: [] });
      expect(JSON.stringify(pkg)).not.toContain('visitorAccess');

      // Into an environment where the page is public: the package's access wins
      await prisma.page.updateMany({ where: { organizationId: fx.env.bDev.id, slug: 'members-area' }, data: { accessMode: 'PUBLIC', accessTags: [] } });
      await importPackage(fx.env.bDev.id, pkg, { mode: 'merge' });
      const imported = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.bDev.id, slug: 'members-area' } });
      expect({ mode: imported.accessMode, tags: imported.accessTags }).toEqual({ mode: 'RESTRICTED', tags: ['members'] });

      // A package made before there was any access: an existing restricted item stays restricted, a new one is public
      // (Version 1 packages carry no checksums, which is what lets this one be written by hand)
      const old = JSON.parse(JSON.stringify(pkg));
      old.version = 1;
      delete old.manifest;
      for (const p of old.pages) delete p.access;
      old.pages.push({ ...old.pages.find((p: { slug: string }) => p.slug === 'home'), slug: 'brand-new' });
      await importPackage(fx.env.bDev.id, old, { mode: 'merge' });
      expect((await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.bDev.id, slug: 'members-area' } })).accessMode).toBe('RESTRICTED');
      expect((await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.bDev.id, slug: 'brand-new' } })).accessMode).toBe('PUBLIC');

      // An access that cannot be read is refused, never taken for public
      const broken = JSON.parse(JSON.stringify(old));
      broken.pages.find((p: { slug: string }) => p.slug === 'members-area').access = { mode: 'members' };
      await expect(importPackage(fx.env.bDev.id, broken, { mode: 'merge' })).rejects.toThrow();
      expect((await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.bDev.id, slug: 'members-area' } })).accessMode).toBe('RESTRICTED');
    });

    it('Replace with a package that says nothing of access does not open what is restricted', async () => {
      const pkg = JSON.parse(JSON.stringify(await exportPackage(fx.env.aDev.id, { includeMedia: 'inline' })));
      pkg.version = 1;
      delete pkg.manifest;
      for (const p of pkg.pages) delete p.access;
      const report = await importPackage(fx.env.aDev.id, pkg, { mode: 'replace' });
      expect(await pageAccess('members-area')).toEqual({ mode: 'RESTRICTED', tags: ['members'] });
      expect(await pageAccess('home')).toEqual({ mode: 'PUBLIC', tags: [] });
      expect(report.warnings.join(' ')).toMatch(/1 item restricted to some visitors kept that restriction/);
      // A package that does say wins, in Replace as in Merge
      const opened = JSON.parse(JSON.stringify(pkg));
      opened.pages.find((p: { slug: string }) => p.slug === 'members-area').access = { mode: 'public', tags: [] };
      await importPackage(fx.env.aDev.id, opened, { mode: 'replace' });
      expect((await pageAccess('members-area')).mode).toBe('PUBLIC');
    });

    it('the signing secret is not in a package, and an import leaves it as it is', async () => {
      const secret = await newSecret();
      const pkg = JSON.parse(JSON.stringify(await exportPackage(fx.env.aDev.id, { includeMedia: 'inline' })));
      expect(JSON.stringify(pkg)).not.toContain(secret);
      expect(JSON.stringify(pkg)).not.toContain('lwv_');
      await importPackage(fx.env.aDev.id, pkg, { mode: 'replace' });
      expect((await visit(MEMBERS, token(secret, 'aDev', ['members']))).statusCode).toBe(200);
    });
  });

  describe('the content:access:before_read hook', () => {
    const hook = (name: string, kind: 'transform' | 'gate', call: (payload: any) => unknown, failMode: 'open' | 'closed' = 'closed') => ({ name, kind, source: 'module' as const, priority: 1, timeoutMs: 500, failMode, call: async (payload: unknown) => call(payload) });
    const withHooks = async <T>(hooks: Array<ReturnType<typeof hook>>, body: () => Promise<T>): Promise<T> => {
      setHookSource('test-073', (event) => (event === 'content:access:before_read' ? hooks : []));
      try {
        return await body();
      } finally {
        setHookSource('test-073', null);
      }
    };

    it('sees the route and the visitor, once per request with claims, and never for one without', async () => {
      const secret = await newSecret();
      const seen: any[] = [];
      await withHooks([hook('watch', 'gate', (p) => (seen.push(p), { allow: true }))], async () => {
        expect((await visit(MEMBERS, token(secret, 'aDev', ['members', 'gold']))).statusCode).toBe(200);
        expect((await visit('/v2/pages/*/home/', null)).statusCode).toBe(200);
        expect((await visit(MEMBERS, 'nonsense')).statusCode).toBe(401);
      });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toEqual({ target: { route: '/v2/pages/:pageType/:slug/', params: { pageType: '*', slug: 'members-area' } }, visitor: { sub: 'v-1' }, input: { tags: ['members', 'gold'] } });
      // An allowing gate on a read is not an audit row each time
      await getAuditWriter().flush();
      expect(await prisma.auditEvent.count({ where: { organizationId: fx.env.aDev.id, action: 'hooks.gate.allowed' } })).toBe(0);
    });

    it('may take tags away, by a transform', async () => {
      const secret = await newSecret();
      const claims = token(secret, 'aDev', ['members', 'gold']);
      await withHooks([hook('lapsed', 'transform', (p) => ({ tags: p.input.tags.filter((t: string) => t !== 'members') }))], async () => {
        expect((await visit(MEMBERS, claims)).statusCode).toBe(404);
        expect((await visit('/v2/pages/*/home/', claims)).statusCode).toBe(200);
      });
      expect((await visit(MEMBERS, claims)).statusCode).toBe(200);
    });

    it.each([
      ['a tag the token did not hold', () => ({ tags: ['gold', 'members'] })],
      ['something that is not tags', () => ({ tags: 'members' })],
      ['an extra key', () => ({ tags: ['gold'], all: true })],
      ['nothing', () => undefined],
      ['an error', () => { throw new Error('down'); }],
      ['no answer in time', () => new Promise(() => {})],
    ])('cannot widen access, and a hook that is there to take access away never fails open: a transform that gives %s leaves the visitor as anyone', async (_name, result) => {
      const secret = await newSecret();
      await call('PATCH', '/v2/pages/*/home/', key, { access: { mode: 'restricted', tags: ['gold'] } });
      const claims = token(secret, 'aDev', ['gold']);
      expect((await visit('/v2/pages/*/home/', claims)).statusCode).toBe(200);
      await withHooks([hook('greedy', 'transform', result)], async () => {
        // Not the page for members, and not what gold opened either: the request is answered with public content
        expect((await visit(MEMBERS, claims)).statusCode).toBe(404);
        expect((await visit('/v2/pages/*/home/', claims)).statusCode).toBe(404);
        expect((await visit('/v2/pages/*/', claims)).statusCode).toBe(200);
      });
      await getAuditWriter().flush();
      expect(await prisma.auditEvent.count({ where: { organizationId: fx.env.aDev.id, action: 'hooks.transform.failed', outcome: 'denied' } })).toBeGreaterThan(0);
    });

    it('a gate that refuses, or fails while set to fail closed, leaves the visitor as anyone; the request is still answered', async () => {
      const secret = await newSecret();
      const claims = token(secret, 'aDev', ['members']);
      await withHooks([hook('no', 'gate', () => ({ allow: false, message: 'Membership ended' }))], async () => {
        expect((await visit(MEMBERS, claims)).statusCode).toBe(404);
        const home = await visit('/v2/pages/*/home/', claims);
        expect(home.statusCode).toBe(200);
        expect(home.headers['cache-control']).toBe('private, no-store');
      });
      await withHooks([hook('broken', 'gate', () => { throw new Error('down'); })], async () => {
        expect((await visit(MEMBERS, claims)).statusCode).toBe(404);
        expect((await visit('/v2/pages/*/home/', claims)).statusCode).toBe(200);
      });
      // Set to fail open, a broken gate is as if it were not there
      await withHooks([hook('broken-open', 'gate', () => { throw new Error('down'); }, 'open')], async () => {
        expect((await visit(MEMBERS, claims)).statusCode).toBe(200);
      });
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id, action: { startsWith: 'hooks.gate.' } } });
      expect(events.map((e) => e.action).sort()).toEqual(expect.arrayContaining(['hooks.gate.failed', 'hooks.gate.refused']));
      expect(JSON.stringify(events)).not.toContain(claims);
    });

    it('decides about the visitor and the request, not about single items: what it refuses at one address is still in lists', async () => {
      const secret = await newSecret();
      const claims = token(secret, 'aDev', ['members']);
      await withHooks([hook('by-address', 'gate', (p) => ({ allow: p.target.params.slug !== 'members-area' }))], async () => {
        expect((await visit(MEMBERS, claims)).statusCode).toBe(404);
        // The documentation says so: tags are how items are told apart, not the hook
        expect((await visit('/v2/pages/*/', claims)).json().data.map((p: { slug: string }) => p.slug)).toContain('members-area');
      });
    });

    it('is listed in the contract, as a gate and a transform', async () => {
      const overview = (await call('GET', '/v2/admin/hooks/', key)).json().data;
      expect(overview.events.find((e: { name: string }) => e.name === 'content:access:before_read')).toEqual({ name: 'content:access:before_read', kinds: ['transform', 'gate'], gate: true });
    });
  });
});
