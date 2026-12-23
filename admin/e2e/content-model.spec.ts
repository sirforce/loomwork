import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Settings → Content model (spec 079), in the browser: a site's model is built by hand in an environment that has
 * none of it (a component, a collection, a page type that uses both), a page is filled in with it and published,
 * and then the model changes under it: a field is renamed, one is removed, and an older version is restored.
 * Then what protects a person's work (unsaved changes, a save made on an older version), what is asked outside
 * Development, and what someone who is not an Admin sees.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (made-up data).
 */
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';
const MAIL = process.env.E2E_MAIL_URL ?? 'http://localhost:3952';
type Caught = { to: string | string[]; subject: string; text: string };
async function mailTo(request: APIRequestContext, to: string, subject: string): Promise<Caught> {
  let found: Caught | undefined;
  await expect.poll(async () => (found = ((await (await request.get(`${MAIL}/messages`)).json()) as { messages: Caught[] }).messages.filter((m) => [m.to].flat().includes(to) && m.subject.includes(subject)).pop()), { timeout: 30_000, message: `an email "${subject}" to ${to}` }).toBeTruthy();
  return found!;
}
const linkIn = (mail: Caught, part: string) => new RegExp(`https?://\\S*${part}\\S*`).exec(mail.text)![0]!.replace(/[)>.]+$/, '');
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

test.describe.configure({ mode: 'serial' });

