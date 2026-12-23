/**
 * Endings with content (spec 080): after a submit the form is replaced by the ending's title, its rich text
 * (`body_html` in the API's answer, sanitized by the site as well) or else its plain message, and its button.
 * The same with and without JavaScript. Nothing the API sends reaches the page unchecked.
 */
import { render as svelteRender } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import LoomworkForm from '../src/lib/components/LoomworkForm.svelte';
import { DEMO_PATH, demoButton } from '../src/lib/loomwork/demo';
import { endingBodyHtml, endingButton, endingView, initialState, safeEnding, submitForm, type FormPayload, type FormsApi } from '../src/lib/loomwork/forms';
import { handleNativeSubmit, readFlash, signFlash, type NativeResult } from '../src/lib/loomwork/form-native';
import { sanitizeEndingHtml } from '../src/lib/loomwork/sanitize';

// Svelte's output, without its comments, empty attribute values and the whitespace between tags.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const render = async (component: any, props: Record<string, unknown>) => svelteRender(component, { props }).body.replace(/<!--[\s\S]*?-->/g, '').replace(/=""/g, '').replace(/>\s+</g, '><');

const SECRET = 'test-secret';

const definition = {
  version: 1,
  layout: 'single',
  fields: [{ key: 'email', type: 'email', label: 'Email', required: true }],
  // as the public definition carries them: unrendered, with variables
  endings: [{ id: 'done', title: 'Thanks!', message: 'We will be in touch.', body: '<p>We will write to {answers.email}.</p>', button: { label: 'Back, {answers.email}', url: '/work' } }],
} as unknown as FormDefinition;
const form: FormPayload = { key: 'quote', name: 'Quote', definition, settings: { turnstile: false, closed: false }, started_token: 'st' };

const BODY = '<p>We will reply to <strong>ada@example.com</strong> within two working days.</p><h3>Next</h3><ul><li><a href="https://example.com/a">Read</a></li><li><a href="/work">Our work</a></li></ul>';
const HOSTILE =
  '<p onclick="steal()">Hello <script>alert(1)</script><img src="https://example.com/x.png" onerror="alert(2)"></p>' +
  '<a href="javascript:alert(3)">one</a><a href="//evil.example/x">two</a><a href="data:text/html,x">three</a>' +
  '<iframe src="https://www.youtube.com/embed/x"></iframe><style>p{color:red}</style><a href="/ok" onmouseover="x()" style="color:red" class="c" target="_blank">four</a>';
const BODY_CLEAN = BODY.replace('<a href="https://example.com/a">', '<a href="https://example.com/a" rel="noopener noreferrer">');
const CLEAN = '<p>Hello </p><a>one</a><a>two</a><a>three</a><a href="/ok">four</a>';

const rendered = (extra: Record<string, unknown> = {}) => ({ id: 'done', title: 'Thanks, Ada', message: 'We will reply within two working days.', redirect_url: null, body_html: BODY, button: { label: 'See our work', url: '/work' }, ...extra });
const fakeApi = (ending: unknown) => ({ submit: vi.fn(async () => ({ received: true, ending })) }) as unknown as FormsApi;
const get = (k: string) => ({ host: 'site.test', origin: 'http://site.test', 'sec-fetch-site': 'same-origin' })[k.toLowerCase()] ?? null;

function jar(r: NativeResult) {
  const out: Record<string, string> = {};
  for (const c of r.cookies) {
    const [pair] = c.split(';');
    const [k, ...v] = pair!.split('=');
    if (!/Max-Age=0/.test(c)) out[k!] = v.join('=');
  }
  return (name: string) => out[name];
}

