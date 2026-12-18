import { describe, it, expect, vi, beforeEach } from 'vitest';
import { gzipSync, gunzipSync } from 'node:zlib';

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: { organization: { findMany: vi.fn(), findUnique: vi.fn() } },
}));
vi.mock('../../../src/modules/transfer/export.service.js', () => ({ exportPackage: vi.fn() }));
vi.mock('../../../src/modules/transfer/import.service.js', () => ({ importPackage: vi.fn() }));
vi.mock('../../../src/shared/audit/writer.js', () => ({ recordAuditEvent: vi.fn() }));

import { prisma } from '../../../src/shared/database/client.js';
import { exportPackage } from '../../../src/modules/transfer/export.service.js';
import { importPackage } from '../../../src/modules/transfer/import.service.js';
import { recordAuditEvent } from '../../../src/shared/audit/writer.js';
import {
  backupPrefix,
  isValidNightlyDate,
  nightlyRetentionDays,
  runNightlyBackups,
  listNightlyBackups,
  restoreNightlyBackup,
} from '../../../src/modules/transfer/nightly.service.js';
import type { BackupBucket } from '../../../src/shared/storage/backup-bucket.js';

/** An in-memory bucket with the BackupBucket surface. */
function memoryBucket(initial: Record<string, Buffer> = {}) {
  const objects = new Map(Object.entries(initial));
  const bucket = {
    objects,
    put: vi.fn(async (key: string, body: Buffer) => void objects.set(key, body)),
    list: vi.fn(async (prefix: string) =>
      [...objects.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, b]) => ({ key, size: b.length, lastModified: null }))
    ),
    get: vi.fn(async (key: string) => objects.get(key) ?? null),
    delete: vi.fn(async (key: string) => void objects.delete(key)),
  };
  return bucket as typeof bucket & BackupBucket;
}

const orgs = [
  { id: 'o1', name: 'Ember & Oak / Production', slug: 'ember-oak-production', settings: { provisioning: { tenant_slug: 'ember-oak', environment_slug: 'production' } } },
  { id: 'o2', name: 'Loose', slug: 'loose-org', settings: {} },
];
const now = new Date('2026-12-17T02:30:00Z');
const pkg = (slug: string) => ({ format: 'loomwork-package', version: 1, source: { slug }, scope: { kind: 'full' }, pages: [] });

