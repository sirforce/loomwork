/**
 * 04 · Shopping: a product in Ember & Oak's catalog (fields, images, variants with SKUs, prices and stock), the
 * commerce settings (hosted checkout, test-only server), then on the site: pick a variant, add to cart, the cart.
 * Nothing is saved in the Admin; the cart lives in the browser. No payment is attempted: this local stack has no
 * payment provider enabled, so the cart ends at its "checkout not available" notice.
 */
import { ADMIN_URL, SITE } from '../lib/config.mjs';
import { useTenant } from '../lib/session.mjs';

export const video = {
  id: '04',
  dir: '04-shopping',
  slug: 'shopping',
  kicker: 'Shopping',
  title: 'A catalog, a cart and hosted checkout',
  subtitle: 'Products with variants, SKUs and stock in the CMS; variant pickers and a cart on the site; payment on the provider’s page.',
};

export async function record({ rec, page, api }) {
  await useTenant(api, 'ember-and-oak');
  await rec.goto(`${ADMIN_URL}/content/collections/products`);
  await rec.start();
  await rec.caption('The catalog — products are a collection: typed fields, editable like any content');
  const h1 = rec.highlight('Catalog');
  await rec.hover(page.getByText('Winter Hearth Blend').first(), 700);
  await rec.click(page.getByText('Foundry Street Espresso').first(), { after: 0 });
  await rec.offCamera(async () => {
    await page.getByText('Variants').first().waitFor();
    await page.waitForLoadState('networkidle').catch(() => {});
  });
  await rec.caption('A product — origin, roast, tasting notes, price and a category');
  rec.markPoster();
  await rec.hold(1500);
  await rec.scrollBy(700, 1400);
  await rec.hold(900);
  h1.end();
  await rec.caption('Product images — each with alt text for screen readers and search');
  await rec.scrollTo(page.getByText('Image alt text', { exact: true }).first());
  await rec.hold(1800);
  await rec.caption('Variants — size and grind, each with its own SKU, price and stock');
  const h2 = rec.highlight('Variants');
  await rec.scrollTo(page.getByText('Variants', { exact: true }).first(), 'start');
  await rec.scrollBy(120, 600);
  await rec.hold(1500);
  await rec.scrollBy(500, 1300);
  await rec.hold(1500);
  h2.end();

  await rec.offCamera(() => rec.goto(`${ADMIN_URL}/settings/commerce`));
  await rec.caption('Checkout happens on the payment provider’s hosted page — card data never touches Loomwork');
  const h3 = rec.highlight('Commerce settings');
  await rec.hover(page.getByText('Test-only environment').first(), 1600);
  await rec.hover(page.getByText('Mode', { exact: true }).first(), 1200);
  await rec.caption('Test mode — this demo server refuses live keys, so no real payment is possible');
  await rec.hover(page.getByText(/Write-only/).first(), 1800);
  h3.end();

  // The site
  await rec.offCamera(() => rec.goto(`${SITE.coffee}/shop`));
  await rec.caption('On the site — the shop, rendered from the same catalog');
  const h4 = rec.highlight('Shop');
  await rec.hold(800);
  await rec.scrollBy(380, 1000);
  await rec.click(page.getByRole('link', { name: /Foundry Street Espresso/ }).first(), { after: 0 });
  await rec.offCamera(async () => {
    await page.waitForURL(/foundry-espresso/);
    await page.waitForLoadState('networkidle').catch(() => {});
  });
  await rec.caption('Pick a variant — price, stock and SKU follow the choice, and the URL can be shared');
  await rec.click(page.locator('label.product__choice', { hasText: '1 kg' }).first(), { after: 900 });
  await rec.click(page.locator('label.product__choice', { hasText: 'Ground' }).first(), { after: 1200 });
  await rec.hover(page.locator('.product__availability, [data-lw-availability]').first(), 900);
  await rec.caption('Add to cart — the cart badge in the header updates');
  await rec.click(page.getByRole('button', { name: /Add to cart/ }), { after: 1600 });
  h4.end();
  await rec.click(page.getByRole('link', { name: /View cart/ }).first(), { after: 0 });
  await rec.offCamera(async () => {
    await page.waitForURL(/cart/);
    await page.getByText('Subtotal').first().waitFor();
    await page.waitForLoadState('networkidle').catch(() => {});
  });
  await rec.caption('The cart — quantities, a server-checked subtotal and the hand-off to checkout');
  const h5 = rec.highlight('Cart');
  await rec.click(
    page
      .getByRole('button', { name: '+' })
      .or(page.locator('button', { hasText: '+' }))
      .first(),
    { after: 1200 },
  );
  await rec.hover(page.getByText('Subtotal').first(), 1500);
  await rec.caption('A demo store — checkout would continue on the provider’s test page; here it stops before any payment');
  await rec.hover(page.getByText(/Demo store/).first(), 2500);
  h5.end();
}
