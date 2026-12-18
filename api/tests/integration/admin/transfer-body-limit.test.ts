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

import { prisma } from '../../../src/shared/database/client.js';
import { importPackage } from '../../../src/modules/transfer/import.service.js';
import { importBodyLimit, DEFAULT_IMPORT_MAX_BYTES } from '../../../src/modules/transfer/transfer.routes.js';

describe('importBodyLimit (spec 058)', () => {
  it('defaults to 64 MiB (room for sample packages with video and audio inline)', () => {
    expect(DEFAULT_IMPORT_MAX_BYTES).toBe(64 * 1024 * 1024);
    expect(importBodyLimit({})).toBe(67108864);
  });
  it('reads IMPORT_MAX_BYTES', () => {
    expect(importBodyLimit({ IMPORT_MAX_BYTES: '33554432' })).toBe(33554432);
  });
  it('falls back to the default for invalid or non-positive values', () => {
    for (const v of ['', 'abc', '0', '-5', '1.5', '12MB']) expect(importBodyLimit({ IMPORT_MAX_BYTES: v })).toBe(67108864);
  });
});

describe('Import body limit from IMPORT_MAX_BYTES (spec 058)', () => {
  let app: FastifyInstance;
  let write: string;
  const previous = process.env.IMPORT_MAX_BYTES;

  beforeAll(async () => {
    process.env.IMPORT_MAX_BYTES = '2048';
    app = await buildApp({ logger: false });
    await app.ready();
    write = generateApiToken('WRITE');
  });
  afterAll(async () => {
    if (previous === undefined) delete process.env.IMPORT_MAX_BYTES;
    else process.env.IMPORT_MAX_BYTES = previous;
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.apiToken.update).mockReturnValue(Promise.resolve({}) as never);
    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue({ id: 't', type: 'WRITE', expiresAt: null, organization: { id: 'org-1' } } as never);
  });

  it('accepts a package under the limit', async () => {
    await request(app.server)
      .post('/v2/admin/import/')
      .set('Authorization', `Bearer ${write}`)
      .send({ package: { format: 'loomwork-package', version: 1 }, dry_run: true })
      .expect(200);
    expect(importPackage).toHaveBeenCalled();
  });

  it('answers 413 for a body over the configured limit', async () => {
    const res = await request(app.server)
      .post('/v2/admin/import/')
      .set('Authorization', `Bearer ${write}`)
      .send({ package: { format: 'loomwork-package', version: 1, media: [{ data: 'x'.repeat(4096) }] } })
      .expect(413);
    // A clear code and message, not a generic "unexpected error"
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
    expect(res.body.message).toMatch(/too large/i);
    expect(importPackage).not.toHaveBeenCalled();
  });

  it('leaves other routes on their own limits', async () => {
    await request(app.server)
      .post('/v2/admin/export/')
      .set('Authorization', `Bearer ${write}`)
      .send({ items: ['x'.repeat(4096)] })
      .expect(200);
  });
});
