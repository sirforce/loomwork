/**
 * Spec 064, step 2: a backup holds everything the environment owns that is not personal data or a secret
 * (version history, schedules, settings, integrations), and a restore is careful about where it lands.
 */
import { Prisma } from '@prisma/client';
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { verifyPackage } from '../../src/modules/transfer/manifest.js';
import { createBackup, getBackupPackage, listBackups, restoreBackup } from '../../src/modules/transfer/backup.service.js';
import { restoreWithSafety } from '../../src/modules/transfer/restore.service.js';
import { createOrganization, memoryStorage, seedRichContent } from './fixtures.js';

const fromFile = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Give the environment a history, a schedule, settings, webhooks and a payment provider. */
async function seedEverythingElse(organizationId: string) {
  const home = await prisma.page.findFirstOrThrow({ where: { organizationId, slug: 'home' } });
  await prisma.pageVersion.create({
    data: { pageId: home.id, locale: 'en', versionNumber: 2, status: 'PUBLISHED', title: 'Home, second', fields: { headline: 'Hello again' }, isDraft: false, changeSummary: 'New headline', changedFields: ['headline'] },
  });
  await prisma.pageVersion.create({
    data: { pageId: home.id, locale: 'en', versionNumber: 3, status: 'DRAFT', title: 'Home, third', fields: { headline: 'Draft headline' }, isDraft: true },
  });
  const about = await prisma.page.findFirstOrThrow({ where: { organizationId, slug: 'about' } });
  await prisma.contentSchedule.create({
    data: { organizationId, contentType: 'PAGE', contentId: about.id, scheduleType: 'ONE_TIME', publishAt: new Date('2030-01-01T09:00:00Z'), timezone: 'Europe/Amsterdam', status: 'PENDING', nextExecutionAt: new Date('2030-01-01T09:00:00Z') },
  });
  await prisma.organization.update({
    where: { id: organizationId },
    data: {
      auditRetention: '90d',
      settings: { locales: ['en', 'fr'], default_locale: 'en', retention: { form_submissions_days: 30, test_orders_days: null }, site: { name: 'Source site', base_url: 'https://source.example.test' } },
    },
  });
  await prisma.webhook.create({ data: { organizationId, name: 'Site revalidate', url: 'https://source.example.test/hook', events: ['PAGE_ALL', 'POST_ALL'], secret: 'whsec-source-one', isActive: true } });
  await prisma.webhook.create({ data: { organizationId, name: 'Orders', url: 'https://source.example.test/orders', events: ['ORDER_ALL'], secret: 'whsec-source-two', isActive: true, includeAnswers: true } });
  await prisma.commerceCredential.create({ data: { organizationId, provider: 'stripe', enabled: true, mode: 'test', sealed: 'sealed-not-a-real-value', hints: { secret_key: '4242' } } });
}

const versionsOf = async (organizationId: string, slug: string) =>
  (await prisma.pageVersion.findMany({ where: { page: { organizationId, slug } }, orderBy: [{ locale: 'asc' }, { versionNumber: 'asc' }] }))
    .map((v) => ({ locale: v.locale, n: v.versionNumber, title: v.title, draft: v.isDraft, summary: v.changeSummary }));

