/**
 * The site theme in the rendered page (spec 060): Base.astro puts the variant attributes on <html> and the theme
 * stylesheet, font preloads, theme-color, color-scheme, the manifest link and the toggle's first scheme in the head.
 * With no theme in the CMS, or no CMS, the Loomwork brand theme.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ theme: null as unknown, fail: false }));
vi.mock('../../src/lib/cms', () => ({
  getSiteSettings: async () => {
    if (state.fail) throw new Error('CMS down');
    return { name: 'Loomwork', theme: state.theme };
  },
}));

import Base from '../../src/layouts/Base.astro';
import { GET as manifest } from '../../src/pages/manifest.webmanifest';

const samples = resolve(__dirname, '..', '..', '..', 'samples');
const theme = (name: string) => JSON.parse(readFileSync(resolve(samples, name, 'content', 'pack.json'), 'utf8')).site.theme;

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const render = () =>
  container.renderToString(Base, { props: { title: 'Docs', description: 'The guide' }, slots: { default: '<p>Hi</p>' }, request: new Request('https://www.loomwork.link/docs/') });

const BRAND_HTML = '<html lang="en" data-lw-theme data-theme-mode="auto" data-theme-header="inline" data-theme-hero="split" data-theme-cards="elevated" data-theme-buttons="rounded" data-theme-radius="soft" data-theme-density="comfortable">';

describe('Base.astro with the brand theme (none in the CMS, or the CMS down)', () => {
  for (const [label, fail, value] of [['no theme', false, null], ['CMS down', true, null], ['invalid theme', false, 'x']] as const) {
    it(label, async () => {
      state.fail = fail;
      state.theme = value;
      const html = await render();
      expect(html).toContain(BRAND_HTML);
      expect(html).toContain('<style id="lw-theme">');
      expect(html).toContain('--lw-bg:#f6f4ef');
      expect(html).toContain('html:root[data-theme="dark"]{');
      expect(html).toContain('<link rel="preload" href="/fonts/space-grotesk-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>');
      expect(html).toContain('<link rel="preload" href="/fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>');
      expect(html).toContain('<meta name="color-scheme" content="light dark">');
      expect(html).toContain('<meta name="theme-color" content="#f6f4ef" media="(prefers-color-scheme: light)">');
      expect(html).toContain('<meta name="theme-color" content="#14162b" media="(prefers-color-scheme: dark)">');
      expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest">');
      expect(html).toContain("matchMedia('(prefers-color-scheme: dark)')");
      // Fonts come from /fonts only (no @fontsource stylesheet as well)
      expect(html).not.toMatch(/@fontsource|files\/space-grotesk/);
      expect(html).toContain('Fonts: Space Grotesk and Inter, SIL Open Font License.');
    });
  }
});

describe('Base.astro with a theme from the CMS', () => {
  it('Wayfarer Journal: masthead, editorial, flat, square, spacious; serif fonts; light by default', async () => {
    state.fail = false;
    state.theme = theme('wayfarer-journal');
    const html = await render();
    expect(html).toMatch(/<html lang="en" data-lw-theme data-theme-mode="light" data-theme-header="masthead" data-theme-hero="editorial" data-theme-cards="flat" data-theme-buttons="square" data-theme-radius="none" data-theme-density="spacious">/);
    expect(html).toContain('<meta name="theme-color" content="#fbfaf7">');
    expect(html).toContain('<link rel="preload" href="/fonts/playfair-display-latin-700-normal.woff2"');
    expect(html).toContain("font-family:'Source Serif 4'");
    expect(html).toContain('Fonts: Playfair Display and Source Serif 4, SIL Open Font License.');
    expect(html).toContain('if (t !== \'light\' && t !== \'dark\') t = "light";');
  });

  it('Harbor Table: dark by default, the toggle can still pick light', async () => {
    state.theme = theme('harbor-table');
    const html = await render();
    expect(html).toContain('data-theme-mode="dark"');
    expect(html).toContain('<meta name="color-scheme" content="dark light">');
    expect(html).toContain('html:root[data-theme="light"]{');
    expect(html).toContain('t = "dark";');
  });

  it('the manifest carries the theme colours', async () => {
    state.theme = theme('harbor-table');
    const body = await (await manifest({} as never)).json();
    expect(body).toMatchObject({ name: 'Loomwork', display: 'browser', background_color: theme('harbor-table').dark.background.toLowerCase() });
    state.fail = true;
    expect(await (await manifest({} as never)).json()).toMatchObject({ background_color: '#f6f4ef' });
  });
});
