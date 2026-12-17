/**
 * Site themes (spec 060): the look set in the CMS (`settings.site.theme`) turned into CSS. Pure, no dependencies,
 * identical in all four JavaScript starters and the website (like lightbox.ts).
 *
 * - `resolveTheme(site.theme)` validates the setting, fills the gaps from `DEFAULT_THEME` and guards contrast:
 *   a pair below WCAG AA (text on background and on surface, on_primary on primary, muted on background) has one
 *   colour's lightness nudged until it passes, with a warning (`warnThemeInDevelopment`). No theme → `null`, and
 *   the starter's own stylesheet look applies unchanged.
 * - `themeCss()` is a small stylesheet for the page head: the self-hosted `@font-face` rules for the (at most
 *   two) families in use, and the `--lw-*` custom properties for both colour schemes. The starter stylesheet maps
 *   its own variables onto them under `html[data-lw-theme]`.
 * - `themeAttributes()` go on `<html>`: `data-theme-header|hero|cards|buttons|radius|density` select the variant
 *   CSS; the markup never changes.
 * - `themePreloads()` and `themeColors()` feed `<link rel="preload">`, `<meta name="theme-color">` and the manifest.
 *
 * Fonts are SIL OFL families from `@fontsource`, copied unmodified into the site's public `fonts/` folder at build
 * time (`scripts/fonts.mjs`): latin subset, weights 400/600/700 where the family has them. No font CDN.
 */

export const THEME_FONTS = [
  'inter', 'dm-sans', 'ibm-plex-sans', 'space-grotesk', 'sora', 'archivo', 'syne',
  'fraunces', 'playfair-display', 'source-serif-4', 'cormorant-garamond', 'dm-serif-display',
  'bebas-neue', 'anton', 'oswald', 'jetbrains-mono',
] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];

export type ThemeMode = 'light' | 'dark' | 'auto';
export type ThemeRadius = 'none' | 'subtle' | 'soft' | 'round';
export type ThemeHeader = 'inline' | 'centered' | 'masthead' | 'minimal';
export type ThemeHero = 'split' | 'full-bleed' | 'editorial' | 'statement';
export type ThemeCards = 'flat' | 'bordered' | 'elevated' | 'overlay';
export type ThemeButtons = 'square' | 'rounded' | 'pill' | 'outline';
export type ThemeDensity = 'compact' | 'comfortable' | 'spacious';

export interface ThemePalette {
  background: string;
  surface: string;
  text: string;
  muted: string;
  primary: string;
  on_primary: string;
  accent: string;
  border: string;
}
type PaletteKey = keyof ThemePalette;

/** A validated theme with every key filled in. */
export interface ResolvedTheme {
  mode: ThemeMode;
  light: ThemePalette;
  dark: ThemePalette;
  fonts: { heading: ThemeFont | null; body: ThemeFont | null };
  radius: ThemeRadius;
  header: ThemeHeader;
  hero: ThemeHero;
  cards: ThemeCards;
  buttons: ThemeButtons;
  density: ThemeDensity;
  /** What was ignored or adjusted (logged in development). */
  warnings: string[];
}

const PALETTE_KEYS: readonly PaletteKey[] = ['background', 'surface', 'text', 'muted', 'primary', 'on_primary', 'accent', 'border'];

/** The starters' look when a key is missing: the same palette and layout their stylesheets use with no theme. */
export const DEFAULT_THEME: Omit<ResolvedTheme, 'warnings'> = {
  mode: 'auto',
  light: { background: '#ffffff', surface: '#f5f6f8', text: '#1a1d23', muted: '#555b66', primary: '#3346c4', on_primary: '#ffffff', accent: '#0f766e', border: '#e1e3e8' },
  dark: { background: '#111318', surface: '#1a1d24', text: '#e9eaee', muted: '#a7acb8', primary: '#9aa6ff', on_primary: '#111318', accent: '#5eead4', border: '#2c303a' },
  fonts: { heading: null, body: null },
  radius: 'soft',
  header: 'inline',
  hero: 'split',
  cards: 'bordered',
  buttons: 'pill',
  density: 'comfortable',
};

const OPTIONS = {
  mode: ['light', 'dark', 'auto'],
  radius: ['none', 'subtle', 'soft', 'round'],
  header: ['inline', 'centered', 'masthead', 'minimal'],
  hero: ['split', 'full-bleed', 'editorial', 'statement'],
  cards: ['flat', 'bordered', 'elevated', 'overlay'],
  buttons: ['square', 'rounded', 'pill', 'outline'],
  density: ['compact', 'comfortable', 'spacious'],
} as const;

