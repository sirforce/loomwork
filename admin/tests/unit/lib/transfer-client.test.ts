import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  exportContent,
  previewImport,
  runImport,
  listBackups,
  createBackup,
  restoreBackup,
  deleteBackup,
  backupDownloadUrl,
  packageFilename,
} from '../../../src/lib/transfer-client';

describe('transfer-client', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const call = (i = 0) => ({ url: fetchMock.mock.calls[i][0], init: fetchMock.mock.calls[i][1] ?? {} });

  it('exports a selection through the CMS proxy', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ format: 'loomwork-package' })));
    const pkg = await exportContent({ items: ['post:cold-brew'], includeMedia: 'inline' });
    expect(pkg).toEqual({ format: 'loomwork-package' });
    expect(call().url).toBe('/api/cms/admin/export/');
    expect(JSON.parse(call().init.body)).toEqual({ items: ['post:cold-brew'], include_media: 'inline' });
  });

  it('previews an import as a dry run, then runs it', async () => {
    const pkg = { format: 'loomwork-package', version: 1 };
    await previewImport(pkg, 'replace');
    expect(call(0).url).toBe('/api/cms/admin/import/');
    expect(JSON.parse(call(0).init.body)).toEqual({ package: pkg, mode: 'replace', dry_run: true });

    await runImport(pkg, 'merge');
    expect(JSON.parse(call(1).init.body)).toEqual({ package: pkg, mode: 'merge', dry_run: false });
  });

  it('manages backups', async () => {
    await listBackups();
    expect(call(0).url).toBe('/api/cms/admin/backups/');
    await createBackup({ label: 'Before launch', includeMedia: true });
    expect(JSON.parse(call(1).init.body)).toEqual({ label: 'Before launch', include_media: true });
    await restoreBackup('b1', { dryRun: true });
    expect(call(2).url).toBe('/api/cms/admin/backups/b1/restore/');
    expect(JSON.parse(call(2).init.body)).toEqual({ dry_run: true });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await deleteBackup('b1');
    expect(call(3)).toMatchObject({ url: '/api/cms/admin/backups/b1/', init: { method: 'DELETE' } });
    expect(backupDownloadUrl('b1')).toBe('/api/cms/admin/backups/b1/');
  });

  it('surfaces the API error message', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Validation failed', details: { package: ['Not a Loomwork package'] } }), { status: 422 }));
    await expect(previewImport({}, 'merge')).rejects.toThrow(/Not a Loomwork package/);
  });

  it('names downloaded packages after the source and scope', () => {
    expect(packageFilename({ source: { slug: 'acme-production' }, scope: { kind: 'item' } }, new Date('2026-12-17T10:00:00Z'))).toBe(
      'loomwork-acme-production-item-2026-12-17.json'
    );
  });

  describe('checksums (spec 064)', () => {
    const verification = { ok: false, verifiable: true, version: 2, manifest_ok: true, sections: [], media: { files: 0, checked: 0, damaged: [] }, damaged: ['posts'] };

    it('a damaged package is its own kind of error, carrying what is damaged', async () => {
      const { PackageDamagedError } = await import('../../../src/lib/transfer-client');
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 422, code: 'PACKAGE_DAMAGED', message: 'This package does not match its checksums (posts). Nothing was changed.', details: { verification } }), { status: 422 })
      );
      const err = await previewImport({ format: 'loomwork-package' }, 'merge').catch((e) => e);
      expect(err).toBeInstanceOf(PackageDamagedError);
      expect(err.verification.damaged).toEqual(['posts']);
      expect(err.message).toContain('Nothing was changed');
    });

    it('only sends the override when asked to leave out the damaged parts', async () => {
      await previewImport({ format: 'loomwork-package' }, 'merge');
      expect(JSON.parse(call(0).init.body)).not.toHaveProperty('allow_damaged');
      await runImport({ format: 'loomwork-package' }, 'merge', true);
      expect(JSON.parse(call(1).init.body)).toMatchObject({ dry_run: false, allow_damaged: true });
      await restoreBackup('b1', { dryRun: true, allowDamaged: true });
      expect(JSON.parse(call(2).init.body)).toEqual({ dry_run: true, allow_damaged: true });
    });

    it('verifies a file and a stored backup without changing anything', async () => {
      const { verifyPackageFile, verifyBackup } = await import('../../../src/lib/transfer-client');
      // A new Response each time: a body can be read once
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: { ...verification, ok: true, damaged: [] } }), { status: 200 }));
      expect((await verifyPackageFile({ format: 'loomwork-package' })).ok).toBe(true);
      expect(call(0).url).toBe('/api/cms/admin/verify/');
      expect((await verifyBackup('b 1')).ok).toBe(true);
      expect(call(1).url).toBe('/api/cms/admin/backups/b%201/verify/');
      expect(call(1).init.method ?? 'GET').toBe('GET');
    });
  });
});


describe('a package with published content that does not fit its type (spec 079)', () => {
  it('is refused in words, not with the details meant for programs', async () => {
    const { runImport } = await import('@/lib/transfer-client');
    const message = 'Nothing was imported, because some published content does not fit its type: page guide/a: Lead is required';
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'CONTENT_INVALID', message, details: { problems: [{ path: 'lead' }], problem_count: 1 } }, { status: 422 })));
    await expect(runImport({}, 'merge')).rejects.toThrow(message);
    vi.unstubAllGlobals();
  });
});
