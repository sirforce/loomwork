import { test, expect } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * The Admin UI on a phone, a tablet and a wide screen: the menu is a drawer behind a button on narrow screens
 * and a sidebar that folds down to icons on wide ones; the header says where you are; nothing scrolls sideways.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (demo data).
 */
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';
const noSidewaysScroll = async (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test.describe('the Admin UI at every width', () => {
  test('on a phone: a menu drawer, the section in the header, the workspace in view', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await useEnvironment(page, 'Development');
    await page.goto('/content/pages');
    await expect(page.getByRole('heading', { name: 'Pages', exact: true })).toBeVisible();

    // No sidebar; a menu button, the section's name, and the workspace and environment under the header
    await expect(page.locator('aside').first()).toBeHidden();
    await expect(page.getByTestId('section-title')).toHaveText('Pages');
    await expect(page.getByTestId('context-bar')).toContainText('Demo');
    expect(await noSidewaysScroll(page)).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-admin-mobile-pages.png` });

    // The drawer has the whole menu, by name, and says where you are
    await page.getByRole('button', { name: 'Open menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(drawer.getByRole('link', { name: 'Pages', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(drawer.getByRole('heading', { name: 'Settings' })).toBeVisible();
    // (Once it has slid in)
    await page.waitForTimeout(500);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-admin-mobile-menu.png` });
    // Every link is big enough for a thumb
    const box = await drawer.getByRole('link', { name: 'Media', exact: true }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    // Following a link goes there and closes the drawer
    await drawer.getByRole('link', { name: 'Media', exact: true }).click();
    await expect(page).toHaveURL(/\/content\/media$/);
    await expect(drawer).toBeHidden();
    await expect(page.getByTestId('section-title')).toHaveText('Media');
    expect(await noSidewaysScroll(page)).toBe(true);

    // Escape closes it too, and the account actions are behind one button
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await page.getByRole('button', { name: 'Your account' }).click();
    await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
    await page.keyboard.press('Escape');

    // The licence and the source are at the bottom of the page
    await expect(page.getByRole('link', { name: 'Source code' })).toHaveAttribute('href', /github\.com/);

    // A dense screen does not push the page sideways either
    for (const path of ['/dashboard', '/settings/audit', '/content/posts', '/settings/team', '/content/docs']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await noSidewaysScroll(page), path).toBe(true);
    }
    await page.goto('/dashboard');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-admin-mobile-dashboard.png` });
  });

  test('on a tablet: still a drawer, with breadcrumbs', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await useEnvironment(page, 'Development');
    await page.goto('/settings/webhooks');
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Settings');
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Webhooks');
    expect(await noSidewaysScroll(page)).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-admin-tablet-webhooks.png` });
  });

  test('on a wide screen: the sidebar folds down to icons, and stays that way', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await useEnvironment(page, 'Development');
    await page.goto('/content/pages');
    const sidebar = page.locator('aside').first();
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveAttribute('data-collapsed', 'false');
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
    const wide = (await sidebar.boundingBox())!.width;
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-admin-desktop-expanded.png` });

    await page.getByRole('button', { name: 'Collapse the menu to icons' }).click();
    await expect(sidebar).toHaveAttribute('data-collapsed', 'true');
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeLessThan(wide / 3);
    // Still a menu: every link has its name, and a tooltip says it
    const pages = sidebar.getByRole('link', { name: 'Pages', exact: true });
    await expect(pages).toHaveAttribute('title', 'Pages');
    await expect(pages).toHaveAttribute('aria-current', 'page');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-admin-desktop-collapsed.png` });

    // It is remembered
    await page.reload();
    await expect(page.locator('aside').first()).toHaveAttribute('data-collapsed', 'true');
    await sidebar.getByRole('link', { name: 'Media', exact: true }).click();
    await expect(page).toHaveURL(/\/content\/media$/);
    await page.getByRole('button', { name: 'Expand the menu' }).click();
    await expect(page.locator('aside').first()).toHaveAttribute('data-collapsed', 'false');
  });
});
