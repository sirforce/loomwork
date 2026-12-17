#!/usr/bin/env node
/**
 * Build sample content sets into Loomwork packages.
 *
 *   node samples/tools/build-packs.mjs              build every set into samples/dist/
 *   node samples/tools/build-packs.mjs relay        build one set
 *   node samples/tools/build-packs.mjs --check      validate only, write nothing
 *   node samples/tools/build-packs.mjs --no-media   leave media files out (reference-only package)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIST_DIR, buildPack, checkCredits, isFictional, listSets, mediaBytes } from './lib/pack.mjs';
import { checkCoreSchema, packCounts, validatePackage } from './lib/validate.mjs';

const CORE = JSON.parse(fs.readFileSync(new URL('./templates/core-schema.json', import.meta.url), 'utf8'));

export function buildAll(slugs, { write = true, inlineMedia = true, log = console.log } = {}) {
  const results = [];
  for (const slug of slugs) {
    const { pkg, errors } = buildPack(slug, { inlineMedia });
    errors.push(...validatePackage(pkg, { fictional: isFictional(slug) }), ...checkCoreSchema(pkg, CORE), ...checkCredits(slug));
    const counts = packCounts(pkg);
    const out = path.join(DIST_DIR, `${slug}.loomwork.json`);
    if (write && !errors.length) {
      fs.mkdirSync(DIST_DIR, { recursive: true });
      fs.writeFileSync(out, JSON.stringify(pkg));
    }
    const mb = (mediaBytes(slug) / 1024 / 1024).toFixed(1);
    const summary = Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ');
    if (errors.length) {
      log(`✗ ${slug}: ${errors.length} problem(s)`);
      for (const e of errors.slice(0, 200)) log(`    ${e}`);
      if (errors.length > 200) log(`    … and ${errors.length - 200} more`);
    } else {
      log(`✓ ${slug}: ${summary}; media ${mb} MB${write ? ` → ${path.relative(process.cwd(), out)}` : ''}`);
    }
    results.push({ slug, pkg, errors, counts, out });
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const named = args.filter((a) => !a.startsWith('--'));
  const all = listSets();
  const unknown = named.filter((s) => !all.includes(s));
  if (unknown.length) {
    console.error(`Unknown set(s): ${unknown.join(', ')}. Sets: ${all.join(', ')}`);
    process.exit(2);
  }
  const results = buildAll(named.length ? named : all, { write: !flags.has('--check'), inlineMedia: !flags.has('--no-media') });
  process.exit(results.some((r) => r.errors.length) ? 1 : 0);
}
