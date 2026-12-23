import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { useEnvironment } from './helpers';

/**
 * Spec 080, step 1: an ending with rich content and a button, from the form builder to what a site receives. Also
 * the builder's endings rail (an ending is removed from its chip) and a condition in the narrow side panel.
 */
const API = process.env.E2E_API_URL ?? 'http://localhost:3950';
const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (page: import('@playwright/test').Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};

test('an ending with content and a button reaches the respondent, with their answers escaped', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { tenantId, environmentId } = await useEnvironment(page, 'Development');
  const H = { 'X-Loomwork-Environment': environmentId };
  const key = `ending-${Date.now().toString(36)}`;
  const made = await page.request.post('/api/forms', {
    headers: H,
    data: {
      key, name: 'Ending test',
      definition: {
        fields: [{ key: 'name', type: 'short_text', label: 'Your name', required: true }, { key: 'email', type: 'email', label: 'Email', required: true }, { key: 'topic', type: 'dropdown', label: 'Topic', options: [{ label: 'Sales', value: 'sales' }, { label: 'Support', value: 'support' }] }],
        endings: [
          { id: 'end-sales', title: 'Thanks, {name}', message: 'Plain version.', when: { all: [{ field: 'topic', op: 'eq', value: 'sales' }] } },
          { id: 'end-all', title: 'Thank you', message: 'We will reply soon.' },
          { id: 'end-extra', title: 'Extra', message: 'Never shown.' },
        ],
      },
    },
  });
  expect(made.status(), await made.text()).toBe(201);
  const formId = (await made.json()).data.id as string;

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/content/forms/${formId}`);
  const rail = page.getByRole('list', { name: 'Endings' });
  await expect(rail.getByRole('listitem')).toHaveCount(3);
  // The fallback is the first ending without a condition
  await expect(page.getByText('otherwise the first without a condition')).toBeVisible();
  await expect(rail.getByRole('listitem').nth(1)).toContainText('else');

  // Removed from its chip, and undo brings it back
  await rail.getByRole('button', { name: 'Remove ending: Extra' }).click();
  await expect(rail.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: /^undo/i }).click();
  await expect(rail.getByRole('listitem')).toHaveCount(3);
  await rail.getByRole('button', { name: 'Remove ending: Extra' }).click();

  // The ending with a condition: in the side panel the field's name can be read
  await rail.getByRole('listitem').first().locator('button[aria-pressed]').click();
  const props = page.getByRole('complementary', { name: 'Properties' });
  const field = props.getByLabel('Field');
  await expect(field).toBeVisible();
  const [fieldBox, panelBox] = [await field.boundingBox(), await props.boundingBox()];
  expect(fieldBox!.width).toBeGreaterThan(panelBox!.width * 0.6);
  await shot(page, 'ending-condition');

  // Content and a button
  const content = props.getByRole('textbox', { name: /content/i }).first();
  await content.click();
  await page.keyboard.type('We will write to {email} within two days.');
  await props.getByRole('textbox', { name: /button label/i }).fill('See pricing');
  await props.getByRole('textbox', { name: /button url or path/i }).fill('/pricing');
  await expect(props.getByRole('region', { name: /preview/i })).toContainText('See pricing');
  await shot(page, 'ending-editor');
  await expect(page.getByText(/draft saved|up to date/i).first()).toBeVisible({ timeout: 20_000 });

  // A host chosen by a merge tag is refused in the button's address
  await props.getByRole('textbox', { name: /button url or path/i }).fill('https://{name}.example/');
  await expect(props.getByText(/only be in the path or the query/i)).toBeVisible();
  await props.getByRole('textbox', { name: /button url or path/i }).fill('/pricing');
  await expect(page.getByText(/draft saved|up to date/i).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);

  expect((await page.request.post(`/api/forms/${formId}/publish`, { headers: H, data: {} })).ok()).toBeTruthy();
  const issued = await page.request.post(`/api/tenants/${tenantId}/environments/${environmentId}/api-keys`, { data: { name: `e2e ending ${key}`, type: 'READ', expiresInDays: 1 } });
  const read = (await issued.json()).key as string;
  const auth = { Authorization: `Bearer ${read}` };
  const started = (await (await request.get(`${API}/v2/forms/${key}/`, { headers: auth })).json()).data.started_token as string;
  await page.waitForTimeout(4000);
  const sent = await request.post(`${API}/v2/forms/${key}/submissions/`, { headers: auth, data: { answers: { name: 'Ada', email: '<img src=x onerror=1>@example.com', topic: 'sales' }, started_token: started } });
  const body = await sent.json();
  // The address is not a valid email: the API refuses it, and nothing of it comes back as markup
  if (!sent.ok()) expect(JSON.stringify(body)).not.toContain('<img');
  const ok = await request.post(`${API}/v2/forms/${key}/submissions/`, { headers: auth, data: { answers: { name: 'Ada <b>Bold</b>', email: 'ada@example.com', topic: 'sales' }, started_token: started } });
  expect(ok.ok(), await ok.text()).toBeTruthy();
  const ending = (await ok.json()).data.ending as { id: string; title: string; message: string; body_html: string; button: { label: string; url: string } };
  expect(ending.id).toBe('end-sales');
  expect(ending.body_html).toContain('ada@example.com');
  expect(ending.body_html).not.toMatch(/<(?!\/?(p|br|strong|b|em|i|u|a|ul|ol|li|h3|h4|blockquote)\b)/);
  expect(ending.title).toBe('Thanks, Ada <b>Bold</b>');
  expect(ending.button).toEqual({ label: 'See pricing', url: '/pricing' });
});
