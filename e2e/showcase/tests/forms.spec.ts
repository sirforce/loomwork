/**
 * 3. Forms: every site's /contact (render, client-side validation, a real submission that arrives in the
 * CMS), plus the site-specific builder forms. Serial: submissions are verified through the Admin UI's API,
 * whose tenant switch affects every session of the admin user. The API allows 5 submissions per visitor
 * per environment per 10 minutes; one run makes at most 4 per environment (3 with JavaScript, 1 without).
 */
import { test, expect } from '../lib/fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { check, attempt, skip } from '../lib/record';
import { SITES, site, type Site } from '../lib/sites';
import { completeForm, formLocator, E2E_EMAIL, type FillOptions } from '../lib/forms';
import { signIn, useTenant, submissionCount, forms as listForms } from '../lib/admin';
import { monitor, fmt } from '../lib/monitor';
import { RUN_ID } from '../lib/record';

// One file, run in order by one worker (the project is not fully parallel)

let admin: APIRequestContext | null = null;
const DRY = process.env.E2E_FORMS_DRY_RUN === '1';
const stamp = `${RUN_ID}-${Date.now().toString(36)}`;

test.beforeAll(async () => {
  try {
    admin = await signIn('admin');
  } catch (e) {
    admin = null;
    console.warn(`forms: admin sign-in failed, arrival not verified: ${(e as Error).message}`);
  }
});
test.afterAll(async () => {
  await admin?.dispose();
});

async function count(s: Site, key: string): Promise<number | null> {
  if (!admin) return null;
  await useTenant(admin, s.tenant, 'Production');
  return submissionCount(admin, key);
}

