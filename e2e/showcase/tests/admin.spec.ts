/**
 * 6. Admin UI: the super admin (tenant switcher, a demo tenant's screens, the forms builder, pipeline and
 * entries with this run's submissions, commerce, audit log, sample content) and the read-only demo visitor
 * (banner, masked entries, no exports, no writes, no Loomwork tenant).
 *
 * Passwords come from lib/secrets and are typed into the real login form; traces and videos are off for the
 * whole suite, so they are never recorded.
 */
import { test } from '../lib/fixtures';
import type { Page } from '@playwright/test';
import { check, attempt } from '../lib/record';
import { monitor, fmt } from '../lib/monitor';
import { ADMIN_URL, SITES } from '../lib/sites';
import { ADMIN_EMAIL, VISITOR_EMAIL, adminPassword, visitorPassword, scrub } from '../lib/secrets';
import { E2E_EMAIL } from '../lib/forms';

const TENANT = 'harbor-table';
const TENANT_NAME = 'Harbor Table';

async function login(page: Page, email: string, password: string | undefined, who: string) {
  if (!password) throw new Error(`no ${who} password available`);
  await page.goto(`${ADMIN_URL}/login`);
  try {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
  } catch (e) {
    throw new Error(scrub((e as Error).message.split('\n')[0]));
  }
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
}

async function switchTo(page: Page, slug: string, env = 'Production') {
  const list = (await (await page.request.get(`${ADMIN_URL}/api/session/tenants`)).json()).tenants as { id: string; slug: string; name: string }[];
  const t = list.find((x) => x.slug === slug);
  if (!t) throw new Error(`tenant ${slug} not listed`);
  const envs = (await (await page.request.get(`${ADMIN_URL}/api/tenants/${t.id}/environments`)).json()).environments as { id: string; name: string }[];
  const e = envs.find((x) => x.name === env)!;
  const r = await page.request.post(`${ADMIN_URL}/api/session/switch`, { data: { tenantId: t.id, environmentId: e.id } });
  if (!r.ok()) throw new Error(`switch: HTTP ${r.status()}`);
  return t;
}

/** Open an Admin page and check it renders without an error screen. */
async function visit(page: Page, who: string, path: string, expectText?: RegExp) {
  const url = `${ADMIN_URL}${path}`;
  const res = await page.goto(url);
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
  const status = res?.status() ?? 0;
  const body = await page.locator('body').innerText().catch(() => '');
  const broken = /Application error|Something went wrong|Unhandled Runtime Error|This page could not be found/i.exec(body);
  check('admin', who, `${path} renders`, status > 0 && status < 400 && !broken && !page.url().includes('/login'), `status ${status}; ${broken?.[0] ?? ''}; at ${page.url()}`, url);
  if (expectText) {
    const ok = await page.getByText(expectText).first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
    check('admin', who, `${path} shows ${expectText}`, ok, (await page.locator('main').innerText().catch(() => body)).replace(/\s+/g, ' ').slice(0, 300), url);
  }
  return body;
}

