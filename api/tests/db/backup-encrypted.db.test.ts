/**
 * Spec 064, step 3: personal data (orders, form submissions) and secrets (signing secrets, provider keys) are
 * backed up only encrypted, with a password that is never stored, and restored only into the environment they
 * came from.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { verifyPackage } from '../../src/modules/transfer/manifest.js';
import { createBackup, getBackupPackage, listBackups, restoreBackup } from '../../src/modules/transfer/backup.service.js';
import { seal } from '../../src/modules/commerce/secret-box.js';
import { createOrganization, memoryStorage, seedRichContent } from './fixtures.js';

const password = 'correct horse battery staple';
// The smallest cost the reader accepts, so the suite stays fast
const cost = { n: 2 ** 14 };
const fromFile = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

async function seedSensitive(organizationId: string) {
  const form = await prisma.form.create({ data: { organizationId, key: 'contact', name: 'Contact', status: 'published' } });
  const sub = await prisma.formSubmission.create({
    data: { organizationId, form: 'contact', formId: form.id, name: 'Ada Lovelace', email: 'ada@example.test', message: 'Hello there', answers: { phone: '+31 6 1234 5678' }, status: 'in_progress', tags: ['vip'] },
  });
  await prisma.formSubmissionEvent.create({ data: { submissionId: sub.id, type: 'status_changed', actor: 'editor@example.test', data: { to: 'in_progress' } } });
  await prisma.formStat.create({ data: { formId: form.id, day: new Date('2026-12-01'), views: 40, starts: 12, submissions: 3 } });
  const order = await prisma.order.create({
    data: {
      organizationId, tokenHash: 'hash-of-order-token-1', provider: 'stripe', providerRef: 'cs_test_123', status: 'paid', currency: 'EUR', subtotal: 4000, total: 4200, tax: 200,
      email: 'grace@example.test', name: 'Grace Hopper', shippingAddress: { line1: '1 Harbor Road', city: 'Rotterdam' }, lines: [{ ref: 1, name: 'Beans', quantity: 2, unit: 2000 }], testMode: true, paidAt: new Date('2026-12-10T12:00:00Z'),
    },
  });
  await prisma.orderEvent.create({ data: { orderId: order.id, type: 'paid', actor: 'stripe', data: { amount: 4200 } } });
  await prisma.webhook.create({ data: { organizationId, name: 'Site revalidate', url: 'https://source.example.test/hook', events: ['PAGE_ALL'], secret: 'whsec-source-one', isActive: true } });
  await prisma.commerceCredential.create({ data: { organizationId, provider: 'stripe', enabled: true, mode: 'test', sealed: seal(JSON.stringify({ secret_key: 'sk_test_not_a_real_key_0000' })), hints: { secret_key: '0000' } } });
  return { order, sub, form };
}

describe('encrypted backups of personal data and secrets (database)', () => {
  let source: string;
  let target: string;
  let seeded: Awaited<ReturnType<typeof seedSensitive>>;

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver);
    source = (await createOrganization('source')).id;
    target = (await createOrganization('target')).id;
    await seedRichContent(source, storage);
    seeded = await seedSensitive(source);
  });

  const everything = () => createBackup(source, { includeMedia: false, level: 'everything', password, hint: 'the horse one', cost });

  describe('making one', () => {
    it('holds orders, submissions and secrets, none of them readable, and verifies without the password', async () => {
      const backup = await everything();
      const pkg = await getBackupPackage(source, backup.id);
      const text = JSON.stringify(pkg);
      for (const clear of ['grace@example.test', 'Grace Hopper', 'ada@example.test', '1 Harbor Road', '+31 6 1234 5678', 'whsec-source-one', 'sk_test_not_a_real_key_0000', 'hash-of-order-token-1', password]) {
        expect(text).not.toContain(clear);
      }
      expect(pkg).not.toHaveProperty('personal');
      expect(pkg).not.toHaveProperty('secrets');
      expect(verifyPackage(pkg)).toMatchObject({ ok: true, verifiable: true });
      expect(pkg.manifest!.sections.personal).toMatchObject({ items: 3 }); // an order, a submission, a day of statistics
      expect(pkg.manifest!.sections.secrets).toMatchObject({ items: 2 }); // a signing secret, a provider's keys
      expect(pkg.manifest!.encryption).toMatchObject({ kdf: 'scrypt', hint: 'the horse one', sections: ['personal', 'secrets'] });
    });

    it('the list says it is encrypted and gives the hint, never the password', async () => {
      await everything();
      const [b] = await listBackups(source);
      expect(b).toMatchObject({ encrypted: true, hint: 'the horse one', holds: expect.arrayContaining(['personal', 'secrets', 'content']) });
      const row = await prisma.contentBackup.findFirstOrThrow({ where: { organizationId: source } });
      expect(JSON.stringify({ ...row, data: null })).not.toContain(password);
    });

    it('never writes personal data or secrets unencrypted: the upper levels need a password', async () => {
      await expect(createBackup(source, { level: 'personal' })).rejects.toMatchObject({ status: 422 });
      await expect(createBackup(source, { level: 'everything', password: 'too short' })).rejects.toMatchObject({ status: 422 });
      await expect(exportPackage(source, { complete: true, level: 'everything' })).rejects.toMatchObject({ status: 422 });
      expect(await prisma.contentBackup.count()).toBe(0);
    });

    it('"content and personal data" holds no secrets; "content" holds neither and takes no password', async () => {
      const personal = await getBackupPackage(source, (await createBackup(source, { level: 'personal', password, cost })).id);
      expect(personal.manifest!.encryption!.sections).toEqual(['personal']);
      expect(personal.manifest!.sections).not.toHaveProperty('secrets');
      const content = await getBackupPackage(source, (await createBackup(source, {})).id);
      expect(content.manifest!.encryption).toBeUndefined();
      expect(content).not.toHaveProperty('encrypted');
      await expect(createBackup(source, { level: 'content', password })).rejects.toMatchObject({ status: 422 });
    });
  });

  describe('restoring into the environment it came from', () => {
    it('with the password, orders, submissions, statistics and secrets return as they were', async () => {
      const backup = await everything();
      await prisma.order.deleteMany({ where: { organizationId: source } });
      await prisma.order.create({ data: { organizationId: source, tokenHash: 'made-after-the-backup', provider: 'stripe', currency: 'EUR', subtotal: 1, total: 1, lines: [] } });
      await prisma.formSubmission.deleteMany({ where: { organizationId: source } });
      await prisma.formStat.deleteMany({});
      await prisma.webhook.deleteMany({ where: { organizationId: source } });
      await prisma.commerceCredential.deleteMany({ where: { organizationId: source } });

      const report = await restoreBackup(source, backup.id, { password });
      expect(report.sections).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'personal', outcome: 'restored' }),
        expect.objectContaining({ name: 'secrets', outcome: 'restored' }),
      ]));

      const orders = await prisma.order.findMany({ where: { organizationId: source }, include: { events: true } });
      expect(orders).toHaveLength(1);
      expect(orders[0]).toMatchObject({ id: seeded.order.id, tokenHash: 'hash-of-order-token-1', email: 'grace@example.test', status: 'paid', total: 4200, providerRef: 'cs_test_123' });
      expect(orders[0]!.paidAt?.toISOString()).toBe('2026-12-10T12:00:00.000Z');
      expect(orders[0]!.events.map((e) => [e.type, e.actor])).toEqual([['paid', 'stripe']]);

      const subs = await prisma.formSubmission.findMany({ where: { organizationId: source }, include: { events: true, formRef: true } });
      expect(subs).toHaveLength(1);
      expect(subs[0]).toMatchObject({ id: seeded.sub.id, email: 'ada@example.test', status: 'in_progress', tags: ['vip'], answers: { phone: '+31 6 1234 5678' } });
      expect(subs[0]!.formRef?.key).toBe('contact');
      expect(subs[0]!.events).toHaveLength(1);
      expect(await prisma.formStat.findMany({ where: { form: { organizationId: source } } })).toEqual([expect.objectContaining({ views: 40, starts: 12, submissions: 3 })]);

      // The webhook is back with its signing secret, and so switched on as it was
      expect(await prisma.webhook.findMany({ where: { organizationId: source } })).toEqual([expect.objectContaining({ name: 'Site revalidate', secret: 'whsec-source-one', isActive: true })]);
      expect(await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: source } })).toMatchObject({ provider: 'stripe', enabled: true, mode: 'test', hints: { secret_key: '0000' } });
      expect(report.to_finish).toEqual([]);
      expect(JSON.stringify(report)).not.toContain(password);
    });

    it('the safety backup made first is encrypted with the same password, so the orders it replaces are not lost', async () => {
      const backup = await everything();
      await prisma.order.create({ data: { organizationId: source, tokenHash: 'made-after-the-backup', provider: 'stripe', currency: 'EUR', subtotal: 1, total: 1, lines: [] } });
      const report = await restoreBackup(source, backup.id, { password });
      expect(await prisma.order.count({ where: { organizationId: source } })).toBe(1);
      const safety = (await listBackups(source)).find((b) => b.id === report.safety_backup!.id)!;
      expect(safety).toMatchObject({ kind: 'safety', encrypted: true, holds: expect.arrayContaining(['personal', 'secrets']) });
      expect(safety.hint).toMatch(/same password/i);

      await restoreBackup(source, safety.id, { password, safetyBackup: false });
      expect((await prisma.order.findMany({ where: { organizationId: source } })).map((o) => o.tokenHash).sort()).toEqual(['hash-of-order-token-1', 'made-after-the-backup']);
    });

    it('without the password the rest is restored, and the encrypted sections are listed as skipped', async () => {
      const backup = await everything();
      await prisma.order.deleteMany({ where: { organizationId: source } });
      const report = await restoreBackup(source, backup.id, {});
      expect(report.sections!.filter((s) => s.outcome === 'skipped').map((s) => [s.name, s.detail])).toEqual([
        ['personal', expect.stringMatching(/password/i)],
        ['secrets', expect.stringMatching(/password/i)],
      ]);
      expect(report.encryption).toEqual({ hint: 'the horse one', sections: ['personal', 'secrets'] });
      expect(await prisma.order.count({ where: { organizationId: source } })).toBe(0);
      expect(await prisma.page.count({ where: { organizationId: source, deletedAt: null } })).toBe(2);
    });

    it('a wrong password changes nothing, not even in a preview, and leaves no safety backup', async () => {
      const backup = await everything();
      await prisma.page.updateMany({ where: { organizationId: source, slug: 'about' }, data: { slug: 'about-renamed' } });
      await expect(restoreBackup(source, backup.id, { password: 'definitely not the one' })).rejects.toMatchObject({ status: 422, code: 'WRONG_PASSWORD' });
      await expect(restoreBackup(source, backup.id, { password: 'definitely not the one', dryRun: true })).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
      expect(await prisma.page.count({ where: { organizationId: source, slug: 'about-renamed' } })).toBe(1);
      expect(await prisma.contentBackup.count({ where: { organizationId: source } })).toBe(1);
    });

    it('keys sealed by another installation are not written: they are listed as something to finish', async () => {
      await prisma.commerceCredential.updateMany({ where: { organizationId: source }, data: { sealed: 'v1.bm90.YQ.cmVhbA' } });
      const backup = await everything();
      await prisma.commerceCredential.deleteMany({ where: { organizationId: source } });
      const report = await restoreBackup(source, backup.id, { password });
      expect(await prisma.commerceCredential.count({ where: { organizationId: source } })).toBe(0);
      expect(report.to_finish!.join(' ')).toMatch(/stripe.*cannot be read by this installation/i);
    });

    it('merge never touches personal data or secrets', async () => {
      const backup = await everything();
      await prisma.order.deleteMany({ where: { organizationId: source } });
      const report = await restoreBackup(source, backup.id, { mode: 'merge', password });
      expect(report.sections!.filter((s) => ['personal', 'secrets'].includes(s.name)).every((s) => s.outcome === 'skipped')).toBe(true);
      expect(await prisma.order.count({ where: { organizationId: source } })).toBe(0);
    });
  });

  describe('restoring into another environment', () => {
    it('personal data and secrets stay behind, even with the password', async () => {
      const pkg = fromFile(await exportPackage(source, { complete: true, level: 'everything', password, cost, includeMedia: 'inline' }));
      await prisma.order.create({ data: { organizationId: target, tokenHash: 'the-targets-own', provider: 'stripe', currency: 'EUR', subtotal: 1, total: 1, lines: [] } });
      const report = await importPackage(target, pkg, { mode: 'replace', password });
      expect(report.relation).toBe('other');
      expect(report.sections!.filter((s) => ['personal', 'secrets'].includes(s.name)).map((s) => [s.name, s.outcome, s.detail])).toEqual([
        ['personal', 'skipped', expect.stringMatching(/environment it came from/)],
        ['secrets', 'skipped', expect.stringMatching(/environment it came from/)],
      ]);
      expect((await prisma.order.findMany({ where: { organizationId: target } })).map((o) => o.tokenHash)).toEqual(['the-targets-own']);
      expect(await prisma.formSubmission.count({ where: { organizationId: target } })).toBe(0);
      expect(await prisma.commerceCredential.count({ where: { organizationId: target } })).toBe(0);
      expect((await prisma.webhook.findMany({ where: { organizationId: target } })).map((w) => [w.isActive, w.secret])).toEqual([[false, null]]);
    });
  });

  it('a changed encrypted section is caught by its checksum before any password is asked for', async () => {
    const pkg = fromFile(await exportPackage(source, { complete: true, level: 'everything', password, cost }));
    const body = Buffer.from(pkg.encrypted!.personal!.ciphertext, 'base64');
    body[3] = body[3]! ^ 1;
    pkg.encrypted!.personal!.ciphertext = body.toString('base64');
    expect(verifyPackage(pkg)).toMatchObject({ ok: false, damaged: ['personal'] });
    await expect(importPackage(source, pkg, { mode: 'replace', password })).rejects.toMatchObject({ code: 'PACKAGE_DAMAGED' });
    // With the override the damaged section is left out and the other encrypted section still restores
    const report = await importPackage(source, pkg, { mode: 'replace', password, allowDamaged: true });
    expect(report.sections!.find((s) => s.name === 'secrets')).toMatchObject({ outcome: 'restored' });
    expect(report.sections!.find((s) => s.name === 'personal')).toBeUndefined();
  });
});