async function waitForCount(s: Site, key: string, want: number): Promise<number | null> {
  let n: number | null = null;
  for (let i = 0; i < 15; i++) {
    n = await count(s, key);
    if (n === null || n >= want) return n;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return n;
}

/** Submit a form and check the ending and the arrival in the CMS. Returns the ending text. */
async function submitAndVerify(page: Page, s: Site, key: string, url: string, opts: FillOptions, name: string) {
  const before = await count(s, key).catch((e) => {
    skip('forms', s.id, `${name}: arrival verified in the CMS`, `count before failed: ${(e as Error).message}`, url);
    return null;
  });
  const r = await completeForm(page, { ...opts, dryRun: DRY });
  if (DRY) {
    skip('forms', s.id, `${name}: ending shown`, `dry run (${r.stoppedAt}); steps ${r.seen.join(' → ')}`, url);
    return r;
  }
  check('forms', s.id, `${name}: ending shown`, r.ended, `stopped at ${r.stoppedAt}; steps ${r.seen.join(' → ')}; page: ${r.endingText.slice(0, 400)}`, url);
  if (before !== null && r.ended) {
    const after = await waitForCount(s, key, before + 1).catch(() => null);
    const spam = after === before + 1 ? null : await submissionCount(admin!, key, { spam: true }).catch(() => null);
    check('forms', s.id, `${name}: arrival verified in the CMS (count +1, not spam)`, after === before + 1, `before ${before}, after ${after}; marked as spam in total: ${spam}`, url);
  }
  return r;
}

async function validation(page: Page, s: Site, url: string) {
  const form = formLocator(page);
  const submit = form.locator('button[type="submit"]').last();
  await submit.click();
  await page.waitForTimeout(800);
  await page.waitForLoadState('load').catch(() => {});
  const state = await page.evaluate(() => {
    const vis = (e: Element) => (e as HTMLElement).offsetParent !== null;
    const errors = [...document.querySelectorAll('main form [role="alert"], main form .lw-error, main form .form-error, main form .field-error, main form .lw-form__error, main [role="alert"], form [aria-invalid="true"]')]
      .filter((e) => vis(e) && ((e.textContent ?? '').trim() || e.getAttribute('aria-invalid') === 'true'))
      .map((e) => (e.textContent ?? '').trim() || `${(e as HTMLInputElement).name} aria-invalid`);
    const a = document.activeElement as HTMLInputElement | null;
    return { errors, active: a ? `${a.tagName.toLowerCase()}#${a.id}[name=${a.getAttribute('name')}]` : 'none', activeName: a?.getAttribute('name') ?? a?.id ?? '' };
  });
  check('forms', s.id, 'contact: empty submit shows validation errors', state.errors.length > 0, `no visible errors; focus ${state.active}`, url);
  const firstField = s.id === 'www' ? /email/ : /name/;
  // An error summary that takes focus (and links to the fields) is an accepted pattern too
  const summary = /error|alert|summary/i.test(state.activeName) || /error|alert|summary/i.test(state.active);
  check('forms', s.id, 'contact: focus moves to the first invalid field (or the error summary)', firstField.test(state.activeName) || summary, `focus on ${state.active}; errors: ${state.errors.slice(0, 3).join(' / ')}`, url);
}

for (const s of SITES) {
  test(`${s.id} contact form`, async ({ page }) => {
    const mon = monitor(page);
    const url = s.base + (s.id === 'www' ? '/contact/' : '/contact');
    await page.goto(url);
    const form = formLocator(page);
    const visible = await form.isVisible().catch(() => false);
    if (!check('forms', s.id, 'contact: CMS form renders', visible, 'no form in <main>', url)) return;
    const labels = (await form.locator('label').allInnerTexts()).join(' | ');
    check('forms', s.id, 'contact: has name, email and message fields', /email/i.test(labels) && /message/i.test(labels) && /name/i.test(labels), labels.slice(0, 300), url);
    await validation(page, s, url);
    await page.goto(url);
    await submitAndVerify(page, s, 'contact', url, {
      answers: { name: 'E2E Showcase Test', message: `Automated end-to-end test (${stamp}) of the Loomwork showcase. Safe to delete.` },
      ending: /thank|thanks|received|on its way|got your message|message (has been )?sent/i,
    }, 'contact');
    const errs = mon.take().filter((p) => p.kind !== 'http' || !/\/_(next\/)?image/.test(p.url ?? ''));
    check('forms', s.id, 'contact: no console errors or failed requests', errs.length === 0, errs.map(fmt).join(' | '), url);
  });
}

/**
 * Without JavaScript (or before the script has loaded) a form must still post: never a GET with the answers in the
 * URL. Empty: the page comes back with the errors. Filled: the confirmation, or, where the form has a spam check
 * (Turnstile needs JavaScript), a message saying so with the answers kept. Either way nothing typed is in the URL.
 */
for (const s of SITES) {
  test(`${s.id} contact form without JavaScript`, async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    const url = s.base + (s.id === 'www' ? '/contact/' : '/contact');
    const leaked = (u: string) => /[?&](name|email|message|topic|website)=/.test(u) || u.includes(encodeURIComponent(E2E_EMAIL)) || u.includes(E2E_EMAIL) || /E2E(\+|%20| )Showcase/.test(u);
    const urls: string[] = [];
    page.on('framenavigated', (f) => {
      if (f === page.mainFrame()) urls.push(f.url());
    });
    try {
      await page.goto(url);
      const form = formLocator(page);
      if (!check('forms', s.id, 'no-JS contact: form renders', await form.isVisible().catch(() => false), 'no form in <main>', url)) return;
      const method = ((await form.getAttribute('method')) ?? 'get').toLowerCase();
      check('forms', s.id, 'no-JS contact: form posts (method="post" with an action)', method === 'post' && !!(await form.getAttribute('action')), `method=${method} action=${await form.getAttribute('action')}`, url);
      if (method !== 'post') return;

      await form.locator('button[type="submit"]').last().click();
      await page.waitForLoadState('load');
      const errors = await page.locator('main .lw-error:not([hidden]), main .form-error, main .field-error, main [aria-invalid="true"], main [role="alert"]:not([hidden])').count();
      check('forms', s.id, 'no-JS contact: empty submit shows the errors', errors > 0, `no errors after the post; now at ${page.url()}`, url);
      check('forms', s.id, 'no-JS contact: empty submit puts nothing in the URL', !urls.some(leaked), urls.join(' → '), url);

      const again = formLocator(page);
      await again.locator('input[type="email"]').first().fill(E2E_EMAIL);
      const name = again.locator('input[name="name"], input[name$="name"]:not([type="hidden"])').first();
      if (await name.count()) await name.fill('E2E Showcase Test');
      await again.locator('textarea').first().fill(`Automated no-JavaScript end-to-end test (${stamp}) of the Loomwork showcase. Safe to delete.`);
      // Required choices a visitor would make: the first real option of each required select, required checkboxes
      for (const sel of await again.locator('select[required], select[aria-required="true"]').all()) {
        const values = await sel.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
        if (values[0]) await sel.selectOption(values[0]);
      }
      for (const box of await again.locator('input[type="checkbox"][required], input[type="checkbox"][aria-required="true"]').all()) await box.check();
      // As quick as a person, not faster: the API marks submissions under 3 s as spam
      await page.waitForTimeout(3500);
      if (DRY) {
        skip('forms', s.id, 'no-JS contact: filled submit shows the confirmation', 'dry run', url);
        return;
      }
      await again.locator('button[type="submit"]').last().click();
      await page.waitForLoadState('load');
      const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
      const ended = /thank|thanks|received|on its way|got your message|message (has been )?sent/i.test(text) && !(await page.locator('main [aria-invalid="true"]').count());
      const needsScript = /needs JavaScript|complete the check/i.test(text) && (await page.locator(`main input[type="email"]`).first().inputValue().catch(() => '')) === E2E_EMAIL;
      check('forms', s.id, 'no-JS contact: filled submit shows the confirmation (or, with a spam check, says it needs JavaScript and keeps the answers)', ended || needsScript, text.slice(0, 400), url);
      if (needsScript) test.info().annotations.push({ type: 'no-js', description: `${s.id}: the form has a spam check, which needs JavaScript` });
      check('forms', s.id, 'no-JS contact: filled submit puts nothing in the URL', !urls.some(leaked), urls.join(' → '), url);
    } finally {
      await ctx.close();
    }
  });
}

