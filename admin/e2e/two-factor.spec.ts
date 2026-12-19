import { createHmac } from 'node:crypto';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Spec 069, the whole way, as a member would meet it: a tenant requires two-factor sign-in, the member is sent
 * to set it up before they see anything, signs in again with a code, and a sign-in link is followed by the code.
 *
 * The stack's mail catcher holds the emails (the invitation, the address check, the sign-in link). The codes are
 * what an authenticator app would show for the key on the set-up page.
 */
const MAIL = process.env.E2E_MAIL_URL ?? 'http://localhost:3952';
const PASSWORD = 'member-password-not-secret-123';

type Caught = { to: string | string[]; subject: string; text: string };
const inbox = async (request: APIRequestContext): Promise<Caught[]> => ((await (await request.get(`${MAIL}/messages`)).json()) as { messages: Caught[] }).messages;
async function mailTo(request: APIRequestContext, to: string, subject: string): Promise<Caught> {
  let found: Caught | undefined;
  await expect.poll(async () => (found = (await inbox(request)).filter((m) => [m.to].flat().includes(to) && m.subject.includes(subject)).pop()), { timeout: 30_000, message: `an email "${subject}" to ${to}` }).toBeTruthy();
  return found!;
}
const linkIn = (mail: Caught, part: string) => new RegExp(`https?://\\S*${part}\\S*`).exec(mail.text)![0]!.replace(/[)>.]+$/, '');

