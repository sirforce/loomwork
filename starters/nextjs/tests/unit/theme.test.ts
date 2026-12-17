import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  contrastRatio,
  DEFAULT_THEME,
  FONT_FILES,
  fontFile,
  mixColors,
  nudgeForContrast,
  resolveTheme,
  themeAttributes,
  themeColors,
  themeCss,
  themeFontFaces,
  themePreloads,
  themeScale,
  themeManifest,
  themeTokens,
  warnThemeInDevelopment,
} from '../../src/lib/loomwork/theme';

const ember = {
  mode: 'light',
  colors: { background: '#F6EFE6', surface: '#FFFDF9', text: '#2B1A12', muted: '#6B5A4E', primary: '#B8501C', on_primary: '#FFFFFF', accent: '#5E7B5A', border: '#E4D8CA' },
  dark: { background: '#1A120D', surface: '#241912', text: '#F6EFE6', muted: '#C2B2A4', primary: '#E07A45', on_primary: '#1A120D', accent: '#9DB896', border: '#3A2A20' },
  fonts: { heading: 'fraunces', body: 'inter' },
  radius: 'soft',
  header: 'centered',
  hero: 'split',
  cards: 'elevated',
  buttons: 'rounded',
  density: 'comfortable',
};

describe('resolveTheme', () => {
  it('returns null when the site has no theme (the stylesheet defaults apply)', () => {
    expect(resolveTheme(undefined)).toBeNull();
    expect(resolveTheme(null)).toBeNull();
    expect(resolveTheme('blue')).toBeNull();
  });

  it('keeps every valid key', () => {
    const t = resolveTheme(ember)!;
    expect(t.mode).toBe('light');
    expect(t.light.primary).toBe('#b8501c');
    expect(t.dark.background).toBe('#1a120d');
    expect(t.fonts).toEqual({ heading: 'fraunces', body: 'inter' });
    expect([t.header, t.hero, t.cards, t.buttons, t.radius, t.density]).toEqual(['centered', 'split', 'elevated', 'rounded', 'soft', 'comfortable']);
    expect(t.warnings).toEqual([]);
  });

  it('fills missing keys from the defaults and ignores invalid values with a warning', () => {
    const t = resolveTheme({ header: 'sideways', colors: { primary: 'red', accent: '#123456' }, fonts: { heading: 'comic-sans' } })!;
    expect(t.header).toBe(DEFAULT_THEME.header);
    expect(t.light.primary).toBe(DEFAULT_THEME.light.primary);
    expect(t.light.accent).toBe('#123456');
    expect(t.fonts.heading).toBeNull();
    expect(t.warnings.join('\n')).toMatch(/header/);
    expect(t.warnings.join('\n')).toMatch(/colors\.primary/);
    expect(t.warnings.join('\n')).toMatch(/comic-sans/);
  });

  it('nudges failing contrast pairs to AA (text, muted and the primary colour move) and warns', () => {
    const t = resolveTheme({ colors: { background: '#ffffff', surface: '#ffffff', text: '#bbbbbb', muted: '#cccccc', primary: '#ffcc00', on_primary: '#ffffff' } })!;
    expect(contrastRatio(t.light.text, t.light.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.light.text, t.light.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.light.muted, t.light.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.light.on_primary, t.light.primary)).toBeGreaterThanOrEqual(4.5);
    expect(t.light.on_primary).toBe('#ffffff');
    expect(t.warnings.length).toBe(3);
    expect(t.warnings[0]).toMatch(/colors: text on background .*:1/);
  });

  it('every sample theme passes unchanged', () => {
    const samples = resolve(__dirname, '..', '..', '..', '..', 'samples');
    if (!existsSync(samples)) return;
    for (const name of ['ember-and-oak', 'wayfarer-journal', 'harbor-table', 'relay', 'northlight-studio', 'halcyon-hart', 'volta', 'loomwork-site']) {
      const pack = JSON.parse(readFileSync(resolve(samples, name, 'content', 'pack.json'), 'utf8'));
      const t = resolveTheme(pack.site.theme)!;
      expect(t, name).not.toBeNull();
      expect(t.warnings, name).toEqual([]);
    }
  });
});

