/**
 * Every page names an icon: without one, browsers request /favicon.ico, which 404s (a Lighthouse console error).
 * The site's logo when the CMS has one, else the starter's default /favicon.svg.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import Base from '../../src/layouts/Base.astro';
import type { Chrome } from '@/lib/loomwork/page-model';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const chrome = (logo: string | null): Chrome => ({
  name: 'Site', logo, summary: null, homeHref: '/', nav: [], collections: [], languages: [], locale: 'en', path: '/',
});
const seo = { title: 'Site', description: null } as never;
const render = (logo: string | null) => container.renderToString(Base, { props: { seo, chrome: chrome(logo) } });

describe('favicon', () => {
  it('uses the site logo as the icon when there is one', async () => {
    expect(await render('https://media.test/logo.png')).toMatch(/<link rel="icon" href="https:\/\/media\.test\/logo\.png"/);
  });

  it('falls back to the bundled /favicon.svg', async () => {
    expect(await render(null)).toMatch(/<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml"/);
    expect(existsSync(resolve(__dirname, '../../public/favicon.svg'))).toBe(true);
  });
});

describe('/favicon.ico', () => {
  it('is an on-demand route that redirects to the icon the pages name', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(resolve(__dirname, '../../src/pages/favicon.ico.ts'), 'utf8');
    expect(source).toContain('export const prerender = false');
    expect(source).toContain("faviconTarget(logo, '/favicon.svg')");
  });
});
