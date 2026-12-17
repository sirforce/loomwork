/**
 * Site themes on www (spec 060): the theme comes from the CMS (`settings.site.theme`), and the Loomwork brand theme
 * (the loomwork-site sample's) applies when the CMS has none or can't be reached, so the look never changes by
 * accident. The head carries the theme stylesheet keyed on `data-theme` (the light/dark toggle), and the toggle's
 * first choice follows the theme's mode.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BRAND_THEME, loadSiteTheme, fontCredit, schemeScript, siteManifest, siteTheme, themeHead } from '../../src/lib/site-theme';

const pack = JSON.parse(readFileSync(resolve(__dirname, '../../../samples/loomwork-site/content/pack.json'), 'utf8'));

describe('the brand theme', () => {
  it('is the loomwork-site sample theme, so a CMS without one looks the same as the sample', () => {
    expect(BRAND_THEME).toEqual(pack.site.theme);
  });

  it('siteTheme() uses the CMS theme when there is one, else the brand theme', () => {
    expect(siteTheme(null).fonts).toEqual({ heading: 'space-grotesk', body: 'inter' });
    expect(siteTheme(undefined).cards).toBe('elevated');
    const t = siteTheme({ mode: 'dark', fonts: { heading: 'fraunces' }, cards: 'flat', header: 'masthead' });
    expect(t.mode).toBe('dark');
    expect(t.fonts.heading).toBe('fraunces');
    expect(t.cards).toBe('flat');
    expect(t.header).toBe('masthead');
  });
});

describe('loadSiteTheme()', () => {
  it('reads site.theme from the site settings', async () => {
    const t = await loadSiteTheme(async () => ({ name: 'Loomwork', theme: { mode: 'light', hero: 'statement' } }));
    expect(t.mode).toBe('light');
    expect(t.hero).toBe('statement');
  });

  it('falls back to the brand theme when the CMS has none or is down', async () => {
    expect((await loadSiteTheme(async () => ({ name: 'Loomwork' }))).cards).toBe('elevated');
    expect((await loadSiteTheme(async () => ({ theme: null }))).buttons).toBe('rounded');
    const down = await loadSiteTheme(async () => {
      throw new Error('CMS down');
    });
    expect(down.fonts.heading).toBe('space-grotesk');
  });
});

describe('themeHead()', () => {
  const brand = themeHead(siteTheme(null));

  it('puts the variant attributes on <html>', () => {
    expect(brand.attributes).toEqual({
      'data-lw-theme': '',
      'data-theme-mode': 'auto',
      'data-theme-header': 'inline',
      'data-theme-hero': 'split',
      'data-theme-cards': 'elevated',
      'data-theme-buttons': 'rounded',
      'data-theme-radius': 'soft',
      'data-theme-density': 'comfortable',
    });
  });

  it('keys the dark palette on data-theme, the attribute the toggle sets', () => {
    expect(brand.css).toContain('html:root[data-theme="dark"]{');
    expect(brand.css).toContain('html:root:not([data-theme="light"])');
    expect(brand.css).toContain('--lw-bg:#f6f4ef');
    expect(brand.css).toContain('--lw-bg:#14162b');
    expect(brand.css).not.toContain('data-scheme');
  });

  it('self-hosts the fonts from /fonts and preloads the heading and body faces', () => {
    expect(brand.css).toContain("@font-face{font-family:'Space Grotesk';font-style:normal;font-weight:700;font-display:swap;src:url(/fonts/space-grotesk-latin-700-normal.woff2)");
    expect(brand.css).toContain("font-family:'Inter'");
    expect(brand.preloads).toEqual(['/fonts/space-grotesk-latin-700-normal.woff2', '/fonts/inter-latin-400-normal.woff2']);
  });

  it('theme-color follows the palette; color-scheme follows the mode', () => {
    expect(brand.colors).toEqual([
      { media: '(prefers-color-scheme: light)', content: '#f6f4ef' },
      { media: '(prefers-color-scheme: dark)', content: '#14162b' },
    ]);
    expect(brand.colorScheme).toBe('light dark');
    const dark = themeHead(siteTheme({ mode: 'dark' }));
    expect(dark.colorScheme).toBe('dark light');
    expect(dark.colors).toEqual([{ content: '#111318' }]);
  });

  it('never contains markup', () => {
    expect(brand.css).not.toContain('<');
    expect(brand.script).not.toContain('</');
  });
});

describe('schemeScript(): the toggle default', () => {
  const run = (mode: 'light' | 'dark' | 'auto', stored: string | null, prefersDark: boolean) => {
    const root = { dataset: {} as Record<string, string> };
    runInNewContext(schemeScript(mode), {
      document: { documentElement: root },
      localStorage: { getItem: () => stored },
      matchMedia: () => ({ matches: prefersDark }),
    });
    return root.dataset.theme;
  };

  it('a choice the visitor made wins', () => {
    expect(run('light', 'dark', false)).toBe('dark');
    expect(run('dark', 'light', true)).toBe('light');
  });

  it('else the theme mode: light and dark are fixed, auto follows the device', () => {
    expect(run('light', null, true)).toBe('light');
    expect(run('dark', null, false)).toBe('dark');
    expect(run('auto', null, true)).toBe('dark');
    expect(run('auto', 'junk', false)).toBe('light');
  });
});

describe('siteManifest()', () => {
  it('names Loomwork, uses the brand icons and the theme colours', () => {
    expect(siteManifest(siteTheme(null))).toEqual({
      name: 'Loomwork',
      short_name: 'Loomwork',
      start_url: '/',
      display: 'browser',
      background_color: '#f6f4ef',
      theme_color: '#f6f4ef',
      icons: [
        { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      ],
    });
    expect(siteManifest(siteTheme({ mode: 'dark' })).background_color).toBe('#111318');
  });
});

describe('fontCredit()', () => {
  it('names the theme fonts for the footer', () => {
    expect(fontCredit(siteTheme(null))).toBe('Fonts: Space Grotesk and Inter, SIL Open Font License.');
    expect(fontCredit(siteTheme({ fonts: { heading: 'inter', body: 'inter' } }))).toBe('Fonts: Inter, SIL Open Font License.');
    expect(fontCredit(siteTheme({ fonts: { heading: 'fraunces' } }))).toBe('Fonts: Fraunces, SIL Open Font License.');
    expect(fontCredit(siteTheme({ fonts: {} }))).toBe('');
  });
});
