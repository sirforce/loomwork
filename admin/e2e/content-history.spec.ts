import { deflateSync } from 'node:zlib';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { useEnvironment as switchTo } from './helpers';

/**
 * The History tab of the content editors (spec 083, step 1), in the browser: a page with rich text, a picture, a
 * reference, rows and sections is saved three times; its versions are listed, one is read, two are compared, one
 * is restored as a draft (the site stays as it is) and, in Production, restored and published with the tick. Then
 * what a Viewer sees, an item with one version, a post and a collection item, and a phone.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (made-up data).
 */
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';
const MAIL = process.env.E2E_MAIL_URL ?? 'http://localhost:3952';
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? 'e2e-admin@loomwork.local';
type Caught = { to: string | string[]; subject: string; text: string };
async function mailTo(request: APIRequestContext, to: string, subject: string): Promise<Caught> {
  let found: Caught | undefined;
  await expect.poll(async () => (found = ((await (await request.get(`${MAIL}/messages`)).json()) as { messages: Caught[] }).messages.filter((m) => [m.to].flat().includes(to) && m.subject.includes(subject)).pop()), { timeout: 30_000, message: `an email "${subject}" to ${to}` }).toBeTruthy();
  return found!;
}
const linkIn = (mail: Caught, part: string) => new RegExp(`https?://\\S*${part}\\S*`).exec(mail.text)![0]!.replace(/[)>.]+$/, '');
/** A picture is taken of what has finished moving: a dialog that is still fading in is half there */
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
/** For a picture of the tab: its tabs at the top of what is seen */
const frame = async (page: Page) => { if (SHOTS) await page.getByRole('tab', { name: 'History', exact: true }).evaluate((tab) => tab.scrollIntoView({ block: 'start' })); };

/** A small picture in one colour (a PNG made here: nothing is downloaded) */
function png(r: number, g: number, b: number, size = 96): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, Buffer.from([r, g, b]))]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

test.describe.configure({ mode: 'serial' });

