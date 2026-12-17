/** The responsive header as rendered on the server: one nav, a menu button wired to it, and the size estimate. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

  it('without JavaScript, links stand in for the button: one to the header (opens the menu as the :target), one to the menu (closes it)', () => {
    expect(html).toContain('<a class="nav-toggle" href="#site-header" data-lw-nav-fallback="open"><span class="nav-toggle__icon" aria-hidden="true"></span><span class="nav-toggle__label">Menu</span></a>');
    expect(html).toContain('<a class="nav-toggle" href="#site-menu" data-lw-nav-fallback="close" aria-label="Close menu"><span class="nav-toggle__icon" aria-hidden="true"></span><span class="nav-toggle__label">Menu</span></a>');
    expect(html.indexOf('data-lw-nav-fallback="close"')).toBeLessThan(html.indexOf('data-lw-nav-toggle'));
    expect(html).toContain('<header class="site-header" id="site-header" data-lw-nav=""');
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

describe('menu CSS without JavaScript', () => {
  const css = readFileSync(resolve(__dirname, '..', '..', 'src', 'styles', 'globals.css'), 'utf8');
  const theme = readFileSync(resolve(__dirname, '..', '..', 'src', 'styles', 'theme.css'), 'utf8');
  const OPEN = ':is(:where(:not([data-nav-enhanced]):target), [data-nav-open])';

  it('shows the links until the script marks the header, then only the button', () => {
    expect(css).toMatch(/\.site-header:not\(\[data-nav-enhanced\]\) \[data-lw-nav-toggle\],\s*\.site-header\[data-nav-enhanced\] \.nav-toggle\[data-lw-nav-fallback\],\s*\.nav-toggle\[data-lw-nav-fallback='close'\] \{\s*display: none;/);
    expect(css).toContain(".site-header:not([data-nav-enhanced]):target .nav-toggle[data-lw-nav-fallback='close'] {\n  display: var(--nav-toggle-display);");
  });

  it('opens the menu panel for :target exactly as for the button', () => {
    for (const sheet of [css, theme]) expect(sheet).not.toMatch(/\.site-header\[data-nav-open\]/);
    expect(css).toContain(`.site-header${OPEN} .site-nav {`);
  });

  it('the close link shows the cross, like the open button', () => {
    expect(css).toContain(".nav-toggle:is([aria-expanded='true'], [data-lw-nav-fallback='close']) .nav-toggle__icon {");
  });
});
