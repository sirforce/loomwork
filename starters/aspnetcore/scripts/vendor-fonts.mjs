#!/usr/bin/env node
/**
 * Site themes (spec 060): vendor the self-hosted theme fonts into wwwroot/fonts. The ASP.NET starter has no Node
 * build, so the files are committed: `dotnet run` and the Dockerfile need nothing else. Run this only to refresh them
 * (after the JavaScript starters update their @fontsource dependencies).
 *
 * Copies, unmodified, from the Next.js starter's installed @fontsource packages (run `pnpm install` first): for every
 * family in Theming/SiteTheme.cs, the latin 400/600/700 woff2 files that exist plus the family's licence (SIL Open
 * Font License), the same files as starters/nextjs/scripts/fonts.mjs.
 *
 *   node scripts/vendor-fonts.mjs [source-node_modules]   (default: ../nextjs/node_modules)
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FONTS = [
  'inter', 'dm-sans', 'ibm-plex-sans', 'space-grotesk', 'sora', 'archivo', 'syne',
  'fraunces', 'playfair-display', 'source-serif-4', 'cormorant-garamond', 'dm-serif-display',
  'bebas-neue', 'anton', 'oswald', 'jetbrains-mono',
];

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modules = resolve(process.argv[2] ?? join(root, '..', 'nextjs', 'node_modules'));
const out = join(root, 'src', 'Loomwork.Starter', 'wwwroot', 'fonts');

mkdirSync(out, { recursive: true });
let copied = 0;
for (const name of FONTS) {
  const dir = join(modules, '@fontsource', name);
  if (!existsSync(dir)) throw new Error(`@fontsource/${name} is not installed in ${modules}: run pnpm install`);
  for (const weight of [400, 600, 700]) {
    const file = `${name}-latin-${weight}-normal.woff2`;
    if (!existsSync(join(dir, 'files', file))) continue;
    copyFileSync(join(dir, 'files', file), join(out, file));
    copied++;
  }
  const licence = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  if (!licence) throw new Error(`@fontsource/${name} has no licence file`);
  copyFileSync(join(dir, licence), join(out, `${name}-LICENSE.txt`));
}
console.log(`fonts: ${copied} files from ${FONTS.length} families → ${out.slice(root.length + 1)}`);