/** A submit without JavaScript, then the page it redirects to. */
async function nativeRoundTrip(ending: unknown, endingHtml: ((dirty: string) => string) | null = sanitizeEndingHtml) {
  const r = await handleNativeSubmit(fakeApi(ending), 'quote', new URLSearchParams([['email', 'ada@example.com'], ['_lw_state', '{}'], ['_lw_return', '/forms/quote']]), {
    secret: SECRET,
    get,
    url: 'http://site.test/api/forms/quote/submit',
    loadForm: async () => form,
    ...(endingHtml && { endingHtml }),
  });
  const flash = await readFlash(SECRET, 'quote', jar(r));
  return { r, flash, html: flash ? await render(LoomworkForm, { form: { ...form, native: { returnTo: '/forms/quote', flash } } }) : '' };
}

const page = (ending: Record<string, unknown>) => render(LoomworkForm, { form: { ...form, native: { returnTo: '/forms/quote', flash: { ending } } } });

describe('the sanitizer for an ending’s rich text', () => {
  it('keeps the allowed tags, and marks links that leave the site', () => {
    expect(sanitizeEndingHtml('<p>a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <u>f</u><br></p><ol><li>i</li></ol><ul><li>k</li></ul><blockquote>j</blockquote>')).toBe(
      '<p>a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <u>f</u><br></p><ol><li>i</li></ol><ul><li>k</li></ul><blockquote>j</blockquote>'
    );
    expect(sanitizeEndingHtml('<a href="https://example.com/a">x</a>')).toBe('<a href="https://example.com/a" rel="noopener noreferrer">x</a>');
    expect(sanitizeEndingHtml('<a href="/work">x</a>')).toBe('<a href="/work">x</a>');
    expect(sanitizeEndingHtml('<a href="mailto:hello@example.com">x</a><a href="tel:+15550100">y</a>')).toBe('<a href="mailto:hello@example.com">x</a><a href="tel:+15550100">y</a>');
  });

  it('keeps h3 and h4 and no other heading; the page then shows them one level down, under the ending’s h3 title', () => {
    expect(sanitizeEndingHtml('<h3>g</h3><h4>h</h4><h5>not allowed</h5><h2>nor this</h2>')).toBe('<h3>g</h3><h4>h</h4>not allowednor this');
    expect(endingBodyHtml('<h3>g</h3><h4>h</h4><h5>not allowed</h5><p>&lt;h3&gt; as text</p>')).toBe('<h4>g</h4><h5>h</h5>not allowed<p>&lt;h3&gt; as text</p>');
  });

  it('drops scripts, event handlers, images, embeds, styles and unsafe addresses', () => {
    const out = sanitizeEndingHtml(HOSTILE);
    expect(out).toBe(CLEAN);
    expect(out).not.toMatch(/script|alert|onclick|onerror|onmouseover|<img|<iframe|<style|javascript:|evil\.example|data:|style=|class=|target=/i);
  });

  it('drops what a wider rich-text field may hold: tables, images, code, wrappers', () => {
    expect(sanitizeEndingHtml('<h1>a</h1><table><tr><td>c</td></tr></table><pre><code>d</code></pre><figure><img src="/x.png" alt=""></figure><div class="x">e</div>')).toBe('acde');
  });

  it('refuses a backslash, a tab inside the scheme, a fragment and a relative path as a link address', () => {
    expect(sanitizeEndingHtml('<a href="/\\evil.example">a</a><a href="java\tscript:alert(1)">b</a><a href="#top">c</a><a href=" //evil.example">d</a><a href="work">e</a>')).toBe('<a>a</a><a>b</a><a>c</a><a>d</a><a>e</a>');
  });
});

