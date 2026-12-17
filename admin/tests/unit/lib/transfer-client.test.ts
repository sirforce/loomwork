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
});