test.describe('the History tab of the content editors', () => {
  const tag = Date.now().toString(36);
  const KEY = { component: `notice-${tag}`, collection: `guides-${tag}`, type: `tour-${tag}`, page: `fjord-walk-${tag}`, single: `only-once-${tag}`, post: `harbour-news-${tag}`, author: `ada-${tag}` };
  type Env = 'Development' | 'Production';
  const H: Partial<Record<Env, Record<string, string>>> = {};
  const pictures: Partial<Record<Env, { before: string; after: string }>> = {};
  /** The number of the guide (a collection item's number is given by the environment, not by the collection) */
  const guide: Partial<Record<Env, number>> = {};

  const ok = async (res: { status(): number; text(): Promise<string> }, what: string) => expect(res.status(), `${what}: ${await res.text()}`).toBeLessThan(300);
  const editorRead = async (page: Page, env: Env) => ((await (await page.request.get(`/api/cms/pages/${KEY.type}/${KEY.page}/?preview=1`, { headers: H[env]! })).json()) as { data: { version: number; status: string; has_unpublished_changes: boolean; fields: Record<string, unknown> } }).data;
  const siteRead = async (page: Page, env: Env) => ((await (await page.request.get(`/api/cms/pages/${KEY.type}/${KEY.page}/`, { headers: H[env]! })).json()) as { data: { fields: Record<string, unknown> } }).data;

  /** The model and a page with three versions: 1 a draft, 2 published, 3 a draft that waits over it */
  async function seed(page: Page, env: Env) {
    const { environmentId } = await switchTo(page, env);
    const h = (H[env] = { 'X-Loomwork-Environment': environmentId });
    const upload = async (name: string, colour: [number, number, number]) => {
      const res = await page.request.post('/api/cms/media/', { headers: h, multipart: { file: { name, mimeType: 'image/png', buffer: png(...colour) } } });
      expect(res.status(), await res.text()).toBe(201);
      return ((await res.json()) as { data: { url: string } }).data.url;
    };
    pictures[env] = { before: await upload('fjord-morning.png', [52, 110, 160]), after: await upload('fjord-evening.png', [214, 120, 60]) };

    await ok(await page.request.post('/api/cms/admin/components/', { headers: h, data: { key: KEY.component, name: 'Notice', fields: [{ key: 'heading', name: 'Heading', type: 'short_text' }, { key: 'urgent', name: 'Urgent', type: 'boolean' }] } }), 'component');
    await ok(await page.request.post('/api/cms/admin/collections/', { headers: h, data: { key: KEY.collection, name: 'Guides', schema: { fields: [{ key: 'full_name', name: 'Full name', type: 'short_text' }, { key: 'languages', name: 'Languages', type: 'short_text' }] } } }), 'collection');
    await ok(await page.request.post('/api/cms/content/', { headers: h, data: { key: KEY.collection, status: 'published', fields: { full_name: 'Ada Fjordheim', languages: 'Norwegian' } } }), 'guide');
    await expect.poll(async () => (guide[env] = ((await (await page.request.get(`/api/cms/content/${KEY.collection}/?preview=1`, { headers: h })).json()) as { data?: Record<string, Array<{ meta: { id: number } }>> }).data?.[KEY.collection]?.[0]?.meta.id), { timeout: 30_000 }).toBeTruthy();
    await ok(await page.request.patch(`/api/cms/content/${KEY.collection}/${guide[env]}/`, { headers: h, data: { status: 'published', fields: { languages: 'Norwegian, English' } } }), 'guide, again');
    await ok(await page.request.post('/api/cms/admin/page-types/', { headers: h, data: { name: `Tour ${tag}`, slug: KEY.type, schema: { fields: [
      { key: 'title', name: 'Title', type: 'short_text' },
      { key: 'body', name: 'Body', type: 'wysiwyg' },
      { key: 'photo', name: 'Photo', type: 'media' },
      { key: 'guide', name: 'Guide', type: 'reference', reference_type: 'collection', collection_key: KEY.collection },
      { key: 'stops', name: 'Stops', type: 'repeater', fields: [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'minutes', name: 'Minutes', type: 'number' }] },
      { key: 'sections', name: 'Sections', type: 'component_picker', components: [KEY.component] },
    ] } } }), 'page type');

    const first = { title: 'Fjord walk', body: '<h2>Day one</h2><p>We meet at the harbour at nine.</p>', photo: pictures[env]!.before, guide: guide[env], stops: [{ name: 'Harbour', minutes: 20 }], sections: [] };
    await ok(await page.request.post('/api/cms/pages/', { headers: h, data: { page_type: KEY.type, slug: KEY.page, status: 'draft', fields: first } }), 'page');
    await expect.poll(async () => (await editorRead(page, env)).version, { timeout: 30_000 }).toBe(1);
    await ok(await page.request.patch(`/api/cms/pages/${KEY.type}/${KEY.page}/`, { headers: h, data: { status: 'published', base_version: 1, fields: { body: '<h2>Day one</h2><p>We meet at the harbour at ten.</p><ul><li>Bring boots</li><li>Bring water</li></ul>', stops: [{ name: 'Harbour', minutes: 20 }, { name: 'Summit', minutes: 45 }] } } }), 'second save');
    await ok(await page.request.patch(`/api/cms/pages/${KEY.type}/${KEY.page}/`, { headers: h, data: { status: 'draft', base_version: 2, fields: { title: 'Fjord walk and summit', photo: pictures[env]!.after, sections: [{ type: KEY.component, fields: { heading: 'Closed in winter', urgent: true } }] } } }), 'third save');
    await expect.poll(async () => (await editorRead(page, env)).version, { timeout: 30_000 }).toBe(3);
  }

  const openHistory = async (page: Page, path = `/content/pages/${KEY.type}/${KEY.page}`) => {
    await page.goto(path);
    await page.getByRole('tab', { name: 'History', exact: true }).click();
    const list = page.getByRole('list', { name: 'Versions, newest first' });
    await expect(list).toBeVisible({ timeout: 30_000 });
    return list;
  };
  /** Restore waits for the editor: it holds the edit lock and has nothing unsaved (a tab closed just before gives the lock up within half a minute) */
  const restoreButton = async (page: Page, n: number) => {
    // (The one in the list: a version that is viewed or compared has a Restore of its own)
    const button = page.getByRole('list', { name: 'Versions, newest first' }).getByRole('button', { name: `Restore version ${n}`, exact: true });
    await expect(button).toBeEnabled({ timeout: 60_000 });
    return button;
  };

  // Leave the editor as a person does, by going elsewhere: the tab gives the edit lock up on its way out
  test.afterEach(async ({ page }) => {
    await page.goto('/content/pages').catch(() => undefined);
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  });

  test('lists the versions with who and when, shows one in full, and compares any two in words', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, 'Development');
    const list = await openHistory(page);
    const rows = list.getByRole('listitem');
    await expect(rows).toHaveCount(3);

    // Newest first: a draft over what is on the site, and the first draft
    await expect(rows.nth(0)).toContainText('Version 3');
    await expect(rows.nth(0)).toContainText('Newest');
    await expect(rows.nth(0)).toContainText('Draft');
    await expect(rows.nth(0)).toContainText(ADMIN);
    await expect(rows.nth(0)).toContainText('Changed from version 2: Title, Photo, Sections');
    await expect(rows.nth(1)).toContainText('On the site');
    await expect(rows.nth(1)).toContainText('Changed from version 1: Body, Stops');
    await expect(rows.nth(2)).toContainText('First version');
    // The newest is what the editor shows: there is nothing to compare it with or to restore
    await expect(rows.nth(0).getByRole('button', { name: /Restore|Compare/ })).toHaveCount(0);
    await frame(page);
    await shot(page, '01-history-tab-versions');

    // One version, read: reached and opened with the keyboard, and the panel takes it
    await page.getByRole('button', { name: 'View version 2', exact: true }).focus();
    await page.keyboard.press('Enter');
    const shown = page.getByRole('region', { name: 'Version 2', exact: true });
    await expect(shown).toContainText('We meet at the harbour at ten.');
    await expect(shown).toBeFocused();
    await expect(shown).toContainText('• Bring boots');
    await expect(shown).toContainText('Stop 2: Summit');
    await expect(shown).toContainText('Minutes: 45');
    // A reference by the title of what it points at
    await expect(shown).toContainText(`Ada Fjordheim (item ${guide.Development} in ${KEY.collection})`);
    // (Storage names an uploaded file by an id; the picture itself is shown beside it)
    await expect(shown).toContainText(/Picture [0-9a-f]{8} \(png\)/);
    await expect(shown.locator('img')).toHaveCount(1);
    expect(await shown.textContent()).not.toMatch(/<p>|<h2>|\{"|\[\{/);
    await shot(page, '02-history-view-a-version');
    await shown.getByRole('button', { name: 'Close' }).click();
    await expect(shown).toHaveCount(0);
    // The keyboard is back on the button that opened it
    await expect(page.getByRole('button', { name: 'View version 2', exact: true })).toBeFocused();

    // Two compared: the first against the newest, then any other two
    await page.getByRole('button', { name: 'Compare version 1 with the newest one', exact: true }).click();
    const comparison = page.getByRole('region', { name: 'Comparison' });
    await expect(comparison.getByRole('status')).toHaveText('5 fields differ: Title, Body, Photo, Stops, Sections', { timeout: 30_000 });
    await expect(comparison).toContainText('Version 1 (older)');
    await expect(comparison).toContainText('Version 3 (newer)');
    // What differs is marked with a sign and, within a line, in its words
    await expect(comparison.locator('[data-change="removed"]').first()).toContainText('−');
    await expect(comparison.locator('[data-change="added"] strong').filter({ hasText: 'ten.' })).toHaveCount(1);
    await expect(comparison.getByLabel('To', { exact: true }).locator('option[value="2"]')).toHaveText(/^Version 2 · on the site · /);
    await expect(comparison).toBeFocused();
    await expect(comparison.locator('del').filter({ hasText: 'We meet at the harbour at nine.' })).toHaveCount(1);
    await expect(comparison.locator('ins').filter({ hasText: 'We meet at the harbour at ten.' })).toHaveCount(1);
    await expect(comparison.locator('ins').filter({ hasText: 'Stop 2: Summit' })).toHaveCount(1);
    await expect(comparison.locator('ins').filter({ hasText: 'Section 1: Notice' })).toHaveCount(1);
    await expect(comparison.locator('ins').filter({ hasText: 'Heading: Closed in winter' })).toHaveCount(1);
    // What both have is not marked
    await expect(comparison.locator('ins, del').filter({ hasText: 'Day one' })).toHaveCount(0);
    expect(await comparison.textContent()).not.toMatch(/<p>|\{"|\[\{/);
    await shot(page, '03-history-compare-two-versions');
    await comparison.getByLabel('To', { exact: true }).selectOption('2');
    await expect(comparison).toContainText('2 fields differ: Body, Stops');
    await comparison.getByLabel('From', { exact: true }).selectOption('2');
    await expect(comparison).toContainText('Choose two different versions.');
    await comparison.getByRole('button', { name: 'Close' }).click();
    await expect(comparison).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Compare version 1 with the newest one', exact: true })).toBeFocused();
  });

  test('restores a version as a draft: the editor shows it, the site stays as it is', async ({ page }) => {
    test.setTimeout(180_000);
    await switchTo(page, 'Development');
    await openHistory(page);
    await (await restoreButton(page, 1)).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Restore version 1' })).toBeVisible();
    // A draft unless the person says otherwise, and no tick in Development
    await expect(dialog.getByRole('radio', { name: /Restore as a draft/ })).toBeChecked();
    await expect(dialog).toContainText('The site stays as it is. The content of version 1 becomes a new draft (version 4)');
    await expect(dialog).toContainText('Fields that change: Title, Body, Photo, Stops, Sections');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(dialog.getByTestId('restore-replaces')).toHaveText('The draft you have now (version 3) is replaced in the editor. It stays in the history, and you can restore it.');
    await shot(page, '04-history-restore-as-a-draft');
    // Escape closes it, nothing is restored, and the keyboard is back on the button
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Restore version 1', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('heading', { name: 'Restore version 1' })).toBeVisible();
    // Publishing instead is said in other words, compared with what is on the site
    await dialog.getByRole('radio', { name: /Restore and publish/ }).check();
    await expect(dialog).toContainText('The site changes straight away');
    await expect(dialog).toContainText('Fields that change: Body, Stops');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await dialog.getByRole('radio', { name: /Restore as a draft/ }).check();
    await dialog.getByRole('button', { name: 'Restore as a draft', exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });

    // The editor shows what was restored, and says what was done
    await expect(page.getByTestId('restored-notice')).toContainText('Version 1 is restored as a draft (version 4). It is in the Content tab now; the site has not changed.', { timeout: 30_000 });
    // The editor was drawn anew: the keyboard is on what says so
    await expect(page.getByTestId('restored-notice')).toBeFocused();
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Fjord walk');
    await expect(page.getByTestId('unpublished-changes')).toBeVisible();
    await shot(page, '05-history-restored-draft-in-the-editor');
    const draft = await editorRead(page, 'Development');
    expect(draft).toMatchObject({ version: 4, status: 'published', has_unpublished_changes: true });
    expect(draft.fields).toMatchObject({ title: 'Fjord walk', photo: pictures.Development!.before, stops: [{ name: 'Harbour', minutes: 20 }], sections: [] });
    // A site still gets version 2
    expect((await siteRead(page, 'Development')).fields).toMatchObject({ title: 'Fjord walk', stops: [{ name: 'Harbour', minutes: 20 }, { name: 'Summit', minutes: 45 }] });
    expect(String((await siteRead(page, 'Development')).fields.body)).toContain('at ten');

    // The history has it on top, and the next save from the editor is on top of it (no stale refusal)
    const list = await openHistory(page);
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await expect(list.getByRole('listitem').nth(0)).toContainText('Draft');
    await expect(list.getByRole('listitem').nth(1)).toContainText('Earlier draft');
    await expect(list.getByRole('listitem').nth(0)).toContainText('Restored from version 1');
    await page.getByRole('tab', { name: 'Content', exact: true }).click();
    await page.getByLabel('Title', { exact: true }).fill('Fjord walk, the short one');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await editorRead(page, 'Development')).version, { timeout: 30_000 }).toBe(5);
    await expect(page.getByTestId('stale-waiting')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('in Production, restore and publish needs the tick, changes the site, and is in the audit log without content', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, 'Production');
    await openHistory(page);
    await (await restoreButton(page, 1)).click();
    const dialog = page.getByRole('dialog');
    // A draft needs no tick here either
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await dialog.getByRole('radio', { name: /Restore and publish/ }).check();
    await expect(dialog).toContainText('The site changes straight away: visitors see the content of version 1 in place of what is on the site now (version 2).');
    const go = dialog.getByRole('button', { name: 'Restore and publish', exact: true });
    await expect(go).toBeDisabled();
    await expect(dialog.getByTestId('restore-tick-hint')).toHaveText('Tick the box above to confirm: this publishes to Production.');
    const tick = dialog.getByRole('checkbox', { name: /Publish to Production now/ });
    await expect(tick).toBeVisible();
    await expect(dialog).toContainText('Fields that change: Body, Stops');
    await shot(page, '06-history-restore-and-publish-production');
    await tick.check();
    await expect(go).toBeEnabled();
    await go.click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('restored-notice')).toContainText('Version 1 is restored and published (version 4). It is on the site and in the Content tab now.', { timeout: 30_000 });

    // On the site at once
    await expect.poll(async () => String((await siteRead(page, 'Production')).fields.body), { timeout: 30_000 }).toContain('at nine');
    expect(await editorRead(page, 'Production')).toMatchObject({ version: 4, status: 'published', has_unpublished_changes: false });
    const list = await openHistory(page);
    await expect(list.getByRole('listitem').nth(0)).toContainText('On the site');
    await expect(list.getByRole('listitem').nth(0)).toContainText('Restored from version 1');
    await expect(list.getByRole('listitem').nth(2)).toContainText('Was on the site');
    await frame(page);
    await shot(page, '07-history-after-publishing-a-restore');

    // Recorded: who, which versions, the names of the fields. Never what they said
    type Entry = { action: string; actor?: { label?: string }; metadata?: Record<string, unknown> };
    let entry: Entry | undefined;
    await expect.poll(async () => (entry = ((await (await page.request.get('/api/cms/admin/audit/?action=content.version.restored&page_size=20', { headers: H.Production! })).json()) as { data: Entry[] }).data[0]), { timeout: 30_000 }).toBeTruthy();
    expect(entry!.metadata).toMatchObject({ restored_version: 1, new_version: 4, restore_as: 'published' });
    expect(JSON.stringify(entry)).toContain(ADMIN);
    expect(JSON.stringify(entry)).not.toMatch(/harbour at|Bring boots|Closed in winter/);
  });

  test('a Viewer reads the history and compares, and cannot restore', async ({ page, browser, request }) => {
    test.setTimeout(180_000);
    const { tenantId } = await switchTo(page, 'Development');
    const email = `viewer-${tag}@example.com`;
    await request.delete(`${MAIL}/messages`);
    expect((await page.request.post(`/api/tenants/${tenantId}/invites`, { data: { email, role: 'VIEWER' } })).status()).toBe(201);
    const invite = linkIn(await mailTo(request, email, 'invited'), '/invite/');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const viewer = await context.newPage();
    expect((await context.request.post('/api/auth/sign-up/email', { data: { email, password: 'viewer-password-not-secret-123', name: 'Vic Viewer' } })).ok()).toBeTruthy();
    await viewer.goto(linkIn(await mailTo(request, email, 'Verify your email'), '/api/auth/verify-email'));
    expect((await context.request.post(`/api/invites/${invite.split('/invite/')[1]}/accept`)).ok()).toBeTruthy();
    const { environmentId } = await switchTo(viewer, 'Development');

    const list = await openHistory(viewer);
    await expect(list.getByRole('listitem').first()).toContainText('Version 5');
    await expect(viewer.getByText('Editors can restore a version.')).toBeVisible();
    await expect(viewer.getByRole('button', { name: /^Restore/ })).toHaveCount(0);
    await viewer.getByRole('button', { name: 'View version 2', exact: true }).click();
    await expect(viewer.getByRole('region', { name: 'Version 2', exact: true })).toContainText('Stop 2: Summit');
    await viewer.getByRole('button', { name: 'Compare version 2 with the newest one', exact: true }).click();
    await expect(viewer.getByRole('region', { name: 'Comparison' })).toContainText(/fields? differ/, { timeout: 30_000 });
    await shot(viewer, '08-history-as-a-viewer');
    // And the server refuses what the screen does not offer
    const id = ((await (await context.request.get(`/api/cms/admin/content-items/?type=page&page_type=${KEY.type}&slug=${KEY.page}`, { headers: { 'X-Loomwork-Environment': environmentId } })).json()) as { data: Array<{ id: string }> }).data[0]!.id;
    const refused = await context.request.post(`/api/cms/content/page/${id}/versions/1/restore/`, { headers: { 'X-Loomwork-Environment': environmentId }, data: { restore_as: 'draft' } });
    expect(refused.status()).toBe(403);
    expect((await editorRead(page, 'Development')).version).toBe(5);
    await context.close();
  });

  test('an item with one version says so; a collection item and a post have their history too', async ({ page }) => {
    test.setTimeout(180_000);
    await switchTo(page, 'Development');
    const h = H.Development!;
    // One version: nothing to compare or restore
    await ok(await page.request.post('/api/cms/pages/', { headers: h, data: { page_type: KEY.type, slug: KEY.single, status: 'draft', fields: { title: 'Only once', body: '<p>Saved once.</p>' } } }), 'a page saved once');
    await expect.poll(async () => (await page.request.get(`/api/cms/pages/${KEY.type}/${KEY.single}/?preview=1`, { headers: h })).status(), { timeout: 30_000 }).toBe(200);
    const single = await openHistory(page, `/content/pages/${KEY.type}/${KEY.single}`);
    await expect(single.getByRole('listitem')).toHaveCount(1);
    await expect(page.getByTestId('history-single')).toContainText('This is the only version.');
    await expect(page.getByRole('button', { name: /^(Restore|Compare)/ })).toHaveCount(0);
    await frame(page);
    await shot(page, '09-history-one-version');

    // A collection item: two versions, the first restored as a draft
    const item = await openHistory(page, `/content/collections/${KEY.collection}/${guide.Development}`);
    await expect(item.getByRole('listitem')).toHaveCount(2);
    await expect(item.getByRole('listitem').nth(0)).toContainText('Changed from version 1: Languages');
    await frame(page);
    await shot(page, '14-history-of-a-collection-item');
    await (await restoreButton(page, 1)).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore as a draft', exact: true }).click();
    await expect(page.getByTestId('restored-notice')).toContainText('Version 1 is restored as a draft (version 3).', { timeout: 30_000 });
    await expect(page.getByLabel('Languages', { exact: true })).toHaveValue('Norwegian');
    const live = ((await (await page.request.get(`/api/cms/content/${KEY.collection}/`, { headers: h })).json()) as { data: Record<string, Array<{ languages: string }>> }).data[KEY.collection]![0]!;
    expect(live.languages).toBe('Norwegian, English');

    // A post: its own fields by their names, restored and published in Development without a tick
    // (An author comes in with a package: there is no route that makes one)
    const author = { slug: KEY.author, first_name: 'Ada', last_name: 'Fjordheim', email: null, bio: null, title: null, profile_image: null, social: { linkedin: null, twitter: null, facebook: null, instagram: null, pinterest: null } };
    await ok(await page.request.post('/api/cms/admin/import/', { headers: h, data: { mode: 'merge', package: { format: 'loomwork-package', version: 1, exported_at: new Date().toISOString(), source: { name: 'History test', slug: 'history-test' }, scope: { kind: 'selection', items: ['posts'] }, page_types: [], collections: [], authors: [author], categories: [], tags: [], pages: [], posts: [], collection_items: [], media: [] } } }), 'author');
    await ok(await page.request.post('/api/cms/posts/', { headers: h, data: { slug: KEY.post, title: 'Harbour news', body: '<p>The ferry runs on Sundays.</p>', summary: 'Sunday ferries', status: 'published', author: KEY.author } }), 'post');
    await expect.poll(async () => (await page.request.get(`/api/cms/posts/${KEY.post}/?preview=1`, { headers: h })).status(), { timeout: 30_000 }).toBe(200);
    await ok(await page.request.patch(`/api/cms/posts/${KEY.post}/`, { headers: h, data: { status: 'published', title: 'Harbour news, updated', body: '<p>The ferry runs every day.</p>' } }), 'post, again');
    const post = await openHistory(page, `/content/posts/${KEY.post}`);
    await expect(post.getByRole('listitem')).toHaveCount(2);
    await page.getByRole('button', { name: 'Compare version 1 with the newest one', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Comparison' })).toContainText('2 fields differ: Title, Body', { timeout: 30_000 });
    await shot(page, '15-history-of-a-post');
    await (await restoreButton(page, 1)).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('A post’s author, categories and tags are not part of a version');
    await dialog.getByRole('radio', { name: /Restore and publish/ }).check();
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Restore and publish', exact: true }).click();
    await expect(page.getByTestId('restored-notice')).toContainText('Version 1 is restored and published (version 3).', { timeout: 30_000 });
    await expect.poll(async () => ((await (await page.request.get(`/api/cms/posts/${KEY.post}/`, { headers: h })).json()) as { data: { title: string; body: string } }).data, { timeout: 30_000 }).toMatchObject({ title: 'Harbour news', body: '<p>The ferry runs on Sundays.</p>' });
  });

  test('a long history is read twenty at a time, and Restore says why it waits while the editor is saving', async ({ page }) => {
    test.setTimeout(240_000);
    await switchTo(page, 'Development');
    const h = H.Development!;
    const slug = `long-story-${tag}`;
    await ok(await page.request.post('/api/cms/pages/', { headers: h, data: { page_type: KEY.type, slug, status: 'draft', fields: { title: 'A long story', body: '<p>Chapter 1</p>' } } }), 'a page with a long history');
    await expect.poll(async () => (await page.request.get(`/api/cms/pages/${KEY.type}/${slug}/?preview=1`, { headers: h })).status(), { timeout: 30_000 }).toBe(200);
    for (let n = 2; n <= 23; n++) await ok(await page.request.patch(`/api/cms/pages/${KEY.type}/${slug}/`, { headers: h, data: { status: 'draft', base_version: n - 1, fields: { body: `<p>Chapter ${n}</p>` } } }), `save ${n}`);

    // A change that is not saved yet: Restore is off, says why, and can still be reached and asked
    await page.goto(`/content/pages/${KEY.type}/${slug}`);
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('A long story');
    await page.getByLabel('Title', { exact: true }).fill('A long story, retold');
    await page.getByRole('tab', { name: 'History', exact: true }).click();
    const reason = page.getByTestId('history-blocked');
    await expect(reason).toHaveText('Your changes are still being saved. You can restore a version as soon as they are saved.');
    const off = page.getByRole('button', { name: 'Restore version 22', exact: true });
    await expect(off).toHaveAttribute('aria-disabled', 'true');
    await off.focus();
    await page.keyboard.press('Enter');
    await expect(reason).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await frame(page);
    await shot(page, '13-history-restore-waits-for-a-save');
    // Saved: the reason goes, and Restore works
    await expect(reason).toHaveCount(0, { timeout: 30_000 });

    // Twenty at a time, with how many there are
    const list = await openHistory(page, `/content/pages/${KEY.type}/${slug}`);
    await expect(list.getByRole('listitem')).toHaveCount(20);
    await expect(page.getByTestId('history-count')).toHaveText('Showing 20 of 24');
    await expect(list.getByRole('listitem').first()).toContainText('Version 24');
    // Twenty-odd saves in a few seconds: those that share a minute are told apart by their seconds
    expect(await list.locator('time').filter({ hasText: /\d:\d{2}:\d{2}/ }).count()).toBeGreaterThan(1);
    await page.getByRole('button', { name: 'Show older versions' }).click();
    await expect(list.getByRole('listitem')).toHaveCount(24);
    await expect(page.getByTestId('history-count')).toHaveText('Showing 24 of 24');
    await expect(page.getByRole('button', { name: 'Show older versions' })).toHaveCount(0);
    await expect(list.getByRole('listitem').last()).toContainText('First version');
    // An old one, from the second page, compared and restored
    await page.getByRole('button', { name: 'Compare version 2 with the newest one', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Comparison' }).getByRole('status')).toHaveText('2 fields differ: Title, Body', { timeout: 30_000 });
    await page.getByRole('region', { name: 'Comparison' }).getByRole('button', { name: 'Restore version 2', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore as a draft', exact: true }).click();
    await expect(page.getByTestId('restored-notice')).toContainText('Version 2 is restored as a draft (version 25).', { timeout: 30_000 });
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('A long story');
  });

  test('on a phone everything fits and can be pressed', async ({ page }) => {
    test.setTimeout(120_000);
    await switchTo(page, 'Development');
    await page.setViewportSize({ width: 390, height: 844 });
    const list = await openHistory(page);
    await expect(list.getByRole('listitem').first()).toBeVisible();
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await fits();
    for (const button of await page.getByTestId('content-history').getByRole('button').all()) expect((await button.boundingBox())!.height, await button.textContent() ?? '').toBeGreaterThanOrEqual(44);
    await frame(page);
    await shot(page, '10-history-on-a-phone');

    await page.getByRole('button', { name: 'Compare version 2 with the newest one', exact: true }).click();
    const comparison = page.getByRole('region', { name: 'Comparison' });
    await expect(comparison).toContainText('3 fields differ: Title, Body, Stops', { timeout: 30_000 });
    await fits();
    await expect(comparison.getByLabel('From', { exact: true })).toBeVisible();
    await shot(page, '11-history-compare-on-a-phone');
    await comparison.getByRole('button', { name: 'Close' }).click();

    await (await restoreButton(page, 2)).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('radio', { name: /Restore as a draft/ })).toBeChecked();
    // (Measured once the dialog has finished opening: it grows into place)
    for (const button of await dialog.getByRole('button', { name: /Restore|Cancel/ }).all()) await expect.poll(async () => (await button.boundingBox())!.height, { timeout: 5_000 }).toBeGreaterThanOrEqual(44);
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await shot(page, '12-history-restore-on-a-phone');
    // Escape closes it and nothing is restored
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect((await editorRead(page, 'Development')).version).toBe(5);
  });
});