test.describe('the content model screen', () => {
  const tag = Date.now().toString(36);
  const KEY = { component: `notice-${tag}`, collection: `guides-${tag}`, type: `tour-${tag}`, page: `fjord-${tag}` };
  let H: Record<string, string>;

  const create = async (page: Page, list: string, one: string, name: string, key: string) => {
    await page.goto('/settings/content-model');
    await page.getByRole('button', { name: new RegExp(`^${list}`) }).click();
    // (When there is none yet, the empty list offers it too)
    await page.getByRole('button', { name: `New ${one}` }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByLabel(one === 'page type' ? 'Slug' : 'Key').fill(key);
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  };
  /** Adds a field and leaves its settings open; gives back the row */
  const add = async (page: Page, kind: string, label: string, into = 'Add a field') => {
    await page.getByRole('button', { name: into, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${kind}`) }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const row = page.locator('li[data-field=""]').last();
    // The new field's label has the keyboard
    await expect(row.getByLabel('Label', { exact: true })).toBeFocused();
    await row.getByLabel('Label', { exact: true }).fill(label);
    return page.locator(`li[data-field="${label.toLowerCase().replace(/ /g, '_')}"]`).last();
  };
  const save = async (page: Page, expected?: RegExp) => {
    await page.getByRole('button', { name: 'Review and save' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({ timeout: 30_000 });
    if (expected) await expect(dialog.getByText(expected)).toBeVisible();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0);
    await expect(page.getByText('Your changes are saved.')).toBeVisible();
  };
  const fieldsOf = async (page: Page) => {
    const res = await page.request.get(`/api/cms/pages/${KEY.type}/${KEY.page}/`, { headers: H });
    expect(res.status()).toBe(200);
    return (await res.json()).data.fields as Record<string, unknown>;
  };
  const open = async (page: Page, kind = 'page-types', key = KEY.type) => { await page.goto(`/settings/content-model/${kind}/${key}`); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); };

  test.beforeEach(async ({ page }) => {
    H = { 'X-Loomwork-Environment': (await useEnvironment(page, 'Development')).environmentId };
  });
  // Leave the editor as a person does, by going elsewhere: the tab says so on its way out (spec 079 §6). A browser
  // that is simply ended says nothing, and whoever opens the type next reads for up to thirty seconds.
  test.afterEach(async ({ page }) => {
    await page.goto('/settings/content-model').catch(() => undefined);
    await page.getByRole('heading', { level: 1, name: 'Content model' }).waitFor({ timeout: 15_000 }).catch(() => undefined);
  });

  test('builds a component, a collection and a page type, and an editor fills a page in', async ({ page }) => {
    test.setTimeout(180_000);
    await create(page, 'Components', 'component', 'Notice', KEY.component);
    await add(page, 'Short text', 'Heading');
    await save(page);

    await create(page, 'Collections', 'collection', 'Guides', KEY.collection);
    const guide = await add(page, 'Short text', 'Full name');
    await guide.getByLabel(/Needed before/).check();
    await save(page);
    expect((await page.request.post('/api/cms/content/', { headers: H, data: { key: KEY.collection, status: 'published', fields: { full_name: 'Ada' } } })).status()).toBeLessThan(300);

    await create(page, 'Page types', 'page type', 'Tour', KEY.type);
    await add(page, 'Short text', 'Title');
    const level = await add(page, 'Dropdown', 'Level');
    for (const [i, choice] of ['Easy', 'Hard'].entries()) {
      await level.getByRole('button', { name: 'Add a choice' }).click();
      await level.getByLabel(`Choice ${i + 1}: label`).pressSequentially(choice);
      await expect(level.getByLabel(`Choice ${i + 1}: value`)).toHaveValue(choice);
    }
    const led = await add(page, 'Reference', 'Led by');
    await led.getByLabel('Points to').selectOption({ label: `Guides (${KEY.collection})` });
    const stops = await add(page, 'Repeater', 'Stops');
    await add(page, 'Short text', 'Place', 'Add a field to Stops');
    await expect(stops.locator('li[data-field="place"]')).toBeVisible();
    const blocks = await add(page, 'Component picker', 'Blocks');
    await blocks.getByLabel(KEY.component).check();
    await shot(page, '10-content-model-editor');
    await page.getByRole('tab', { name: 'Form preview' }).click();
    await expect(page.getByRole('tabpanel').getByText('Level', { exact: true })).toBeVisible();
    await shot(page, '10-content-model-preview');
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.getByLabel('Address on your site').fill(`/${KEY.type}/{slug}`);
    await save(page);
    // The save leaves the person where they were, and shows the way to the content
    await expect(page.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('link', { name: 'Make the first page' })).toHaveAttribute('href', `/content/pages?type=${KEY.type}`);

    // An editor's page of the new type
    const made = await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: KEY.type, slug: KEY.page, status: 'draft', fields: { title: 'Fjord' } } });
    expect(made.status()).toBeLessThan(300);
    await page.goto(`/content/pages/${KEY.type}/${KEY.page}`);
    await expect(page.getByLabel('Title', { exact: true }).first()).toHaveValue('Fjord');
    await expect(page.getByText('Led by').first()).toBeVisible();
    await page.getByLabel('Title', { exact: true }).first().fill('Fjord by boat');
    await page.getByRole('button', { name: /^Publish/ }).first().click();
    await expect(async () => expect((await page.request.get(`/api/cms/pages/${KEY.type}/${KEY.page}/`, { headers: H })).status()).toBe(200)).toPass({ timeout: 30_000 });
    expect((await fieldsOf(page)).title).toBe('Fjord by boat');
    const filled = { title: 'Fjord by boat', level: 'Easy', stops: [{ place: 'Quay' }], blocks: [{ type: KEY.component, fields: { heading: 'Bring a coat' } }] };
    expect((await page.request.patch(`/api/cms/pages/${KEY.type}/${KEY.page}/`, { headers: H, data: { status: 'published', fields: filled } })).status()).toBeLessThan(300);
    await expect(async () => expect(await fieldsOf(page)).toMatchObject(filled)).toPass({ timeout: 30_000 });
  });

  test('a renamed field takes its content along, a removed one can be put back, and a version restored', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    await expect(page.locator('li[data-field="level"]').getByText('filled in on 1')).toBeVisible();
    await page.locator('li[data-field="level"]').getByRole('button', { name: /^Level/ }).click();
    await page.locator('li[data-field="level"]').getByLabel('Key', { exact: true }).fill('difficulty');
    await page.locator('li[data-field="title"]').getByRole('button', { name: 'Move down: Title' }).click();
    await save(page, /becomes “difficulty”. Its value moves in 1 item/);
    expect(await fieldsOf(page)).toMatchObject({ difficulty: 'Easy' });

    await page.locator('li[data-field="stops"]').getByRole('button', { name: 'Remove: Stops' }).click();
    await save(page, /leaves 1 item. The values are kept/);
    expect(await fieldsOf(page)).not.toHaveProperty('stops');
    // Its key is taken by a new field in the meantime: it comes back under another one
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await add(page, 'Short text', 'Stops');
    await save(page);
    await page.getByRole('tab', { name: 'Removed fields' }).click();
    await page.getByRole('button', { name: 'Put back stops' }).click();
    await expect(page.getByRole('tabpanel').getByRole('alert')).toHaveText('There is a field “stops” now. Put this one back under another key.');
    const other = page.getByLabel('Put it back under another key');
    await expect(other).toBeFocused();
    await other.fill('Old stops');
    await expect(page.getByRole('tabpanel').getByRole('button', { name: 'Put back', exact: true })).toBeDisabled();
    await other.fill('old_stops');
    await page.getByRole('tabpanel').getByRole('button', { name: 'Put back', exact: true }).click();
    await expect(page.getByText('“old_stops” is back, at the end of the fields it was in.')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await expect(page.locator('li[data-field="old_stops"]')).toBeVisible();
    expect(await fieldsOf(page)).toMatchObject({ old_stops: [{ place: 'Quay' }] });

    await page.getByRole('tab', { name: 'History' }).click();
    await page.getByRole('button', { name: /^Compare version 2 / }).click();
    await expect(page.getByRole('region', { name: 'Comparison' }).getByText('Renamed “level” to “difficulty”')).toBeVisible();
    await shot(page, '10-content-model-history');
    await page.getByRole('button', { name: 'Restore version 2', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click({ timeout: 30_000 });
    await expect(page.getByText('Version 2 is restored.')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await expect(page.locator('li[data-field="level"]')).toBeVisible();
    expect(await fieldsOf(page)).toMatchObject({ level: 'Easy', title: 'Fjord by boat', stops: [{ place: 'Quay' }] });
  });

  test('a component is renamed with the blocks that use it, and a change made to an older version is refused', async ({ page }) => {
    await open(page, 'components', KEY.component);
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.getByLabel('Key', { exact: true }).fill(`alert-${tag}`);
    await page.getByRole('button', { name: 'Rename…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
    await expect(page).toHaveURL(new RegExp(`components/alert-${tag}`));
    expect((await fieldsOf(page)).blocks).toMatchObject([{ type: `alert-${tag}`, fields: { heading: 'Bring a coat' } }]);

    // Without word of it: this tab's stream of who is here and what was saved does not arrive (the test below has
    // it), so that the refusal itself is what protects
    await page.route('**/presence/stream/**', (route) => route.abort());
    await open(page);
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Sea tour');
    // Meanwhile it is changed elsewhere (a script, or a tab that took over)
    const types = ((await (await page.request.get('/api/cms/admin/page-types/', { headers: H })).json()) as { data: Array<{ id: string; slug: string; version: number }> }).data;
    const type = types.find((t) => t.slug === KEY.type)!;
    const elsewhere = await page.request.patch(`/api/cms/admin/page-types/${type.id}`, { headers: H, data: { name: 'Boat tour', base_version: type.version } });
    expect(elsewhere.status(), await elsewhere.text()).toBe(200);
    await page.getByRole('button', { name: 'Review and save' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click({ timeout: 30_000 });
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('saved a newer version while you were editing. Nothing was saved.');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    // Said in the bar, where the person is; nothing can be saved over the newer version; and what would be lost is listed
    const bar = page.getByRole('region', { name: 'Unsaved changes' });
    await expect(bar).toContainText('Someone saved a newer version. Your changes are still here');
    await expect(bar.getByRole('button', { name: 'Review and save' })).toBeDisabled();
    await bar.getByRole('button', { name: /load the newest version/ }).click();
    await expect(page.getByRole('dialog').getByText('Changed the name or the settings')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Discard and load the newest version' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Boat tour' })).toBeVisible();
  });

  test('dragging changes the order, and on a phone everything fits and can be pressed', async ({ page }) => {
    await open(page);
    const names = () => page.getByRole('list', { name: 'Fields', exact: true }).locator('> li').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-field')));
    const before = await names();
    const handle = page.getByRole('button', { name: /^Drag to reorder/ }).first();
    await handle.focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    await page.keyboard.press('Space');
    await expect(async () => expect(await names()).toEqual([before[1], before[0], ...before.slice(2)])).toPass();
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Discard' }).click();
    await expect(async () => expect(await names()).toEqual(before)).toPass();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: /^Level/ }).click();
    for (const tab of ['Fields', 'Form preview', 'Settings', 'Removed fields', 'History']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), tab).toBe(true);
      const small = await page.getByRole('tabpanel').locator('button:visible, a:visible, input:visible, select:visible').evaluateAll((all) =>
        all.filter((e) => e.getAttribute('role') !== 'checkbox' && !e.closest('label') && e.tagName !== 'A' && e.getBoundingClientRect().height < 43.5).map((e) => e.getAttribute('aria-label') ?? e.textContent));
      if (tab !== 'Form preview') expect(small, tab).toEqual([]);
      await shot(page, `10-content-model-phone-${tab.toLowerCase().replace(/ /g, '-')}`);
    }
    await page.goto('/settings/content-model');
    await expect(page.getByRole('link', { name: new RegExp(KEY.type) })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });

  test('unsaved changes are asked about before Back, another environment or another workspace shows', async ({ page }) => {
    // Arrived by the list's link, as a person does: Back is then a step inside the app
    await page.goto('/settings/content-model');
    await page.getByRole('link', { name: new RegExp(KEY.type) }).click();
    const title = page.locator('li[data-field="title"]');
    await expect(title).toBeVisible();
    await expect(title.getByText(/filled in on|no values yet/)).toBeVisible();
    await title.getByRole('button', { name: /^Title/ }).click();
    await title.getByLabel('Help text').fill('Not saved yet');
    const asked: string[] = [];
    let stay = true;
    page.on('dialog', (d) => { asked.push(d.message()); void (stay ? d.dismiss() : d.accept()); });

    await page.evaluate(() => history.back());
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toBe('You have changes that are not saved. Leave without saving them?');
    await expect(page).toHaveURL(new RegExp(`page-types/${KEY.type}$`));
    await expect(title.getByLabel('Help text')).toHaveValue('Not saved yet');

    await page.getByRole('button', { name: /Development/ }).first().click();
    await page.getByRole('menuitem', { name: /Staging/ }).click();
    await expect.poll(() => asked.length).toBe(2);
    await expect(page.getByRole('button', { name: /Development/ }).first()).toBeVisible();
    await expect(title.getByLabel('Help text')).toHaveValue('Not saved yet');

    await page.locator('[data-tenant-switcher]').first().click();
    await expect.poll(() => asked.length).toBe(3);
    await expect(page).toHaveURL(new RegExp(`page-types/${KEY.type}$`));
    await expect(title.getByLabel('Help text')).toHaveValue('Not saved yet');

    // Leaving on purpose works
    stay = false;
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(/settings\/content-model(\?show=page-types)?$/);
  });

  test('outside Development, making, changing and deleting are confirmed', async ({ page }) => {
    await useEnvironment(page, 'Production');
    const slug = `offer-${tag}`;
    await page.goto('/settings/content-model');
    await expect(page.getByText('This is Production. Usually you make changes in Development and bring them here with Copy and sync.')).toBeVisible();
    await page.getByRole('button', { name: 'New page type' }).first().click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name').fill('Offer');
    await dialog.getByLabel('Slug').fill(slug);
    await expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled();
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Offer' })).toBeVisible();

    await add(page, 'Short text', 'Title');
    await page.getByRole('button', { name: 'Review and save' }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/Change Production directly/)).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Your changes are saved.')).toBeVisible({ timeout: 30_000 });

    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.getByRole('region', { name: 'Delete' }).getByRole('button', { name: 'Delete', exact: true }).click();
    const ask = page.getByRole('alertdialog');
    await ask.getByRole('textbox').fill(slug);
    await expect(ask.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
    await ask.getByRole('checkbox').check();
    await ask.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page).toHaveURL(/settings\/content-model\?show=page-types$/);
    await expect(page.getByRole('link', { name: new RegExp(slug) })).toHaveCount(0);
  });

  test('two Admins on one page type: the second reads and takes over, the first is told, and a save reaches the other', async ({ page, browser, request }) => {
    test.setTimeout(240_000);
    const { tenantId } = await useEnvironment(page, 'Development');
    const email = `robin-${tag}@example.com`;
    const me = process.env.E2E_ADMIN_EMAIL ?? 'e2e-admin@loomwork.local';

    // A colleague who may change the model too
    await request.delete(`${MAIL}/messages`);
    expect((await page.request.post(`/api/tenants/${tenantId}/invites`, { data: { email, role: 'ADMIN' } })).status()).toBe(201);
    const invite = linkIn(await mailTo(request, email, 'invited'), '/invite/');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const robin = await context.newPage();
    expect((await context.request.post('/api/auth/sign-up/email', { data: { email, password: 'admin-password-not-secret-123', name: 'Robin Admin' } })).ok()).toBeTruthy();
    await robin.goto(linkIn(await mailTo(request, email, 'Verify your email'), '/api/auth/verify-email'));
    expect((await context.request.post(`/api/invites/${invite.split('/invite/')[1]}/accept`)).ok()).toBeTruthy();
    await useEnvironment(robin, 'Development');

    // A page type of its own
    const slug = `ferry-${tag}`;
    const made = await page.request.post('/api/cms/admin/page-types/', { headers: H, data: { name: 'Ferry', slug, schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }, { key: 'pier', name: 'Pier', type: 'short_text' }] } } });
    expect(made.status(), await made.text()).toBe(201);
    const id = ((await made.json()) as { data: { id: string } }).data.id;
    const presence = async () => ((await (await page.request.get(`/api/cms/admin/page-types/${id}/presence/`, { headers: H })).json()) as { data: { present: Array<{ who: { name: string } }>; lock: { who: { name: string } } | null } }).data;

    // The first opens it and holds the lock
    await open(page, 'page-types', slug);
    await expect.poll(async () => (await presence()).lock?.who.name, { timeout: 30_000 }).toBe(me);
    await expect(page.getByTestId('editing-banner')).toHaveCount(0);

    // The second opens it: told who is editing, and read-only
    await open(robin, 'page-types', slug);
    const robinBanner = robin.getByTestId('editing-banner');
    await expect(robinBanner).toContainText(`${me} is editing this page type. You are reading it; your editor is read-only.`, { timeout: 30_000 });
    await expect(robin.getByRole('button', { name: /Add a field|^Remove|^Move|^Drag/ })).toHaveCount(0);
    await robin.locator('li[data-field="pier"]').getByRole('button', { name: /^Pier/ }).click();
    await expect(robin.locator('li[data-field="pier"]').getByLabel('Label', { exact: true })).toBeDisabled();
    // (It is their turn that is missing, not their rights)
    await expect(robin.getByText(/only Admins can change it/)).toHaveCount(0);
    // And the first sees the second arrive
    await expect(page.getByTestId('editing-banner')).toContainText(`${email} is also here`, { timeout: 30_000 });
    await shot(robin, '079-model-someone-is-editing');

    // The second takes over; the first is told and reads
    await robinBanner.getByRole('button', { name: 'Take over' }).click();
    await expect(robin.getByRole('button', { name: 'Add a field', exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(robin.locator('li[data-field="pier"]').getByLabel('Label', { exact: true })).toBeEnabled();
    const pageBanner = page.getByTestId('editing-banner');
    await expect(pageBanner).toContainText(`${email} took over editing from you.`, { timeout: 30_000 });
    await expect(pageBanner).toContainText(`${email} is editing this page type.`);
    await expect(page.getByRole('button', { name: /Add a field|^Remove|^Move|^Drag/ })).toHaveCount(0);
    await expect.poll(async () => (await presence()).lock?.who.name, { timeout: 30_000 }).toBe(email);
    await shot(page, '079-model-taken-over');
    // In the audit log, once; no heartbeat is
    await expect
      .poll(async () => ((await (await page.request.get('/api/cms/admin/audit/?action=schema.page_type&page_size=50', { headers: H })).json()) as { data: Array<{ action: string; resource: { id: string } }> }).data.filter((e) => e.resource.id === id && /lock|presence/.test(e.action)).map((e) => e.action), { timeout: 30_000 })
      .toEqual(['schema.page_type.lock_taken_over']);

    // The first takes it back, changes the type and saves: the second is told, and offered the new version
    await pageBanner.getByRole('button', { name: 'Take over' }).click();
    await expect(page.getByRole('button', { name: 'Add a field', exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(robinBanner).toContainText(`${me} took over editing from you.`, { timeout: 30_000 });
    await page.locator('li[data-field="pier"]').getByRole('button', { name: /^Pier/ }).click();
    await page.locator('li[data-field="pier"]').getByLabel('Label', { exact: true }).fill('Pier number');
    await save(page);
    // (The one who saved is not told of their own save)
    await expect(page.getByText(/saved a newer version/)).toHaveCount(0);
    await expect(robinBanner).toContainText(`${me} saved a newer version of this page type. What you see is older.`, { timeout: 30_000 });
    await expect(robin.locator('li[data-field="pier"]').getByRole('button', { name: /^Pier/ })).not.toContainText('Pier number');
    await shot(robin, '079-model-newer-version');
    await robinBanner.getByRole('button', { name: 'Load the newest' }).click();
    await expect(robin.locator('li[data-field="pier"]').getByRole('button', { name: /^Pier number/ })).toBeVisible({ timeout: 30_000 });
    await expect(robin.getByText('This is the newest version.')).toBeVisible();
    await expect(robin.getByText(/saved a newer version/)).toHaveCount(0);

    // The first goes elsewhere: gone from the type at once, and the lock is the second's with their next heartbeat
    await page.goto('/settings/content-model');
    await expect.poll(async () => (await presence()).present.map((p) => p.who.name), { timeout: 30_000 }).toEqual([email]);
    await expect.poll(async () => (await presence()).lock?.who.name, { timeout: 30_000 }).toBe(email);
    await expect(robin.getByRole('button', { name: 'Add a field', exact: true })).toBeVisible({ timeout: 30_000 });
    await context.close();
    await expect.poll(async () => (await presence()).present.length, { timeout: 45_000 }).toBe(0);
    expect((await page.request.delete(`/api/cms/admin/page-types/${id}`, { headers: H })).ok()).toBeTruthy();
  });

  test('a Viewer reads the model and can change nothing', async ({ page, browser, request }) => {
    test.setTimeout(120_000);
    const { tenantId } = await useEnvironment(page, 'Development');
    const email = `viewer-${tag}@example.com`;
    await request.delete(`${MAIL}/messages`);
    expect((await page.request.post(`/api/tenants/${tenantId}/invites`, { data: { email, role: 'VIEWER' } })).status()).toBe(201);
    const invite = linkIn(await mailTo(request, email, 'invited'), '/invite/');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const viewer = await context.newPage();
    expect((await context.request.post('/api/auth/sign-up/email', { data: { email, password: 'viewer-password-not-secret-123', name: 'Vic Viewer' } })).ok()).toBeTruthy();
    await viewer.goto(linkIn(await mailTo(request, email, 'Verify your email'), '/api/auth/verify-email'));
    expect((await context.request.post(`/api/invites/${invite.split('/invite/')[1]}/accept`)).ok()).toBeTruthy();
    const { environmentId } = await useEnvironment(viewer, 'Development');

    await viewer.goto('/settings/content-model');
    await expect(viewer.getByText('Admins can change them; you can look.')).toBeVisible();
    await expect(viewer.getByRole('button', { name: /^New/ })).toHaveCount(0);
    await viewer.getByRole('link', { name: new RegExp(KEY.type) }).click();
    await expect(viewer.getByText(/only Admins can change it/)).toBeVisible();
    await expect(viewer.getByRole('button', { name: /Add a field|^Remove|^Move|^Drag/ })).toHaveCount(0);
    await viewer.locator('li[data-field="title"]').getByRole('button', { name: /^Title/ }).click();
    await expect(viewer.locator('li[data-field="title"]').getByLabel('Key', { exact: true })).toBeDisabled();
    for (const tab of ['Settings', 'Removed fields', 'History']) {
      await viewer.getByRole('tab', { name: tab, exact: true }).click();
      await expect(viewer.getByRole('tabpanel').getByRole('button', { name: /Delete|Restore|Put back|Rename/ })).toHaveCount(0);
    }
    // And the API refuses them too
    const refused = await context.request.post('/api/cms/admin/page-types/', { headers: { 'X-Loomwork-Environment': environmentId }, data: { name: 'Nope', slug: `nope-${tag}`, schema: { fields: [] } } });
    expect(refused.status()).toBe(403);
    await context.close();
  });
});
