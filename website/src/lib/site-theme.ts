/**
 * The site theme on www (spec 060): the look set in the Loomwork tenant (`settings.site.theme`), with the Loomwork
 * brand theme (the loomwork-site sample's, `BRAND_THEME`) when the CMS has none or can't be reached, so the site
 * always renders themed and an empty setting never changes how it looks.
 *
 * The theme stylesheet is keyed on `data-theme`, the attribute the light/dark toggle (ThemeToggle.astro) sets, and
 * `schemeScript()` picks the toggle's first value: the visitor's stored choice, else the theme mode (auto follows
 * the device). src/styles/theme.css maps global.css onto the `--lw-*` tokens and holds the variant CSS.
 */
import {
  FONTS,
  resolveTheme,
  themeAttributes,
  themeColors,
  themeCss,
  themeManifest,
  themePreloads,
  type ResolvedTheme,
  type ThemeMode,
} from './loomwork/theme';

/** The Loomwork brand: samples/loomwork-site/content/pack.json `site.theme` (a test keeps them equal). */
export const BRAND_THEME = {
  mode: 'auto',
  colors: {
    background: '#F6F4EF',
    surface: '#FFFFFF',
    text: '#15172B',
    muted: '#555A6E',
    primary: '#3B4CCA',
    on_primary: '#FFFFFF',
    accent: '#E8A33D',
    border: '#E4E1D8',
  },
  dark: {
    background: '#14162B',
    surface: '#1C1F3A',
    text: '#F4F4F8',
    muted: '#B4B8CC',
    primary: '#8A97FF',
    on_primary: '#14162B',
    accent: '#F2B654',
    border: '#2C3050',
  },
  fonts: { heading: 'space-grotesk', body: 'inter' },
  radius: 'soft',
  header: 'inline',
  hero: 'split',
  cards: 'elevated',
  buttons: 'rounded',
  density: 'comfortable',
} as const;

/** The CMS theme, else the brand theme. */
export function siteTheme(raw: unknown): ResolvedTheme {
  return resolveTheme(raw) ?? (resolveTheme(BRAND_THEME) as ResolvedTheme);
}

/** The theme from the site settings (`load` is `getSiteSettings`); any failure → the brand theme. */
export async function loadSiteTheme(load: () => Promise<{ theme?: unknown } | null | undefined>): Promise<ResolvedTheme> {
  try {
    return siteTheme((await load())?.theme);
  } catch {
    return siteTheme(null);
  }
}

/**
 * The inline head script that sets `data-theme` before the first paint: the visitor's stored choice
 * (localStorage `lw-theme`), else the theme mode; `auto` follows the device.
 */
export function schemeScript(mode: ThemeMode): string {
  const fallback =
    mode === 'auto' ? "matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'" : JSON.stringify(mode);
  return `(() => {
  let t = null;
  try { t = localStorage.getItem('lw-theme'); } catch {}
  if (t !== 'light' && t !== 'dark') t = ${fallback};
  document.documentElement.dataset.theme = t;
})();`;
}

export interface ThemeHead {
  /** For `<html>`: data-lw-theme and the variant attributes. */
  attributes: Record<string, string>;
  /** `<style>`: the @font-face rules and the --lw-* tokens per scheme. */
  css: string;
  /** Font files to preload. */
  preloads: string[];
  /** `<meta name="theme-color">` entries. */
  colors: Array<{ media?: string; content: string }>;
  /** `<meta name="color-scheme">`: both schemes (the toggle offers both), the theme's default first. */
  colorScheme: string;
  /** The inline script that sets the initial `data-theme`. */
  script: string;
}

export function themeHead(t: ResolvedTheme): ThemeHead {
  return {
    attributes: themeAttributes(t),
    css: themeCss(t, { schemeAttribute: 'data-theme' }),
    preloads: themePreloads(t),
    colors: themeColors(t),
    colorScheme: t.mode === 'dark' ? 'dark light' : 'light dark',
    script: schemeScript(t.mode),
  };
}

/** The web app manifest (/manifest.webmanifest): Loomwork's name and icons, the theme's colours. */
export function siteManifest(t: ResolvedTheme): Record<string, unknown> {
  return {
    ...themeManifest(t, { name: 'Loomwork' }),
    icons: [
      { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  };
}

/** The footer's font credit for the theme's families (all SIL OFL); empty when the theme sets none. */
export function fontCredit(t: ResolvedTheme): string {
  const names = [...new Set([t.fonts.heading, t.fonts.body].filter((f) => !!f).map((f) => FONTS[f!].family))];
  return names.length ? `Fonts: ${names.join(' and ')}, SIL Open Font License.` : '';
}