const SANS = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const SERIF = "ui-serif, Georgia, 'Times New Roman', serif";
const CONDENSED = "Impact, 'Arial Narrow', 'Helvetica Neue', sans-serif";
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/** Each family: its CSS name, the weights shipped (of 400/600/700) and a look-alike fallback stack. */
export const FONTS: Record<ThemeFont, { family: string; weights: number[]; fallback: string }> = {
  inter: { family: 'Inter', weights: [400, 600, 700], fallback: SANS },
  'dm-sans': { family: 'DM Sans', weights: [400, 600, 700], fallback: SANS },
  'ibm-plex-sans': { family: 'IBM Plex Sans', weights: [400, 600, 700], fallback: SANS },
  'space-grotesk': { family: 'Space Grotesk', weights: [400, 600, 700], fallback: SANS },
  sora: { family: 'Sora', weights: [400, 600, 700], fallback: SANS },
  archivo: { family: 'Archivo', weights: [400, 600, 700], fallback: SANS },
  syne: { family: 'Syne', weights: [400, 600, 700], fallback: SANS },
  fraunces: { family: 'Fraunces', weights: [400, 600, 700], fallback: SERIF },
  'playfair-display': { family: 'Playfair Display', weights: [400, 600, 700], fallback: SERIF },
  'source-serif-4': { family: 'Source Serif 4', weights: [400, 600, 700], fallback: SERIF },
  'cormorant-garamond': { family: 'Cormorant Garamond', weights: [400, 600, 700], fallback: SERIF },
  'dm-serif-display': { family: 'DM Serif Display', weights: [400], fallback: SERIF },
  'bebas-neue': { family: 'Bebas Neue', weights: [400], fallback: CONDENSED },
  anton: { family: 'Anton', weights: [400], fallback: CONDENSED },
  oswald: { family: 'Oswald', weights: [400, 600, 700], fallback: CONDENSED },
  'jetbrains-mono': { family: 'JetBrains Mono', weights: [400, 600, 700], fallback: MONO },
};

/** The file name `@fontsource/<font>` ships for a latin weight (and the name it is served under). */
export function fontFile(font: ThemeFont, weight: number): string {
  return `${font}-latin-${weight}-normal.woff2`;
}

/** Every file a site may need: what `scripts/fonts.mjs` copies into the public `fonts/` folder. */
export const FONT_FILES: readonly string[] = THEME_FONTS.flatMap((f) => FONTS[f].weights.map((w) => fontFile(f, w)));

// ---------------------------------------------------------------------------------------------------------------
// Colour maths (the same as the Admin UI's theme editor, so a palette that passes there passes here)

export const AA_TEXT = 4.5;
const HEX = /^#([0-9a-fA-F]{6})$/;
type Rgb = [number, number, number];

const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: Rgb): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 … 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** `a` moved `t` (0 … 1) of the way to `b`, in sRGB. */
export function mixColors(a: string, b: string, t: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.map((v, i) => v + (cb[i]! - v) * t) as Rgb);
}

function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255) as Rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return rgbToHex([(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255]);
}

/**
 * `color` with its lightness (hue and saturation kept) moved the shortest distance, darker or lighter, until it
 * has `min` contrast against `against`; black or white when no lightness gets there.
 */
export function nudgeForContrast(color: string, against: string, min = AA_TEXT): string {
  if (contrastRatio(color, against) >= min) return color;
  const [h, s, l] = hexToHsl(color);
  const STEP = 0.005;
  for (let delta = STEP; delta <= 1 + STEP; delta += STEP) {
    for (const next of [l - delta, l + delta]) {
      if (next < 0 || next > 1) continue;
      const candidate = hslToHex(h, s, next);
      if (contrastRatio(candidate, against) >= min) return candidate;
    }
  }
  return contrastRatio('#000000', against) >= contrastRatio('#ffffff', against) ? '#000000' : '#ffffff';
}

/** The pairs spec 060 guards, in order; `adjust` is the colour that moves. */
const CONTRAST_PAIRS: ReadonlyArray<{ fg: PaletteKey; bg: PaletteKey; adjust: PaletteKey }> = [
  { fg: 'text', bg: 'background', adjust: 'text' },
  { fg: 'text', bg: 'surface', adjust: 'text' },
  // The brand colour moves rather than the button label, so the label stays white or black
  { fg: 'on_primary', bg: 'primary', adjust: 'primary' },
  { fg: 'muted', bg: 'background', adjust: 'muted' },
];

