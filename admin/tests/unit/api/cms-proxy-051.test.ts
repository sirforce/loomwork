/**
 * The content proxy and the routes of spec 051 (workflow, bulk operations, preview links), against the shared
 * authorization fixture: every person, in every environment, on every route.
 *
 * A person below the role is refused here with 403 and the content API is never called. When a request is
 * forwarded it goes with the environment's write key and says who the person is and what role they hold in that
 * environment, signed. The signature is checked with the API's own verifier, so the two sides cannot drift.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { EnvName, PersonName, Role } from '../../fixtures/access';

const SECRET = 'cms-proxy-051-provisioning-secret-0123456789abcdef';
const who = vi.hoisted(() => ({ person: 'aEditor' as string, env: 'aDev' as string }));

vi.mock('../../../src/lib/db', async () => {
  const { accessPrisma } = await import('../../fixtures/access');
  return { prisma: accessPrisma() };
});
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', async () => {
  const { PEOPLE } = await import('../../fixtures/access');
  return { auth: { api: { getSession: vi.fn(async () => ({ user: { id: PEOPLE[who.person as PersonName].id, email: PEOPLE[who.person as PersonName].email }, session: { id: 's-1' } })) } } };
});
vi.mock('../../../src/lib/active-environment', async () => {
  const { ENVIRONMENTS } = await import('../../fixtures/access');
  return {
    // Whatever environment the session points at: the role check below is what has to refuse
    getActiveEnvironmentApiKey: vi.fn(async (_s: string | undefined, _u: string, write = false) => ({
      apiKey: `${write ? 'cms_write_' : 'cms_read_'}${who.env === 'aDev' ? 'a' : who.env === 'aProd' ? 'b' : 'c'}`.padEnd(42, '0'),
      tenantId: ENVIRONMENTS[who.env as EnvName].tenantId,
      environmentId: ENVIRONMENTS[who.env as EnvName].id,
    })),
  };
});

import { GET, POST, PATCH, DELETE } from '../../../src/app/api/cms/[...path]/route';
import { ENVIRONMENTS, ENV_NAMES, PEOPLE, PERSON_NAMES, effectiveRole, holds } from '../../fixtures/access';
import { cmsRequiredRole } from '../../../src/lib/cms-proxy-rules';
import { cmsNeedsWriteKey } from '../../../src/lib/proxy-path';
import { visitorBlockReason } from '../../../src/lib/demo-visitor';
// The API's verifier, so the Admin UI's signature is tested against what will really check it
import { namedIdentity, namedActor } from '../../../../api/src/shared/audit/actor-signature';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
const HANDLERS = { GET, POST, PATCH, DELETE };

const ROUTES: Array<{ method: Method; path: string[]; min: Role; body?: object }> = [
  { method: 'GET', path: ['workflows'], min: 'VIEWER' },
  { method: 'POST', path: ['workflows'], min: 'ADMIN', body: { name: 'Review' } },
  { method: 'GET', path: ['workflows', 'w1'], min: 'VIEWER' },
  { method: 'PATCH', path: ['workflows', 'w1'], min: 'ADMIN', body: { is_active: false } },
  { method: 'DELETE', path: ['workflows', 'w1'], min: 'ADMIN' },
  { method: 'GET', path: ['workflows', 'my-assignments'], min: 'VIEWER' },
  { method: 'GET', path: ['content', 'page', 'p1', 'workflow'], min: 'VIEWER' },
  { method: 'POST', path: ['content', 'page', 'p1', 'workflow', 'start'], min: 'EDITOR', body: {} },
  { method: 'POST', path: ['content', 'page', 'p1', 'workflow', 'action'], min: 'EDITOR', body: { action: 'approve' } },
  { method: 'POST', path: ['content', 'page', 'p1', 'workflow', 'reassign'], min: 'ADMIN', body: { assign_to_user_id: 'usr_a_owner' } },
  { method: 'POST', path: ['content', 'page', 'p1', 'workflow', 'notify'], min: 'EDITOR', body: { emails: ['owner@a.test'] } },
  // Spec 071: review notes. The proxy lets Viewers through; the API decides the rest from the signed identity
  { method: 'GET', path: ['content', 'page', 'p1', 'notes'], min: 'VIEWER' },
  { method: 'POST', path: ['content', 'page', 'p1', 'notes'], min: 'VIEWER', body: { type: 'bug', body: 'x' } },
  { method: 'POST', path: ['content', 'post', 'p1', 'notes', 'n1', 'replies'], min: 'VIEWER', body: { body: 'x' } },
  { method: 'PATCH', path: ['content', 'page', 'p1', 'notes', 'n1'], min: 'VIEWER', body: { body: 'x' } },
  { method: 'POST', path: ['content', 'page', 'p1', 'notes', 'n1', 'resolve'], min: 'VIEWER', body: {} },
  { method: 'DELETE', path: ['content', 'collection_item', 'i1', 'notes', 'n1'], min: 'VIEWER' },
  { method: 'GET', path: ['admin', 'content-notes', 'summary'], min: 'VIEWER' },
  { method: 'GET', path: ['admin', 'content-notes', 'mentionable'], min: 'VIEWER' },
  { method: 'POST', path: ['content', 'page', 'p1', 'workflow', 'cancel'], min: 'EDITOR', body: {} },
  // Spec 083, step 2: schedules. Viewers read them; Editors make and cancel them
  { method: 'GET', path: ['content', 'page', 'p1', 'schedule'], min: 'VIEWER' },
  { method: 'POST', path: ['content', 'page', 'p1', 'schedule'], min: 'EDITOR', body: { schedule_type: 'one_time', publish_at: '2031-01-05T09:00:00Z' } },
  { method: 'DELETE', path: ['content', 'page', 'p1', 'schedule'], min: 'EDITOR' },
  { method: 'GET', path: ['content', 'post', 'p1', 'schedule'], min: 'VIEWER' },
  { method: 'POST', path: ['content', 'collection_item', 'i1', 'schedule'], min: 'EDITOR', body: { schedule_type: 'one_time', publish_at: '2031-01-05T09:00:00Z' } },
  { method: 'GET', path: ['schedules'], min: 'VIEWER' },
  { method: 'POST', path: ['bulk'], min: 'EDITOR', body: { operation: 'publish', content_type: 'page', content_ids: ['p1'] } },
  { method: 'GET', path: ['bulk'], min: 'VIEWER' },
  { method: 'GET', path: ['bulk', 'b1'], min: 'VIEWER' },
  { method: 'POST', path: ['bulk', 'b1', 'cancel'], min: 'EDITOR' },
  { method: 'GET', path: ['bulk', 'b1', 'download'], min: 'ADMIN' },
  { method: 'POST', path: ['content', 'page', 'p1', 'preview'], min: 'EDITOR', body: { access_type: 'public' } },
  { method: 'GET', path: ['content', 'page', 'p1', 'preview'], min: 'VIEWER' },
  { method: 'GET', path: ['preview', 'l1'], min: 'VIEWER' },
  // Spec 083: by id, without the link's password: Editors. A team link by its address: every member
  { method: 'GET', path: ['preview', 'l1', 'content'], min: 'EDITOR' },
  { method: 'POST', path: ['preview', 'open'], min: 'VIEWER', body: { token: 'x'.repeat(43) } },
  { method: 'POST', path: ['preview', 'open', 'feedback'], min: 'VIEWER', body: { token: 'x'.repeat(43), feedback: 'approved' } },
  { method: 'DELETE', path: ['preview', 'l1'], min: 'EDITOR' },
  // Spec 067: hooks. A gate can refuse the environment's work and holds a signing secret: Admins only, reads included
  { method: 'GET', path: ['admin', 'hooks'], min: 'ADMIN' },
  { method: 'POST', path: ['admin', 'hooks', 'gates'], min: 'ADMIN', body: { name: 'Legal', url: 'https://gate.example/check' } },
  { method: 'GET', path: ['admin', 'hooks', 'gates', 'g1'], min: 'ADMIN' },
  { method: 'PATCH', path: ['admin', 'hooks', 'gates', 'g1'], min: 'ADMIN', body: { is_active: false } },
  { method: 'DELETE', path: ['admin', 'hooks', 'gates', 'g1'], min: 'ADMIN' },
  { method: 'POST', path: ['admin', 'hooks', 'gates', 'g1', 'rotate-secret'], min: 'ADMIN' },
  { method: 'POST', path: ['admin', 'hooks', 'gates', 'g1', 'test'], min: 'ADMIN', body: {} },
];

const call = (route: (typeof ROUTES)[number], env: EnvName, body: object | undefined = route.body) =>
  HANDLERS[route.method](
    new NextRequest(`http://localhost:3801/api/cms/${route.path.join('/')}/`, {
      method: route.method,
      headers: { 'content-type': 'application/json', 'x-loomwork-environment': ENVIRONMENTS[env].id },
      ...(body !== undefined && route.method !== 'GET' && route.method !== 'DELETE' && { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ path: [...route.path] }) }
  );

describe('CMS proxy: workflow, bulk operations and preview links', () => {
  const fetchMock = vi.fn();
  const sent = () => {
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    const headers = Object.fromEntries(Object.entries(init.headers).map(([k, v]) => [k.toLowerCase(), v]));
    return { url: new URL(url), method: init.method, headers, body: init.body };
  };

  beforeEach(() => {
    vi.stubEnv('PROVISIONING_SECRET', SECRET);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe.each(ROUTES)('$method $path', (route) => {
    it.each(PERSON_NAMES.flatMap((person) => ENV_NAMES.map((env) => ({ person, env }))))('$person in $env', async ({ person, env }) => {
      who.person = person;
      who.env = env;
      const p = PEOPLE[person];
      const role = effectiveRole(person, env);
      const read = route.method === 'GET';
      const previewLinks = route.path[0] === 'preview' || route.path[3] === 'preview';
      const exportFile = route.path[2] === 'download';
      const expected = holds(role, route.min) && !(p.isDemoVisitor && (!read || previewLinks || exportFile));

      // A reassignment names someone who can act in that environment (its own checks are tested below)
      const body = route.path[4] === 'reassign' ? { assign_to_user_id: env === 'bDev' ? 'usr_b_owner' : 'usr_a_owner' } : route.path[4] === 'notify' ? { emails: [env === 'bDev' ? 'owner@b.test' : 'owner@a.test'] } : route.body;
      const res = await call(route, env, body);

      if (!expected) {
        expect(res.status).toBe(403);
        // Refused here: the content API never hears of it
        expect(fetchMock).not.toHaveBeenCalled();
        const text = await res.text();
        expect(text).not.toContain('cms_write_');
        return;
      }

      expect(res.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const out = sent();
      expect(`${out.method} ${out.url.pathname}`).toBe(`${route.method} /v2/${route.path.join('/')}/`);
      // Always the write key, even to read: review state and preview links are unpublished information
      expect(out.headers.authorization).toMatch(/^Bearer cms_write_/);
      expect(out.url.search).toBe('');

      // Who they are and what they hold here, as the API will read it
      const identity = namedIdentity({ headers: out.headers, organization: { externalId: ENVIRONMENTS[env].id } } as never, { NODE_ENV: 'production', PROVISIONING_SECRET: SECRET });
      expect(identity).toEqual({ email: p.email, id: p.id, role, superAdmin: p.isSuperAdmin });
      // ... and says nothing in any other environment
      for (const other of ENV_NAMES.filter((e) => e !== env)) {
        expect(namedIdentity({ headers: out.headers, organization: { externalId: ENVIRONMENTS[other].id } } as never, { NODE_ENV: 'production', PROVISIONING_SECRET: SECRET })).toBeUndefined();
      }
      // The audit log still gets the name from the same header
      expect(namedActor({ headers: out.headers } as never, { NODE_ENV: 'production', PROVISIONING_SECRET: SECRET })).toBe(p.email);
      expect(out.headers['x-loomwork-mask-personal-data']).toBe(p.isDemoVisitor ? 'true' : undefined);
    });
  });

  it('covers every person in every environment on every route, with both outcomes', () => {
    const cases = ROUTES.length * PERSON_NAMES.length * ENV_NAMES.length;
    expect(cases).toBe(45 * 8 * 3);
    const allowed = ROUTES.flatMap((r) => PERSON_NAMES.flatMap((p) => ENV_NAMES.filter((e) => holds(effectiveRole(p, e), r.min)))).length;
    expect(allowed).toBeGreaterThan(100);
    expect(cases - allowed).toBeGreaterThan(100);
  });

  describe('reassigning to a person', () => {
    const reassign = ROUTES.find((r) => r.path[4] === 'reassign')!;
    const as = (person: PersonName, env: EnvName, body: object) => {
      who.person = person;
      who.env = env;
      return call(reassign, env, body);
    };

    it('forwards a member who can act, with the address from our own records', async () => {
      const res = await as('aAdmin', 'aDev', { assign_to_user_id: 'usr_a_editor', assign_to_email: 'someone-else@evil.test', comment: 'Yours' });
      expect(res.status).toBe(200);
      expect(JSON.parse(sent().body as string)).toEqual({ assign_to_user_id: 'usr_a_editor', assign_to_email: 'editor@a.test', comment: 'Yours' });
      fetchMock.mockClear();
      expect((await as('aOwner', 'aDev', { assign_to_user_id: 'usr_super' })).status).toBe(200);
    });

    it('refuses anyone who could not act on it there, with one answer, and calls nothing', async () => {
      const refusals: Array<[EnvName, string]> = [
        ['aDev', 'usr_a_viewer'], // a Viewer can never act
        ['aDev', 'usr_demo'],
        ['aDev', 'usr_b_owner'], // another tenant
        ['aDev', 'usr_nobody'],
        ['aDev', 'usr_does_not_exist'],
        ['aProd', 'usr_a_editor'], // Editor in A-Dev, Viewer in A-Prod
      ];
      const bodies = new Set<string>();
      for (const [env, target] of refusals) {
        const res = await as('aAdmin', env, { assign_to_user_id: target });
        expect([env, target, res.status]).toEqual([env, target, 404]);
        bodies.add(await res.text());
      }
      expect(bodies.size).toBe(1);
      for (const body of [{}, { assign_to_user_id: 7 }, { assign_to_user_id: 'has spaces' }, ['usr_a_editor']]) {
        expect((await as('aAdmin', 'aDev', body)).status).toBe(400);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('review mail', () => {
    const notify = ROUTES.find((r) => r.path[4] === 'notify')!;
    const as = (person: PersonName, env: EnvName, body: object) => {
      who.person = person;
      who.env = env;
      return call(notify, env, body);
    };

    it('goes to members who can act, by the address on record', async () => {
      const res = await as('aEditor', 'aDev', { emails: ['OWNER@a.test', 'admin@a.test', 'owner@a.test'], message: 'By Friday' });
      expect(res.status).toBe(200);
      expect(JSON.parse(sent().body as string)).toEqual({ emails: ['owner@a.test', 'admin@a.test'], message: 'By Friday' });
    });

    it('never to anyone else, with one answer, and nothing is called', async () => {
      const bodies = new Set<string>();
      for (const [env, emails] of [
        ['aDev', ['stranger@elsewhere.test']],
        ['aDev', ['owner@a.test', 'stranger@elsewhere.test']],
        ['aDev', ['viewer@a.test']],
        ['aDev', ['owner@b.test']],
        ['aDev', ['demo@loomwork.test']],
        // A platform super admin is not a reviewer here, and is not revealed as one
        ['aDev', ['super@loomwork.test']],
        ['aDev', ['owner@a.test', 'super@loomwork.test']],
        ['aProd', ['editor@a.test']],
      ] as Array<[EnvName, string[]]>) {
        const res = await as('aAdmin', env, { emails });
        expect([env, emails.join(), res.status]).toEqual([env, emails.join(), 404]);
        bodies.add(await res.text());
      }
      expect(bodies.size).toBe(1);
      for (const body of [{}, { emails: [] }, { emails: 'owner@a.test' }, { emails: Array.from({ length: 21 }, () => 'owner@a.test') }]) expect((await as('aAdmin', 'aDev', body)).status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('the rules behind it', () => {
    it('anything new under admin/ is Admin-only until it is given a rule', () => {
      for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']) {
        expect(cmsRequiredRole(method, ['admin', 'something-new'])).toBe('ADMIN');
        expect(cmsRequiredRole(method, ['admin', 'workflows'])).toBe('ADMIN');
        expect(cmsRequiredRole(method, ['admin'])).toBe('ADMIN');
      }
    });

    it('the role table of spec 051', () => {
      for (const r of ROUTES) expect([r.method, r.path.join('/'), cmsRequiredRole(r.method, r.path)]).toEqual([r.method, r.path.join('/'), r.min]);
    });

    it('these areas are read with the write key, and nothing else changed', () => {
      const none = new URLSearchParams();
      for (const r of ROUTES) expect(cmsNeedsWriteKey(r.method, r.path, none)).toBe(true);
      expect(cmsNeedsWriteKey('GET', ['pages'], none)).toBe(false);
      expect(cmsNeedsWriteKey('GET', ['content', 'articles'], none)).toBe(false);
      expect(cmsNeedsWriteKey('GET', ['content', 'articles', '3'], none)).toBe(false);
      // (Spec 083 added an item's version history to these areas: the API never gave it to a read key)
      expect(cmsNeedsWriteKey('GET', ['content', 'page', 'p1', 'versions'], none)).toBe(true);
    });

    it('the read-only demo visitor changes nothing and sees no preview links or hooks', () => {
      for (const r of ROUTES) {
        const reason = visitorBlockReason('cms', r.method, r.path);
        const previewLinks = r.path[0] === 'preview' || r.path[3] === 'preview';
        // Hooks are closed to the demo visitor altogether, reads included (spec 067)
        const hooks = r.path[0] === 'admin' && r.path[1] === 'hooks';
        if (r.method !== 'GET' || previewLinks || hooks || r.path[2] === 'download') expect(reason, r.path.join('/')).toBeTruthy();
        else expect(reason).toBeNull();
      }
    });
  });
});
