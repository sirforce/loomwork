/**
 * POST /api/sync (spec 078) against the shared authorization fixture: every person, every pair of
 * environments, every action. Someone who is not an Editor or above in both environments of one tenant is
 * refused here and neither environment's API hears of it. What is forwarded goes to each environment with its
 * own key and the role the person holds *there*, signed; the API's own verifier checks the signature.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { EnvName, PersonName } from '../../fixtures/access';

const SECRET = 'sync-078-provisioning-secret-0123456789abcdef';
const who = vi.hoisted(() => ({ person: 'aAdmin' as string }));

vi.mock('../../../src/lib/db', async () => {
  const { accessPrisma, ENVIRONMENTS } = await import('../../fixtures/access');
  const prisma = accessPrisma();
  const names: Record<string, { name: string; type: string }> = { env_a_dev: { name: 'Development', type: 'DEVELOPMENT' }, env_a_prod: { name: 'Production', type: 'PRODUCTION' }, env_b_dev: { name: 'Development', type: 'DEVELOPMENT' } };
  prisma.environment.findUnique = vi.fn(async ({ where }: { where: { id: string } }) => {
    const env = Object.values(ENVIRONMENTS).find((e) => e.id === where.id);
    return env ? { ...env, ...names[env.id] } : null;
  }) as never;
  return { prisma };
});
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', async () => {
  const { PEOPLE } = await import('../../fixtures/access');
  return { auth: { api: { getSession: vi.fn(async () => ({ user: { id: PEOPLE[who.person as PersonName].id, email: PEOPLE[who.person as PersonName].email }, session: { id: 'sess', token: 'tok' } })) } } };
});
vi.mock('../../../src/lib/environment-keys', () => ({ getProxyKey: vi.fn(async (environmentId: string) => `cms_write_${environmentId}`.padEnd(42, '0')) }));
vi.mock('../../../src/lib/two-factor/gate', () => ({ sessionToken: () => 'tok', tenantEntryResponse: vi.fn(async () => null) }));

import { POST } from '../../../src/app/api/sync/route';
import { ENVIRONMENTS, ENV_NAMES, PEOPLE, PERSON_NAMES, effectiveRole, holds } from '../../fixtures/access';
import { namedIdentity } from '../../../../api/src/shared/audit/actor-signature';

const post = (body: object) => POST(new NextRequest('http://localhost:3801/api/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

describe('POST /api/sync', () => {
  const fetchMock = vi.fn();
  const calls = () =>
    (fetchMock.mock.calls as Array<[string, RequestInit & { headers: Record<string, string> }]>).map(([url, init]) => ({
      route: `${init.method} ${new URL(url).pathname}`,
      headers: Object.fromEntries(Object.entries(init.headers).map(([k, v]) => [k.toLowerCase(), v])),
      body: init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : undefined,
    }));
  const answers: Record<string, unknown> = {
    manifest: { format: 'loomwork-sync-manifest', entries: [] },
    compare: { target: { slug: 'a-prod' }, things: [{ key: 'page:1', state: 'source_changed' }, { key: 'page:2', state: 'only_source' }, { key: 'page:3', state: 'only_target' }], counts: {} },
    package: { package: { format: 'loomwork-package' }, sync: { signature: 'x' } },
    run: { created: ['page:2'], updated: ['page:1'], removed: [], record: { peer: {}, entries: [] } },
    record: { recorded: 0 },
  };

  beforeEach(() => {
    vi.stubEnv('PROVISIONING_SECRET', SECRET);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string) => {
      const name = new URL(url).pathname.split('/').filter(Boolean).pop()!;
      return new Response(JSON.stringify({ data: answers[name] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const pairs = ENV_NAMES.flatMap((source) => ENV_NAMES.map((target) => ({ source, target })));
  describe.each(['compare', 'preview', 'run'] as const)('%s', (action) => {
    it.each(PERSON_NAMES.flatMap((person) => pairs.map((pair) => ({ person, ...pair }))))('$person: $source to $target', async ({ person, source, target }) => {
      who.person = person;
      const p = PEOPLE[person];
      const same = source === target;
      const oneTenant = ENVIRONMENTS[source as EnvName].tenantId === ENVIRONMENTS[target as EnvName].tenantId;
      const expected = !same && oneTenant && holds(effectiveRole(person, source), 'EDITOR') && holds(effectiveRole(person, target), 'EDITOR') && !p.isDemoVisitor;
      const res = await post({ action, source: ENVIRONMENTS[source as EnvName].id, target: ENVIRONMENTS[target as EnvName].id, items: ['page:1'], typed_name: 'Production' });

      if (!expected) {
        expect([400, 403]).toContain(res.status);
        expect(same && !p.isDemoVisitor ? res.status : 403).toBe(res.status);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(await res.text()).not.toContain('cms_write_');
        return;
      }
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain('cms_write_');
      const made = calls();
      const base = ['GET /v2/admin/sync/manifest/', 'POST /v2/admin/sync/compare/'];
      expect(made.map((c) => c.route)).toEqual(action === 'compare' ? base : [...base, 'POST /v2/admin/sync/package/', 'POST /v2/admin/sync/run/', ...(action === 'run' ? ['POST /v2/admin/sync/record/'] : [])]);
      // Each call goes to its own environment, with its key, and the role the person holds there
      const sideOf = (route: string) => (/(manifest|package|record)/.test(route) ? source : target) as EnvName;
      for (const c of made) {
        const env = ENVIRONMENTS[sideOf(c.route)];
        expect(c.headers.authorization).toBe(`Bearer ${`cms_write_${env.id}`.padEnd(42, '0')}`);
        const verify = (environmentId: string) => namedIdentity({ headers: c.headers, organization: { externalId: environmentId } } as never, { PROVISIONING_SECRET: SECRET, NODE_ENV: 'production' });
        expect(verify(env.id)).toEqual({ email: p.email, id: p.id, role: p.isSuperAdmin ? 'OWNER' : effectiveRole(person, sideOf(c.route)), superAdmin: p.isSuperAdmin });
        // ... and what was signed for one side says nothing on the other
        const other = ENVIRONMENTS[(sideOf(c.route) === source ? target : source) as EnvName];
        expect(verify(other.id)).toBeUndefined();
      }
      if (action !== 'compare') {
        const run = made.find((c) => c.route.endsWith('/run/'))!.body!;
        expect(run.dry_run).toBe(action === 'preview');
        expect(run.confirm).toBe(action === 'run' ? 'a-prod' : undefined);
        // What the target already has, so that related things come along only when it lacks them
        expect(made.find((c) => c.route.endsWith('/package/'))!.body).toEqual({ items: ['page:1'], have: ['page:1', 'page:3'] });
      }
    });
  });

  describe('a run', () => {
    const run = (extra: object = {}) => post({ action: 'run', source: 'env_a_dev', target: 'env_a_prod', items: ['page:1'], ...extra });
    beforeEach(() => {
      who.person = 'aAdmin';
    });

    it('into Production needs its name typed, and nothing is asked of either environment without it', async () => {
      for (const typed of [undefined, 'production', 'Development']) {
        const res = await run({ typed_name: typed });
        expect(res.status).toBe(422);
        expect((await res.json()).code).toBe('TYPED_NAME_REQUIRED');
      }
      expect(fetchMock).not.toHaveBeenCalled();
      expect((await run({ typed_name: 'Production' })).status).toBe(200);
    });

    it('into another environment needs the name only when something is removed', async () => {
      const toDev = (extra: object = {}) => post({ action: 'run', source: 'env_a_prod', target: 'env_a_dev', items: ['page:1'], ...extra });
      expect((await toDev()).status).toBe(200);
      expect((await toDev({ remove: ['page:3'] })).status).toBe(422);
      expect((await toDev({ replace: ['page'] })).status).toBe(422);
      expect((await toDev({ remove: ['page:3'], typed_name: 'Development' })).status).toBe(200);
      const sent = calls().filter((c) => c.route.endsWith('/run/')).pop()!.body!;
      expect(sent.remove).toEqual(['page:3']);
      expect(sent.manifest).toBeTruthy();
    });

    it('replacing a kind is passed on, and a run may only remove', async () => {
      await run({ typed_name: 'Production', replace: ['page', 'page'], items: [] });
      // The screen works out what to bring; nothing chosen here means a run that only removes
      expect(calls().find((c) => c.route.endsWith('/package/'))!.body!.items).toEqual([]);
      expect(calls().find((c) => c.route.endsWith('/run/'))!.body!.replace).toEqual(['page']);
      expect(calls().find((c) => c.route.endsWith('/run/'))!.body!.manifest).toBeTruthy();
      expect((await run({ typed_name: 'Production', replace: ['form'] })).status).toBe(400);
    });

    it("passes on an environment's refusal, with its code and which side refused", async () => {
      fetchMock.mockImplementation(async (url: string) => {
        const name = new URL(url).pathname.split('/').filter(Boolean).pop()!;
        if (name === 'run') return new Response(JSON.stringify({ status: 409, code: 'SYNC_CONFLICTS', message: 'Changed here', details: { conflicts: [{ key: 'page:1' }] } }), { status: 409 });
        return new Response(JSON.stringify({ data: answers[name] }), { status: 200 });
      });
      const res = await run({ typed_name: 'Production' });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: 'SYNC_CONFLICTS', side: 'target', details: { conflicts: [{ key: 'page:1' }] } });
      expect(calls().some((c) => c.route.endsWith('/record/'))).toBe(false);
    });

    it('a record the source could not keep is a warning, not a failure: the sync is done', async () => {
      fetchMock.mockImplementation(async (url: string) => {
        const name = new URL(url).pathname.split('/').filter(Boolean).pop()!;
        if (name === 'record') return new Response('{}', { status: 500 });
        return new Response(JSON.stringify({ data: answers[name] }), { status: 200 });
      });
      const res = await run({ typed_name: 'Production' });
      expect(res.status).toBe(200);
      expect((await res.json()).data.record_warning).toMatch(/sync is done/);
    });

    it('refuses an unknown action and malformed lists', async () => {
      expect((await post({ action: 'delete-everything', source: 'env_a_dev', target: 'env_a_prod' })).status).toBe(400);
      expect((await run({ typed_name: 'Production', items: 'all' })).status).toBe(400);
      expect((await run({ typed_name: 'Production', remove: [1, 2] })).status).toBe(400);
    });
  });
});
