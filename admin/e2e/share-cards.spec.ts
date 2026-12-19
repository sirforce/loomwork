import { test, expect } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Spec 070 in the Admin UI: a published page with no image gets a share card drawn by the worker; the item's SEO
 * tab shows it with Regenerate, and Settings → SEO shows the count, the newest card and Redraw all.
 *
 * With E2E_SCREENSHOTS=<folder> the two screens are saved there (demo data only).
 */
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';

test.describe('generated share cards', () => {
  test('a published page gets a card; an editor can regenerate it; an admin can redraw all', async ({ page }) => {
    test.setTimeout(180_000);
    const { environmentId } = await useEnvironment(page, 'Development');
    const H = { 'X-Loomwork-Environment': environmentId };
    const tag = Date.now().toString(36);
    const type = `story-${tag}`;
    const slug = `autumn-roast-${tag}`;

    // The site needs an address for items to have URLs; keep whatever else is set
    const current = (await (await page.request.get('/api/cms/admin/seo/site/', { headers: H })).json()).data as Record<string, unknown>;
    const site = { ...current, name: 'Ember & Oak Coffee', base_url: 'https://emberandoak.example', theme: { fonts: { heading: 'fraunces' }, colors: { background: '#fbf6ee', text: '#2b1d14', muted: '#6b5a4c', primary: '#b4532a' } } };
    delete (site as Record<string, unknown>).default_og_image;
    // A Development environment is noindex by default, and a noindex site gets no cards
    delete (site as Record<string, unknown>).noindex;
    const savedSite = await page.request.put('/api/cms/admin/seo/site/', { headers: H, data: site });
    expect(savedSite.status(), await savedSite.text()).toBe(200);
    const madeType = await page.request.post('/api/cms/admin/page-types/', {
      headers: H,
      data: { name: `Story ${tag}`, slug: type, schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }], seo: { url_pattern: `/${type}/{slug}` } } },
    });
    expect(madeType.ok(), await madeType.text()).toBeTruthy();
    const made = await page.request.post('/api/cms/pages/', {
      headers: H,
      data: { page_type: type, slug, title: 'Our autumn roast lands on Friday', status: 'published', fields: { title: 'Our autumn roast lands on Friday' }, seo: { description: 'Single-origin beans from two farms, roasted light so the fruit comes through.' } },
    });
    expect(made.status(), await made.text()).toBe(202);

    // The worker draws it within a batch window; the API says when
    let id = '';
    await expect
      .poll(async () => (id = ((await (await page.request.get(`/api/cms/admin/content-items/?type=page&page_type=${type}&slug=${slug}`, { headers: H })).json()).data?.[0]?.id as string) ?? ''), { timeout: 30_000 })
      .not.toBe('');
    await expect
      .poll(async () => (await (await page.request.get(`/api/cms/admin/seo/share-cards/page/${id}/`, { headers: H })).json()).data?.locales?.[0]?.status, { timeout: 60_000, intervals: [1000] })
      .toBe('ready');

    // The item's SEO tab
    await page.goto(`/content/pages/${type}/${slug}`);
    await page.getByRole('tab', { name: 'SEO' }).click();
    const card = page.getByAltText('Share card (en)');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => card.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 30_000 }).toBe(1200);
    expect(await card.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(630);
    await expect(page.getByText('Drawn and in use.')).toBeVisible();
    if (SHOTS) {
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/05-admin-item-share-card.png` });
    }
    await page.getByRole('button', { name: 'Regenerate' }).click();
    await expect(page.getByText(/drawn in the background/)).toBeVisible();

    // Settings → SEO
    await page.goto('/settings/seo');
    const newest = page.getByAltText('Newest share card');
    await expect(newest).toBeVisible({ timeout: 30_000 });
    await newest.scrollIntoViewIfNeeded();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/05-admin-settings-share-cards.png` });
    await page.getByRole('button', { name: 'Redraw all' }).click();
    await expect(page.getByText(/Every card in .* is drawn again/)).toBeVisible();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Redraw all' }).click();
    await expect(page.getByText(/runs in the background/)).toBeVisible();

    // Clean up: the page, and with it its card
    expect((await page.request.delete(`/api/cms/pages/${type}/${slug}/`, { headers: H })).status()).toBe(204);
    await expect
      .poll(async () => (await (await page.request.get(`/api/cms/admin/seo/share-cards/?page_size=200`, { headers: H })).json()).data.filter((row: { id: string }) => row.id === id).length, { timeout: 60_000, intervals: [1000] })
      .toBe(0);
    // The page is in the trash: it is still this environment's, and has no cards
    expect((await (await page.request.get(`/api/cms/admin/seo/share-cards/page/${id}/`, { headers: H })).json()).data).toMatchObject({ published: false, locales: [] });
    expect((await page.request.put('/api/cms/admin/seo/site/', { headers: H, data: current })).ok()).toBeTruthy();
  });
});