describe('the ending’s button', () => {
  it('is an http(s) address or a path on this site', () => {
    expect(endingButton({ label: 'See our work', url: '/work' })).toEqual({ label: 'See our work', url: '/work' });
    expect(endingButton({ label: 'Docs', url: 'https://example.com/docs?a=1' })).toEqual({ label: 'Docs', url: 'https://example.com/docs?a=1' });
  });

  it('is refused with any other address, or without a label', () => {
    for (const url of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', '//evil.example', '/\\evil.example', 'data:text/html,x', 'mailto:a@example.com', 'work', '#x', '', ' ', 'https://', null, 5]) {
      expect(endingButton({ label: 'Go', url }), String(url)).toBeNull();
    }
    expect(endingButton({ label: ' ', url: '/work' })).toBeNull();
    expect(endingButton({ url: '/work' })).toBeNull();
    expect(endingButton(null)).toBeNull();
    expect(endingButton('x')).toBeNull();
  });

  it('renders as a link styled as the site’s button, with its label escaped', async () => {
    const html = await page({ title: 'T', message: 'M', button: { label: '<b>Go</b> & see', url: '/work?a=1&b=2' } });
    expect(html).toContain('<p class="form-ending__actions"><a class="button" data-lw-ending-button href="/work?a=1&amp;b=2">&lt;b>Go&lt;/b> &amp; see</a></p>');
    expect(await page({ title: 'T', button: { label: 'Out', url: 'https://example.com/' } })).toMatch(/<a class="button" data-lw-ending-button href="https:\/\/example\.com\/" rel="noopener noreferrer">Out<\/a>/);
    // checked again where it is rendered
    const bad = await page({ title: 'T', message: 'M', button: { label: 'Go', url: 'javascript:alert(1)' } });
    expect(bad).not.toMatch(/form-ending__actions|javascript:/);
    expect(bad).toContain('<p class="pre-line">M</p>');
  });
});

describe('the submit route’s answer (the script’s path)', () => {
  const send = (ending: unknown, opts?: Parameters<typeof submitForm>[4]) => submitForm(fakeApi(ending), 'quote', { answers: { email: 'ada@example.com' } }, undefined, opts);
  const endingOf = (res: Awaited<ReturnType<typeof send>>) => (res.body as unknown as { ending: Record<string, unknown> }).ending;

  it('passes the rich text through the site’s sanitizer and checks the button', async () => {
    const ending = endingOf(await send(rendered({ body_html: HOSTILE, button: { label: 'Go', url: 'javascript:alert(1)' } }), { endingHtml: sanitizeEndingHtml }));
    expect(ending.body_html).toBe(CLEAN);
    expect(ending.button).toBeNull();
    expect(ending.title).toBe('Thanks, Ada');
  });

  it('keeps a good body and button', async () => {
    const ending = endingOf(await send(rendered(), { endingHtml: sanitizeEndingHtml }));
    expect(ending.body_html).toContain('<a href="https://example.com/a" rel="noopener noreferrer">Read</a>');
    expect(ending.body_html).toContain('<a href="/work">Our work</a>');
    expect(ending.button).toEqual({ label: 'See our work', url: '/work' });
  });

  it('without a sanitizer the rich text is dropped, never passed on', async () => {
    expect(endingOf(await send(rendered({ body_html: HOSTILE }))).body_html).toBeNull();
  });

  it('an older API (no body_html, no button) is passed on as it is', async () => {
    const old = { id: 'done', title: 'Thanks!', message: 'We will be in touch.', redirect_url: null };
    expect((await send(old, { endingHtml: sanitizeEndingHtml })).body).toEqual({ ok: true, ending: old });
    expect(safeEnding(null, sanitizeEndingHtml)).toBeNull();
  });

  it('on a demo site a button that would buy or book elsewhere, or leads to the made-up business, goes to the demo page', async () => {
    expect(demoButton({ label: 'Book a table', url: 'https://bookings.real-service.com/harbor' }).url).toBe(`${DEMO_PATH}?action=Book%20a%20table`);
    expect(demoButton({ label: 'Our other site', url: 'https://harbor.example/' }).url).toBe(`${DEMO_PATH}?action=Our%20other%20site`);
    expect(demoButton({ label: 'Book a table', url: '/reservations' }).url).toBe('/reservations');
    expect(demoButton({ label: 'Read the guide', url: 'https://loomwork.link/docs' }).url).toBe('https://loomwork.link/docs');
    const ending = endingOf(await send(rendered({ button: { label: 'Buy now', url: 'https://shop.real-service.com/' } }), { endingHtml: sanitizeEndingHtml, endingButton: demoButton }));
    expect(ending.button).toEqual({ label: 'Buy now', url: `${DEMO_PATH}?action=Buy%20now` });
    // the rewrite is checked like the API's own button
    expect(endingOf(await send(rendered(), { endingButton: (b) => ({ ...b, url: 'javascript:alert(1)' }) })).button).toBeNull();
  });
});

