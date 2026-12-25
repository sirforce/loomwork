/**
 * Authorization matrix for workflow, bulk operations and preview links (spec 051; handoff 065 §3.2): every route,
 * against the shared fixture of tenants, environments, keys and people. The exact outcome is asserted for each
 * row: 401 without credentials, 403 for a read key or a person below the role, 404 (the same body as a missing
 * id) for anything in another environment or tenant, and success for the right role, a super admin and a
 * rotated-in key.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { bulkService, setBulkEnqueue } from '../../src/modules/bulk/bulk.service.js';
import { routeDoc } from '../../src/shared/http/route-docs.js';
import { problems } from './conforms.js';
import { setPreviewMailer } from '../../src/modules/preview/preview.service.js';
import { setWorkflowMailer } from '../../src/modules/workflow/workflow.service.js';
import { AuditWriter, prismaAuditSink, setAuditWriter, getAuditWriter } from '../../src/shared/audit/writer.js';
import { setPresenceStore } from '../../src/modules/presence/presence.service.js';
import { MemoryPresenceStore } from '../../src/modules/presence/presence.store.js';
import { createAccessFixture, createPageType, inProduction, REVIEW_PIPELINE, type AccessFixture, type EnvName, type PersonName } from './fixtures.js';
import type { ActorRole } from '../../src/shared/actor/index.js';

const app = await buildApp({ logger: false });
await app.ready();
afterAll(() => app.close());

interface Seed {
  /** A draft page with no workflow */
  page: string;
  /** A page in review at the first stage, sent by A's Editor */
  inReview: string;
  workflow: string;
  /** A workflow that was never used */
  unused: string;
  bulk: string;
  /** A page type and a collection, each with a retired field `gone` */
  pageType: string;
  retiredPageField: string;
  collection: string;
  retiredItemField: string;
  /** A component the page type shows, one nothing shows, and a field `gone` retired from the first */
  component: string;
  spareComponent: string;
  retiredBlockField: string;
  /** A finished export operation */
  exported: string;
  preview: string;
  /** The address (token) of a link for team members */
  teamLink: string;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
interface RouteCase {
  name: string;
  method: Method;
  url: (s: Seed) => string;
  body?: (s: Seed) => object;
  /** Least role that may call it */
  min: ActorRole;
  ok: number;
  /**
   * `id`: names one object, so another environment gets 404. `list`: returns this environment's objects only.
   * `create`: makes something in the caller's own environment and names nothing of another's.
   */
  scope: 'id' | 'list' | 'create';
  /** False: a POST that only checks, so nothing goes in the audit log */
  changes?: false;
}

