import { test, expect, type APIRequestContext } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Spec 071, the whole way: an Admin leaves a review note on a draft and mentions a colleague; the colleague gets
 * an email whose link opens the item on that note, replies, and resolves it.
 *
 * The stack's mail catcher holds the emails. With E2E_SCREENSHOTS=<folder> the panel is saved there (demo data).
 */
const MAIL = process.env.E2E_MAIL_URL ?? 'http://localhost:3952';
const PASSWORD = 'member-password-not-secret-123';
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';

type Caught = { to: string | string[]; subject: string; text: string };
const inbox = async (request: APIRequestContext): Promise<Caught[]> => ((await (await request.get(`${MAIL}/messages`)).json()) as { messages: Caught[] }).messages;
async function mailTo(request: APIRequestContext, to: string, subject: string): Promise<Caught> {
  let found: Caught | undefined;
  await expect.poll(async () => (found = (await inbox(request)).filter((m) => [m.to].flat().includes(to) && m.subject.includes(subject)).pop()), { timeout: 30_000, message: `an email "${subject}" to ${to}` }).toBeTruthy();
  return found!;
}
const linkIn = (mail: Caught, part: string) => new RegExp(`https?://\\S*${part}\\S*`).exec(mail.text)![0]!.replace(/[)>.]+$/, '');

test.describe('review notes on a draft', () => {
  test('add a note with a mention; the mail opens it; reply and resolve', async ({ page, browser, request }) => {
    test.setTimeout(180_000);
    const { tenantId, environmentId } = await useEnvironment(page, 'Development');
    const H = { 'X-Loomwork-Environment': environmentId };
    const tag = Date.now().toString(36);
    const type = `brief-${tag}`;
    const slug = `spring-menu-${tag}`;
    const email = `reviewer-${tag}@example.com`;

    // A colleague: invited as an Editor, makes their account
    await request.delete(`${MAIL}/messages`);
    const invited = await page.request.post(`/api/tenants/${tenantId}/invites`, { data: { email, role: 'EDITOR' } });
    expect(invited.status(), await invited.text()).toBe(201);
    const inviteLink = linkIn(await mailTo(request, email, 'invited'), '/invite/');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const member = await context.newPage();
    const signedUp = await context.request.post('/api/auth/sign-up/email', { data: { email, password: PASSWORD, name: 'Robin Reviewer' } });
    expect(signedUp.ok(), await signedUp.text()).toBeTruthy();
    await member.goto(linkIn(await mailTo(request, email, 'Verify your email'), '/api/auth/verify-email'));
    expect((await context.request.post(`/api/invites/${inviteLink.split('/invite/')[1]}/accept`)).ok()).toBeTruthy();

    // A draft to review
    const madeType = await page.request.post('/api/cms/admin/page-types/', { headers: H, data: { name: `Brief ${tag}`, slug: type, schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }, { key: 'price', name: 'Price', type: 'short_text' }] } } });
    expect(madeType.ok(), await madeType.text()).toBeTruthy();
    const made = await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: type, slug, title: 'Spring menu', status: 'draft', fields: { headline: 'Spring menu', price: '12' } } });
    expect(made.status(), await made.text()).toBe(202);
    await expect.poll(async () => ((await (await page.request.get(`/api/cms/admin/content-items/?type=page&page_type=${type}&slug=${slug}`, { headers: H })).json()).data ?? []).length, { timeout: 30_000 }).toBe(1);

    // The Admin leaves a note on the price and mentions the colleague
    await request.delete(`${MAIL}/messages`);
    await page.goto(`/content/pages/${type}/${slug}`);
    await page.getByRole('button', { name: /Review notes/ }).click();
    await expect(page.getByText('No notes yet.')).toBeVisible();
    await page.getByLabel('Type', { exact: true }).selectOption('bug');
    await page.getByLabel('About').selectOption('fields.price');
    await page.getByLabel('Note', { exact: true }).fill("The price is last year's. It should be 14.");
    await page.getByRole('button', { name: 'Mention' }).click();
    await page.getByLabel(new RegExp(email)).check();
    await page.getByRole('button', { name: 'Add note' }).click();
    const note = page.locator('li[data-note-id]').filter({ hasText: "The price is last year's." });
    await expect(note).toBeVisible();
    await expect(note.getByText('Price', { exact: true })).toBeVisible();
    await expect(note.getByText(`mentioned ${email}`)).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/06-admin-review-panel.png` });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Review notes: 1 open, 1 open bugs' })).toBeVisible();

    // The list of pages shows the open bug
    await page.goto('/content/pages');
    await expect(page.getByText('1 bug', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/06-admin-list-open-bugs.png` });

    // The colleague's mail: the note, and a link through /open/ to the item with the note
    const mail = await mailTo(request, email, 'mentioned you on');
    expect(mail.text).toContain("The price is last year's. It should be 14.");
    const link = linkIn(mail, '/open/');
    expect(link).toContain(`/open/${environmentId}/content/pages/${type}/${slug}?note=`);

    // Opening it lands on the item with the panel open on that note
    await member.goto(link);
    await expect(member).toHaveURL(new RegExp(`/content/pages/${type}/${slug}\\?note=`));
    const theirs = member.locator('li[data-note-id]').filter({ hasText: "The price is last year's." });
    await expect(theirs).toBeVisible({ timeout: 30_000 });
    await expect(theirs).toHaveClass(/ring-2/);

    // They reply, then resolve (an Editor may)
    await theirs.getByRole('button', { name: 'Reply' }).click();
    await member.getByLabel('Reply', { exact: true }).fill('Changed to 14.');
    await member.getByRole('button', { name: 'Send reply' }).click();
    await expect(theirs.getByText('Changed to 14.')).toBeVisible();
    await theirs.getByRole('button', { name: 'Resolve' }).click();
    await expect(theirs.getByText('Resolved', { exact: true })).toBeVisible();
    // An Editor has no Delete
    await expect(theirs.getByRole('button', { name: 'Delete' })).toHaveCount(0);

    // The Admin sees it resolved, with the reply; nothing is open any more
    await page.goto(`/content/pages/${type}/${slug}`);
    const review = page.getByRole('button', { name: 'Review notes: 0 open, 0 open bugs' });
    await expect(review).toBeVisible({ timeout: 30_000 });
    await review.click();
    await page.getByLabel('Show').selectOption('all');
    await expect(page.locator('li[data-note-id]').getByText('Changed to 14.')).toBeVisible();

    // Notes are not content: the delivery API has none of it, draft or not
    const draft = await page.request.get(`/api/cms/pages/${type}/${slug}/?preview=1`, { headers: H });
    expect(draft.ok()).toBeTruthy();
    expect(await draft.text()).not.toContain('last year');

    await context.close();
  });
});
