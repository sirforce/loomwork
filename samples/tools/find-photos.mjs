#!/usr/bin/env node
/**
 * Search Openverse for CC0 and public-domain photos.
 *
 *   node samples/tools/find-photos.mjs "pour over coffee" [--n 20] [--page 2] [--sheet out.jpg]
 *
 * Prints one line per result (Openverse id, size, title, creator). With --sheet
 * it also writes a numbered contact sheet of the thumbnails, so candidates can be
 * checked by eye (no people as the main subject, no brand logos) before adding
 * them to a set's media/sources.json.
 */
import fs from 'node:fs';
import { loadSharp } from './lib/media.mjs';
import { EXCLUDED_OPENVERSE_SOURCES } from './lib/photo-sources.mjs';

export const OPENVERSE = 'https://api.openverse.org/v1/images/';
export const USER_AGENT = 'loomwork-samples/1.0 (sample content builder)';

/** The Openverse search URL: CC0 and public domain only, never from excluded sources (lib/photo-sources.mjs). */
export function searchUrl(q, { n = 20, page = 1 } = {}) {
  const url = new URL(OPENVERSE);
  url.searchParams.set('q', q);
  url.searchParams.set('license', 'cc0,pdm');
  url.searchParams.set('page_size', String(n));
  url.searchParams.set('page', String(page));
  url.searchParams.set('mature', 'false');
  url.searchParams.set('excluded_source', EXCLUDED_OPENVERSE_SOURCES.join(','));
  return url.toString();
}

export async function search(q, { n = 20, page = 1 } = {}) {
  const url = searchUrl(q, { n, page });
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Openverse search failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()).results;
}

async function contactSheet(results, out) {
  const sharp = await loadSharp();
  const cell = 260;
  const cols = 5;
  const rows = Math.ceil(results.length / cols);
  const tiles = [];
  await Promise.all(
    results.map(async (r, i) => {
      try {
        const res = await fetch(r.thumbnail, { headers: { 'User-Agent': USER_AGENT } });
        if (!res.ok) return;
        const img = await sharp(Buffer.from(await res.arrayBuffer())).resize(cell - 10, cell - 34, { fit: 'inside' }).jpeg().toBuffer();
        const label = Buffer.from(
          `<svg width="${cell}" height="26" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#111"/><text x="6" y="18" font-family="Helvetica" font-size="15" fill="#fff">${i + 1}. ${r.width}×${r.height}</text></svg>`
        );
        const x = (i % cols) * cell;
        const y = Math.floor(i / cols) * cell;
        tiles.push({ input: label, left: x, top: y }, { input: img, left: x + 5, top: y + 29 });
      } catch {
        // skip broken thumbnails
      }
    })
  );
  await sharp({ create: { width: cols * cell, height: rows * cell, channels: 3, background: '#2a2a2a' } })
    .composite(tiles)
    .jpeg({ quality: 70 })
    .toFile(out);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (name, def) => {
    const i = args.indexOf(name);
    return i >= 0 ? args.splice(i, 2)[1] : def;
  };
  const n = Number(opt('--n', 20));
  const page = Number(opt('--page', 1));
  const sheet = opt('--sheet', null);
  const q = args.join(' ');
  if (!q) {
    console.log('Usage: find-photos.mjs "<query>" [--n 20] [--page 1] [--sheet out.jpg]');
    process.exit(2);
  }
  const results = await search(q, { n, page });
  results.forEach((r, i) => {
    console.log(`${String(i + 1).padStart(2)}. ${r.id}  ${r.width}x${r.height}  ${r.license}  "${(r.title ?? '').slice(0, 60)}" by ${r.creator ?? 'unknown'} [${r.source}]`);
  });
  if (sheet && results.length) {
    await contactSheet(results, sheet);
    if (fs.existsSync(sheet)) console.log(`Contact sheet: ${sheet}`);
  }
}