const NO_SUCH = 'no-such-id-0000000000000';
const ROUTES: RouteCase[] = [
  // Workflow definitions
  { name: 'list workflows', method: 'GET', url: () => '/v2/workflows/', min: 'VIEWER', ok: 200, scope: 'list' },
  { name: 'create workflow', method: 'POST', url: () => '/v2/workflows/', body: () => ({ ...REVIEW_PIPELINE, name: 'Another', is_default: false }), min: 'ADMIN', ok: 201, scope: 'create' },
  { name: 'get workflow', method: 'GET', url: (s) => `/v2/workflows/${s.workflow}/`, min: 'VIEWER', ok: 200, scope: 'id' },
  { name: 'update workflow', method: 'PATCH', url: (s) => `/v2/workflows/${s.workflow}/`, body: () => ({ description: 'Changed' }), min: 'ADMIN', ok: 200, scope: 'id' },
  { name: 'delete workflow', method: 'DELETE', url: (s) => `/v2/workflows/${s.unused}/`, min: 'ADMIN', ok: 204, scope: 'id' },
  { name: 'my assignments', method: 'GET', url: () => '/v2/workflows/my-assignments/', min: 'VIEWER', ok: 200, scope: 'list' },
  // An item's workflow
  { name: 'workflow status', method: 'GET', url: (s) => `/v2/content/page/${s.inReview}/workflow/`, min: 'VIEWER', ok: 200, scope: 'id' },
  { name: 'start workflow', method: 'POST', url: (s) => `/v2/content/page/${s.page}/workflow/start/`, body: () => ({}), min: 'EDITOR', ok: 201, scope: 'id' },
  { name: 'workflow action', method: 'POST', url: (s) => `/v2/content/page/${s.inReview}/workflow/action/`, body: () => ({ action: 'approve', stage_id: 'editorial' }), min: 'EDITOR', ok: 200, scope: 'id' },
  { name: 'reassign', method: 'POST', url: (s) => `/v2/content/page/${s.inReview}/workflow/reassign/`, body: () => ({ assign_to_user_id: 'usr_a_owner' }), min: 'ADMIN', ok: 200, scope: 'id' },
  { name: 'notify reviewers', method: 'POST', url: (s) => `/v2/content/page/${s.inReview}/workflow/notify/`, body: () => ({ emails: ['admin@a.test'] }), min: 'EDITOR', ok: 200, scope: 'id' },
  { name: 'cancel workflow', method: 'POST', url: (s) => `/v2/content/page/${s.inReview}/workflow/cancel/`, body: () => ({}), min: 'EDITOR', ok: 200, scope: 'id' },
  // Content held against its type (spec 079)
  { name: 'content report', method: 'GET', url: () => '/v2/admin/content-model/report/', min: 'VIEWER', ok: 200, scope: 'list' },
  { name: 'repair references', method: 'POST', url: () => '/v2/admin/content-model/repair-references/', body: () => ({ apply: true }), min: 'ADMIN', ok: 200, scope: 'list' },
  // Changing a type with its content (spec 079)
  ...(['page-types', 'collections'] as const).flatMap((t): RouteCase[] => {
    const type = (s: Seed) => (t === 'page-types' ? s.pageType : s.collection);
    const field = (s: Seed) => (t === 'page-types' ? s.retiredPageField : s.retiredItemField);
    return [
      { name: `preview a change (${t})`, method: 'POST', url: (s) => `/v2/admin/${t}/${type(s)}/preview/`, body: (s) => ({ schema: { fields: t === 'page-types' ? [{ key: 'parts', type: 'component_picker', components: [s.component] }, { key: 'more', type: 'short_text' }] : [] } }), min: 'ADMIN', ok: 200, scope: 'id', changes: false },
      { name: `count the use of fields (${t})`, method: 'GET', url: (s) => `/v2/admin/${t}/${type(s)}/usage/`, min: 'VIEWER', ok: 200, scope: 'id' },
      { name: `list retired fields (${t})`, method: 'GET', url: (s) => `/v2/admin/${t}/${type(s)}/retired-fields/`, min: 'VIEWER', ok: 200, scope: 'id' },
      { name: `restore a retired field (${t})`, method: 'POST', url: (s) => `/v2/admin/${t}/${type(s)}/retired-fields/${field(s)}/restore/`, body: () => ({}), min: 'ADMIN', ok: 200, scope: 'id' },
      { name: `purge a retired field (${t})`, method: 'DELETE', url: (s) => `/v2/admin/${t}/${type(s)}/retired-fields/${field(s)}/?confirm=gone`, min: 'ADMIN', ok: 200, scope: 'id' },
    ];
  }),
  // The component library (spec 079)
  { name: 'add a component', method: 'POST', url: () => '/v2/admin/components/', body: () => ({ key: 'fresh', fields: [] }), min: 'ADMIN', ok: 201, scope: 'create' },
  { name: 'change a component', method: 'PATCH', url: (s) => `/v2/admin/components/${s.component}/`, body: () => ({ name: 'Other' }), min: 'ADMIN', ok: 200, scope: 'id' },
  { name: 'preview a component change', method: 'POST', url: (s) => `/v2/admin/components/${s.component}/preview/`, body: () => ({ name: 'Other' }), min: 'ADMIN', ok: 200, scope: 'id', changes: false },
  { name: 'delete a component', method: 'DELETE', url: (s) => `/v2/admin/components/${s.spareComponent}/`, min: 'ADMIN', ok: 200, scope: 'id' },
  { name: 'count the use of the fields of a component', method: 'GET', url: (s) => `/v2/admin/components/${s.component}/usage/`, min: 'VIEWER', ok: 200, scope: 'id' },
  { name: 'list retired fields of a component', method: 'GET', url: (s) => `/v2/admin/components/${s.component}/retired-fields/`, min: 'VIEWER', ok: 200, scope: 'id' },
  { name: 'restore a retired field of a component', method: 'POST', url: (s) => `/v2/admin/components/${s.component}/retired-fields/${s.retiredBlockField}/restore/`, body: () => ({}), min: 'ADMIN', ok: 200, scope: 'id' },
  { name: 'purge a retired field of a component', method: 'DELETE', url: (s) => `/v2/admin/components/${s.component}/retired-fields/${s.retiredBlockField}/?confirm=gone`, min: 'ADMIN', ok: 200, scope: 'id' },
  // History (spec 079)
  ...([['page-types', (s: Seed) => s.pageType], ['collections', (s: Seed) => s.collection], ['components', (s: Seed) => s.component]] as const).flatMap(([t, of]): RouteCase[] => [
    { name: `list versions (${t})`, method: 'GET', url: (s) => `/v2/admin/${t}/${of(s)}/versions/`, min: 'VIEWER', ok: 200, scope: 'id' },
    { name: `compare versions (${t})`, method: 'GET', url: (s) => `/v2/admin/${t}/${of(s)}/versions/compare/?from=1&to=1`, min: 'VIEWER', ok: 200, scope: 'id' },
    { name: `read a version (${t})`, method: 'GET', url: (s) => `/v2/admin/${t}/${of(s)}/versions/1/`, min: 'VIEWER', ok: 200, scope: 'id' },
    { name: `preview a restore (${t})`, method: 'POST', url: (s) => `/v2/admin/${t}/${of(s)}/versions/1/preview/`, body: () => ({}), min: 'ADMIN', ok: 200, scope: 'id', changes: false },
    { name: `restore a version (${t})`, method: 'POST', url: (s) => `/v2/admin/${t}/${of(s)}/versions/1/restore/`, body: () => ({}), min: 'ADMIN', ok: 200, scope: 'id' },
  ]),
  // Who has it open, and the edit lock (spec 079 §6). Its stream is in model-presence.db.test.ts
  ...([['page-types', (s: Seed) => s.pageType], ['collections', (s: Seed) => s.collection], ['components', (s: Seed) => s.component]] as const).flatMap(([t, of]): RouteCase[] => [
    { name: `who has it open (${t})`, method: 'GET', url: (s) => `/v2/admin/${t}/${of(s)}/presence/`, min: 'VIEWER', ok: 200, scope: 'id' },
    { name: `be present (${t})`, method: 'POST', url: (s) => `/v2/admin/${t}/${of(s)}/presence/`, body: () => ({ session: 'session-matrix-01', editing: true }), min: 'VIEWER', ok: 200, scope: 'id', changes: false },
    { name: `leave (${t})`, method: 'DELETE', url: (s) => `/v2/admin/${t}/${of(s)}/presence/?session=session-matrix-01`, min: 'VIEWER', ok: 200, scope: 'id', changes: false },
    { name: `take over editing (${t})`, method: 'POST', url: (s) => `/v2/admin/${t}/${of(s)}/presence/take-over/`, body: () => ({ session: 'session-matrix-02' }), min: 'ADMIN', ok: 200, scope: 'id' },
  ]),
  { name: 'separate a component', method: 'POST', url: (s) => `/v2/admin/page-types/${s.pageType}/components/${s.component}/separate/`, body: () => ({ key: 'apart' }), min: 'ADMIN', ok: 200, scope: 'id' },
  { name: 'check an item', method: 'POST', url: (s) => `/v2/content/page/${s.page}/validate/`, body: () => ({}), min: 'EDITOR', ok: 200, scope: 'id', changes: false },
  // Bulk operations
  { name: 'start bulk operation', method: 'POST', url: () => '/v2/bulk/', body: (s) => ({ operation: 'publish', content_type: 'page', content_ids: [s.page] }), min: 'EDITOR', ok: 202, scope: 'create' },
  { name: 'list bulk operations', method: 'GET', url: () => '/v2/bulk/', min: 'VIEWER', ok: 200, scope: 'list' },
  { name: 'get bulk operation', method: 'GET', url: (s) => `/v2/bulk/${s.bulk}/`, min: 'VIEWER', ok: 200, scope: 'id' },
  { name: 'cancel bulk operation', method: 'POST', url: (s) => `/v2/bulk/${s.bulk}/cancel/`, min: 'EDITOR', ok: 200, scope: 'id' },
  { name: 'download a bulk export', method: 'GET', url: (s) => `/v2/bulk/${s.exported}/download/`, min: 'ADMIN', ok: 200, scope: 'id' },
  // Preview links
  { name: 'create preview link', method: 'POST', url: (s) => `/v2/content/page/${s.page}/preview/`, body: () => ({ access_type: 'public' }), min: 'EDITOR', ok: 201, scope: 'id' },
  { name: 'list preview links', method: 'GET', url: (s) => `/v2/content/page/${s.page}/preview/`, min: 'VIEWER', ok: 200, scope: 'id' },
  { name: 'get preview link', method: 'GET', url: (s) => `/v2/preview/${s.preview}/`, min: 'VIEWER', ok: 200, scope: 'id' },
  // Spec 083: reading a link's content by its id is for Editors; a member opens a team link with its address
  { name: 'preview content by id', method: 'GET', url: (s) => `/v2/preview/${s.preview}/content/`, min: 'EDITOR', ok: 200, scope: 'id' },
  { name: 'open a team preview link', method: 'POST', url: () => '/v2/preview/open/', body: (s) => ({ token: s.teamLink }), min: 'VIEWER', ok: 200, scope: 'id' },
  { name: 'feedback on a team preview link', method: 'POST', url: () => '/v2/preview/open/feedback/', body: (s) => ({ token: s.teamLink, feedback: 'approved' }), min: 'VIEWER', ok: 201, scope: 'id' },
  { name: 'delete preview link', method: 'DELETE', url: (s) => `/v2/preview/${s.preview}/`, min: 'EDITOR', ok: 204, scope: 'id' },
];

