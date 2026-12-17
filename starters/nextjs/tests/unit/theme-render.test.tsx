/**
 * Site themes in the rendered page (spec 060): the root layout puts the variant attributes on <html>, the theme
 * stylesheet and font preloads in the head, and the theme colours in the viewport; without a theme, nothing.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const state: { theme: unknown; fail: boolean } = { theme: null, fail: false };
vi.mock('@/lib/cms', () => ({
  isPreview: async () => false,
  getIndex: async () => {
    if (state.fail) throw new Error('API down');
    return { site: { theme: state.theme }, name: 'Ember & Oak', logo: null };
  },
  getPublishedIndex: async () => ({ site: { theme: state.theme }, name: 'Ember & Oak', logo: '/logo.png' }),
}));
vi.mock('@/components/Analytics', () => ({ Analytics: () => null }));
vi.mock('@/components/Lightbox', () => ({ Lightbox: () => null }));

const { default: RootLayout, generateViewport } = await import('@/app/[lang]/layout');
const { GET: manifest } = await import('@/app/manifest.webmanifest/route');

const ember = JSON.parse(readFileSync(resolve(__dirname, '..', '..', '..', '..', 'samples', 'ember-and-oak', 'content', 'pack.json'), 'utf8')).site.theme;

async function page(): Promise<string> {
  return renderToStaticMarkup(await RootLayout({ children: <main>Hi</main>, params: Promise.resolve({ lang: 'en' }) }));
}

describe('root layout with a theme', () => {
  beforeEach(() => {
    state.theme = ember;
    state.fail = false;
  });

  it('selects the variants on <html>', async () => {
    const html = await page();
    expect(html).toMatch(/<html lang="en" data-lw-theme="" data-theme-mode="light" data-theme-header="centered" data-theme-hero="split" data-theme-cards="elevated" data-theme-buttons="rounded" data-theme-radius="soft" data-theme-density="comfortable">/);
  });

  it('puts the tokens and the two font families in the head, and preloads them', async () => {
    const html = await page();
    expect(html).toContain('<style id="lw-theme">');
    expect(html).toContain('--lw-primary:#b8501c');
    expect(html).toContain("font-family:'Fraunces'");
    expect(html).toContain('<link rel="preload" href="/fonts/fraunces-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin=""/>');
    expect(html).toContain('<link rel="preload" href="/fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin=""/>');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"/>');
  });

  it('theme-color and color-scheme follow the mode', async () => {
    expect(await generateViewport()).toMatchObject({ viewportFit: 'cover', colorScheme: 'light', themeColor: [{ media: undefined, color: '#f6efe6' }] });
  });

  it('the manifest carries the theme colours', async () => {
    const body = await (await manifest()).json();
    expect(body).toMatchObject({ name: 'Ember & Oak', theme_color: '#f6efe6', background_color: '#f6efe6' });
  });
});

describe('root layout without a theme', () => {
  it('keeps the stylesheet look when the site has no theme or the API is down', async () => {
    for (const fail of [false, true]) {
      state.theme = null;
      state.fail = fail;
      const html = await page();
      expect(html).toContain('<html lang="en">');
      expect(html).not.toContain('lw-theme');
      expect(html).not.toContain('rel="preload"');
      expect((await generateViewport()).colorScheme).toBe('light dark');
    }
  });
});

describe('theme.css', () => {
  const css = readFileSync(resolve(__dirname, '..', '..', 'src', 'styles', 'theme.css'), 'utf8');
  it('has a rule for every variant the spec lists', () => {
    for (const [key, values] of Object.entries({
      header: ['centered', 'masthead', 'minimal'],
      hero: ['full-bleed', 'editorial', 'statement'],
      cards: ['flat', 'bordered', 'elevated', 'overlay'],
      buttons: ['square', 'outline'],
    })) {
      for (const v of values) expect(css, `${key}=${v}`).toContain(`[data-theme-${key}='${v}']`);
    }
  });

  it('never restyles the demo bar or the sample pill colours', () => {
    expect(css).not.toMatch(/\.demo-banner[^{]*\{[^}]*(background|color)\s*:/);
    expect(css).not.toMatch(/\.sample-badge[^{]*\{[^}]*(background|color)\s*:/);
  });

  it('is identical in the Astro starter', () => {
    const astro = resolve(__dirname, '..', '..', '..', 'astro', 'src', 'styles', 'theme.css');
    expect(readFileSync(astro, 'utf8')).toBe(css);
  });
});
