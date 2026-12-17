/**
 * Site themes in the rendered page (spec 060): Base.astro puts the variant attributes on <html>, the theme
 * stylesheet, font preloads and theme-color in the head; without a theme (or without the API), nothing.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ theme: null as unknown, fail: false }));
vi.mock('@/lib/cms', () => ({
  demo: false,
  siteUrl: 'https://site.example',
  getIndex: async () => {
    if (state.fail) throw new Error('API down');
    return { site: { theme: state.theme }, name: 'Wayfarer Journal', logo: null };
  },
}));

import Base from '../../src/layouts/Base.astro';
import { GET as manifest } from '../../src/pages/manifest.webmanifest';
import { siteChrome } from '@/lib/loomwork/site-pages';
import { fixture } from '../fixtures';

const samples = resolve(__dirname, '..', '..', '..', '..', 'samples');
const theme = (name: string) => JSON.parse(readFileSync(resolve(samples, name, 'content', 'pack.json'), 'utf8')).site.theme;

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const index = fixture('wayfarer-journal').index;
const render = () =>
  container.renderToString(Base, { props: { seo: { title: 'Home', meta: [], links: [], json_ld: [] }, chrome: siteChrome(index, '/', false) }, slots: { default: '<p>Hi</p>' } });

describe('Base.astro with a theme', () => {
  it('Wayfarer Journal: masthead, editorial hero, flat cards, square buttons, spacious; serif fonts preloaded', async () => {
    state.theme = theme('wayfarer-journal');
    state.fail = false;
    const html = await render();
    expect(html).toMatch(/<html lang="en" data-lw-theme data-theme-mode="light" data-theme-header="masthead" data-theme-hero="editorial" data-theme-cards="flat" data-theme-buttons="square" data-theme-radius="none" data-theme-density="spacious"/);
    expect(html).toContain('<meta name="color-scheme" content="light">');
    expect(html).toContain('<meta name="theme-color" content="#fbfaf7">');
    expect(html).toContain('<link rel="preload" href="/fonts/playfair-display-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>');
    expect(html).toContain('<link rel="preload" href="/fonts/source-serif-4-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>');
    expect(html).toContain('<style id="lw-theme">');
    expect(html).toContain("font-family:'Playfair Display'");
    expect(html).toContain('--lw-primary:#0f6e6e');
  });

  it('Volta: full-bleed hero, pill buttons, round corners', async () => {
    state.theme = theme('volta');
    const html = await render();
    expect(html).toContain('data-theme-hero="full-bleed"');
    expect(html).toContain('data-theme-buttons="pill"');
    expect(html).toContain('data-theme-radius="round"');
    expect(html).toContain("font-family:'Sora'");
  });

  it('the manifest carries the theme colours', async () => {
    state.theme = theme('volta');
    expect(await (await manifest()).json()).toMatchObject({ name: 'Wayfarer Journal', theme_color: '#ffffff' });
  });
});

describe('Base.astro without a theme', () => {
  it('keeps the stylesheet look', async () => {
    for (const fail of [false, true]) {
      state.theme = null;
      state.fail = fail;
      const html = await render();
      expect(html).toMatch(/<html lang="en">/);
      expect(html).not.toContain('lw-theme');
      expect(html).not.toContain('rel="preload"');
      expect(html).toContain('<meta name="color-scheme" content="light dark">');
    }
  });
});