const HOLDER: Record<ActorRole, PersonName> = { VIEWER: 'aViewer', EDITOR: 'aEditor', ADMIN: 'aAdmin', OWNER: 'aOwner' };
const BELOW: Record<ActorRole, PersonName[]> = { VIEWER: [], EDITOR: ['aViewer', 'demoVisitor'], ADMIN: ['aEditor', 'aViewer', 'demoVisitor'], OWNER: ['aAdmin', 'aEditor', 'aViewer'] };

describe('authorization matrix: workflow, bulk operations, preview links', () => {
  let fx: AccessFixture;
  let seed: Seed;
  /** The same objects in A-Prod, to show a role held in A-Dev does not carry over */
  let prod: Seed;

  /** Each test calls from its own address: thousands of requests from one would meet the global per-address limit */
  let from = 0;
  const remoteAddress = () => `10.51.${Math.floor(from / 250)}.${(from % 250) + 1}`;
  const send = (route: RouteCase, headers: Record<string, string>, s: Seed = seed, url?: string) =>
    app.inject({ method: route.method, url: url ?? route.url(s), headers, remoteAddress: remoteAddress(), ...(route.body && { payload: route.body(s) }) });
  const idsOf = (s: Seed) => Object.values(s);

  async function seedEnvironment(env: EnvName, starter: PersonName | null): Promise<Seed> {
    const key = fx.bearer(fx.env[env].write);
    const by = (starter && fx.as(starter, env)) || key;
    const post = async (url: string, payload: object, headers = key) => {
      const res = await app.inject({ method: 'POST', url, headers, payload, remoteAddress: remoteAddress() });
      if (res.statusCode >= 300) throw new Error(`seed ${url}: ${res.statusCode} ${res.body}`);
      return res.json();
    };
    await createPageType(fx.env[env].id);
    for (const slug of ['plain', 'in-review']) await post('/v2/pages/', { page_type: 'landing-page', slug, status: 'draft', fields: { headline: `${env} ${slug}` } });
    const pages = await prisma.page.findMany({ where: { organizationId: fx.env[env].id }, orderBy: { slug: 'asc' } });
    const [inReview, page] = [pages[0]!.id, pages[1]!.id];
    const workflow = (await post('/v2/workflows/', REVIEW_PIPELINE)).data.id;
    const unused = (await post('/v2/workflows/', { ...REVIEW_PIPELINE, name: 'Unused', is_default: false })).data.id;
    await post(`/v2/content/page/${inReview}/workflow/start/`, {}, by);
    const bulk = (await post('/v2/bulk/', { operation: 'unpublish', content_type: 'page', content_ids: [page] }, by)).data.id;
    const preview = (await post(`/v2/content/page/${page}/preview/`, { access_type: 'public' }, by)).data.id;
    const team = (await post(`/v2/content/page/${page}/preview/`, { access_type: 'login_required' }, by)).data.id;
    const teamLink = (await prisma.previewLink.findUniqueOrThrow({ where: { id: team } })).token;
    const exported = (await post('/v2/bulk/', { operation: 'export', content_type: 'page', content_ids: [page] })).data.id;
    await bulkService.run(exported);
    const model = { schema: { fields: [] }, organizationId: fx.env[env].id };
    const gone = { organizationId: fx.env[env].id, container: '', key: 'gone', definition: { key: 'gone', type: 'short_text' }, reason: 'removed' };
    const pageType = (await prisma.pageType.create({ data: { ...model, name: 'Tour', slug: 'tour', schema: { fields: [{ key: 'parts', type: 'component_picker', components: [`hero-${env.toLowerCase()}`] }], components: { [`hero-${env.toLowerCase()}`]: { fields: [] } } } } })).id;
    // Keys that differ per environment: another one's is not found here
    const [component, spareComponent] = [`hero-${env.toLowerCase()}`, `spare-${env.toLowerCase()}`];
    await prisma.component.createMany({ data: [component, spareComponent].map((key) => ({ key, fields: [], organizationId: fx.env[env].id })) });
    const collection = (await prisma.collection.create({ data: { ...model, name: 'Boxes', key: 'boxes' } })).id;
    const retiredPageField = (await prisma.retiredField.create({ data: { ...gone, pageTypeId: pageType } })).id;
    const retiredItemField = (await prisma.retiredField.create({ data: { ...gone, collectionId: collection } })).id;
    const retiredBlockField = (await prisma.retiredField.create({ data: { ...gone, container: `components.${component}`, pageTypeId: pageType } })).id;
    const was = { organizationId: fx.env[env].id, number: 1, name: 'Then', definition: { fields: [{ key: 'then', type: 'short_text' }] }, source: 'start' };
    const shown = await prisma.component.findFirstOrThrow({ where: { organizationId: fx.env[env].id, key: component } });
    // (the page type keeps the field that shows its component: that one has a retired field, and so cannot go)
    const parts = { key: 'parts', type: 'component_picker', components: [component] };
    await prisma.modelVersion.createMany({ data: [{ ...was, definition: { fields: [parts, ...was.definition.fields] }, pageTypeId: pageType }, { ...was, collectionId: collection }, { ...was, componentId: shown.id }] });
    return { page, inReview, workflow, unused, bulk, exported, preview, teamLink, pageType, collection, retiredPageField, retiredItemField, component, spareComponent, retiredBlockField };
  }

  beforeEach(async () => {
    from += 1;
    setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
    fx = await createAccessFixture();
    setBulkEnqueue(async () => undefined);
    setPreviewMailer(async () => undefined);
    setWorkflowMailer(async () => undefined);
    // Presence in this process, also for the requests made as in production (where it is in Valkey)
    setPresenceStore(new MemoryPresenceStore());
    seed = await seedEnvironment('aDev', 'aEditor');
    prod = await seedEnvironment('aProd', null);
    await getAuditWriter().flush();
    await prisma.auditEvent.deleteMany();
  });

  describe.each(ROUTES)('$method $name', (route) => {
    it('refuses a caller without valid credentials (401)', async () => {
      const attempts: Record<string, string>[] = [
        {},
        { Authorization: 'Bearer' },
        { Authorization: 'Bearer cms_write_00000000000000000000000000000000' },
        { Authorization: 'Basic dXNlcjpwYXNz' },
        fx.bearer(fx.keys.revoked),
        fx.bearer(fx.keys.expired),
        // People without a key are nobody: the signature alone is not a credential
        Object.fromEntries(Object.entries(fx.as('aOwner', 'aDev')!).filter(([k]) => k !== 'Authorization')),
      ];
      for (const headers of attempts) {
        const res = await send(route, headers);
        expect(res.statusCode, JSON.stringify(Object.keys(headers))).toBe(401);
        for (const id of idsOf(seed)) expect(res.body).not.toContain(id);
      }
      // A write key in the query string is refused, as everywhere else
      const inQuery = await send(route, {}, seed, `${route.url(seed)}${route.url(seed).includes('?') ? '&' : '?'}auth_token=${fx.env.aDev.write}`);
      expect(inQuery.statusCode).toBe(401);
    });

    it('refuses a read key (403), whatever it says about a person', async () => {
      const read = fx.bearer(fx.env.aDev.read);
      const owner = fx.as('aOwner', 'aDev')!;
      for (const headers of [read, { ...owner, ...read }]) {
        const res = await send(route, headers);
        expect(res.statusCode).toBe(403);
        expect(res.json()).toMatchObject({ code: 'INSUFFICIENT_PERMISSIONS' });
      }
      const inQuery = await send(route, {}, seed, `${route.url(seed)}${route.url(seed).includes('?') ? '&' : '?'}auth_token=${fx.env.aDev.read}`);
      expect(inQuery.statusCode).toBe(403);
    });

    it("keeps another environment's and another tenant's objects out of reach", async () => {
      // A create with another environment's key lands there: only A-Dev is compared for those
      const watched: EnvName[] = route.scope === 'create' ? ['aDev'] : ['aDev', 'aProd'];
      const before = await snapshot(watched);
      const others: Record<string, string>[] = [fx.bearer(fx.env.aProd.write), fx.bearer(fx.env.bDev.write), fx.as('bOwner', 'bDev')!, fx.as('superAdmin', 'bDev')!, fx.as('aOwner', 'aProd')!];

      if (route.scope === 'id') {
        // The answer for an id that exists nowhere, from the same caller
        for (const headers of others) {
          const missing = await send(route, headers, Object.fromEntries(Object.keys(seed).map((k) => [k, NO_SUCH])) as unknown as Seed);
          const foreign = await send(route, headers);
          expect(foreign.statusCode).toBe(404);
          expect(foreign.json()).toEqual(missing.json());
        }
      } else if (route.scope === 'list') {
        for (const headers of others) {
          const res = await send(route, headers);
          expect(res.statusCode).toBe(200);
          for (const id of idsOf(seed)) expect(res.body).not.toContain(id);
          expect(res.body).not.toContain('aDev');
        }
      } else {
        // Creating with another environment's key creates there (or fails on our ids), never here
        for (const headers of others) await send(route, headers);
      }
      expect(await snapshot(watched)).toEqual(before);
    });

    it(`refuses people below ${route.min} (403), and does nothing`, async () => {
      const before = await snapshot();
      for (const person of BELOW[route.min]) {
        const res = await send(route, fx.as(person, 'aDev')!);
        expect(res.statusCode, person).toBe(403);
        expect(res.json()).toMatchObject({ code: 'INSUFFICIENT_PERMISSIONS' });
        for (const id of idsOf(seed)) expect(res.body).not.toContain(id);
      }
      // Editor in A-Dev, Viewer in A-Prod: the role is the one held where the request is made
      if (route.min !== 'VIEWER') {
        const res = await send(route, fx.as('aEditor', 'aProd')!, prod);
        expect(res.statusCode).toBe(403);
      }
      expect(await snapshot()).toEqual(before);
    });

    it('refuses a person whose identity does not verify (403), in production', async () => {
      await inProduction(async () => {
        const owner = fx.as('aOwner', 'aDev')!;
        const viewer = fx.as('aViewer', 'aDev')!;
        const forged: Record<string, string>[] = [
          { ...viewer, 'X-Loomwork-Actor-Role': 'OWNER' },
          { ...viewer, 'X-Loomwork-Actor-Super': '1' },
          { ...viewer, 'X-Loomwork-Actor-Id': 'usr_a_owner' },
          { ...owner, 'X-Loomwork-Actor-Signature': 't=1,v1=' + '0'.repeat(64) + ',v2=' + '0'.repeat(64) },
          Object.fromEntries(Object.entries(owner).filter(([k]) => k !== 'X-Loomwork-Actor-Signature')),
          // Signed for A-Prod, replayed with A-Dev's key
          fx.replay('aOwner', 'aProd', 'aDev'),
          // Tenant B's owner, with a key of tenant A
          fx.replay('bOwner', 'bDev', 'aDev'),
        ];
        const before = await snapshot();
        for (const headers of forged) {
          const res = await send(route, headers);
          expect(res.statusCode).toBe(403);
          expect(res.json().message).toBe('The signed-in person could not be verified for this environment');
        }
        expect(await snapshot()).toEqual(before);
      });
    });

    it.each([
      ['the least role that may', (r: RouteCase) => fx.as(HOLDER[r.min], 'aDev')!],
      ['a super admin', () => fx.as('superAdmin', 'aDev')!],
      ['a rotated-in secondary key', () => fx.bearer(fx.keys.rotated)],
    ])('allows %s', async (_who, headers) => {
      const res = await inProduction(() => send(route, headers(route)));
      expect(res.statusCode, res.body).toBe(route.ok);
      // The reply has the shape the API reference gives for it
      const doc = routeDoc(route.method, patternOf(route));
      expect(doc?.response?.[route.ok], `${route.name} has no documented reply`).toBeTruthy();
      if (route.ok !== 204) expect(problems(doc!.response![route.ok]!, res.json())).toEqual([]);
    });

    if (route.method !== 'GET') {
      it.skipIf(route.changes === false)('records who did it in the audit log, with no secrets', async () => {
        const res = await send(route, fx.as(HOLDER[route.min], 'aDev')!);
        expect(res.statusCode).toBe(route.ok);
        await getAuditWriter().flush();
        const events = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id } });
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ actorType: 'user', actorLabel: fx.people[HOLDER[route.min]].email, outcome: 'success' });
        expect(events[0]!.action).toMatch(/^(workflow|bulk|preview|content|schema)\./);
        const text = JSON.stringify(events);
        for (const secret of [fx.env.aDev.write, 'v1=', 'v2=']) expect(text).not.toContain(secret);
      });
    }
  });

  const patternOf = (r: RouteCase) => r.url({ page: ':contentId', inReview: ':contentId', workflow: ':workflowId', unused: ':workflowId', bulk: ':bulkId', exported: ':bulkId', preview: ':previewId', teamLink: 'x', pageType: ':id', collection: ':id', retiredPageField: ':fieldId', retiredItemField: ':fieldId', component: ':key', spareComponent: ':key', retiredBlockField: ':fieldId' }).split('?')[0]!.replace('/page/', '/:contentType/').replace('/versions/1/', '/versions/:number/');

  it('covers every route of the groups', () => {
    const tested = new Set(ROUTES.map((r) => `${r.method} ${patternOf(r)}`));
    const registered = app.routeInventory
      .flatMap((r) => (Array.isArray(r.method) ? r.method : [r.method]).map((m) => `${m} ${r.url}`))
      // A stream of events is not an answer this table can hold: every refusal of it is in model-presence.db.test.ts
      .filter((k) => !/^GET \/v2\/admin\/(page-types\/:id|collections\/:id|components\/:key)\/presence\/stream\/$/.test(k))
      // The library itself is for any key, like page types: components.db.test.ts
      .filter((k) => !['GET /v2/admin/components/', 'GET /v2/admin/components/:key/'].includes(k))
      .filter((k) => !k.startsWith('HEAD ') && /\/v2\/(workflows|bulk|preview|admin\/content-model|admin\/(page-types|collections)\/:id\/|admin\/components)|\/v2\/content\/.*\/(workflow|preview|validate)\//.test(k));
    expect([...tested].sort()).toEqual(registered.sort());
  });

  /** Everything the three features store, in both of tenant A's environments */
  async function snapshot(envs: EnvName[] = ['aDev', 'aProd']) {
    const where = { organizationId: { in: envs.map((e) => fx.env[e].id) } };
    const strip = <T extends { updatedAt?: unknown }>(rows: T[]) => rows.map(({ updatedAt: _u, ...rest }) => rest);
    return {
      definitions: strip(await prisma.workflowDefinition.findMany({ where, orderBy: { id: 'asc' } })),
      instances: await prisma.workflowInstance.findMany({ where, orderBy: { id: 'asc' } }),
      history: await prisma.workflowHistory.count({ where: { instance: where } }),
      bulk: await prisma.bulkOperation.findMany({ where, orderBy: { id: 'asc' } }),
      links: await prisma.previewLink.findMany({ where, orderBy: { id: 'asc' } }),
      types: await prisma.pageType.findMany({ where, orderBy: { id: 'asc' }, select: { id: true, schema: true } }),
      components: strip(await prisma.component.findMany({ where, orderBy: { id: 'asc' } })),
      versions: strip(await prisma.modelVersion.findMany({ where, orderBy: { id: 'asc' } })),
      retired: await prisma.retiredField.findMany({ where, orderBy: { id: 'asc' } }),
      views: await prisma.previewView.count({ where: { previewLink: where } }),
      pages: (await prisma.page.findMany({ where, orderBy: { id: 'asc' } })).map((p) => [p.id, p.status, p.deletedAt]),
    };
  }
});

