// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async (_env: string, type: 'READ' | 'WRITE') => (type === 'WRITE' ? 'cms_write_' + 'a'.repeat(32) : null)),
}));

import {
  parseSampleIndex,
  loadSampleIndex,
  fetchSamplePackage,
  importSample,
  samplesMaxBytes,
  clearSampleIndexCache,
  toPublicSample,
  SampleError,
  DEFAULT_SAMPLES_INDEX_URL,
  type SampleEntry,
} from '../../../src/lib/samples';
import { getProxyKey } from '../../../src/lib/environment-keys';

const sha = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');
const pkgText = (slug: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: 'loomwork-package',
    version: 1,
    source: { name: `${slug} sample`, slug },
    scope: { kind: 'full' },
    site: { name: `Site ${slug}`, description: `About ${slug}` },
    pages: [{}, {}],
    posts: [{}],
    collection_items: [{}, {}, {}],
    media: [{}],
    forms: [],
    ...extra,
  });

const entry = (over: Partial<Record<string, unknown>> = {}) => ({
  name: 'Relay',
  set: 'relay',
  description: 'A SaaS site',
  starter: 'sveltekit',
  counts: { pages: 2, posts: 1 },
  size: 100,
  preview_image: 'relay.preview.png',
  sha256: 'a'.repeat(64),
  url: 'relay.loomwork.json',
  ...over,
});

const INDEX_URL = 'https://www.loomwork.link/samples/index.json';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'loomwork-samples-'));
}

beforeEach(() => clearSampleIndexCache());

describe('parseSampleIndex', () => {
  it('resolves relative urls and preview images against the index URL', () => {
    const index = parseSampleIndex({ version: 1, generated_at: '2026-12-17T00:00:00.000Z', samples: [entry()] }, INDEX_URL);
    expect(index.samples).toHaveLength(1);
    expect(index.samples[0]!.url).toBe('https://www.loomwork.link/samples/relay.loomwork.json');
    expect(index.samples[0]!.preview_image).toBe('https://www.loomwork.link/samples/relay.preview.png');
    expect(index.samples[0]!.starter).toBe('sveltekit');
  });

  it('keeps absolute urls and accepts a JSON string', () => {
    const json = JSON.stringify({ version: 1, samples: [entry({ url: 'https://github.example/r/relay.loomwork.json', preview_image: null })] });
    const index = parseSampleIndex(json, INDEX_URL);
    expect(index.samples[0]!.url).toBe('https://github.example/r/relay.loomwork.json');
    expect(index.samples[0]!.preview_image).toBeNull();
  });

  it('drops invalid entries and duplicate sets', () => {
    const index = parseSampleIndex(
      {
        version: 1,
        samples: [
          entry(),
          entry({ set: 'relay', name: 'Duplicate' }),
          entry({ set: 'bad', sha256: 'nothex' }),
          entry({ set: 'neg', size: -1 }),
          entry({ set: '../etc', url: 'x.json' }),
          entry({ set: 'js', url: 'javascript:alert(1)' }),
          { set: 'partial' },
          'nonsense',
        ],
      },
      INDEX_URL
    );
    expect(index.samples.map((s) => s.set)).toEqual(['relay']);
    expect(index.samples[0]!.name).toBe('Relay');
  });

  it('lowercases sha256', () => {
    const index = parseSampleIndex({ version: 1, samples: [entry({ sha256: 'A'.repeat(64) })] }, INDEX_URL);
    expect(index.samples[0]!.sha256).toBe('a'.repeat(64));
  });

  it('rejects a document that is not a version 1 index', () => {
    expect(() => parseSampleIndex({ version: 2, samples: [] }, INDEX_URL)).toThrow(SampleError);
    expect(() => parseSampleIndex('not json', INDEX_URL)).toThrow(SampleError);
    expect(() => parseSampleIndex({ version: 1 }, INDEX_URL)).toThrow(SampleError);
  });
});