const label = (k: PaletteKey) => k.replace('_', ' ');

function guardPalette(palette: ThemePalette, scheme: string, warnings: string[]): ThemePalette {
  const p = { ...palette };
  for (const { fg, bg, adjust } of CONTRAST_PAIRS) {
    const ratio = contrastRatio(p[fg], p[bg]);
    if (ratio >= AA_TEXT) continue;
    const other = adjust === fg ? bg : fg;
    const before = p[adjust];
    p[adjust] = nudgeForContrast(p[adjust], p[other]);
    warnings.push(`${scheme}: ${label(fg)} on ${label(bg)} is ${(Math.floor(ratio * 100) / 100).toFixed(2)}:1 (below ${AA_TEXT}:1); ${label(adjust)} ${before} adjusted to ${p[adjust]}`);
  }
  return p;
}

// ---------------------------------------------------------------------------------------------------------------
// Resolving the setting

function pick<K extends keyof typeof OPTIONS>(input: Record<string, unknown>, key: K, warnings: string[]): (typeof OPTIONS)[K][number] {
  const value = input[key];
  if (value === undefined || value === null) return DEFAULT_THEME[key];
  if ((OPTIONS[key] as readonly unknown[]).includes(value)) return value as (typeof OPTIONS)[K][number];
  warnings.push(`${key}: "${String(value)}" is not one of ${OPTIONS[key].join(', ')}; using ${DEFAULT_THEME[key]}`);
  return DEFAULT_THEME[key];
}

function palette(input: unknown, defaults: ThemePalette, scheme: string, warnings: string[]): ThemePalette {
  const out = { ...defaults };
  if (input && typeof input === 'object') {
    for (const key of PALETTE_KEYS) {
      const value = (input as Record<string, unknown>)[key];
      if (value === undefined || value === null) continue;
      if (isHex(value)) out[key] = value.toLowerCase();
      else warnings.push(`${scheme}.${key}: "${String(value)}" is not a #RRGGBB colour; ignored`);
    }
  }
  return guardPalette(out, scheme, warnings);
}

function font(value: unknown, role: string, warnings: string[]): ThemeFont | null {
  if (value === undefined || value === null || value === '') return null;
  if ((THEME_FONTS as readonly unknown[]).includes(value)) return value as ThemeFont;
  warnings.push(`fonts.${role}: "${String(value)}" is not a bundled font; using the starter's default`);
  return null;
}

/** The site's theme, validated and complete; `null` when the site has none. */
export function resolveTheme(input: unknown): ResolvedTheme | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const t = input as Record<string, unknown>;
  const warnings: string[] = [];
  const fonts = (t.fonts && typeof t.fonts === 'object' ? t.fonts : {}) as Record<string, unknown>;
  return {
    mode: pick(t, 'mode', warnings),
    light: palette(t.colors, DEFAULT_THEME.light, 'colors', warnings),
    dark: palette(t.dark, DEFAULT_THEME.dark, 'dark', warnings),
    fonts: { heading: font(fonts.heading, 'heading', warnings), body: font(fonts.body, 'body', warnings) },
    radius: pick(t, 'radius', warnings),
    header: pick(t, 'header', warnings),
    hero: pick(t, 'hero', warnings),
    cards: pick(t, 'cards', warnings),
    buttons: pick(t, 'buttons', warnings),
    density: pick(t, 'density', warnings),
    warnings,
  };
}

const warned = new Set<string>();

