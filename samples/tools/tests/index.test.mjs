/**
 * The sample gallery index (spec 058 §4): samples/tools/build-index.mjs.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildIndex, indexEntryFor, packageCounts, showcaseStarters, writeIndex } from '../build-index.mjs';

const pkg = (slug, extra = {}) => ({
  format: 'loomwork-package',
  version: 1,
  source: { name: `${slug} (Loomwork sample)`, slug },
  scope: { kind: 'full' },
  site: { name: slug.toUpperCase() },
  page_types: [{}],
  collections: [{}, {}],
  authors: [],
  pages: [{}, {}, {}],
  posts: [{}],
  collection_items: [{}, {}, {}, {}],
  media: [{}, {}],
  forms: [{}],
  redirects: [],
  ...extra,
});

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'loomwork-index-'));
}

describe('build-index', () => {
  test('packageCounts maps collection items to items', () => {
    assert.deepEqual(packageCounts(pkg('a')), {
      pages: 3, posts: 1, items: 4, media: 2, forms: 1, page_types: 1, collections: 2, authors: 0, redirects: 0,
    });
    assert.equal(packageCounts({}).pages, 0);
  });

  test('showcaseStarters reads set → starter from the manifest', () => {
    assert.deepEqual(showcaseStarters({ tenants: [{ set: 'relay', starter: 'sveltekit' }, { set: 'x' }] }), { relay: 'sveltekit' });
    assert.deepEqual(showcaseStarters(null), {});
  });

  test('indexEntryFor hashes the file bytes and reads the package', () => {
    const dir = tmp();
    const file = path.join(dir, 'relay.loomwork.json');
    const text = JSON.stringify(pkg('relay'));
    fs.writeFileSync(file, text);
    const entry = indexEntryFor(file, { starter: 'sveltekit', description: 'A SaaS site' });
    assert.equal(entry.set, 'relay');
    assert.equal(entry.name, 'RELAY');
    assert.equal(entry.description, 'A SaaS site');
    assert.equal(entry.starter, 'sveltekit');
    assert.equal(entry.size, Buffer.byteLength(text));
    assert.equal(entry.sha256, crypto.createHash('sha256').update(text).digest('hex'));
    assert.equal(entry.url, 'relay.loomwork.json');
    assert.equal(entry.counts.items, 4);
    assert.equal(entry.preview_image, null);
  });

  test('buildIndex is version 1 with sorted samples', () => {
    const index = buildIndex([{ set: 'b' }, { set: 'a' }], { generatedAt: '2026-12-17T00:00:00.000Z' });
    assert.equal(index.version, 1);
    assert.equal(index.generated_at, '2026-12-17T00:00:00.000Z');
    assert.deepEqual(index.samples.map((s) => s.set), ['a', 'b']);
  });

  test('writeIndex lists only built packages, with starters, pack.json text and preview images', () => {
    const root = tmp();
    const dist = path.join(root, 'dist');
    fs.mkdirSync(dist);
    for (const slug of ['relay', 'harbor-table', 'unbuilt']) {
      fs.mkdirSync(path.join(root, slug, 'content'), { recursive: true });
      fs.mkdirSync(path.join(root, slug, 'media'), { recursive: true });
      fs.writeFileSync(path.join(root, slug, 'content', 'pack.json'), JSON.stringify({ name: `Name ${slug}`, description: `About ${slug}` }));
    }
    fs.writeFileSync(path.join(root, 'relay', 'media', 'og-default.png'), 'png');
    fs.writeFileSync(path.join(dist, 'relay.loomwork.json'), JSON.stringify(pkg('relay')));
    fs.writeFileSync(path.join(dist, 'harbor-table.loomwork.json'), JSON.stringify(pkg('harbor-table')));
    fs.writeFileSync(path.join(dist, 'notes.txt'), 'ignored');
    const showcase = path.join(root, 'showcase.json');
    fs.writeFileSync(showcase, JSON.stringify({ tenants: [{ set: 'relay', starter: 'sveltekit' }, { set: 'unbuilt', starter: 'astro' }] }));

    const index = writeIndex({ distDir: dist, samplesRoot: root, showcasePath: showcase, generatedAt: '2026-12-17T00:00:00.000Z' });
    assert.deepEqual(index.samples.map((s) => s.set), ['harbor-table', 'relay']);
    const relay = index.samples.find((s) => s.set === 'relay');
    assert.equal(relay.name, 'Name relay');
    assert.equal(relay.description, 'About relay');
    assert.equal(relay.starter, 'sveltekit');
    assert.equal(relay.preview_image, 'relay.preview.png');
    assert.ok(fs.existsSync(path.join(dist, 'relay.preview.png')));
    const harbor = index.samples.find((s) => s.set === 'harbor-table');
    assert.equal(harbor.starter, null);
    assert.equal(harbor.preview_image, null);

    const written = JSON.parse(fs.readFileSync(path.join(dist, 'index.json'), 'utf8'));
    assert.deepEqual(written, index);
  });

  test('writeIndex with no dist folder writes an empty index', () => {
    const root = tmp();
    const index = writeIndex({ distDir: path.join(root, 'dist'), samplesRoot: root, showcasePath: path.join(root, 'none.json') });
    assert.deepEqual(index.samples, []);
  });
});