/** RFC 6238: what an authenticator app shows for a base32 key */
function totp(key: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of key.replace(/\s|=/g, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const bytes = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac('sha1', bytes).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  return String((((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!) % 1_000_000).padStart(6, '0');
}
/** A code that was not used yet: each works once, so after using one the next comes with the next half minute */
async function freshCode(page: Page, key: string, used: Set<string>): Promise<string> {
  for (;;) {
    const code = totp(key);
    if (!used.has(code)) {
      used.add(code);
      return code;
    }
    await page.waitForTimeout(2000);
  }
}

test.describe('two-factor sign-in', () => {
  test('required by a tenant: set up before anything is shown, then a code at every sign-in, a sign-in link included', async ({ page, browser, request }) => {
    test.setTimeout(240_000);
    const { tenantId } = await useEnvironment(page, 'Development');
    const tag = Date.now().toString(36);
    const email = `member-${tag}@example.com`;
    const used = new Set<string>();

    // An Editor is invited and makes their account
    await request.delete(`${MAIL}/messages`);
    const invited = await page.request.post(`/api/tenants/${tenantId}/invites`, { data: { email, role: 'EDITOR' } });
    expect(invited.status(), await invited.text()).toBe(201);
    const inviteLink = linkIn(await mailTo(request, email, 'invited'), '/invite/');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const member = await context.newPage();
    const signedUp = await context.request.post('/api/auth/sign-up/email', { data: { email, password: PASSWORD, name: 'Mel Member' } });
    expect(signedUp.ok(), await signedUp.text()).toBeTruthy();
    await member.goto(linkIn(await mailTo(request, email, 'Verify your email'), '/api/auth/verify-email'));
    const accepted = await context.request.post(`/api/invites/${inviteLink.split('/invite/')[1]}/accept`);
    expect(accepted.ok(), await accepted.text()).toBeTruthy();

    // Without the rule, the member is in
    await member.goto('/dashboard');
    await expect(member).toHaveURL(/\/dashboard/);
    expect((await context.request.get(`/api/tenants/${tenantId}/two-factor`)).status()).toBe(403);

    try {
      // An owner (here the super admin) requires two-factor sign-in for the tenant
      const required = await page.request.put(`/api/tenants/${tenantId}/two-factor`, { data: { required: true } });
      expect(required.ok(), await required.text()).toBeTruthy();

      // The member sees nothing of the tenant any more: pages go to the set-up page, API calls are refused
      await member.goto('/content/pages');
      await expect(member).toHaveURL(/\/two-factor\/setup\?callbackUrl=%2Fcontent%2Fpages/);
      await expect(member.getByText('Demo requires two-factor sign-in of its members.')).toBeVisible();
      for (const path of ['/api/cms/admin/overview/', `/api/tenants/${tenantId}/members`, '/api/session/context', '/api/forms']) {
        const refused = await context.request.get(path);
        expect(refused.status(), path).toBe(403);
        expect(await refused.json(), path).toMatchObject({ code: 'TWO_FACTOR_REQUIRED', action: 'enrol', url: '/two-factor/setup' });
      }

      // Setting it up: the password, the key in an authenticator app, a code
      await member.getByLabel('Your password').fill(PASSWORD);
      await member.getByRole('button', { name: 'Continue' }).click();
      await expect(member.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
      const key = (await member.getByTestId('totp-secret').innerText()).replace(/\s/g, '');
      expect(key).toMatch(/^[A-Z2-7]{16,}$/);
      // Not on yet: a wrong code changes nothing
      await member.getByLabel('Code from your authenticator app').fill('000000');
      await member.getByRole('button', { name: 'Turn on two-factor sign-in' }).click();
      await expect(member.getByText('That code is not right')).toBeVisible();
      await member.getByLabel('Code from your authenticator app').fill(await freshCode(member, key, used));
      await member.getByRole('button', { name: 'Turn on two-factor sign-in' }).click();
      await expect(member.getByRole('list', { name: 'Backup codes' }).getByRole('listitem')).toHaveCount(10);
      const backupCode = (await member.getByRole('list', { name: 'Backup codes' }).getByRole('listitem').first().innerText()).trim();
      await member.getByRole('button', { name: 'I have saved them' }).click();
      // ...and they are where they were going
      await expect(member).toHaveURL(/\/content\/pages/);
      expect((await context.request.get('/api/cms/admin/overview/')).status()).toBe(200);
      expect(await (await context.request.get('/api/two-factor')).json()).toMatchObject({ enabled: true, sessionVerified: true, backupCodesLeft: 10, required: { tenants: ['Demo'] } });

      // Signing in again: the password is not enough
      await context.clearCookies();
      await member.goto('/login');
      await member.getByLabel('Email').fill(email);
      await member.getByLabel('Password').fill(PASSWORD);
      await member.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(member).toHaveURL(/\/two-factor$/);
      // The library allows three code checks in ten seconds from one address; a person is slower than this test
      await member.waitForTimeout(11_000);
      // Nobody is signed in yet
      expect(await (await context.request.get('/api/auth/get-session')).json()).toBeNull();
      await member.getByLabel('Code from your authenticator app').fill('123456');
      await member.getByRole('button', { name: 'Continue' }).click();
      await expect(member.getByText('That code is not right')).toBeVisible();
      await member.getByLabel('Code from your authenticator app').fill(await freshCode(member, key, used));
      await member.getByRole('button', { name: 'Continue' }).click();
      await expect(member).toHaveURL(/\/dashboard/);

      // A sign-in link: it signs in, and the code is still asked for
      await context.clearCookies();
      await request.delete(`${MAIL}/messages`);
      await member.goto('/login');
      await member.getByLabel('Email').fill(email);
      await member.getByRole('button', { name: 'Email me a sign-in link' }).click();
      await expect(member.getByText('a sign-in link is on its way')).toBeVisible();
      const signInLink = linkIn(await mailTo(request, email, 'Your Loomwork sign-in link'), '/api/auth/magic-link/verify');
      await member.goto(signInLink);
      await expect(member).toHaveURL(/\/two-factor/);
      const withLinkOnly = await context.request.get('/api/cms/admin/overview/');
      expect(withLinkOnly.status()).toBe(403);
      expect(await withLinkOnly.json()).toMatchObject({ code: 'TWO_FACTOR_REQUIRED', action: 'verify' });
      await member.waitForTimeout(11_000);
      // A backup code does it too, once
      await member.getByRole('button', { name: 'Use a backup code instead' }).click();
      await member.getByLabel('Backup code').fill(backupCode);
      await member.getByRole('button', { name: 'Continue' }).click();
      await expect(member).toHaveURL(/\/dashboard/);
      expect((await (await context.request.get('/api/two-factor')).json()).backupCodesLeft).toBe(9);
      // The link works once: opened again, by anyone, it signs nobody in
      const stranger = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      const second = await stranger.newPage();
      await second.goto(signInLink);
      await expect(second).toHaveURL(/\/login/);
      await expect(second.getByText('expired or was already used')).toBeVisible();
      await stranger.close();

      // An address with no account gets the same answer, and no email
      await context.clearCookies();
      await request.delete(`${MAIL}/messages`);
      await member.goto('/login');
      await member.getByLabel('Email').fill(`nobody-${tag}@example.com`);
      await member.getByRole('button', { name: 'Email me a sign-in link' }).click();
      await expect(member.getByText('a sign-in link is on its way')).toBeVisible();
      await member.waitForTimeout(1500);
      expect(await inbox(request)).toEqual([]);
    } finally {
      await page.request.put(`/api/tenants/${tenantId}/two-factor`, { data: { required: false } });
      await context.close();
    }
  });
});