/** Log the theme's adjustments once each, in development only (production stays quiet). */
export function warnThemeInDevelopment(theme: ResolvedTheme | null, development: boolean): void {
  if (!theme || !development) return;
  for (const w of theme.warnings) {
    if (warned.has(w)) continue;
    warned.add(w);
    console.warn(`[loomwork] site theme: ${w}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Output

/** Notification banner hues (spec 061); `info` uses the theme's primary colour. */
const BANNER_HUES = { success: '#1f7a3a', warning: '#b45309', critical: '#b3261e' } as const;

/**
 * Banner colours for one scheme (spec 061): a tinted background with the text nudged to AA (4.5:1) on it and an
 * accent (icon, rule) at 3:1; `critical` is solid, its text white or black, whichever reads, at AA.
 */
export function bannerTokens(p: ThemePalette): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tone of ['info', 'success', 'warning', 'critical'] as const) {
    const hue = tone === 'info' ? p.primary : BANNER_HUES[tone];
    let bg: string;
    let fg: string;
    let accent: string;
    if (tone === 'critical') {
      const solid = nudgeForContrast(hue, p.background, 3);
      fg = contrastRatio('#ffffff', solid) >= contrastRatio('#000000', solid) ? '#ffffff' : '#000000';
      bg = nudgeForContrast(solid, fg);
      accent = fg;
    } else {
      bg = mixColors(p.background, hue, tone === 'warning' ? 0.16 : 0.14);
      fg = nudgeForContrast(p.text, bg);
      accent = nudgeForContrast(hue, bg, 3);
    }
    out[`--lw-banner-${tone}-bg`] = bg;
    out[`--lw-banner-${tone}-fg`] = fg;
    out[`--lw-banner-${tone}-accent`] = accent;
  }
  return out;
}

/** The custom properties for one colour scheme: the palette plus derived tokens. */
export function themeTokens(p: ThemePalette): Record<string, string> {
  const hover = nudgeForContrast(mixColors(p.primary, p.text, 0.16), p.on_primary);
  const onAccent = contrastRatio('#ffffff', p.accent) >= contrastRatio('#000000', p.accent) ? '#ffffff' : '#000000';
  return {
    '--lw-bg': p.background,
    '--lw-surface': p.surface,
    '--lw-surface-2': mixColors(p.surface, p.text, 0.05),
    '--lw-text': p.text,
    '--lw-muted': p.muted,
    '--lw-primary': p.primary,
    '--lw-on-primary': p.on_primary,
    '--lw-primary-hover': hover,
    '--lw-primary-soft': mixColors(p.background, p.primary, 0.12),
    // Links sit on the page and on surfaces (an inline header, cards): readable on both
    '--lw-link': nudgeForContrast(nudgeForContrast(p.primary, p.background), p.surface),
    '--lw-accent': p.accent,
    '--lw-on-accent': onAccent,
    '--lw-border': p.border,
    '--lw-focus': nudgeForContrast(p.primary, p.background, 3),
    '--lw-danger': nudgeForContrast('#b3261e', p.background),
    ...bannerTokens(p),
  };
}

const RADIUS: Record<ThemeRadius, [number, number, number]> = { none: [0, 0, 0], subtle: [3, 6, 8], soft: [8, 14, 20], round: [12, 22, 32] };
const DENSITY: Record<ThemeDensity, number> = { compact: 0.8, comfortable: 1, spacious: 1.3 };
const BUTTON_RADIUS: Record<ThemeButtons, (r: [number, number, number]) => string> = {
  square: () => '0px',
  rounded: (r) => `${Math.max(6, r[0])}px`,
  pill: () => '999px',
  outline: (r) => `${r[0]}px`,
};

const stack = (f: ThemeFont) => `'${FONTS[f].family}', ${FONTS[f].fallback}`;

/** Families with one heavy weight only (display faces): headings use it as is rather than a faux bold. */
const SINGLE_WEIGHT = (f: ThemeFont | null) => !!f && FONTS[f].weights.length === 1;
const CONDENSED_FONTS: readonly ThemeFont[] = ['bebas-neue', 'anton', 'oswald'];

/**
 * Scheme-independent properties: radius and spacing scales, font stacks and heading weight, and the dark palette
 * under the names the always-dark sections use (motion sections, full-bleed heroes): ink, paper and glow.
 */
export function themeScale(t: ResolvedTheme): Record<string, string> {
  const r = RADIUS[t.radius];
  const d = t.dark;
  const out: Record<string, string> = {
    '--lw-radius-sm': `${r[0]}px`,
    '--lw-radius': `${r[1]}px`,
    '--lw-radius-lg': `${r[2]}px`,
    '--lw-radius-button': BUTTON_RADIUS[t.buttons](r),
    '--lw-density': String(DENSITY[t.density]),
    '--lw-space': `${DENSITY[t.density]}rem`,
    '--lw-heading-weight': SINGLE_WEIGHT(t.fonts.heading) ? '400' : '700',
    '--lw-heading-tracking': t.fonts.heading && CONDENSED_FONTS.includes(t.fonts.heading) ? '0.02em' : '-0.01em',
    '--lw-ink': d.background,
    '--lw-ink-2': d.surface,
    '--lw-ink-border': d.border,
    '--lw-paper': d.text,
    '--lw-paper-muted': d.muted,
    '--lw-glow': d.primary,
    '--lw-on-glow': d.on_primary,
    '--lw-glow-link': nudgeForContrast(d.primary, d.background),
  };
  if (t.fonts.heading) out['--lw-font-heading'] = stack(t.fonts.heading);
  if (t.fonts.body) out['--lw-font-body'] = stack(t.fonts.body);
  return out;
}

/** Attributes for `<html>`: `data-lw-theme` turns the mapping on; the rest pick the variants. */
export function themeAttributes(t: ResolvedTheme | null): Record<string, string> {
  if (!t) return {};
  return {
    'data-lw-theme': '',
    'data-theme-mode': t.mode,
    'data-theme-header': t.header,
    'data-theme-hero': t.hero,
    'data-theme-cards': t.cards,
    'data-theme-buttons': t.buttons,
    'data-theme-radius': t.radius,
    'data-theme-density': t.density,
  };
}

export interface FontFace {
  font: ThemeFont;
  family: string;
  weight: number;
  url: string;
}

const families = (t: ResolvedTheme): ThemeFont[] => [...new Set([t.fonts.heading, t.fonts.body].filter((f): f is ThemeFont => !!f))];

/** The `@font-face` rules the page needs: only the families in use. */
export function themeFontFaces(t: ResolvedTheme | null, base = '/fonts'): FontFace[] {
  if (!t) return [];
  return families(t).flatMap((font) => FONTS[font].weights.map((weight) => ({ font, family: FONTS[font].family, weight, url: `${base}/${fontFile(font, weight)}` })));
}

/** Files to preload: the heading's display weight and the body's regular. */
export function themePreloads(t: ResolvedTheme | null, base = '/fonts'): string[] {
  if (!t) return [];
  const out: string[] = [];
  if (t.fonts.heading) out.push(`${base}/${fontFile(t.fonts.heading, Math.max(...FONTS[t.fonts.heading].weights))}`);
  if (t.fonts.body) out.push(`${base}/${fontFile(t.fonts.body, 400)}`);
  return [...new Set(out)];
}

const block = (selector: string, props: Record<string, string>) =>
  `${selector}{${Object.entries(props).map(([k, v]) => `${k}:${v}`).join(';')}}`;

export interface ThemeCssOptions {
  /** Where the font files are served (default `/fonts`). */
  fontBase?: string;
  /** The `<html>` attribute a light/dark switch sets to `light` or `dark` (default `data-scheme`). */
  schemeAttribute?: string;
}

/** The theme stylesheet for the page head (no `<` or user text: every value was validated). */
export function themeCss(t: ResolvedTheme | null, options: ThemeCssOptions = {}): string {
  if (!t) return '';
  const base = options.fontBase ?? '/fonts';
  const attr = options.schemeAttribute ?? 'data-scheme';
  const faces = themeFontFaces(t, base).map(
    (f) => `@font-face{font-family:'${f.family}';font-style:normal;font-weight:${f.weight};font-display:swap;src:url(${f.url}) format("woff2")}`,
  );
  const light = { ...themeTokens(t.light), 'color-scheme': 'light' };
  const dark = { ...themeTokens(t.dark), 'color-scheme': 'dark' };
  const scale = themeScale(t);
  const rules =
    t.mode === 'dark'
      ? [block('html:root', { ...scale, ...dark }), block(`html:root[${attr}="light"]`, light)]
      : [
          block('html:root', { ...scale, ...light }),
          ...(t.mode === 'auto' ? [`@media (prefers-color-scheme: dark){${block(`html:root:not([${attr}="light"])`, dark)}}`] : []),
          block(`html:root[${attr}="dark"]`, dark),
        ];
  return [...faces, ...rules].join('\n');
}

/** `<meta name="theme-color">` entries (and the manifest's colours): the page background for each scheme shown. */
export function themeColors(t: ResolvedTheme | null): Array<{ media?: string; content: string }> {
  if (!t) return [];
  if (t.mode === 'light') return [{ content: t.light.background }];
  if (t.mode === 'dark') return [{ content: t.dark.background }];
  return [
    { media: '(prefers-color-scheme: light)', content: t.light.background },
    { media: '(prefers-color-scheme: dark)', content: t.dark.background },
  ];
}

/** A web app manifest whose colours follow the theme (the default scheme's background and primary). */
export function themeManifest(t: ResolvedTheme | null, site: { name: string; shortName?: string; icon?: string | null }): Record<string, unknown> {
  const p = t ? (t.mode === 'dark' ? t.dark : t.light) : DEFAULT_THEME.light;
  return {
    name: site.name,
    short_name: site.shortName ?? site.name,
    start_url: '/',
    display: 'browser',
    background_color: p.background,
    theme_color: p.background,
    icons: site.icon ? [{ src: site.icon, sizes: 'any' }] : [],
  };
}
