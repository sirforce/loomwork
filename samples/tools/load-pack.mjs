#!/usr/bin/env node
/**
 * Import a sample package into a running Loomwork API.
 *
 *   node samples/tools/load-pack.mjs <slug|path> --api http://localhost:3800 --key <write key> [--mode merge|skip_existing|replace] [--dry-run]
 *
 * <slug> loads samples/dist/<slug>.loomwork.json (run `pnpm samples:build` first);
 * a path loads that file. The key is an environment write key (or admin JWT), and
 * the package is imported into that key's environment. LOOMWORK_API and
 * LOOMWORK_WRITE_KEY are read from the environment when the flags are left out.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DIST_DIR } from './lib/pack.mjs';

function parseArgs(argv) {
  const opts = { api: process.env.LOOMWORK_API, key: process.env.LOOMWORK_WRITE_KEY, mode: 'merge', dryRun: false, target: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--api') opts.api = argv[++i];
    else if (a === '--key') opts.key = argv[++i];
    else if (a === '--mode') opts.mode = argv[++i];
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (!a.startsWith('--')) opts.target = a;
    else throw new Error(`Unknown option ${a}`);
  }
  return opts;
}

const usage = 'Usage: load-pack.mjs <slug|path> --api <url> --key <write key> [--mode merge|skip_existing|replace] [--dry-run]';

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.target) {
    console.log(usage);
    process.exit(opts.help ? 0 : 2);
  }
  if (!opts.api || !opts.key) throw new Error(`--api and --key are required.\n${usage}`);
  if (!['merge', 'skip_existing', 'replace'].includes(opts.mode)) throw new Error(`--mode must be merge, skip_existing or replace`);

  const file = fs.existsSync(opts.target) ? opts.target : path.join(DIST_DIR, `${opts.target}.loomwork.json`);
  if (!fs.existsSync(file)) throw new Error(`No package at ${file}. Run \`pnpm samples:build\` first.`);
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (pkg.format !== 'loomwork-package') throw new Error(`${file} is not a Loomwork package`);

  const url = new URL('/v2/admin/import/', opts.api);
  console.log(`${opts.dryRun ? 'Dry run: importing' : 'Importing'} ${path.basename(file)} into ${url.origin} (mode ${opts.mode})…`);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.key}` },
    body: JSON.stringify({ package: pkg, mode: opts.mode, dry_run: opts.dryRun }),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) {
    console.error(`Import failed: HTTP ${res.status}`);
    console.error(typeof body === 'string' ? body : JSON.stringify(body, null, 2));
    process.exit(1);
  }
  printReport(body.data ?? body);
}

function printReport(r) {
  const kinds = Object.keys(r.created ?? {});
  const rows = kinds.map((k) => [k, r.created[k], r.updated[k], r.skipped[k], r.deleted[k]]);
  const header = ['kind', 'created', 'updated', 'skipped', 'deleted'];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => String(row[i]).length)));
  const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join('  ');
  console.log(r.dry_run ? '\nDry run (nothing written):' : '\nImported:');
  console.log(line(header));
  for (const row of rows) console.log(line(row));
  if (r.warnings?.length) {
    console.log(`\n${r.warnings.length} warning(s):`);
    for (const w of r.warnings) console.log(`  - ${w}`);
  } else {
    console.log('\nNo warnings.');
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
