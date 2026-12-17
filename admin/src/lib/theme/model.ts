/**
 * Settings → Theme (spec 060): the `settings.site.theme` shape, the starter
 * defaults the form starts from, validation that mirrors the API
 * (`api/src/modules/seo/seo.schemas.ts`), and saving into the site settings.
 */
import type { Palette, PaletteKey } from './contrast';
import { THEME_PRESETS, type ThemePreset } from './presets';

export { THEME_PRESETS, type ThemePreset };

/** Open-source (SIL OFL) families the starters self-host; same order as the API. */
export const THEME_FONTS = [
  'inter', 'dm-sans', 'ibm-plex-sans', 'space-grotesk', 'sora', 'archivo', 'syne',
  'fraunces', 'playfair-display', 'source-serif-4', 'cormorant-garamond', 'dm-serif-display',
  'bebas-neue', 'anton', 'oswald', 'jetbrains-mono',
] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];

export const THEME_MODES = ['light', 'dark', 'auto'] as const;
export const THEME_RADII = ['none', 'subtle', 'soft', 'round'] as const;
export const THEME_HEADERS = ['inline', 'centered', 'masthead', 'minimal'] as const;
export const THEME_HEROES = ['split', 'full-bleed', 'editorial', 'statement'] as const;
export const THEME_CARDS = ['flat', 'bordered', 'elevated', 'overlay'] as const;
export const THEME_BUTTONS = ['square', 'rounded', 'pill', 'outline'] as const;
export const THEME_DENSITIES = ['compact', 'comfortable', 'spacious'] as const;

export const PALETTE_KEYS: readonly PaletteKey[] = ['background', 'surface', 'text', 'muted', 'primary', 'on_primary', 'accent', 'border'];

export const PALETTE_LABELS: Record<PaletteKey, { label: string; hint: string }> = {
  background: { label: 'Background', hint: 'The page behind everything' },
  surface: { label: 'Surface', hint: 'Cards, panels and inputs' },
  text: { label: 'Text', hint: 'Headings and body copy' },
  muted: { label: 'Muted', hint: 'Captions, dates and secondary text' },
  primary: { label: 'Primary', hint: 'Buttons, links and highlights' },
  on_primary: { label: 'On primary', hint: 'Text on primary buttons' },
  accent: { label: 'Accent', hint: 'Tags, badges and details' },
  border: { label: 'Border', hint: 'Dividers and outlines' },
};

/** The stored setting: every key optional (starters fall back to their defaults). */
export interface SiteTheme {
  mode?: (typeof THEME_MODES)[number];
  colors?: Partial<Palette>;
  dark?: Partial<Palette>;
  fonts?: { heading?: ThemeFont; body?: ThemeFont };
  radius?: (typeof THEME_RADII)[number];
  header?: (typeof THEME_HEADERS)[number];
  hero?: (typeof THEME_HEROES)[number];
  cards?: (typeof THEME_CARDS)[number];
  buttons?: (typeof THEME_BUTTONS)[number];
  density?: (typeof THEME_DENSITIES)[number];
}

/** The form: every key filled in. */
export interface ThemeForm {
  mode: (typeof THEME_MODES)[number];
  colors: Palette;
  dark: Palette;
  fonts: { heading: ThemeFont; body: ThemeFont };
  radius: (typeof THEME_RADII)[number];
  header: (typeof THEME_HEADERS)[number];
  hero: (typeof THEME_HEROES)[number];
  cards: (typeof THEME_CARDS)[number];
  buttons: (typeof THEME_BUTTONS)[number];
  density: (typeof THEME_DENSITIES)[number];
}

/** What a starter looks like with no theme set: its own stylesheet's palette and layout. */
export const STARTER_THEME: ThemeForm = {
  mode: 'auto',
  colors: {
    background: '#FFFFFF',
    surface: '#F5F6F8',
    text: '#1A1D23',
    muted: '#555B66',
    primary: '#3346C4',
    on_primary: '#FFFFFF',
    accent: '#0F766E',
    border: '#E1E3E8',
  },
  dark: {
    background: '#111318',
    surface: '#1A1D24',
    text: '#E9EAEE',
    muted: '#A7ACB8',
    primary: '#9AA6FF',
    on_primary: '#111318',
    accent: '#5EEAD4',
    border: '#2C303A',
  },
  fonts: { heading: 'inter', body: 'inter' },
  radius: 'soft',
  header: 'inline',
  hero: 'split',
  cards: 'bordered',
  buttons: 'pill',
  density: 'comfortable',
};

