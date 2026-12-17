#!/usr/bin/env node
/**
 * Write the sample gallery index (spec 058 §4) next to the built packages.
 *
 *   node samples/tools/build-index.mjs          read samples/dist/*.loomwork.json, write samples/dist/index.json
 *
 * The index is what the website publishes at https://www.loomwork.link/samples/index.json, what GitHub releases
 * carry, and what the Admin UI's Settings → Sample content reads (SAMPLES_INDEX_URL or SAMPLES_DIR):
 *
 *   { "version": 1, "generated_at": ISO, "samples": [ { "name", "set", "description", "starter", "counts",
 *     "size", "preview_image", "sha256", "url" } ] }
 *
 * `url` and `preview_image` are relative to the index, so the folder can be served from anywhere. Each set's
 * share image (media/og-default.png) is copied next to the package as <set>.preview.png. Only built packages are
 * listed: a set without a package in samples/dist/ is simply absent.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SAMPLES_ROOT = path.resolve(HERE, '..');
export const DIST_DIR = path.join(SAMPLES_ROOT, 'dist');
export const SHOWCASE_MANIFEST = path.resolve(SAMPLES_ROOT, '..', 'scripts', 'showcase', 'showcase.json');
export const PACKAGE_SUFFIX = '.loomwork.json';
export const PREVIEW_SUFFIX = '.preview.png';

const len = (v) => (Array.isArray(v) ? v.length : 0);

/** What a package holds, for the gallery cards. */
export function packageCounts(pkg) {
  return {
    pages: len(pkg.pages),
    posts: len(pkg.posts),
    items: len(pkg.collection_items),
    media: len(pkg.media),
    forms: len(pkg.forms),
    page_types: len(pkg.page_types),
    collections: len(pkg.collections),
    authors: len(pkg.authors),
    redirects: len(pkg.redirects),
  };
}

/** Sample set → starter, from the showcase manifest (scripts/showcase/showcase.json). */
export function showcaseStarters(manifest) {
  const map = {};
  for (const t of manifest?.tenants ?? []) if (t?.set && t?.starter) map[t.set] = t.starter;
  return map;
}

/**
 * One index entry for a package file. `meta` can set name, description, starter, preview_image and url; the rest
 * comes from the package (its source slug, site name and contents) and the file's bytes.
 */
export function indexEntryFor(packagePath, meta = {}) {
  const bytes = fs.readFileSync(packagePath);
  const pkg = JSON.parse(bytes.toString('utf8'));
  const file = path.basename(packagePath);
  const set = meta.set ?? pkg.source?.slug ?? file.replace(PACKAGE_SUFFIX, '');
  return {
    name: meta.name ?? pkg.site?.name ?? pkg.source?.name ?? set,
    set,
    description: meta.description ?? pkg.site?.description ?? '',
    starter: meta.starter ?? null,
    counts: packageCounts(pkg),
    size: bytes.length,
    preview_image: meta.preview_image ?? null,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    url: meta.url ?? file,
  };
}

/** The index document: entries sorted by set. */
export function buildIndex(entries, { generatedAt } = {}) {
  return {
    version: 1,
    generated_at: generatedAt ?? new Date().toISOString(),
    samples: [...entries].sort((a, b) => a.set.localeCompare(b.set)),
  };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Index every package in `distDir`, copy each set's preview image there and write `index.json`.
 * Returns the index.
 */
export function writeIndex({
  distDir = DIST_DIR,
  samplesRoot = SAMPLES_ROOT,
  showcasePath = SHOWCASE_MANIFEST,
  generatedAt,
} = {}) {
  const starters = showcaseStarters(readJson(showcasePath));
  const files = fs.existsSync(distDir)
    ? fs.readdirSync(distDir).filter((f) => f.endsWith(PACKAGE_SUFFIX)).sort()
    : [];
  const entries = files.map((file) => {
    const set = file.slice(0, -PACKAGE_SUFFIX.length);
    const pack = readJson(path.join(samplesRoot, set, 'content', 'pack.json')) ?? {};
    let preview_image = null;
    const og = path.join(samplesRoot, set, 'media', 'og-default.png');
    if (fs.existsSync(og)) {
      fs.copyFileSync(og, path.join(distDir, `${set}${PREVIEW_SUFFIX}`));
      preview_image = `${set}${PREVIEW_SUFFIX}`;
    }
    return indexEntryFor(path.join(distDir, file), {
      set,
      ...(pack.name ? { name: pack.name } : {}),
      ...(pack.description ? { description: pack.description } : {}),
      starter: starters[set] ?? null,
      preview_image,
    });
  });
  const index = buildIndex(entries, { generatedAt });
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  return index;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const index = writeIndex();
  if (!index.samples.length) {
    console.error(`No packages in ${path.relative(process.cwd(), DIST_DIR)}; run pnpm samples:build first.`);
    process.exit(1);
  }
  for (const s of index.samples) {
    console.log(`✓ ${s.set}: ${(s.size / 1024 / 1024).toFixed(1)} MB, sha256 ${s.sha256.slice(0, 12)}…${s.starter ? `, ${s.starter}` : ''}`);
  }
  console.log(`→ ${path.relative(process.cwd(), path.join(DIST_DIR, 'index.json'))}`);
}
