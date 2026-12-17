#!/usr/bin/env node
/**
 * Before `astro build`: build every sample set (samples/dist) and publish the packages, their previews and
 * index.json under public/samples/ (gitignored), plus src/generated/samples.json for the /samples/ page.
 *
 *   node scripts/prepare-samples.mjs            build the sets, then copy
 *   node scripts/prepare-samples.mjs --no-build copy what samples/dist already has
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { prepareSamples } from './lib/samples-index.mjs';

const site = fileURLToPath(new URL('..', import.meta.url));
const repo = fileURLToPath(new URL('../..', import.meta.url));
if (!process.argv.includes('--no-build')) {
  execFileSync(process.execPath, [`${repo}samples/tools/build-packs.mjs`], { cwd: repo, stdio: ['ignore', 'inherit', 'inherit'] });
}
const index = prepareSamples({ distDir: `${repo}samples/dist`, setsDir: `${repo}samples`, outDir: `${site}public/samples` });
mkdirSync(`${site}src/generated`, { recursive: true });
writeFileSync(`${site}src/generated/samples.json`, JSON.stringify(index, null, 2));
console.log(`✓ ${index.samples.length} sample packages → public/samples/`);