describe('nightly backups (spec 058 §5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.organization.findMany).mockResolvedValue(orgs as never);
    vi.mocked(exportPackage).mockImplementation(async (id: string) => pkg(id) as never);
  });

  it('lays files out by tenant and environment, with a fallback for organizations without them', () => {
    expect(backupPrefix(orgs[0]!)).toBe('ember-oak/production/');
    expect(backupPrefix(orgs[1]!)).toBe('_unassigned/loose-org/');
    expect(backupPrefix({ slug: 'x', settings: { provisioning: { tenant_slug: '../a', environment_slug: 'b' } } })).toBe('_unassigned/x/');
  });

  it('validates dates strictly', () => {
    expect(isValidNightlyDate('2026-12-17')).toBe(true);
    expect(isValidNightlyDate('2026-02-30')).toBe(false);
    expect(isValidNightlyDate('../2026-12-17')).toBe(false);
    expect(isValidNightlyDate('2026-12-17.loomwork')).toBe(false);
    expect(isValidNightlyDate('20261217')).toBe(false);
  });

  it('reads the retention from BACKUP_RETENTION_DAYS, 30 by default', () => {
    expect(nightlyRetentionDays({})).toBe(30);
    expect(nightlyRetentionDays({ BACKUP_RETENTION_DAYS: '7' })).toBe(7);
    expect(nightlyRetentionDays({ BACKUP_RETENTION_DAYS: 'nope' })).toBe(30);
    expect(nightlyRetentionDays({ BACKUP_RETENTION_DAYS: '0' })).toBe(30);
  });

  it('exports every organization with media, gzipped, under its prefix', async () => {
    const bucket = memoryBucket();
    const result = await runNightlyBackups({ bucket, now });
    expect(result).toEqual({ exported: 2, failed: 0, deleted: 0 });
    expect(exportPackage).toHaveBeenCalledWith('o1', { includeMedia: 'inline', complete: true });
    expect([...bucket.objects.keys()].sort()).toEqual([
      '_unassigned/loose-org/2026-12-17.loomwork.json.gz',
      'ember-oak/production/2026-12-17.loomwork.json.gz',
    ]);
    const body = bucket.objects.get('ember-oak/production/2026-12-17.loomwork.json.gz')!;
    expect(JSON.parse(gunzipSync(body).toString('utf8'))).toEqual(pkg('o1'));
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'o1', actorType: 'system', action: 'data.backup.nightly_created', resourceId: '2026-12-17' })
    );
  });

  it('deletes only backups older than the retention, by the date in the key', async () => {
    const old = gzipSync('{}');
    const bucket = memoryBucket({
      'ember-oak/production/2026-11-16.loomwork.json.gz': old, // 31 days: deleted
      'ember-oak/production/2026-11-17.loomwork.json.gz': old, // 30 days: kept
      'ember-oak/production/2026-12-01.loomwork.json.gz': old,
      'ember-oak/production/notes.txt': old, // not a nightly backup: never touched
      'ember-oak/production-2/2020-01-01.loomwork.json.gz': old, // another prefix
    });
    vi.mocked(prisma.organization.findMany).mockResolvedValue([orgs[0]] as never);
    const result = await runNightlyBackups({ bucket, now, retentionDays: 30 });
    expect(result).toEqual({ exported: 1, failed: 0, deleted: 1 });
    expect(bucket.delete).toHaveBeenCalledTimes(1);
    expect(bucket.delete).toHaveBeenCalledWith('ember-oak/production/2026-11-16.loomwork.json.gz');
    expect(bucket.objects.has('ember-oak/production/notes.txt')).toBe(true);
    expect(bucket.objects.has('ember-oak/production-2/2020-01-01.loomwork.json.gz')).toBe(true);
  });

  it('keeps going when one environment fails, and records the failure', async () => {
    vi.mocked(exportPackage).mockImplementation(async (id: string) => {
      if (id === 'o1') throw new Error('database hiccup');
      return pkg(id) as never;
    });
    const bucket = memoryBucket({ 'ember-oak/production/2026-01-01.loomwork.json.gz': gzipSync('{}') });
    const result = await runNightlyBackups({ bucket, now });
    expect(result.exported).toBe(1);
    expect(result.failed).toBe(1);
    // An environment whose export failed keeps its old backups
    expect(bucket.objects.has('ember-oak/production/2026-01-01.loomwork.json.gz')).toBe(true);
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'o1', action: 'data.backup.nightly_failed', outcome: 'failure' })
    );
  });

  it('does nothing when no bucket is configured', async () => {
    const log = vi.fn();
    const result = await runNightlyBackups({ bucket: null, now, log });
    expect(result).toEqual({ exported: 0, failed: 0, deleted: 0, configured: false });
    expect(exportPackage).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("lists an organization's nightly backups, newest first", async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue(orgs[0] as never);
    const bucket = memoryBucket({
      'ember-oak/production/2026-12-15.loomwork.json.gz': Buffer.alloc(5),
      'ember-oak/production/2026-12-16.loomwork.json.gz': Buffer.alloc(7),
      'ember-oak/production/junk': Buffer.alloc(1),
    });
    expect(await listNightlyBackups('o1', bucket)).toEqual({
      configured: true,
      items: [
        { key: 'ember-oak/production/2026-12-16.loomwork.json.gz', date: '2026-12-16', size: 7 },
        { key: 'ember-oak/production/2026-12-15.loomwork.json.gz', date: '2026-12-15', size: 5 },
      ],
      // No backup password set: nightly backups hold no personal data (spec 064 §8)
      backup_key: null,
    });
    expect(await listNightlyBackups('o1', null)).toEqual({ configured: false, items: [], backup_key: null });
  });

  it('restores a nightly backup through the import path, replace mode by default', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue(orgs[0] as never);
    vi.mocked(importPackage).mockResolvedValue({ dry_run: true } as never);
    const bucket = memoryBucket({ 'ember-oak/production/2026-12-16.loomwork.json.gz': gzipSync(JSON.stringify(pkg('o1'))) });
    const report = await restoreNightlyBackup('o1', '2026-12-16', { dryRun: true }, bucket);
    expect(report).toEqual({ dry_run: true });
    expect(importPackage).toHaveBeenCalledWith('o1', pkg('o1'), { mode: 'replace', dryRun: true });
  });

  it('refuses invalid dates, missing backups and an unconfigured bucket', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue(orgs[0] as never);
    const bucket = memoryBucket();
    await expect(restoreNightlyBackup('o1', '../x', {}, bucket)).rejects.toMatchObject({ status: 422 });
    await expect(restoreNightlyBackup('o1', '2026-12-16', {}, bucket)).rejects.toMatchObject({ status: 404 });
    await expect(restoreNightlyBackup('o1', '2026-12-16', {}, null)).rejects.toMatchObject({ status: 409 });
    expect(importPackage).not.toHaveBeenCalled();
  });
});
