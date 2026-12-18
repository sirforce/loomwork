/**
 * Spec 064 §7.3 and §7.4: restoring into a different environment. Nothing that belongs to the source alone is
 * carried over unless someone asks for it, one item at a time, and only between environments of one tenant on
 * one installation.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { webhookOptionId } from '../../src/modules/transfer/cross-environment.js';
import { open, seal } from '../../src/modules/commerce/secret-box.js';
import { formatOrder, transitionOrder, updateOrder } from '../../src/modules/commerce/orders.js';
import type { ImportReport, LoomworkPackage } from '../../src/modules/transfer/package.types.js';
import { createOrganization, memoryStorage, seedRichContent } from './fixtures.js';

const password = 'correct horse battery staple';
const cost = { n: 2 ** 14 };
const fromFile = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const HOOK = { name: 'Site revalidate', url: 'https://source.example.test/hook' };
const ORDERS = { name: 'Orders', url: 'https://source.example.test/orders' };

async function seedSensitive(organizationId: string) {
  const form = await prisma.form.create({ data: { organizationId, key: 'contact', name: 'Contact', status: 'published' } });
  const sub = await prisma.formSubmission.create({ data: { organizationId, form: 'contact', formId: form.id, name: 'Ada Lovelace', email: 'ada@example.test', message: 'Hello', status: 'in_progress' } });
  await prisma.formSubmissionEvent.create({ data: { submissionId: sub.id, type: 'status_changed', actor: 'editor@example.test', data: {} } });
  const order = await prisma.order.create({
    data: { organizationId, tokenHash: 'source-order-token-hash', provider: 'stripe', providerRef: 'cs_test_123', status: 'paid', currency: 'EUR', subtotal: 4000, total: 4200, tax: 200, email: 'grace@example.test', name: 'Grace Hopper', lines: [{ ref: 1, name: 'Beans', quantity: 2, unit: 2000 }], testMode: false, paidAt: new Date('2026-12-10T12:00:00Z') },
  });
  await prisma.orderEvent.create({ data: { orderId: order.id, type: 'paid', actor: 'stripe', data: { amount: 4200 } } });
  await prisma.webhook.create({ data: { organizationId, ...HOOK, events: ['PAGE_ALL'], secret: 'whsec-source-one', isActive: true } });
  await prisma.webhook.create({ data: { organizationId, ...ORDERS, events: ['ORDER_ALL'], secret: 'whsec-source-two', isActive: true } });
  await prisma.commerceCredential.create({
    data: { organizationId, provider: 'stripe', enabled: true, mode: 'test', sealed: seal(JSON.stringify({ secret_key: 'sk_test_source_key_0000', webhook_secret: 'whsec_source_endpoint_1111' })), hints: { secret_key: '0000', webhook_secret: '1111' } },
  });
  return { order, sub };
}

describe('restoring into a different environment (database)', () => {
  let source: string;
  let target: string;
  let pkg: LoomworkPackage;
  let seeded: Awaited<ReturnType<typeof seedSensitive>>;
  const restore = (optIn?: unknown, extra: object = {}): Promise<ImportReport> => importPackage(target, pkg, { mode: 'replace', password, ...(optIn !== undefined && { optIn }), ...extra } as never);

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver);
    source = (await createOrganization('source')).id;
    target = (await createOrganization('target')).id;
    await prisma.organization.updateMany({ where: { id: { in: [source, target] } }, data: { tenantExternalId: 'tenant-1' } });
    await seedRichContent(source, storage);
    seeded = await seedSensitive(source);
    pkg = fromFile(await exportPackage(source, { complete: true, level: 'everything', password, cost, includeMedia: 'inline' }));
  });
  afterEach(() => {
    delete process.env.COMMERCE_TEST_ONLY;
  });

  describe('what can be chosen', () => {
    it('another environment of the same tenant is told apart, and the preview lists every choice with its warning', async () => {
      const report = await restore(undefined, { dryRun: true });
      expect(report.relation).toBe('tenant');
      const o = report.options!;
      expect(o.webhooks).toEqual([
        { id: webhookOptionId(ORDERS), ...ORDERS, was_active: true, has_secret: true, secret_in_backup: true },
        { id: webhookOptionId(HOOK), ...HOOK, was_active: true, has_secret: true, secret_in_backup: true },
      ]);
      expect(o.provider_keys).toEqual([
        { provider: 'stripe', mode: 'test', live: false, fields: [{ field: 'secret_key', hint: '0000' }], never: ['webhook_secret'], blocked: null },
      ]);
      expect(o.orders).toEqual({ count: 1 });
      expect(o.form_submissions).toEqual({ count: 1 });
      expect(o.needs_password).toBe(false);
      expect(JSON.stringify(report)).not.toMatch(/sk_test_source|whsec|grace@|ada@/);
    });

    it('without the password only what needs no secret can be chosen', async () => {
      const report = await importPackage(target, pkg, { mode: 'replace', dryRun: true });
      expect(report.options).toMatchObject({ needs_password: true, provider_keys: [], orders: null, form_submissions: null });
      expect(report.options!.webhooks.map((w) => w.secret_in_backup)).toEqual([false, false]);
    });

    it('choosing nothing carries nothing over', async () => {
      await restore();
      expect((await prisma.webhook.findMany({ where: { organizationId: target } })).map((w) => [w.isActive, w.secret])).toEqual([[false, null], [false, null]]);
      expect(await prisma.order.count({ where: { organizationId: target } })).toBe(0);
      expect(await prisma.formSubmission.count({ where: { organizationId: target } })).toBe(0);
      expect(await prisma.commerceCredential.count({ where: { organizationId: target } })).toBe(0);
    });
  });

  describe('webhooks, one at a time', () => {
    it('switches on only the chosen webhook and gives only the chosen one its signing secret', async () => {
      const report = await restore({ webhooks: { [webhookOptionId(HOOK)]: { active: true, secret: true }, [webhookOptionId(ORDERS)]: { secret: false } } });
      const hooks = await prisma.webhook.findMany({ where: { organizationId: target }, orderBy: { name: 'asc' } });
      expect(hooks.map((w) => [w.name, w.isActive, w.secret])).toEqual([['Orders', false, null], ['Site revalidate', true, 'whsec-source-one']]);
      expect(report.to_finish!.join('\n')).toMatch(/1 webhook is switched off/);
      expect(report.opted).toEqual(expect.arrayContaining([`webhook:${webhookOptionId(HOOK)}:active`, `webhook:${webhookOptionId(HOOK)}:secret`]));
    });

    it('a webhook that had a secret is not switched on without one', async () => {
      const report = await restore({ webhooks: { [webhookOptionId(HOOK)]: { active: true } } });
      expect((await prisma.webhook.findFirstOrThrow({ where: { organizationId: target, name: 'Site revalidate' } })).isActive).toBe(false);
      expect(report.to_finish!.join('\n')).toMatch(/"Site revalidate" was not switched on: it has no signing secret here/);
    });
  });

  describe('provider keys, one field at a time', () => {
    const opt = { provider_keys: { stripe: ['secret_key'] } };
    const values = async () => JSON.parse(open((await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: target, provider: 'stripe' } })).sealed!));

    it('copies the chosen key, leaves the provider disabled, and never the provider\'s webhook signing secret', async () => {
      const report = await restore({ provider_keys: { stripe: ['secret_key', 'webhook_secret'] } });
      const row = await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: target, provider: 'stripe' } });
      expect(row).toMatchObject({ enabled: false, mode: 'test', hints: { secret_key: '0000' } });
      expect(await values()).toEqual({ secret_key: 'sk_test_source_key_0000' });
      const text = report.to_finish!.join('\n');
      expect(text).toMatch(/stripe.*webhook signing secret is never copied/i);
      expect(text).toMatch(/stripe is switched off here/i);
      expect(report.opted).toContain('provider_key:stripe:secret_key');
    });

    it('keeps what the target already has: its own signing secret and whether it is switched on', async () => {
      await prisma.commerceCredential.create({ data: { organizationId: target, provider: 'stripe', enabled: true, mode: 'test', sealed: seal(JSON.stringify({ secret_key: 'sk_test_target_own_9999', webhook_secret: 'whsec_target_endpoint_2222' })), hints: { secret_key: '9999', webhook_secret: '2222' } } });
      await restore(opt);
      expect(await values()).toEqual({ secret_key: 'sk_test_source_key_0000', webhook_secret: 'whsec_target_endpoint_2222' });
      expect(await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: target } })).toMatchObject({ enabled: true, hints: { secret_key: '0000', webhook_secret: '2222' } });
    });

    it('refuses a key that does not fit the target: another mode, or a live key on a test-only installation', async () => {
      await prisma.commerceCredential.create({ data: { organizationId: target, provider: 'stripe', enabled: false, mode: 'live', sealed: null, hints: {} } });
      const report = await restore(opt);
      expect((await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: target } })).sealed).toBeNull();
      expect(report.to_finish!.join('\n')).toMatch(/stripe.*secret_key.*was not copied.*test key but the mode is live/i);

      // A live key in the package, on an installation that only allows test payments
      await prisma.commerceCredential.deleteMany({ where: { organizationId: target } });
      await prisma.commerceCredential.updateMany({ where: { organizationId: source }, data: { mode: 'live', sealed: seal(JSON.stringify({ secret_key: 'sk_live_source_key_0000' })) } });
      pkg = fromFile(await exportPackage(source, { complete: true, level: 'everything', password, cost }));
      process.env.COMMERCE_TEST_ONLY = 'true';
      const preview = await restore(undefined, { dryRun: true });
      expect(preview.options!.provider_keys[0]).toMatchObject({ live: true, blocked: expect.stringMatching(/test-only/) });
      const blocked = await restore(opt);
      expect(await prisma.commerceCredential.count({ where: { organizationId: target } })).toBe(0);
      expect(blocked.to_finish!.join('\n')).toMatch(/test-only/);
    });
  });

  describe('orders, as marked copies', () => {
    it('copies them as imported test orders that nothing can act on, beside the target\'s own', async () => {
      await prisma.order.create({ data: { organizationId: target, tokenHash: 'the-targets-own', provider: 'stripe', currency: 'EUR', subtotal: 1, total: 1, lines: [] } });
      const report = await restore({ orders: 'marked_copy' });
      const copies = await prisma.order.findMany({ where: { organizationId: target, NOT: { tokenHash: 'the-targets-own' } }, include: { events: { orderBy: { createdAt: 'asc' } } } });
      expect(copies).toHaveLength(1);
      const copy = copies[0]!;
      expect(copy.id).not.toBe(seeded.order.id);
      expect(copy.tokenHash).not.toBe('source-order-token-hash');
      expect(copy).toMatchObject({ testMode: true, providerRef: null, status: 'paid', total: 4200, email: 'grace@example.test' });
      expect(copy.providerData).toMatchObject({ imported: true, imported_from: { order_id: seeded.order.id, provider_ref: 'cs_test_123', environment: 'source', test_mode: false } });
      expect(copy.events.map((e) => e.type)).toEqual(['paid', 'imported']);
      expect(await prisma.order.count({ where: { organizationId: target } })).toBe(2);
      expect(report.sections!.find((s) => s.name === 'personal')).toMatchObject({ outcome: 'restored', detail: expect.stringMatching(/1 order copied as an imported test order/) });

      // Nothing can act on a copy: no status change, no fulfilment, and so no webhook, stock change or refund
      expect(await transitionOrder(copy.id, 'refunded', 'admin')).toBeNull();
      await expect(updateOrder(target, copy.id, { fulfillment_status: 'fulfilled' }, 'admin')).rejects.toMatchObject({ status: 422 });
      expect(formatOrder(copy)).toMatchObject({ imported: true, test_mode: true });
      // The source's own order is untouched
      expect(await prisma.order.findUniqueOrThrow({ where: { id: seeded.order.id } })).toMatchObject({ organizationId: source, testMode: false, providerRef: 'cs_test_123' });
    });

    it('does not copy the same order twice', async () => {
      await restore({ orders: 'marked_copy' });
      const again = await restore({ orders: 'marked_copy' });
      expect(await prisma.order.count({ where: { organizationId: target } })).toBe(1);
      expect(again.sections!.find((s) => s.name === 'personal')!.detail).toMatch(/1 already copied/);
    });
  });

  describe('form submissions, with a notice', () => {
    it('copies them, attached to the form here, says personal data was copied, and never twice', async () => {
      const report = await restore({ form_submissions: true });
      const subs = await prisma.formSubmission.findMany({ where: { organizationId: target }, include: { formRef: true, events: true } });
      expect(subs).toHaveLength(1);
      expect(subs[0]!.id).not.toBe(seeded.sub.id);
      expect(subs[0]).toMatchObject({ email: 'ada@example.test', status: 'in_progress', meta: { imported_from: { id: seeded.sub.id, environment: 'source' } } });
      expect(subs[0]!.formRef?.organizationId).toBe(target);
      expect(subs[0]!.events).toHaveLength(1);
      expect(report.to_finish!.join('\n')).toMatch(/Personal data was copied into this environment: 1 form submission/);
      expect(await prisma.order.count({ where: { organizationId: target } })).toBe(0);
      await restore({ form_submissions: true });
      expect(await prisma.formSubmission.count({ where: { organizationId: target } })).toBe(1);
    });
  });

  describe('where none of this is offered', () => {
    const everything = { webhooks: { [webhookOptionId(HOOK)]: { active: true, secret: true } }, provider_keys: { stripe: ['secret_key'] }, orders: 'marked_copy', form_submissions: true };
    const nothingCrossed = async () => {
      expect(await prisma.order.count({ where: { organizationId: target } })).toBe(0);
      expect(await prisma.formSubmission.count({ where: { organizationId: target } })).toBe(0);
      expect(await prisma.commerceCredential.count({ where: { organizationId: target } })).toBe(0);
      expect((await prisma.webhook.findMany({ where: { organizationId: target } })).every((w) => !w.isActive && w.secret === null)).toBe(true);
    };

    it('another tenant: nothing sensitive crosses, whatever is asked', async () => {
      await prisma.organization.update({ where: { id: target }, data: { tenantExternalId: 'tenant-2' } });
      const report = await restore(everything);
      expect(report.relation).toBe('other');
      expect(report.options).toBeUndefined();
      expect(report.sections!.find((s) => s.name === 'personal')!.detail).toMatch(/another tenant or installation/);
      await nothingCrossed();
    });

    it('an environment whose tenant is not known is treated as another tenant', async () => {
      await prisma.organization.update({ where: { id: target }, data: { tenantExternalId: null } });
      expect((await restore(everything)).relation).toBe('other');
      await nothingCrossed();
    });

    it('another installation: the same', async () => {
      const mine = process.env.COMMERCE_SECRET_KEY;
      process.env.COMMERCE_SECRET_KEY = 'a different installation key, 32+ chars long';
      try {
        pkg = fromFile(await exportPackage(source, { complete: true, level: 'personal', password, cost }));
      } finally {
        if (mine === undefined) delete process.env.COMMERCE_SECRET_KEY; else process.env.COMMERCE_SECRET_KEY = mine;
      }
      expect((await restore(everything)).relation).toBe('other');
      await nothingCrossed();
    });

    it('merge: choices are for a Replace restore only', async () => {
      const report = await restore(everything, { mode: 'merge' });
      expect(report.options).toBeUndefined();
      await nothingCrossed();
    });

    it('a choice that is not one is refused before anything changes', async () => {
      await expect(restore({ orders: 'as they are' })).rejects.toMatchObject({ status: 422 });
      await expect(restore({ provider_keys: { stripe: 'secret_key' } })).rejects.toMatchObject({ status: 422 });
      expect(await prisma.page.count({ where: { organizationId: target } })).toBe(0);
    });
  });

  it('the tenant is remembered when the Admin UI vouches for it, and a sibling is then recognised', async () => {
    const { rememberTenant } = await import('../../src/modules/transfer/tenant-link.js');
    await prisma.organization.update({ where: { id: target }, data: { tenantExternalId: null, externalId: 'env-target' } });
    const request = (headers: Record<string, string>) => ({ headers, user: { organizationId: target } }) as never;
    await rememberTenant(request({}));
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: target } })).tenantExternalId).toBeNull();
    // Outside production an unsigned header is believed, as with the actor header; a bad signature never is
    await rememberTenant(request({ 'x-loomwork-tenant': 'tenant-1', 'x-loomwork-tenant-signature': 't=1,v1=zz' }));
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: target } })).tenantExternalId).toBeNull();
    await rememberTenant(request({ 'x-loomwork-tenant': 'tenant-1' }));
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: target } })).tenantExternalId).toBe('tenant-1');
    expect((await restore(undefined, { dryRun: true })).relation).toBe('tenant');
  });
});

