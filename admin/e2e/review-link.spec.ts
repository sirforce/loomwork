import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Spec 068, the whole way: a response reaches a review step, the reviewer gets an email with a link per outcome,
 * opens one while signed out, signs in, sees a confirmation, and only then decides.
 *
 * The stack's mail catcher (e2e/mail-catcher) holds the email the reviewer would have received.
 */
const MAIL = process.env.E2E_MAIL_URL ?? 'http://localhost:3952';
const API = process.env.E2E_API_URL ?? 'http://localhost:3950';
const REVIEWER = process.env.E2E_ADMIN_EMAIL ?? 'e2e-admin@loomwork.local';
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-password-not-secret-123';

type Caught = { to: string[]; subject: string; text: string };
const inbox = async (request: APIRequestContext): Promise<Caught[]> => ((await (await request.get(`${MAIL}/messages`)).json()) as { messages: Caught[] }).messages;

test.describe('deciding a form review from an email link', () => {
  test('email, sign in, confirm: opening the link decides nothing, confirming does', async ({ page, browser, request }) => {
    test.setTimeout(120_000);
    const { tenantId, environmentId } = await useEnvironment(page, 'Development');
    const H = { 'X-Loomwork-Environment': environmentId };
    const tag = Date.now().toString(36);
    const key = `review-${tag}`;

    // A form whose pipeline asks one person, and a read key to answer it with (as a site would)
    const made = await page.request.post('/api/forms', {
      headers: H,
      data: {
        key, name: 'Venue booking',
        definition: { fields: [{ key: 'name', type: 'short_text', label: 'Your name', required: true }, { key: 'email', type: 'email', label: 'Email', required: true }] },
        settings: { pipeline: { steps: [
          { id: 'legal', name: 'Legal sign-off', type: 'review', config: { reviewers: [REVIEWER], on_approve: 'yes', on_reject: 'no', outcomes: [{ id: 'escalate', label: 'Escalate to the board', goto: 'no', comment: 'required' }] } },
          { id: 'yes', type: 'update', config: { tags_add: ['approved'] }, next: 'fin' },
          { id: 'no', type: 'update', config: { tags_add: ['not-approved'] }, next: 'fin' },
          { id: 'fin', type: 'end' },
        ] } },
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    const formId = (await made.json()).data.id as string;
    expect((await page.request.post(`/api/forms/${formId}/publish`, { headers: H, data: {} })).ok()).toBeTruthy();
    const issued = await page.request.post(`/api/tenants/${tenantId}/environments/${environmentId}/api-keys`, { data: { name: `e2e review ${tag}`, type: 'READ', expiresInDays: 1 } });
    const read = (await issued.json()).key as string;

    await request.delete(`${MAIL}/messages`);
    const form = await request.get(`${API}/v2/forms/${key}/`, { headers: { Authorization: `Bearer ${read}` } });
    const started = (await form.json()).data.started_token as string;
    // A response sent within three seconds of loading the form is held as likely spam: wait as a person would
    await page.waitForTimeout(4000);
    const sent = await request.post(`${API}/v2/forms/${key}/submissions/`, { headers: { Authorization: `Bearer ${read}` }, data: { answers: { name: 'Mara Ellison', email: 'mara.ellison@example.com' }, started_token: started } });
    expect(sent.ok(), await sent.text()).toBeTruthy();

    // The reviewer's email: their own links, one per outcome, through /open/
    let mail: Caught | undefined;
    await expect.poll(async () => (mail = (await inbox(request)).find((m) => m.to.includes(REVIEWER) && m.subject.includes('Review needed'))), { timeout: 30_000 }).toBeTruthy();
    expect(mail!.text).toContain('nothing is decided by opening it');
    const link = /^Approve: (\S+)$/m.exec(mail!.text)![1]!;
    expect(link).toContain(`/open/${environmentId}/content/forms/${formId}/entries/`);
    expect(link).toMatch(/\?decide=approve&t=v1\./);
    expect(mail!.text).toMatch(/^Escalate to the board: \S+decide=escalate/m);
    const submissionId = /entries\/([^?]+)\?/.exec(link)![1]!;
    const waiting = async () => (await (await page.request.get(`/api/forms/submissions/${submissionId}`, { headers: H })).json()).data;

    // A mail scanner opens the link, twice, with no session: nothing changes
    const scanner = await playwrightRequest.newContext({ storageState: { cookies: [], origins: [] } });
    for (let i = 0; i < 2; i++) {
      const fetched = await scanner.get(link, { maxRedirects: 0 });
      expect(fetched.status()).toBeGreaterThanOrEqual(300);
      expect(fetched.status()).toBeLessThan(400);
      expect(fetched.headers()['location']).toContain('/login?callbackUrl=');
    }
    await scanner.dispose();
    // ...and so does the reviewer's own browser, signed in, by just opening it
    for (let i = 0; i < 2; i++) expect((await page.request.get(link)).ok()).toBeTruthy();
    expect((await waiting()).pipeline).toMatchObject({ status: 'paused', waiting: 'review' });
    expect((await waiting()).review.decisions).toEqual([]);

    // The reviewer, signed out, clicks the link in their mail
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const reviewer = await context.newPage();
    await reviewer.goto(link);
    await expect(reviewer).toHaveURL(/\/login\?callbackUrl=/);
    await reviewer.getByLabel('Email').fill(REVIEWER);
    await reviewer.getByLabel('Password').fill(PASSWORD);
    await reviewer.getByRole('button', { name: 'Sign in' }).click();

    // Back on the response, with the outcome preselected and a confirmation
    await expect(reviewer.getByText('You opened a link to choose “Approve”. Nothing is decided until you confirm.')).toBeVisible({ timeout: 30_000 });
    await expect(reviewer).toHaveURL(new RegExp(`/content/forms/${formId}/entries/${submissionId}$`));
    await expect(reviewer.getByText('Mara Ellison').first()).toBeVisible();
    expect((await waiting()).review.decisions).toEqual([]);

    await reviewer.getByLabel('Comment (optional)').fill('Checked against the venue contract');
    if (process.env.E2E_SCREENSHOTS) await reviewer.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/03-review-confirm-from-email.png` });
    await reviewer.getByRole('button', { name: 'Confirm: Approve' }).click();
    await expect(reviewer.getByText(/waiting for review/i)).toHaveCount(0, { timeout: 30_000 });

    const done = await waiting();
    expect(done.tags).toEqual(['approved']);
    expect(done.pipeline.reviews.legal).toMatchObject({ decision: 'approve', by: REVIEWER, comment: 'Checked against the venue contract' });
    expect(done.review).toBeNull();

    // The same link again: the response, who decided, and nothing to confirm
    await reviewer.goto(link);
    await expect(reviewer.getByText(new RegExp(`already decided \\(approve\\) by ${REVIEWER.replace(/[.+]/g, '\\$&')}`))).toBeVisible({ timeout: 30_000 });
    await expect(reviewer.getByRole('button', { name: /^Confirm/ })).toHaveCount(0);
    await context.close();
  });
});
