import { test, expect, type APIRequestContext } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Spec 076, with two people in two browsers: each sees the other; the first holds the edit lock and the second
 * reads; the second takes over; a save made from an older version is refused, reviewed and then kept; and a
 * member who is removed drops out.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (made-up data).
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

test.describe('two people in one editor', () => {
  test('presence, the edit lock, take over, and a stale save that is not lost', async ({ page, browser, request }) => {
    test.setTimeout(240_000);
    const { tenantId, environmentId } = await useEnvironment(page, 'Development');
    const H = { 'X-Loomwork-Environment': environmentId };
    const tag = Date.now().toString(36);
    const type = `notice-${tag}`;
    const slug = `harbor-notice-${tag}`;
    const email = `robin-${tag}@example.com`;

    // A colleague: invited as an Editor, makes their account
    await request.delete(`${MAIL}/messages`);
    const invited = await page.request.post(`/api/tenants/${tenantId}/invites`, { data: { email, role: 'EDITOR' } });
    expect(invited.status(), await invited.text()).toBe(201);
    const inviteLink = linkIn(await mailTo(request, email, 'invited'), '/invite/');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const robin = await context.newPage();
    const signedUp = await context.request.post('/api/auth/sign-up/email', { data: { email, password: PASSWORD, name: 'Robin Editor' } });
    expect(signedUp.ok(), await signedUp.text()).toBeTruthy();
    await robin.goto(linkIn(await mailTo(request, email, 'Verify your email'), '/api/auth/verify-email'));
    expect((await context.request.post(`/api/invites/${inviteLink.split('/invite/')[1]}/accept`)).ok()).toBeTruthy();
    await useEnvironment(robin, 'Development');

    // A page with a plain text field
    const madeType = await page.request.post('/api/cms/admin/page-types/', { headers: H, data: { name: `Notice ${tag}`, slug: type, schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }, { key: 'note', name: 'Note', type: 'short_text' }] } } });
    expect(madeType.ok(), await madeType.text()).toBeTruthy();
    const made = await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: type, slug, status: 'draft', fields: { headline: 'Harbor closed Monday', note: 'Tides' } } });
    expect(made.status(), await made.text()).toBe(202);
    const itemId = async () => (((await (await page.request.get(`/api/cms/admin/content-items/?type=page&page_type=${type}&slug=${slug}`, { headers: H })).json()) as { data?: Array<{ id: string }> }).data ?? [])[0]?.id;
    await expect.poll(itemId, { timeout: 30_000 }).toBeTruthy();
    const read = async () => ((await (await page.request.get(`/api/cms/pages/${type}/${slug}/?preview=1`, { headers: H })).json()) as { data: { version: number; fields: { headline: string; note: string }; version_saved_by: { name: string } | null } }).data;

    // The first person opens it and holds the lock
    await page.goto(`/content/pages/${type}/${slug}`);
    await expect(page.getByLabel('Headline', { exact: true })).toHaveValue('Harbor closed Monday');
    await expect.poll(async () => ((await (await page.request.get(`/api/cms/content/page/${await itemId()}/presence/`, { headers: H })).json()) as { data: { lock: unknown } }).data.lock, { timeout: 30_000 }).toBeTruthy();

    // The second opens it: read-only, and told who is editing
    await robin.goto(`/content/pages/${type}/${slug}`);
    const robinBanner = robin.getByTestId('editing-banner');
    await expect(robinBanner).toContainText('is editing this page. You are reading it', { timeout: 30_000 });
    await expect(robin.getByTestId('editor-fields')).toHaveAttribute('disabled', '', { timeout: 30_000 });
    await expect(robin.getByLabel('Headline', { exact: true })).toBeDisabled();
    await expect(robin.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    // And the first sees the second arrive
    await expect(page.getByTestId('editing-banner')).toContainText(`${email} is also here`, { timeout: 30_000 });
    if (SHOTS) await robin.screenshot({ path: `${SHOTS}/11-admin-editing-read-only.png` });

    // The first changes the headline and saves; the second is told
    await page.getByLabel('Headline', { exact: true }).fill('Harbor closed Monday and Tuesday');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await read()).fields.headline, { timeout: 30_000 }).toBe('Harbor closed Monday and Tuesday');
    await expect(robinBanner).toContainText('saved a newer version of this page', { timeout: 30_000 });

    // The second takes over, without loading the newer version first
    await robinBanner.getByRole('button', { name: 'Take over' }).click();
    await expect(robin.getByTestId('editor-fields')).not.toHaveAttribute('disabled', '', { timeout: 30_000 });
    // The first is told, and reads
    await expect(page.getByTestId('editing-banner')).toContainText(`${email} is editing this page`, { timeout: 30_000 });
    await expect(page.getByTestId('editor-fields')).toHaveAttribute('disabled', '', { timeout: 30_000 });

    // The second saves from the older version: refused, nothing overwritten
    await robin.getByLabel('Note', { exact: true }).fill('Tides and ferries');
    await robin.getByRole('button', { name: 'Save', exact: true }).click();
    const dialog = robin.getByRole('dialog');
    await expect(dialog).toContainText('saved this page');
    await expect(dialog).toContainText('while you were editing');
    await expect(dialog.getByTestId('stale-differences')).toContainText('Harbor closed Monday and Tuesday');
    await expect(dialog.getByTestId('stale-differences')).toContainText('Tides and ferries');
    if (SHOTS) await robin.screenshot({ path: `${SHOTS}/11-admin-stale-draft-dialog.png` });
    expect((await read()).fields).toEqual({ headline: 'Harbor closed Monday and Tuesday', note: 'Tides' });

    // "Keep mine": saved on top; theirs is still in the history
    const before = (await read()).version;
    await dialog.getByRole('button', { name: 'Keep mine' }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await read()).fields.note, { timeout: 30_000 }).toBe('Tides and ferries');
    const now = await read();
    expect(now.version).toBe(before + 1);
    expect(now.version_saved_by?.name).toBe(email);
    // Three versions by now: the first, the first person's save, and this one on top of it
    expect(now.version).toBe(3);

    // The take-over is in the audit log; the heartbeats are not
    await expect
      .poll(async () => ((await (await page.request.get(`/api/cms/admin/audit/?action=content.lock&page_size=20`, { headers: H })).json()) as { data: Array<{ action: string; resource_id: string }> }).data.filter((e) => e.action === 'content.lock.taken_over').length, { timeout: 30_000 })
      .toBeGreaterThanOrEqual(1);

    // The colleague is removed from the tenant: their editor can no longer say they are here
    const members = ((await (await page.request.get(`/api/tenants/${tenantId}/members`)).json()) as { members?: Array<{ id: string; user?: { email: string }; email?: string }> }).members ?? [];
    const member = members.find((m) => (m.user?.email ?? m.email) === email);
    expect(member, 'the colleague is a member').toBeTruthy();
    expect((await page.request.delete(`/api/tenants/${tenantId}/members/${member!.id}`)).ok()).toBeTruthy();
    const beat = await context.request.post(`/api/cms/content/page/${await itemId()}/presence/`, { headers: H, data: { session: `removed-${tag}-session`, editing: true } });
    expect([400, 403]).toContain(beat.status());
    // The first person loads what the colleague saved
    await page.getByRole('button', { name: 'Load the newest' }).click();
    await expect(page.getByLabel('Note', { exact: true })).toHaveValue('Tides and ferries');
    // Within the time a session lives, the first person is alone again and holds the lock
    await expect(page.getByTestId('editing-banner')).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId('editor-fields')).not.toHaveAttribute('disabled', '', { timeout: 30_000 });
    await context.close();
  });
});