type FontCategory = 'Sans serif' | 'Serif' | 'Display' | 'Monospace';

export interface FontInfo {
  label: string;
  category: FontCategory;
  /** A CSS stack: the family when the Admin UI or the device has it, then a look-alike generic */
  stack: string;
  description: string;
}

// Inter and Space Grotesk are self-hosted by the Admin UI already (next/font), so their previews are exact.
// Others show in the device's copy when installed, otherwise in a similar system family; no font CDN.
const sans = (family: string) => `'${family}', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`;
const serif = (family: string) => `'${family}', ui-serif, Georgia, 'Times New Roman', serif`;
const condensed = (family: string) => `'${family}', Impact, 'Arial Narrow', 'Helvetica Neue', sans-serif`;

export const FONT_INFO: Record<ThemeFont, FontInfo> = {
  inter: { label: 'Inter', category: 'Sans serif', stack: `var(--font-sans), ${sans('Inter')}`, description: 'Neutral and very legible; a safe body face for anything.' },
  'dm-sans': { label: 'DM Sans', category: 'Sans serif', stack: sans('DM Sans'), description: 'Low-contrast geometric sans; friendly and modern.' },
  'ibm-plex-sans': { label: 'IBM Plex Sans', category: 'Sans serif', stack: sans('IBM Plex Sans'), description: 'Engineered grotesque with a technical, corporate tone.' },
  'space-grotesk': { label: 'Space Grotesk', category: 'Sans serif', stack: `var(--font-display), ${sans('Space Grotesk')}`, description: 'Quirky geometric grotesque; techy headings.' },
  sora: { label: 'Sora', category: 'Sans serif', stack: sans('Sora'), description: 'Wide, clean geometric sans for product and launch pages.' },
  archivo: { label: 'Archivo', category: 'Sans serif', stack: sans('Archivo'), description: 'Sturdy grotesque that holds up at small sizes.' },
  syne: { label: 'Syne', category: 'Display', stack: sans('Syne'), description: 'Expressive, art-school display face for bold headings.' },
  fraunces: { label: 'Fraunces', category: 'Serif', stack: serif('Fraunces'), description: 'Soft, old-style serif with warmth and character.' },
  'playfair-display': { label: 'Playfair Display', category: 'Serif', stack: serif('Playfair Display'), description: 'High-contrast transitional serif; classic editorial headlines.' },
  'source-serif-4': { label: 'Source Serif 4', category: 'Serif', stack: serif('Source Serif 4'), description: 'Calm text serif made for long reads.' },
  'cormorant-garamond': { label: 'Cormorant Garamond', category: 'Serif', stack: serif('Cormorant Garamond'), description: 'Elegant, delicate Garamond for refined headings.' },
  'dm-serif-display': { label: 'DM Serif Display', category: 'Serif', stack: serif('DM Serif Display'), description: 'Chunky, high-contrast display serif with presence.' },
  'bebas-neue': { label: 'Bebas Neue', category: 'Display', stack: condensed('Bebas Neue'), description: 'Tall all-caps condensed; posters and nightlife.' },
  anton: { label: 'Anton', category: 'Display', stack: condensed('Anton'), description: 'Heavy condensed sans that shouts; use for headings only.' },
  oswald: { label: 'Oswald', category: 'Display', stack: condensed('Oswald'), description: 'Condensed gothic; compact, punchy headings.' },
  'jetbrains-mono': { label: 'JetBrains Mono', category: 'Monospace', stack: `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`, description: 'Developer monospace for a code-forward look.' },
};

const HEX = /^#[0-9a-fA-F]{6}$/;

function fillPalette(stored: Partial<Palette> | undefined, fallback: Palette): Palette {
  const out = { ...fallback };
  for (const key of PALETTE_KEYS) {
    const v = stored?.[key];
    if (typeof v === 'string' && v) out[key] = v;
  }
  return out;
}

