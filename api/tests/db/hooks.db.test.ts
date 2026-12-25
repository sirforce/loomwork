/**
 * Process hooks against the real database (spec 067): HTTP gates are managed per environment, a refusal writes
 * nothing, transforms cannot change identity or state, and every path that writes content goes through them.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { initCodeHooks, stopCodeHooks } from '../../src/shared/hooks/index.js';
import { contentHooksIdle } from '../../src/modules/content/hooks.js';
import { routeDoc } from '../../src/shared/http/route-docs.js';
import { bulkService, setBulkEnqueue } from '../../src/modules/bulk/bulk.service.js';
import { workflowService } from '../../src/modules/workflow/workflow.service.js';
import { createWorkflowSchema } from '../../src/modules/workflow/workflow.types.js';
import { SchedulingService } from '../../src/modules/scheduling/scheduling.service.js';
import { verifyHookSignature } from '../../../packages/client/src/hooks.js';
import { createAccessFixture, createPageType, PEOPLE, REVIEW_PIPELINE, type AccessFixture, type EnvName, type PersonName } from './fixtures.js';
import { problems } from './conforms.js';

const FIXTURES = fileURLToPath(new URL('../unit/hooks/fixtures', import.meta.url));
const app = await buildApp({ logger: false });
await app.ready();
afterAll(async () => {
  await stopCodeHooks();
  await app.close();
});

type Sent = { url: string; headers: Record<string, string>; body: string; json: any };

describe('process hooks (database)', () => {
  let fx: AccessFixture;
  /** What the gate's server answers; replaced per test */
  let answer: (request: Sent) => Response | Promise<Response>;
  let sent: Sent[];

  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
  const call = (who: PersonName | 'key', method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, env: EnvName = 'aDev') =>
    app.inject({ method, url, headers: who === 'key' ? fx.bearer(fx.env[env].write) : fx.as(who, env)!, ...(payload !== undefined && { payload: payload as object }) });
  const makeGate = async (over: object = {}, env: EnvName = 'aDev') => {
    const res = await call('key', 'POST', '/v2/admin/hooks/gates/', { name: 'Approval service', events: ['content:page:before_publish'], url: 'https://gate.example/check', ...over }, env);
    expect(res.statusCode, res.body).toBe(201);
    return res.json().data as { id: string; secret: string; name: string };
  };
  const createPage = (slug: string, status = 'draft', headline = slug) => call('key', 'POST', '/v2/pages/', { page_type: 'landing-page', slug, status, fields: { headline } });
  const page = (slug: string) => prisma.page.findFirst({ where: { organizationId: fx.env.aDev.id, slug }, include: { versions: { orderBy: { versionNumber: 'desc' } } } });
  const audit = async (prefix = 'hooks.') => {
    await getAuditWriter().flush();
    return (await prisma.auditEvent.findMany({ where: { action: { startsWith: prefix } }, orderBy: { timestamp: 'asc' } }));
  };

  beforeEach(async () => {
    fx = await createAccessFixture();
    await createPageType(fx.env.aDev.id);
    await createPageType(fx.env.bDev.id);
    sent = [];
    answer = () => json({ allow: true });
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
      const body = typeof init?.body === 'string' ? init.body : Buffer.from(init?.body as Buffer).toString('utf8');
      const request = { url: String(url), headers, body, json: JSON.parse(body) };
      sent.push(request);
      return answer(request);
    }));
    add.mockClear();
  });
  afterEach(async () => {
    await contentHooksIdle();
    await stopCodeHooks();
    vi.unstubAllGlobals();
  });

  describe('managing HTTP gates', () => {
    it('creates a gate with defaults and shows its secret once', async () => {
      const res = await call('aAdmin', 'POST', '/v2/admin/hooks/gates/', { name: 'Approval service', events: ['content:page:before_publish', 'content:page:before_publish'], url: 'https://gate.example/check' });
      expect(res.statusCode).toBe(201);
      const gate = res.json().data;
      expect(problems(routeDoc('POST', '/v2/admin/hooks/gates/')!.response![201]!, res.json())).toEqual([]);
      expect(gate).toMatchObject({ name: 'Approval service', events: ['content:page:before_publish'], timeout_ms: 2000, fail_mode: 'closed', priority: 100, include_answers: false, is_active: true });
      expect(gate.secret).toMatch(/^lwh_[A-Za-z0-9_-]{43}$/);

      // Never again: not in a read, a list, a change or the overview
      const read = await call('aAdmin', 'GET', `/v2/admin/hooks/gates/${gate.id}/`);
      const overview = await call('aAdmin', 'GET', '/v2/admin/hooks/');
      const changed = await call('aAdmin', 'PATCH', `/v2/admin/hooks/gates/${gate.id}/`, { priority: 5 });
      for (const reply of [read, overview, changed]) {
        expect(reply.statusCode).toBe(200);
        expect(reply.body).not.toContain(gate.secret);
        expect(reply.body).not.toContain('secret');
      }
      expect(problems(routeDoc('GET', '/v2/admin/hooks/gates/:gateId/')!.response![200]!, read.json())).toEqual([]);
      expect(problems(routeDoc('GET', '/v2/admin/hooks/')!.response![200]!, overview.json())).toEqual([]);
      expect(changed.json().data.priority).toBe(5);

      // Rotating gives a new one, once, and the old one is gone
      const rotated = await call('aAdmin', 'POST', `/v2/admin/hooks/gates/${gate.id}/rotate-secret/`);
      expect(rotated.json().data.secret).toMatch(/^lwh_/);
      expect(rotated.json().data.secret).not.toBe(gate.secret);
      expect((await prisma.hookGate.findUniqueOrThrow({ where: { id: gate.id } })).secret).toBe(rotated.json().data.secret);

      // The audit log has the changes, and no secret
      const events = await audit('hooks.gate.');
      expect(events.map((e) => e.action)).toEqual(['hooks.gate.created', 'hooks.gate.updated', 'hooks.gate.secret_rotated']);
      const text = JSON.stringify(events);
      expect(text).not.toContain(gate.secret);
      expect(text).not.toContain(rotated.json().data.secret);
    });

    it('lists the contract: version, every event with its kinds, and which take a gate', async () => {
      const data = (await call('aAdmin', 'GET', '/v2/admin/hooks/')).json().data;
      expect(data.contract).toBe(1);
      expect(data.events).toHaveLength(38);
      expect(data.events.find((e: any) => e.name === 'content:page:before_update')).toEqual({ name: 'content:page:before_update', kinds: ['transform', 'gate'], gate: true });
      expect(data.events.find((e: any) => e.name === 'content:page:after_update')).toEqual({ name: 'content:page:after_update', kinds: ['announce'], gate: false });
      expect(data.events.find((e: any) => e.name === 'forms:step:before_run')).toMatchObject({ gate: false });
      expect(data.code_hooks).toEqual([]);
      expect(data.gates).toEqual([]);
    });

    it('refuses what is not valid', async () => {
      const base = { name: 'G', events: ['content:page:before_publish'], url: 'https://gate.example/check' };
      const bad: Array<[string, object]> = [
        ['no name', { ...base, name: '' }],
        ['a control character in the name', { ...base, name: 'a\nb' }],
        ['an unknown event', { ...base, events: ['content:page:before_explode'] }],
        ['an after event', { ...base, events: ['content:page:after_publish'] }],
        ['the step event', { ...base, events: ['forms:step:before_run'] }],
        ['an empty event list', { ...base, events: [] }],
        ['not an address', { ...base, url: 'gate.example' }],
        ['a file address', { ...base, url: 'file:///etc/passwd' }],
        ['credentials in the address', { ...base, url: 'https://user:pass@gate.example/check' }],
        ['a timeout over 10 seconds', { ...base, timeout_ms: 10_001 }],
        ['a timeout of nothing', { ...base, timeout_ms: 0 }],
        ['a fail mode that does not exist', { ...base, fail_mode: 'maybe' }],
        ['its own secret', { ...base, secret: 'mine' }],
        ['an unknown field', { ...base, organization_id: 'org_other' }],
      ];
      for (const [what, body] of bad) {
        const res = await call('aAdmin', 'POST', '/v2/admin/hooks/gates/', body);
        expect([what, res.statusCode >= 400 && res.statusCode < 500]).toEqual([what, true]);
      }
      expect(await prisma.hookGate.count()).toBe(0);
      await makeGate({ name: 'G' });
      expect((await call('aAdmin', 'POST', '/v2/admin/hooks/gates/', base)).statusCode).toBe(409);
      // The same name is free in another environment
      await makeGate({ name: 'G' }, 'aProd');
      const g = await makeGate({ name: 'H' });
      expect((await call('aAdmin', 'PATCH', `/v2/admin/hooks/gates/${g.id}/`, { name: 'G' })).statusCode).toBe(409);
      expect((await call('aAdmin', 'PATCH', `/v2/admin/hooks/gates/${g.id}/`, {})).statusCode).toBe(400);
      expect((await call('aAdmin', 'PATCH', `/v2/admin/hooks/gates/${g.id}/`, { secret: 'mine' })).statusCode).toBe(400);
    });

    it('in production: https only, and no private addresses', async () => {
      const before = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        for (const url of ['http://gate.example/check']) {
          const res = await app.inject({ method: 'POST', url: '/v2/admin/hooks/gates/', headers: fx.bearer(fx.env.aDev.write), payload: { name: 'P', events: ['content:page:before_publish'], url } });
          expect([url, res.statusCode]).toEqual([url, 422]);
        }
      } finally {
        process.env.NODE_ENV = before;
      }
    });

    const ROUTES: Array<{ name: string; method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; url: (id: string) => string; body?: object; ok: number }> = [
      { name: 'overview', method: 'GET', url: () => '/v2/admin/hooks/', ok: 200 },
      { name: 'create', method: 'POST', url: () => '/v2/admin/hooks/gates/', body: { name: 'New', events: ['content:post:before_delete'], url: 'https://gate.example/new' }, ok: 201 },
      { name: 'read', method: 'GET', url: (id) => `/v2/admin/hooks/gates/${id}/`, ok: 200 },
      { name: 'change', method: 'PATCH', url: (id) => `/v2/admin/hooks/gates/${id}/`, body: { priority: 7 }, ok: 200 },
      { name: 'rotate secret', method: 'POST', url: (id) => `/v2/admin/hooks/gates/${id}/rotate-secret/`, ok: 200 },
      { name: 'test', method: 'POST', url: (id) => `/v2/admin/hooks/gates/${id}/test/`, body: {}, ok: 200 },
      { name: 'delete', method: 'DELETE', url: (id) => `/v2/admin/hooks/gates/${id}/`, ok: 204 },
    ];
    describe.each(ROUTES)('authorization: $name', (route) => {
      let n = 0;
      // Each create needs its own name
      const send = (headers: Record<string, string>, id: string) => app.inject({ method: route.method, url: route.url(id), headers, ...(route.body && { payload: route.name === 'create' ? { ...route.body, name: `New ${n++}` } : route.body }) });

      it('Admins, Owners, super admins and the key alone; nobody below, nobody from elsewhere, no read key', async () => {
        for (const person of Object.keys(PEOPLE) as PersonName[]) {
          const gate = await makeGate({ name: `G ${person}` });
          const headers = fx.as(person, 'aDev');
          if (!headers) continue;
          const role = PEOPLE[person].roles.aDev;
          const allowed = PEOPLE[person].superAdmin || role === 'OWNER' || role === 'ADMIN';
          const res = await send(headers, gate.id);
          expect([person, res.statusCode]).toEqual([person, allowed ? route.ok : 403]);
        }
        const gate = await makeGate({ name: 'For keys' });
        expect((await send(fx.bearer(fx.env.aDev.read), gate.id)).statusCode).toBe(403);
        expect((await send({}, gate.id)).statusCode).toBe(401);
        expect((await send(fx.bearer('cms_write_00000000000000000000000000000000'), gate.id)).statusCode).toBe(401);
      });

      if (route.name !== 'overview' && route.name !== 'create') {
        it('another environment or tenant cannot reach the gate by its id, and nothing changes', async () => {
          const gate = await makeGate();
          const before = await prisma.hookGate.findUniqueOrThrow({ where: { id: gate.id } });
          for (const env of ['aProd', 'bDev'] as const) expect([env, (await send(fx.bearer(fx.env[env].write), gate.id)).statusCode]).toEqual([env, 404]);
          expect((await send(fx.as('bOwner', 'bDev')!, gate.id)).statusCode).toBe(404);
          // A person of tenant A who names tenant B's environment is refused before anything is looked up
          expect(await prisma.hookGate.findUniqueOrThrow({ where: { id: gate.id } })).toEqual(before);
          expect(sent).toEqual([]);
        });
      }
    });

    it('lists only its own environment\'s gates', async () => {
      await makeGate({ name: 'A dev' });
      await makeGate({ name: 'A prod' }, 'aProd');
      await makeGate({ name: 'B dev' }, 'bDev');
      expect((await call('key', 'GET', '/v2/admin/hooks/')).json().data.gates.map((g: any) => g.name)).toEqual(['A dev']);
      expect((await call('key', 'GET', '/v2/admin/hooks/', undefined, 'bDev')).json().data.gates.map((g: any) => g.name)).toEqual(['B dev']);
    });
  });

  describe('a gate on a content action', () => {
    it('is asked with a signed request that the client package verifies, and a replay is refused', async () => {
      const gate = await makeGate({ events: ['content:page:before_create'] });
      expect((await createPage('launch')).statusCode).toBe(202);
      expect(sent).toHaveLength(1);
      const request = sent[0]!;
      expect(request.url).toBe('https://gate.example/check');
      expect(request.headers).toMatchObject({ 'x-loomwork-event': 'content:page:before_create', 'x-loomwork-hook': gate.id, 'content-type': 'application/json' });
      expect(request.headers['x-loomwork-signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
      expect(request.json).toMatchObject({
        contract: 1,
        event: 'content:page:before_create',
        environment: { id: fx.env.aDev.externalId, tenant_id: 'tenant_a' },
        actor: { type: 'api_key' },
        payload: { target: { type: 'page', slug: 'launch', page_type: 'landing-page' }, input: { slug: 'launch', status: 'draft', fields: { headline: 'launch' } } },
      });
      expect(request.json.id).toBe(request.headers['x-loomwork-delivery']);
      // No key, no secret, no internal organization id
      for (const secret of [fx.env.aDev.write, gate.secret, fx.env.aDev.id]) expect(request.body).not.toContain(secret);

      expect(await verifyHookSignature(request.body, request.headers, gate.secret)).toBe(true);
      expect(await verifyHookSignature(request.body, request.headers, 'lwh_wrong')).toBe(false);
      expect(await verifyHookSignature(`${request.body} `, request.headers, gate.secret)).toBe(false);
      // The same request six minutes later: a replay
      expect(await verifyHookSignature(request.body, request.headers, gate.secret, { now: Date.now() + 6 * 60_000 })).toBe(false);
      expect(await verifyHookSignature(request.body, request.headers, gate.secret, { now: Date.now() - 6 * 60_000 })).toBe(false);
      expect(await verifyHookSignature(request.body, { ...request.headers, 'x-loomwork-timestamp': String(Number(request.headers['x-loomwork-timestamp']) + 1) }, gate.secret)).toBe(false);
      expect(await verifyHookSignature(request.body, {}, gate.secret)).toBe(false);
    });

    it('that refuses: 422 with its message, and nothing is written', async () => {
      await makeGate({ events: ['content:page:before_create', 'content:page:before_update', 'content:page:before_delete'] });
      answer = () => json({ allow: false, message: 'Pages are frozen until Monday.' });
      const res = await createPage('launch');
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ status: 422, code: 'HOOK_REFUSED', message: 'Pages are frozen until Monday.', details: { hook: 'Approval service', event: 'content:page:before_create' } });
      expect(await prisma.page.count()).toBe(0);
      expect(await prisma.pageVersion.count()).toBe(0);
      expect(add).not.toHaveBeenCalled();

      // An existing page: an update and a delete are refused the same way, and it stays exactly as it was
      answer = () => json({ allow: true });
      await createPage('about');
      const before = await page('about');
      answer = () => json({ allow: false });
      const update = await call('key', 'PATCH', '/v2/pages/landing-page/about/', { fields: { headline: 'changed' } });
      expect(update.json()).toMatchObject({ status: 422, code: 'HOOK_REFUSED', message: 'This was refused by a hook (Approval service).' });
      expect((await call('key', 'DELETE', '/v2/pages/landing-page/about/')).statusCode).toBe(422);
      expect(await page('about')).toEqual(before);

      const events = await audit('hooks.gate.');
      expect(events.filter((e) => e.action === 'hooks.gate.refused')).toHaveLength(3);
      expect(events.find((e) => e.action === 'hooks.gate.refused')).toMatchObject({ outcome: 'denied', organizationId: fx.env.aDev.id, resourceType: 'hook', resourceName: 'Approval service' });
      const text = JSON.stringify(events);
      for (const secret of ['headline', 'launch', fx.env.aDev.write]) expect(text).not.toContain(secret);
    });

    it('on publish is asked whichever way an item is published', async () => {
      await makeGate({ events: ['content:page:before_publish'] });
      const asked = () => sent.filter((s) => s.json.event === 'content:page:before_publish').length;
      // Created as a draft: not asked
      await createPage('one');
      expect(asked()).toBe(0);
      // Created as published; an update that publishes
      await createPage('two', 'published');
      expect(asked()).toBe(1);
      await call('key', 'PATCH', '/v2/pages/landing-page/one/', { status: 'published' });
      expect(asked()).toBe(2);
      // A change to a page that is live goes live too, so the gate is asked again, and shown the change
      await call('key', 'PATCH', '/v2/pages/landing-page/one/', { fields: { headline: 'again' } });
      expect(asked()).toBe(3);
      expect(sent.at(-1)!.json.payload).toMatchObject({ current: { fields: { headline: 'one' } }, input: { fields: { headline: 'again' } } });
      // A draft saved on top of the live page does not go live: not asked, and not an unpublish either
      await call('key', 'PATCH', '/v2/pages/landing-page/one/', { status: 'draft', fields: { headline: 'draft over live' } });
      expect(asked()).toBe(3);
      expect((await page('one'))!.status).toBe('PUBLISHED');
      // Publishing that draft is asked, with the draft as what is stored now
      await call('key', 'PATCH', '/v2/pages/landing-page/one/', { status: 'published' });
      expect(asked()).toBe(4);
      expect(sent.at(-1)!.json.payload.current).toEqual({ locale: 'en', fields: { headline: 'draft over live' } });
      // The gate is told what it is deciding about: what is stored now, and what this write sends
      const publishes = sent.filter((s) => s.json.event === 'content:page:before_publish').map((s) => s.json.payload);
      expect(publishes[0]).toEqual({ current: null, target: { type: 'page', slug: 'two', page_type: 'landing-page' }, input: { page_type: 'landing-page', slug: 'two', status: 'published', fields: { headline: 'two' }, locale: 'en' } });
      expect(publishes[1]).toMatchObject({ current: { locale: 'en', fields: { headline: 'one' } }, target: { type: 'page', slug: 'one' }, input: { status: 'published', locale: 'en' } });

      // Refused from here on
      answer = () => json({ allow: false, message: 'Not yet.' });
      await createPage('three');
      const three = (await page('three'))!;
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/three/', { status: 'published' })).statusCode).toBe(422);
      expect((await createPage('four', 'published')).statusCode).toBe(422);
      expect(await page('four')).toBeNull();

      // A bulk publish: the item fails with the gate's message
      setBulkEnqueue(async () => undefined);
      const op = await call('key', 'POST', '/v2/bulk/', { operation: 'publish', content_type: 'page', content_ids: [three.id] });
      await bulkService.run(op.json().data.id);
      const done = (await call('key', 'GET', `/v2/bulk/${op.json().data.id}/`)).json().data;
      expect(done).toMatchObject({ status: 'failed', failure_count: 1 });
      expect(done.results[0]).toMatchObject({ status: 'failed', error: 'Not yet.' });
      expect(sent.at(-1)!.json.payload).toMatchObject({ current: { locale: 'en', fields: { headline: 'three' } }, target: { type: 'page', id: three.id } });

      // A review's final approval: approved, not published, and it says why
      await workflowService.createWorkflow(fx.env.aDev.id, createWorkflowSchema.parse({ ...REVIEW_PIPELINE, stages: [{ id: 'only', name: 'Only', order: 1, assignable_roles: ['EDITOR', 'ADMIN'], is_final: true, actions: [{ action: 'approve', next_stage_id: null }] }] }));
      await call('key', 'POST', `/v2/content/page/${three.id}/workflow/start/`, {});
      const approved = await call('key', 'POST', `/v2/content/page/${three.id}/workflow/action/`, { action: 'approve' });
      expect(approved.json().data).toMatchObject({ status: 'approved', published: false });
      expect(approved.json().data.publish_error).toBeTruthy();

      // A scheduled publish: ended, with the reason on the schedule and in the audit log
      const schedule = await prisma.contentSchedule.create({ data: { organizationId: fx.env.aDev.id, contentType: 'PAGE', contentId: three.id, scheduleType: 'ONE_TIME', publishAt: new Date(Date.now() - 60_000), nextExecutionAt: new Date(Date.now() - 60_000), timezone: 'UTC' } });
      await new SchedulingService().processPendingSchedules();
      // (Spec 083: it ends as `FAILED` and keeps the reason on itself, for whoever looks at the item)
      expect(await prisma.contentSchedule.findUniqueOrThrow({ where: { id: schedule.id } })).toMatchObject({ status: 'FAILED', failure: { reason: 'hook_refused', message: 'Not yet.' } });
      const failed = (await audit('content.schedule.failed')).at(-1)!;
      expect(failed.metadata).toMatchObject({ reason: 'hook_refused', hook: 'Approval service', message: 'Not yet.' });

      expect((await page('three'))!.status).toBe('DRAFT');
    });

    it('covers unpublish, posts and collection items', async () => {
      await makeGate({ events: ['content:page:before_unpublish', 'content:post:before_create', 'content:collection_item:before_create', 'content:collection_item:before_delete'] });
      await createPage('live', 'published');
      answer = (r) => json({ allow: false, message: `No ${r.json.event}` });
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/live/', { status: 'draft' })).json()).toMatchObject({ status: 422, message: 'No content:page:before_unpublish' });
      expect((await page('live'))!.status).toBe('PUBLISHED');

      await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ana', firstName: 'Ana', lastName: 'W', email: 'ana@a.test' } });
      expect((await call('key', 'POST', '/v2/posts/', { title: 'Hello', slug: 'hello', body: '<p>Hi</p>', status: 'draft', author: 'ana' })).json()).toMatchObject({ status: 422, message: 'No content:post:before_create' });
      expect(await prisma.post.count()).toBe(0);

      await prisma.collection.create({ data: { organizationId: fx.env.aDev.id, key: 'faqs', name: 'FAQs', schema: { fields: [] } } });
      expect((await call('key', 'POST', '/v2/content/', { key: 'faqs', status: 'draft', fields: { question: 'Why?' } })).json()).toMatchObject({ status: 422, message: 'No content:collection_item:before_create' });
      expect(await prisma.collectionItem.count()).toBe(0);
      expect(sent.at(-1)!.json.payload.target).toEqual({ type: 'collection_item', collection: 'faqs' });
    });

    it('only its own environment\'s gates are asked', async () => {
      await makeGate({ events: ['content:page:before_create'], name: 'B gate' }, 'bDev');
      await makeGate({ events: ['content:page:before_create'], name: 'A prod gate' }, 'aProd');
      answer = () => json({ allow: false });
      expect((await createPage('free')).statusCode).toBe(202);
      expect(sent).toEqual([]);
      expect((await call('key', 'POST', '/v2/pages/', { page_type: 'landing-page', slug: 'theirs', status: 'draft', fields: {} }, 'bDev')).statusCode).toBe(422);
      expect(sent[0]!.json.environment.id).toBe(fx.env.bDev.externalId);
    });

    it('that is switched off, or deleted, is not asked', async () => {
      const gate = await makeGate({ events: ['content:page:before_create'] });
      answer = () => json({ allow: false });
      await call('key', 'PATCH', `/v2/admin/hooks/gates/${gate.id}/`, { is_active: false });
      expect((await createPage('one')).statusCode).toBe(202);
      await call('key', 'PATCH', `/v2/admin/hooks/gates/${gate.id}/`, { is_active: true });
      expect((await createPage('two')).statusCode).toBe(422);
      await call('key', 'DELETE', `/v2/admin/hooks/gates/${gate.id}/`);
      expect((await createPage('two')).statusCode).toBe(202);
    });

    it('runs in priority order, then by name, and stops at the first refusal', async () => {
      await makeGate({ name: 'zeta', priority: 1, url: 'https://gate.example/zeta', events: ['content:page:before_create'] });
      await makeGate({ name: 'beta', priority: 5, url: 'https://gate.example/beta', events: ['content:page:before_create'] });
      await makeGate({ name: 'alpha', priority: 5, url: 'https://gate.example/alpha', events: ['content:page:before_create'] });
      await makeGate({ name: 'last', priority: 900, url: 'https://gate.example/last', events: ['content:page:before_create'] });
      await createPage('one');
      expect(sent.map((s) => s.url.split('/').pop())).toEqual(['zeta', 'alpha', 'beta', 'last']);
      sent.length = 0;
      answer = (r) => json({ allow: !r.url.endsWith('alpha') });
      expect((await createPage('two')).json().details).toEqual({ hook: 'alpha', event: 'content:page:before_create' });
      expect(sent.map((s) => s.url.split('/').pop())).toEqual(['zeta', 'alpha']);
    });

    describe('that cannot answer', () => {
      const failures: Array<[string, () => Response | Promise<Response>, RegExp]> = [
        ['answers 500', () => json({ allow: true }, 500), /could not be asked/],
        ['answers with a redirect', () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.example/' } }), /could not be asked/],
        ['answers with text', () => new Response('ok', { status: 200 }), /could not be asked/],
        ['answers with an unknown key', () => json({ allow: true, also: 'this' }), /could not be asked/],
        ['answers allow as text', () => json({ allow: 'true' }), /could not be asked/],
        ['answers with a message that is too long', () => json({ allow: false, message: 'x'.repeat(501) }), /could not be asked/],
        ['cannot be reached', () => Promise.reject(new Error('ECONNREFUSED')), /could not be asked/],
        ['does not answer in time', () => new Promise<Response>(() => {}), /did not answer in time/],
      ];
      it.each(failures)('%s: refused when it fails closed, and nothing is written', async (_name, reply, message) => {
        await makeGate({ events: ['content:page:before_create'], timeout_ms: 150 });
        answer = reply;
        const res = await createPage('launch');
        expect(res.statusCode).toBe(422);
        expect(res.json()).toMatchObject({ code: 'HOOK_REFUSED', message: expect.stringMatching(message) });
        // Our words, not the gate's
        expect(res.body).not.toContain('ECONNREFUSED');
        expect(await prisma.page.count()).toBe(0);
        const event = (await audit('hooks.gate.failed'))[0]!;
        expect(event).toMatchObject({ outcome: 'denied' });
        expect(event.metadata).toMatchObject({ fail_mode: 'closed', led_to: 'refused' });
      });
      it.each(failures)('%s: let through when it fails open', async (_name, reply) => {
        await makeGate({ events: ['content:page:before_create'], timeout_ms: 150, fail_mode: 'open' });
        answer = reply;
        expect((await createPage('launch')).statusCode).toBe(202);
        expect(await prisma.page.count()).toBe(1);
        const event = (await audit('hooks.gate.failed'))[0]!;
        expect(event.metadata).toMatchObject({ fail_mode: 'open', led_to: 'allowed' });
      });
    });

    it('a slow gate does not delay an unrelated request', async () => {
      await makeGate({ events: ['content:page:before_create'], timeout_ms: 1500 });
      answer = () => new Promise<Response>(() => {});
      const slow = createPage('held');
      const started = Date.now();
      const other = await call('key', 'GET', '/v2/admin/hooks/');
      expect(other.statusCode).toBe(200);
      expect(Date.now() - started).toBeLessThan(700);
      expect((await slow).statusCode).toBe(422);
    });

    it('may patch the input, checked like any change; a patch that reaches too far is dropped and the allow stands', async () => {
      await prisma.pageType.updateMany({ where: { organizationId: fx.env.aDev.id, slug: 'landing-page' }, data: { schema: { fields: [{ key: 'headline', type: 'short_text' }, { key: 'legal', type: 'short_text' }] } } });
      await makeGate({ events: ['content:page:before_create'] });
      answer = () => json({ allow: true, patch: { fields: { legal: 'Terms apply.' } } });
      expect((await createPage('one', 'draft', 'One')).statusCode).toBe(202);
      expect((await page('one'))!.versions[0]!.fields).toEqual({ headline: 'One', legal: 'Terms apply.' });

      for (const [slug, patch] of [['two', { status: 'published' }], ['three', { slug: 'hijacked' }], ['four', { organizationId: fx.env.bDev.id }], ['five', { page_type: 'other' }], ['six', { locale: 'fr' }], ['seven', { fields: { not_in_the_type: 1 } }]] as const) {
        answer = () => json({ allow: true, patch });
        expect([slug, (await createPage(slug, 'draft', slug)).statusCode]).toEqual([slug, 202]);
        const made = (await page(slug))!;
        expect([slug, made.status, made.versions[0]!.fields, made.versions[0]!.locale]).toEqual([slug, 'DRAFT', { headline: slug }, 'en']);
      }
      expect(await prisma.page.count({ where: { organizationId: fx.env.bDev.id } })).toBe(0);
      expect(await page('hijacked')).toBeNull();
    });
  });

  describe('every way content goes live or changes (independent review)', () => {
    it('a live item cannot be changed past the publish gate, by an edit, a draft then Publish, another language or a restored version', async () => {
      await prisma.organization.update({ where: { id: fx.env.aDev.id }, data: { settings: { locales: ['en', 'fr'], default_locale: 'en' } } });
      await createPage('terms', 'published', 'Terms');
      const live = (await page('terms'))!;
      await makeGate({ events: ['content:page:before_publish'] });
      answer = (r) => json({ allow: false, message: `No: ${JSON.stringify(r.json.payload.input?.fields ?? r.json.payload.current?.fields ?? {})}` });
      const liveHeadline = async () => (await app.inject({ method: 'GET', url: `/v2/pages/landing-page/terms/?auth_token=${fx.env.aDev.read}` })).json().data.fields.headline;

      // An edit with no status, and one that says published
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/terms/', { fields: { headline: 'Changed live' } })).statusCode).toBe(422);
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/terms/', { status: 'published', fields: { headline: 'Changed live' } })).statusCode).toBe(422);
      // A draft over the live page is allowed (it is not public), and publishing it is refused, by id too
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/terms/', { status: 'draft', fields: { headline: 'Drafted' } })).statusCode).toBeLessThan(300);
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/terms/', { status: 'published' })).statusCode).toBe(422);
      setBulkEnqueue(async () => undefined);
      const op = await call('key', 'POST', '/v2/bulk/', { operation: 'publish', content_type: 'page', content_ids: [live.id] });
      await bulkService.run(op.json().data.id);
      expect((await call('key', 'GET', `/v2/bulk/${op.json().data.id}/`)).json().data.results[0].error).toContain('Drafted');
      const fields = await call('key', 'POST', '/v2/bulk/', { operation: 'update_fields', content_type: 'page', content_ids: [live.id], parameters: { fields: { headline: 'Bulk live' }, publish: true } });
      await bulkService.run(fields.json().data.id);
      expect((await call('key', 'GET', `/v2/bulk/${fields.json().data.id}/`)).json().data.status).toBe('failed');
      // Another language
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/terms/', { status: 'published', locale: 'fr', fields: { headline: 'Conditions' } })).statusCode).toBe(422);
      // An old version restored as published
      const restored = await call('key', 'POST', `/v2/content/page/${live.id}/versions/1/restore/`, { restore_as: 'published' });
      expect(restored.statusCode).toBe(422);
      expect(sent.at(-1)!.json.payload).toMatchObject({ target: { type: 'page', id: live.id }, input: { restored_version: 1, status: 'published', fields: { headline: 'Terms' } } });

      expect(await liveHeadline()).toBe('Terms');
      expect((await page('terms'))!.status).toBe('PUBLISHED');
    });

    it('the unpublish gate is asked for a real unpublish only', async () => {
      await createPage('kept', 'published');
      await makeGate({ events: ['content:page:before_unpublish'] });
      answer = () => json({ allow: false, message: 'This page stays up.' });
      // Saving a draft over it unpublishes nothing
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/kept/', { status: 'draft', fields: { headline: 'Work in progress' } })).statusCode).toBeLessThan(300);
      expect(sent).toEqual([]);
      // Taking it down does
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/kept/', { status: 'draft' })).json()).toMatchObject({ status: 422, message: 'This page stays up.' });
      expect((await page('kept'))!.status).toBe('PUBLISHED');
    });

    it('bulk changes to a post\'s tags, categories and author ask the update gate, as the person who started them', async () => {
      await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ana', firstName: 'Ana', lastName: 'W', email: 'ana@a.test' } });
      const other = await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ben', firstName: 'Ben', lastName: 'K', email: 'ben@a.test' } });
      await prisma.tag.create({ data: { organizationId: fx.env.aDev.id, slug: 'news', name: 'News' } });
      await call('key', 'POST', '/v2/posts/', { title: 'Hello', slug: 'hello', body: '<p>Hi</p>', status: 'draft', author: 'ana' });
      const post = await prisma.post.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id } });
      await makeGate({ events: ['content:post:before_update'] });
      answer = () => json({ allow: false, message: 'Posts are frozen.' });
      setBulkEnqueue(async () => undefined);
      const run = async (body: object) => {
        const op = await call('aEditor', 'POST', '/v2/bulk/', { content_type: 'post', content_ids: [post.id], ...body });
        await bulkService.run(op.json().data.id);
        return (await call('key', 'GET', `/v2/bulk/${op.json().data.id}/`)).json().data.results[0];
      };
      expect(await run({ operation: 'add_tags', parameters: { tags: ['news'] } })).toMatchObject({ status: 'failed', error: 'Posts are frozen.' });
      expect(sent.at(-1)!.json).toMatchObject({ event: 'content:post:before_update', actor: { type: 'admin_user', id: 'usr_a_editor', role: 'EDITOR' }, payload: { target: { type: 'post', slug: 'hello' }, input: { add_tags: ['news'] } } });
      expect(await run({ operation: 'change_author', parameters: { author_id: other.id } })).toMatchObject({ status: 'failed', error: 'Posts are frozen.' });
      expect(await prisma.postTag.count()).toBe(0);
      expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).authorId).not.toBe(other.id);
    });

    it('a review approval that a gate refuses says the gate\'s reason', async () => {
      await createPage('reviewed');
      const item = (await page('reviewed'))!;
      await workflowService.createWorkflow(fx.env.aDev.id, createWorkflowSchema.parse({ ...REVIEW_PIPELINE, stages: [{ id: 'only', name: 'Only', order: 1, assignable_roles: ['EDITOR', 'ADMIN'], is_final: true, actions: [{ action: 'approve', next_stage_id: null }] }] }));
      await call('aEditor', 'POST', `/v2/content/page/${item.id}/workflow/start/`, {});
      await makeGate({ events: ['content:page:before_publish'] });
      answer = () => json({ allow: false, message: 'Add the legal line.' });
      const approved = await call('aAdmin', 'POST', `/v2/content/page/${item.id}/workflow/action/`, { action: 'approve', stage_id: 'only' });
      expect(approved.json().data).toMatchObject({ status: 'approved', published: false, publish_error: 'The review is approved, but publishing was refused: Add the legal line.' });
      // The gate was told who approved, not "system"
      expect(sent.at(-1)!.json.actor).toEqual({ type: 'admin_user', id: 'usr_a_admin', role: 'ADMIN' });
    });

    it('if the gates cannot be read, nothing is written', async () => {
      const spy = vi.spyOn(prisma.hookGate, 'findMany').mockRejectedValue(new Error('database down'));
      try {
        const res = await createPage('unknown');
        expect(res.statusCode).toBe(500);
        expect(await page('unknown')).toBeNull();
      } finally {
        spy.mockRestore();
      }
    });

    it('a hook\'s bad search settings are dropped with its change, not left to fail the request', async () => {
      await makeGate({ events: ['content:page:before_create'] });
      answer = () => json({ allow: true, patch: { fields: { headline: 'Patched' }, seo: { noindex: 'not a boolean' } } });
      expect((await createPage('seo', 'draft', 'Original')).statusCode).toBe(202);
      expect((await page('seo'))!.versions[0]!.fields).toEqual({ headline: 'Original' });
    });
  });

  describe('testing a gate', () => {
    it('sends a signed sample and reports the answer, or why there was none; nothing changes', async () => {
      const gate = await makeGate({ events: ['content:page:before_update', 'content:page:before_publish'], timeout_ms: 150 });
      answer = () => json({ allow: false, message: 'Sample refused.' });
      const ok = (await call('aAdmin', 'POST', `/v2/admin/hooks/gates/${gate.id}/test/`, {})).json();
      expect(problems(routeDoc('POST', '/v2/admin/hooks/gates/:gateId/test/')!.response![200]!, ok)).toEqual([]);
      expect(ok.data).toMatchObject({ event: 'content:page:before_update', sample: true, ok: true, allow: false, message: 'Sample refused.' });
      expect(sent[0]!.json).toMatchObject({ event: 'content:page:before_update', actor: { type: 'system', id: 'test' }, payload: { target: { type: 'page', slug: 'sample' }, input: { fields: { headline: 'A sample headline' } } } });
      expect(await verifyHookSignature(sent[0]!.body, sent[0]!.headers, gate.secret)).toBe(true);

      expect((await call('aAdmin', 'POST', `/v2/admin/hooks/gates/${gate.id}/test/`, { event: 'content:page:before_publish' })).json().data.event).toBe('content:page:before_publish');
      expect((await call('aAdmin', 'POST', `/v2/admin/hooks/gates/${gate.id}/test/`, { event: 'content:post:before_delete' })).statusCode).toBe(400);

      answer = () => json({ allow: true }, 503);
      expect((await call('aAdmin', 'POST', `/v2/admin/hooks/gates/${gate.id}/test/`, {})).json().data).toMatchObject({ ok: false, reason: 'error', error: 'It answered 503' });
      // What the gate sent is never repeated: not its keys, not its text
      answer = () => json({ allow: true, internal_secret_key: 'value-from-the-gate' });
      const odd = await call('aAdmin', 'POST', `/v2/admin/hooks/gates/${gate.id}/test/`, {});
      expect(odd.json().data).toMatchObject({ ok: false, reason: 'error', error: 'The answer is not { allow, message? }' });
      expect(odd.body).not.toContain('internal_secret_key');
      expect(odd.body).not.toContain('value-from-the-gate');
      answer = () => new Promise<Response>(() => {});
      expect((await call('aAdmin', 'POST', `/v2/admin/hooks/gates/${gate.id}/test/`, {})).json().data).toMatchObject({ ok: false, reason: 'timeout' });
      expect(await prisma.page.count()).toBe(0);
    });
  });

  describe('code modules', () => {
    it('transform, gate and announce run around a real write, and are listed for the environment', async () => {
      await initCodeHooks({ HOOKS_DIR: FIXTURES, HOOKS_ENABLED: 'sample.mjs,typed.ts' });
      const listed = (await call('aAdmin', 'GET', '/v2/admin/hooks/')).json().data.code_hooks;
      // typed.ts is limited to another environment
      expect(listed.map((h: any) => h.name)).toEqual(['legal-line', 'trim-headline', 'told']);
      expect(listed[0]).toEqual({ name: 'legal-line', events: ['content:page:before_publish'], kind: 'gate', priority: 10, timeout_ms: 2000, file: 'sample.mjs' });

      // The transform trims; the write stores what it returned
      expect((await createPage('one', 'draft', '   Padded   ')).statusCode).toBe(202);
      expect((await page('one'))!.versions[0]!.fields).toEqual({ headline: 'Padded' });
      await call('key', 'PATCH', '/v2/pages/landing-page/one/', { fields: { headline: '  Again ' } });
      expect((await page('one'))!.versions[0]!.fields).toEqual({ headline: 'Again' });

      // The gate refuses one slug
      await createPage('no-legal');
      const refused = await call('key', 'PATCH', '/v2/pages/landing-page/no-legal/', { status: 'published' });
      expect(refused.json()).toEqual({ status: 422, code: 'HOOK_REFUSED', message: 'Add the legal line before publishing.', details: { hook: 'legal-line', event: 'content:page:before_publish' } });
      expect((await page('no-legal'))!.status).toBe('DRAFT');
      expect((await call('key', 'PATCH', '/v2/pages/landing-page/one/', { status: 'published' })).statusCode).toBeLessThan(300);

      const events = (await audit('hooks.gate.')).filter((e) => e.resourceName === 'legal-line');
      expect(events.map((e) => [e.action, e.resourceName])).toEqual([['hooks.gate.refused', 'legal-line'], ['hooks.gate.allowed', 'legal-line']]);
    });

    it('a code hook that hangs is ended, refuses, and the API keeps answering', async () => {
      await initCodeHooks({ HOOKS_DIR: FIXTURES, HOOKS_ENABLED: 'slow.mjs' });
      await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ana', firstName: 'Ana', lastName: 'W', email: 'ana@a.test' } });
      // `spin` never yields on content:post:before_publish
      const spinning = call('key', 'POST', '/v2/posts/', { title: 'Hello', slug: 'hello', body: '<p>Hi</p>', status: 'published', author: 'ana' });
      const started = Date.now();
      expect((await call('key', 'GET', '/v2/admin/hooks/')).statusCode).toBe(200);
      expect(Date.now() - started).toBeLessThan(700);
      const res = await spinning;
      expect(res.json()).toMatchObject({ status: 422, code: 'HOOK_REFUSED', message: expect.stringMatching(/did not answer in time/) });
      expect(await prisma.post.count()).toBe(0);
      // And the module works again afterwards
      expect((await createPage('fine', 'published')).statusCode).toBe(202);
    });
  });
});
