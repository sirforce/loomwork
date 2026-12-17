/**
 * Fills and submits a CMS form on any starter, whatever its markup (Astro/Next.js `lw-form`, Nuxt/SvelteKit
 * `contact-form`, ASP.NET server-posted `lw-form`), one step at a time, the way a visitor would.
 */
import type { Locator, Page } from '@playwright/test';

export type Answer = string | boolean | string[];

export interface FillOptions {
  /** Answers by field key; other required fields get harmless defaults. */
  answers?: Record<string, Answer>;
  /** Text that means the ending (thank-you) is showing. */
  ending: RegExp;
  /** Stop before the final submit (no submission is made). */
  dryRun?: boolean;
  maxSteps?: number;
  /** Called after each step is filled, before Next/Submit (the step's progress text is passed). */
  afterFill?: (page: Page, progress: string) => Promise<void>;
  /** Seconds a person would take at least: the API marks faster submissions as spam (default 3 s). */
  minSeconds?: number;
}

export interface FillResult {
  ended: boolean;
  endingText: string;
  steps: number;
  seen: string[];
  stoppedAt?: string;
}

export const E2E_EMAIL = 'e2e-showcase@example.com';
const FINAL = /^(send|submit|subscribe|book|request|send (the )?(brief|request|inquiry)|book (a|my|the).*|request .*|sign up|join)$/i;

interface FieldInfo {
  index: number;
  key: string;
  tag: string;
  type: string;
  name: string;
  value: string;
  required: boolean;
  min: string | null;
  options: string[];
}

export function formLocator(page: Page): Locator {
  return page.locator('main form:not([role="search"]), form[data-lw-form]').first();
}