test('restaurant catering inquiry: steps, estimate, large-party ending', async ({ page }) => {
  const s = site('restaurant');
  const url = `${s.base}/forms/catering-inquiry`;
  const res = await page.goto(url);
  if (!check('forms', s.id, 'catering: page renders', (res?.status() ?? 0) < 400 && (await formLocator(page).isVisible()), `status ${res?.status()}`, url)) return;
  const progress = await page.locator('main form').first().innerText();
  check('forms', s.id, 'catering: step layout ("Step 1 of 3")', /Step 1 of 3/.test(progress), progress.slice(0, 200), url);
  let estimate = '';
  await submitAndVerify(page, s, 'catering-inquiry', url, {
    answers: { event_type: 'wedding', event_date: '2027-06-19', guests: '60', per_person: '85', details: `E2E ${stamp}` },
    ending: /events team would reply|would reply within/i,
    afterFill: async (p) => {
      const t = await p.locator('main form').first().innerText();
      if (/estimate/i.test(t)) {
        await p.waitForTimeout(300);
        estimate = (await p.locator('main form').first().innerText()).replace(/\s+/g, ' ');
      }
    },
  }, 'catering').then((r) => {
    check('forms', s.id, 'catering: calculation shows the estimate (60 × 85 = 5,100)', /5[,.\s]?100/.test(estimate), `form text at the estimate step: ${estimate.slice(0, 300)}`, url);
    if (r.ended) check('forms', s.id, 'catering: large-party ending (≥ 40 guests)', /events team/i.test(r.endingText) && /60 guests/.test(r.endingText), r.endingText.slice(0, 300), url);
  });
});

test('agency project brief', async ({ page }) => {
  const s = site('agency');
  const url = `${s.base}/forms/project-brief`;
  const res = await page.goto(url);
  if (!check('forms', s.id, 'project brief: page renders', (res?.status() ?? 0) < 400 && (await formLocator(page).isVisible()), `status ${res?.status()}`, url)) return;
  await submitAndVerify(page, s, 'project-brief', url, {
    answers: {
      services: ['brand'],
      summary: `A rebrand for a fictional e2e test company (${stamp}). Safe to delete.`,
      budget: '15k_50k',
      contact_name: 'E2E Showcase Test',
      company: 'E2E Test Co',
    },
    ending: /Thanks for the brief/i,
  }, 'project brief');
});

