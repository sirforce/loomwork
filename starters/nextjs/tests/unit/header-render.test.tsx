/** The responsive header as rendered on the server: one nav, a menu button wired to it, and the size estimate. */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Header } from '@/components/Layout';

const nine = ['About us', 'Brew guides', 'Coffee subscriptions', 'Our cafés', 'Shop coffee', 'Wholesale', 'Journal', 'Frequently asked questions', 'Contact us'].map((label, i) => ({ label, href: `/p${i}` }));

describe('site header', () => {
  const html = renderToStaticMarkup(<Header name="Ember & Oak Coffee" logo={null} homeHref="/" nav={nine} currentPath="/p1" commerce />);

  it('renders one main nav, controlled by a closed menu button', () => {
    expect(html.match(/<nav /g)).toHaveLength(1);
    expect(html).toContain('<nav aria-label="Main" class="site-nav" id="site-menu" data-lw-nav-menu="">');
    expect(html).toMatch(/<button type="button" class="nav-toggle" data-lw-nav-toggle="" aria-expanded="false" aria-controls="site-menu">/);
    expect(html).not.toContain('<details');
  });

  it('puts the menu button before the links and the cart after them (focus order matches the layout)', () => {
    expect(html.indexOf('nav-toggle')).toBeLessThan(html.indexOf('site-menu"'));
    expect(html.indexOf('id="site-menu"')).toBeLessThan(html.indexOf('cart-link'));
  });

  it('marks the current page and estimates a wide layout for nine links and a cart', () => {
    expect(html).toContain('<a aria-current="page" href="/p1">Brew guides</a>');
    expect(html).toMatch(/data-nav-fit="(2xl|3xl)"/);
  });

  it('a short menu fits one row on tablets', () => {
    const short = renderToStaticMarkup(<Header name="Relay" logo={null} homeHref="/" nav={nine.slice(0, 3)} currentPath="/" />);
    expect(short).toMatch(/data-nav-fit="(sm|md)"/);
  });

  it('no menu button without links', () => {
    const none = renderToStaticMarkup(<Header name="Solo" logo={null} homeHref="/" nav={[]} currentPath="/" />);
    expect(none).not.toContain('nav-toggle');
    expect(none).not.toContain('<nav');
  });
});
