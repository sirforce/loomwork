/**
 * Photo sources: the sample sets only take photos from open sources, and never from photo directories run by CMS
 * projects (their names must not appear in Loomwork). Run with `pnpm samples:test`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listSets, SAMPLES_DIR } from '../lib/pack.mjs';
import { EXCLUDED_OPENVERSE_SOURCES, assertAllowedSource, isExcludedSource, rot13 } from '../lib/photo-sources.mjs';
import { searchUrl } from '../find-photos.mjs';

test('rot13 round-trips and leaves punctuation alone', () => {
  assert.equal(rot13('Abc.xyz/1'), 'Nop.klm/1');
  assert.equal(rot13(rot13('photos.example/a-b')), 'photos.example/a-b');
});

test('photo directories run by CMS projects are refused, by host and by Openverse source', () => {
  assert.ok(EXCLUDED_OPENVERSE_SOURCES.length > 0);
  for (const source of EXCLUDED_OPENVERSE_SOURCES) {
    assert.ok(isExcludedSource({ provider: source }), source);
    assert.throws(() => assertAllowedSource({ file: 'x.jpg', provider: source }), /not an allowed photo source/);
  }
  // The excluded host, spelled through rot13 so this file doesn't name it
  const host = rot13('jbeqcerff.bet');
  assert.ok(isExcludedSource({ source_url: `https://${host}/photos/photo/123/` }));
  assert.ok(isExcludedSource({ url: `https://pd.${host}/photo/a.jpg` }));
  assert.ok(isExcludedSource({ source_url: `https://${host.toUpperCase()}/x` }), 'case-insensitive');
});

test('open sources are allowed', () => {
  for (const e of [
    { provider: 'flickr', source_url: 'https://www.flickr.com/photos/x/1' },
    { provider: 'wikimedia', source_url: 'https://commons.wikimedia.org/wiki/File:X.jpg' },
    { provider: 'rawpixel', source_url: 'https://www.rawpixel.com/image/1' },
    { source_url: 'https://images.nasa.gov/details/x', url: 'https://images-assets.nasa.gov/x.jpg' },
  ]) {
    assert.equal(isExcludedSource(e), false, JSON.stringify(e));
    assert.doesNotThrow(() => assertAllowedSource({ file: 'x.jpg', ...e }));
  }
  // A host that merely contains the excluded name as a substring of a longer label is not the excluded host
  assert.equal(isExcludedSource({ source_url: `https://not${rot13('jbeqcerff.bet')}.example/` }), false);
});

test('Openverse searches exclude those sources', () => {
  const url = new URL(searchUrl('coffee'));
  assert.equal(url.searchParams.get('excluded_source'), EXCLUDED_OPENVERSE_SOURCES.join(','));
  assert.equal(url.searchParams.get('license'), 'cc0,pdm');
});

test('no sample set uses an excluded photo source', () => {
  for (const slug of listSets()) {
    const dir = path.join(SAMPLES_DIR, slug, 'media');
    for (const name of ['credits.json', 'sources.json']) {
      const file = path.join(dir, name);
      if (!fs.existsSync(file)) continue;
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const entries = Array.isArray(data) ? data : data.photos ?? [];
      for (const e of entries) assert.equal(isExcludedSource(e), false, `${slug}/${name}: ${e.file}`);
    }
    const md = path.join(dir, 'CREDITS.md');
    if (fs.existsSync(md)) {
      const text = fs.readFileSync(md, 'utf8');
      for (const m of text.matchAll(/https?:\/\/[^\s)]+/g)) assert.equal(isExcludedSource({ source_url: m[0] }), false, `${slug}/CREDITS.md: ${m[0]}`);
    }
  }
});
