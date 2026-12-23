/** Spec 058 §3: demo retention, pruning old form submissions and test orders. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { pruneRetention, readRetention, setRetention } from '../../src/modules/retention/retention.service.js';
import { AuditWriter, setAuditWriter } from '../../src/shared/audit/writer.js';
import type { AuditEventInput } from '../../src/shared/audit/types.js';
import { createOrganization, memoryStorage } from './fixtures.js';
import { buildApp } from '../../src/app.js';
import { processRetentionPrune } from '../../src/jobs/retention-prune/index.js';

process.env.PROVISIONING_SECRET = 'retention-test-provisioning-secret-0001';
const app = await buildApp({ logger: false });
await app.ready();
const auth = { Authorization: `Bearer ${process.env.PROVISIONING_SECRET}` };

const DAY = 86_400_000;
const now = new Date('2026-12-20T04:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * DAY);

describe('retention prune (spec 058 §3)', () => {
  let storage: ReturnType<typeof memoryStorage>;
  let events: AuditEventInput[];
  let writer: AuditWriter;

  beforeEach(() => {
    storage = memoryStorage();
    resetStorageDriver(storage.driver);
    events = [];
    writer = new AuditWriter({ sink: { write: async (batch) => void events.push(...batch) }, flushIntervalMs: 60_000 });
    setAuditWriter(writer);
  });

  async function seed(slug: string) {
    const org = await createOrganization(slug);
    const form = await prisma.form.create({ data: { organizationId: org.id, key: 'contact', name: 'Contact', definition: { fields: [{ key: 'cv', type: 'file' }] } } });
    const fileKey = `${org.id}/form-uploads/${form.id}/11111111-1111-1111-1111-111111111111/cv.pdf`;
    storage.files.set(fileKey, { body: Buffer.from('%PDF-'), contentType: 'application/pdf' });
    const old = await prisma.formSubmission.create({
      data: {
        organizationId: org.id, form: 'contact', formId: form.id, email: 'old@example.com', createdAt: ago(8),
        answers: { cv: { id: '11111111-1111-1111-1111-111111111111', name: 'cv.pdf', size: 5, type: 'application/pdf', url: storage.driver.publicUrl(fileKey) } },
      },
    });
    await prisma.formSubmissionEvent.create({ data: { submissionId: old.id, type: 'received', actor: 'system' } });
    await prisma.formDraft.create({ data: { formId: form.id, tokenHash: `h-${slug}`, submissionId: old.id, expiresAt: ago(-20), createdAt: ago(9) } });
    const fresh = await prisma.formSubmission.create({ data: { organizationId: org.id, form: 'contact', formId: form.id, email: 'new@example.com', createdAt: ago(2) } });
    const order = (testMode: boolean, days: number, n: string) =>
      prisma.order.create({ data: { organizationId: org.id, tokenHash: `${slug}-${n}`, provider: 'stripe', currency: 'USD', subtotal: 100, total: 100, lines: [], testMode, createdAt: ago(days) } });
    const oldTest = await order(true, 10, 'a');
    const freshTest = await order(true, 1, 'b');
    const oldLive = await order(false, 30, 'c');
    await prisma.orderEvent.create({ data: { orderId: oldTest.id, type: 'created', actor: 'shopper' } });
    return { org, old, fresh, oldTest, freshTest, oldLive, fileKey };
  }

  it('stores and reads the per-environment setting without touching other settings', async () => {
    const org = await prisma.organization.create({ data: { name: 'A', slug: 'a', settings: { forms: { notify_to: 'x@example.com' } } } });
    await setRetention(org.id, { form_submissions_days: 7, test_orders_days: 7 });
    expect(await readRetention(org.id)).toEqual({ form_submissions_days: 7, test_orders_days: 7, form_uploads_days: null });
    const again = await prisma.organization.findUniqueOrThrow({ where: { id: org.id } });
    expect((again.settings as { forms: unknown }).forms).toEqual({ notify_to: 'x@example.com' });
    await setRetention(org.id, { form_submissions_days: null, test_orders_days: null });
    expect(await readRetention(org.id)).toEqual({ form_submissions_days: null, test_orders_days: null, form_uploads_days: null });
  });

  it('deletes older submissions (with events, drafts and files) and older test orders only', async () => {
    const a = await seed('demo');
    await setRetention(a.org.id, { form_submissions_days: 7, test_orders_days: 7 });
    const kept = await seed('kept'); // no retention: keeps everything

    const result = await pruneRetention({ now });

    expect(result.organizations).toEqual([{ organizationId: a.org.id, submissions: 1, orders: 1, files: 1 }]);
    expect(await prisma.formSubmission.findUnique({ where: { id: a.old.id } })).toBeNull();
    expect(await prisma.formSubmission.findUnique({ where: { id: a.fresh.id } })).not.toBeNull();
    expect(await prisma.formSubmissionEvent.count({ where: { submissionId: a.old.id } })).toBe(0);
    expect(await prisma.formDraft.count({ where: { tokenHash: 'h-demo' } })).toBe(0);
    expect(storage.files.has(a.fileKey)).toBe(false);
    expect(await prisma.order.findUnique({ where: { id: a.oldTest.id } })).toBeNull();
    expect(await prisma.order.findUnique({ where: { id: a.freshTest.id } })).not.toBeNull();
    expect(await prisma.order.findUnique({ where: { id: a.oldLive.id } })).not.toBeNull(); // never live orders

    expect(await prisma.formSubmission.count({ where: { organizationId: kept.org.id } })).toBe(2);
    expect(storage.files.has(kept.fileKey)).toBe(true);

    await writer.flush();
    expect(events).toEqual([
      expect.objectContaining({ organizationId: a.org.id, actorType: 'system', action: 'retention.pruned', metadata: { submissions: 1, orders: 1, files: 1, form_submissions_days: 7, test_orders_days: 7, form_uploads_days: null } }),
    ]);
  });

  it('records nothing when there was nothing to prune', async () => {
    const org = await createOrganization('empty');
    await setRetention(org.id, { form_submissions_days: 7, test_orders_days: null });
    expect((await pruneRetention({ now })).organizations).toEqual([]);
    await writer.flush();
    expect(events).toEqual([]);
  });

  it('is set through the internal provisioning route, and validated', async () => {
    const org = await prisma.organization.create({ data: { name: 'Env', slug: 'env', externalId: 'env-1', settings: { site: { base_url: 'https://x.example' } } } });
    const put = (body: unknown) => app.inject({ method: 'PUT', url: '/v2/internal/organizations/env-1/retention', headers: auth, payload: body as object });
    const ok = await put({ form_submissions_days: 7, test_orders_days: 7 });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data).toEqual({ form_submissions_days: 7, test_orders_days: 7, form_uploads_days: null });
    expect(await readRetention(org.id)).toEqual({ form_submissions_days: 7, test_orders_days: 7, form_uploads_days: null });
    // Spec 082: the files of responses can expire before the responses do
    expect((await put({ form_submissions_days: 365, test_orders_days: 7, form_uploads_days: 30 })).json().data).toEqual({ form_submissions_days: 365, test_orders_days: 7, form_uploads_days: 30 });
    expect((await put({ form_uploads_days: 0 })).statusCode).toBe(422);
    expect((await put({ form_uploads_days: '30' })).statusCode).toBe(422);
    await put({ form_submissions_days: 7, test_orders_days: 7 });
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: org.id } })).settings).toMatchObject({ site: { base_url: 'https://x.example' } });
    expect((await put({ form_submissions_days: 0 })).statusCode).toBe(422);
    expect((await put({ test_orders_days: 'week' })).statusCode).toBe(422);
    const get = await app.inject({ method: 'GET', url: '/v2/internal/organizations/env-1/retention', headers: auth });
    expect(get.json().data).toEqual({ form_submissions_days: 7, test_orders_days: 7, form_uploads_days: null });
    expect((await app.inject({ method: 'PUT', url: '/v2/internal/organizations/env-1/retention', payload: {} })).statusCode).toBe(401);
  });

  it('sets where form notifications go, keeping other settings (spec 058 §1)', async () => {
    const org = await prisma.organization.create({ data: { name: 'Env', slug: 'env2', externalId: 'env-2', settings: { forms: { other: 1 }, retention: { form_submissions_days: 7, test_orders_days: null } } } });
    const put = (body: unknown) => app.inject({ method: 'PUT', url: '/v2/internal/organizations/env-2/forms-settings', headers: auth, payload: body as object });
    const ok = await put({ notify_to: 'info@loomwork.link' });
    expect(ok.statusCode).toBe(200);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: org.id } })).settings).toEqual({
      forms: { other: 1, notify_to: 'info@loomwork.link' },
      retention: { form_submissions_days: 7, test_orders_days: null },
    });
    expect((await put({ notify_to: 'nope' })).statusCode).toBe(422);
    expect((await put({ notify_to: null })).statusCode).toBe(200);
  });

  it('runs as a job and sums the result', async () => {
    const a = await seed('job'); // dated around 2026-12-20; the job uses the real clock
    vi.useFakeTimers({ now, toFake: ['Date'] });
    await setRetention(a.org.id, { form_submissions_days: 7, test_orders_days: 7 });
    expect(await processRetentionPrune({ data: {} })).toEqual({ organizations: 1, submissions: 1, orders: 1 });
    vi.useRealTimers();
  });

  it('can prune one organization', async () => {
    const a = await seed('one');
    const b = await seed('two');
    await setRetention(a.org.id, { form_submissions_days: 7, test_orders_days: 7 });
    await setRetention(b.org.id, { form_submissions_days: 7, test_orders_days: 7 });
    const result = await pruneRetention({ now, organizationId: b.org.id });
    expect(result.organizations.map((o) => o.organizationId)).toEqual([b.org.id]);
    expect(await prisma.formSubmission.findUnique({ where: { id: a.old.id } })).not.toBeNull();
  });
});
