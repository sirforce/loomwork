/**
 * Notification banners in the rendered page (spec 061): Base.astro puts the stack under the demo bar and above the
 * header, loads /lw-banners.js only when the site has banners, and respects each banner's page scope.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ banners: undefined as unknown }));
vi.mock('@/lib/cms', () => ({
  demo: true,
  siteUrl: 'https://site.example',
  getIndex: async () => ({ site: { banners: state.banners }, name: 'Harbor Table', logo: null }),
}));

import Base from '../../src/layouts/Base.astro';
import { GET } from '../../src/pages/lw-banners.js';
import { siteChrome } from '@/lib/loomwork/site-pages';
import { BANNER_SCRIPT } from '@/lib/loomwork/banners';
import { fixture } from '../fixtures';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const index = fixture('harbor-table').index;
const render = (path: string, ix = index) =>
  container.renderToString(Base, { props: { seo: { title: 'x', meta: [], links: [], json_ld: [] }, chrome: siteChrome(ix, path, true) }, slots: { default: '<p>Hi</p>' } });

describe('Base.astro with banners (Harbor Table sample)', () => {
  it('shows the page-scoped banner on /reservations, under the demo bar and above the header', async () => {
    state.banners = index.site.banners;
    const html = await render('/reservations');
    const demo = html.indexOf('class="demo-bar"');
    // (dev builds add data-astro-source-* attributes to the stack element)
    const stack = html.indexOf('<div class="lw-banners" data-lw-banners="" tabindex="-1"');
    expect(html).toMatch(/<div class="lw-banners"[^>]*><section class="lw-banner lw-banner--info" role="region" aria-label="Notice: Closed Mondays"/);
    expect(demo).toBeGreaterThan(-1);
    expect(stack).toBeGreaterThan(demo);
    expect(html.indexOf('<header')).toBeGreaterThan(stack);
    expect(html).toContain('data-lw-banner-toggle=""');
    expect(html).toContain('<script src="/lw-banners.js"></script>');
  });

  it('leaves other pages alone but still loads the script', async () => {
    state.banners = index.site.banners;
    const html = await render('/menu');
    expect(html).not.toContain('class="lw-banners"');
    expect(html).toContain('<script src="/lw-banners.js"></script>');
  });

  it('loads no script when the site has no banners', async () => {
    state.banners = undefined;
    expect(await render('/reservations', { ...index, site: { ...index.site, banners: undefined } })).not.toContain('lw-banners');
  });

  it('serves the shared script', async () => {
    const res = GET();
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(await res.text()).toBe(BANNER_SCRIPT);
  });
});
