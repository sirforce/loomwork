import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { useEnvironment as switchTo } from './helpers';

/**
 * Scheduling in the content editors (spec 083, step 2), in the browser, with the worker of the stack running the
 * schedules: a draft, a live page with a draft that waits, and a page that cannot be published are scheduled for
 * the same minute; meanwhile a schedule is made with the keyboard alone, changed and cancelled, a Viewer looks, the
 * list of the environment is read, and a phone is tried. Then the minute comes: the draft is on the site, the
 * waiting draft is on the site, and the third says why it is not.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (made-up data), numbered on from the History tab's.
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
/** For a picture of the card: it at the top of what is seen */
const frame = async (page: Page) => { if (SHOTS) await page.getByRole('region', { name: 'Schedule' }).evaluate((card) => card.scrollIntoView({ block: 'center' })); };

test.describe.configure({ mode: 'serial' });

test.describe('scheduling in the content editors', () => {
  const tag = Date.now().toString(36);
  const KEY = { type: `event-${tag}`, draft: `opening-night-${tag}`, live: `season-pass-${tag}`, broken: `winter-gala-${tag}`, plain: `spring-fair-${tag}` };
  let H: Record<string, string>;
  /** The minute the three schedules are for: far enough off for everything before it, near enough to wait for */
  let at: Date;

  const ok = async (res: { status(): number; text(): Promise<string> }, what: string) => expect(res.status(), `${what}: ${await res.text()}`).toBeLessThan(300);
  const idOf = async (page: Page, slug: string) => (((await (await page.request.get(`/api/cms/admin/content-items/?type=page&page_type=${KEY.type}&slug=${slug}`, { headers: H })).json()) as { data?: Array<{ id: string }> }).data ?? [])[0]?.id;
  const scheduleOf = async (page: Page, slug: string) => (await (await page.request.get(`/api/cms/content/page/${await idOf(page, slug)}/schedule/`, { headers: H })).json()) as { data?: { status: string; publish_at: string; unpublish_at: string | null; timezone: string; failure: { reason: string } | null; created_by: { name: string } | null } };
  const site = async (page: Page, slug: string) => page.request.get(`/api/cms/pages/${KEY.type}/${slug}/`, { headers: H });
  const card = (page: Page) => page.getByRole('region', { name: 'Schedule' });
  /** The row of one of this run's pages in Content → Scheduled (by where it leads: titles are not unique on a stack that is kept) */
  const rowOf = (page: Page, slug: string) => page.getByTestId('scheduled-list').getByRole('listitem').filter({ has: page.locator(`a[href$="/${slug}"]`) });
  const open = async (page: Page, slug: string) => {
    await page.goto(`/content/pages/${KEY.type}/${slug}`);
    await expect(card(page)).toBeVisible({ timeout: 30_000 });
    await expect(card(page).getByText('Loading the schedule…')).toHaveCount(0, { timeout: 30_000 });
  };
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const clock = (d: Date) => d.toISOString().slice(11, 16);

  test.beforeEach(async ({ page }) => {
    H = { 'X-Loomwork-Environment': (await switchTo(page, 'Development')).environmentId };
  });
  // Leave the editor as a person does, by going elsewhere: the tab gives the edit lock up on its way out
  test.afterEach(async ({ page }) => {
    await page.goto('/content/pages').catch(() => undefined);
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  });

  test('schedules a draft from its editor: says exactly what will happen, and shows who scheduled it for when', async ({ page }) => {
    test.setTimeout(180_000);
    await ok(await page.request.post('/api/cms/admin/page-types/', { headers: H, data: { name: `Event ${tag}`, slug: KEY.type, schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }, { key: 'headline', name: 'Headline', type: 'short_text', required: true }, { key: 'body', name: 'Body', type: 'long_text' }] } } }), 'page type');
    await ok(await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: KEY.type, slug: KEY.draft, status: 'draft', fields: { title: 'Opening night', headline: 'Doors at seven', body: 'The season opens.' } } }), 'a draft');
    await ok(await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: KEY.type, slug: KEY.live, status: 'published', fields: { title: 'Season pass', headline: 'On sale now', body: 'Early price.' } } }), 'a live page');
    await ok(await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: KEY.type, slug: KEY.broken, status: 'draft', fields: { title: 'Winter gala', headline: '', body: 'To be announced.' } } }), 'a page that cannot be published');
    await ok(await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: KEY.type, slug: KEY.plain, status: 'draft', fields: { title: 'Spring fair', headline: 'Stalls and music', body: 'In the square.' } } }), 'a page to schedule and cancel');
    await expect.poll(async () => idOf(page, KEY.plain), { timeout: 30_000 }).toBeTruthy();
    await ok(await page.request.patch(`/api/cms/pages/${KEY.type}/${KEY.live}/`, { headers: H, data: { status: 'draft', fields: { headline: 'Last week at this price' } } }), 'a draft over the live page');

    // Four minutes or so from now, on the minute: time for the rest of this file, and not long to wait at its end
    at = new Date(Math.ceil((Date.now() + 210_000) / 60_000) * 60_000);

    await open(page, KEY.draft);
    await expect(card(page)).toContainText('Not scheduled.');
    // "Schedule…" is beside Publish, and on the card: the same dialog
    await expect(card(page).getByRole('button', { name: 'Schedule…' })).toBeVisible();
    await page.getByTestId('schedule-button').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Schedule this page' })).toBeVisible();
    // The zones are offered by city, the reader's own first
    await expect(dialog.getByLabel('Time zone').locator('optgroup').first()).toHaveAttribute('label', 'Your time zone');
    await expect(dialog.getByLabel('Time zone').locator('option[value="Europe/London"]')).toHaveText(/^London \(Europe\), GMT\+[01]$/);
    await dialog.getByLabel('Time zone').selectOption('UTC');
    await dialog.getByLabel('Date', { exact: true }).fill(day(at));
    await dialog.getByLabel('Time', { exact: true }).fill(clock(at));
    await expect(dialog.getByTestId('schedule-sentence')).toContainText('(UTC), in ');
    await expect(dialog.getByTestId('schedule-sentence')).toContainText('this page is published with whatever has been saved by then, including changes made after today.');
    await shot(page, '16-schedule-a-page');
    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });

    // The card says it is scheduled, for when, in which zone and by whom; what was done is announced; the keyboard is on the card
    await expect(card(page)).toContainText('Scheduled');
    await expect(card(page).getByTestId('schedule-said')).toContainText('Scheduled for ');
    await expect(card(page).getByRole('button', { name: 'Change…' })).toBeFocused();
    await expect(card(page).locator('time').first()).toHaveAttribute('datetime', at.toISOString());
    await expect(card(page)).toContainText(/Publishes on .* \(UTC\)/);
    await expect(card(page)).toContainText(`Scheduled by ${ADMIN}`);
    // The mark beside the status says when, and leads to the card
    await expect(page.getByTestId('scheduled-mark')).toHaveText(/^Scheduled · /);
    await page.getByTestId('scheduled-mark').click();
    await expect(card(page)).toBeFocused();
    await expect(page.getByTestId('schedule-button')).toHaveCount(0);
    await frame(page);
    await shot(page, '17-schedule-card-scheduled');
    expect((await scheduleOf(page, KEY.draft)).data).toMatchObject({ status: 'pending', publish_at: at.toISOString(), timezone: 'UTC', created_by: { name: ADMIN } });
    expect((await site(page, KEY.draft)).status()).toBe(404);

    // The other two for the same minute. (Through the API: what the dialog sends.)
    for (const slug of [KEY.live, KEY.broken]) await ok(await page.request.post(`/api/cms/content/page/${await idOf(page, slug)}/schedule/`, { headers: H, data: { schedule_type: 'one_time', publish_at: at.toISOString(), timezone: 'UTC' } }), `schedule ${slug}`);
    // A page that is on the site already says what its schedule will put there
    await open(page, KEY.live);
    await expect(card(page).getByTestId('schedule-does')).toHaveText('Every change saved to this page by then goes on the site, finished or not (the same as pressing “Publish changes” at that moment). Until then the site stays as it is now.');
    // The list of pages marks the ones that are scheduled
    await page.goto('/content/pages');
    await expect(page.getByTestId('scheduled-badge').first()).toHaveText(/^Scheduled · /, { timeout: 30_000 });
    expect(await page.getByTestId('scheduled-badge').count()).toBeGreaterThanOrEqual(3);
    await shot(page, '29-pages-list-with-scheduled-marks');
  });

  test('with the keyboard alone: a schedule with a time to take it down, refused until it makes sense, then changed and cancelled', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page, KEY.plain);
    const opener = card(page).getByRole('button', { name: 'Schedule…' });
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Schedule this page' })).toBeVisible();
    await dialog.getByLabel('Time zone').selectOption('Europe/London');
    await dialog.getByLabel('Date', { exact: true }).fill('2031-01-06');
    await dialog.getByLabel('Time', { exact: true }).fill('09:00');
    await dialog.getByRole('checkbox', { name: 'Also take it down at a time' }).focus();
    await page.keyboard.press('Space');
    await dialog.getByLabel('Take-down date').fill('2031-01-06');
    await dialog.getByLabel('Take-down time').fill('08:00');
    // Enter in a field sends the form: it is refused, says why at the field, and the keyboard goes there
    await page.keyboard.press('Enter');
    await expect(dialog.getByLabel('Take-down time')).toBeFocused();
    await expect(dialog.getByLabel('Take-down time')).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog).toContainText('This must be after the time it is published.');
    expect((await scheduleOf(page, KEY.plain)).data).toBeUndefined();
    await dialog.getByLabel('Take-down date').fill('2031-02-03');
    await dialog.getByLabel('Take-down time').fill('18:00');
    await expect(dialog.getByTestId('schedule-sentence')).toHaveText(/^On Monday, January 6, 2031 at 9:00 AM \(Europe\/London\), in [\d,]+ days, this page is published with whatever has been saved by then, including changes made after today\. It comes off the site on Monday, February 3, 2031 at 6:00 PM \(Europe\/London\)\.$/);
    await shot(page, '18-schedule-with-a-take-down-time');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(card(page).getByRole('button', { name: 'Change…' })).toBeFocused();
    await expect(card(page)).toContainText('Publishes on Monday, January 6, 2031 at 9:00 AM (Europe/London)');
    await expect(card(page)).toContainText('Comes off the site on Monday, February 3, 2031 at 6:00 PM (Europe/London)');
    expect((await scheduleOf(page, KEY.plain)).data).toMatchObject({ status: 'pending', publish_at: '2031-01-06T09:00:00.000Z', unpublish_at: '2031-02-03T18:00:00.000Z', timezone: 'Europe/London' });

    // Change: it starts from what the schedule says, in its own zone; Escape leaves it as it is and gives the keyboard back
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('heading', { name: 'Change the schedule' })).toBeVisible();
    await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue('2031-01-06');
    await expect(dialog.getByLabel('Time zone')).toHaveValue('Europe/London');
    await expect(dialog).toContainText('This takes the place of the schedule there is now.');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: 'Change…' })).toBeFocused();
    await page.keyboard.press('Enter');
    await dialog.getByLabel('Time', { exact: true }).fill('10:30');
    await dialog.getByRole('button', { name: 'Change schedule' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(card(page)).toContainText('Publishes on Monday, January 6, 2031 at 10:30 AM (Europe/London)');
    expect((await scheduleOf(page, KEY.plain)).data).toMatchObject({ publish_at: '2031-01-06T10:30:00.000Z' });

    // Publishing by hand leaves the schedule, and the editor says that it is still there
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Unpublish' })).toBeVisible({ timeout: 30_000 });
    // A schedule is easily forgotten once the page was published by hand: a notice says what it will do, with the two things to do
    const reminder = page.getByTestId('still-scheduled');
    await expect(reminder).toContainText('This page is still scheduled.', { timeout: 30_000 });
    await expect(reminder).toContainText('On Monday, January 6, 2031 at 10:30 AM (Europe/London), every change saved to this page by then goes on the site, finished or not (the same as pressing “Publish changes” at that moment). Until then the site stays as it is now.');
    await expect(page.getByTestId('scheduled-mark')).toHaveText('Scheduled · Jan 6, 10:30 AM');
    await shot(page, '19-published-by-hand-still-scheduled');
    await reminder.getByRole('button', { name: 'Keep it' }).click();
    await expect(reminder).toHaveText('');
    await expect(card(page).getByTestId('schedule-does')).toContainText('Every change saved to this page by then goes on the site');

    // Cancel: asks first; keeping it gives the keyboard back; cancelling says so and offers to schedule again
    const cancel = card(page).getByRole('button', { name: 'Cancel schedule' });
    await cancel.click();
    await expect(dialog.getByRole('heading', { name: 'Cancel the schedule?' })).toBeVisible();
    await expect(dialog).toContainText('Changes saved to this page will not go on the site on Monday, January 6, 2031 at 10:30 AM (Europe/London). It will not be taken off the site on Monday, February 3, 2031 at 6:00 PM (Europe/London) either. Nothing else changes.');
    await shot(page, '20-cancel-a-schedule');
    await dialog.getByRole('button', { name: 'Keep the schedule' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(cancel).toBeFocused();
    await cancel.click();
    await dialog.getByRole('button', { name: 'Cancel schedule' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(card(page).getByTestId('schedule-said')).toHaveText('The schedule is cancelled. Nothing else changed.');
    await expect(card(page)).toContainText('Not scheduled.');
    await expect(card(page)).toContainText('The last schedule was cancelled.');
    await expect(card(page).getByRole('button', { name: 'Schedule…' })).toBeFocused();
    await expect(page.getByTestId('scheduled-mark')).toHaveCount(0);
    expect((await scheduleOf(page, KEY.plain)).data).toMatchObject({ status: 'cancelled' });
    // The page is on the site now: a schedule may only take it down. From "Schedule…" beside Publish
    await page.getByTestId('schedule-button').click();
    await expect(dialog.getByRole('radio', { name: /Publish what is saved by then/ })).toBeChecked();
    await dialog.getByRole('radio', { name: /Only take it off the site/ }).check();
    await expect(dialog.getByLabel('Date', { exact: true })).toHaveCount(0);
    await dialog.getByLabel('Time zone').selectOption('Asia/Tokyo');
    await dialog.getByLabel('Take-down date').fill('2031-02-03');
    await dialog.getByLabel('Take-down time').fill('18:00');
    await expect(dialog.getByTestId('schedule-sentence')).toHaveText(/^On Monday, February 3, 2031 at 6:00 PM \(Asia\/Tokyo\), in [\d,]+ days, this page comes off the site\. Until then it stays on the site, and changes you publish still go on it\.$/);
    // (The browser of this test is not in Tokyo: its own time is said too)
    await expect(dialog.getByTestId('schedule-local')).toHaveText(/^That is .* your time\.$/);
    await shot(page, '31-schedule-only-a-take-down');
    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    // On the site, to be taken down: said so, with how to change it; it can be cancelled, not changed
    await expect(card(page)).toContainText('On the site, to be taken down');
    await expect(card(page)).toContainText('Comes off the site on Monday, February 3, 2031 at 6:00 PM (Asia/Tokyo)');
    await expect(card(page)).toContainText('To change the take-down time, cancel and schedule again.');
    await expect(card(page).getByRole('button', { name: 'Change…' })).toHaveCount(0);
    await expect(page.getByTestId('scheduled-mark')).toHaveText(/^Comes off the site · /);
    expect((await scheduleOf(page, KEY.plain)).data).toMatchObject({ status: 'active', unpublish_at: '2031-02-03T09:00:00.000Z', timezone: 'Asia/Tokyo' });
    await frame(page);
    await shot(page, '32-on-the-site-to-be-taken-down');
    await card(page).getByRole('button', { name: 'Cancel schedule' }).click();
    await expect(dialog).toContainText('This page will not be taken off the site on Monday, February 3, 2031 at 6:00 PM (Asia/Tokyo). It stays on the site. Nothing else changes.');
    await dialog.getByRole('button', { name: 'Cancel schedule' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(card(page)).toContainText('Not scheduled.');

    // A recurring schedule, made through the API, is shown as what it is: it can be cancelled, not changed
    await ok(await page.request.post(`/api/cms/content/page/${await idOf(page, KEY.plain)}/schedule/`, { headers: H, data: { schedule_type: 'recurring', recurring_rule: { frequency: 'daily', start_date: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10) }, window_start: '09:00', window_end: '17:00', timezone: 'UTC' } }), 'a recurring schedule');
    await open(page, KEY.plain);
    await expect(card(page)).toContainText('A recurring schedule made through the API. It cannot be changed here.');
    await expect(card(page)).toContainText(/Next: .* \(UTC\)/);
    await expect(card(page).getByRole('button', { name: 'Change…' })).toHaveCount(0);
    await frame(page);
    await shot(page, '33-a-recurring-schedule-read-only');
    await card(page).getByRole('button', { name: 'Cancel schedule' }).click();
    await dialog.getByRole('button', { name: 'Cancel schedule' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(card(page)).toContainText('Not scheduled.');

    // Both are in the audit log, with the times and never the text
    type Entry = { action: string; metadata?: Record<string, unknown> };
    let made: Entry[] = [];
    await expect.poll(async () => (made = ((await (await page.request.get('/api/cms/admin/audit/?action=content.schedule&page_size=50', { headers: H })).json()) as { data: Entry[] }).data).filter((e) => e.action === 'content.schedule.cancelled').length, { timeout: 30_000 }).toBeGreaterThan(0);
    expect(made.some((e) => e.action === 'content.schedule.created' && e.metadata?.publish_at === '2031-01-06T10:30:00.000Z' && e.metadata?.replaced === true)).toBe(true);
    expect(JSON.stringify(made)).not.toMatch(/Stalls and music|In the square/);
  });

  test('a time that has passed is refused before anything is sent, and a clock time that does not exist is explained', async ({ page }) => {
    await open(page, KEY.plain);
    await card(page).getByRole('button', { name: 'Schedule…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Date', { exact: true }).fill('2020-01-06');
    // Said as soon as the date is there; asking to schedule sends nothing and puts the keyboard on the field
    await expect(dialog).toContainText('That day has passed. Choose one that is still to come, or publish now.');
    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
    await expect(dialog.getByLabel('Date', { exact: true })).toBeFocused();
    await expect(dialog.getByTestId('schedule-sentence')).toHaveCount(0);
    // London, 30 March 2031: the clocks go from 01:00 to 02:00
    await dialog.getByLabel('Time zone').selectOption('Europe/London');
    await dialog.getByLabel('Date', { exact: true }).fill('2031-03-30');
    await dialog.getByLabel('Time', { exact: true }).fill('01:30');
    await expect(dialog.getByTestId('schedule-clock-note')).toHaveText('1:30 AM does not exist on that day in Europe/London, because the clocks go forward. It will run at 2:30 AM.');
    await shot(page, '21-a-clock-time-that-does-not-exist');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect((await scheduleOf(page, KEY.plain)).data).toMatchObject({ status: 'cancelled' });
  });

  test('a schedule that is past due and has not run says that the job worker may not be running', async ({ page }) => {
    // The clock of this browser is put ten minutes on, as it would be if the worker had stopped: the schedule is
    // still waiting on the server (it is for years ahead there), and the page must say that something is wrong
    await ok(await page.request.post(`/api/cms/content/page/${await idOf(page, KEY.plain)}/schedule/`, { headers: H, data: { schedule_type: 'one_time', publish_at: '2031-01-06T09:00:00Z', timezone: 'UTC' } }), 'a schedule');
    await page.clock.install({ time: new Date('2031-01-06T08:59:00Z') });
    await open(page, KEY.plain);
    await expect(card(page)).toContainText('Publishes on Monday, January 6, 2031 at 9:00 AM (UTC)');
    await expect(card(page).getByTestId('schedule-overdue')).toHaveCount(0);
    await page.clock.fastForward('11:00');
    const overdue = card(page).getByTestId('schedule-overdue');
    await expect(overdue).toHaveText('This was due at Monday, January 6, 2031 at 9:00 AM (UTC) and has not run yet. The job worker may not be running. Ask an Admin, or publish it now.', { timeout: 30_000 });
    await frame(page);
    await shot(page, '34-a-schedule-that-is-overdue');
    await page.goto('/content/scheduled');
    await page.clock.fastForward('01:00');
    await expect(page.getByTestId('scheduled-overdue').first()).toContainText('has not run yet', { timeout: 30_000 });
    // An Editor cancels it from its row, after the same question as in the editor
    const row = rowOf(page, KEY.plain);
    await row.getByRole('button', { name: 'Cancel the schedule of Spring fair' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Nothing else changes.');
    await dialog.getByRole('button', { name: 'Cancel schedule' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('scheduled-said')).toHaveText('The schedule of Spring fair is cancelled. Nothing else changed.');
    expect((await scheduleOf(page, KEY.plain)).data).toMatchObject({ status: 'cancelled' });
  });

  test('a Viewer sees a schedule and cannot change it', async ({ page, browser, request }) => {
    test.setTimeout(180_000);
    const { tenantId } = await switchTo(page, 'Development');
    const email = `viewer-s-${tag}@example.com`;
    await request.delete(`${MAIL}/messages`);
    expect((await page.request.post(`/api/tenants/${tenantId}/invites`, { data: { email, role: 'VIEWER' } })).status()).toBe(201);
    const invite = linkIn(await mailTo(request, email, 'invited'), '/invite/');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const viewer = await context.newPage();
    expect((await context.request.post('/api/auth/sign-up/email', { data: { email, password: 'viewer-password-not-secret-123', name: 'Vic Viewer' } })).ok()).toBeTruthy();
    await viewer.goto(linkIn(await mailTo(request, email, 'Verify your email'), '/api/auth/verify-email'));
    expect((await context.request.post(`/api/invites/${invite.split('/invite/')[1]}/accept`)).ok()).toBeTruthy();
    const { environmentId } = await switchTo(viewer, 'Development');
    const headers = { 'X-Loomwork-Environment': environmentId };

    await viewer.goto(`/content/pages/${KEY.type}/${KEY.broken}`);
    const theirs = viewer.getByRole('region', { name: 'Schedule' });
    await expect(theirs).toContainText('Scheduled', { timeout: 30_000 });
    await expect(theirs).toContainText('Editors can change or cancel it.');
    await expect(theirs.getByRole('button')).toHaveCount(0);
    await viewer.goto('/content/scheduled');
    await expect(viewer.getByTestId('scheduled-list').getByRole('list')).toBeVisible({ timeout: 30_000 });
    // And the server refuses what the screen does not offer
    const id = await idOf(page, KEY.broken);
    expect((await context.request.post(`/api/cms/content/page/${id}/schedule/`, { headers, data: { schedule_type: 'one_time', publish_at: '2031-01-06T09:00:00Z' } })).status()).toBe(403);
    expect((await context.request.delete(`/api/cms/content/page/${id}/schedule/`, { headers })).status()).toBe(403);
    expect((await scheduleOf(page, KEY.broken)).data).toMatchObject({ status: 'pending' });
    await context.close();
  });

  test('Content → Scheduled lists what is to come with a way to each item, and says so when there is nothing', async ({ page }) => {
    await page.goto('/content/scheduled');
    await expect(page.getByRole('heading', { level: 1, name: 'Scheduled in Development' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Upcoming schedules, soonest first' })).toBeVisible({ timeout: 30_000 });
    const list = page.getByTestId('scheduled-list').getByRole('list');
    await expect(list).toBeVisible({ timeout: 30_000 });
    for (const slug of [KEY.draft, KEY.live, KEY.broken]) await expect(rowOf(page, slug)).toHaveCount(1);
    // (Cancelled: not among what is to come)
    await expect(rowOf(page, KEY.plain)).toHaveCount(0);
    const row = rowOf(page, KEY.live);
    await expect(row).toContainText('Page · Scheduled');
    await expect(row).toContainText('On the site now');
    await expect(row).toContainText(`Scheduled by ${ADMIN}`);
    await expect(row.locator('time')).toHaveAttribute('datetime', at.toISOString());
    await shot(page, '22-content-scheduled');
    // The filters
    await page.getByLabel('Kind of content').selectOption('post');
    await expect(page.getByTestId('scheduled-empty')).toHaveText('Nothing matches these filters.');
    await page.getByLabel('Kind of content').selectOption('');
    await page.getByLabel('Show').selectOption('cancelled');
    await expect(page.getByRole('list', { name: 'Cancelled schedules' })).toBeVisible();
    await expect(rowOf(page, KEY.plain)).toContainText('Cancelled on ');
    // To the item's editor, from the list
    await page.getByLabel('Show').selectOption('upcoming');
    await rowOf(page, KEY.draft).getByRole('link', { name: 'Opening night' }).click();
    await expect(page).toHaveURL(new RegExp(`/content/pages/${KEY.type}/${KEY.draft}$`));
    // It is in the navigation
    await expect(page.getByRole('link', { name: 'Scheduled', exact: true }).first()).toBeVisible();

    // An environment with nothing scheduled says so, and where a schedule is made
    await switchTo(page, 'Staging');
    await page.goto('/content/scheduled');
    await expect(page.getByRole('heading', { level: 1, name: 'Scheduled in Staging' })).toBeVisible();
    await expect(page.getByTestId('scheduled-empty')).toHaveText('Nothing is scheduled. To schedule a page, a post or a collection item, open it and use “Schedule…”.', { timeout: 30_000 });
    await shot(page, '23-nothing-scheduled');

    // Outside Development the sentence names the environment
    const staging = { 'X-Loomwork-Environment': (await switchTo(page, 'Staging')).environmentId };
    await ok(await page.request.post('/api/cms/pages/', { headers: staging, data: { page_type: null, slug: `staging-notice-${tag}`, status: 'draft', fields: { title: 'Staging notice', content: '<p>Soon.</p>' } } }), 'a page in Staging');
    await expect.poll(async () => (await page.request.get(`/api/cms/pages/*/staging-notice-${tag}/?preview=1`, { headers: staging })).status(), { timeout: 30_000 }).toBe(200);
    await page.goto(`/content/pages/*/staging-notice-${tag}`);
    await page.getByTestId('schedule-button').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Date', { exact: true }).fill('2031-01-06');
    await expect(dialog.getByTestId('schedule-sentence')).toHaveText(/^In Staging: on Monday, January 6, 2031 at 9:00 AM \(/);
    await shot(page, '30-schedule-sentence-in-staging');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });

  test('on a phone the card, the dialog and the list fit and can be pressed', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await open(page, KEY.broken);
    await card(page).scrollIntoViewIfNeeded();
    await fits();
    for (const button of await card(page).getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await frame(page);
    await shot(page, '24-schedule-card-on-a-phone');
    await card(page).getByRole('button', { name: 'Change…' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Change the schedule' })).toBeVisible();
    // (Measured once the dialog has finished opening: it grows into place)
    for (const control of [dialog.getByLabel('Date', { exact: true }), dialog.getByLabel('Time', { exact: true }), dialog.getByLabel('Time zone'), dialog.getByRole('button', { name: 'Change schedule' }), dialog.getByRole('button', { name: 'Cancel', exact: true })]) {
      await expect.poll(async () => (await control.boundingBox())!.height, { timeout: 5_000 }).toBeGreaterThanOrEqual(44);
    }
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await shot(page, '25-schedule-dialog-on-a-phone');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.goto('/content/scheduled');
    await expect(page.getByTestId('scheduled-list').getByRole('list')).toBeVisible({ timeout: 30_000 });
    await fits();
    for (const control of [page.getByLabel('Kind of content'), page.getByLabel('Show')]) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shot(page, '26-content-scheduled-on-a-phone');
  });

  test('the minute comes: the draft is on the site, the waiting draft is on the site, and the third says why it is not', async ({ page }) => {
    test.setTimeout(360_000);
    // The editor of the page that cannot be published is open when its time comes: its card says what happened by itself
    await open(page, KEY.broken);

    // (The worker looks every minute)
    await expect.poll(async () => (await site(page, KEY.draft)).status(), { timeout: 300_000, intervals: [5_000], message: 'the scheduled draft is on the site' }).toBe(200);
    expect(((await (await site(page, KEY.draft)).json()) as { data: { fields: { headline: string } } }).data.fields.headline).toBe('Doors at seven');
    // The page that was on the site shows what waited as a draft
    await expect.poll(async () => ((await (await site(page, KEY.live)).json()) as { data: { fields: { headline: string } } }).data.fields.headline, { timeout: 120_000, intervals: [5_000] }).toBe('Last week at this price');
    // The third was not published, and says why and what to do, without the page being reloaded
    const failed = card(page).getByTestId('schedule-failed');
    await expect(failed).toBeVisible({ timeout: 120_000 });
    await expect(failed).toContainText('Could not run');
    await expect(failed).toContainText('Something required was missing or not valid, so nothing was published');
    await expect(failed).toContainText('It was due on ');
    await expect(failed).toContainText('It will not be tried again automatically.');
    // What happened by itself was announced
    await expect(card(page).getByTestId('schedule-said')).toHaveText('The schedule could not run.');
    await expect(failed).toContainText(/Headline/);
    await expect(failed).toContainText('Put it right in the Content tab, then schedule it again or publish it.');
    await expect(card(page).getByRole('button', { name: 'Schedule again…' })).toBeVisible();
    await expect(page.getByTestId('scheduled-mark')).toHaveCount(0);
    expect((await site(page, KEY.broken)).status()).toBe(404);
    expect((await scheduleOf(page, KEY.broken)).data).toMatchObject({ status: 'failed', failure: { reason: 'content_invalid' } });
    await frame(page);
    await shot(page, '27-schedule-could-not-run');

    // The list says that one could not run, and shows it with its reason
    await page.goto('/content/scheduled');
    const notice = page.getByTestId('scheduled-failed-notice');
    await expect(notice).toContainText('could not run', { timeout: 30_000 });
    await notice.getByRole('button', { name: /^Show (it|them)$/ }).click();
    await expect(page.getByRole('list', { name: 'Schedules that could not run' })).toBeVisible();
    await expect(rowOf(page, KEY.broken)).toContainText('Something required was missing or not valid, so nothing was published');
    await shot(page, '28-content-scheduled-could-not-run');
    // Seen: dismissed in its editor, it is no longer counted
    await open(page, KEY.broken);
    await card(page).getByRole('button', { name: 'Dismiss' }).click();
    await expect(card(page).getByTestId('schedule-said')).toHaveText('Dismissed.');
    await expect(card(page)).toContainText('Not scheduled.');
    await expect(card(page).getByRole('button', { name: 'Schedule…' })).toBeFocused();
    await page.goto('/content/scheduled');
    await page.getByLabel('Show').selectOption('failed');
    await expect(page.getByTestId('scheduled-empty').or(page.getByRole('list', { name: 'Schedules that could not run' }))).toBeVisible({ timeout: 30_000 });
    await expect(rowOf(page, KEY.broken)).toHaveCount(0);

    // The draft that went live: its editor says nothing is scheduled any more, and its history says who published it
    await open(page, KEY.draft);
    await expect(card(page)).toContainText('Not scheduled.');
    await expect(card(page)).toContainText('The last schedule ran on');
    await expect(page.getByRole('button', { name: 'Unpublish' })).toBeVisible();
    await page.getByRole('tab', { name: 'History', exact: true }).click();
    const versions = page.getByRole('list', { name: 'Versions, newest first' });
    await expect(versions.getByRole('listitem').first()).toContainText('On the site', { timeout: 30_000 });
    await expect(versions.getByRole('listitem').first()).toContainText('Loomwork');
    // In the audit log as the scheduler's, and the failure with its reason
    type Entry = { action: string; actor?: { type?: string; label?: string }; metadata?: Record<string, unknown> };
    const audit = async (action: string) => ((await (await page.request.get(`/api/cms/admin/audit/?action=${action}&page_size=50`, { headers: H })).json()) as { data: Entry[] }).data;
    await expect.poll(async () => (await audit('content.schedule.failed')).some((e) => e.metadata?.reason === 'content_invalid'), { timeout: 30_000 }).toBe(true);
    await expect.poll(async () => JSON.stringify(await audit('content.page.published')), { timeout: 30_000 }).toContain('scheduler');
  });
});
