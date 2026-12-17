#!/usr/bin/env node
/**
 * Run the whole suite twice, each in fresh browser contexts, then compare the runs:
 *
 *   node scripts/twice.mjs            → results/<stamp>-1, results/<stamp>-2, reports/compare-<date>.md
 *
 * The forms tests submit up to 3 forms per environment per run; the API allows 5 per visitor per environment
 * every 10 minutes, so the second run starts 12 minutes after the first (a margin over the 10-minute window)
 * (E2E_RUN_GAP_SECONDS overrides).
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const gap = Number(process.env.E2E_RUN_GAP_SECONDS ?? 720) * 1000;
const run = (id) => spawnSync('node', [resolve(HERE, 'scripts/run.mjs'), id], { cwd: HERE, stdio: 'inherit' }).status;

const t1 = Date.now();
const a = run(`${stamp}-1`);
const wait = gap - (Date.now() - t1);
if (wait > 0) {
  console.log(`\nwaiting ${Math.ceil(wait / 1000)} s before run 2 (form rate limit window)…`);
  await new Promise((r) => setTimeout(r, wait));
}
const b = run(`${stamp}-2`);
const c = spawnSync('node', [resolve(HERE, 'scripts/compare.mjs'), `${stamp}-1`, `${stamp}-2`], { cwd: HERE, stdio: 'inherit' }).status;
console.log(`\nrun 1 exit ${a}, run 2 exit ${b}, compare exit ${c}`);
process.exit(c);