describe('samplesMaxBytes', () => {
  it('defaults to 64 MiB (packages with video and audio inline) and reads SAMPLES_MAX_BYTES', () => {
    expect(samplesMaxBytes({})).toBe(64 * 1024 * 1024);
    expect(samplesMaxBytes({ SAMPLES_MAX_BYTES: '1000' })).toBe(1000);
    expect(samplesMaxBytes({ SAMPLES_MAX_BYTES: '-1' })).toBe(64 * 1024 * 1024);
    expect(samplesMaxBytes({ SAMPLES_MAX_BYTES: 'abc' })).toBe(64 * 1024 * 1024);
  });
});

describe('loadSampleIndex', () => {
  it('fetches SAMPLES_INDEX_URL (default loomwork.link) and caches it briefly', async () => {
    expect(DEFAULT_SAMPLES_INDEX_URL).toBe('https://www.loomwork.link/samples/index.json');
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ version: 1, samples: [entry()] }), { status: 200 }));
    const a = await loadSampleIndex({ env: {}, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe(DEFAULT_SAMPLES_INDEX_URL);
    expect(a.source).toBe('url');
    expect(a.index.samples[0]!.url).toBe('https://www.loomwork.link/samples/relay.loomwork.json');
    await loadSampleIndex({ env: {}, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('uses a configured index URL', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ version: 1, samples: [entry()] }), { status: 200 }));
    const r = await loadSampleIndex({ env: { SAMPLES_INDEX_URL: 'https://mirror.example/s/index.json' }, fetchImpl });
    expect(r.index.samples[0]!.url).toBe('https://mirror.example/s/relay.loomwork.json');
  });

  it('reports an unreachable index as a 502 SampleError', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 500 }));
    await expect(loadSampleIndex({ env: {}, fetchImpl })).rejects.toMatchObject({ status: 502 });
    const failing = vi.fn(async () => {
      throw new Error('network down');
    });
    await expect(loadSampleIndex({ env: {}, fetchImpl: failing })).rejects.toMatchObject({ status: 502 });
  });

  it('reads <SAMPLES_DIR>/index.json when there is one', async () => {
    const dir = tmpDir();
    const text = pkgText('relay');
    fs.writeFileSync(path.join(dir, 'relay.loomwork.json'), text);
    fs.writeFileSync(
      path.join(dir, 'index.json'),
      JSON.stringify({ version: 1, samples: [entry({ sha256: sha(text), size: text.length })] })
    );
    const fetchImpl = vi.fn();
    const r = await loadSampleIndex({ env: { SAMPLES_DIR: dir }, fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(r.source).toBe('dir');
    expect(r.index.samples[0]!.url).toBe(pathToFileURL(path.join(dir, 'relay.loomwork.json')).href);
    expect(r.index.samples[0]!.name).toBe('Relay');
  });

  it('without index.json, builds entries from the packages in SAMPLES_DIR', async () => {
    const dir = tmpDir();
    const relay = pkgText('relay');
    fs.writeFileSync(path.join(dir, 'relay.loomwork.json'), relay);
    fs.writeFileSync(path.join(dir, 'harbor-table.loomwork.json'), pkgText('harbor-table'));
    fs.writeFileSync(path.join(dir, 'relay.preview.png'), 'png');
    fs.writeFileSync(path.join(dir, 'broken.loomwork.json'), '{not json');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const r = await loadSampleIndex({ env: { SAMPLES_DIR: dir } });
    expect(r.index.samples.map((s) => s.set)).toEqual(['harbor-table', 'relay']);
    const s = r.index.samples.find((x) => x.set === 'relay')!;
    expect(s.sha256).toBe(sha(relay));
    expect(s.size).toBe(Buffer.byteLength(relay));
    expect(s.name).toBe('Site relay');
    expect(s.description).toBe('About relay');
    expect(s.counts).toMatchObject({ pages: 2, posts: 1, items: 3, media: 1, forms: 0 });
    expect(s.preview_image).toBe(pathToFileURL(path.join(dir, 'relay.preview.png')).href);
    expect(r.index.samples.find((x) => x.set === 'harbor-table')!.preview_image).toBeNull();
  });
});

