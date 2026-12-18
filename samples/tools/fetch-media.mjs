#!/usr/bin/env node
/**
 * Download a set's photos from its media/sources.json, resize and compress them,
 * and write media/credits.json and media/CREDITS.md.
 *
 *   node samples/tools/fetch-media.mjs <slug> [--force] [--only <file>,<file>]
 *
 * sources.json:
 *   {
 *     "max_width": 1600, "quality": 78,
 *     "photos": [
 *       { "file": "beans.jpg", "openverse_id": "<uuid>", "alt": "Roasted beans in a scoop" },
 *       { "file": "harbor.jpg", "url": "https://upload.wikimedia.org/…", "source_url": "https://commons.wikimedia.org/wiki/File:…",
 *         "creator": "…", "license": "pdm", "title": "…", "alt": "…", "provider": "wikimedia",
 *         "crop": "3:4", "crop_position": "right" }
 *     ]
 *   }
 *
 * --only fetches just those files (with --force, again) and keeps every other photo and its credit as it is, without
 * looking anything up.
 *
 * Only CC0 and public-domain (pdm) images are accepted, and never from photo directories run by CMS projects
 * (lib/photo-sources.mjs). Existing files are kept
 * unless --force; credits are always rewritten. Photos are fitted inside
 * max_width × max_width (default 1600) and re-compressed until they are at most
 * max_kb (default 350) KB. Each photo then gets its embedded metadata (creator, source, licence; GPS and
 * camera data stripped) from the credits, see lib/metadata.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLES_DIR } from './lib/pack.mjs';
import { loadSharp } from './lib/media.mjs';
import { OPENVERSE, USER_AGENT } from './find-photos.mjs';
import { closeExiftool, stampSet } from './lib/metadata.mjs';
import { assertAllowedSource } from './lib/photo-sources.mjs';

/** KB kept free for the XMP/IPTC metadata written after compression (spec 063). */
const METADATA_HEADROOM_KB = 12;

const LICENSES = { cc0: 'CC0 1.0', pdm: 'Public Domain Mark 1.0' };
const LICENSE_URLS = {
  cc0: 'https://creativecommons.org/publicdomain/zero/1.0/',
  pdm: 'https://creativecommons.org/publicdomain/mark/1.0/',
};

async function details(entry) {
  if (!entry.openverse_id) return entry;
  const res = await fetch(`${OPENVERSE}${entry.openverse_id}/`, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`${entry.file}: Openverse lookup failed (HTTP ${res.status})`);
  const d = await res.json();
  return {
    ...entry,
    url: d.url,
    source_url: d.foreign_landing_url,
    creator: d.creator || 'Unknown',
    creator_url: d.creator_url ?? null,
    license: d.license,
    title: d.title ? d.title.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : null,
    provider: d.provider ?? d.source ?? null,
  };
}

/** "3:4" -> { w: 3, h: 4 }; nothing -> null. */
export function parseAspect(crop) {
  if (crop === undefined || crop === null || crop === '') return null;
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(crop));
  if (!m) throw new Error(`crop must be an aspect ratio such as "3:4", not "${crop}"`);
  return { w: Number(m[1]), h: Number(m[2]) };
}

/**
 * Resize to fit a square box and compress, lowering JPEG quality until the file fits the byte budget. With `crop`
 * ("3:4") the photo is first cut to that aspect ratio, keeping `position` (sharp: centre, top, right, …, or
 * "entropy"/"attention"), so a replacement keeps the shape of the photo it replaces.
 */
export async function webImage(sharp, input, file, { maxSide = 1600, quality = 78, maxBytes = 350 * 1024, crop, position = 'centre' } = {}) {
  const aspect = parseAspect(crop);
  let source = input;
  if (aspect) {
    const meta = await sharp(input, { failOn: 'none' }).rotate().metadata();
    const [w0, h0] = (meta.orientation ?? 1) >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
    const scale = Math.min(w0 / aspect.w, h0 / aspect.h);
    const width = Math.round(aspect.w * scale);
    const height = Math.round(aspect.h * scale);
    source = await sharp(input, { failOn: 'none' }).rotate().resize({ width, height, fit: 'cover', position }).toBuffer();
  }
  const base = () => sharp(source, { failOn: 'none' }).rotate().resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true });
  if (file.endsWith('.png')) return base().png({ compressionLevel: 9 }).toBuffer();
  let q = quality;
  let buf = await base().jpeg({ quality: q, mozjpeg: true }).toBuffer();
  while (buf.length > maxBytes && q > 50) {
    q -= 6;
    buf = await base().jpeg({ quality: q, mozjpeg: true }).toBuffer();
  }
  return buf;
}

