import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import {
  createBackup,
  listBackups,
  getBackupPackage,
  restoreBackup,
  deleteBackup,
} from '../../src/modules/transfer/backup.service.js';
import { createOrganization, memoryStorage, seedRichContent } from './fixtures.js';

describe('stored backups (database)', () => {
  let org: string;
  let other: string;

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver);
    org = (await createOrganization('org')).id;
    other = (await createOrganization('other')).id;
    await seedRichContent(org, storage);
  });

  it('creates, lists and downloads a backup', async () => {
    const backup = await createBackup(org, { label: 'Before launch', includeMedia: true });
    expect(backup).toMatchObject({ label: 'Before launch', includes_media: true, counts: { pages: 2, posts: 1, media: 1 } });

    const list = await listBackups(org);
    expect(list.map((b) => b.id)).toEqual([backup.id]);

    const pkg = await getBackupPackage(org, backup.id);
    expect(pkg.pages).toHaveLength(2);
    expect(pkg.media[0]!.data).toBeDefined();
  });

  it('restores a backup over later changes', async () => {
    const backup = await createBackup(org, {});
    await prisma.page.deleteMany({ where: { organizationId: org, slug: 'home' } });

    const report = await restoreBackup(org, backup.id, {});
    expect(report.mode).toBe('replace');
    expect(await prisma.page.count({ where: { organizationId: org } })).toBe(2);
  });

  it("can't read, restore or delete another organization's backup", async () => {
    const backup = await createBackup(org, {});
    await expect(getBackupPackage(other, backup.id)).rejects.toMatchObject({ status: 404 });
    await expect(restoreBackup(other, backup.id, {})).rejects.toMatchObject({ status: 404 });
    await expect(deleteBackup(other, backup.id)).rejects.toMatchObject({ status: 404 });
    expect(await listBackups(other)).toEqual([]);
  });

  it('deletes a backup', async () => {
    const backup = await createBackup(org, {});
    await deleteBackup(org, backup.id);
    expect(await listBackups(org)).toEqual([]);
  });
});
