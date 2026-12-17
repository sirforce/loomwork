/**
 * Embedded media metadata (spec 063 §1): IPTC/XMP for images, title/comment/copyright for MP4, M4A and WebM, and
 * the info dictionary for PDFs, written with ExifTool (`exiftool-vendored`, MIT; ExifTool itself is a build tool
 * here, nothing of it ships). WebM goes through FFmpeg (ExifTool cannot write Matroska).
 *
 * Rules:
 * - Only claim what is ours. Files in `generated.json` (and www's own images) carry Loomwork as creator; photos in
 *   `credits.json` carry their real creator, source and licence, never Loomwork.
 * - Privacy: images are stripped of every other tag (GPS and location, camera make, model and serial, owner names)
 *   before the metadata is written; only the colour profile is kept. Photos were already rotated upright when they
 *   were fetched (`webImage` in fetch-media.mjs), so no orientation tag is needed.
 * - Descriptions are the alt text already in the manifests. Nothing claims a fictional business is real.
 * - `credits.json` and `generated.json` are the source of truth; files are re-stamped from them, idempotently: a file
 *   whose metadata already matches is left alone, byte for byte.
 *
 *   pnpm media:metadata                     every sample set and website/public/images
 *   pnpm media:metadata halcyon-hart www    some of them ("www" is the website)
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// pack.mjs imports this module too: only use its functions at call time (no top-level use)
import { isFictional, listMediaFiles } from './pack.mjs';

const SAMPLES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const REPO_DIR = path.resolve(SAMPLES_DIR, '..');
export const WEBSITE_IMAGES_DIR = path.join(REPO_DIR, 'website', 'public', 'images');

/** The year in Loomwork's copyright line. Fixed, so re-stamping stays idempotent. */
export const COPYRIGHT_YEAR = 2026;

export const LOOMWORK = {
  name: 'Loomwork',
  credit: 'Loomwork (loomwork.link)',
  owner: 'Brent Ferree / Loomwork',
  url: 'https://www.loomwork.link',
};

