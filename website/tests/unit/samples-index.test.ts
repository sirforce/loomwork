import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript build script
import { describePackage, prepareSamples, STARTER_FOR } from '../../scripts/lib/samples-index.mjs';

const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
const pkg = (slug: string, extra: Record<string, unknown> = {}) => ({
  format: 'loomwork-package',
  version: 1,
  source: { name: `${slug} (Loomwork sample)`, slug },
  page_types: [{}, {}],
  collections: [{}],
  pages: [{}, {}, {}],
  posts: [{}],
  collection_items: [{}, {}],
  forms: [{}],
  media: [{ ref: 'og-home.png', url: `https://samples.loomwork.local/${slug}/og-home.png`, data: png.toString('base64') }],
  site: { name: 'Relay', default_og_image: `https://samples.loomwork.local/${slug}/og-home.png` },
  ...extra,
});

describe('sample downloads (spec 058 §4)', () => {
  it('describes a package: name, set, description, starter, counts, size, preview and sha256', () => {
    const json = JSON.stringify(pkg('relay'));
    const entry = describePackage({ slug: 'relay', json, meta: { name: 'Relay', description: 'A scheduling app.' } });
    expect(entry).toEqual({
      name: 'Relay',
      set: 'relay',
      description: 'A scheduling app.',
      starter: 'sveltekit',
      fictional: true,
      counts: { page_types: 2, collections: 1, pages: 3, posts: 1, collection_items: 2, media: 1, forms: 1 },
      size: Buffer.byteLength(json),
      url: '/samples/relay.loomwork.json',
      preview_image: '/samples/relay.png',
      sha256: createHash('sha256').update(json).digest('hex'),
      format: 'loomwork-package',
      version: 1,
    });
    expect(STARTER_FOR['loomwork-site']).toBe('astro');
  });

  it('copies packages, preview images and index.json into the output folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'lw-samples-'));
    const dist = join(root, 'dist');
    const sets = join(root, 'sets');
    mkdirSync(dist);
    mkdirSync(join(sets, 'relay', 'content'), { recursive: true });
    writeFileSync(join(sets, 'relay', 'content', 'pack.json'), JSON.stringify({ name: 'Relay', description: 'A scheduling app.' }));
    writeFileSync(join(dist, 'relay.loomwork.json'), JSON.stringify(pkg('relay')));
    const out = join(root, 'public', 'samples');
    const index = prepareSamples({ distDir: dist, setsDir: sets, outDir: out, generatedAt: '2026-12-17T00:00:00.000Z' });
    expect(index.samples.map((s: { set: string }) => s.set)).toEqual(['relay']);
    expect(JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))).toEqual(index);
    expect(readFileSync(join(out, 'relay.loomwork.json'), 'utf8')).toBe(JSON.stringify(pkg('relay')));
    expect(readFileSync(join(out, 'relay.png')).subarray(0, 8)).toEqual(png.subarray(0, 8));
    expect(existsSync(join(out, 'index.json'))).toBe(true);
  });

  it('fails when there are no packages to publish', () => {
    const root = mkdtempSync(join(tmpdir(), 'lw-samples-'));
    mkdirSync(join(root, 'dist'));
    expect(() => prepareSamples({ distDir: join(root, 'dist'), setsDir: root, outDir: join(root, 'out') })).toThrow(/no sample packages/i);
  });
});
