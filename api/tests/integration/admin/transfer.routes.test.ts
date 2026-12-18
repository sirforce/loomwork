import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { generateApiToken } from '../../../src/shared/auth/token.js';

vi.mock('../../../src/config/env.js', async (importOriginal) => {
  const original = await importOriginal() as Record<string, unknown>;
  return {
    ...original,
    loadEnv: vi.fn(() => ({
      API_PORT: 3800,
      API_HOST: '0.0.0.0',
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'test-jwt-secret-not-a-known-default-value-32c',
      LEGACY_ADMIN_AUTH: true,
      R2_ACCOUNT_ID: 'test-account',
      R2_ACCESS_KEY_ID: 'test-key',
      R2_SECRET_ACCESS_KEY: 'test-secret',
      R2_BUCKET_NAME: 'test-bucket',
      R2_PUBLIC_URL: 'https://pub-test.r2.dev',
      IMAGEFLOW_URL: 'http://localhost:8080',
      IMAGEFLOW_SECURITY_KEY: undefined,
      IMAGEFLOW_ALLOW_UNSIGNED: true,
      CORS_ORIGINS: ['http://localhost:3801'],
      RATE_LIMIT_MAX: 1000,
      RATE_LIMIT_WINDOW_MS: 60000,
    })),
  };
});

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: { apiToken: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock('../../../src/modules/transfer/export.service.js', () => ({
  exportPackage: vi.fn(async () => ({ format: 'loomwork-package', version: 1, source: { slug: 'acme' }, scope: { kind: 'full' }, pages: [] })),
}));
vi.mock('../../../src/modules/transfer/import.service.js', () => ({
  importPackage: vi.fn(async () => ({ dry_run: true, mode: 'merge', created: {}, updated: {}, skipped: {}, deleted: {}, warnings: [] })),
}));
vi.mock('../../../src/modules/transfer/backup.service.js', () => ({
  createBackup: vi.fn(async () => ({ id: 'b1' })),
  listBackups: vi.fn(async () => [{ id: 'b1' }]),
  getBackupPackage: vi.fn(async () => ({ format: 'loomwork-package', source: { slug: 'acme' }, scope: { kind: 'full' } })),
  restoreBackup: vi.fn(async () => ({ mode: 'replace' })),
  deleteBackup: vi.fn(async () => {}),
}));

vi.mock('../../../src/modules/transfer/nightly.service.js', async (importOriginal) => {
  const original = (await importOriginal()) as Record<string, unknown>;
  return {
    isValidNightlyDate: original.isValidNightlyDate,
    listNightlyBackups: vi.fn(async () => ({ configured: true, items: [{ key: 'acme/production/2026-12-16.loomwork.json.gz', date: '2026-12-16', size: 9 }] })),
    restoreNightlyBackup: vi.fn(async () => ({ dry_run: true, mode: 'replace', created: {}, updated: {}, skipped: {}, deleted: {}, warnings: [] })),
  };
});

import { prisma } from '../../../src/shared/database/client.js';
import { listNightlyBackups, restoreNightlyBackup } from '../../../src/modules/transfer/nightly.service.js';
import { exportPackage } from '../../../src/modules/transfer/export.service.js';
import { importPackage } from '../../../src/modules/transfer/import.service.js';
import { createBackup, restoreBackup, deleteBackup } from '../../../src/modules/transfer/backup.service.js';

describe('Transfer routes (spec 050)', () => {
  let app: FastifyInstance;
  let write: string;
  let read: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    write = generateApiToken('WRITE');
    read = generateApiToken('READ');
  });
  afterAll(async () => app.close());

  const asKey = (type: 'READ' | 'WRITE') =>
    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue({ id: 't', type, expiresAt: null, organization: { id: 'org-1' } } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.apiToken.update).mockReturnValue(Promise.resolve({}) as never);
  });

  it('refuses read keys', async () => {
    asKey('READ');
    await request(app.server).post('/v2/admin/export/').set('Authorization', `Bearer ${read}`).send({}).expect(403);
    await request(app.server).get('/v2/admin/backups/').query({ auth_token: read }).expect(403);
  });

  it('exports with the selection and media option, as a download', async () => {
    asKey('WRITE');
    const res = await request(app.server)
      .post('/v2/admin/export/')
      .set('Authorization', `Bearer ${write}`)
      .send({ items: ['post:cold-brew'], include_media: 'inline' })
      .expect(200);
    expect(exportPackage).toHaveBeenCalledWith('org-1', { items: ['post:cold-brew'], includeMedia: 'inline' });
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="loomwork-acme-full-/);
  });

  it('imports with mode and dry run, accepting large packages', async () => {
    asKey('WRITE');
    const big = { format: 'loomwork-package', version: 1, media: [{ data: 'x'.repeat(3 * 1024 * 1024) }] };
    await request(app.server)
      .post('/v2/admin/import/')
      .set('Authorization', `Bearer ${write}`)
      .send({ package: big, mode: 'skip_existing', dry_run: true })
      .expect(200);
    expect(importPackage).toHaveBeenCalledWith('org-1', big, expect.objectContaining({ mode: 'skip_existing', dryRun: true }));
  });

  it('a Replace import first backs up the environment, unless told not to; a preview never does (spec 064)', async () => {
    asKey('WRITE');
    const pkg = { format: 'loomwork-package', version: 1, source: { name: 'Acme / Production', slug: 'acme' } };
    vi.mocked(createBackup).mockClear();
    vi.mocked(createBackup).mockResolvedValueOnce({ id: 's1', label: 'Before restore of Acme / Production', expires_at: '2026-12-25T00:00:00.000Z' } as never);
    const res = await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: pkg, mode: 'replace' }).expect(200);
    expect(createBackup).toHaveBeenCalledWith('org-1', expect.objectContaining({ kind: 'safety', label: 'Before restore of Acme / Production', includeMedia: true }));
    expect(res.body.data.safety_backup).toEqual({ id: 's1', label: 'Before restore of Acme / Production', expires_at: '2026-12-25T00:00:00.000Z' });

    vi.mocked(createBackup).mockClear();
    await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: pkg, mode: 'replace', dry_run: true }).expect(200);
    await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: pkg, mode: 'replace', safety_backup: false }).expect(200);
    await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: pkg, mode: 'merge' }).expect(200);
    expect(createBackup).not.toHaveBeenCalled();
  });

  it('passes the level, password and hint of an encrypted backup through, and the password of a restore (spec 064)', async () => {
    asKey('WRITE');
    vi.mocked(createBackup).mockClear();
    await request(app.server).post('/v2/admin/backups/').set('Authorization', `Bearer ${write}`)
      .send({ level: 'everything', password: 'correct horse battery staple', hint: 'the horse one' }).expect(201);
    expect(createBackup).toHaveBeenCalledWith('org-1', expect.objectContaining({ level: 'everything', password: 'correct horse battery staple', hint: 'the horse one' }));
    await request(app.server).post('/v2/admin/backups/b1/restore/').set('Authorization', `Bearer ${write}`).send({ password: 'correct horse battery staple', dry_run: true }).expect(200);
    expect(restoreBackup).toHaveBeenLastCalledWith('org-1', 'b1', expect.objectContaining({ password: 'correct horse battery staple', dryRun: true }));
    await request(app.server).post('/v2/admin/backups/').set('Authorization', `Bearer ${write}`).send({ level: 'all of it' }).expect(422);
  });

  it('restores only picked items when given them, for stored and nightly backups (spec 064 §7.5)', async () => {
    asKey('WRITE');
    await request(app.server).post('/v2/admin/backups/b1/restore/').set('Authorization', `Bearer ${write}`).send({ items: ['page:landing/home', 'post:hello'], dry_run: true }).expect(200);
    expect(restoreBackup).toHaveBeenLastCalledWith('org-1', 'b1', expect.objectContaining({ items: ['page:landing/home', 'post:hello'], dryRun: true }));
    await request(app.server).post('/v2/admin/backups/nightly/2026-12-18/restore/').set('Authorization', `Bearer ${write}`).send({ items: ['post:hello'] }).expect(200);
    expect(restoreNightlyBackup).toHaveBeenLastCalledWith('org-1', '2026-12-18', expect.objectContaining({ items: ['post:hello'] }));
    await request(app.server).post('/v2/admin/backups/b1/restore/').set('Authorization', `Bearer ${write}`).send({ items: 'everything' }).expect(422);
    // Browsing needs a write key, like every other backup route
    asKey('READ');
    await request(app.server).get('/v2/admin/backups/b1/contents/?kind=pages').set('Authorization', `Bearer ${read}`).expect(403);
  });

  it('imports with update_media (refresh existing media only), which restores do not take', async () => {
    asKey('WRITE');
    const pkg = { format: 'loomwork-package', version: 1, media: [] };
    await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: pkg, mode: 'update_media' }).expect(200);
    expect(importPackage).toHaveBeenCalledWith('org-1', pkg, expect.objectContaining({ mode: 'update_media', dryRun: undefined }));
    await request(app.server).post('/v2/admin/backups/b1/restore/').set('Authorization', `Bearer ${write}`).send({ mode: 'update_media' }).expect(422);
    const replaceText = [{ from: 'Old alt text', to: 'New alt text' }];
    await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: pkg, mode: 'update_media', replace_text: replaceText }).expect(200);
    expect(importPackage).toHaveBeenLastCalledWith('org-1', pkg, expect.objectContaining({ mode: 'update_media', dryRun: undefined, replaceText }));
    await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: pkg, mode: 'merge', replace_text: replaceText }).expect(422);
    await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: pkg, mode: 'update_media', replace_text: [{ from: 'short', to: 'x' }] }).expect(422);
  });

  it('rejects an unknown import mode', async () => {
    asKey('WRITE');
    await request(app.server)
      .post('/v2/admin/import/')
      .set('Authorization', `Bearer ${write}`)
      .send({ package: {}, mode: 'wipe' })
      .expect(422);
  });

  it('manages backups', async () => {
    asKey('WRITE');
    const auth = { Authorization: `Bearer ${write}` };
    await request(app.server).post('/v2/admin/backups/').set(auth).send({ label: 'x' }).expect(201);
    const list = await request(app.server).get('/v2/admin/backups/').set(auth).expect(200);
    expect(list.body.data).toEqual([{ id: 'b1' }]);
    await request(app.server).get('/v2/admin/backups/b1/').set(auth).expect(200);
    await request(app.server).post('/v2/admin/backups/b1/restore/').set(auth).send({ dry_run: true }).expect(200);
    expect(restoreBackup).toHaveBeenCalledWith('org-1', 'b1', expect.objectContaining({ mode: undefined, dryRun: true }));
    await request(app.server).delete('/v2/admin/backups/b1/').set(auth).expect(204);
    expect(deleteBackup).toHaveBeenCalledWith('org-1', 'b1');
  });

  describe('nightly backups (spec 058 §5)', () => {
    it('refuses read keys', async () => {
      asKey('READ');
      await request(app.server).get('/v2/admin/backups/nightly/').set('Authorization', `Bearer ${read}`).expect(403);
      await request(app.server).post('/v2/admin/backups/nightly/2026-12-16/restore/').set('Authorization', `Bearer ${read}`).send({}).expect(403);
      expect(restoreNightlyBackup).not.toHaveBeenCalled();
    });

    it("lists the organization's nightly backups", async () => {
      asKey('WRITE');
      const res = await request(app.server).get('/v2/admin/backups/nightly/').set('Authorization', `Bearer ${write}`).expect(200);
      expect(listNightlyBackups).toHaveBeenCalledWith('org-1');
      expect(res.body).toEqual({ configured: true, data: [{ key: 'acme/production/2026-12-16.loomwork.json.gz', date: '2026-12-16', size: 9 }] });
    });

    it('reports an unconfigured bucket with an empty list', async () => {
      asKey('WRITE');
      vi.mocked(listNightlyBackups).mockResolvedValueOnce({ configured: false, items: [] });
      const res = await request(app.server).get('/v2/admin/backups/nightly/').set('Authorization', `Bearer ${write}`).expect(200);
      expect(res.body).toEqual({ configured: false, data: [] });
    });

    it('restores one, with dry run and mode', async () => {
      asKey('WRITE');
      const res = await request(app.server)
        .post('/v2/admin/backups/nightly/2026-12-16/restore/')
        .set('Authorization', `Bearer ${write}`)
        .send({ dry_run: true, mode: 'merge' })
        .expect(200);
      expect(restoreNightlyBackup).toHaveBeenCalledWith('org-1', '2026-12-16', expect.objectContaining({ mode: 'merge', dryRun: true }));
      expect(res.body.data.dry_run).toBe(true);
    });

    it('rejects dates that are not YYYY-MM-DD', async () => {
      asKey('WRITE');
      for (const date of ['2026-13-01', '..%2F..%2Fother', '2026-12-16.loomwork.json.gz', 'latest']) {
        const res = await request(app.server).post(`/v2/admin/backups/nightly/${date}/restore/`).set('Authorization', `Bearer ${write}`).send({});
        expect([404, 422]).toContain(res.status);
      }
      expect(restoreNightlyBackup).not.toHaveBeenCalled();
    });

    it('rejects an unknown mode', async () => {
      asKey('WRITE');
      await request(app.server).post('/v2/admin/backups/nightly/2026-12-16/restore/').set('Authorization', `Bearer ${write}`).send({ mode: 'wipe' }).expect(422);
    });
  });
});
