#!/usr/bin/env node
/**
 * Site themes (spec 060): copy the self-hosted theme fonts into the public folder, so a theme can use any of them
 * without a font CDN. For every `@fontsource/*` dependency in package.json: the latin 400/600/700 woff2 files that
 * exist, unmodified, plus the family's licence (SIL Open Font License). The page loads only the families its
 * theme uses (`src/lib/loomwork/theme.ts`). Runs before `dev` and `build`; the output folder is git-ignored.
 *
 *   node scripts/fonts.mjs [out-dir]   (default: public/fonts)
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, process.argv[2] ?? 'public/fonts');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const fonts = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => d.startsWith('@fontsource/'));

mkdirSync(out, { recursive: true });
let copied = 0;
for (const dep of fonts) {
  const name = dep.slice('@fontsource/'.length);
  const dir = join(root, 'node_modules', dep);
  if (!existsSync(dir)) throw new Error(`${dep} is not installed: run pnpm install`);
  for (const weight of [400, 600, 700]) {
    const file = `${name}-latin-${weight}-normal.woff2`;
    if (!existsSync(join(dir, 'files', file))) continue;
    copyFileSync(join(dir, 'files', file), join(out, file));
    copied++;
  }
  const licence = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  if (licence) copyFileSync(join(dir, licence), join(out, `${name}-LICENSE.txt`));
}
console.log(`fonts: ${copied} files from ${fonts.length} families → ${out.slice(root.length + 1)}`);
