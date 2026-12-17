import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  THEME_FONTS,
  FONT_INFO,
  STARTER_THEME,
  THEME_PRESETS,
  fromStored,
  toStored,
  validateTheme,
  mergeThemeIntoSite,
  themeErrorsFromResponse,
  applyPreset,
  type ThemeForm,
} from '@/lib/theme/model';
import { siteSettingsSchema, THEME_FONTS as API_FONTS } from '../../../../api/src/modules/seo/seo.schemas';

const root = path.resolve(__dirname, '../../../..');

describe('theme fonts', () => {
  it('mirrors the API list exactly', () => {
    expect([...THEME_FONTS]).toEqual([...API_FONTS]);
  });

  it('describes every font with a label, a CSS stack and its character', () => {
    for (const key of THEME_FONTS) {
      const info = FONT_INFO[key];
      expect(info.label.length).toBeGreaterThan(1);
      expect(info.stack).toMatch(/(serif|sans-serif|monospace)\s*$/);
      expect(info.description.length).toBeGreaterThan(10);
    }
  });
});

describe('presets', () => {
  const demos: Record<string, string> = {
    'ember-and-oak': 'Warm & earthy',
    'wayfarer-journal': 'Editorial',
    'harbor-table': 'Fine dining',
    relay: 'Bright product',
    'northlight-studio': 'Bold minimal',
    'halcyon-hart': 'Nightlife',
    volta: 'Product launch',
  };

  it('are the seven demo themes, labelled by mood, identical to the sample packs', () => {
    expect(THEME_PRESETS.map((p) => p.id)).toEqual(Object.keys(demos));
    for (const preset of THEME_PRESETS) {
      expect(preset.label).toBe(demos[preset.id]);
      const pack = JSON.parse(readFileSync(path.join(root, 'samples', preset.id, 'content', 'pack.json'), 'utf8'));
      const site = pack.site ?? pack.settings?.site;
      expect(preset.theme).toEqual(site.theme);
    }
  });

  it('fill every field of the form', () => {
    const form = applyPreset(THEME_PRESETS[1]);
    expect(form.fonts).toEqual({ heading: 'playfair-display', body: 'source-serif-4' });
    expect(form.header).toBe('masthead');
    expect(form.colors.primary).toBe('#0F6E6E');
    expect(form.dark.primary).toBe('#4FB3B3');
    expect(validateTheme(form)).toEqual({});
  });
});

describe('form state', () => {
  it('starts from the starter defaults when nothing is stored', () => {
    // The starters' unthemed look (DEFAULT_THEME in starters' theme.ts): pill buttons, soft radius, split hero
    expect(STARTER_THEME).toMatchObject({ mode: 'auto', radius: 'soft', header: 'inline', hero: 'split', cards: 'bordered', buttons: 'pill', density: 'comfortable' });
    expect(fromStored(null)).toEqual(STARTER_THEME);
    expect(fromStored(undefined)).toEqual(STARTER_THEME);
  });

  it('keeps stored values and fills the gaps from the starter defaults', () => {
    const form = fromStored({ mode: 'dark', colors: { primary: '#123456' }, fonts: { heading: 'anton' } });
    expect(form.mode).toBe('dark');
    expect(form.colors.primary).toBe('#123456');
    expect(form.colors.text).toBe(STARTER_THEME.colors.text);
    expect(form.dark).toEqual(STARTER_THEME.dark);
    expect(form.fonts).toEqual({ heading: 'anton', body: STARTER_THEME.fonts.body });
    expect(form.radius).toBe(STARTER_THEME.radius);
  });

  it('writes every key, and colours in upper case', () => {
    const form: ThemeForm = { ...STARTER_THEME, colors: { ...STARTER_THEME.colors, primary: '#abcdef' } };
    const stored = toStored(form);
    expect(stored.colors!.primary).toBe('#ABCDEF');
    expect(Object.keys(stored).sort()).toEqual(['buttons', 'cards', 'colors', 'dark', 'density', 'fonts', 'header', 'hero', 'mode', 'radius']);
  });
});

describe('validation mirrors the API', () => {
  const cases: Array<[string, unknown]> = [
    ['starter defaults', STARTER_THEME],
    ['a preset', THEME_PRESETS[3].theme],
    ['short hex', { ...STARTER_THEME, colors: { ...STARTER_THEME.colors, text: '#fff' } }],
    ['named colour', { ...STARTER_THEME, dark: { ...STARTER_THEME.dark, primary: 'red' } }],
    ['hex without #', { ...STARTER_THEME, colors: { ...STARTER_THEME.colors, border: 'E3E5EA' } }],
    ['unknown font', { ...STARTER_THEME, fonts: { heading: 'comic-sans', body: 'inter' } }],
    ['unknown mode', { ...STARTER_THEME, mode: 'sepia' }],
    ['unknown radius', { ...STARTER_THEME, radius: 'huge' }],
    ['unknown header', { ...STARTER_THEME, header: 'sidebar' }],
    ['unknown hero', { ...STARTER_THEME, hero: 'carousel' }],
    ['unknown cards', { ...STARTER_THEME, cards: 'glass' }],
    ['unknown buttons', { ...STARTER_THEME, buttons: 'ghost' }],
    ['unknown density', { ...STARTER_THEME, density: 'cosy' }],
  ];

  for (const [name, theme] of cases) {
    it(name, () => {
      const api = siteSettingsSchema.safeParse({ theme }).success;
      const ours = Object.keys(validateTheme(theme as ThemeForm)).length === 0;
      expect(ours).toBe(api);
    });
  }

  it('names the field that is wrong', () => {
    const errors = validateTheme({ ...STARTER_THEME, colors: { ...STARTER_THEME.colors, text: '#fff' }, fonts: { heading: 'x' as never, body: 'inter' } });
    expect(errors['colors.text']).toMatch(/#RRGGBB/);
    expect(errors['fonts.heading']).toBeTruthy();
  });
});

describe('saving', () => {
  it('merges the theme into the current site settings, keeping every other key', () => {
    const site = { name: 'Volta', base_url: 'https://volta.example', navigation: { main: [{ label: 'Home', path: '/' }] }, theme: { mode: 'light' } };
    const merged = mergeThemeIntoSite(site, STARTER_THEME);
    expect(merged.name).toBe('Volta');
    expect(merged.base_url).toBe('https://volta.example');
    expect(merged.navigation).toEqual(site.navigation);
    expect(merged.theme).toEqual(toStored(STARTER_THEME));
    // the input is not mutated
    expect(site.theme).toEqual({ mode: 'light' });
  });

  it('reads 422 field errors from the API, dotted or top-level', () => {
    expect(themeErrorsFromResponse({ details: { errors: { 'theme.colors.text': ['A #RRGGBB colour'] } } })).toEqual({ fields: { 'colors.text': 'A #RRGGBB colour' }, general: [] });
    expect(themeErrorsFromResponse({ details: { errors: { theme: ['Invalid enum value'], name: ['Too long'] } } })).toEqual({
      fields: {},
      general: ['Invalid enum value', 'name: Too long'],
    });
    expect(themeErrorsFromResponse({ message: 'Validation failed' })).toEqual({ fields: {}, general: ['Validation failed'] });
  });
});
