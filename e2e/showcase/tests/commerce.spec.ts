/**
 * 4. Commerce (spec 057) on every demo with a shop: listing, variant picker, Product JSON-LD, add to cart and
 * the header badge, the cart (quote, quantity, removal, problems for an unknown SKU) and the checkout area,
 * which locally must show the demo notice and no provider buttons (no provider is enabled).
 */
import { test } from '../lib/fixtures';
import type { Page } from '@playwright/test';
import { check, skip, attempt } from '../lib/record';
import { monitor, fmt } from '../lib/monitor';
import { DEMOS, type Site } from '../lib/sites';

const CART_KEY = 'loomwork_cart';

async function productLinks(page: Page): Promise<string[]> {
  const hrefs = await page.locator('main a[href^="/shop/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  return [...new Set(hrefs.filter((h) => !/^\/shop\/(cart|category|checkout|thanks)/.test(h)).map((h) => h.split('#')[0]!))];
}

async function variantState(page: Page) {
  return page.evaluate(() => ({
    sku: (document.querySelector('[data-lw-sku]') as HTMLInputElement | null)?.value ?? '',
    price: document.querySelector('[data-lw-price]')?.textContent?.trim() ?? '',
    url: location.href,
  }));
}

for (const s of DEMOS.filter((d) => d.shop)) {
  test(`${s.id} shop and cart`, async ({ page }) => {
    await shop(s, page);
  });
}

async function shop(s: Site, page: Page) {
  const mon = monitor(page);
  const C = (name: string, ok: boolean, ev?: string, url?: string) => check('commerce', s.id, name, ok, ev, url ?? page.url());
  const shopUrl = `${s.base}/shop`;
  const res = await page.goto(shopUrl);
  const status = res?.status() ?? 0;
  if (!C('/shop responds < 400', status > 0 && status < 400, `status ${status}`, shopUrl)) return;
  await page.evaluate((k) => localStorage.removeItem(k), CART_KEY);
  const links = await productLinks(page);
  C('/shop lists products', links.length > 0, 'no product links in <main>', shopUrl);
  C('/shop shows the demo store notice', (await page.getByText(/Demo store|Fictitious, for demonstration only/).count()) > 0, 'no notice', shopUrl);
  if (!links.length) return;

  // A product with a real choice of variants (else the first one)
  let chosen = links[0]!;
  let hasChoice = false;
  for (const href of links.slice(0, 10)) {
    await page.goto(s.base + href);
    const radios = await page.locator('[data-lw-option]').evaluateAll((fs) => fs.map((f) => f.querySelectorAll('input[type=radio]').length));
    if (radios.some((n) => n > 1)) {
      chosen = href;
      hasChoice = true;
      break;
    }
  }
  const productUrl = s.base + chosen;
  await page.goto(productUrl);
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  C('product page has the picker and add to cart', (await page.locator('[data-lw-add-to-cart]').count()) > 0, 'no [data-lw-add-to-cart]', productUrl);
  C('product page shows "Fictitious, for demonstration only"', (await page.getByText('Fictitious, for demonstration only').count()) > 0, 'no notice', productUrl);
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  const product = ld.map((t) => { try { return JSON.parse(t); } catch { return null; } }).flat().find((j) => j && (j['@type'] === 'Product' || j['@type'] === 'ProductGroup'));
  C('Product JSON-LD present with offers', !!product && !!(product.offers || product.hasVariant), `ld+json types: ${ld.map((t) => /"@type":"([^"]+)"/.exec(t)?.[1]).join(', ')}`, productUrl);

  if (hasChoice) {
    const before = await variantState(page);
    const target = page.locator('[data-lw-option] input[type=radio]:not(:checked)').first();
    const label = page.locator('[data-lw-option] label', { has: target }).first();
    await (await label.count() ? label : target).click({ force: true });
    await page.waitForTimeout(300);
    const after = await variantState(page);
    C('variant picker changes the SKU', !!after.sku && after.sku !== before.sku, `before ${before.sku}, after ${after.sku}`, productUrl);
    C('variant picker puts ?sku= in the URL', new URL(after.url).searchParams.get('sku') === after.sku, `url ${after.url}`, productUrl);
    test.info().annotations.push({ type: 'variant', description: `${s.id}: ${before.sku} ${before.price} → ${after.sku} ${after.price}` });
    C('variant price shown', /\d/.test(after.price), `price "${after.price}"`, productUrl);
  } else skip('commerce', s.id, 'variant picker changes the SKU', 'no product with a choice of variants in the first 10', productUrl);

  // Add to cart → badge
  const add = page.locator('[data-lw-add]').first();
  const enabled = await add.isEnabled().catch(() => false);
  if (!C('add to cart enabled (in stock)', enabled, 'button disabled', productUrl)) return;
  await add.click();
  const badge = await page
    .waitForFunction(() => [...document.querySelectorAll('[data-lw-cart-count]')].some((e) => !(e as HTMLElement).hidden && (e.textContent ?? '').trim() === '1'), null, { timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  C('cart badge updates to 1', badge, `badges: ${await page.locator('[data-lw-cart-count]').allTextContents()}`, productUrl);
  const headerBadge = await page.locator('header [data-lw-cart-count]').count();
  C('header has a cart badge', headerBadge > 0, 'no [data-lw-cart-count] in <header>', productUrl);
  const stored = await page.evaluate((k) => localStorage.getItem(k), CART_KEY);
  C('cart stored in localStorage', !!stored && /"lines"/.test(stored), `stored ${stored}`, productUrl);

  // Cart page
  const cartUrl = `${s.base}/shop/cart`;
  await page.goto(cartUrl);
  const line = page.locator('.cart-line').first();
  const loaded = await line.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
  if (!C('cart page re-quotes and lists the line', loaded, (await page.locator('main').innerText()).slice(0, 300), cartUrl)) return;
  const subtotal1 = (await page.locator('.cart__subtotal').innerText().catch(() => '')).trim();
  C('cart shows a subtotal', /\d/.test(subtotal1), `subtotal "${subtotal1}"`, cartUrl);
  const main = await page.locator('main').innerText();
  C('checkout area shows the demo store notice', /Demo store: nothing here is real or for sale/.test(main), main.slice(0, 400), cartUrl);
  C('no payment provider buttons (none enabled locally)', (await page.locator('[data-lw-provider]').count()) === 0, `${await page.locator('[data-lw-provider]').count()} provider buttons`, cartUrl);
  C('checkout explains it is unavailable', /Checkout is not available right now|Checkout is switched off/.test(main), main.slice(0, 400), cartUrl);

  await page.locator('[data-lw-inc]').first().click();
  const qty2 = await page
    .waitForFunction(() => (document.querySelector('[data-lw-qty]') as HTMLInputElement | null)?.value === '2', null, { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(500);
  const subtotal2 = (await page.locator('.cart__subtotal').innerText().catch(() => '')).trim();
  C('quantity + updates the line to 2', qty2, `qty ${await page.locator('[data-lw-qty]').first().inputValue().catch(() => '?')}`, cartUrl);
  C('subtotal re-quoted after quantity change', subtotal2 !== subtotal1 && /\d/.test(subtotal2), `${subtotal1} → ${subtotal2}`, cartUrl);
  await page.locator('[data-lw-remove]').first().click();
  const empty = await page.getByText('Your cart is empty').waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  C('remove empties the cart', empty, (await page.locator('main').innerText()).slice(0, 200), cartUrl);

  // A SKU the store doesn't know
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, lines: [{ sku: 'E2E-NO-SUCH-SKU', quantity: 1 }] })), CART_KEY);
  await page.goto(cartUrl);
  const problem = await page.getByText(/no longer available|Please check this item|not available/i).first().waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
  C('unknown SKU shows a problem with a Remove button', problem && (await page.locator('[data-lw-remove="E2E-NO-SUCH-SKU"]').count()) > 0, (await page.locator('main').innerText()).slice(0, 300), cartUrl);
  if (problem) {
    await attempt('commerce', s.id, 'removing the unknown SKU empties the cart', async () => {
      await page.locator('[data-lw-remove="E2E-NO-SUCH-SKU"]').first().click();
      await page.getByText('Your cart is empty').waitFor({ timeout: 10_000 });
    }, cartUrl);
  }
  await page.evaluate((k) => localStorage.removeItem(k), CART_KEY);

  const errs = mon.take().filter((p) => !(p.kind === 'http' && /\/_(next\/)?image/.test(p.url ?? '')));
  C('no console errors or failed requests in the shop flow', errs.length === 0, errs.map(fmt).join(' | '), shopUrl);
}
