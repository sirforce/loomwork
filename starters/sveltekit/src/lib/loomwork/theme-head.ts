/**
 * The site's theme (spec 060) as the page needs it: attributes for <html>, the head <style> (tokens and font
 * faces), font preloads, the colour-scheme and theme-color meta values, and the web app manifest. Pure, so the
 * server builds it once per request and the app only renders strings. Identical in the Nuxt and SvelteKit starters.
 */
import { resolveTheme, themeAttributes, themeColors, themeCss, themeManifest, themePreloads, warnThemeInDevelopment } from './theme';
import type { Site } from './types';

export interface ThemeHead {
  /** Attributes for <html>; empty without a theme. */
  attrs: Record<string, string>;
  /** The body of <style id="lw-theme">; '' without a theme. */
  css: string;
  /** Font files to preload (woff2). */
  preloads: string[];
  /** `theme-color` meta entries. */
  colors: Array<{ media?: string; content: string }>;
  /** The `color-scheme` meta content. */
  colorScheme: 'light' | 'dark' | 'light dark';
}

/** No theme (none set, or the API is down): the stylesheet's own look. */
export const NO_THEME: ThemeHead = { attrs: {}, css: '', preloads: [], colors: [], colorScheme: 'light dark' };

/** The head of a page for the site's `theme` setting (anything; invalid values fall back to defaults). */
export function themeHead(setting: unknown, { development = false }: { development?: boolean } = {}): ThemeHead {
  const t = resolveTheme(setting);
  warnThemeInDevelopment(t, development);
  if (!t) return NO_THEME;
  return {
    attrs: themeAttributes(t),
    css: themeCss(t),
    preloads: themePreloads(t),
    colors: themeColors(t),
    colorScheme: t.mode === 'auto' ? 'light dark' : t.mode,
  };
}

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The attributes as HTML (` data-lw-theme data-theme-mode="dark" …`), for servers that write <html> as text. */
export function htmlAttributes(attrs: Record<string, string>): string {
  return Object.entries(attrs)
    .filter(([k]) => /^[a-z][a-z0-9-]*$/.test(k))
    .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${escAttr(v)}"`))
    .join('');
}

/** The web app manifest for the site: its name, logo and theme colours. */
export function siteManifest(site: Pick<Site, 'name' | 'organization'> & { theme?: unknown } | null): Record<string, unknown> {
  const logo = site?.organization?.logo;
  return themeManifest(resolveTheme(site?.theme), { name: site?.name || site?.organization?.name || 'Loomwork site', icon: typeof logo === 'string' ? logo : null });
}

/** Headers for the manifest response. */
export const MANIFEST_HEADERS = { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public, max-age=300' } as const;