describe('toPublicSample', () => {
  it('points file previews at the Admin preview route and hides file urls', () => {
    const s = toPublicSample({
      ...entry({ url: 'file:///srv/samples/relay.loomwork.json', preview_image: 'file:///srv/samples/relay.preview.png' }),
    } as SampleEntry);
    expect(s.preview_image).toBe('/api/samples/relay/preview');
    expect(s.download_url).toBeNull();
    const r = toPublicSample(entry({ url: 'https://x.example/relay.loomwork.json', preview_image: 'https://x.example/p.png' }) as SampleEntry);
    expect(r.preview_image).toBe('https://x.example/p.png');
    expect(r.download_url).toBe('https://x.example/relay.loomwork.json');
  });
});

describe('fetchSamplePackage', () => {
  it('reads a package from SAMPLES_DIR and checks its sha256', async () => {
    const dir = tmpDir();
    const text = pkgText('relay');
    const file = path.join(dir, 'relay.loomwork.json');
    fs.writeFileSync(file, text);
    const e = { ...entry(), url: pathToFileURL(file).href, sha256: sha(text), size: text.length } as SampleEntry;
    const bytes = await fetchSamplePackage(e, { env: { SAMPLES_DIR: dir } });
    expect(bytes.toString('utf8')).toBe(text);
  });

  it('rejects a package whose sha256 does not match', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'relay.loomwork.json');
    fs.writeFileSync(file, pkgText('relay'));
    const e = { ...entry(), url: pathToFileURL(file).href, sha256: 'b'.repeat(64) } as SampleEntry;
    const err = await fetchSamplePackage(e, { env: { SAMPLES_DIR: dir } }).catch((x) => x);
    expect(err).toBeInstanceOf(SampleError);
    expect(err.status).toBe(422);
    expect(err.message).toMatch(/checksum/i);
  });

  it('refuses files outside SAMPLES_DIR', async () => {
    const dir = tmpDir();
    const other = tmpDir();
    const file = path.join(other, 'relay.loomwork.json');
    fs.writeFileSync(file, 'x');
    const e = { ...entry(), url: pathToFileURL(file).href, sha256: sha('x') } as SampleEntry;
    await expect(fetchSamplePackage(e, { env: { SAMPLES_DIR: dir } })).rejects.toMatchObject({ status: 400 });
    await expect(fetchSamplePackage(e, { env: {} })).rejects.toMatchObject({ status: 400 });
  });

  it('downloads over HTTPS and checks its sha256', async () => {
    const text = pkgText('relay');
    const fetchImpl = vi.fn(async () => new Response(text, { status: 200 }));
    const e = { ...entry(), url: 'https://www.loomwork.link/samples/relay.loomwork.json', sha256: sha(text), size: text.length } as SampleEntry;
    const bytes = await fetchSamplePackage(e, { env: {}, fetchImpl });
    expect(bytes.toString('utf8')).toBe(text);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe(e.url);

    const bad = vi.fn(async () => new Response(text + ' ', { status: 200 }));
    await expect(fetchSamplePackage(e, { env: {}, fetchImpl: bad })).rejects.toMatchObject({ status: 422 });
  });

  it('enforces the size limit (index size, file size and download size)', async () => {
    const text = pkgText('relay');
    const env = { SAMPLES_MAX_BYTES: '50' };
    const fetchImpl = vi.fn(async () => new Response(text, { status: 200 }));
    const listed = { ...entry(), url: 'https://x.example/relay.loomwork.json', sha256: sha(text), size: text.length } as SampleEntry;
    await expect(fetchSamplePackage(listed, { env, fetchImpl })).rejects.toMatchObject({ status: 413 });
    expect(fetchImpl).not.toHaveBeenCalled();

    const understated = { ...listed, size: 10 };
    await expect(fetchSamplePackage(understated, { env, fetchImpl })).rejects.toMatchObject({ status: 413 });

    const dir = tmpDir();
    const file = path.join(dir, 'relay.loomwork.json');
    fs.writeFileSync(file, text);
    const local = { ...listed, url: pathToFileURL(file).href, size: 10 };
    await expect(fetchSamplePackage(local, { env: { ...env, SAMPLES_DIR: dir } })).rejects.toMatchObject({ status: 413 });
  });

  it('reports a failed download as 502', async () => {
    const fetchImpl = vi.fn(async () => new Response('gone', { status: 404 }));
    const e = { ...entry(), url: 'https://x.example/relay.loomwork.json' } as SampleEntry;
    await expect(fetchSamplePackage(e, { env: {}, fetchImpl })).rejects.toMatchObject({ status: 502 });
  });
});