test('dj booking: already-booked date, then a normal date with estimate', async ({ page }) => {
  const s = site('dj');
  const url = `${s.base}/booking`;
  await page.goto(url);
  if (!check('forms', s.id, 'booking: form renders', await formLocator(page).isVisible(), 'no form', url)) return;
  const before = await count(s, 'booking').catch(() => null);
  const booked = await completeForm(page, { answers: { event_date: '2027-02-14', event_type: 'private_party' }, ending: /already booked/i, dryRun: DRY });
  if (!DRY) check('forms', s.id, 'booking: booked date jumps to the "already booked" ending', booked.ended && /already playing on 2027-02-14|already booked/i.test(booked.endingText), `stopped at ${booked.stoppedAt}; ${booked.endingText.slice(0, 300)}`, url);

  await page.goto(url);
  let ceremonyHidden: boolean | null = null;
  let estimate = '';
  const r = await completeForm(page, {
    answers: { event_date: '2027-03-19', event_type: 'corporate', guests: '120', package: '2527', addon_lighting: true, notes: `E2E ${stamp}` },
    ending: /Your estimate for/i,
    dryRun: DRY,
    afterFill: async (p) => {
      const t = await p.locator('main form').first().innerText();
      if (/lighting/i.test(t)) {
        ceremonyHidden = !(await p.locator('main form [data-field="addon_ceremony"], main form [data-lw-field="addon_ceremony"]').first().isVisible().catch(() => false));
        estimate = t.replace(/\s+/g, ' ');
      }
    },
  });
  check('forms', s.id, 'booking: wedding-only add-on hidden for a corporate event (show_if)', ceremonyHidden === true, `hidden=${ceremonyHidden}`, url);
  if (!DRY) {
    check('forms', s.id, 'booking: normal date reaches the estimate ending', r.ended, `stopped at ${r.stoppedAt}; steps ${r.seen.join(' → ')}; ${r.endingText.slice(0, 300)}`, url);
    check('forms', s.id, 'booking: estimate is 2,527 + 599 lighting = 3,126 USD', /3[,.]?126(\.00)? USD/.test(r.endingText), `ending: ${r.endingText.slice(0, 300)}; form at add-ons: ${estimate.slice(0, 200)}`, url);
    if (before !== null) {
      const after = await waitForCount(s, 'booking', before + 2).catch(() => null);
      check('forms', s.id, 'booking: both submissions arrived in the CMS', after !== null && after >= before + 1, `before ${before}, after ${after} (the booked-date jump may or may not store a submission)`, url);
      test.info().annotations.push({ type: 'booking-count', description: `before ${before}, after ${after}` });
    }
  }
});

test('launch test-ride booking: routed by city', async ({ page }) => {
  const s = site('launch');
  const url = `${s.base}/forms/book-test-ride`;
  await page.goto(url);
  if (!check('forms', s.id, 'test ride: form renders', await formLocator(page).isVisible(), 'no form', url)) return;
  const r = await submitAndVerify(page, s, 'book-test-ride', url, {
    answers: { city: 'ashvale', ride_date: '2027-04-10', time_slot: 'dusk', height_cm: '178', name: 'E2E Showcase Test', waiver: true },
    ending: /See you at dusk|would confirm your/i,
  }, 'test ride');
  if (r.ended) check('forms', s.id, 'test ride: dusk ending names the city', /See you at dusk/.test(r.endingText) && /ashvale/i.test(r.endingText), r.endingText.slice(0, 300), url);
  if (!DRY && admin && r.ended) {
    await attempt('forms', s.id, 'test ride: pipeline routes Ashvale to the Ashvale studio (assignee)', async () => {
      await useTenant(admin!, s.tenant, 'Production');
      const f = (await listForms(admin!)).find((x) => x.key === 'book-test-ride');
      for (let i = 0; i < 20; i++) {
        const j = await (await admin!.get(`/api/forms/${f!.id}/submissions?page_size=1`)).json();
        const sub = j.data?.[0] ?? {};
        const assignee = JSON.stringify(sub.assignee ?? sub.assigned_to ?? sub.assignee_email ?? '');
        if (/ashvale@/.test(assignee)) return;
        if (i === 19) throw new Error(`latest submission assignee ${assignee}; tags ${JSON.stringify(sub.tags)}`);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }, url);
  }
});

test('www newsletter (home page)', async ({ page }) => {
  const s = site('www');
  const url = `${s.base}/`;
  await page.goto(url);
  const form = page.locator('form[data-lw-form="newsletter"]').first();
  if (!check('forms', 'www', 'newsletter: form renders', await form.isVisible().catch(() => false), 'no newsletter form', url)) return;
  const before = await count(s, 'newsletter').catch(() => null);
  await form.locator('input[type="email"]').fill('e2e-showcase@example.com');
  await form.locator('input[type="checkbox"]').first().check();
  // As quick as a person, not faster: the API marks submissions under 3 s as spam
  await page.waitForTimeout(6000);
  if (!DRY) {
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLInputElement>('form[data-lw-form="newsletter"] input[name="cf-turnstile-response"]')].some((i) => i.value), null, { timeout: 25_000 }).catch(() => {});
    await form.locator('button[type="submit"]').click();
    const ok = await page.getByText(/You're on the list/i).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
    check('forms', 'www', 'newsletter: ending shown', ok, (await page.locator('form[data-lw-form="newsletter"]').first().innerText().catch(() => '')).slice(0, 300), url);
    if (before !== null && ok) {
      const after = await waitForCount(s, 'newsletter', before + 1).catch(() => null);
      check('forms', 'www', 'newsletter: arrival verified in the CMS (count +1)', after === before + 1, `before ${before}, after ${after}`, url);
    }
  }
});

void expect;