async function describeFields(form: Locator): Promise<FieldInfo[]> {
  return form.evaluate((f) => {
    const visible = (e: Element) => {
      const h = e as HTMLElement;
      if (h.closest('[aria-hidden="true"], .lw-hp, .lw-form__hp, [hidden]')) return false;
      const r = h.getBoundingClientRect();
      const cs = getComputedStyle(h);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const els = [...f.querySelectorAll('input, select, textarea')] as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[];
    return els.map((e, index) => {
      const holder = e.closest('[data-lw-field], [data-field], .lw-form__field, .form-field, fieldset');
      const key =
        holder?.getAttribute('data-lw-field') ||
        holder?.getAttribute('data-field') ||
        (e.name || e.id).replace(/^f\./, '').replace(/^lwf?-/, '').replace(/^[a-z0-9-]+-(?=[a-z][a-z0-9_]*$)/, '');
      const required =
        (e as HTMLInputElement).required ||
        e.getAttribute('aria-required') === 'true' ||
        !!holder?.querySelector('.lw-required, .required, .lw-form__req, [class*="required"]');
      const type = (e as HTMLInputElement).type ?? e.tagName.toLowerCase();
      const ok = visible(e) && e.name !== 'website' && !['hidden', 'submit', 'button', 'file', 'reset', 'image'].includes(type) && !e.disabled;
      return {
        index: ok ? index : -1,
        key,
        tag: e.tagName.toLowerCase(),
        type,
        name: e.name,
        value: e.value,
        required,
        min: e.getAttribute('min'),
        options: e.tagName === 'SELECT' ? [...(e as HTMLSelectElement).options].map((o) => o.value).filter(Boolean) : [],
      };
    }).filter((x) => x.index >= 0);
  });
}

function defaultFor(f: FieldInfo): Answer | undefined {
  if (f.type === 'email') return E2E_EMAIL;
  if (f.type === 'tel') return '+1 555 0100';
  if (f.type === 'url') return 'https://example.com';
  if (f.type === 'date') return '2027-03-17';
  if (f.type === 'time') return '19:00';
  if (f.type === 'number' || f.type === 'range') return f.min ?? '1';
  if (f.tag === 'textarea') return 'Automated end-to-end test of the Loomwork showcase. Safe to delete.';
  if (f.tag === 'select') return f.options[0];
  if (f.type === 'checkbox' || f.type === 'radio') return true;
  if (/name/i.test(f.key)) return 'E2E Showcase Test';
  return 'E2E test';
}

async function fillStep(form: Locator, answers: Record<string, Answer>) {
  const fields = await describeFields(form);
  const all = form.locator('input, select, textarea');
  const doneGroups = new Set<string>();
  for (const f of fields) {
    const el = all.nth(f.index);
    const given = answers[f.key];
    if (f.type === 'radio' || f.type === 'checkbox') {
      const group = `${f.type}:${f.name || f.key}`;
      const groupSize = fields.filter((x) => x.type === f.type && (x.name || x.key) === (f.name || f.key)).length;
      const value = await el.getAttribute('value');
      let want = false;
      if (Array.isArray(given)) want = given.includes(value ?? '');
      else if (typeof given === 'string') want = given === value;
      else if (typeof given === 'boolean') want = given && (groupSize === 1 || !doneGroups.has(group));
      else want = f.required && !doneGroups.has(group);
      if (f.type === 'radio' && !want) continue;
      if (want) {
        await el.check({ force: true }).catch(async () => el.click({ force: true }));
        doneGroups.add(group);
      } else if (f.type === 'checkbox' && given === undefined) continue;
      else if (f.type === 'checkbox') await el.uncheck({ force: true }).catch(() => {});
      continue;
    }
    if (given === undefined && !f.required) continue;
    const v = (given ?? defaultFor(f)) as string | undefined;
    if (v === undefined) continue;
    if (f.tag === 'select') await el.selectOption(String(v));
    else await el.fill(String(v));
  }
}

async function progressText(form: Locator): Promise<string> {
  return form.evaluate((f) => (f.querySelector('[data-lw-progress-text], .form-progress, .lw-form__progress, .lw-progress, [class*="progress"]')?.textContent ?? '').trim()).catch(() => '');
}

async function waitForTurnstile(page: Page) {
  const present = await page.evaluate(() => !!document.querySelector('input[name="cf-turnstile-response"], .cf-turnstile, [data-lw-turnstile]:not([hidden]), .turnstile'));
  if (!present) return 'none';
  return page
    .waitForFunction(() => [...document.querySelectorAll<HTMLInputElement>('input[name="cf-turnstile-response"]')].some((i) => i.value.length > 0), null, { timeout: 25_000 })
    .then(() => 'token')
    .catch(() => 'no token after 25 s');
}

/** Walk the form to its ending. */
export async function completeForm(page: Page, opts: FillOptions): Promise<FillResult> {
  const answers = opts.answers ?? {};
  const seen: string[] = [];
  const started = Date.now();
  for (let step = 0; step < (opts.maxSteps ?? 8); step++) {
    const form = formLocator(page);
    if (step > 0) {
      const text = await page.locator('main').innerText().catch(() => '');
      if (opts.ending.test(text)) return { ended: true, endingText: text.replace(/\s+/g, ' ').slice(0, 1500), steps: step, seen };
    }
    const shown = await form.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true).catch(() => false);
    if (!shown) {
      const text = await page.locator('main').innerText().catch(() => '');
      return { ended: opts.ending.test(text), endingText: text.replace(/\s+/g, ' ').slice(0, 1500), steps: step, seen, stoppedAt: 'form gone' };
    }
    const initial = await progressText(form);
    seen.push(initial || `step ${step + 1}`);
    await fillStep(form, answers);
    if (opts.afterFill) await opts.afterFill(page, initial);
    // Answers can change the progress ("Step 1 of 4" → "Step 1 of 1" when a jump leads to an ending)
    await page.waitForTimeout(200);
    const before = await progressText(form);
    const buttons = form.locator('button[type="submit"]');
    const n = await buttons.count();
    let btn: Locator | null = null;
    for (let i = n - 1; i >= 0; i--) {
      const b = buttons.nth(i);
      if (!(await b.isVisible())) continue;
      if (/^\s*(back|previous|prev)\b/i.test((await b.textContent()) ?? '')) continue;
      btn = b;
      break;
    }
    if (!btn) {
      const text = await page.locator('main').innerText().catch(() => '');
      if (opts.ending.test(text)) return { ended: true, endingText: text.replace(/\s+/g, ' ').slice(0, 1500), steps: step + 1, seen };
      return { ended: false, endingText: text.replace(/\s+/g, ' ').slice(0, 600), steps: step + 1, seen, stoppedAt: 'no visible submit button' };
    }
    if (!(await btn.isEnabled())) {
      // Still sending the previous step
      await page.waitForFunction((el) => !(el as HTMLButtonElement).disabled, await btn.elementHandle(), { timeout: 25_000 }).catch(() => {});
      continue;
    }
    const label = ((await btn.textContent()) ?? '').trim();
    const final = FINAL.test(label) || !/next|continue/i.test(label);
    if (final && opts.dryRun) return { ended: false, endingText: '', steps: step + 1, seen, stoppedAt: `dry run before "${label}"` };
    // A step can become the last one (a jump to an ending), so wait for the spam check before any click
    const ts = await waitForTurnstile(page);
    if (ts !== 'token' && ts !== 'none') seen.push(`turnstile: ${ts}`);
    // Take as long as a quick person would (a jump to an ending can make any step the last)
    const wait = (opts.minSeconds ?? 6) * 1000 - (Date.now() - started);
    if (wait > 0) await page.waitForTimeout(wait);
    await btn.click();
    // Wait for the ending, the next step, or an error
    const outcome = await page
      .waitForFunction(
        ({ ending, before }) => {
          // Mid-navigation (a form that posts natively) there may be no <main> or <body> yet: keep waiting
          const main = document.querySelector('main') ?? document.body;
          if (!main) return false;
          const text = (main as HTMLElement).innerText;
          if (new RegExp(ending.source, ending.flags).test(text)) return 'ending';
          const p = document.querySelector('main form [data-lw-progress-text], main form .form-progress, main form .lw-form__progress, main form .lw-progress, form [class*="progress"]');
          if (p && (p.textContent ?? '').trim() !== before) return 'next';
          const err = [...document.querySelectorAll('main form [role="alert"], main form .lw-error, main form .form-error, main form .field-error, main form [aria-invalid="true"]')].find(
            (e) => (e as HTMLElement).offsetParent !== null && ((e.textContent ?? '').trim() || e.getAttribute('aria-invalid') === 'true')
          );
          if (err) return `error: ${(err.textContent ?? '').trim() || (err as HTMLInputElement).name + ' invalid'}`;
          return false;
        },
        { ending: { source: opts.ending.source, flags: opts.ending.flags }, before },
        { timeout: 25_000 }
      )
      .then((h) => h.jsonValue() as Promise<string>)
      .catch(() => 'timeout');
    if (outcome === 'ending') {
      const endingText = await page.locator('main').innerText();
      return { ended: true, endingText: endingText.replace(/\s+/g, ' ').slice(0, 1500), steps: step + 1, seen };
    }
    if (outcome.startsWith('error') || outcome === 'timeout') {
      // After a server round trip (ASP.NET) the error may be stale: settle and check the ending once more
      await page.waitForLoadState('load').catch(() => {});
      const text = await page.locator('main').innerText().catch(() => '');
      if (opts.ending.test(text)) return { ended: true, endingText: text.replace(/\s+/g, ' ').slice(0, 1500), steps: step + 1, seen };
      if (outcome === 'timeout' && !final) continue;
      return { ended: false, endingText: text.replace(/\s+/g, ' ').slice(0, 600), steps: step + 1, seen, stoppedAt: outcome };
    }
  }
  return { ended: false, endingText: '', steps: opts.maxSteps ?? 8, seen, stoppedAt: 'too many steps' };
}
