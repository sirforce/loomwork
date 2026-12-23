#!/usr/bin/env node
/**
 * Bundle the starters into templates/ for publishing: templates/<framework>.json (the starter's files,
 * minus dependencies and build output) and templates/versions.json (published versions of the Loomwork
 * packages the starters depend on) and templates/LICENSE (the starters' MIT licence). Runs after tsup (it uses the built collector).
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FRAMEWORKS, collectStarter, repoVersions, serializeTemplate, starterLicense } from '../dist/index.js';

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(pkg, '..', '..');
const out = join(pkg, 'templates');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const framework of FRAMEWORKS) {
  const files = collectStarter(join(repo, 'starters', framework));
  writeFileSync(join(out, `${framework}.json`), serializeTemplate(framework, files));
  console.log(`templates/${framework}.json: ${files.length} files`);
}
writeFileSync(join(out, 'versions.json'), JSON.stringify(repoVersions(repo), null, 2) + '\n');
const license = starterLicense(repo);
if (license) writeFileSync(join(out, 'LICENSE'), license);
