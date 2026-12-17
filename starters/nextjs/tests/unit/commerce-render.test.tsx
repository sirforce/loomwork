/**
 * Commerce pages (spec 057) rendered on the server: the shop view inside the site chrome, the header cart link,
 * and the cart shell with the demo flag for the browser controller.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SiteShell } from '@/components/PageRenderer';
import { ShopView } from '@/components/Shop';
import { cartShellHtml, productPageHtml } from '@/lib/loomwork/commerce-html';
import { siteChrome, siteSeo } from '@/lib/loomwork/site-pages';
import { fixture } from '../fixtures';

const product = {
  id: 1,
  slug: 'gift-card',
  title: 'Gift card',
  summary: 'For a dinner.',
  images: [],
  category: null,
  price_range: { min: 5000, max: 10000, currency: 'USD' },
  variants: [
    { sku: 'GC-50', title: '$50', options: { amount: '$50' }, price: 5000, compare_at_price: null, currency: 'USD', in_stock: true, image: null },
    { sku: 'GC-100', title: '$100', options: { amount: '$100' }, price: 10000, compare_at_price: null, currency: 'USD', in_stock: true, image: null },
  ],
};

describe('shop pages', () => {
  const index = { ...fixture('harbor-table').index, commerce: true };

  it('renders a product inside the chrome, with Shop and the cart link in the header', () => {
    const html = renderToStaticMarkup(
      <SiteShell chrome={siteChrome(index, '/shop/gift-card', true)} seo={siteSeo(index, { title: 'Gift card', path: '/shop/gift-card', demo: true })}>
        <ShopView kind="product" html={productPageHtml(product, { url: 'https://harbor.example/shop/gift-card', demo: true })} />
      </SiteShell>
    );
    expect(html).toContain('href="/shop"');
    expect(html).toContain('href="/shop/cart"');
    expect(html).toContain('data-lw-cart-count');
    expect(html).toContain('<h1>Gift card</h1>');
    expect(html).toContain('"price":"50.00"');
    expect(html).toContain('is a fictional business. Nothing here is real or for sale.');
  });

  it('has no cart link without a catalog, even when the navigation links /shop', () => {
    const ember = fixture('ember-and-oak').index;
    const shopNav = renderToStaticMarkup(
      <SiteShell chrome={{ ...siteChrome(ember, '/', false), nav: [{ href: '/shop', label: 'Shop coffee' }] }}>
        <p>x</p>
      </SiteShell>
    );
    expect(shopNav).not.toContain('href="/shop/cart"');
    const plain = fixture('harbor-table').index;
    const html = renderToStaticMarkup(
      <SiteShell chrome={siteChrome(plain, '/', false)}>
        <p>x</p>
      </SiteShell>
    );
    expect(html).not.toContain('href="/shop/cart"');
  });

  it('marks the cart shell for demo sites', () => {
    expect(cartShellHtml(true)).toContain('data-demo="true"');
    expect(cartShellHtml(true)).toContain('Loading your cart');
  });
});
