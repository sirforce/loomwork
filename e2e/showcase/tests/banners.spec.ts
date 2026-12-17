/**
 * Notification banners (spec 061) on the demos that carry one: Ember & Oak (site-wide, dismissible), Harbor Table
 * (only on /reservations, collapsible) and Relay (a maintenance warning, neither). Placement under the demo bar and
 * above the header, page scope, dismissal remembered across navigation, collapse, no-JS rendering, phone widths.
 * www has no banner.
 */
import { test, expect } from '../lib/fixtures';
import type { Page } from '@playwright/test';
import { check } from '../lib/record';
import { site } from '../lib/sites';

const C = (siteId: string, name: string, ok: boolean, ev?: string, url?: string) => check('banners', siteId, name, ok, ev, url);

/** Is the first banner directly under the demo bar (if any) and above the site header? */
async function placement(page: Page) {
  return page.evaluate(() => {
    const stack = document.querySelector('.lw-banners');
    const header = document.querySelector('header');
    const bar = document.querySelector('.demo-bar');
    if (!stack || !header) return 'missing stack or header';
    if (!(stack.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING)) return 'stack is not before the header';
    if (bar && !(bar.compareDocumentPosition(stack) & Node.DOCUMENT_POSITION_FOLLOWING)) return 'stack is not after the demo bar';
    const top = stack.getBoundingClientRect().top;
    const barBottom = bar ? bar.getBoundingClientRect().bottom : 0;
    return Math.abs(top - barBottom) <= 2 ? 'ok' : `gap of ${top - barBottom}px under the demo bar`;
  });
}