// As the API answers it (`renderEnding`, pinned by the API's own tests): every allowed tag, a respondent's line
// breaks as <br>, their markup escaped, and links to another site (with rel), an address, a number and a path.
const FROM_API =
  '<p>a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <u>f</u><br>g</p><h3>h</h3><h4>i</h4><ul><li>j</li></ul><ol><li>k</li></ol><blockquote><p>l</p></blockquote>' +
  '<p><a href="https://example.com/" rel="noopener noreferrer">m</a> <a href="mailto:hello@example.com">n</a> <a href="tel:+15551234567">o</a> <a href="/work">p</a></p>' +
  '<p>one<br>two<br>&lt;three&gt; &amp; four</p>';
const FROM_API_SHOWN = FROM_API.replace('<h4>i</h4>', '<h5>i</h5>').replace('<h3>h</h3>', '<h4>h</h4>');
// `render` drops the whitespace between tags (Svelte adds some around blocks), so the same is done to what is expected
const squash = (html: string) => html.replace(/>\s+</g, '><');

describe('what the API really answers', () => {
  it('comes through the site’s sanitizer unchanged, and onto the page with only its headings one level down', async () => {
    expect(sanitizeEndingHtml(FROM_API)).toBe(FROM_API);
    const res = await submitForm(fakeApi(rendered({ body_html: FROM_API })), 'quote', { answers: { email: 'ada@example.com' } }, undefined, { endingHtml: sanitizeEndingHtml });
    const ending = (res.body as unknown as { ending: Record<string, unknown> }).ending;
    expect(ending.body_html).toBe(FROM_API);
    expect(endingBodyHtml(FROM_API)).toBe(FROM_API_SHOWN);
    expect(await page({ title: 'T', ...ending })).toContain(`<div class="form-ending__body" data-lw-ending-body>${squash(FROM_API_SHOWN)}</div>`);
    const { flash, html } = await nativeRoundTrip(rendered({ body_html: FROM_API }));
    expect(flash!.ending!.body_html).toBe(FROM_API);
    expect(html).toContain(`<div class="form-ending__body" data-lw-ending-body>${squash(FROM_API_SHOWN)}</div>`);
  });

  it('a respondent’s quotes are the one difference: the site’s sanitizer writes escaped quotes in text as the characters', () => {
    expect(sanitizeEndingHtml('<p>O&#39;Brien said &quot;hi&quot; &lt;b&gt;</p>')).toBe('<p>O\'Brien said "hi" &lt;b&gt;</p>');
  });
});