export const MEDIA_LICENSES = {
  cc0: { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  pdm: { name: 'Public Domain Mark 1.0', url: 'https://creativecommons.org/publicdomain/mark/1.0/' },
  'agpl-3.0': { name: 'AGPL-3.0-only', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
};

/**
 * Licence of Loomwork-made media in the sample sets: samples/README.md ("Licensing") and each set's CREDITS.md
 * release the generated graphics, audio, video and downloads under CC0 1.0 (the sample text and tools are MIT,
 * samples/LICENSE).
 */
export const SAMPLE_MEDIA_LICENSE = 'cc0';
/** www's own images are part of the website and share its licence (website/public/images/CREDITS.md). */
export const WEBSITE_MEDIA_LICENSE = 'agpl-3.0';

const PROVIDERS = {
  flickr: 'Flickr',
  rawpixel: 'rawpixel',
  stocksnap: 'StockSnap',
  wikimedia: 'Wikimedia Commons',
  wordpress: 'WordPress Photo Directory',
};

/** File extensions this step writes metadata into. SVG, GIF and ZIP are left as they are. */
export const STAMPABLE = new Set(['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.m4a', '.webm', '.pdf']);

const known = (v) => (typeof v === 'string' && v.trim() && !/^unknown$/i.test(v.trim()) ? v.trim() : null);

/** Cut text at a word boundary. */
export function shorten(text, max) {
  if (!text || text.length <= max) return text ?? null;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

/** "how-step-1-run-dark.webp" -> "How step 1 run dark" */
export function humanize(file) {
  const base = path.basename(file).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/**
 * Metadata for media made for Loomwork: generated graphics, diagrams, illustrations, screenshots, and the generated
 * demo audio, video and PDFs.
 */
export function loomworkRecord({ file, alt = null, title = null, license = SAMPLE_MEDIA_LICENSE, fictional = true }) {
  const lic = MEDIA_LICENSES[license];
  if (!lic) throw new Error(`${file}: unknown licence "${license}"`);
  const description = known(alt) ?? humanize(file);
  const terms =
    license === 'agpl-3.0'
      ? `Part of the Loomwork website, licensed ${lic.name} (${lic.url}). The Loomwork name and logo are trademarks.`
      : `${lic.name}: no rights reserved, free to use without attribution (${lic.url}). Made for Loomwork's sample content` +
        (fictional ? ' for a fictional business; any resemblance to a real business is a coincidence.' : '.');
  return {
    ours: true,
    title: known(title) ?? shorten(description, 100),
    description,
    creator: LOOMWORK.name,
    creator_url: LOOMWORK.url,
    credit: LOOMWORK.credit,
    copyright: `© ${COPYRIGHT_YEAR} ${LOOMWORK.owner}`,
    license: lic.name,
    license_url: lic.url,
    usage_terms: terms,
    web_statement: LOOMWORK.url,
    licensor_name: LOOMWORK.name,
    licensor_url: LOOMWORK.url,
    acquire_license_page: LOOMWORK.url,
    source: null,
  };
}

/** Metadata for an open-licence photo, from its credits.json entry: its real creator, source and licence. */
export function photoRecord(c) {
  const lic = MEDIA_LICENSES[c.license];
  if (!lic) throw new Error(`${c.file}: licence "${c.license}" is not CC0 or public domain`);
  const creator = known(c.creator);
  const provider = PROVIDERS[c.provider] ?? known(c.provider);
  const name = c.license_name ?? lic.name;
  const url = c.license_url ?? lic.url;
  const description = known(c.alt) ?? known(c.title) ?? humanize(c.file);
  return {
    ours: false,
    title: shorten(known(c.title) ?? description, 100),
    description,
    creator,
    creator_url: creator ? c.creator_url ?? null : null,
    credit: `Photo: ${creator ?? 'unknown photographer'} (${name})${provider ? `, via ${provider}` : ''}`,
    copyright:
      c.license === 'cc0'
        ? `No copyright: ${creator ?? 'the photographer'} dedicated this photo to the public domain (${name})`
        : `Public domain (${name})`,
    license: name,
    license_url: url,
    usage_terms: `${name}: in the public domain, free to use without permission or attribution (${url}).`,
    web_statement: url,
    licensor_name: creator ?? provider ?? null,
    licensor_url: c.source_url ?? null,
    acquire_license_page: c.source_url ?? null,
    source: c.source_url ?? null,
  };
}

const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback);

/** file -> record for every file a set lists in credits.json or generated.json. */
export function setRecords(slug, root = SAMPLES_DIR) {
  const mediaDir = path.join(root, slug, 'media');
  const fictional = isFictional(slug, root);
  const records = new Map();
  for (const g of readJson(path.join(mediaDir, 'generated.json'), [])) {
    records.set(g.file, loomworkRecord({ file: g.file, alt: g.alt, title: g.title, license: SAMPLE_MEDIA_LICENSE, fictional }));
  }
  for (const c of readJson(path.join(mediaDir, 'credits.json'), [])) records.set(c.file, photoRecord(c));
  return records;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

/** absolute path -> record for www's own images and screenshots (website/public/images/**), all Loomwork-made. */
export function websiteRecords(dir = WEBSITE_IMAGES_DIR) {
  const lib = path.join(REPO_DIR, 'website', 'src', 'lib');
  const listed = [...readJson(path.join(lib, 'images.generated.json'), []), ...readJson(path.join(lib, 'screenshots.generated.json'), [])];
  const alts = new Map(listed.map((i) => [i.src, i.alt]));
  const records = new Map();
  for (const file of walk(dir)) {
    if (!STAMPABLE.has(path.extname(file).toLowerCase())) continue;
    const src = `/images/${path.relative(dir, file).split(path.sep).join('/')}`;
    const alt = alts.get(src) ?? `Loomwork website image: ${humanize(path.relative(dir, file).replace(/[\\/]/g, ' '))}`;
    records.set(file, loomworkRecord({ file, alt, license: WEBSITE_MEDIA_LICENSE, fictional: false }));
  }
  return records;
}

// =============================================================================
// ExifTool
// =============================================================================

let et = null;
async function exif() {
  if (!et) {
    const mod = await import('exiftool-vendored');
    et = mod.exiftool;
  }
  return et;
}

/** Stop the ExifTool processes (call once at the end of a script or test file). */
export async function closeExiftool() {
  if (et) await et.end();
  et = null;
}

/** Every tag of a file, keyed "Group:Tag" (ExifTool -G1), without ExifTool's own file system entries. */
export async function readMetadata(file) {
  const raw = await (await exif()).readRaw(file, { readArgs: ['-G1', '-a'] });
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (['SourceFile', 'errors', 'warnings'].includes(k) || /^(System|ExifTool|File|Composite):/.test(k)) continue;
    out[k] = v;
  }
  return out;
}

/** Tags that identify a place, a camera or a person: never kept. */
export const PRIVATE_TAG = /(^|:)GPS|Serial|Owner|^IFD0:(Artist|Make|Model|HostComputer)$|Location(Created|Shown)|:(City|Country|CountryCode|Sub-location|Province-State|State)$|^ExifIFD:/;

const IIM_LIMITS = { 'IPTC:ObjectName': 64, 'IPTC:By-line': 32, 'IPTC:Credit': 32, 'IPTC:Source': 32, 'IPTC:CopyrightNotice': 128, 'IPTC:Caption-Abstract': 2000 };

/**
 * What to write for a file type, as [write tag, read-back tag, value]. Null values are not written.
 */
export function plannedTags(record, ext) {
  const rows = [];
  const add = (write, read, value) => {
    if (value !== null && value !== undefined && value !== '') rows.push([write, read, String(value)]);
  };
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    const xmp = (tag, value) => add(tag, tag, value);
    xmp('XMP-dc:Title', record.title);
    xmp('XMP-dc:Description', record.description);
    xmp('XMP-dc:Creator', record.creator);
    xmp('XMP-dc:Rights', record.copyright);
    xmp('XMP-photoshop:Credit', record.credit);
    xmp('XMP-photoshop:Source', record.source);
    xmp('XMP-iptcCore:CreatorWorkURL', record.creator_url);
    xmp('XMP-xmpRights:UsageTerms', record.usage_terms);
    xmp('XMP-xmpRights:WebStatement', record.web_statement);
    xmp('XMP-plus:LicensorName', record.licensor_name);
    xmp('XMP-plus:LicensorURL', record.licensor_url);
    if (ext === '.jpg' || ext === '.jpeg') {
      const iim = (tag, value) => add(tag, tag, value ? shorten(value, IIM_LIMITS[tag]) : value);
      iim('IPTC:ObjectName', record.title);
      iim('IPTC:Caption-Abstract', record.description);
      iim('IPTC:By-line', record.creator);
      iim('IPTC:Credit', record.credit);
      iim('IPTC:CopyrightNotice', record.copyright);
      iim('IPTC:Source', record.source ? new URL(record.source).hostname : null);
    }
  } else if (ext === '.mp4' || ext === '.m4a') {
    add('QuickTime:Title', 'ItemList:Title', record.title);
    add('QuickTime:Comment', 'ItemList:Comment', record.description);
    add('QuickTime:Artist', 'ItemList:Artist', record.creator);
    add('QuickTime:Copyright', 'ItemList:Copyright', `${record.copyright}. ${record.license} (${record.license_url})`);
  } else if (ext === '.webm') {
    add('title', 'Info:Title', record.title);
    add('comment', 'Matroska:Comment', record.description);
    add('artist', 'Matroska:Artist', record.creator);
    add('copyright', 'Matroska:Copyright', `${record.copyright}. ${record.license} (${record.license_url})`);
  } else if (ext === '.pdf') {
    add('PDF:Title', 'PDF:Title', record.title);
    add('PDF:Author', 'PDF:Author', record.creator ?? record.credit);
    add('PDF:Subject', 'PDF:Subject', record.description);
    add('XMP-dc:Rights', 'XMP-dc:Rights', record.copyright);
  }
  return rows;
}

const text = (v) => (Array.isArray(v) ? v.join(', ') : v === null || v === undefined ? null : String(v));

/** Problems with one file's metadata: missing or outdated tags, and any GPS, location, camera or owner data. */
export async function checkFile(file, record) {
  const ext = path.extname(file).toLowerCase();
  if (!STAMPABLE.has(ext)) return [];
  const name = path.basename(file);
  if (!record) return [`${name}: not in credits.json or generated.json, so it has no metadata to carry`];
  const tags = await readMetadata(file);
  const problems = [];
  const wrong = plannedTags(record, ext).filter(([, read, value]) => text(tags[read]) !== value).map(([, read]) => read);
  if (wrong.length) problems.push(`${name}: missing or outdated metadata (${wrong.join(', ')}); run pnpm media:metadata`);
  const leaks = Object.keys(tags).filter((k) => PRIVATE_TAG.test(k));
  if (leaks.length) problems.push(`${name}: still has GPS, location, camera or owner data (${leaks.join(', ')})`);
  return problems;
}

function ffmpegTags(file, rows) {
  const tmp = `${file}.metadata-tmp${path.extname(file)}`;
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-map', '0', '-c', 'copy', '-map_metadata', '-1'];
  for (const [tag, , value] of rows) args.push('-metadata', `${tag}=${value}`);
  args.push(tmp);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.FFMPEG || 'ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => reject(new Error(`WebM metadata needs ffmpeg on the PATH (or FFMPEG=/path/to/ffmpeg): ${e.message}`)));
    child.on('close', (code) => {
      if (code !== 0) {
        fs.rmSync(tmp, { force: true });
        return reject(new Error(`ffmpeg failed for ${file}\n${err}`));
      }
      fs.renameSync(tmp, file);
      resolve();
    });
  });
}

