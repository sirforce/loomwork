/**
 * CMS forms without JavaScript (progressive enhancement): every form posts (never GETs) to the site's form route,
 * which validates with the shared engine, submits like the script does, and redirects (303) to the form's page with
 * a signed, short-lived result cookie; no answer ever goes in a URL; cross-site posts are refused.
 */
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import { fallbackForm, type FormsClient, type SiteForm } from '../../src/lib/loomwork/forms';
import { formHtml } from '../../src/lib/loomwork/form-html';
import {
  flashCookieName,
  handleNativeSubmit,
  isNativePost,
  isSameOrigin,
  readFlash,
  safeReturnPath,
  signFlash,
  type NativeResult,
} from '../../src/lib/loomwork/form-native';

const SECRET = 'test-secret';

const steps: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'topic', type: 'single_choice', label: 'Topic', required: true, options: [{ value: 'catering', label: 'Catering' }, { value: 'other', label: 'Other' }] },
    { key: 'extras', type: 'multi_choice', label: 'Extras', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    { key: 'agree', type: 'consent', label: 'I agree', required: true },
  ],
  steps: [
    { id: 'who', title: 'About you', fields: ['name', 'email'] },
    { id: 'what', fields: ['topic', 'extras', 'agree'] },
  ],
  endings: [{ id: 'done', title: 'Thanks!', message: 'We will be in touch.' }],
};
const quote: SiteForm = { key: 'quote', name: 'Quote', definition: steps, settings: {}, started_token: 'st-page', legacy: false };

function fakeClient(form: SiteForm | null, submit?: (key: string, body: unknown) => Promise<unknown>) {
  const forms = {
    getOrNull: vi.fn(async () => (form && !form.legacy ? { key: form.key, name: form.name, definition: form.definition, settings: form.settings, started_token: 'st-fresh' } : null)),
    submit: vi.fn(submit ?? (async () => ({ received: true, ending: null }))),
    event: vi.fn(async () => undefined),
  };
  return { forms } as unknown as FormsClient & { forms: { submit: ReturnType<typeof vi.fn> } };
}

const sameSite = (extra: Record<string, string> = {}) => {
  const h: Record<string, string> = { host: 'site.test', origin: 'http://site.test', 'sec-fetch-site': 'same-origin', ...extra };
  return (k: string) => h[k.toLowerCase()] ?? null;
};

/** The cookies a result sets, as a browser would send them back. */
function jar(r: NativeResult) {
  const out: Record<string, string> = {};
  for (const c of r.cookies) {
    const [pair] = c.split(';');
    const [k, ...v] = pair!.split('=');
    if (!/Max-Age=0/.test(c)) out[k!] = v.join('=');
  }
  return (name: string) => out[name];
}

const post = (form: SiteForm | null, fields: Array<[string, string]>, client = fakeClient(form), get = sameSite()) =>
  handleNativeSubmit(client, form?.key ?? 'contact', new URLSearchParams(fields), { secret: SECRET, get, url: 'http://site.test/api/forms/x' });

describe('form markup posts, never GETs', () => {
  it('the built-in contact form', () => {
    const html = formHtml(fallbackForm());
    expect(html).toMatch(/<form [^>]*method="post"[^>]*action="\/api\/forms\/contact"/);
    expect(html).not.toMatch(/method="get"/i);
    expect(html).toContain('name="_lw_return" value="/forms/contact"');
    expect(html).not.toContain('needs JavaScript');
  });

  it('a multi-step form, with its state and a custom return page', () => {
    const html = formHtml(quote, { returnTo: '/contact/' });
    expect(html).toMatch(/<form [^>]*method="post"[^>]*action="\/api\/forms\/quote"/);
    expect(html).toContain('name="_lw_return" value="/contact/"');
    expect(html).toContain('name="_lw_state" value="{&quot;started_token&quot;:&quot;st-page&quot;}"');
  });

  it('shows a result: values kept, errors and the summary, the step it was on', () => {
    const html = formHtml(quote, {
      flash: { history: ['who', 'what'], answers: { name: 'Ada', email: 'ada@example.com', extras: ['b'] }, errors: { agree: 'Please tick this box' }, message: 'Please correct the highlighted answers.' },
    });
    expect(html).toMatch(/<div class="lw-step"[^>]*data-lw-step="who"[^>]* hidden>/);
    expect(html).not.toMatch(/data-lw-step="what"[^>]* hidden>/);
    expect(html).toContain('value="Ada"');
    expect(html).toMatch(/value="b" data-lw-input="extras" checked/);
    expect(html).toContain('<p class="lw-error" id="lw-quote-agree-error">Please tick this box</p>');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toMatch(/id="lw-quote-alert"[^>]*>Please correct the highlighted answers\.<ul class="lw-alert__list"><li><a href="#lw-quote-agree">I agree: Please tick this box<\/a>/);
    expect(html).toContain('Step 2 of 2');
  });

  it('shows the ending instead of the form', () => {
    const html = formHtml(quote, { flash: { ending: { title: 'Thanks!', message: 'We will be in touch.' } } });
    expect(html).toMatch(/<form [^>]* hidden>/);
    expect(html).toContain('<div class="lw-ending" id="lw-quote-ending" style="scroll-margin-top:8rem" data-lw-ending tabindex="-1"><h2 data-lw-ending-title>Thanks!</h2>');
  });
});

