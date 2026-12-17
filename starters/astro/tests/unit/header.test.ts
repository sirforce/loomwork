/** The responsive header rendered by Astro: one nav, a menu button wired to it, and the size estimate. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

describe('menu without JavaScript', () => {
  it('links stand in for the button: one to the header (opens the menu as the :target), one to the menu (closes it), before the button', async () => {
    const html = await render(chrome());
    expect(html).toMatch(/<a class="nav-toggle" href="#site-header" data-lw-nav-fallback="open"[^>]*>\s*<span class="nav-toggle__icon" aria-hidden="true"[^>]*><\/span>\s*<span class="nav-toggle__label"[^>]*>Menu<\/span>\s*<\/a>/);
    expect(html).toMatch(/<a class="nav-toggle" href="#site-menu" data-lw-nav-fallback="close" aria-label="Close menu"[^>]*>/);
    expect(html.indexOf('data-lw-nav-fallback="close"')).toBeLessThan(html.indexOf('data-lw-nav-toggle'));
    expect(html).toMatch(/<header class="site-header" id="site-header" data-lw-nav/);
  });

  const css = readFileSync(resolve(__dirname, '..', '..', 'src', 'styles', 'globals.css'), 'utf8');
  const theme = readFileSync(resolve(__dirname, '..', '..', 'src', 'styles', 'theme.css'), 'utf8');
  it('CSS shows the links until the script marks the header, and opens the panel for :target', () => {
    expect(css).toMatch(/\.site-header:not\(\[data-nav-enhanced\]\) \[data-lw-nav-toggle\],\s*\.site-header\[data-nav-enhanced\] \.nav-toggle\[data-lw-nav-fallback\],\s*\.nav-toggle\[data-lw-nav-fallback='close'\] \{\s*display: none;/);
    expect(css).toContain(".site-header:not([data-nav-enhanced]):target .nav-toggle[data-lw-nav-fallback='close'] {\n  display: var(--nav-toggle-display);");
    expect(css).toContain('.site-header:is(:where(:not([data-nav-enhanced]):target), [data-nav-open]) .site-nav {');
    for (const sheet of [css, theme]) expect(sheet).not.toMatch(/\.site-header\[data-nav-open\]/);
  });
});