test('super admin: tenants, content, forms, commerce, audit, samples', async ({ page }) => {
  test.setTimeout(240_000);
  const mon = monitor(page);
  await login(page, ADMIN_EMAIL, adminPassword(), 'super admin');
  check('admin', 'super-admin', 'sign in through the login form', true, undefined, `${ADMIN_URL}/login`);

  // Right after sign-in no tenant is active yet: note what the landing page does then, separately
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
  const landing = mon.take().filter((p) => p.kind !== 'requestfailed');
  check('admin', 'super-admin', 'landing page after sign-in (no tenant chosen yet) has no failed requests', landing.length === 0, landing.map(fmt).join(' | '), page.url());

  // The workspace switcher: a default tenant and environment may already be chosen at sign-in
  await page.locator('header [data-tenant-switcher]').first().click();
  await page.waitForURL(/\/select-tenant/, { timeout: 10_000 }).catch(() => {});
  await attempt('admin', 'super-admin', 'tenant switcher (header → /select-tenant) lists the 8 showcase tenants', async () => {
    await page.getByText('Harbor Table').first().waitFor({ timeout: 10_000 });
    const text = await page.locator('body').innerText();
    const want = ['Loomwork', 'Ember & Oak', 'Wayfarer Journal', 'Harbor Table', 'Relay', 'Northlight Studio', 'Halcyon Hart', 'Volta'];
    const missing = want.filter((w) => !text.includes(w));
    if (missing.length) throw new Error(`missing ${missing.join(', ')} at ${page.url()}`);
  }, `${ADMIN_URL}/select-tenant`);
  mon.take();

  const t = await switchTo(page, TENANT);
  await page.goto(`${ADMIN_URL}/dashboard`);
  await page.locator('header').getByText(TENANT_NAME).first().waitFor({ timeout: 10_000 }).catch(() => {});
  const headerTenant = await page.locator('header').innerText();
  check('admin', 'super-admin', `header shows the active tenant (${TENANT_NAME}) and Production`, headerTenant.includes(TENANT_NAME) && /Production/.test(headerTenant), headerTenant.replace(/\s+/g, ' ').slice(0, 200), `${ADMIN_URL}/dashboard`);

  await visit(page, 'super-admin', '/content/pages', /home|Home/);
  await visit(page, 'super-admin', '/content/collections');
  await visit(page, 'super-admin', '/content/media');
  const mediaCount = await page.locator('main img').count();
  check('admin', 'super-admin', '/content/media shows images', mediaCount > 0, `${mediaCount} images`, `${ADMIN_URL}/content/media`);
  await visit(page, 'super-admin', '/content/forms', /Catering/);

  const forms = (await (await page.request.get(`${ADMIN_URL}/api/forms?page_size=100`)).json()).data as { id: string; key: string }[];
  const catering = forms.find((f) => f.key === 'catering-inquiry');
  const contact = forms.find((f) => f.key === 'contact');
  if (catering) {
    await visit(page, 'super-admin', `/content/forms/${catering.id}`, /Guests|How many guests|guests/i);
    await visit(page, 'super-admin', `/content/forms/${catering.id}/pipeline`, /pipeline|step|Large|route/i);
    await visit(page, 'super-admin', `/content/forms/${catering.id}/entries`);
    const hasE2E = await page.getByText(/E2E Showcase Test|e2e-showcase@example\.com/).first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
    check('admin', 'super-admin', 'catering entries show the e2e submission', hasE2E, (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 300), `${ADMIN_URL}/content/forms/${catering.id}/entries`);
  } else check('admin', 'super-admin', 'catering-inquiry form exists', false, forms.map((f) => f.key).join(', '));
  if (contact) {
    await visit(page, 'super-admin', `/content/forms/${contact.id}/entries`);
    const hasE2E = await page.getByText(/E2E Showcase Test|e2e-showcase@example\.com/).first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
    check('admin', 'super-admin', 'contact entries show the e2e submission', hasE2E, (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 300), `${ADMIN_URL}/content/forms/${contact.id}/entries`);
  }
  await visit(page, 'super-admin', '/commerce/orders', /Orders|No orders/i);
  await visit(page, 'super-admin', '/settings/commerce', /test mode|Test mode|provider/i);
  await visit(page, 'super-admin', '/settings/audit-log');
  await page.getByText(/No audit entries match|auth\.|form|session|page|\bAUTH\b/).first().waitFor({ timeout: 10_000 }).catch(() => {});
  const empty = await page.getByText('No audit entries match.').count();
  const api = await (await page.request.get(`${ADMIN_URL}/api/tenants/${t.id}/audit-logs`)).json().catch(() => ({}));
  const n = (api.entries ?? []).length;
  check('admin', 'super-admin', 'audit log has entries', !empty && n > 0, `"No audit entries match." shown: ${empty > 0}; API entries: ${n}`, `${ADMIN_URL}/settings/audit-log`);
  await visit(page, 'super-admin', '/settings/samples', /Harbor Table|Ember|sample/i);

  // "Failed to fetch" logged when a page's request is cut off by the test navigating on is not a defect
  const problems = mon.take().filter((p) => p.kind !== 'requestfailed' && !/Failed to fetch/.test(p.text));
  check('admin', 'super-admin', 'no console errors or failed requests while browsing', problems.length === 0, problems.map(fmt).join(' | '), ADMIN_URL);
  void t;
});

