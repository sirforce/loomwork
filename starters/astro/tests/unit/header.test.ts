/** The responsive header rendered by Astro: one nav, a menu button wired to it, and the size estimate. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import SiteHeader from '../../src/components/SiteHeader.astro';
import type { Chrome } from '@/lib/loomwork/page-model';

const nine = ['About us', 'Brew guides', 'Coffee subscriptions', 'Our cafés', 'Shop coffee', 'Wholesale', 'Journal', 'Frequently asked questions', 'Contact us'].map((label, i) => ({ label, href: `/p${i}` }));
const chrome = (over: Partial<Chrome> = {}): Chrome => ({ name: 'Ember & Oak Coffee', logo: null, summary: null, homeHref: '/', nav: nine, collections: [], languages: [], locale: 'en', path: '/p1', ...over });

async function render(c: Chrome) {
  const container = await AstroContainer.create();
  return container.renderToString(SiteHeader, { props: { chrome: c } });
}

describe('site header', () => {
  it('renders one main nav, controlled by a closed menu button placed before it, and the cart after', async () => {
    const html = await render(chrome({ commerce: true }));
    expect(html.match(/<nav /g)).toHaveLength(1);
    expect(html).not.toContain('<details');
    expect(html).toMatch(/<button type="button" class="nav-toggle" data-lw-nav-toggle aria-expanded="false" aria-controls="site-menu"/);
    expect(html).toMatch(/<nav aria-label="Main" class="site-nav" id="site-menu" data-lw-nav-menu/);
    expect(html.indexOf('nav-toggle')).toBeLessThan(html.indexOf('id="site-menu"'));
    expect(html.indexOf('id="site-menu"')).toBeLessThan(html.indexOf('cart-link'));
    expect(html).toMatch(/href="\/p1" aria-current="page"/);
    expect(html).toMatch(/data-nav-fit="(2xl|3xl)"/);
  });

  it('a short menu fits one row on tablets; no button without links', async () => {
    expect(await render(chrome({ name: 'Relay', nav: nine.slice(0, 3) }))).toMatch(/data-nav-fit="(sm|md)"/);
    const none = await render(chrome({ nav: [] }));
    expect(none).not.toContain('nav-toggle');
    expect(none).not.toContain('<nav');
  });
});