/**
 * Write a record's metadata into a file. Returns 'stamped', 'unchanged' (already correct, file untouched) or
 * 'skipped' (a type this step leaves alone).
 */
export async function stampFile(file, record, { force = false } = {}) {
  const ext = path.extname(file).toLowerCase();
  if (!STAMPABLE.has(ext)) return 'skipped';
  if (!force && (await checkFile(file, record)).length === 0) return 'unchanged';
  const rows = plannedTags(record, ext);
  if (ext === '.webm') {
    await ffmpegTags(file, rows);
    return 'stamped';
  }
  const tool = await exif();
  const assign = rows.map(([tag, , value]) => `-${tag}=${value}`);
  let args;
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    // Start from nothing but the pixels and the colour profile, then write ours
    args = ['-all=', '-tagsFromFile', '@', '-ICC_Profile', ...(ext === '.webp' ? [] : ['-IPTC:CodedCharacterSet=UTF8']), ...assign];
  } else if (ext === '.pdf') {
    args = assign;
  } else {
    // MP4 / M4A: drop any location atoms, keep the encoder's technical tags
    args = ['-gps:all=', '-XMP:all=', ...assign];
  }
  if (ext === '.webp') args = args.filter((a) => !a.startsWith('-IPTC:'));
  await tool.write(file, {}, { writeArgs: ['-overwrite_original', '-m', ...args] });
  const left = await checkFile(file, record);
  if (left.length) throw new Error(`Stamping ${file} did not take: ${left.join('; ')}`);
  return 'stamped';
}