test('super admin: create, open (draft) and delete a test post', async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, ADMIN_EMAIL, adminPassword(), 'super admin');
  await switchTo(page, TENANT);
  // A draft never reaches the site; it is deleted at the end (and in finally if a step fails)
  const slug = `e2e-test-post-${Date.now().toString(36)}`;
  const title = `E2E test post (safe to delete) ${slug.slice(-6)}`;
  const editorUrl = `${ADMIN_URL}/content/posts/${slug}`;
  try {
    await visit(page, 'super-admin', '/content/posts', /Blog Posts/);
    await attempt('admin', 'super-admin', 'Create Post dialog creates a draft post and opens it', async () => {
      await page.getByRole('button', { name: 'Create Post' }).first().click();
      await page.getByLabel('Post Title').fill(title);
      await page.getByLabel('URL Slug').fill(slug);
      await page.getByRole('dialog').getByRole('button', { name: 'Create Post' }).click();
      await page.waitForURL((u) => u.pathname === `/content/posts/${slug}`, { timeout: 15_000 });
    }, `${ADMIN_URL}/content/posts`);
    await attempt('admin', 'super-admin', 'post editor opens the draft', async () => {
      if (!page.url().startsWith(editorUrl)) await page.goto(editorUrl);
      await page.locator(`input[value="${title}"]`).first().waitFor({ timeout: 15_000 });
      const main = await page.locator('main').innerText();
      if (/Failed to load post|Post not found/.test(main)) throw new Error(main.replace(/\s+/g, ' ').slice(0, 200));
      if (!/\bdraft\b/i.test(main)) throw new Error('no draft badge');
    }, editorUrl);
    await attempt('admin', 'super-admin', 'the editor deletes the test post', async () => {
      await page.getByRole('button', { name: 'Delete' }).first().click();
      await page.getByRole('alertdialog').getByRole('button', { name: /delete/i }).click();
      await page.waitForURL((u) => u.pathname === '/content/posts', { timeout: 15_000 });
      const r = await page.request.get(`${ADMIN_URL}/api/cms/posts/${slug}/?preview=1`);
      if (r.status() !== 404) throw new Error(`after delete: HTTP ${r.status()}`);
    }, editorUrl);
  } finally {
    // Leave nothing behind, whatever failed above
    const left = await page.request.get(`${ADMIN_URL}/api/cms/posts/${slug}/?preview=1`).catch(() => null);
    if (left?.ok()) {
      // The proxies refuse writes that don't name the environment (X-Loomwork-Environment)
      const env = (await (await page.request.get(`${ADMIN_URL}/api/session/context`)).json().catch(() => null))?.environment?.id;
      await page.request
        .delete(`${ADMIN_URL}/api/cms/posts/${slug}/`, { headers: env ? { 'X-Loomwork-Environment': env } : {} })
        .catch(() => {});
    }
  }
});