describe('the read-only demo visitor sees no one\'s address (spec 058 masking)', () => {
  it('masks people in every response of the three groups, and only when the Admin UI asks', async () => {
    const fx = await createAccessFixture();
    setBulkEnqueue(async () => undefined);
    setPreviewMailer(async () => undefined);
    await createPageType(fx.env.aDev.id);
    const editor = fx.as('aEditor', 'aDev')!;
    const demo = { ...fx.as('demoVisitor', 'aDev')!, 'X-Loomwork-Mask-Personal-Data': 'true' };
    const post = (url: string, payload: object, headers = editor) => app.inject({ method: 'POST', url, headers, payload, remoteAddress: '10.99.0.1' });
    const get = (url: string, headers: Record<string, string>) => app.inject({ method: 'GET', url, headers, remoteAddress: '10.99.0.2' });

    await post('/v2/pages/', { page_type: 'landing-page', slug: 'home', status: 'draft', fields: { headline: 'Hi' } });
    const page = (await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id } })).id;
    await post('/v2/workflows/', REVIEW_PIPELINE, fx.as('aAdmin', 'aDev')!);
    await post(`/v2/content/page/${page}/workflow/start/`, {});
    await post(`/v2/content/page/${page}/workflow/action/`, { action: 'request_changes', stage_id: 'editorial', comment: 'Ask Dana in legal' }, fx.as('aAdmin', 'aDev')!);
    const bulk = (await post('/v2/bulk/', { operation: 'publish', content_type: 'page', content_ids: [page] })).json().data.id;
    const link = (await post(`/v2/content/page/${page}/preview/`, { access_type: 'email_allowlist', allowed_emails: ['reviewer@partner.test'] })).json().data;
    const token = link.preview_url.split('/').pop();
    const pass = (await import('../../src/modules/preview/preview.service.js')).signViewerPass(link.id, 'reviewer@partner.test', new Date(Date.now() + 60_000));
    await app.inject({ method: 'POST', url: `/preview/${token}/feedback/`, headers: { 'x-preview-pass': pass }, payload: { feedback: 'changes_requested', comment: 'Call me on 555 0100' }, remoteAddress: '10.99.0.3' });

    const urls = [`/v2/content/page/${page}/workflow/`, '/v2/workflows/my-assignments/', '/v2/bulk/', `/v2/bulk/${bulk}/`, `/v2/content/page/${page}/preview/`, `/v2/preview/${link.id}/`];
    const personal = ['editor@a.test', 'admin@a.test', 'reviewer@partner.test', 'Ask Dana', '555 0100'];
    let seen = '';
    for (const url of urls) {
      const masked = await get(url, demo);
      expect(masked.statusCode, url).toBe(200);
      for (const p of personal) expect(masked.body, `${url} shows ${p}`).not.toContain(p);
      // (An Editor: since spec 083 a Viewer is not shown who the reviewers of a preview link are either)
      seen += (await get(url, editor)).body;
    }
    // Members who may see them do; the check above is not vacuous
    for (const p of personal) expect(seen).toContain(p);
    expect((await get(`/v2/content/page/${page}/workflow/`, demo)).body).toContain('e•••@a•••.test');

    // The same list asked for without its trailing slash is masked too
    const bare = await get('/v2/bulk', demo);
    expect(bare.statusCode).toBe(200);
    expect(bare.body).not.toContain('editor@a.test');

    // A read key asking for masking changes nothing about what it may reach
    expect((await get('/v2/bulk/', { ...fx.bearer(fx.env.aDev.read), 'X-Loomwork-Mask-Personal-Data': 'true' })).statusCode).toBe(403);
  });
});
