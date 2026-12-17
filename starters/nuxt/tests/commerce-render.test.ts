/**
 * Commerce pages (spec 057) rendered on the server: the shop markup inside ContentView, the header cart link (only
 * with the catalog flag, never just because the navigation links /shop) and the privacy page with a shop.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import BuiltinPage from '../app/components/BuiltinPage.vue';
import ContentView from '../app/components/ContentView.vue';
import SiteHeader from '../app/components/SiteHeader.vue';
import { cartShellHtml, productPageHtml, shopListHtml } from '../shared/loomwork/commerce-html';
import { applySiteChrome } from '../shared/loomwork/demo';
import { builtinView, publicSiteConfig } from '../shared/loomwork/site';
import type { Chrome, View } from '../shared/loomwork/types';
import { COOKBOOK, GIFT_CARD } from './fixtures/commerce';

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return (await renderToString(app)).replace(/<!--[\s\S]*?-->/g, '');
}

const nav = [{ href: '/', label: 'Home' }, { href: '/shop', label: 'Shop' }];
const chrome: Chrome = { siteName: 'Harbor Table', locale: 'en', defaultLocale: 'en', nav, footer: [], locales: [], blogHref: '/blog', preview: false, t: { skip: 'Skip', menu: 'Menu' } };
const seo = { title: 'Shop', description: null, canonical: null, robots: null, open_graph: null, twitter: null, json_ld: [], alternates: [] } as any;

describe('shop pages', () => {
  it('renders a product page with JSON-LD and the demo notice', async () => {
    const view: View = { kind: 'shop', shop: 'product', demo: true, seo, html: productPageHtml(GIFT_CARD as any, { url: 'https://harbor.example/shop/gift-card', demo: true }) };
    const html = await render(ContentView, { view, chrome });
    expect(html).toContain('class="container shop-view"');
    expect(html).toContain('data-shop="product"');
    expect(html).toContain('<h1>Gift card</h1>');
    expect(html).toContain('"price":"50.00"');
    expect(html).toContain('application/ld+json');
  });

  it('renders the listing and the cart shell', async () => {
    const list: View = { kind: 'shop', shop: 'list', demo: false, seo, html: shopListHtml({ products: [GIFT_CARD, COOKBOOK] as any, meta: { count: 2, previous_page: null, next_page: null }, page: 1, categories: [], category: null }) };
    const lh = await render(ContentView, { view: list, chrome });
    expect(lh).toContain('href="/shop/cookbook"');
    const cart: View = { kind: 'shop', shop: 'cart', demo: true, seo, html: cartShellHtml(true) };
    const ch = await render(ContentView, { view: cart, chrome });
    expect(ch).toContain('data-lw-cart');
    expect(ch).toContain('data-demo="true"');
  });
});

describe('header cart link', () => {
  it('shows the cart with a count badge when the CMS has a catalog', async () => {
    const html = await render(SiteHeader, { chrome: applySiteChrome({ ...chrome, commerce: true }, { demo: true }), currentPath: '/shop/cart' });
    expect(html).toContain('href="/shop/cart"');
    expect(html).toContain('data-lw-cart-count');
    expect(html).toContain('aria-current="page"');
  });

  it('has no cart link without the catalog flag, even when the navigation links /shop', async () => {
    const html = await render(SiteHeader, { chrome: applySiteChrome(chrome, { demo: false }), currentPath: '/' });
    expect(html).toContain('href="/shop"');
    expect(html).not.toContain('href="/shop/cart"');
    expect(html).not.toContain('data-lw-cart-count');
  });
});

describe('privacy page with a shop', () => {
  it('mentions the cart in local storage only when the catalog flag is set', async () => {
    const site = publicSiteConfig({});
    const view = builtinView({ page: 'privacy' }, chrome, { path: '/privacy', demo: false });
    const on = await render(BuiltinPage, { view, chrome: { ...chrome, commerce: true }, site, forms: {} });
    expect(on).toContain('local storage (strictly functional');
    expect(on).toContain('payment provider');
    const off = await render(BuiltinPage, { view, chrome, site, forms: {} });
    expect(off).not.toContain('local storage (strictly functional');
  });
});
