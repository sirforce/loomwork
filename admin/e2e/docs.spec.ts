import { test, expect } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Spec 075, the whole way: on Content → Docs an Admin makes a workspace and a version, adds pages in a tree,
 * publishes, makes a second version as a copy, switches the latest, and opens a doc page in the page editor.
 * What a site would read is checked through the delivery routes after each step.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (made-up data).
 */
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';

test.describe('versioned documentation', () => {
  test('a workspace, two versions, a tree of pages, and the switch of the latest', async ({ page }) => {
    test.setTimeout(180_000);
    const { environmentId } = await useEnvironment(page, 'Development');
    const H = { 'X-Loomwork-Environment': environmentId };
    // (For screenshots the stack is fresh, so names need nothing added to be unique, and read cleanly)
    const tag = SHOTS ? '' : Date.now().toString(36);
    const key = SHOTS ? 'handbook' : `handbook-${tag}`;
    const site = async (path: string) => page.request.get(`/api/cms/docs/${key}/${path}`, { headers: H });
    const said = page.getByRole('status');
    const problem = page.locator('[role="alert"]:not(#__next-route-announcer__)');

    await page.goto('/content/docs');
    await expect(page.getByRole('heading', { name: 'Docs', exact: true })).toBeVisible();

    // A workspace
    await page.getByLabel('Name', { exact: true }).fill(`Harbor handbook ${tag}`.trim());
    await page.getByLabel('Key', { exact: true }).fill(key);
    await page.getByRole('button', { name: 'Create workspace' }).click();
    await expect(said).toContainText('was created');
    await expect(page.getByLabel('Workspace', { exact: true })).toHaveValue(key);

    // A version: "latest" is not a label
    await page.getByLabel('Label').fill('latest');
    await page.getByRole('button', { name: 'Create version' }).click();
    await expect(problem).toContainText('always means the latest');
    await page.getByLabel('Label').fill('1.0');
    await page.getByRole('button', { name: 'Create version' }).click();
    await expect(said).toContainText('Version 1.0 was created as a draft');
    await expect(page.getByText('Draft: not on the site')).toBeVisible();

    // Pages, in a tree
    const add = async (title: string, under?: string) => {
      await page.getByLabel('New page').fill(title);
      await page.getByLabel('Under', { exact: true }).selectOption(under ?? '');
      await page.getByRole('button', { name: 'Add page' }).click();
      await expect(said).toContainText(`"${title}" was added as a draft`);
    };
    await add('Welcome aboard');
    await add('Tides');
    await add('Reading a tide table', 'tides');
    await add('Mooring', 'tides');
    const list = page.getByRole('list', { name: 'Pages of version 1.0' });
    await expect(list.locator('code')).toHaveText(['welcome-aboard', 'tides', 'tides/reading-a-tide-table', 'tides/mooring']);

    // Mooring before the tide table
    await page.getByRole('button', { name: 'Move Mooring up' }).click();
    await expect(list.locator('code')).toHaveText(['welcome-aboard', 'tides', 'tides/mooring', 'tides/reading-a-tide-table']);

    // Nothing is on the site: the version and its pages are drafts
    expect((await site('1.0/')).status()).toBe(404);

    // Write one page in the page editor
    await list.getByRole('link', { name: 'Welcome aboard', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Welcome aboard' })).toBeVisible();
    await expect(page.getByText(`Docs: ${key} 1.0 / welcome-aboard`).first()).toBeVisible();
    await expect(page.getByText('Summary', { exact: true }).first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-admin-docs-page-editor.png` });
    await page.getByRole('button', { name: 'Back to Docs' }).click();
    await expect(page.getByRole('heading', { name: 'Docs', exact: true })).toBeVisible();

    // Publish the pages (by the API the screen uses), then the version on the screen
    for (const slug of ['welcome-aboard', 'tides', 'mooring', 'reading-a-tide-table']) {
      const res = await page.request.patch(`/api/cms/admin/docs/${key}/versions/1.0/pages/${slug}/`, { headers: H, data: { body: `<p>${slug} in 1.0</p>` } });
      expect(res.status()).toBe(200);
    }
    await page.reload();
    await page.getByLabel('Workspace', { exact: true }).selectOption(key);
    await page.getByRole('button', { name: 'Publish all 4' }).click();
    await expect(said).toContainText('4 pages were published');
    await expect(page.getByTestId('docs-waiting')).toHaveCount(0);
    await page.getByRole('button', { name: 'Publish version' }).click();
    await expect(said).toContainText('Version 1.0 is published, and is the latest');
    await expect(page.getByText('Published: the latest version')).toBeVisible();
    const tree = ((await (await site('latest/')).json()) as { data: { version: { label: string }; pages: Array<{ slug: string; children: Array<{ slug: string }> }> } }).data;
    expect(tree.version.label).toBe('1.0');
    expect(tree.pages.map((p) => [p.slug, p.children.map((c) => c.slug)])).toEqual([['welcome-aboard', []], ['tides', ['mooring', 'reading-a-tide-table']]]);
    // The latest version has no archive or delete
    await expect(page.getByRole('button', { name: 'Archive' })).toHaveCount(0);

    // A second version, as a copy
    await page.getByLabel('Label').fill('2.0');
    await page.getByRole('button', { name: 'Create version' }).click();
    await expect(said).toContainText('Version 2.0 was created as a draft, with a copy of the pages');
    await expect(page.getByLabel('Version', { exact: true })).toHaveValue('2.0');
    const copy = page.getByRole('list', { name: 'Pages of version 2.0' });
    await expect(copy.locator('code')).toHaveText(['welcome-aboard', 'tides', 'tides/mooring', 'tides/reading-a-tide-table']);
    await expect(copy.getByText('Draft', { exact: true })).toHaveCount(4);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-admin-docs-tree.png`, fullPage: true });
    expect((await site('2.0/')).status()).toBe(404);

    // Change three of them (which leaves them drafts), then publish those on the screen; the fourth stays a draft
    for (const slug of ['welcome-aboard', 'tides', 'mooring']) {
      expect((await page.request.patch(`/api/cms/admin/docs/${key}/versions/2.0/pages/${slug}/`, { headers: H, data: { body: `<p>${slug} in 2.0</p>` } })).status()).toBe(200);
    }
    await expect(page.getByTestId('docs-waiting')).toContainText('4 of 4 pages have text that is not published');
    for (const title of ['Welcome aboard', 'Tides', 'Mooring']) {
      await page.getByRole('button', { name: `Publish ${title}`, exact: true }).click();
      await expect(said).toContainText(`"${title}" was published`);
    }
    await expect(page.getByTestId('docs-waiting')).toContainText('1 of 4 pages has text that is not published');
    await page.getByRole('button', { name: 'Publish version' }).click();
    await expect(said).toContainText('Version 2.0 is published. 1.0 is still the latest. 1 of its pages is still to be published.');
    expect(((await (await site('latest/welcome-aboard/')).json()) as { data: { fields: { body: string } } }).data.fields.body).toBe('<p>welcome-aboard in 1.0</p>');

    // The switch
    await page.getByRole('button', { name: 'Make latest' }).click();
    await expect(said).toContainText('Version 2.0 is now the latest');
    const now = ((await (await site('latest/welcome-aboard/')).json()) as { data: { fields: { body: string }; seo: { canonical: string } } }).data;
    expect(now.fields.body).toBe('<p>welcome-aboard in 2.0</p>');
    // (Whether the site as a whole is open to search engines is the site's setting; the canonical is the docs')
    expect(now.seo.canonical).toContain(`/docs/${key}/2.0/welcome-aboard`);
    const old = ((await (await site('1.0/welcome-aboard/')).json()) as { data: { seo: { robots: string; canonical: string }; latest: { label: string; path: string | null } } }).data;
    expect(old.seo.robots).toMatch(/^noindex/);
    expect(old.seo.canonical).toContain(`/docs/${key}/2.0/welcome-aboard`);
    expect(old.latest).toEqual({ label: '2.0', path: 'welcome-aboard' });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-admin-docs-latest.png`, fullPage: true });

    // The older version can be archived now; it leaves the site
    await page.getByLabel('Version', { exact: true }).selectOption('1.0');
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(said).toContainText('Version 1.0 is archived');
    expect((await site('1.0/welcome-aboard/')).status()).toBe(404);

    // Doc pages are not among the pages
    await page.goto('/content/pages');
    await expect(page.getByText('Welcome aboard')).toHaveCount(0);
  });
});