describe('link colour', () => {
  // Links sit on the page background and on surfaces (an inline header, cards): Volta's orange passed on white
  // but measured 4.26:1 on its #F3F4F6 header
  it('meets AA on the background and on the surface, for every sample theme in both schemes', () => {
    const samples = resolve(__dirname, '..', '..', '..', '..', 'samples');
    if (!existsSync(samples)) return;
    for (const name of ['ember-and-oak', 'wayfarer-journal', 'harbor-table', 'relay', 'northlight-studio', 'halcyon-hart', 'volta', 'loomwork-site']) {
      const t = resolveTheme(JSON.parse(readFileSync(resolve(samples, name, 'content', 'pack.json'), 'utf8')).site.theme)!;
      for (const scheme of ['light', 'dark'] as const) {
        const k = themeTokens(t[scheme]);
        expect(contrastRatio(k['--lw-link'], k['--lw-bg']), `${name} ${scheme} on background`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(k['--lw-link'], k['--lw-surface']), `${name} ${scheme} on surface`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('colour maths', () => {
  it('matches WCAG ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it('mixes in sRGB', () => {
    expect(mixColors('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixColors('#102030', '#102030', 0.3)).toBe('#102030');
  });

  it('nudges lightness only as far as needed', () => {
    const c = nudgeForContrast('#777777', '#ffffff');
    expect(contrastRatio(c, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c, '#ffffff')).toBeLessThan(4.7);
    expect(nudgeForContrast('#000000', '#ffffff')).toBe('#000000');
  });
});

describe('themeTokens', () => {
  it('emits the palette and derived tokens', () => {
    const t = resolveTheme(ember)!;
    const tokens = themeTokens(t.light);
    expect(tokens['--lw-bg']).toBe('#f6efe6');
    expect(tokens['--lw-surface']).toBe('#fffdf9');
    expect(tokens['--lw-text']).toBe('#2b1a12');
    expect(tokens['--lw-muted']).toBe('#6b5a4e');
    expect(tokens['--lw-primary']).toBe('#b8501c');
    expect(tokens['--lw-on-primary']).toBe('#ffffff');
    expect(tokens['--lw-accent']).toBe('#5e7b5a');
    expect(tokens['--lw-border']).toBe('#e4d8ca');
    for (const k of ['--lw-danger', '--lw-primary-hover', '--lw-primary-soft', '--lw-surface-2', '--lw-focus', '--lw-link', '--lw-on-accent']) expect(tokens[k]).toMatch(/^#[0-9a-f]{6}$/);
    // Hover stays readable under the button label; links and the focus ring stay visible on the page
    expect(contrastRatio(tokens['--lw-on-primary'], tokens['--lw-primary-hover'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens['--lw-link'], tokens['--lw-bg'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens['--lw-focus'], tokens['--lw-bg'])).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(tokens['--lw-on-accent'], t.light.accent)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('themeAttributes', () => {
  it('selects the variants on <html>', () => {
    expect(themeAttributes(resolveTheme(ember))).toEqual({
      'data-lw-theme': '',
      'data-theme-mode': 'light',
      'data-theme-header': 'centered',
      'data-theme-hero': 'split',
      'data-theme-cards': 'elevated',
      'data-theme-buttons': 'rounded',
      'data-theme-radius': 'soft',
      'data-theme-density': 'comfortable',
    });
    expect(themeAttributes(null)).toEqual({});
  });
});

describe('themeCss', () => {
  it('is empty without a theme', () => {
    expect(themeCss(null)).toBe('');
  });

  it('light mode: light tokens by default, dark only when the visitor picks it', () => {
    const css = themeCss(resolveTheme(ember));
    expect(css).toContain('html:root{');
    expect(css).toContain('--lw-bg:#f6efe6');
    expect(css).toContain('color-scheme:light');
    expect(css).toContain('html:root[data-scheme="dark"]{');
    expect(css).not.toContain('prefers-color-scheme');
    expect(css).not.toMatch(/</);
  });

  it('dark mode: dark tokens by default', () => {
    const css = themeCss(resolveTheme({ ...ember, mode: 'dark' }));
    expect(css).toMatch(/html:root\{[^}]*--lw-bg:#1a120d/);
    expect(css).toContain('html:root[data-scheme="light"]{');
  });

  it('auto mode follows the device unless the visitor chose', () => {
    const css = themeCss(resolveTheme({ ...ember, mode: 'auto' }), { schemeAttribute: 'data-theme' });
    expect(css).toContain('@media (prefers-color-scheme: dark){html:root:not([data-theme="light"]){');
    expect(css).toContain('html:root[data-theme="dark"]{');
  });

  it('declares only the two families in use, latin, swap', () => {
    const css = themeCss(resolveTheme(ember), { fontBase: '/fonts' });
    expect(css).toContain("font-family:'Fraunces'");
    expect(css).toContain("font-family:'Inter'");
    expect(css).not.toContain('Syne');
    expect(css).toContain('url(/fonts/fraunces-latin-700-normal.woff2) format("woff2")');
    expect(css).toContain('font-display:swap');
    expect(css).toMatch(/--lw-font-heading:'Fraunces',/);
    expect(css).toMatch(/--lw-font-body:'Inter',/);
  });

  it('carries the radius and density scales', () => {
    const css = themeCss(resolveTheme({ radius: 'none', density: 'spacious' }));
    expect(css).toContain('--lw-radius:0px');
    expect(css).toContain('--lw-density:1.3');
    expect(css).not.toContain('--lw-font-heading');
  });

  it('gives always-dark sections the dark palette, and single-weight display faces no faux bold', () => {
    const t = resolveTheme({ ...ember, fonts: { heading: 'bebas-neue', body: 'dm-sans' } })!;
    const scale = themeScale(t);
    expect(scale['--lw-ink']).toBe('#1a120d');
    expect(scale['--lw-paper']).toBe('#f6efe6');
    expect(scale['--lw-glow']).toBe('#e07a45');
    expect(scale['--lw-heading-weight']).toBe('400');
    expect(scale['--lw-heading-tracking']).toBe('0.02em');
    expect(themeScale(resolveTheme(ember)!)['--lw-heading-weight']).toBe('700');
  });
});

describe('fonts', () => {
  it('loads 400/600/700 where they exist', () => {
    const faces = themeFontFaces(resolveTheme({ fonts: { heading: 'bebas-neue', body: 'dm-sans' } }));
    expect(faces.map((f) => `${f.family} ${f.weight}`)).toEqual(['Bebas Neue 400', 'DM Sans 400', 'DM Sans 600', 'DM Sans 700']);
  });

  it('dedupes a family used for both roles', () => {
    expect(themeFontFaces(resolveTheme({ fonts: { heading: 'inter', body: 'inter' } })).length).toBe(3);
  });

  it('preloads the primary files: body regular and the heading weight', () => {
    expect(themePreloads(resolveTheme(ember), '/fonts')).toEqual(['/fonts/fraunces-latin-700-normal.woff2', '/fonts/inter-latin-400-normal.woff2']);
    expect(themePreloads(null)).toEqual([]);
  });

  it('lists every file the copy script vendors', () => {
    expect(FONT_FILES).toContain(fontFile('syne', 700));
    expect(FONT_FILES).toContain(fontFile('anton', 400));
    expect(FONT_FILES).not.toContain(fontFile('anton', 700));
    expect(FONT_FILES.length).toBe(16 * 3 - 6);
  });

  it('every file ships in an installed @fontsource dependency (scripts/fonts.mjs copies them)', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '..', '..', 'package.json'), 'utf8'));
    for (const file of FONT_FILES) {
      const font = file.replace(/-latin-\d+-normal\.woff2$/, '');
      expect(pkg.dependencies[`@fontsource/${font}`], font).toBeTruthy();
      expect(existsSync(resolve(__dirname, '..', '..', 'node_modules', '@fontsource', font, 'files', file)), file).toBe(true);
    }
  });
});

describe('themeColors (theme-color meta and manifest)', () => {
  it('follows the mode', () => {
    expect(themeColors(resolveTheme(ember))).toEqual([{ content: '#f6efe6' }]);
    expect(themeColors(resolveTheme({ ...ember, mode: 'dark' }))).toEqual([{ content: '#1a120d' }]);
    expect(themeColors(resolveTheme({ ...ember, mode: 'auto' }))).toEqual([
      { media: '(prefers-color-scheme: light)', content: '#f6efe6' },
      { media: '(prefers-color-scheme: dark)', content: '#1a120d' },
    ]);
    expect(themeColors(null)).toEqual([]);
  });
});

describe('themeManifest', () => {
  it('takes the colours of the default scheme', () => {
    expect(themeManifest(resolveTheme({ ...ember, mode: 'dark' }), { name: 'Ember & Oak', icon: '/favicon.svg' })).toMatchObject({
      name: 'Ember & Oak',
      background_color: '#1a120d',
      theme_color: '#1a120d',
      icons: [{ src: '/favicon.svg', sizes: 'any' }],
    });
    expect(themeManifest(null, { name: 'Site' })).toMatchObject({ background_color: '#ffffff', icons: [] });
  });
});

describe('warnThemeInDevelopment', () => {
  it('logs each warning once, only in development', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = resolveTheme({ colors: { text: '#eeeeee' } })!;
    warnThemeInDevelopment(t, false);
    expect(warn).not.toHaveBeenCalled();
    warnThemeInDevelopment(t, true);
    warnThemeInDevelopment(t, true);
    expect(t.warnings.length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(t.warnings.length);
    warn.mockRestore();
  });
});

describe('shared core', () => {
  // theme.ts is identical in all four JavaScript starters and the website (like lightbox.ts).
  const here = readFileSync(resolve(__dirname, '..', '..', 'src', 'lib', 'loomwork', 'theme.ts'), 'utf8');
  for (const path of [
    ['astro', 'src', 'lib', 'loomwork', 'theme.ts'],
    ['nuxt', 'shared', 'loomwork', 'theme.ts'],
    ['sveltekit', 'src', 'lib', 'loomwork', 'theme.ts'],
    ['..', 'website', 'src', 'lib', 'loomwork', 'theme.ts'],
  ]) {
    const other = resolve(__dirname, '..', '..', '..', ...path);
    it.skipIf(!existsSync(other))(`matches ${path.join('/')}`, () => {
      expect(readFileSync(other, 'utf8')).toBe(here);
    });
  }
});
