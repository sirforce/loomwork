/**
 * Fonts for share cards (spec 070): the sixteen theme families (spec 060) and fallbacks for Arabic, Hebrew and
 * emoji, all from `@fontsource/*` packages. Their WOFF files are unpacked once per process into a private
 * temporary folder, and a fontconfig file that names only that folder is put in FONTCONFIG_FILE **before** the
 * image library loads, so no system font is used on Linux.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { woffToSfnt } from './woff.js';

/** Theme font key (spec 060) -> the family name inside the font files. */
export const THEME_FAMILIES: Record<string, string> = {
  inter: 'Inter',
  'dm-sans': 'DM Sans',
  'ibm-plex-sans': 'IBM Plex Sans',
  'space-grotesk': 'Space Grotesk',
  sora: 'Sora',
  archivo: 'Archivo',
  syne: 'Syne',
  fraunces: 'Fraunces',
  'playfair-display': 'Playfair Display',
  'source-serif-4': 'Source Serif 4',
  'cormorant-garamond': 'Cormorant Garamond',
  'dm-serif-display': 'DM Serif Display',
  'bebas-neue': 'Bebas Neue',
  anton: 'Anton',
  oswald: 'Oswald',
  'jetbrains-mono': 'JetBrains Mono',
};

/** Tried after the theme's family, in order, for characters it lacks. */
export const FALLBACK_PACKAGES = ['inter', 'noto-sans-arabic', 'noto-sans-hebrew', 'noto-emoji'];
export const FALLBACK_FAMILIES = ['Inter', 'Noto Sans Arabic', 'Noto Sans Hebrew', 'Noto Emoji'];

const WEIGHTS = ['400', '700'];
const FILE = /-(400|700)-normal\.woff$/;

export interface FontSetup {
  dir: string;
  configFile: string;
  /** Font key -> weights present ('400', '700'). */
  weights: Record<string, string[]>;
}

let setup: FontSetup | null = null;

/** Unpack the fonts and point fontconfig at them. Idempotent; must run before `sharp` is first imported. */
export function prepareFonts(): FontSetup {
  if (setup) return setup;
  const require = createRequire(import.meta.url);
  const root = mkdtempSync(join(tmpdir(), 'loomwork-card-fonts-'));
  // The folder is this process's own: it goes when the process does
  process.once('exit', () => {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // Nothing to do at exit
    }
  });
  const dir = join(root, 'fonts');
  const cache = join(root, 'cache');
  mkdirSync(dir, { mode: 0o700 });
  mkdirSync(cache, { mode: 0o700 });

  const weights: Record<string, string[]> = {};
  for (const key of new Set([...Object.keys(THEME_FAMILIES), ...FALLBACK_PACKAGES])) {
    const files = join(dirname(require.resolve(`@fontsource/${key}/package.json`)), 'files');
    const found = new Set<string>();
    for (const name of readdirSync(files)) {
      const match = FILE.exec(name);
      if (!match) continue;
      writeFileSync(join(dir, name.replace(/\.woff$/, '.ttf')), woffToSfnt(readFileSync(join(files, name))), { mode: 0o600 });
      found.add(match[1]!);
    }
    weights[key] = WEIGHTS.filter((w) => found.has(w));
  }

  const configFile = join(root, 'fonts.conf');
  writeFileSync(
    configFile,
    `<?xml version="1.0"?>\n<fontconfig>\n  <dir>${dir}</dir>\n  <cachedir>${cache}</cachedir>\n</fontconfig>\n`,
    { mode: 0o600 }
  );
  process.env.FONTCONFIG_FILE = configFile;
  setup = { dir, configFile, weights };
  return setup;
}

/** A font description for the layout engine: the theme's family, then the fallbacks, weight and pixel size. */
export function fontDescription(themeKey: string | null | undefined, bold: boolean, size: number): string {
  const key = themeKey && THEME_FAMILIES[themeKey] ? themeKey : 'inter';
  const families = [THEME_FAMILIES[key]!, ...FALLBACK_FAMILIES.filter((f) => f !== THEME_FAMILIES[key])];
  // Bold is asked for even of a display face with one weight: the fontconfig file has no rule that fakes bold, so
  // such a face is drawn as it is, and letters taken from a fallback font come out bold beside it
  return `${families.join(', ')}${bold ? ' Bold' : ''} ${size}`;
}