describe('complete backups and careful restore (database)', () => {
  let source: string;
  let target: string;

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver);
    source = (await createOrganization('source')).id;
    target = (await createOrganization('target')).id;
    await seedRichContent(source, storage);
    await seedEverythingElse(source);
  });

  describe('what a backup holds', () => {
    it('holds version history, schedules, settings and integrations, each with its checksum', async () => {
      const backup = await createBackup(source, { includeMedia: true });
      const pkg = await getBackupPackage(source, backup.id);
      expect(verifyPackage(pkg)).toMatchObject({ ok: true, verifiable: true });
      expect(Object.keys(pkg.manifest!.sections)).toEqual(expect.arrayContaining(['history', 'schedules', 'settings', 'integrations']));

      const home = pkg.history!.pages.find((p) => p.slug === 'home')!;
      expect(home.versions.filter((v) => v.locale === 'en').map((v) => v.version)).toEqual([1, 2, 3]);
      expect(home.versions.find((v) => v.version === 2)).toMatchObject({ title: 'Home, second', change_summary: 'New headline', changed_fields: ['headline'], is_draft: false });
      expect(pkg.schedules).toEqual([expect.objectContaining({ content_type: 'page', slug: 'about', page_type: 'landing-page', schedule_type: 'ONE_TIME', timezone: 'Europe/Amsterdam', publish_at: '2030-01-01T09:00:00.000Z' })]);
      expect(pkg.settings).toMatchObject({ audit_retention: '90d', organization: { locales: ['en', 'fr'], retention: { form_submissions_days: 30 } } });
      // Site settings keep travelling in "site", not twice
      expect(pkg.settings!.organization).not.toHaveProperty('site');
      expect(pkg.integrations!.webhooks).toEqual([
        { name: 'Orders', url: 'https://source.example.test/orders', events: ['ORDER_ALL'], is_active: true, include_answers: true, has_secret: true },
        { name: 'Site revalidate', url: 'https://source.example.test/hook', events: ['PAGE_ALL', 'POST_ALL'], is_active: true, include_answers: false, has_secret: true },
      ]);
      expect(pkg.integrations!.payment_providers).toEqual([{ provider: 'stripe', enabled: true, mode: 'test' }]);
    });

    it('never holds a secret: no webhook signing secret, no provider key, no key hint', async () => {
      // (Origin keys are random: one may hold any four digits)
      const text = JSON.stringify(await exportPackage(source, { includeMedia: 'reference', complete: true })).replace(/"origin_key":"[^"]+"/g, '');
      for (const secret of ['whsec-source-one', 'whsec-source-two', 'sealed-not-a-real-value', '4242']) expect(text).not.toContain(secret);
    });

    it('a plain export stays portable content: no history, settings or integrations', async () => {
      const pkg = await exportPackage(source, { includeMedia: 'reference' });
      for (const key of ['history', 'schedules', 'settings', 'integrations']) expect(pkg).not.toHaveProperty(key);
    });

    it('the list says what each backup holds', async () => {
      await createBackup(source, { includeMedia: false, label: 'Before launch' });
      const [b] = await listBackups(source);
      expect(b).toMatchObject({ label: 'Before launch', kind: 'manual', expires_at: null, holds: expect.arrayContaining(['content', 'history', 'schedules', 'settings', 'integrations']) });
      expect(b!.holds).not.toContain('media');
    });
  });

  describe('restore into the same environment', () => {
    it('a schedule that could not run comes back as one that could not run, not as one that is waiting (spec 083)', async () => {
      // (Unknown states are restored as waiting: a failed schedule whose time has passed would have run at once)
      await prisma.contentSchedule.updateMany({ where: { organizationId: source }, data: { status: 'FAILED', nextExecutionAt: null, failure: { reason: 'content_invalid', message: 'Headline is required', at: '2030-01-01T09:00:10.000Z' }, createdBy: { type: 'admin_user', id: 'u1', email: 'ada@example.com' } } });
      const backup = await createBackup(source, { includeMedia: true });
      // Who scheduled is not in a backup: people belong to the Admin UI, as for review notes
      expect(JSON.stringify((await exportPackage(source, { includeMedia: 'reference', complete: true })).schedules)).not.toContain('ada@example.com');
      await prisma.contentSchedule.deleteMany({ where: { organizationId: source } });
      await restoreBackup(source, backup.id, {});
      expect(await prisma.contentSchedule.findMany({ where: { organizationId: source } })).toEqual([expect.objectContaining({ status: 'FAILED', nextExecutionAt: null })]);
    });

    it('a schedule whose time passed before the backup came back does not run by itself, and one that says nonsense is not restored', async () => {
      // As a backup holds it when it is restored a week after the day it was for (and with a zone that is none)
      const late = new Date(Date.now() - 7 * 86_400_000);
      await prisma.contentSchedule.updateMany({ where: { organizationId: source }, data: { publishAt: late, nextExecutionAt: late, status: 'PENDING', timezone: 'Mars/Olympus' } });
      let backup = await createBackup(source, { includeMedia: true });
      await prisma.contentSchedule.deleteMany({ where: { organizationId: source } });
      await restoreBackup(source, backup.id, {});
      expect(await prisma.contentSchedule.findMany({ where: { organizationId: source } })).toEqual([
        expect.objectContaining({ status: 'FAILED', nextExecutionAt: null, timezone: 'UTC', failure: expect.objectContaining({ reason: 'arrived_late', step: 'publish' }) }),
      ]);
      // A recurring rule that could make every run throw is not brought in at all
      await prisma.contentSchedule.updateMany({ where: { organizationId: source }, data: { scheduleType: 'RECURRING', status: 'PENDING', failure: Prisma.DbNull, recurringRule: { startDate: 'soon', daysOfWeek: ['mon'] }, windowStart: '25:99', windowEnd: '26:00' } });
      backup = await createBackup(source, { includeMedia: true });
      await restoreBackup(source, backup.id, {});
      expect(await prisma.contentSchedule.count({ where: { organizationId: source } })).toBe(0);
    });

    it('returns history, schedules, settings and webhooks to the backup, and keeps the secrets the environment has', async () => {
      const backup = await createBackup(source, { includeMedia: true });
      const before = await versionsOf(source, 'home');

      // Life goes on after the backup
      const home = await prisma.page.findFirstOrThrow({ where: { organizationId: source, slug: 'home' } });
      await prisma.pageVersion.create({ data: { pageId: home.id, locale: 'en', versionNumber: 4, status: 'PUBLISHED', title: 'Home, mistake', fields: {}, isDraft: false } });
      await prisma.contentSchedule.deleteMany({ where: { organizationId: source } });
      await prisma.organization.update({ where: { id: source }, data: { auditRetention: 'forever', settings: { locales: ['en'], site: { name: 'Changed', base_url: 'https://source.example.test' } } } });
      await prisma.webhook.deleteMany({ where: { organizationId: source, name: 'Orders' } });
      await prisma.webhook.updateMany({ where: { organizationId: source, name: 'Site revalidate' }, data: { isActive: false, events: ['PAGE_PUBLISHED'] } });
      await prisma.webhook.create({ data: { organizationId: source, name: 'Added later', url: 'https://later.example.test/', events: ['PAGE_ALL'] } });
      await prisma.commerceCredential.updateMany({ where: { organizationId: source }, data: { enabled: false } });

      const report = await restoreBackup(source, backup.id, {});
      expect(report.relation).toBe('same');
      expect(report.sections).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'history', outcome: 'restored' }),
        expect.objectContaining({ name: 'schedules', outcome: 'restored' }),
        expect.objectContaining({ name: 'settings', outcome: 'restored' }),
        expect.objectContaining({ name: 'integrations', outcome: 'restored' }),
      ]));

      expect(await versionsOf(source, 'home')).toEqual(before);
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: source, slug: 'about' } });
      expect(await prisma.contentSchedule.findMany({ where: { organizationId: source } })).toEqual([
        expect.objectContaining({ contentType: 'PAGE', contentId: about.id, status: 'PENDING', timezone: 'Europe/Amsterdam' }),
      ]);
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: source } });
      expect(org.settings).toMatchObject({ locales: ['en', 'fr'], site: { name: 'Source site' } });
      // Never shortened by a restore: retention periods (the next clean-up would delete data) and the tenant's audit retention
      expect((org.settings as { retention: unknown }).retention).toEqual({ form_submissions_days: null, test_orders_days: null });
      expect(org.auditRetention).toBe('forever');
      expect(report.to_finish.join('\n')).toMatch(/retention period was shorter/);
      expect(report.to_finish.join('\n')).toMatch(/Audit log retention was "90d"/);

      const hooks = await prisma.webhook.findMany({ where: { organizationId: source }, orderBy: { name: 'asc' } });
      expect(hooks.map((h) => [h.name, h.isActive, h.events])).toEqual([
        ['Orders', false, ['ORDER_ALL']],
        ['Site revalidate', true, ['PAGE_ALL', 'POST_ALL']],
      ]);
      // The webhook that still existed keeps its signing secret. The one that had been deleted has none to give
      // back, so it returns switched off: unsigned deliveries to a site that checks signatures only fail
      expect(hooks.find((h) => h.name === 'Site revalidate')!.secret).toBe('whsec-source-one');
      expect(hooks.find((h) => h.name === 'Orders')!.secret).toBeNull();
      expect(report.to_finish.join(' ')).toMatch(/"Orders".*signing secret/);

      const stripe = await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: source } });
      expect(stripe).toMatchObject({ enabled: true, mode: 'test', sealed: 'sealed-not-a-real-value' });
    });

    it('keeps collection item numbers, so links and orders that name them still fit', async () => {
      const backup = await createBackup(source, { includeMedia: true });
      await prisma.collectionItem.deleteMany({ where: { organizationId: source, numericId: 1 } });
      await restoreBackup(source, backup.id, {});
      const items = await prisma.collectionItem.findMany({ where: { organizationId: source }, orderBy: { numericId: 'asc' }, include: { versions: true } });
      expect(items.map((i) => i.numericId)).toEqual([1, 2]);
      expect((items[1]!.versions[0]!.fields as { related: number }).related).toBe(1);
      // The next new item does not reuse a number
      expect((await prisma.organization.findUniqueOrThrow({ where: { id: source } })).collectionItemCounter).toBeGreaterThanOrEqual(2);
    });

    it('a provider whose keys are gone is not invented: it is listed as something to finish', async () => {
      const backup = await createBackup(source, { includeMedia: false });
      await prisma.commerceCredential.deleteMany({ where: { organizationId: source } });
      const report = await restoreBackup(source, backup.id, {});
      expect(await prisma.commerceCredential.count({ where: { organizationId: source } })).toBe(0);
      expect(report.to_finish.join(' ')).toMatch(/stripe.*keys/i);
    });

    it('merge leaves history, settings and integrations alone and says so', async () => {
      const backup = await createBackup(source, { includeMedia: false });
      await prisma.webhook.deleteMany({ where: { organizationId: source } });
      const report = await restoreBackup(source, backup.id, { mode: 'merge' });
      expect(report.sections.filter((s) => s.outcome === 'skipped').map((s) => s.name).sort()).toEqual(['history', 'integrations', 'notes', 'schedules', 'settings']);
      expect(await prisma.webhook.count({ where: { organizationId: source } })).toBe(0);
    });

    it('a damaged history is left out with the override: content is restored with its latest versions', async () => {
      const backup = await createBackup(source, { includeMedia: false });
      const pkg = fromFile(await getBackupPackage(source, backup.id));
      pkg.history!.pages[0]!.versions[0]!.title = 'Changed in the file';
      await expect(importPackage(source, pkg, { mode: 'replace' })).rejects.toMatchObject({ code: 'PACKAGE_DAMAGED' });
      const report = await importPackage(source, pkg, { mode: 'replace', allowDamaged: true });
      expect(report.warnings.join(' ')).toMatch(/Skipped "history"/);
      expect((await versionsOf(source, 'home')).filter((v) => v.locale === 'en').length).toBeLessThan(3);
    });
  });

  describe('restore into a different environment', () => {
    beforeEach(async () => {
      await prisma.organization.update({ where: { id: target }, data: { settings: { site: { name: 'Target', base_url: 'https://target.example.test' } } } });
      await prisma.commerceCredential.create({ data: { organizationId: target, provider: 'stripe', enabled: true, mode: 'live', sealed: 'sealed-target', hints: {} } });
    });

    it('carries nothing that belongs to the source alone', async () => {
      const pkg = fromFile(await exportPackage(source, { includeMedia: 'inline', complete: true }));
      const report = await importPackage(target, pkg, { mode: 'replace' });
      expect(report.relation).toBe('other');

      // Webhooks arrive switched off: their addresses are the source's sites
      const hooks = await prisma.webhook.findMany({ where: { organizationId: target }, orderBy: { name: 'asc' } });
      expect(hooks.map((h) => [h.name, h.isActive, h.secret])).toEqual([['Orders', false, null], ['Site revalidate', false, null]]);
      // The site address stays the target's; the other settings are restored
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: target } });
      expect(org.settings).toMatchObject({ locales: ['en', 'fr'], site: { name: 'Source site', base_url: 'https://target.example.test' } });
      expect(org.auditRetention).toBe('forever');
      // The target's own payment provider is not touched
      expect(await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: target } })).toMatchObject({ enabled: true, mode: 'live', sealed: 'sealed-target' });
      // Version history stays with the source: the copy starts from the latest versions
      expect(report.sections.find((s) => s.name === 'history')).toMatchObject({ outcome: 'skipped' });
      expect((await versionsOf(target, 'home')).filter((v) => v.locale === 'en').map((v) => [v.n, v.title])).toEqual([[1, 'Home, second'], [2, 'Home, third']]);
      // Schedules come with the content they belong to
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: target, slug: 'about' } });
      expect(await prisma.contentSchedule.count({ where: { organizationId: target, contentId: about.id } })).toBe(1);

      expect(report.to_finish.join('\n')).toMatch(/2 webhooks are switched off/);
    });

    it('the preview says the same and changes nothing', async () => {
      const pkg = fromFile(await exportPackage(source, { includeMedia: 'reference', complete: true }));
      const report = await importPackage(target, pkg, { mode: 'replace', dryRun: true });
      expect(report).toMatchObject({ dry_run: true, relation: 'other' });
      expect(report.sections.find((s) => s.name === 'integrations')).toMatchObject({ outcome: 'restored' });
      expect(await prisma.webhook.count({ where: { organizationId: target } })).toBe(0);
      expect(await prisma.contentBackup.count({ where: { organizationId: target } })).toBe(0);
    });
  });

  describe('safety backup', () => {
    it('a Replace restore first backs up the target, for seven days, and can so be reversed', async () => {
      const backup = await createBackup(source, { includeMedia: true, label: 'Monday' });
      await prisma.page.updateMany({ where: { organizationId: source, slug: 'about' }, data: { slug: 'about-renamed' } });

      const report = await restoreBackup(source, backup.id, {});
      const safety = report.safety_backup!;
      expect(safety.label).toBe('Before restore of Monday');
      const days = (new Date(safety.expires_at).getTime() - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(6.9);
      expect(days).toBeLessThan(7.1);
      expect((await listBackups(source)).find((b) => b.id === safety.id)).toMatchObject({ kind: 'safety' });

      // Reverse the restore
      await restoreBackup(source, safety.id, {});
      expect(await prisma.page.count({ where: { organizationId: source, slug: 'about-renamed', deletedAt: null } })).toBe(1);
    });

    it('is not made for a preview, a merge, or when asked not to', async () => {
      const backup = await createBackup(source, { includeMedia: false });
      await restoreBackup(source, backup.id, { dryRun: true });
      await restoreBackup(source, backup.id, { mode: 'merge' });
      const r = await restoreBackup(source, backup.id, { safetyBackup: false });
      expect(r.safety_backup).toBeUndefined();
      expect(await prisma.contentBackup.count({ where: { organizationId: source } })).toBe(1);
    });

    it('a package that is refused leaves no safety backup behind', async () => {
      const backup = await createBackup(source, { includeMedia: false });
      const pkg = fromFile(await getBackupPackage(source, backup.id));
      pkg.pages[0]!.slug = 'changed-in-the-file';
      await expect(restoreWithSafety(source, pkg, { mode: 'replace' }, 'a damaged file')).rejects.toMatchObject({ code: 'PACKAGE_DAMAGED' });
      await expect(restoreWithSafety(source, { nonsense: true } as never, { mode: 'replace' }, 'nonsense')).rejects.toMatchObject({ status: 422 });
      expect(await prisma.contentBackup.count({ where: { organizationId: source } })).toBe(1);
    });

    it('expires: an old safety backup is removed, a backup someone made is kept', async () => {
      const backup = await createBackup(source, { includeMedia: false });
      const { safety_backup } = await restoreBackup(source, backup.id, {});
      await prisma.contentBackup.update({ where: { id: safety_backup!.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await listBackups(source)).map((b) => b.id)).toEqual([backup.id]);
      expect(await prisma.contentBackup.count({ where: { organizationId: source } })).toBe(1);
    });
  });
});