/** The form for a stored theme: stored values, with the starter defaults for the rest. */
export function fromStored(theme: SiteTheme | null | undefined): ThemeForm {
  const t = theme ?? {};
  return {
    mode: t.mode ?? STARTER_THEME.mode,
    colors: fillPalette(t.colors, STARTER_THEME.colors),
    dark: fillPalette(t.dark, STARTER_THEME.dark),
    fonts: { heading: t.fonts?.heading ?? STARTER_THEME.fonts.heading, body: t.fonts?.body ?? STARTER_THEME.fonts.body },
    radius: t.radius ?? STARTER_THEME.radius,
    header: t.header ?? STARTER_THEME.header,
    hero: t.hero ?? STARTER_THEME.hero,
    cards: t.cards ?? STARTER_THEME.cards,
    buttons: t.buttons ?? STARTER_THEME.buttons,
    density: t.density ?? STARTER_THEME.density,
  };
}

export function applyPreset(preset: ThemePreset): ThemeForm {
  return fromStored(preset.theme);
}

const upper = (p: Palette): Palette =>
  Object.fromEntries(PALETTE_KEYS.map((k) => [k, HEX.test(p[k]) ? p[k].toUpperCase() : p[k]])) as unknown as Palette;

/** The setting to store: the whole form, so the site looks exactly like the preview. */
export function toStored(form: ThemeForm): SiteTheme {
  return {
    mode: form.mode,
    colors: upper(form.colors),
    dark: upper(form.dark),
    fonts: { heading: form.fonts.heading, body: form.fonts.body },
    radius: form.radius,
    header: form.header,
    hero: form.hero,
    cards: form.cards,
    buttons: form.buttons,
    density: form.density,
  };
}

const oneOf = (values: readonly string[]) => `Choose one of: ${values.join(', ')}`;

/** Field errors keyed by path ("colors.text", "fonts.heading", "radius"); empty when the API would accept it. */
export function validateTheme(theme: ThemeForm): Record<string, string> {
  const errors: Record<string, string> = {};
  const t = theme as unknown as Record<string, unknown>;
  const enums: Array<[string, readonly string[]]> = [
    ['mode', THEME_MODES],
    ['radius', THEME_RADII],
    ['header', THEME_HEADERS],
    ['hero', THEME_HEROES],
    ['cards', THEME_CARDS],
    ['buttons', THEME_BUTTONS],
    ['density', THEME_DENSITIES],
  ];
  for (const [key, values] of enums) {
    if (t[key] !== undefined && !values.includes(t[key] as string)) errors[key] = oneOf(values);
  }
  for (const scheme of ['colors', 'dark'] as const) {
    const palette = (t[scheme] ?? {}) as Record<string, unknown>;
    for (const key of PALETTE_KEYS) {
      const v = palette[key];
      if (v !== undefined && (typeof v !== 'string' || !HEX.test(v))) errors[`${scheme}.${key}`] = 'A #RRGGBB colour';
    }
  }
  const fonts = (t.fonts ?? {}) as Record<string, unknown>;
  for (const key of ['heading', 'body'] as const) {
    const v = fonts[key];
    if (v !== undefined && !(THEME_FONTS as readonly unknown[]).includes(v)) errors[`fonts.${key}`] = 'Choose one of the listed fonts';
  }
  return errors;
}

/** The site settings to PUT: the current object with only `theme` replaced. */
export function mergeThemeIntoSite<T extends Record<string, unknown>>(site: T, form: ThemeForm): T & { theme: SiteTheme } {
  return { ...site, theme: toStored(form) };
}

export interface ThemeServerErrors {
  /** By form path ("colors.text") */
  fields: Record<string, string>;
  /** Anything that can't be placed on a field */
  general: string[];
}

/** Turn an API error body (422 `details.errors`) into inline field errors. */
export function themeErrorsFromResponse(body: unknown): ThemeServerErrors {
  const out: ThemeServerErrors = { fields: {}, general: [] };
  const b = (body ?? {}) as { details?: { errors?: Record<string, unknown> } | Record<string, unknown>; message?: string; error?: string };
  const details = (b.details ?? {}) as Record<string, unknown>;
  const errors = (details.errors && typeof details.errors === 'object' ? details.errors : details) as Record<string, unknown>;
  for (const [key, value] of Object.entries(errors)) {
    const message = ([] as unknown[]).concat(value).map(String).join(', ');
    if (key.startsWith('theme.')) out.fields[key.slice('theme.'.length)] = message;
    else if (key === 'theme') out.general.push(message);
    else out.general.push(`${key}: ${message}`);
  }
  if (!out.general.length && !Object.keys(out.fields).length) {
    const fallback = b.message ?? b.error;
    if (fallback) out.general.push(fallback);
  }
  return out;
}
