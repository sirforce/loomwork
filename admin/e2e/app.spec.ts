import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { useEnvironment, overviewCounts } from './helpers';

const fixture = path.join(__dirname, 'fixtures', 'small-site.loomwork.json');

test.describe('Loomwork Admin UI', () => {
  // Any uncaught error in the page fails the test with the real message
  let pageErrors: string[] = [];
  test.beforeEach(({ page }) => {
    pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(`${e.name}: ${e.message}`));
  });
  test.afterEach(() => {
    expect(pageErrors, 'uncaught page errors').toEqual([]);
  });

  test('signed-in dashboard shows the Loomwork brand', async ({ page }) => {
    await useEnvironment(page, 'Development');
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('Welcome to Loomwork')).toBeVisible();
    await expect(page.getByText('loomwork').first()).toBeVisible();
    await expect(page).toHaveTitle(/Loomwork/);
  });

  test('dark mode can be switched on and persists across pages', async ({ page }) => {
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await page.getByRole('menuitem', { name: /dark/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.goto('/settings/backups');
    await expect(page.locator('html')).toHaveClass(/dark/);
    // Back to light for the remaining tests' screenshots
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await page.getByRole('menuitem', { name: /light/i }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('imports a package with a preview, then shows the content', async ({ page }) => {
    await useEnvironment(page, 'Development');
    const before = await overviewCounts(page);

    await page.goto('/settings/backups');
    await page.locator('input[type="file"]').setInputFiles(fixture);
    await expect(page.getByText('small-site.loomwork.json')).toBeVisible();
    await page.getByRole('button', { name: 'Preview' }).click();
    await expect(page.getByText(/Preview: nothing has been changed yet/)).toBeVisible();
    expect((await overviewCounts(page)).pages.total).toBe(before.pages.total);

    await page.getByRole('button', { name: /Import into/ }).click();
    await expect(page.getByText(/^Done\./)).toBeVisible();

    const after = await overviewCounts(page);
    expect(after.pages.total).toBeGreaterThanOrEqual(1);
    expect(after.collection_items.total).toBeGreaterThanOrEqual(2);

    await page.goto('/content/collections/faq');
    await expect(page.getByText('Is this a test?').first()).toBeVisible();
  });

  test('content is isolated per environment', async ({ page }) => {
    await useEnvironment(page, 'Development');
    expect((await overviewCounts(page)).posts.total).toBeGreaterThanOrEqual(1);

    await useEnvironment(page, 'Staging');
    const staging = await overviewCounts(page);
    expect(staging.posts.total).toBe(0);
    expect(staging.pages.total).toBe(0);
    await useEnvironment(page, 'Development');
  });

  test('creates a backup and previews restoring it', async ({ page }) => {
    await useEnvironment(page, 'Development');
    await page.goto('/settings/backups');
    const label = `E2E ${Date.now()}`;
    await page.getByLabel('Label (optional)').fill(label);
    await page.getByRole('button', { name: 'Create backup' }).click();
    const row = page.getByRole('listitem').filter({ hasText: label });
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Restore this backup?');
    await expect(page.getByRole('alertdialog')).toContainText(/Preview/);
    // Spec 064: nothing is restored until the environment's name is typed
    const go = page.getByRole('alertdialog').getByRole('button', { name: 'Restore', exact: true });
    await expect(go).toBeDisabled();
    await page.getByLabel(/environment's name/).fill('Development');
    await expect(go).toBeEnabled();
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('exports a single post from its editor', async ({ page }) => {
    await useEnvironment(page, 'Development');
    await page.goto('/content/posts/first-post');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export' }).click();
    const download = await downloadPromise;
    const pkg = JSON.parse(readFileSync(await download.path(), 'utf8'));
    expect(pkg.scope).toEqual({ kind: 'item', items: ['post:first-post'] });
    expect(pkg.posts.map((p: { slug: string }) => p.slug)).toEqual(['first-post']);
    expect(pkg.authors.map((a: { slug: string }) => a.slug)).toEqual(['e2e-author']);
  });

  test('uploads media to storage and serves it', async ({ page }) => {
    const { environmentId } = await useEnvironment(page, 'Development');
    // A 1×1 PNG
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const res = await page.request.post('/api/cms/media/', {
      multipart: { file: { name: 'pixel.png', mimeType: 'image/png', buffer: png } },
      // Writes through the proxies name the environment they are for
      headers: { 'X-Loomwork-Environment': environmentId },
    });
    expect(res.status()).toBe(201);
    const { data } = await res.json();
    const file = await page.request.get(data.url);
    expect(file.status()).toBe(200);
    expect(Buffer.from(await file.body()).equals(png)).toBe(true);
  });
});
