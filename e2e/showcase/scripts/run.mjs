#!/usr/bin/env node
/**
 * Run the showcase suite once (RUN_ID names the results folder): every project but `admin`, then `admin`, so
 * the Admin entries screens see this run's form submissions.
 *
 *   node scripts/run.mjs [run-id] [-- extra playwright args]
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync } from 'node:fs';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const sep = args.indexOf('--');
const extra = sep >= 0 ? args.slice(sep + 1) : [];
const runId = (sep >= 0 ? args.slice(0, sep) : args)[0] ?? `run-${new Date().toISOString().replace(/[:.]/g, '-')}`;

rmSync(resolve(HERE, 'results', runId), { recursive: true, force: true });
const env = { ...process.env, RUN_ID: runId };
const pw = (projects, out) =>
  spawnSync('pnpm', ['exec', 'playwright', 'test', ...projects.flatMap((p) => ['--project', p]), ...extra], {
    cwd: HERE,
    stdio: 'inherit',
    env: { ...env, E2E_JSON: resolve(HERE, 'results', runId, out) },
  }).status;

const started = Date.now();
const a = pw(['api', 'demo-marking', 'forms', 'commerce', 'features', 'banners', 'social', 'media', 'a11y', 'crawl'], 'playwright.json');
const b = pw(['admin'], 'playwright-admin.json');
console.log(`\nrun ${runId}: ${Math.round((Date.now() - started) / 1000)} s, exit codes ${a}/${b}; checks in results/${runId}/checks.ndjson`);
process.exit(a || b ? 1 : 0);