describe('where the rich text reaches the page (v-html / {@html}, on the server and in the browser)', () => {
  it('a hostile body handed straight to the component comes out clean, whatever the route did', async () => {
    const html = await page({ title: 'T', message: 'M', body_html: HOSTILE });
    expect(html).not.toMatch(/<script|onclick|onerror|onmouseover|<img|<iframe|<style|javascript:|evil\.example|data:|style="color|class="c"|target=/i);
    // the shared allowlist drops a link with an address it refuses, and keeps its text
    expect(html).toContain('<div class="form-ending__body" data-lw-ending-body><p>Hello </p>onetwothree<a href="/ok">four</a></div>');
    const more = await page({ title: 'T', body_html: '<p>ok</p><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><svg onload=alert(2)><h5>five</h5>' });
    expect(more).toContain('<div class="form-ending__body" data-lw-ending-body><p>ok</p>xfive</div>');
  });

  it('a body with nothing allowed in it falls back to the plain message', async () => {
    const html = await page({ title: 'T', message: 'M', body_html: '<script>alert(1)</script>' });
    expect(html).not.toContain('form-ending__body');
    expect(html).toContain('<p class="pre-line">M</p>');
  });
});

describe('what the page shows', () => {
  const state = initialState(definition);

  it('the title, the rich text instead of the message, then the button', async () => {
    const view = endingView(definition, state, safeEnding(rendered(), sanitizeEndingHtml));
    expect(view).toEqual({ title: 'Thanks, Ada', message: 'We will reply within two working days.', body_html: sanitizeEndingHtml(BODY), button: { label: 'See our work', url: '/work' } });
    const html = await page({ ...view });
    expect(html).toContain(`<div class="form-ending" role="status" tabindex="-1"><h3>Thanks, Ada</h3><div class="form-ending__body" data-lw-ending-body>${endingBodyHtml(BODY_CLEAN)}</div><p class="form-ending__actions"><a class="button" data-lw-ending-button href="/work">See our work</a></p></div>`);
    expect(html).not.toContain('We will reply within two working days.');
    expect(html).not.toContain('<form');
    // headings inside the ending stay under its h3
    expect(html).toMatch(/<h3>Thanks, Ada<\/h3>.*<h4>Next<\/h4>/s);
  });

  it('an older API: the title and the plain message, as before', async () => {
    const view = endingView(definition, state, { id: 'done', title: 'Thanks!', message: 'We will be in touch.' });
    expect(view).toEqual({ title: 'Thanks!', message: 'We will be in touch.', body_html: null, button: null });
    expect(await page({ title: 'Thanks!', message: 'We will be in touch.' })).toContain('<div class="form-ending" role="status" tabindex="-1"><h3>Thanks!</h3><p class="pre-line">We will be in touch.</p></div>');
  });

  it('with no ending from the API: the definition’s title and message, never its raw body or button', () => {
    const view = endingView(definition, state, null);
    expect(view).toEqual({ title: 'Thanks!', message: 'We will be in touch.', body_html: null, button: null });
    expect(JSON.stringify(view)).not.toContain('{answers');
  });

  it('a redirect is passed on, so the caller leaves instead', () => {
    expect(endingView(definition, state, rendered({ redirect_url: 'https://example.com/thanks' })).redirect_url).toBe('https://example.com/thanks');
  });
});

describe('without JavaScript', () => {
  it('shows the title, the rich text and the button after the post, and the ending can take focus', async () => {
    const { r, flash, html } = await nativeRoundTrip(rendered());
    expect(r.status).toBe(303);
    expect(r.location).toBe('/forms/quote#lwf-quote');
    expect(flash!.ending).toEqual({ title: 'Thanks, Ada', message: 'We will reply within two working days.', body_html: sanitizeEndingHtml(BODY), button: { label: 'See our work', url: '/work' } });
    expect(html).not.toContain('<form');
    expect(html).toContain('<div class="form-ending" role="status" tabindex="-1"><h3>Thanks, Ada</h3><div class="form-ending__body" data-lw-ending-body><p>We will reply to <strong>ada@example.com</strong>');
    expect(html).toContain('<a class="button" data-lw-ending-button href="/work">See our work</a>');
  });

  it('a hostile answer is cleaned before it is signed', async () => {
    const { flash, html } = await nativeRoundTrip(rendered({ body_html: HOSTILE, button: { label: 'Go', url: '//evil.example' } }));
    expect(flash!.ending!.body_html).toBe(CLEAN);
    expect(flash!.ending!.button).toBeUndefined();
    expect(html).not.toMatch(/<script|alert\(|onclick|onerror|<img|<iframe|javascript:|evil\.example|form-ending__actions/i);
  });

  it('a route that passes no sanitizer shows the plain message', async () => {
    const { flash, html } = await nativeRoundTrip(rendered({ body_html: HOSTILE }), null);
    expect(flash!.ending!.body_html).toBeUndefined();
    expect(html).toContain('<p class="pre-line">We will reply within two working days.</p>');
  });

  it('an older API: the plain ending, as before', async () => {
    const { flash, html } = await nativeRoundTrip({ id: 'done', title: 'Thanks!', message: 'We will be in touch.', redirect_url: null });
    expect(flash).toEqual({ ending: { title: 'Thanks!', message: 'We will be in touch.' } });
    expect(html).toContain('<h3>Thanks!</h3><p class="pre-line">We will be in touch.</p></div>');
  });

  it('a redirect ending goes straight there and shows nothing', async () => {
    const { r, flash } = await nativeRoundTrip(rendered({ redirect_url: 'https://example.com/thanks' }));
    expect(r.location).toBe('https://example.com/thanks');
    expect(flash).toBeNull();
  });

  it('a 10,000 character body arrives whole, in cookies a server accepts', async () => {
    const paragraph = '<p>Thank you for your enquiry. We read every message and reply within two working days; in the meantime, have a look at <a href="/work">our recent work</a> or <a href="https://example.com/guide">the guide</a>.</p>';
    let body = '';
    for (let i = 0; body.length + paragraph.length + 40 <= 10_000; i++) body += paragraph.replace('enquiry', `enquiry number ${i}`);
    body += `<p>${'x'.repeat(10_000 - body.length - 7)}</p>`;
    expect(body).toHaveLength(10_000);
    const { r, flash, html } = await nativeRoundTrip(rendered({ body_html: body }));
    const clean = sanitizeEndingHtml(body);
    expect(clean.length).toBeGreaterThanOrEqual(10_000);
    expect(flash!.ending!.body_html).toBe(clean);
    expect(html).toContain(`<div class="form-ending__body" data-lw-ending-body>${clean}</div>`);
    expect(clean).not.toMatch(/<h[34]>/);
    expect(html).toContain('data-lw-ending-button');
    const set = r.cookies.filter((c) => !/Max-Age=0/.test(c));
    expect(set.length).toBeLessThanOrEqual(4);
    for (const c of set) expect(c.split(';')[0]!.length).toBeLessThanOrEqual(3900);
    // well within the 8 KB of request headers that servers and proxies commonly allow
    expect(set.reduce((n, c) => n + c.split(';')[0]!.length, 0)).toBeLessThan(6000);
  });

  it('a body that cannot fit even compressed is left out: the plain message and the button show', async () => {
    // text that does not compress: 10,000 characters picked pseudo-randomly from a large script
    let seed = 42;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    let noise = '';
    while (noise.length < 9_993) noise += String.fromCodePoint(0x4e00 + (next() % 20_000));
    const { flash, html, r } = await nativeRoundTrip(rendered({ body_html: `<p>${noise}</p>` }));
    expect(r.location).toBe('/forms/quote#lwf-quote');
    expect(flash!.ending).toEqual({ title: 'Thanks, Ada', message: 'We will reply within two working days.', button: { label: 'See our work', url: '/work' } });
    expect(html).toContain('<p class="pre-line">We will reply within two working days.</p>');
    expect(html).toContain('data-lw-ending-button');
  });

  it('a short flash is stored as before (plain, one cookie), a long one compressed; both are signed', async () => {
    const short = await signFlash(SECRET, 'quote', { ending: { title: 'T', message: 'M' } });
    expect(short).toHaveLength(1);
    expect(short[0]).toMatch(/^ey/);
    const long = await signFlash(SECRET, 'quote', { ending: { title: 'T', body_html: '<p>hello</p>'.repeat(500) } });
    expect(long[0]).toMatch(/^z~/);
    const cookies: Record<string, string> = {};
    long.forEach((c, i) => (cookies[i ? `lw_form_quote_${i}` : 'lw_form_quote'] = c));
    expect((await readFlash(SECRET, 'quote', (n) => cookies[n]))!.ending!.body_html).toHaveLength(6000);
    // tampering with a compressed payload is refused
    cookies.lw_form_quote = cookies.lw_form_quote!.replace(/^z~./, 'z~A');
    expect(await readFlash(SECRET, 'quote', (n) => cookies[n])).toBeNull();
  });
});
