import { test, expect } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Spec 074, the whole way: an Admin uploads a blog export file in Settings → Import, reads the report, starts
 * the import, watches it finish, and finds the posts as drafts.
 *
 * The file is 12 MB on purpose: a request body over 10 MB used to be cut short on its way through the Admin UI
 * without an error, and would have arrived as malformed XML.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (made-up data).
 */
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';
const NS = 'xmlns:wp="http://wordpress.org/export/1.2/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:dc="http://purl.org/dc/elements/1.1/"';

function exportFile(tag: string, posts: number, padding: number): Buffer {
  const filler = `<p>${'Harbor notes, tides and timetables. '.repeat(Math.ceil(padding / 36)).slice(0, padding)}</p>`;
  const items = Array.from({ length: posts }, (_, i) => {
    const n = i + 1;
    return `<item><title><![CDATA[Harbor note ${n}]]></title><link>https://old-harbor-${tag}.example/notes-${tag}/${n}/</link><dc:creator><![CDATA[ada-${tag}]]></dc:creator><content:encoded><![CDATA[<p>Note ${n} of ${tag}.</p><script>alert(${n})</script>${filler}]]></content:encoded><wp:post_id>${n}</wp:post_id><wp:post_date_gmt>2026-01-05 09:30:00</wp:post_date_gmt><wp:post_name><![CDATA[note-${tag}-${n}]]></wp:post_name><wp:status>publish</wp:status><wp:post_type>post</wp:post_type><category domain="category" nicename="notes-${tag}"><![CDATA[Notes]]></category><wp:comment><wp:comment_id>${n}</wp:comment_id></wp:comment></item>`;
  }).join('');
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" ${NS}><channel><title>Old Harbor ${tag}</title><link>https://old-harbor-${tag}.example</link><wp:author><wp:author_login>ada-${tag}</wp:author_login><wp:author_email>ada-${tag}@old-harbor.example</wp:author_email><wp:author_display_name>Mara Ellison</wp:author_display_name></wp:author>${items}</channel></rss>`);
}

test.describe('importing a blog export file', () => {
  test('upload, read the report, start, and find the posts as drafts', async ({ page }) => {
    test.setTimeout(240_000);
    const { environmentId } = await useEnvironment(page, 'Development');
    const H = { 'X-Loomwork-Environment': environmentId };
    // (For screenshots the stack is fresh, so names need nothing added to be unique, and read cleanly)
    const tag = SHOTS ? 'notes' : Date.now().toString(36);

    await page.goto('/settings/import');
    await expect(page.getByRole('heading', { name: 'Import', exact: true })).toBeVisible();

    // (The framework has an alert region of its own, for announcing routes)
    const problem = page.locator('[role="alert"]:not(#__next-route-announcer__)');
    // A file that is not an export is refused, in words
    await page.getByLabel('Export file').setInputFiles({ name: 'feed.xml', mimeType: 'application/xml', buffer: Buffer.from('<?xml version="1.0"?><rss version="2.0"><channel><title>A feed</title><link>https://x.example</link></channel></rss>') });
    await expect(problem).toContainText('not a blog export');
    // So is one that tries to make the reader expand entities
    await page.getByLabel('Export file').setInputFiles({ name: 'bomb.xml', mimeType: 'application/xml', buffer: Buffer.from(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><rss ${NS}><channel><title>&b;</title></channel></rss>`) });
    await expect(problem).toContainText('document type declaration');
    // And a file that is not .xml, before anything is sent
    await page.getByLabel('Export file').setInputFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') });
    await expect(problem).toContainText('.xml');

    // 120 posts of about 100 KB each: 12 MB
    const file = exportFile(tag, 120, 99_000);
    expect(file.length).toBeGreaterThan(11 * 1024 * 1024);
    await page.getByLabel('Export file').setInputFiles({ name: `old-harbor-${tag}.xml`, mimeType: 'application/xml', buffer: file });
    const current = page.getByTestId('import-current');
    await expect(current).toBeVisible({ timeout: 90_000 });
    await expect(current).toContainText(`Old Harbor ${tag}`);
    await expect(current).toContainText('Ready to start');
    await expect(current).toContainText('120 posts, 1 author, 1 category');
    await expect(current).toContainText('120 comments will not be imported');
    await expect(current).toContainText('120 embeds (frames, scripts) will be removed');
    await expect(current).toContainText('120 redirects from old addresses will be made');
    await expect(current.getByLabel(/Mara Ellison/)).toHaveValue('');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/09-admin-import-report.png` });

    // Nothing is there yet
    expect((await page.request.get(`/api/cms/posts/note-${tag}-1/?preview=1`, { headers: H })).status()).toBe(404);

    // The old site is not a real one: leave its files out, keep everything as drafts
    await current.getByLabel(/Fetch images and files/).uncheck();
    await current.getByRole('button', { name: 'Start the import' }).click();
    await expect(current.getByRole('progressbar')).toBeVisible();
    await expect(current).toContainText('Finished', { timeout: 150_000 });
    await expect(current).toContainText('122 of 122: 122 added, 0 updated or matched, 0 skipped, 0 failed, 120 redirects');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/09-admin-import-finished.png` });

    // The posts are drafts, with clean text
    const post = await page.request.get(`/api/cms/posts/note-${tag}-120/?preview=1`, { headers: H });
    expect(post.status()).toBe(200);
    const data = ((await post.json()) as { data: { title: string; status: string; body: string; author: { slug: string } } }).data;
    expect(data).toMatchObject({ title: 'Harbor note 120', status: 'draft', author: { slug: `ada-${tag}` } });
    expect(data.body).toContain(`<p>Note 120 of ${tag}.</p>`);
    expect(data.body).not.toContain('<script');
    await page.goto('/content/posts');
    await expect(page.getByText(/Harbor note \d+/).first()).toBeVisible({ timeout: 30_000 });

    // The list of imports has it; its report can be deleted, and the posts stay
    await page.goto('/settings/import');
    await expect(page.getByText(`Old Harbor ${tag}`).first()).toBeVisible();
    await page.getByRole('button', { name: 'Open' }).first().click();
    await page.getByRole('button', { name: 'Delete this report' }).click();
    await expect(page.getByTestId('import-current')).toBeHidden();
    expect((await page.request.get(`/api/cms/posts/note-${tag}-1/?preview=1`, { headers: H })).status()).toBe(200);
  });
});
