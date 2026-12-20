import { test, expect } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Copy and sync between environments (spec 078), in the browser: a page made in Development is copied to
 * Staging from its editor, then synced to Production from Settings → Copy and sync, where it waits as a draft.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (made-up data).
 */
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';

test.describe('copy and sync between environments', () => {
  test('copy a page from its editor, then compare, preview and sync into Production', async ({ page }) => {
    test.setTimeout(180_000);
    const tag = SHOTS ? '' : `-${Date.now().toString(36)}`;
    const slug = `harbour-guide${tag}`;
    const title = SHOTS ? 'Harbour guide' : `Harbour guide ${tag.slice(1)}`;
    const { environmentId } = await useEnvironment(page, 'Development');
    const H = { 'X-Loomwork-Environment': environmentId };
    const made = await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: null, slug, status: 'published', fields: { title, body: 'Where to moor, and when the tide turns.' } } });
    expect(made.status()).toBeLessThan(300);

    // --- Copy to… in the editor ---------------------------------------------------------------
    await page.goto(`/content/pages/*/${slug}`);
    await page.getByRole('button', { name: 'Copy to…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('To').selectOption({ label: 'Staging' });
    await expect(dialog.getByText('Not in Staging yet')).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByTestId('sync-report')).toContainText('would be added');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/13-copy-to-environment.png` });
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(dialog.getByTestId('sync-report')).toContainText(/was added|were added/, { timeout: 30_000 });
    await dialog.getByRole('button', { name: 'Done' }).click();

    // --- Settings → Copy and sync: Development to Production ---------------------------------
    await page.goto('/settings/sync');
    await expect(page.getByRole('heading', { name: 'Copy and sync' })).toBeVisible();
    await page.locator('#sync-source').selectOption({ label: 'Development' });
    await page.locator('#sync-target').selectOption({ label: 'Production' });
    await page.getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByText('Development compared with Production')).toBeVisible({ timeout: 30_000 });
    const row = page.getByRole('listitem').filter({ hasText: title });
    await expect(row.getByText('Not in Production yet')).toBeVisible();
    await expect(page.getByRole('radio', { name: /As drafts to review/ })).toBeChecked();
    // Only this page, whatever else the demo holds
    for (const box of await page.getByRole('checkbox', { name: /^Bring / }).all()) if (await box.isChecked()) await box.uncheck();
    await page.getByRole('checkbox', { name: `Bring ${title}` }).check();
    if (SHOTS) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await row.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/13-sync-compare.png` });
    }

    await expect(page.getByRole('button', { name: 'Run…' })).toBeDisabled();
    await page.getByRole('button', { name: 'Preview' }).click();
    await expect(page.getByTestId('sync-report')).toContainText('1 thing would be added', { timeout: 30_000 });
    if (SHOTS) {
      await page.getByTestId('sync-report').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/13-sync-preview.png` });
    }

    await page.getByRole('button', { name: 'Run…' }).click();
    const confirm = page.getByRole('dialog');
    await expect(confirm.getByRole('button', { name: 'Sync now' })).toBeDisabled();
    await confirm.getByLabel(/Type/).fill('Production');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/13-sync-confirm.png` });
    await confirm.getByRole('button', { name: 'Sync now' }).click();
    await expect(page.getByText('Done', { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/A backup of Production was made first/)).toBeVisible();
    // Compared again: it waits there as a draft
    await expect(page.getByRole('listitem').filter({ hasText: title }).getByText('Waiting in Production as a draft')).toBeVisible({ timeout: 30_000 });
    if (SHOTS) {
      await page.getByText('Done', { exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/13-sync-done.png` });
    }

    // In Production it is a draft, and nothing a visitor can read
    const prod = await useEnvironment(page, 'Production');
    const there = await page.request.get(`/api/cms/pages/*/${slug}/?preview=1`, { headers: { 'X-Loomwork-Environment': prod.environmentId } });
    expect(there.status()).toBe(200);
    expect((await there.json()).data.status).toBe('draft');
    expect((await page.request.get(`/api/cms/pages/*/${slug}/`, { headers: { 'X-Loomwork-Environment': prod.environmentId } })).status()).toBe(404);
  });

  test('on a phone the screen fits and the choices can be reached', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await useEnvironment(page, 'Development');
    await page.goto('/settings/sync');
    await page.locator('#sync-target').selectOption({ label: 'Staging' });
    await page.getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByText('Development compared with Staging')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    const box = await page.getByRole('button', { name: 'Compare' }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });
});
