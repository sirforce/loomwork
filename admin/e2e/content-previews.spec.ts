import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { useEnvironment as switchTo } from './helpers';

/**
 * Preview links (spec 083, step 3), in the browser: an Editor makes a link of each kind from the page editor,
 * and each is opened by someone who is not signed in, on the public preview page: with nothing, with the
 * password, with a code read from the mail catcher, and (a team link) by signing in. A pinned version stays
 * while the draft moves on; a Viewer sees links without addresses; a deleted link and a trashed item's link
 * stop working; and nothing but the preview's own addresses is open to someone without a session.
 *
 * Not here, and why: a link that opens as data (the stack knows the Admin UI's address; the card's words for it
 * are in its unit tests), and an expired link's page (a link cannot be made already expired, and moving the
 * browser's clock does not expire it on the server; the database and unit tests cover it).
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (made-up data), numbered on from scheduling's.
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

test.describe.configure({ mode: 'serial' });

test.describe('preview links', () => {
  const tag = Date.now().toString(36);
  const KEY = { type: `brief-${tag}`, slug: `spring-launch-${tag}`, other: `autumn-notes-${tag}` };
  const PASSWORD = 'tulips-before-april';
  const REVIEWER = `reviewer-${tag}@partner.example`;
  const VIEWER = `viewer-pl-${tag}@example.com`;
  const VIEWER_PASSWORD = 'viewer-password-not-secret-123';
  let H: Record<string, string>;
  /** The addresses of the links this file makes, by what they are */
  const url: Record<string, string> = {};

  const ok = async (res: { status(): number; text(): Promise<string> }, what: string) => expect(res.status(), `${what}: ${await res.text()}`).toBeLessThan(300);
  const idOf = async (page: Page, slug: string) => (((await (await page.request.get(`/api/cms/admin/content-items/?type=page&page_type=${KEY.type}&slug=${slug}`, { headers: H })).json()) as { data?: Array<{ id: string }> }).data ?? [])[0]?.id;
  const card = (page: Page) => page.getByTestId('preview-links-card');
  const open = async (page: Page, slug = KEY.slug) => {
    await page.goto(`/content/pages/${KEY.type}/${slug}`);
    await expect(card(page)).toBeVisible({ timeout: 30_000 });
    await expect(card(page).getByText('Loading the preview links…')).toHaveCount(0, { timeout: 30_000 });
    await card(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  };
  /**
   * Someone who is not signed in to anything, at an address of their own: the stack is told that one proxy stands
   * in front of the Admin UI (ADMIN_TRUSTED_PROXY_HOPS=1), so what a reviewer's requests carry as the last
   * X-Forwarded-For entry is their address, and each reviewer has their own rate limit and lock.
   */
  let reviewers = 0;
  const stranger = async (browser: Browser, options: Parameters<Browser['newContext']>[0] = {}): Promise<{ context: BrowserContext; page: Page; asked: string[] }> => {
    reviewers += 1;
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': `198.51.${Math.floor(Math.random() * 200) + 20}.${reviewers}` }, ...options });
    const page = await context.newPage();
    const asked: string[] = [];
    page.on('request', (request) => asked.push(request.url()));
    return { context, page, asked };
  };
  const pathOf = (address: string) => new URL(address).pathname;

  test.beforeEach(async ({ page }) => {
    H = { 'X-Loomwork-Environment': (await switchTo(page, 'Development')).environmentId };
  });
  test.afterEach(async ({ page }) => {
    await page.goto('/content/pages').catch(() => undefined);
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  });

  test('an Editor makes a link from the page editor with the keyboard alone, and copies it', async ({ page, context }) => {
    test.setTimeout(180_000);
    await ok(await page.request.post('/api/cms/admin/page-types/', { headers: H, data: { name: `Brief ${tag}`, slug: KEY.type, schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }, { key: 'headline', name: 'Headline', type: 'short_text', required: true }, { key: 'body', name: 'Body', type: 'wysiwyg' }, { key: 'launch_day', name: 'Launch day', type: 'date' }] } } }), 'page type');
    await ok(await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: KEY.type, slug: KEY.slug, status: 'draft', fields: { title: 'Spring launch', headline: 'Tulips <b>before</b> April', body: '<p>The first paragraph, with a <a href="https://tracker.invalid/click">link</a>.</p><p>A second one.<img src="https://tracker.invalid/pixel.png" alt=""></p>', launch_day: '2027-03-21' } } }), 'a draft');
    await ok(await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: KEY.type, slug: KEY.other, status: 'draft', fields: { title: 'Autumn notes', headline: 'Leaves', body: '<p>Later.</p>' } } }), 'another draft');
    await expect.poll(async () => idOf(page, KEY.other), { timeout: 30_000 }).toBeTruthy();
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    await open(page);
    await expect(card(page)).toContainText("No preview links. A preview link shows this page's draft to someone without an account");
    await shot(page, '35-preview-links-none');

    // With the keyboard: open the dialog, name the link, make it
    const create = card(page).getByRole('button', { name: 'New preview link…' });
    expect((await create.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await create.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'New preview link' })).toBeVisible();
    await expect(dialog.getByLabel(/Anyone with the link/)).toBeChecked();
    await expect(dialog.getByLabel('Expires in')).toHaveValue('7');
    await expect(dialog.getByLabel(/The newest draft/)).toBeChecked();
    await expect(dialog.getByText("A link that shows this page's draft to a client, a reviewer or your team. Nothing on the site changes.")).toBeVisible();
    await expect(dialog.getByTestId('hand-out')).toHaveText(/^Anyone who has this link can read this page's draft and whatever is saved to it later until .*, including content that is for members only\.$/);
    await dialog.getByLabel('Title for the reviewer (optional)').focus();
    await page.keyboard.type('For the board');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Comments by Friday, please.');
    await shot(page, '36-new-preview-link');
    // (Enter in a textarea is a new line: the form is sent from its button)
    await dialog.getByRole('button', { name: 'Make link' }).focus();
    await page.keyboard.press('Enter');

    await expect(dialog.getByRole('heading', { name: 'Preview link made' })).toBeVisible({ timeout: 30_000 });
    const field = dialog.getByLabel('Link');
    await expect(field).toBeFocused();
    // Said aloud: the form was replaced, the dialog's title is not read again
    await expect(dialog.getByRole('status').filter({ hasText: 'Preview link made. The link is selected.' })).toHaveCount(1);
    await expect(dialog.getByText('Whoever has this link can open the preview. Send it only to the people it is for.')).toBeVisible();
    // A link made for seven days expires in 7 days, not 6
    await expect(dialog.getByText(/expires in 7 days/)).toBeVisible();
    url.open = await field.inputValue();
    expect(url.open).toMatch(new RegExp(`^${new URL(page.url()).origin}/preview/[A-Za-z0-9_-]{43}$`));
    await dialog.getByRole('button', { name: 'Copy link' }).click();
    await expect(dialog.getByRole('status').filter({ hasText: 'Copied.' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url.open);
    await shot(page, '37-preview-link-made');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(create).toBeFocused();

    const row = card(page).getByTestId('preview-link');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('For the board');
    await expect(row).toContainText('Anyone with the link · The newest draft');
    await expect(row).toContainText('Expires in 7 days');
    await expect(row).toContainText('Not opened yet · No responses yet');
    await expect(row).toContainText(`Made by ${ADMIN}`);
    await expect(row.locator('time').first()).toHaveAttribute('datetime', /^\d{4}-\d\d-\d\dT/);
    await expect(row.getByRole('link', { name: /Open: For the board/ })).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(row.getByRole('link', { name: /Open: For the board/ })).toHaveAttribute('href', url.open);
    for (const name of [/Copy link/, /Views and responses/, /Delete/]) expect((await row.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await row.getByRole('button', { name: /Copy link: For the board/ }).click();
    await expect(card(page).getByTestId('preview-links-said')).toHaveText('Copied the link “For the board”.');
    // The button says so too, for a moment
    await expect(row.getByRole('button', { name: 'Copied: For the board' })).toHaveText('Copied');
    await expect(row.getByRole('button', { name: /Copy link: For the board/ })).toBeVisible({ timeout: 5_000 });
    await card(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot(page, '38-preview-links-card');
    // In the dark
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await shot(page, '59-preview-links-card-dark');
    await page.emulateMedia({ colorScheme: 'light' });
  });

  test('someone who is not signed in opens it: a page that says it is a preview, shows the draft as text, and takes a response', async ({ page, browser }) => {
    test.setTimeout(180_000);
    const visitor = await stranger(browser);
    const response = await visitor.page.goto(url.open!);
    expect(response!.status()).toBe(200);
    // Not kept, not indexed, not framed, and no address told to other sites
    const headers = response!.headers();
    expect(headers['cache-control']).toContain('no-store');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-robots-tag']).toContain('noindex');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy']).not.toMatch(/img-src[^;]* https:(\s|;|$)/);
    await expect(visitor.page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(visitor.page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');

    await expect(visitor.page.getByText('This is a preview of a draft. It is not what is on the site.')).toBeVisible();
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('Spring launch');
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'en');
    await expect(visitor.page.getByText('For the board')).toBeVisible();
    await expect(visitor.page.getByText('Comments by Friday, please.')).toBeVisible();
    // Who it is from: a name, never an address
    await expect(visitor.page.getByRole('heading', { name: /^Message from / })).toBeVisible();
    await expect(visitor.page.getByRole('heading', { name: /^Message from / })).not.toContainText('@');
    expect(await visitor.page.content()).not.toContain(ADMIN);
    await expect(visitor.page.getByText('A page that is not on the site yet.')).toBeVisible();
    await expect(visitor.page.getByText('The fields of this page, shown as plain text. On the site it has its own design; pictures and links are named here, not shown.')).toBeVisible();
    await expect(visitor.page.getByText(/The newest draft: version 1 at the moment/)).toBeVisible();
    await expect(visitor.page.getByText('English (en)')).toBeVisible();
    await expect(visitor.page.getByRole('heading', { name: 'Headline' })).toBeVisible();
    // Stored markup is text here: the tags are read, not obeyed
    await expect(visitor.page.getByText('Tulips <b>before</b> April')).toBeVisible();
    // Where a link leads is written out, and is not a link; a picture from elsewhere is named, not loaded
    await expect(visitor.page.getByText('The first paragraph, with a link (→ tracker.invalid/click).')).toBeVisible();
    await expect(visitor.page.getByText('Picture: pixel.png (picture, not shown in this preview)')).toBeVisible();
    await expect(visitor.page.locator('main a, main img, main b, main iframe')).toHaveCount(0);
    // The title has no secret in it, and this is not the dashboard
    const token = url.open!.split('/').pop()!;
    expect(await visitor.page.title()).toBe('Spring launch · Preview');
    expect(await visitor.page.title()).not.toContain(token);
    await expect(visitor.page.getByRole('navigation')).toHaveCount(0);
    await expect(visitor.page.getByText('Dashboard')).toHaveCount(0);
    await shot(visitor.page, '39-preview-page');

    // A response, announced, with the keyboard on what was said
    const form = visitor.page.getByRole('region', { name: 'Your response' });
    await form.scrollIntoViewIfNeeded();
    await form.getByRole('button', { name: 'Send response' }).click();
    await expect(form.getByText('Choose one of the three answers first.')).toBeVisible();
    await expect(form.getByLabel('Looks good')).toBeFocused();
    await expect(form.getByText('Your response is sent without your name. Add your name below if the sender should know who it is from.')).toBeVisible();
    await form.getByLabel('Needs changes').check();
    await form.getByLabel('Comment (optional)').fill('The headline is long for a phone.');
    await form.getByLabel('Your name (optional)').fill('Sam from Legal');
    await shot(visitor.page, '40-preview-page-response');
    await form.getByRole('button', { name: 'Send response' }).click();
    const thanks = visitor.page.getByRole('heading', { name: 'Thank you' });
    await expect(thanks).toBeVisible({ timeout: 30_000 });
    await expect(thanks).toBeFocused();
    await expect(visitor.page.getByRole('status').filter({ hasText: 'You asked for changes. It goes to the team that shared this preview.' })).toBeVisible();
    await shot(visitor.page, '41-preview-page-thanks');

    // Changing it really changes it: the same browser replaces its own response
    await visitor.page.getByRole('button', { name: 'Change my response' }).click();
    const again = visitor.page.getByRole('region', { name: 'Your response' });
    await expect(again.getByLabel('Looks good')).toBeFocused();
    await expect(again.getByText('You have responded from this browser. Sending again replaces that response.')).toBeVisible();
    await again.getByLabel('Looks good').check();
    await again.getByLabel('Comment (optional)').fill('Fine after all.');
    await again.getByRole('button', { name: 'Send response' }).click();
    await expect(visitor.page.getByRole('status').filter({ hasText: 'Your response was changed. You said it looks good.' })).toBeVisible({ timeout: 30_000 });
    // …and still knows after a reload
    await visitor.page.reload();
    await expect(visitor.page.getByText('You have responded from this browser. Sending again replaces that response.')).toBeVisible();

    // Nothing was asked of any other host: not the tracker in the draft, not anything else
    const origin = new URL(url.open!).origin;
    expect(visitor.asked.filter((u) => !u.startsWith(`${origin}/`) && !u.startsWith('data:'))).toEqual([]);
    // Nothing is kept in the browser's storage, and no cookie of the Admin UI's was set or needed
    expect(await visitor.page.evaluate(() => Object.keys(window.localStorage).filter((k) => k !== 'theme'))).toEqual([]);
    expect(await visitor.page.evaluate(() => window.sessionStorage.length)).toBe(0);
    const kept = await visitor.context.cookies();
    expect(kept.map((c) => [c.name, c.httpOnly, c.sameSite, c.path])).toEqual([['lw-preview', true, 'Strict', pathOf(url.open!)]]);
    await visitor.context.close();

    // Another browser has nothing to replace: a second response, without a name
    const second = await stranger(browser);
    await second.page.goto(url.open!);
    await second.page.getByLabel('Just a comment').check();
    await second.page.getByRole('button', { name: 'Send response' }).click();
    await expect(second.page.getByRole('heading', { name: 'Thank you' })).toBeVisible({ timeout: 30_000 });
    await second.context.close();

    // The Editor sees who opened it and what they said: the changed response once, and the second one
    await open(page);
    const row = card(page).getByTestId('preview-link');
    await expect(row).toContainText(/Opened \d+ times, last on/);
    await expect(row).toContainText('2 responses: 1 looks good, 1 just a comment');
    const views = row.getByRole('button', { name: /Views and responses: For the board/ });
    await views.click();
    const dialog = page.getByRole('dialog', { name: /Views and responses of “For the board”/ });
    await expect(dialog.getByText(/2 responses\./)).toBeVisible({ timeout: 30_000 });
    const rows = dialog.getByRole('list', { name: 'Views and responses' }).getByRole('listitem');
    await expect(rows.filter({ hasText: 'Sam from Legal (name given, not checked)' })).toContainText('Response: Looks good');
    await expect(rows.filter({ hasText: 'Sam from Legal' })).toContainText('Fine after all.');
    await expect(dialog).not.toContainText('The headline is long for a phone.');
    await expect(rows.filter({ hasText: 'Response: Just a comment' })).toContainText('Someone with the link');
    await expect(rows.filter({ hasText: /^Opened/ }).first()).toBeVisible();
    await shot(page, '42-preview-link-views');
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(views).toBeFocused();
  });

  test('only the preview\'s own addresses are open without a session', async ({ browser }) => {
    const visitor = await stranger(browser);
    const base = new URL(url.open!).origin;
    const token = url.open!.split('/').pop()!;
    for (const path of [`/preview/${token}/../content/pages`, `/preview/${token}/%2e%2e/content/pages`, `/preview/${token}/..%2Fdashboard`, `/preview/${token}/content`, `/preview/${token}/unlock/x`, '/preview/x/../content', '/preview', '/preview/short', `/previews/${token}`, '/dashboard', '/content/pages']) {
      const res = await visitor.context.request.get(`${base}${path}`, { maxRedirects: 0 });
      expect([res.status(), (res.headers().location ?? '').replace(base, '').split('?')[0]], path).toEqual([307, '/login']);
    }
    // The content proxy and the Admin's own API stay shut, whatever the address looks like
    for (const path of ['/api/cms/pages/', `/api/cms/preview/${token}/`, `/preview/${token}/../../api/cms/pages/`]) {
      const res = await visitor.context.request.get(`${base}${path}`, { maxRedirects: 0 });
      expect([301, 302, 307, 308, 401, 403], `${path} → ${res.status()}`).toContain(res.status());
      expect(await res.text()).not.toContain('Spring launch');
    }
    // The actions take JSON from this site only
    const post = (headers: Record<string, string>, data: string) => visitor.context.request.post(`${base}/preview/${token}/feedback`, { headers, data, maxRedirects: 0 });
    expect((await post({ 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' }, 'feedback=approved')).status()).toBe(415);
    expect((await post({ 'content-type': 'application/json', origin: 'https://evil.example' }, '{"feedback":"approved"}')).status()).toBe(403);
    expect((await post({ 'content-type': 'text/plain', origin: base }, '{"feedback":"approved"}')).status()).toBe(415);
    const refused = await post({ 'content-type': 'application/json', origin: 'https://evil.example' }, '{"feedback":"approved"}');
    expect(refused.headers()['cache-control']).toContain('no-store');
    expect(await refused.text()).not.toContain(token);
    await visitor.context.close();
  });

  test('a link with a password: asked for on the page, never in the address, and kept in a cookie of that link alone', async ({ page, browser }) => {
    test.setTimeout(180_000);
    await open(page);
    await card(page).getByRole('button', { name: 'New preview link…' }).click();
    const dialog = page.getByRole('dialog');
    const password = dialog.getByLabel('Password (optional)');
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveAttribute('autocomplete', 'off');
    await password.fill('short');
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByText('Use at least 8 characters, or leave it empty for no password.')).toBeVisible();
    await expect(password).toBeFocused();
    // Typing takes the error away; one can be generated, and is then shown to be noted
    await password.fill('shorter');
    await expect(dialog.getByText('Use at least 8 characters, or leave it empty for no password.')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Generate' }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(password).toHaveValue(/^([a-z2-9]{4}-){4}[a-z2-9]{4}$/);
    await password.fill(PASSWORD);
    await dialog.getByLabel('Title for the reviewer (optional)').fill('For the agency');
    await expect(dialog.getByTestId('hand-out')).toContainText('Anyone who has this link and the password can read');
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview link made' })).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByText('The password is not shown again.')).toBeVisible();
    expect(await page.content()).not.toContain(PASSWORD);
    url.locked = await dialog.getByLabel('Link').inputValue();
    await shot(page, '43-preview-link-made-with-password');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(card(page).getByTestId('preview-link').filter({ hasText: 'For the agency' })).toContainText('Anyone with the link and the password');

    const visitor = await stranger(browser);
    await visitor.page.goto(url.locked);
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('This preview needs a password');
    // The gate says only that someone sent a link: nothing of the item, the sender or the team
    await expect(visitor.page.getByText('You were sent this link by someone who wants you to look at a draft. If you did not expect it, close this page.')).toBeVisible();
    await expect(visitor.page.getByText('This is a preview of a draft.')).toHaveCount(0);
    expect(await visitor.page.title()).toBe('Password needed · Preview');
    const gate = await visitor.page.content();
    for (const hidden of ['Tulips', 'Spring launch', 'For the agency', 'Message from']) expect(gate).not.toContain(hidden);
    const field = visitor.page.getByLabel('Password', { exact: true });
    await expect(field).toBeFocused();
    expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shot(visitor.page, '44-preview-page-password');
    await field.fill('roses-after-may');
    await visitor.page.getByRole('button', { name: 'Open the preview' }).click();
    await expect(visitor.page.getByRole('status')).toContainText('That password is not right. Check it and try again.');
    await expect(field).toBeFocused();
    await shot(visitor.page, '45-preview-page-wrong-password');
    expect(await visitor.context.cookies()).toEqual([]);

    await field.fill(PASSWORD);
    await field.press('Enter');
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('Spring launch', { timeout: 30_000 });
    // Never in the address; and the cookie that keeps it is for this link's address only, unreadable to scripts
    expect(visitor.page.url()).toBe(url.locked);
    const cookies = await visitor.context.cookies();
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatchObject({ name: 'lw-preview', httpOnly: true, sameSite: 'Strict', path: pathOf(url.locked) });
    expect(cookies[0]!.value).not.toContain(PASSWORD);
    expect(await visitor.page.evaluate(() => document.cookie)).toBe('');
    expect(visitor.asked.join('\n')).not.toContain(PASSWORD);
    // Open still after a reload; and the cookie opens nothing else: the other link's page gets no cookie at all
    await visitor.page.reload();
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('Spring launch');
    expect(await visitor.context.cookies(url.open!)).toEqual([]);
    expect(await visitor.context.cookies(`${new URL(url.locked).origin}/dashboard`)).toEqual([]);
    await visitor.context.close();

    // Someone who keeps guessing is told until when they are locked out, on their own clock…
    const guesser = await stranger(browser);
    await guesser.page.goto(url.locked);
    const post = { headers: { 'content-type': 'application/json', origin: new URL(url.locked).origin } };
    for (let n = 0; n < 9; n += 1) expect((await guesser.context.request.post(`${url.locked}/unlock`, { ...post, data: JSON.stringify({ password: `not it ${n}` }) })).status()).toBe(401);
    await guesser.page.getByLabel('Password', { exact: true }).fill('not it either');
    await guesser.page.getByRole('button', { name: 'Open the preview' }).click();
    await expect(guesser.page.getByRole('status')).toContainText('That password is not right.');
    await guesser.page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await guesser.page.getByRole('button', { name: 'Open the preview' }).click();
    await expect(guesser.page.getByRole('status')).toHaveText(/Too many wrong passwords\. Try again after \d{1,2}[:.]\d{2}/);
    await shot(guesser.page, '60-preview-page-locked-out');
    await guesser.context.close();
    // …and nobody else is: another reviewer opens the link with its password
    const other = await stranger(browser);
    await other.page.goto(url.locked);
    await other.page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await other.page.getByRole('button', { name: 'Open the preview' }).click();
    await expect(other.page.getByRole('heading', { level: 1 })).toHaveText('Spring launch', { timeout: 30_000 });
    // After the gate, who it is from
    await expect(other.page.getByText(/ shared this with you\.$/)).toBeVisible();
    await other.context.close();
  });

  test('a link for a list of people: a code by email, with its own words when it is wrong', async ({ page, browser, request }) => {
    test.setTimeout(240_000);
    await request.delete(`${MAIL}/messages`);
    await open(page);
    await card(page).getByRole('button', { name: 'New preview link…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/People on a list/).check();
    const people = dialog.getByLabel('People', { exact: true });
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByText('Enter at least one email address.')).toBeVisible();
    await people.fill(`${REVIEWER.toUpperCase()}, not-an-address`);
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByText('Not an email address: not-an-address')).toBeVisible();
    await people.fill(`${REVIEWER}\nsecond-${tag}@partner.example`);
    await expect(dialog.getByText('Not an email address: not-an-address')).toHaveCount(0);
    await expect(dialog.getByText('You send them the link. Each person then proves their email address with a code we email them.')).toBeVisible();
    await expect(dialog.getByTestId('hand-out')).toHaveText(/^The 2 people on the list can read .* Each proves their address with a code sent by email\.$/);
    await dialog.getByLabel('Title for the reviewer (optional)').fill('For the partner');
    await shot(page, '46-new-preview-link-for-a-list');
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview link made' })).toBeVisible({ timeout: 30_000 });
    // Nobody was emailed: the Editor sends the link
    await expect(dialog.getByText('Nobody has been emailed. Send this link to the 2 people on the list yourself. Each of them is asked for their email address and gets a code there.')).toBeVisible();
    expect(((await (await request.get(`${MAIL}/messages`)).json()) as { messages: Caught[] }).messages).toEqual([]);
    url.listed = await dialog.getByLabel('Link').inputValue();
    await shot(page, '61-preview-link-made-for-a-list');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(card(page).getByTestId('preview-link').filter({ hasText: 'For the partner' })).toContainText('People on a list (2)');

    const visitor = await stranger(browser);
    await visitor.page.goto(url.listed);
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('This preview is for invited people');
    await expect(visitor.page.getByText('Enter the email address the link was sent to. We email a six-digit code to it, to check that it is you.')).toBeVisible();
    expect(await visitor.page.title()).toBe('For invited people · Preview');
    const gate = await visitor.page.content();
    for (const hidden of ['Tulips', 'Spring launch', 'For the partner', REVIEWER]) expect(gate).not.toContain(hidden);
    const email = visitor.page.getByLabel('Your email address');
    await expect(email).toHaveAttribute('type', 'email');
    await expect(email).toBeFocused();
    await visitor.page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(visitor.page.getByRole('status')).toContainText('Enter your email address');
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await email.fill(REVIEWER);
    await expect(email).not.toHaveAttribute('aria-invalid', 'true');
    await expect(visitor.page.getByRole('button', { name: 'I already have a code' })).toBeVisible();
    await shot(visitor.page, '47-preview-page-email');
    await visitor.page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(visitor.page.getByRole('status')).toHaveText('If this address may open the preview, a code is on its way. It works once, for 10 minutes.', { timeout: 30_000 });
    const code = visitor.page.getByLabel('Code from the email');
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(visitor.page.getByText('No email after a few minutes? Check your spam folder, or ask the person who sent you the link whether this is the address they used.')).toBeVisible();
    const mail = await mailTo(request, REVIEWER, 'Your code to open');
    const sent = /\b(\d{6})\b/.exec(mail.text)![1]!;
    expect(mail.subject).toBe('Your code to open “For the partner”');
    expect(mail.text).toContain('Someone shared a preview of a draft with you');
    expect(mail.text).toContain('If you did not ask for this code, ignore this email');
    expect(mail.subject).not.toContain(sent);
    expect(mail.text).not.toContain(url.listed.split('/').pop()!);

    const wrong = sent === '000000' ? '111111' : '000000';
    await code.fill(wrong);
    await visitor.page.getByRole('button', { name: 'Open the preview' }).click();
    await expect(visitor.page.getByRole('status')).toContainText('That code did not work. It may be mistyped, already used, or older than 10 minutes. Press “Send a new code” and use the newest email.');
    await shot(visitor.page, '48-preview-page-wrong-code');
    // As pasted from the email, with what came around it
    await code.fill(` ${sent.slice(0, 3)}-${sent.slice(3)}. `);
    await visitor.page.getByRole('button', { name: 'Open the preview' }).click();
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('Spring launch', { timeout: 30_000 });
    expect(visitor.page.url()).toBe(url.listed);
    const cookies = await visitor.context.cookies();
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatchObject({ name: 'lw-preview', httpOnly: true, sameSite: 'Strict', path: pathOf(url.listed) });
    // The pass lasts a day at most
    expect(cookies[0]!.expires - Date.now() / 1000).toBeLessThanOrEqual(24 * 3600 + 60);

    // The code works once: someone else with the same code and link gets nowhere
    const second = await stranger(browser);
    await second.page.goto(url.listed);
    await second.page.getByLabel('Your email address').fill(REVIEWER);
    // (asking again would make a new code: use the old one against the address by posting what the form posts)
    const replay = await second.context.request.post(`${url.listed}/verify`, { headers: { 'content-type': 'application/json', origin: new URL(url.listed).origin }, data: JSON.stringify({ email: REVIEWER, code: sent }) });
    expect([replay.status(), ((await replay.json()) as { problem?: string }).problem]).toEqual([400, 'wrong']);
    expect(await second.context.cookies()).toEqual([]);
    await second.context.close();

    // An address that is not on the list gets the same words, and no mail
    const third = await stranger(browser);
    await third.page.goto(url.listed);
    await third.page.getByLabel('Your email address').fill(`nobody-${tag}@elsewhere.example`);
    await third.page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(third.page.getByRole('status')).toHaveText('If this address may open the preview, a code is on its way. It works once, for 10 minutes.', { timeout: 30_000 });
    await third.context.close();

    // Known by the address they proved: no name is asked for
    await expect(visitor.page.getByText('Your response is sent with your email address.')).toBeVisible();
    await expect(visitor.page.getByLabel('Your name (optional)')).toHaveCount(0);
    await visitor.page.getByLabel('Looks good').check();
    await visitor.page.getByRole('button', { name: 'Send response' }).click();
    await expect(visitor.page.getByRole('heading', { name: 'Thank you' })).toBeVisible({ timeout: 30_000 });
    await visitor.context.close();
    expect(((await (await request.get(`${MAIL}/messages`)).json()) as { messages: Caught[] }).messages.filter((m) => [m.to].flat().some((to) => to.startsWith('nobody-')))).toEqual([]);

    // The Editor sees which address opened it
    await open(page);
    const row = page.getByTestId('preview-link').filter({ hasText: 'For the partner' }).first();
    await expect(row).toContainText('1 response: looks good');
    await row.getByRole('button', { name: /Views and responses: For the partner/ }).click();
    const views = page.getByRole('dialog', { name: /Views and responses of “For the partner”/ });
    await expect(views.getByRole('list', { name: 'Views and responses' }).getByRole('listitem').filter({ hasText: REVIEWER })).toContainText('Response: Looks good', { timeout: 30_000 });
    // Each person on the list, and whether they have opened it
    const listed = views.getByRole('list', { name: 'People who may open it' }).getByRole('listitem');
    await expect(listed.filter({ hasText: REVIEWER })).toContainText('opened');
    await expect(listed.filter({ hasText: `second-${tag}@partner.example` })).toContainText('not opened yet');
    await shot(page, '62-preview-link-people-on-the-list');
    await views.getByRole('button', { name: 'Close' }).first().click();
  });

  test('a pinned version stays while the draft moves on; the newest draft follows it', async ({ page, browser }) => {
    test.setTimeout(180_000);
    await open(page);
    await card(page).getByRole('button', { name: 'New preview link…' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel(/One version/)).toBeEnabled({ timeout: 30_000 });
    await dialog.getByLabel(/One version/).check();
    await expect(dialog.getByLabel('Version', { exact: true }).locator('option').first()).toHaveText(/^Version 1, saved /);
    await dialog.getByLabel('Expires in').selectOption('30');
    await dialog.getByLabel('Title for the reviewer (optional)').fill('As signed off');
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview link made' })).toBeVisible({ timeout: 30_000 });
    url.pinned = await dialog.getByLabel('Link').inputValue();
    await dialog.getByRole('button', { name: 'Done' }).click();
    const row = page.getByTestId('preview-link').filter({ hasText: 'As signed off' }).first();
    await expect(row).toContainText('Version 1');
    await expect(row).toContainText(/Expires in (29|30) days/);

    await ok(await page.request.patch(`/api/cms/pages/${KEY.type}/${KEY.slug}/`, { headers: H, data: { status: 'draft', fields: { headline: 'Tulips in March' } } }), 'a newer draft');

    const visitor = await stranger(browser);
    await expect(async () => {
      await visitor.page.goto(url.open!);
      await expect(visitor.page.getByText('Tulips in March')).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await expect(visitor.page.getByText(/The newest draft: version 2 at the moment/)).toBeVisible();
    await visitor.page.goto(url.pinned);
    await expect(visitor.page.getByText('Tulips <b>before</b> April')).toBeVisible();
    await expect(visitor.page.getByText('Tulips in March')).toHaveCount(0);
    await expect(visitor.page.getByText('Version 1. It stays as it is, whatever is saved later.')).toBeVisible();
    await shot(visitor.page, '49-preview-page-pinned-version');
    await visitor.context.close();
  });

  test('more than three links: the card keeps three, the rest are in a dialog', async ({ page, context }) => {
    test.setTimeout(120_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page);
    await expect(card(page).locator('[role="region"] > div > ul').getByTestId('preview-link')).toHaveCount(3);
    const all = card(page).getByRole('button', { name: 'Show all 4 links' });
    await all.click();
    const dialog = page.getByRole('dialog', { name: 'Preview links of this page' });
    await expect(dialog.getByTestId('preview-link')).toHaveCount(4);
    await expect(dialog.getByText('4 links work now.')).toBeVisible();
    await shot(page, '50-all-preview-links');
    // A dialog from inside the list comes back into the list
    const views = dialog.getByRole('button', { name: /Views and responses: For the board/ });
    await views.click();
    await page.getByRole('dialog', { name: /Views and responses of “For the board”/ }).getByRole('button', { name: 'Close' }).first().click();
    await expect(views).toBeFocused();
    // What is copied from this list is said in this list
    await dialog.getByRole('button', { name: /Copy link: As signed off/ }).click();
    await expect(dialog.getByTestId('all-links-said')).toHaveText('Copied the link “As signed off”.');
    await expect(dialog.getByRole('button', { name: 'Copied: As signed off' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(all).toBeFocused();
  });

  test('a team link: a sign-in prompt for a stranger, the draft for a member who signs in, and a Viewer sees links without addresses', async ({ page, browser, request }) => {
    test.setTimeout(300_000);
    const { tenantId } = await switchTo(page, 'Development');
    await open(page);
    await card(page).getByRole('button', { name: 'New preview link…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Team members/).check();
    await expect(dialog.getByLabel('Password (optional)')).toHaveCount(0);
    await dialog.getByLabel('Title for the reviewer (optional)').fill('Team check');
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview link made' })).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByText('Send this link to your team members. They sign in to open it.')).toBeVisible();
    url.team = await dialog.getByLabel('Link').inputValue();
    await shot(page, '63-preview-link-made-for-the-team');
    await dialog.getByRole('button', { name: 'Done' }).click();
    expect(url.team).toMatch(/\/preview\/[A-Za-z0-9_-]{43}$/);
    const token = url.team.split('/').pop()!;

    // A Viewer of the environment
    await request.delete(`${MAIL}/messages`);
    expect((await page.request.post(`/api/tenants/${tenantId}/invites`, { data: { email: VIEWER, role: 'VIEWER' } })).status()).toBe(201);
    const invite = linkIn(await mailTo(request, VIEWER, 'invited'), '/invite/');
    const setUp = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    expect((await setUp.request.post('/api/auth/sign-up/email', { data: { email: VIEWER, password: VIEWER_PASSWORD, name: 'Vic Viewer' } })).ok()).toBeTruthy();
    await (await setUp.newPage()).goto(linkIn(await mailTo(request, VIEWER, 'Verify your email'), '/api/auth/verify-email'));
    expect((await setUp.request.post(`/api/invites/${invite.split('/invite/')[1]}/accept`)).ok()).toBeTruthy();
    await setUp.close();

    // Not signed in: a prompt, and nothing of the draft
    const member = await stranger(browser);
    await member.page.goto(url.team);
    await expect(member.page.getByRole('heading', { level: 1 })).toHaveText('Sign in to open this preview');
    expect(await member.page.title()).toBe('Sign in · Preview');
    expect(await member.page.content()).not.toContain('Tulips');
    await shot(member.page, '51-preview-page-sign-in');
    await member.page.getByRole('link', { name: 'Sign in' }).click();
    await member.page.waitForURL((u) => u.pathname === '/login');
    // The link's secret is not in the sign-in page's address
    expect(member.page.url()).not.toContain(token);
    expect(new URL(member.page.url()).searchParams.get('callbackUrl')).toBe('/preview/return');
    await member.page.getByLabel('Email').fill(VIEWER);
    await member.page.getByLabel('Password').fill(VIEWER_PASSWORD);
    await member.page.getByRole('button', { name: 'Sign in' }).click();
    await member.page.waitForURL((u) => u.pathname === pathOf(url.team!), { timeout: 60_000 });
    await expect(member.page.getByRole('heading', { level: 1 })).toHaveText('Spring launch', { timeout: 30_000 });
    await expect(member.page.getByText('This is a preview of a draft. It is not what is on the site.')).toBeVisible();
    await expect(member.page.getByText('Your response is sent with your name.')).toBeVisible();
    await expect(member.page.getByLabel('Your name (optional)')).toHaveCount(0);
    await member.page.getByLabel('Just a comment').check();
    await member.page.getByLabel('Comment (optional)').fill('Read it, no changes from me.');
    await member.page.getByRole('button', { name: 'Send response' }).click();
    await expect(member.page.getByRole('heading', { name: 'Thank you' })).toBeVisible({ timeout: 30_000 });

    // The same person, in the editor: the links without their addresses, and nothing to make or delete
    await switchTo(member.page, 'Development');
    await open(member.page);
    const row = member.page.getByTestId('preview-link').filter({ hasText: 'Team check' }).first();
    await expect(row).toContainText('Team members');
    // Said once, above the list
    await expect(card(member.page).getByText('You can see these links, but not their addresses or who the reviewers are. Ask an Editor or an Admin.')).toHaveCount(1);
    await expect(card(member.page).getByRole('button', { name: /Copy link|Delete|New preview link/ })).toHaveCount(0);
    await expect(card(member.page).getByRole('link', { name: /Open/ })).toHaveCount(0);
    expect(await member.page.content()).not.toContain(token);
    const listed = (await (await member.page.request.get(`/api/cms/content/page/${await idOf(page, KEY.slug)}/preview/`, { headers: H })).json()) as { data: Array<{ preview_url: string | null; address_withheld: boolean; allowed_emails: string[] }> };
    expect(listed.data.every((l) => l.preview_url === null && l.address_withheld && l.allowed_emails.length === 0)).toBe(true);
    // A Viewer sees that people responded, not who they are or what they wrote
    await card(member.page).getByRole('button', { name: /Show all \d+ links/ }).click();
    const everything = member.page.getByRole('dialog', { name: 'Preview links of this page' });
    await everything.getByTestId('preview-link').filter({ hasText: 'For the partner' }).getByRole('button', { name: /Views and responses/ }).click();
    const seen = member.page.getByRole('dialog', { name: /Views and responses of “For the partner”/ });
    await expect(seen.getByText('Who the reviewers are and what they wrote is shown to Editors and above.')).toBeVisible({ timeout: 30_000 });
    await expect(seen.getByRole('listitem').filter({ hasText: 'Response: Looks good' })).toBeVisible();
    await expect(seen).not.toContainText(REVIEWER);
    await expect(seen.getByText('People who may open it')).toHaveCount(0);
    await seen.getByRole('button', { name: 'Close' }).first().click();
    await everything.getByRole('button', { name: 'Close' }).first().click();
    // The API itself refuses the Viewer what the card does not offer
    expect((await member.page.request.post(`/api/cms/content/page/${await idOf(page, KEY.slug)}/preview/`, { headers: H, data: { access_type: 'public' } })).status()).toBe(403);
    await card(member.page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot(member.page, '52-preview-links-as-a-viewer');

    // Taken off the team: signed in still, the link is not for their account any more, and says nothing of the draft
    const members = (await (await page.request.get(`/api/tenants/${tenantId}/members`)).json()) as { members?: Array<{ id: string; user?: { email?: string }; email?: string }> };
    const mine = (members.members ?? []).find((m) => (m.user?.email ?? m.email) === VIEWER);
    expect(mine, 'the Viewer is a member').toBeTruthy();
    expect((await page.request.delete(`/api/tenants/${tenantId}/members/${mine!.id}`)).status()).toBeLessThan(300);
    await member.page.goto(url.team);
    await expect(member.page.getByRole('heading', { level: 1 })).toHaveText('This preview is not for your account');
    expect(await member.page.title()).toBe('Not for your account · Preview');
    expect(await member.page.content()).not.toContain('Tulips');
    await shot(member.page, '64-preview-page-not-for-your-account');
    // Out, and back here to sign in with another account
    await member.page.getByRole('button', { name: 'Sign out and use another account' }).click();
    await member.page.waitForURL((u) => u.pathname === '/login', { timeout: 30_000 });
    expect(member.page.url()).not.toContain(token);
    await member.context.close();

    // The Editor sees that the member opened it, by name
    await open(page);
    await card(page).getByRole('button', { name: /Show all \d+ links/ }).click();
    const all = page.getByRole('dialog', { name: 'Preview links of this page' });
    await all.getByTestId('preview-link').filter({ hasText: 'Team check' }).getByRole('button', { name: /Views and responses/ }).click();
    const views = page.getByRole('dialog', { name: /Views and responses of “Team check”/ });
    await expect(views.getByRole('listitem').filter({ hasText: `${VIEWER} (team member)` }).first()).toBeVisible({ timeout: 30_000 });
    await expect(views.getByRole('listitem').filter({ hasText: 'Read it, no changes from me.' })).toContainText('Response: Just a comment');
    await views.getByRole('button', { name: 'Close' }).first().click();
    await all.getByRole('button', { name: 'Close' }).first().click();
  });

  test('on a phone the card, the dialog and the preview page fit and can be pressed', async ({ page, browser }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, KEY.other);
    const create = card(page).getByRole('button', { name: 'New preview link…' });
    expect((await create.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shot(page, '53-preview-links-on-a-phone');
    await create.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'New preview link' })).toBeVisible();
    await dialog.getByLabel(/Team members/).check();
    await expect(dialog.getByLabel('Password (optional)')).toHaveCount(0);
    await expect(dialog.getByTestId('hand-out')).toHaveText(/^Team members of this environment who have this link can read .* after signing in\.$/);
    await dialog.getByLabel(/Anyone with the link/).check();
    // The password field with its two buttons fits
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect.poll(async () => (await dialog.getByRole('button', { name: 'Make link' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await shot(page, '54-new-preview-link-on-a-phone');
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview link made' })).toBeVisible({ timeout: 30_000 });
    url.phone = await dialog.getByLabel('Link').inputValue();
    await dialog.getByRole('button', { name: 'Done' }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // Views and responses at this width (of the first page's link, which has some)
    await open(page);
    await card(page).getByRole('button', { name: /Show all \d+ links/ }).click();
    const all = page.getByRole('dialog', { name: 'Preview links of this page' });
    await all.getByRole('button', { name: /Views and responses: For the board/ }).click();
    const views = page.getByRole('dialog', { name: /Views and responses of “For the board”/ });
    await expect(views.getByText(/2 responses\./)).toBeVisible({ timeout: 30_000 });
    const viewsBox = (await views.boundingBox())!;
    expect(viewsBox.x).toBeGreaterThanOrEqual(0);
    expect(viewsBox.x + viewsBox.width).toBeLessThanOrEqual(390);
    expect(await views.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await shot(page, '65-preview-link-views-on-a-phone');
    await views.getByRole('button', { name: 'Close' }).first().click();
    await all.getByRole('button', { name: 'Close' }).first().click();

    const phone = await stranger(browser, { viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    await phone.page.goto(url.phone);
    await expect(phone.page.getByRole('heading', { level: 1 })).toHaveText('Autumn notes');
    expect(await phone.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    for (const control of [phone.page.getByRole('button', { name: 'Send response' }), phone.page.locator('label').filter({ hasText: 'Looks good' })]) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shot(phone.page, '55-preview-page-on-a-phone-dark');
    await phone.page.goto(url.locked!);
    await expect(phone.page.getByRole('heading', { level: 1 })).toHaveText('This preview needs a password');
    await expect(phone.page.getByText('This is a preview of a draft.')).toHaveCount(0);
    expect(await phone.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await shot(phone.page, '56-preview-page-password-on-a-phone-dark');
    await phone.context.close();
  });

  test('a deleted link stops working, and so does every link of an item in the trash', async ({ page, browser }) => {
    test.setTimeout(180_000);
    await open(page);
    await card(page).getByRole('button', { name: /Show all \d+ links/ }).click();
    const all = page.getByRole('dialog', { name: 'Preview links of this page' });
    await all.getByRole('button', { name: /Delete: For the agency/ }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete “For the agency”?' });
    await expect(confirm.getByText('Whoever has this link can no longer open it.')).toBeVisible();
    await shot(page, '57-delete-a-preview-link');
    await confirm.getByRole('button', { name: 'Delete link' }).click();
    await expect(confirm).toHaveCount(0, { timeout: 30_000 });
    // Said in the list it was deleted from
    await expect(all.getByTestId('all-links-said')).toHaveText('Deleted the link “For the agency”. It no longer opens.');
    await expect(all.getByTestId('preview-link').filter({ hasText: 'For the agency' })).toHaveCount(0);
    await all.getByRole('button', { name: 'Close' }).first().click();

    const visitor = await stranger(browser);
    await visitor.page.goto(url.locked!);
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('This preview link does not work');
    await expect(visitor.page.getByText('It may have been deleted, or the address may be incomplete. Ask the person who sent you the link for a new one.')).toBeVisible();
    expect(await visitor.page.title()).toBe('Link does not work · Preview');
    // An end state: only the badge above it, and nothing to try again
    await expect(visitor.page.getByText('This is a preview of a draft.')).toHaveCount(0);
    await expect(visitor.page.getByRole('link', { name: 'Try again' })).toHaveCount(0);
    await expect(visitor.page.locator('form')).toHaveCount(0);
    await shot(visitor.page, '58-preview-page-link-does-not-work');
    // An address that never was a link gets the same page
    await visitor.page.goto(`${new URL(url.locked!).origin}/preview/${'x'.repeat(43)}`);
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('This preview link does not work');

    // The other page goes to the trash: its link stops with it
    await visitor.page.goto(url.phone!);
    await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('Autumn notes');
    await ok(await page.request.delete(`/api/cms/pages/${KEY.type}/${KEY.other}/`, { headers: H }), 'to the trash');
    await expect(async () => {
      await visitor.page.goto(url.phone!);
      await expect(visitor.page.getByRole('heading', { level: 1 })).toHaveText('This preview link does not work', { timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await visitor.context.close();
  });
});