test.describe('banners', () => {
  test('Ember & Oak: site-wide, dismissible, remembered across navigation', async ({ page }) => {
    const s = site('coffee');
    const home = `${s.base}/`;
    await page.goto(home);
    const banner = page.locator('.lw-banner[data-lw-banner-id="winter-shipping"]');
    C(s.id, 'holiday banner visible on the home page', await banner.isVisible(), undefined, home);
    C(s.id, 'banner sits under the demo bar, above the header', (await placement(page)) === 'ok', await placement(page), home);
    C(s.id, 'banner is a labelled region', (await banner.getAttribute('role')) === 'region' && !!(await banner.getAttribute('aria-label')), undefined, home);
    C(s.id, 'not an alert (info tone)', (await banner.locator('[role="alert"]').count()) === 0, undefined, home);
    await page.goto(`${s.base}/about`);
    C(s.id, 'site-wide banner also on /about', await banner.isVisible(), undefined, `${s.base}/about`);

    const dismiss = banner.getByRole('button', { name: /^Dismiss/ });
    const box = await dismiss.boundingBox();
    C(s.id, 'dismiss is a 44px button', !!box && box.width >= 44 && box.height >= 44, JSON.stringify(box));
    await dismiss.click();
    C(s.id, 'dismiss hides the banner', await banner.isHidden());
    const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lw-banner:winter-shipping@')));
    C(s.id, 'dismissal stored in localStorage by id and updated_at', stored.length === 1, JSON.stringify(stored));
    const cookies = await page.context().cookies();
    C(s.id, 'no cookie set for banners', !cookies.some((c) => /banner/i.test(c.name)), cookies.map((c) => c.name).join(', '));

    // a client-side navigation and a full load both keep it dismissed
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Journal' }).first().click().catch(() => page.goto(`${s.base}/journal`));
    await page.waitForLoadState('domcontentloaded');
    C(s.id, 'still dismissed after navigating', (await page.locator('.lw-banner[data-lw-banner-id="winter-shipping"]:visible').count()) === 0, page.url());
    await page.goto(home);
    C(s.id, 'still dismissed after a reload', (await page.locator('.lw-banner[data-lw-banner-id="winter-shipping"]:visible').count()) === 0, undefined, home);
  });

  test('Harbor Table: only on /reservations, collapses and expands', async ({ page }) => {
    const s = site('restaurant');
    await page.goto(`${s.base}/`);
    C(s.id, 'no banner on the home page (page scope)', (await page.locator('.lw-banner').count()) === 0, undefined, `${s.base}/`);
    const url = `${s.base}/reservations`;
    await page.goto(url);
    const banner = page.locator('.lw-banner[data-lw-banner-id="closed-mondays"]');
    C(s.id, '"Closed Mondays" visible on /reservations', await banner.isVisible(), undefined, url);
    C(s.id, 'banner sits under the demo bar, above the header', (await placement(page)) === 'ok', await placement(page), url);
    C(s.id, 'not dismissible', (await banner.getByRole('button', { name: /^Dismiss/ }).count()) === 0, undefined, url);
    const toggle = banner.locator('[data-lw-banner-toggle]');
    C(s.id, 'collapse button starts expanded', (await toggle.getAttribute('aria-expanded')) === 'true', undefined, url);
    const tall = (await banner.boundingBox())?.height ?? 0;
    await toggle.click();
    C(s.id, 'collapse sets aria-expanded="false"', (await toggle.getAttribute('aria-expanded')) === 'false', undefined, url);
    C(s.id, 'collapsed bar shows the title', (await banner.locator('.lw-banner__collapsed').innerText()).trim() === 'Closed Mondays', undefined, url);
    C(s.id, 'collapsed bar hides the message', await banner.locator('.lw-banner__body').isHidden(), undefined, url);
    const slim = (await banner.boundingBox())?.height ?? 0;
    C(s.id, 'collapsed bar is one slim line (≤ 48px)', slim <= 48 && slim <= tall, `expanded ${tall}px, collapsed ${slim}px`, url);
    await page.reload();
    C(s.id, 'stays collapsed after a reload', (await page.locator('.lw-banner[data-lw-banner-id="closed-mondays"]').getAttribute('data-lw-banner-state')) === 'collapsed', undefined, url);
    await page.locator('.lw-banner[data-lw-banner-id="closed-mondays"] [data-lw-banner-toggle]').click();
    C(s.id, 'expands again', await page.locator('.lw-banner[data-lw-banner-id="closed-mondays"] .lw-banner__body').isVisible(), undefined, url);
  });

  test('Relay: a maintenance warning that can be neither dismissed nor collapsed', async ({ page }) => {
    const s = site('saas');
    for (const path of ['/', '/pricing']) {
      await page.goto(`${s.base}${path}`);
      const banner = page.locator('.lw-banner[data-lw-banner-id="platform-maintenance"]');
      C(s.id, `maintenance warning visible on ${path}`, await banner.isVisible(), undefined, `${s.base}${path}`);
      C(s.id, `labelled "Warning: Scheduled maintenance" on ${path}`, (await banner.getAttribute('aria-label')) === 'Warning: Scheduled maintenance', undefined, `${s.base}${path}`);
      C(s.id, `no buttons on ${path}`, (await banner.locator('button').count()) === 0, undefined, `${s.base}${path}`);
    }
  });

  test('www has no banner', async ({ page }) => {
    const s = site('www');
    await page.goto(`${s.base}/`);
    C(s.id, 'no banner on www', (await page.locator('.lw-banner').count()) === 0, undefined, `${s.base}/`);
  });

  test('without JavaScript the banner shows and the buttons stay hidden', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    const s = site('restaurant');
    const url = `${s.base}/reservations`;
    await page.goto(url);
    const banner = page.locator('.lw-banner[data-lw-banner-id="closed-mondays"]');
    C(s.id, 'no-JS: banner visible', await banner.isVisible(), undefined, url);
    C(s.id, 'no-JS: buttons hidden', await banner.locator('[data-lw-banner-toggle]').isHidden(), undefined, url);
    await context.close();
  });

  test('phones: the banner wraps within the screen', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    for (const [id, path] of [['coffee', '/'], ['restaurant', '/reservations'], ['saas', '/']] as const) {
      const s = site(id);
      await page.goto(`${s.base}${path}`);
      const banner = page.locator('.lw-banner').first();
      const box = await banner.boundingBox();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      C(s.id, 'phone: banner fits the screen width', !!box && box.x >= 0 && box.x + box.width <= 361 && overflow <= 0, `box=${JSON.stringify(box)} overflow=${overflow}`, `${s.base}${path}`);
      const lines = await banner.locator('.lw-banner__text').evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      C(s.id, 'phone: message wraps onto more than one line', lines >= 2, `${lines} lines`, `${s.base}${path}`);
    }
    await context.close();
    expect(true).toBe(true);
  });
});