describe('same-origin check', () => {
  it('accepts posts from the site, and clients that send no browser headers', () => {
    expect(isSameOrigin(sameSite())).toBe(true);
    expect(isSameOrigin(sameSite({ origin: 'https://demo.ngrok.app', host: 'localhost:4500', 'x-forwarded-host': 'demo.ngrok.app' }))).toBe(true);
    expect(isSameOrigin(() => null)).toBe(true);
  });
  it('refuses cross-site posts', () => {
    expect(isSameOrigin(sameSite({ 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(isSameOrigin(sameSite({ 'sec-fetch-site': 'same-site' }))).toBe(false);
    expect(isSameOrigin(sameSite({ 'sec-fetch-site': '', origin: 'https://evil.example' }))).toBe(false);
    expect(isSameOrigin(sameSite({ 'sec-fetch-site': '', origin: 'null' }))).toBe(false);
  });
  it('detects form posts', () => {
    expect(isNativePost('application/x-www-form-urlencoded;charset=UTF-8')).toBe(true);
    expect(isNativePost('multipart/form-data; boundary=x')).toBe(true);
    expect(isNativePost('application/json')).toBe(false);
  });
  it('only returns to paths on this site', () => {
    expect(safeReturnPath('/contact/', 'contact')).toBe('/contact/');
    expect(safeReturnPath('//evil.example', 'contact')).toBe('/forms/contact');
    expect(safeReturnPath('https://evil.example', 'contact')).toBe('/forms/contact');
    expect(safeReturnPath('/a?x=1', 'contact')).toBe('/forms/contact');
  });
});

describe('signed result cookie', () => {
  it('round-trips and rejects tampering or another form', async () => {
    const chunks = await signFlash(SECRET, 'quote', { message: 'hi', answers: { message: 'x'.repeat(9000) } });
    expect(chunks.length).toBeGreaterThan(1);
    const get = (n: string) => (n === 'lw_form_quote' ? chunks[0] : n.startsWith('lw_form_quote_') ? chunks[Number(n.split('_').pop())] : undefined);
    expect((await readFlash(SECRET, 'quote', get))?.message).toBe('hi');
    expect(await readFlash('other', 'quote', get)).toBeNull();
    expect(await readFlash(SECRET, 'contact', (n) => get(n.replace('contact', 'quote')))).toBeNull();
    expect(await readFlash(SECRET, 'quote', (n) => (n === 'lw_form_quote' ? `x${chunks[0]}` : get(n)))).toBeNull();
  });
});

describe('submitting without JavaScript', () => {
  it('empty: redirects back with errors, the summary and no values in the URL', async () => {
    const form = fallbackForm();
    const client = fakeClient(null);
    const r = await post(form, [['name', 'Ada Lovelace'], ['email', ''], ['message', ''], ['website', ''], ['_lw_return', '/forms/contact']], client);
    expect(r.status).toBe(303);
    expect(r.location).toBe('/forms/contact#lw-contact-alert');
    expect(r.cookies[0]).toMatch(/^lw_form_contact=[^;]+; Max-Age=600; Path=\/forms\/contact; HttpOnly; SameSite=Lax$/);
    expect(client.forms.submit).not.toHaveBeenCalled();
    const flash = await readFlash(SECRET, 'contact', jar(r));
    expect(Object.keys(flash!.errors!).sort()).toEqual(['email', 'message']);
    expect(flash!.message).toBe('Please correct the highlighted answers.');
    expect(flash!.answers!.name).toBe('Ada Lovelace');
    // the page shows them again
    expect(formHtml(form, { flash })).toContain('value="Ada Lovelace"');
  });

  it('filled: submits like the script (same body), then shows the ending with nothing personal in the URL', async () => {
    const form = fallbackForm();
    const client = fakeClient(null);
    const r = await post(form, [['name', 'E2E Showcase Test'], ['email', 'e2e@example.com'], ['message', 'Hello'], ['website', ''], ['_lw_state', '{}']], client, sameSite({ origin: 'https://site.test' }));
    expect(client.forms.submit).toHaveBeenCalledWith('contact', { name: 'E2E Showcase Test', email: 'e2e@example.com', message: 'Hello', page_url: 'https://site.test/forms/contact', website: '' });
    expect(r.status).toBe(303);
    expect(r.location).toBe('/forms/contact#lw-contact-ending');
    expect(r.location).not.toMatch(/E2E|example|Hello/);
    expect(r.cookies[0]).toMatch(/; Secure$/);
    const flash = await readFlash(SECRET, 'contact', jar(r));
    expect(flash).toEqual({ ending: { title: 'Thank you', message: 'Your message has been sent. We will reply by email.' } });
  });

  it('steps through a multi-step form on the server and keeps the started token from the page', async () => {
    const client = fakeClient(quote);
    const one = await post(quote, [['name', 'Ada'], ['email', 'ada@example.com'], ['_lw_state', JSON.stringify({ started_token: 'st-page' })]], client);
    expect(one.location).toBe('/forms/quote#lw-quote-form');
    const flash = await readFlash(SECRET, 'quote', jar(one));
    expect(flash!.history).toEqual(['who', 'what']);
    expect(flash!.errors).toBeUndefined();
    // the page carries the earlier answers in _lw_state
    const html = formHtml(quote, { flash });
    const state = /name="_lw_state" value="([^"]+)"/.exec(html)![1]!.replace(/&quot;/g, '"');
    const two = await post(quote, [['topic', 'catering'], ['extras', 'a'], ['extras', 'b'], ['agree', 'true'], ['_lw_state', state]], client);
    expect(client.forms.submit).toHaveBeenCalledWith('quote', expect.objectContaining({ answers: { name: 'Ada', email: 'ada@example.com', topic: 'catering', extras: ['a', 'b'], agree: true }, started_token: 'st-page' }));
    expect(two.location).toBe('/forms/quote#lw-quote-ending');
  });

  it('maps API field errors back onto the form', async () => {
    const err = Object.assign(new Error('invalid'), { status: 422, code: 'VALIDATION_ERROR', body: { details: { errors: { email: ['That address bounced'] } } } });
    const client = fakeClient(null, async () => Promise.reject(err));
    const r = await post(fallbackForm(), [['email', 'a@b.co'], ['message', 'Hi']], client);
    const flash = await readFlash(SECRET, 'contact', jar(r));
    expect(flash!.errors).toEqual({ email: 'That address bounced' });
    expect(flash!.answers!.message).toBe('Hi');
  });

  it('refuses cross-site posts without calling the API', async () => {
    const client = fakeClient(null);
    const r = await post(fallbackForm(), [['email', 'a@b.co'], ['message', 'Hi']], client, sameSite({ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }));
    expect(r.status).toBe(403);
    expect(client.forms.submit).not.toHaveBeenCalled();
  });

  it('a redirect ending goes straight there', async () => {
    const client = fakeClient(quote, async () => ({ received: true, ending: { title: 'Bye', redirect_url: 'https://example.com/thanks' } }));
    const r = await post(quote, [['topic', 'other'], ['agree', 'true'], ['_lw_state', JSON.stringify({ history: ['who', 'what'], answers: { name: 'Ada', email: 'a@b.co' } })]], client);
    expect(r.location).toBe('https://example.com/thanks');
  });

  it('names the cookie after the form', () => {
    expect(flashCookieName('quote')).toBe('lw_form_quote');
  });
});

describe('Turnstile without JavaScript', () => {
  it('says the spam check needs JavaScript and keeps the answers', async () => {
    const err = Object.assign(new Error('spam'), { status: 403, code: 'TURNSTILE_FAILED' });
    const client = fakeClient(null, async () => Promise.reject(err));
    const r = await post(fallbackForm(), [['email', 'a@b.co'], ['message', 'Hi']], client);
    const flash = await readFlash(SECRET, 'contact', jar(r));
    expect(flash!.message).toMatch(/needs JavaScript/);
    expect(flash!.answers).toMatchObject({ email: 'a@b.co', message: 'Hi' });
  });
});