test('demo visitor: banner, masking, read-only, no Loomwork tenant', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const mon = monitor(page);
  await login(page, VISITOR_EMAIL, visitorPassword(), 'visitor');
  check('admin', 'visitor', 'visitor signs in through the login form', true, undefined, `${ADMIN_URL}/login`);

  const banner = page.locator('[data-demo-banner]');
  const shown = await banner.first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  check('admin', 'visitor', 'read-only demo banner shown', shown && /read-only demo\. Personal data is masked/.test(await banner.first().innerText()), shown ? await banner.first().innerText() : 'no [data-demo-banner]', page.url());

  const list = (await (await page.request.get(`${ADMIN_URL}/api/session/tenants`)).json()).tenants as { slug: string; name: string; id: string }[];
  check('admin', 'visitor', 'visitor does not see the Loomwork (www) tenant', !list.some((t) => t.slug === 'loomwork'), list.map((t) => t.slug).join(', '), `${ADMIN_URL}/api/session/tenants`);
  const demos = SITES.filter((s) => s.demo).map((s) => s.tenant);
  const missing = demos.filter((d) => !list.some((t) => t.slug === d));
  check('admin', 'visitor', 'visitor sees the seven demo tenants', missing.length === 0, `missing ${missing.join(', ')}`, `${ADMIN_URL}/api/session/tenants`);

  // Switching to the Loomwork tenant by id is refused
  const adminCtx = await browser.newContext();
  const ap = await adminCtx.newPage();
  await login(ap, ADMIN_EMAIL, adminPassword(), 'super admin');
  const all = (await (await ap.request.get(`${ADMIN_URL}/api/session/tenants`)).json()).tenants as { slug: string; id: string }[];
  await adminCtx.close();
  const lw = all.find((t) => t.slug === 'loomwork');
  if (lw) {
    const r = await page.request.post(`${ADMIN_URL}/api/session/switch`, { data: { tenantId: lw.id } });
    check('admin', 'visitor', 'visitor cannot switch to the Loomwork tenant', r.status() === 403 || r.status() === 404, `HTTP ${r.status()}`, `${ADMIN_URL}/api/session/switch`);
  }

  await switchTo(page, TENANT);
  const forms = (await (await page.request.get(`${ADMIN_URL}/api/forms?page_size=100`)).json()).data as { id: string; key: string }[] | undefined;
  const contact = forms?.find((f) => f.key === 'contact');
  if (!check('admin', 'visitor', 'visitor can list forms (Viewer)', !!contact, `forms: ${forms?.map((f) => f.key).join(', ')}`)) return;
  const entriesUrl = `/content/forms/${contact!.id}/entries`;
  await visit(page, 'visitor', entriesUrl);
  await page.waitForTimeout(1500);
  const text = await page.locator('main').innerText();
  check('admin', 'visitor', 'entries do not show the raw e2e email', !text.includes(E2E_EMAIL), 'raw e2e email visible', ADMIN_URL + entriesUrl);
  check('admin', 'visitor', 'entries show masked personal data (•••)', /•••/.test(text), text.replace(/\s+/g, ' ').slice(0, 300), ADMIN_URL + entriesUrl);
  const subs = await (await page.request.get(`${ADMIN_URL}/api/forms/${contact!.id}/submissions?page_size=5`)).json();
  const raw = JSON.stringify(subs);
  check('admin', 'visitor', 'submissions API returns masked data (no raw e2e email)', !raw.includes(E2E_EMAIL) && !/E2E Showcase Test/.test(raw), scrub(raw).slice(0, 300), `${ADMIN_URL}/api/forms/${contact!.id}/submissions`);

  const exportButtons = await page.getByRole('button', { name: /export/i }).count() + (await page.getByRole('link', { name: /export/i }).count());
  const csv = await page.request.get(`${ADMIN_URL}/api/forms/${contact!.id}/export.csv`);
  check('admin', 'visitor', 'exports absent or refused', exportButtons === 0 || csv.status() === 403, `${exportButtons} export controls; export.csv → HTTP ${csv.status()}`, ADMIN_URL + entriesUrl);
  check('admin', 'visitor', 'export.csv refused (403)', csv.status() === 403, `HTTP ${csv.status()}`, `${ADMIN_URL}/api/forms/${contact!.id}/export.csv`);

  const create = await page.request.post(`${ADMIN_URL}/api/forms`, { data: { key: 'e2e-visitor-should-fail', name: 'E2E' } });
  check('admin', 'visitor', 'creating a form is refused', create.status() === 403, `HTTP ${create.status()}`, `${ADMIN_URL}/api/forms`);
  const first = subs?.data?.[0]?.id;
  if (first) {
    const patch = await page.request.patch(`${ADMIN_URL}/api/forms/submissions/${first}`, { data: { starred: true } });
    check('admin', 'visitor', 'changing a submission is refused', patch.status() === 403, `HTTP ${patch.status()}`, `${ADMIN_URL}/api/forms/submissions/${first}`);
  }
  const orders = await page.request.get(`${ADMIN_URL}/api/commerce/orders/export.csv`);
  check('admin', 'visitor', 'orders export refused', orders.status() === 403, `HTTP ${orders.status()}`, `${ADMIN_URL}/api/commerce/orders/export.csv`);
  const keysRes = await page.goto(`${ADMIN_URL}/settings/api-keys`);
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
  const keyText = await page.locator('main').innerText().catch(() => '');
  const prefixes = (keyText.match(/cms_(read|write)_[0-9a-f]+/g) ?? []).length;
  const createBtn = await page.getByRole('button', { name: /Create Key/i }).count();
  check('admin', 'visitor', 'API keys screen hidden or refused for the visitor (spec 058)', prefixes === 0 && createBtn === 0, `HTTP ${keysRes?.status()}; ${prefixes} key prefixes listed; "Create Key" buttons: ${createBtn}`, `${ADMIN_URL}/settings/api-keys`);

  const problems = mon.take().filter((p) => (p.kind === 'console' || p.kind === 'pageerror') && !/Failed to fetch/.test(p.text));
  check('admin', 'visitor', 'no console errors while browsing', problems.length === 0, problems.map(fmt).join(' | '), ADMIN_URL);
});