/** Run `fn` over items, a few at a time (ExifTool runs a small process pool). */
async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const n = i++;
        out[n] = await fn(items[n]);
      }
    })
  );
  return out;
}

/** Stamp a set's media (all of it, or the files named in `only`). Returns counts. */
export async function stampSet(slug, { only = null, force = false, log = console.log, root = SAMPLES_DIR } = {}) {
  const mediaDir = path.join(root, slug, 'media');
  const records = setRecords(slug, root);
  const files = listMediaFiles(path.join(root, slug)).filter((f) => (!only || only.includes(f)) && STAMPABLE.has(path.extname(f).toLowerCase()));
  const counts = { stamped: 0, unchanged: 0, skipped: 0, missing: 0 };
  await pool(files, 4, async (f) => {
    const record = records.get(f);
    if (!record) {
      counts.missing++;
      log(`  ! ${slug}/${f}: not in credits.json or generated.json; not stamped`);
      return;
    }
    counts[await stampFile(path.join(mediaDir, f), record, { force })]++;
  });
  log(`✓ ${slug}: metadata ${counts.stamped} stamped, ${counts.unchanged} already current${counts.missing ? `, ${counts.missing} without a record` : ''}`);
  return counts;
}

/** Stamp www's own images and screenshots (website/public/images/**). */
export async function stampWebsite({ force = false, log = console.log, dir = WEBSITE_IMAGES_DIR } = {}) {
  const records = websiteRecords(dir);
  const counts = { stamped: 0, unchanged: 0, skipped: 0 };
  await pool([...records.entries()], 4, async ([file, record]) => {
    counts[await stampFile(file, record, { force })]++;
  });
  log(`✓ www: metadata ${counts.stamped} stamped, ${counts.unchanged} already current`);
  return counts;
}

/** Every metadata problem in a set's media (the pack check). */
export async function checkSet(slug, root = SAMPLES_DIR) {
  const records = setRecords(slug, root);
  const files = listMediaFiles(path.join(root, slug)).filter((f) => STAMPABLE.has(path.extname(f).toLowerCase()));
  const problems = await pool(files, 4, (f) => checkFile(path.join(root, slug, 'media', f), records.get(f)));
  return problems.flat().map((p) => `${slug}/media/${p}`);
}

/** Every metadata problem in www's images. */
export async function checkWebsite(dir = WEBSITE_IMAGES_DIR) {
  const problems = await pool([...websiteRecords(dir).entries()], 4, ([file, record]) => checkFile(file, record));
  return problems.flat();
}