describe('importSample', () => {
  const report = { dry_run: true, mode: 'merge', created: { pages: 2 }, updated: {}, skipped: {}, deleted: {}, warnings: [] };
  let fetchImpl: ReturnType<typeof vi.fn<(input: string, init?: RequestInit) => Promise<Response>>>;

  beforeEach(() => {
    fetchImpl = vi.fn(async (_input: string, _init?: RequestInit) => new Response(JSON.stringify({ data: report }), { status: 200 }));
  });
  afterEach(() => vi.mocked(getProxyKey).mockClear());

  it('POSTs the package to the CMS API import endpoint with the write key and actor', async () => {
    const text = pkgText('relay');
    const result = await importSample({
      bytes: Buffer.from(text),
      tenantId: 't-1',
      environmentId: 'e-1',
      mode: 'merge',
      dryRun: true,
      actorEmail: 'ada@example.com',
      env: { CMS_API_URL: 'http://api.internal:3800/' },
      fetchImpl,
    });
    expect(result).toEqual(report);
    expect(getProxyKey).toHaveBeenCalledWith('e-1', 'WRITE');
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.internal:3800/v2/admin/import/');
    expect(init.method).toBe('POST');
    const h = new Headers(init.headers);
    expect(h.get('authorization')).toBe('Bearer cms_write_' + 'a'.repeat(32));
    expect(h.get('x-loomwork-actor')).toBe('ada@example.com');
    expect(h.get('x-environment-id')).toBe('e-1');
    expect(h.get('content-type')).toBe('application/json');
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({ mode: 'merge', dry_run: true, package: JSON.parse(text) });
  });

  it('passes replace and a real import through', async () => {
    await importSample({ bytes: Buffer.from(pkgText('relay')), tenantId: 't', environmentId: 'e', mode: 'replace', dryRun: false, env: {}, fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3800/v2/admin/import/');
    expect(JSON.parse(String(init.body))).toMatchObject({ mode: 'replace', dry_run: false });
  });

  it('needs a write key for the environment', async () => {
    vi.mocked(getProxyKey).mockResolvedValueOnce(null);
    await expect(
      importSample({ bytes: Buffer.from(pkgText('r')), tenantId: 't', environmentId: 'e', mode: 'merge', dryRun: true, env: {}, fetchImpl })
    ).rejects.toMatchObject({ status: 409 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('refuses something that is not a Loomwork package', async () => {
    await expect(
      importSample({ bytes: Buffer.from('{"format":"other"}'), tenantId: 't', environmentId: 'e', mode: 'merge', dryRun: true, env: {}, fetchImpl })
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      importSample({ bytes: Buffer.from('[1,2'), tenantId: 't', environmentId: 'e', mode: 'merge', dryRun: true, env: {}, fetchImpl })
    ).rejects.toMatchObject({ status: 422 });
  });

  it("passes on the API's error message", async () => {
    fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify({ status: 413, message: 'Request body is too large' }), { status: 413 }));
    await expect(
      importSample({ bytes: Buffer.from(pkgText('r')), tenantId: 't', environmentId: 'e', mode: 'merge', dryRun: true, env: {}, fetchImpl })
    ).rejects.toMatchObject({ status: 413, message: expect.stringMatching(/too large/) });
    fetchImpl.mockResolvedValueOnce(new Response('oops', { status: 500 }));
    await expect(
      importSample({ bytes: Buffer.from(pkgText('r')), tenantId: 't', environmentId: 'e', mode: 'merge', dryRun: true, env: {}, fetchImpl })
    ).rejects.toMatchObject({ status: 502 });
  });
});
