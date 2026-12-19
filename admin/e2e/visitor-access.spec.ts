import { createHmac } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { useEnvironment } from './helpers';

/**
 * Spec 073, the whole way: an Admin makes the visitor signing secret in Settings, restricts a published page to
 * a tag in the editor, and the page is then gone for a plain read of the API and there for a visitor whose
 * token (signed with that secret, as a site would) holds the tag.
 *
 * With E2E_SCREENSHOTS=<folder> the screens are saved there (demo data; the secret's dialog is not in frame).
 */
const API = process.env.E2E_API_URL ?? 'http://localhost:3950';
const SHOTS = process.env.E2E_SCREENSHOTS ?? '';

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
function token(secret: string, audience: string, tags: string[]): string {
  const now = Math.floor(Date.now() / 1000);
  const input = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'e2e-visitor', access: tags, aud: audience, iat: now - 5, exp: now + 300 })}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}

test.describe('members-only content', () => {
  test('make the secret, restrict a page, read it as a visitor with and without the tag', async ({ page, request }) => {
    test.setTimeout(180_000);
    const { tenantId, environmentId } = await useEnvironment(page, 'Development');
    const H = { 'X-Loomwork-Environment': environmentId };
    const tag = Date.now().toString(36);
    const type = `club-${tag}`;
    const slug = `inner-circle-${tag}`;

    // A read key for the site's side of this, and a published page
    const key = await page.request.post(`/api/tenants/${tenantId}/environments/${environmentId}/api-keys`, { data: { name: `Site ${tag}`, type: 'READ', expiresInDays: 1 } });
    // (No response text in the message: it holds the key)
    expect(key.ok(), `key creation answered ${key.status()}`).toBeTruthy();
    const READ = ((await key.json()) as { key: string }).key;
    const madeType = await page.request.post('/api/cms/admin/page-types/', { headers: H, data: { name: `Club ${tag}`, slug: type, schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }], seo: { url_pattern: `/club-${tag}/{slug}` } } } });
    expect(madeType.ok(), await madeType.text()).toBeTruthy();
    const made = await page.request.post('/api/cms/pages/', { headers: H, data: { page_type: type, slug, status: 'published', fields: { title: 'Inner circle', headline: 'For members' } } });
    expect(made.status(), await made.text()).toBe(202);
    const address = `${API}/v2/pages/${type}/${slug}/`;
    const read = (claims?: string) => request.get(address, { headers: { Authorization: `Bearer ${READ}`, ...(claims && { 'X-Loomwork-Visitor-Claims': claims }) } });
    await expect.poll(async () => (await read()).status(), { timeout: 30_000 }).toBe(200);

    // Settings → Visitor access: start clean, then make the secret; it is shown once
    await page.request.delete('/api/cms/admin/visitor-access/secret/', { headers: H });
    await page.goto('/settings/visitor-access');
    await expect(page.getByRole('heading', { name: 'Visitor access' })).toBeVisible();
    await expect(page.getByText('This environment has no signing secret.')).toBeVisible();
    const audience = (await page.locator('code').first().innerText()).trim();
    expect(audience).toBe(environmentId);
    await page.getByRole('button', { name: 'Make a signing secret' }).click();
    const shown = page.getByTestId('visitor-secret');
    await expect(shown).toBeVisible();
    const secret = (await shown.innerText()).trim();
    expect(secret).toMatch(/^lwv_[A-Za-z0-9_-]{43}$/);
    await page.getByRole('button', { name: 'I have stored it' }).click();
    await expect(shown).toBeHidden();
    await expect(page.getByText(`lwv_…${secret.slice(-4)}`)).toBeVisible();
    // Never again: not on the page, and not after a reload
    await page.reload();
    await expect(page.getByText(`lwv_…${secret.slice(-4)}`)).toBeVisible();
    expect(await page.content()).not.toContain(secret);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/08-admin-settings-visitor-access.png` });

    // The editor: restrict the page to "members"
    await page.goto(`/content/pages/${type}/${slug}`);
    await expect(page.getByText('Visitor access', { exact: true })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Everyone' })).toBeChecked();
    await page.getByRole('radio', { name: 'Only visitors with a tag' }).click();
    await expect(page.getByText('With no tag, no visitor can read it.')).toBeVisible();
    await page.getByLabel('Access tags').fill('Members');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'Access tags' }).getByText('members', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Save access' }).click();
    await expect(page.getByText('Saved. Only visitors with one of these tags can read it now.')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/08-admin-item-visitor-access.png` });

    // At once, with no publish: gone for anyone, there for a member, gone for another tag
    await expect.poll(async () => (await read()).status(), { timeout: 15_000 }).toBe(404);
    const member = await read(token(secret, audience, ['members']));
    expect(member.status(), await member.text()).toBe(200);
    expect(((await member.json()) as { data: { fields: { headline: string }; access: { mode: string } } }).data).toMatchObject({ fields: { headline: 'For members' }, access: { mode: 'restricted' } });
    expect(member.headers()['cache-control']).toBe('private, no-store');
    expect((await read(token(secret, audience, ['gold']))).status()).toBe(404);
    const forged = await read(token('lwv_not-the-secret', audience, ['members']));
    expect(forged.status()).toBe(401);
    expect(((await forged.json()) as { code: string }).code).toBe('VISITOR_CLAIMS_INVALID');

    // The editor still shows it after a reload, and the list marks it
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Only visitors with a tag' })).toBeChecked();
    await page.goto('/content/pages');
    await expect(page.getByText('Members only').first()).toBeVisible({ timeout: 30_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/08-admin-list-members-only.png` });

    // Open it again from the editor
    await page.goto(`/content/pages/${type}/${slug}`);
    await page.getByRole('radio', { name: 'Everyone' }).click();
    await page.getByRole('button', { name: 'Save access' }).click();
    await expect(page.getByText('Saved. Anyone can read it now.')).toBeVisible();
    await expect.poll(async () => (await read()).status(), { timeout: 15_000 }).toBe(200);

    // Replace the secret with no grace: the old one's tokens stop
    await page.goto('/settings/visitor-access');
    await page.getByRole('button', { name: 'Replace the secret' }).click();
    await page.getByLabel('Keep accepting the current secret').selectOption('0');
    await page.getByRole('button', { name: 'Replace', exact: true }).click();
    const next = (await page.getByTestId('visitor-secret').innerText()).trim();
    expect(next).not.toBe(secret);
    await page.getByRole('button', { name: 'I have stored it' }).click();
    expect((await read(token(secret, audience, ['members']))).status()).toBe(401);
    expect((await read(token(next, audience, ['members']))).status()).toBe(200);

    // Remove it: leave the environment as it was found
    await page.getByRole('button', { name: 'Remove' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('This environment has no signing secret.')).toBeVisible();
  });
});
