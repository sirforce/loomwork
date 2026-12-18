/**
 * CMS forms without JavaScript (progressive enhancement): every form posts (never GETs) to the site's submit route,
 * which validates with the shared engine, submits like the script does, and redirects (303) back to the page with a
 * signed, short-lived result cookie; no answer ever goes in a URL; cross-site posts are refused.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import LoomworkForm from '../app/components/LoomworkForm.vue';
import { fallbackContactForm, type FormPayload, type FormsApi } from '../shared/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin, readFlash, safeReturnPath, signFlash, withNative, type NativeResult } from '../shared/loomwork/form-native';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const render = async (component: any, props: Record<string, unknown>) => (await renderToString(createSSRApp({ render: () => h(component, props) }))).replace(/<!--[\s\S]*?-->/g, '');

const SECRET = 'test-secret';
const steps: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'guests', type: 'rating', label: 'Rating', required: true, max: 5 },
    { key: 'extras', type: 'multi_choice', label: 'Extras', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    { key: 'agree', type: 'consent', label: 'I agree', required: true },
  ],
  steps: [
    { id: 'who', title: 'About you', fields: ['name', 'email'] },
    { id: 'what', fields: ['guests', 'extras', 'agree'] },
  ],
  endings: [{ id: 'done', title: 'Thanks!', message: 'We will be in touch.' }],
};
const quote: FormPayload = { key: 'quote', name: 'Quote', definition: steps, settings: { turnstile: false, closed: false }, started_token: 'st-page' };
const contact = fallbackContactForm(['Private dining']);

function fakeApi(submit?: (key: string, body: unknown) => Promise<unknown>) {
  return { submit: vi.fn(submit ?? (async () => ({ received: true, ending: null }))) } as unknown as FormsApi & { submit: ReturnType<typeof vi.fn> };
}
const sameSite = (extra: Record<string, string> = {}) => {
  const h: Record<string, string> = { host: 'site.test', origin: 'http://site.test', 'sec-fetch-site': 'same-origin', ...extra };
  return (k: string) => h[k.toLowerCase()] ?? null;
};
function jar(r: NativeResult) {
  const out: Record<string, string> = {};
  for (const c of r.cookies) {
    const [pair] = c.split(';');
    const [k, ...v] = pair!.split('=');
    if (!/Max-Age=0/.test(c)) out[k!] = v.join('=');
  }
  return (name: string) => out[name];
}
const post = (form: FormPayload, fields: Array<[string, string]>, api = fakeApi(), get = sameSite()) =>
  handleNativeSubmit(api, form.key, new URLSearchParams(fields), { secret: SECRET, get, url: 'http://site.test/api/forms/x/submit', visitor: { visitorIp: '203.0.113.9' }, loadForm: async (k) => (k === form.key ? form : null) });

describe('form markup posts, never GETs', () => {
  it('every form has method="post" and the submit route as its action, plus its state and return page', async () => {
    const [page] = Object.values((await withNative({ quote }, '/catering', SECRET, () => undefined)).forms);
    const html = await render(LoomworkForm, { form: page });
    expect(html).toMatch(/<form class="contact-form" method="post" action="\/api\/forms\/quote\/submit"/);
    expect(html).not.toMatch(/method="get"/i);
    expect(html).toContain('name="_lw_return" value="/catering"');
    expect(html).toMatch(/name="_lw_state" value="\{&quot;step&quot;:&quot;who&quot;,&quot;started_token&quot;:&quot;st-page&quot;\}"/);
    // Back needs the script
    expect(html).not.toContain('>Back<');
    const built = await render(LoomworkForm, { form: contact });
    expect(built).toMatch(/<form class="contact-form" method="post" action="\/api\/forms\/contact\/submit"/);
    expect(built).toContain('name="_lw_return" value="/forms/contact"');
  });

  it('shows a result: the message, errors, values kept and the step it was on', async () => {
    const html = await render(LoomworkForm, {
      form: { ...quote, native: { returnTo: '/catering', flash: { step: 'what', history: ['who'], answers: { name: 'Ada', email: 'a@b.co', extras: ['b'] }, errors: { agree: 'Please tick this box' }, message: 'Please check the highlighted fields.' } } },
    });
    expect(html).toContain('Step 2 of 2');
    expect(html).toMatch(/<p class="form-message" role="alert"[^>]*>Please check the highlighted fields\.<\/p>/);
    expect(html).toContain('Please tick this box');
    expect(html).toMatch(/aria-invalid="true"/);
    expect(html).toMatch(/value="b"[^>]*checked/);
    expect(html).toContain('&quot;name&quot;:&quot;Ada&quot;');
  });

  it('shows the ending', async () => {
    const html = await render(LoomworkForm, { form: { ...quote, native: { returnTo: '/catering', flash: { ending: { title: 'Thanks!', message: 'We will be in touch.' } } } } });
    expect(html).toContain('<div class="form-ending" role="status" tabindex="-1"><h3>Thanks!</h3>');
    expect(html).not.toContain('<form');
  });
});

describe('same-origin check and return paths', () => {
  it('accepts the site and non-browser clients, refuses cross-site posts', () => {
    expect(isSameOrigin(sameSite())).toBe(true);
    expect(isSameOrigin(sameSite({ origin: 'https://x.ngrok.app', host: 'localhost:4502', 'x-forwarded-host': 'x.ngrok.app' }))).toBe(true);
    expect(isSameOrigin(() => null)).toBe(true);
    expect(isSameOrigin(sameSite({ 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(isSameOrigin(sameSite({ 'sec-fetch-site': '', origin: 'https://evil.example' }))).toBe(false);
    expect(isNativePost('application/x-www-form-urlencoded')).toBe(true);
    expect(isNativePost('application/json')).toBe(false);
    expect(safeReturnPath('//evil.example')).toBe('/');
    expect(safeReturnPath('/contact')).toBe('/contact');
  });
  it('signs the result cookie', async () => {
    const [c] = await signFlash(SECRET, 'quote', { message: 'hi' });
    expect((await readFlash(SECRET, 'quote', (n) => (n === 'lw_form_quote' ? c : undefined)))?.message).toBe('hi');
    expect(await readFlash('nope', 'quote', (n) => (n === 'lw_form_quote' ? c : undefined))).toBeNull();
  });
});

describe('submitting without JavaScript', () => {
  it('empty: redirects back with errors and no values in the URL, without calling the API', async () => {
    const api = fakeApi();
    const r = await post(contact, [['name', 'Ada Lovelace'], ['email', ''], ['message', ''], ['_lw_return', '/contact']], api);
    expect(r.status).toBe(303);
    expect(r.location).toBe('/contact#lwf-contact');
    expect(r.cookies[0]).toMatch(/^lw_form_contact=[^;]+; Max-Age=600; Path=\/contact; HttpOnly; SameSite=Lax$/);
    expect(api.submit).not.toHaveBeenCalled();
    const flash = await readFlash(SECRET, 'contact', jar(r));
    expect(Object.keys(flash!.errors!).sort()).toEqual(['email', 'message']);
    expect(flash!.answers!.name).toBe('Ada Lovelace');
  });

  it('filled: submits like the script (legacy body, visitor), then the ending', async () => {
    const api = fakeApi();
    const r = await post(contact, [['name', 'E2E Showcase Test'], ['email', 'e2e@example.com'], ['topic', 'private-dining'], ['message', 'Hello'], ['website', ''], ['_lw_return', '/contact']], api);
    expect(api.submit).toHaveBeenCalledWith('contact', { name: 'E2E Showcase Test', email: 'e2e@example.com', message: 'Hello', fields: { topic: 'private-dining' }, page_url: 'http://site.test/contact', website: '' }, { visitorIp: '203.0.113.9' });
    expect(r.location).toBe('/contact#lwf-contact');
    expect(r.location).not.toMatch(/E2E|example|Hello/);
    expect(await readFlash(SECRET, 'contact', jar(r))).toEqual({ ending: { title: 'Thank you', message: 'Your message has been sent.' } });
  });

  it('steps through a multi-step form on the server', async () => {
    const api = fakeApi();
    const one = await post(quote, [['name', 'Ada'], ['email', 'a@b.co'], ['_lw_state', JSON.stringify({ step: 'who', started_token: 'st-page' })], ['_lw_return', '/catering']], api);
    const flash = await readFlash(SECRET, 'quote', jar(one));
    expect(flash).toMatchObject({ step: 'what', history: ['who'], answers: { name: 'Ada', email: 'a@b.co' } });
    const state = JSON.stringify({ step: 'what', history: ['who'], answers: flash!.answers, started_token: 'st-page' });
    await post(quote, [['quote-guests', '4'], ['quote-extras', 'a'], ['quote-extras', 'b'], ['agree', 'on'], ['_lw_state', state]], api);
    expect(api.submit).toHaveBeenCalledWith('quote', expect.objectContaining({ answers: { name: 'Ada', email: 'a@b.co', guests: 4, extras: ['a', 'b'], agree: true }, started_token: 'st-page' }), expect.anything());
  });

  it('maps API field errors back', async () => {
    const err = Object.assign(new Error('x'), { status: 422, code: 'VALIDATION_ERROR', body: { details: { errors: { email: ['That address bounced'] } } } });
    const r = await post(contact, [['name', 'A'], ['email', 'a@b.co'], ['message', 'Hi']], fakeApi(async () => Promise.reject(err)));
    expect((await readFlash(SECRET, 'contact', jar(r)))!.errors).toEqual({ email: 'That address bounced' });
  });

  it('refuses cross-site posts', async () => {
    const api = fakeApi();
    const r = await post(contact, [['email', 'a@b.co']], api, sameSite({ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }));
    expect(r.status).toBe(403);
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('Turnstile without JavaScript: says the spam check needs it and keeps the answers', async () => {
    const err = Object.assign(new Error('spam'), { status: 403, code: 'TURNSTILE_FAILED' });
    const r = await post(contact, [['name', 'A'], ['email', 'a@b.co'], ['message', 'Hi']], fakeApi(async () => Promise.reject(err)));
    const flash = await readFlash(SECRET, 'contact', jar(r));
    expect(flash!.message).toMatch(/needs JavaScript/);
    expect(flash!.answers).toMatchObject({ email: 'a@b.co', message: 'Hi' });
  });
});
