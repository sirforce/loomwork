/**
 * fetch-media.mjs: resizing, compression and the optional crop to an aspect ratio (so a replacement photo can keep
 * the shape of the one it replaces). Run with `pnpm samples:test`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSharp } from '../lib/media.mjs';
import { parseAspect, webImage } from '../fetch-media.mjs';

const sharp = await loadSharp();
const landscape = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#7a4b2a' } }).jpeg().toBuffer();

test('fits photos inside the box without cropping by default', async () => {
  const out = await sharp(await webImage(sharp, landscape, 'a.jpg')).metadata();
  assert.deepEqual([out.width, out.height], [1600, 1067]);
});

test('crops to an aspect ratio before fitting', async () => {
  const portrait = await sharp(await webImage(sharp, landscape, 'a.jpg', { crop: '3:4' })).metadata();
  assert.deepEqual([portrait.width, portrait.height], [1200, 1600]);
  const wide = await sharp(await webImage(sharp, landscape, 'a.jpg', { crop: '16:9', position: 'top' })).metadata();
  assert.deepEqual([wide.width, wide.height], [1600, 900]);
});

test('parses aspect ratios', () => {
  assert.deepEqual(parseAspect('3:4'), { w: 3, h: 4 });
  assert.deepEqual(parseAspect('16:9'), { w: 16, h: 9 });
  assert.equal(parseAspect(undefined), null);
  assert.throws(() => parseAspect('wide'), /crop/);
});
