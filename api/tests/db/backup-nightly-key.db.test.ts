/**
 * Spec 064, step 4: nightly backups run with nobody there to type a password. Once a backup password is set,
 * they hold personal data and secrets too, encrypted to its public key. Only the password opens them.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import type { BackupBucket } from '../../src/shared/storage/backup-bucket.js';
import { listNightlyBackups, restoreNightlyBackup, runNightlyBackups } from '../../src/modules/transfer/nightly.service.js';
import { clearBackupKey, setBackupKey, setBackupPassword } from '../../src/modules/transfer/backup-key.service.js';
import { verifyPackage } from '../../src/modules/transfer/manifest.js';
import type { LoomworkPackage } from '../../src/modules/transfer/package.types.js';
import { createOrganization, memoryStorage, seedRichContent } from './fixtures.js';

const password = 'correct horse battery staple';
const cost = { n: 2 ** 14 };
const now = new Date('2026-12-18T02:30:00Z');

function memoryBucket() {
  const objects = new Map<string, Buffer>();
  const bucket: BackupBucket = {
    put: async (key, body) => void objects.set(key, Buffer.from(body)),
    get: async (key) => objects.get(key) ?? null,
    list: async (prefix) => [...objects].filter(([k]) => k.startsWith(prefix)).map(([key, body]) => ({ key, size: body.length })),
    delete: async (key) => void objects.delete(key),
  } as BackupBucket;
  const only = () => JSON.parse(gunzipSync([...objects.values()][0]!).toString('utf8')) as LoomworkPackage;
  return { bucket, objects, only };
}

describe('nightly backups encrypted to a backup key (database)', () => {
  let org: string;
  let store: ReturnType<typeof memoryBucket>;

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver);
    org = (await createOrganization('source')).id;
    await seedRichContent(org, storage);
    await prisma.order.create({ data: { organizationId: org, tokenHash: 'nightly-order', provider: 'stripe', currency: 'EUR', subtotal: 100, total: 100, lines: [], email: 'grace@example.test' } });
    await prisma.webhook.create({ data: { organizationId: org, name: 'Hook', url: 'https://example.test/hook', events: ['PAGE_ALL'], secret: 'whsec-nightly' } });
    store = memoryBucket();
  });

  it('without a backup password, a nightly backup holds no personal data and no secrets', async () => {
    await runNightlyBackups({ now, bucket: store.bucket, log: () => {} });
    const pkg = store.only();
    expect(pkg.manifest!.encryption).toBeUndefined();
    expect(pkg).not.toHaveProperty('encrypted');
    expect(JSON.stringify(pkg)).not.toContain('grace@example.test');
    expect((await listNightlyBackups(org, store.bucket)).backup_key).toBeNull();
  });

  it('setting a backup password stores a public key and the hint, never the password or anything that decrypts', async () => {
    const key = await setBackupPassword(org, password, 'the horse one', cost);
    expect(key).toMatchObject({ hint: 'the horse one', fingerprint: expect.stringMatching(/^[0-9a-f]{16}$/) });
    const row = await prisma.organization.findUniqueOrThrow({ where: { id: org } });
    expect(Object.keys(row.backupKey as object).sort()).toEqual(['fingerprint', 'hint', 'n', 'p', 'public_key', 'r', 'salt', 'set_at']);
    expect(JSON.stringify(row)).not.toContain(password);
    expect((await listNightlyBackups(org, store.bucket)).backup_key).toEqual({ hint: 'the horse one', fingerprint: key.fingerprint, set_at: key.set_at });
  });

  it('with one, the nightly backup holds orders and secrets, encrypted, and the password restores them', async () => {
    await setBackupPassword(org, password, 'the horse one', cost);
    await runNightlyBackups({ now, bucket: store.bucket, log: () => {} });
    const pkg = store.only();
    const text = JSON.stringify(pkg);
    for (const clear of ['grace@example.test', 'whsec-nightly', 'nightly-order', password]) expect(text).not.toContain(clear);
    expect(pkg.manifest!.encryption).toMatchObject({ mode: 'x25519', hint: 'the horse one', sections: ['personal', 'secrets'] });
    expect(verifyPackage(pkg)).toMatchObject({ ok: true });

    await prisma.order.deleteMany({ where: { organizationId: org } });
    await prisma.webhook.updateMany({ where: { organizationId: org }, data: { secret: null } });

    await expect(restoreNightlyBackup(org, '2026-12-18', { password: 'definitely not the one' }, store.bucket)).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    const without = await restoreNightlyBackup(org, '2026-12-18', { dryRun: true }, store.bucket);
    expect(without.encryption).toEqual({ hint: 'the horse one', sections: ['personal', 'secrets'] });

    const report = await restoreNightlyBackup(org, '2026-12-18', { password, cost }, store.bucket);
    expect(report.sections!.filter((s) => ['personal', 'secrets'].includes(s.name)).map((s) => s.outcome)).toEqual(['restored', 'restored']);
    expect((await prisma.order.findMany({ where: { organizationId: org } })).map((o) => o.email)).toEqual(['grace@example.test']);
    expect((await prisma.webhook.findFirstOrThrow({ where: { organizationId: org } })).secret).toBe('whsec-nightly');
  });

  it('a new password applies from then on: older backups keep needing the one they were made with', async () => {
    const first = await setBackupPassword(org, password, 'first', cost);
    await runNightlyBackups({ now, bucket: store.bucket, log: () => {} });
    const second = await setBackupPassword(org, 'a completely different password', 'second', cost);
    expect(second.fingerprint).not.toBe(first.fingerprint);
    // The older backup says which key it was made for, and opens with the first password only
    expect(store.only().manifest!.encryption).toMatchObject({ fingerprint: first.fingerprint, hint: 'first' });
    await expect(restoreNightlyBackup(org, '2026-12-18', { password: 'a completely different password', dryRun: true }, store.bucket)).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    await expect(restoreNightlyBackup(org, '2026-12-18', { password, dryRun: true }, store.bucket)).resolves.toMatchObject({ dry_run: true });
  });

  it('the same key can be given to another environment of the tenant, and removed again', async () => {
    const other = (await createOrganization('other')).id;
    const key = await setBackupPassword(org, password, null, cost);
    await setBackupKey(other, key);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: other } })).backupKey).toEqual(key);
    await expect(setBackupKey(other, { ...key, public_key: 'not a key' })).rejects.toMatchObject({ status: 422 });

    await clearBackupKey(org);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: org } })).backupKey).toBeNull();
    await runNightlyBackups({ now, bucket: store.bucket, log: () => {} });
    const mine = JSON.parse(gunzipSync(store.objects.get([...store.objects.keys()].find((k) => k.includes('source'))!)!).toString('utf8')) as LoomworkPackage;
    expect(mine.manifest!.encryption).toBeUndefined();
  });
});