export async function fetchMedia(slug, { force = false, only = null, log = console.log } = {}) {
  const mediaDir = path.join(SAMPLES_DIR, slug, 'media');
  const sources = JSON.parse(fs.readFileSync(path.join(mediaDir, 'sources.json'), 'utf8'));
  const maxWidth = sources.max_width ?? 1600;
  const quality = sources.quality ?? 78;
  const sharp = await loadSharp();
  const creditsFile = path.join(mediaDir, 'credits.json');
  const previous = new Map(fs.existsSync(creditsFile) ? JSON.parse(fs.readFileSync(creditsFile, 'utf8')).map((c) => [c.file, c]) : []);
  if (only) {
    const unknown = only.filter((f) => !sources.photos.some((p) => p.file === f));
    if (unknown.length) throw new Error(`not in sources.json: ${unknown.join(', ')}`);
  }
  const credits = [];
  for (const raw of sources.photos) {
    // --only: keep every other photo and its credit as they are (no network lookups)
    if (only && !only.includes(raw.file) && previous.has(raw.file)) {
      assertAllowedSource(previous.get(raw.file));
      credits.push({ ...previous.get(raw.file), alt: raw.alt ?? previous.get(raw.file).alt ?? null });
      continue;
    }
    const e = await details(raw);
    assertAllowedSource(e);
    if (!LICENSES[e.license]) throw new Error(`${e.file}: license "${e.license}" is not cc0 or pdm`);
    const out = path.join(mediaDir, e.file);
    if (force || !fs.existsSync(out)) {
      let res;
      for (let attempt = 0; attempt < 4; attempt++) {
        res = await fetch(e.url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
        if (res.status !== 429 && res.status !== 503) break;
        const wait = Math.max(Number(res.headers.get('retry-after')) || 0, 15 * (attempt + 1));
        log(`  … ${e.file}: rate limited, retrying in ${wait}s`);
        await new Promise((r) => setTimeout(r, wait * 1000));
      }
      if (!res.ok) throw new Error(`${e.file}: download failed (HTTP ${res.status}) from ${e.url}`);
      const input = Buffer.from(await res.arrayBuffer());
      // Leave room for the embedded metadata stamped afterwards (a few KB), so the file stays within budget
      const maxBytes = ((sources.max_kb ?? 350) - METADATA_HEADROOM_KB) * 1024;
      const buf = await webImage(sharp, input, e.file, { maxSide: maxWidth, quality, maxBytes, crop: e.crop, position: e.crop_position });
      fs.writeFileSync(out, buf);
      log(`  ↓ ${e.file} (${Math.round(buf.length / 1024)} KB)`);
    }
    credits.push({
      file: e.file,
      title: e.title ?? null,
      creator: e.creator,
      creator_url: e.creator_url ?? null,
      license: e.license,
      license_name: LICENSES[e.license],
      license_url: LICENSE_URLS[e.license],
      source_url: e.source_url,
      original_url: e.url,
      provider: e.provider ?? null,
      openverse_id: e.openverse_id ?? null,
      alt: e.alt ?? null,
    });
  }
  fs.writeFileSync(path.join(mediaDir, 'credits.json'), JSON.stringify(credits, null, 2) + '\n');
  const md = [
    `# Photo credits: ${slug}`,
    '',
    'Every photo in this folder is in the public domain or dedicated to it (CC0 1.0 or the',
    'Public Domain Mark), found through Openverse, Wikimedia Commons or the Library of Congress.',
    'Attribution is not required, but we credit the photographers here with thanks. Photos',
    'were resized (some cropped) and re-compressed. Files not listed here (logos, share images,',
    'icons, avatars, illustrations) were generated for this project and are listed in',
    '`generated.json`.',
    '',
    '| File | Title | Creator | License | Source |',
    '|------|-------|---------|---------|--------|',
    ...credits.map((c) => `| \`${c.file}\` | ${(c.title ?? '').replace(/\|/g, '/')} | ${c.creator.replace(/\|/g, '/')} | ${c.license_name} | [source](${c.source_url}) |`),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(mediaDir, 'CREDITS.md'), md);
  log(`✓ ${slug}: ${credits.length} photos credited`);
  // Embedded metadata (spec 063): the photographer, source and licence; GPS and camera data stripped
  await stampSet(slug, { only: only ?? credits.map((c) => c.file), log });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const slug = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only');
  if (!slug) {
    console.log('Usage: fetch-media.mjs <slug> [--force] [--only <file>,<file>]');
    process.exit(2);
  }
  const onlyAt = args.indexOf('--only');
  const only = onlyAt >= 0 ? (args[onlyAt + 1] ?? '').split(',').filter(Boolean) : null;
  fetchMedia(slug, { force: args.includes('--force'), only })
    .then(() => closeExiftool())
    .catch(async (e) => {
      console.error(e.message);
      await closeExiftool();
      process.exit(1);
    });
}
