/**
 * Endings with content (spec 080): after a submit the form is replaced by the ending's title, its rich text
 * (`body_html` in the API's answer, sanitized by the site as well) or else its plain message, and its button.
 * The same with and without JavaScript. Nothing the API sends reaches the page unchecked.
 */
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import { endingButton, endingView, handleSubmit, initialState, safeEnding, type FormsClient, type SiteForm } from '../../src/lib/loomwork/forms';
import { endingInnerHtml, formHtml } from '../../src/lib/loomwork/form-html';
import { handleNativeSubmit, readFlash, signFlash, type NativeResult } from '../../src/lib/loomwork/form-native';
import { DEMO_PATH, demoButton } from '../../src/lib/loomwork/demo';
import { sanitizeEndingHtml } from '../../src/lib/loomwork/html';

const SECRET = 'test-secret';

const definition = {
  version: 1,
  layout: 'single',
  fields: [{ key: 'email', type: 'email', label: 'Email', required: true }],
  // as the public definition carries them: unrendered, with variables
  endings: [{ id: 'done', title: 'Thanks!', message: 'We will be in touch.', body: '<p>We will write to {answers.email}.</p>', button: { label: 'Back, {answers.email}', url: '/work' } }],
} as unknown as FormDefinition;
const form: SiteForm = { key: 'quote', name: 'Quote', definition, settings: {}, started_token: 'st', legacy: false };

const BODY = '<p>We will reply to <strong>ada@example.com</strong> within two working days.</p><h3>Next</h3><ul><li><a href="https://example.com/a">Read</a></li><li><a href="/work">Our work</a></li></ul>';
const HOSTILE =
  '<p onclick="steal()">Hello <script>alert(1)</script><img src="https://example.com/x.png" onerror="alert(2)"></p>' +
  '<a href="javascript:alert(3)">one</a><a href="//evil.example/x">two</a><a href="data:text/html,x">three</a>' +
  '<iframe src="https://www.youtube.com/embed/x"></iframe><style>p{color:red}</style><a href="/ok" onmouseover="x()" style="color:red" class="c" target="_blank">four</a>';

const rendered = (extra: Record<string, unknown> = {}) => ({ id: 'done', title: 'Thanks, Ada', message: 'We will reply within two working days.', redirect_url: null, body_html: BODY, button: { label: 'See our work', url: '/work' }, ...extra });

function fakeClient(ending: unknown) {
  const forms = {
    getOrNull: vi.fn(async () => ({ key: form.key, name: form.name, definition: form.definition, settings: form.settings, started_token: 'st-fresh' })),
    submit: vi.fn(async () => ({ received: true, ending })),
    event: vi.fn(async () => undefined),
  };
  return { forms } as unknown as FormsClient;
}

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
  const r = await handleNativeSubmit(fakeClient(ending), 'quote', new URLSearchParams([['email', 'ada@example.com'], ['_lw_state', '{}']]), { secret: SECRET, get, url: 'http://site.test/api/forms/quote', ...(endingHtml && { endingHtml }) });
  const flash = await readFlash(SECRET, 'quote', jar(r));
  return { r, flash, html: flash ? formHtml(form, { flash }) : '' };
}

const endingOf = (html: string) => /<div class="lw-ending"[^>]*>(.*)<\/div>$/s.exec(html)![1]!;

describe('the sanitizer for an ending’s rich text', () => {
  it('keeps the allowed tags, and marks links that leave the site', () => {
    expect(sanitizeEndingHtml('<p>a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <u>f</u><br></p><h3>g</h3><h4>h</h4><ol><li>i</li></ol><blockquote>j</blockquote>')).toBe(
      '<p>a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <u>f</u><br></p><h3>g</h3><h4>h</h4><ol><li>i</li></ol><blockquote>j</blockquote>'
    );
    expect(sanitizeEndingHtml('<a href="https://example.com/a">x</a>')).toBe('<a href="https://example.com/a" rel="noopener noreferrer">x</a>');
    expect(sanitizeEndingHtml('<a href="/work">x</a>')).toBe('<a href="/work">x</a>');
    expect(sanitizeEndingHtml('<a href="mailto:hello@example.com">x</a><a href="tel:+15550100">y</a>')).toBe('<a href="mailto:hello@example.com">x</a><a href="tel:+15550100">y</a>');
  });

  it('drops scripts, event handlers, images, embeds, styles and unsafe addresses', () => {
    const out = sanitizeEndingHtml(HOSTILE);
    expect(out).toBe('<p>Hello </p><a>one</a><a>two</a><a>three</a><a href="/ok">four</a>');
    expect(out).not.toMatch(/script|alert|onclick|onerror|onmouseover|<img|<iframe|<style|javascript:|evil\.example|data:|style=|class=|target=/i);
  });

  it('drops what a wider rich-text field may hold: headings above h3, tables, images, code', () => {
    expect(sanitizeEndingHtml('<h1>a</h1><h2>b</h2><table><tr><td>c</td></tr></table><pre><code>d</code></pre><figure><img src="/x.png" alt=""></figure><div class="x">e</div>')).toBe('abcde');
  });

  it('refuses a backslash, a tab inside the scheme and a fragment as a link address', () => {
    expect(sanitizeEndingHtml('<a href="/\\evil.example">a</a><a href="java\tscript:alert(1)">b</a><a href="#top">c</a><a href=" //evil.example">d</a>')).toBe('<a>a</a><a>b</a><a>c</a><a>d</a>');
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

  it('renders as a link styled as the primary button, with its label escaped', () => {
    expect(endingInnerHtml({ title: 'T', message: 'M', button: { label: '<b>Go</b> & see', url: '/work?a=1&b=2' } })).toBe(
      '<h2 data-lw-ending-title>T</h2><p data-lw-ending-message>M</p><p class="lw-ending__actions"><a class="button button--primary" data-lw-ending-button href="/work?a=1&amp;b=2">&lt;b&gt;Go&lt;/b&gt; &amp; see</a></p>'
    );
    expect(endingInnerHtml({ title: 'T', button: { label: 'Out', url: 'https://example.com/' } })).toContain('href="https://example.com/" rel="noopener noreferrer">Out</a>');
    // checked again where it is rendered
    expect(endingInnerHtml({ title: 'T', message: 'M', button: { label: 'Go', url: 'javascript:alert(1)' } })).toBe('<h2 data-lw-ending-title>T</h2><p data-lw-ending-message>M</p>');
  });
});

describe('the submit route’s answer (the script’s path)', () => {
  it('passes the rich text through the site’s sanitizer and checks the button', async () => {
    const res = await handleSubmit(fakeClient(rendered({ body_html: HOSTILE, button: { label: 'Go', url: 'javascript:alert(1)' } })), 'quote', { answers: { email: 'ada@example.com' } }, { endingHtml: sanitizeEndingHtml });
    const ending = (res.body as { ending: Record<string, unknown> }).ending;
    expect(ending.body_html).toBe('<p>Hello </p><a>one</a><a>two</a><a>three</a><a href="/ok">four</a>');
    expect(ending.button).toBeNull();
    expect(ending.title).toBe('Thanks, Ada');
  });

  it('keeps a good body and button', async () => {
    const res = await handleSubmit(fakeClient(rendered()), 'quote', { answers: { email: 'ada@example.com' } }, { endingHtml: sanitizeEndingHtml });
    const ending = (res.body as { ending: Record<string, unknown> }).ending;
    expect(ending.body_html).toContain('<a href="https://example.com/a" rel="noopener noreferrer">Read</a>');
    expect(ending.body_html).toContain('<a href="/work">Our work</a>');
    expect(ending.button).toEqual({ label: 'See our work', url: '/work' });
  });

  it('without a sanitizer the rich text is dropped, never passed on', async () => {
    const res = await handleSubmit(fakeClient(rendered({ body_html: HOSTILE })), 'quote', { answers: { email: 'ada@example.com' } });
    expect((res.body as { ending: Record<string, unknown> }).ending.body_html).toBeNull();
  });

  it('an older API (no body_html, no button) is passed on as it is', async () => {
    const old = { id: 'done', title: 'Thanks!', message: 'We will be in touch.', redirect_url: null };
    const res = await handleSubmit(fakeClient(old), 'quote', { answers: { email: 'ada@example.com' } }, { endingHtml: sanitizeEndingHtml });
    expect(res.body).toEqual({ ok: true, ending: old });
    expect(safeEnding(null, sanitizeEndingHtml)).toBeNull();
  });
});

describe('what the page shows', () => {
  const state = initialState(definition);

  it('the title, the rich text instead of the message, then the button', () => {
    const view = endingView(state, safeEnding(rendered(), sanitizeEndingHtml));
    expect(view).toEqual({ title: 'Thanks, Ada', message: 'We will reply within two working days.', body_html: sanitizeEndingHtml(BODY), button: { label: 'See our work', url: '/work' } });
    const html = endingInnerHtml(view);
    expect(html).toBe(`<h2 data-lw-ending-title>Thanks, Ada</h2><div class="lw-ending__body" data-lw-ending-body>${sanitizeEndingHtml(BODY)}</div><p class="lw-ending__actions"><a class="button button--primary" data-lw-ending-button href="/work">See our work</a></p>`);
    expect(html).not.toContain('data-lw-ending-message');
    // headings inside the ending stay under its h2
    expect(html).toMatch(/<h2[^>]*>.*<h3>Next<\/h3>/s);
  });

  it('an older API: the title and the plain message, as before', () => {
    const view = endingView(state, { id: 'done', title: 'Thanks!', message: 'We will be in touch.' });
    expect(view).toEqual({ title: 'Thanks!', message: 'We will be in touch.', body_html: null, button: null });
    expect(endingInnerHtml(view)).toBe('<h2 data-lw-ending-title>Thanks!</h2><p data-lw-ending-message>We will be in touch.</p>');
  });

  it('with no ending from the API: the definition’s title and message, never its raw body or button', () => {
    const view = endingView(state, null);
    expect(view).toEqual({ title: 'Thanks!', message: 'We will be in touch.', body_html: null, button: null });
    expect(endingInnerHtml(view)).not.toMatch(/\{answers|lw-ending__body|lw-ending__actions/);
  });

  it('a redirect is passed on, so the caller leaves instead', () => {
    expect(endingView(state, rendered({ redirect_url: 'https://example.com/thanks' })).redirect_url).toBe('https://example.com/thanks');
  });

  it('before a submit the ending is empty and hidden', () => {
    expect(formHtml(form)).toMatch(/<div class="lw-ending" id="lw-quote-ending" style="scroll-margin-top:8rem" data-lw-ending tabindex="-1" hidden><h2 data-lw-ending-title><\/h2><p data-lw-ending-message><\/p><\/div>$/);
  });
});

// As the API answers it (`renderEnding`, pinned by the API's own tests): every allowed tag, a respondent's line
// breaks as <br>, their markup escaped, and links to another site (with rel), an address, a number and a path.
const FROM_API =
  '<p>a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <u>f</u><br>g</p><h3>h</h3><h4>i</h4><ul><li>j</li></ul><ol><li>k</li></ol><blockquote><p>l</p></blockquote>' +
  '<p><a href="https://example.com/" rel="noopener noreferrer">m</a> <a href="mailto:hello@example.com">n</a> <a href="tel:+15551234567">o</a> <a href="/work">p</a></p>' +
  '<p>one<br>two<br>&lt;three&gt; &amp; four</p>';

describe('what the API really answers', () => {
  it('comes through the site’s sanitizer and onto the page unchanged', async () => {
    expect(sanitizeEndingHtml(FROM_API)).toBe(FROM_API);
    const res = await handleSubmit(fakeClient(rendered({ body_html: FROM_API })), 'quote', { answers: { email: 'ada@example.com' } }, { endingHtml: sanitizeEndingHtml });
    const ending = (res.body as { ending: Record<string, unknown> }).ending;
    expect(ending.body_html).toBe(FROM_API);
    expect(endingInnerHtml(endingView(initialState(definition), ending))).toContain(`<div class="lw-ending__body" data-lw-ending-body>${FROM_API}</div>`);
    const { html } = await nativeRoundTrip(rendered({ body_html: FROM_API }));
    expect(html).toContain(`<div class="lw-ending__body" data-lw-ending-body>${FROM_API}</div>`);
  });

  it('a respondent’s quotes are the one difference: the site’s sanitizer writes escaped quotes in text as the characters', () => {
    expect(sanitizeEndingHtml('<p>O&#39;Brien said &quot;hi&quot; &lt;b&gt;</p>')).toBe('<p>O\'Brien said "hi" &lt;b&gt;</p>');
  });
});

describe('where the rich text reaches the page (the server’s markup and the browser’s innerHTML)', () => {
  it('a hostile body handed straight to the renderer comes out clean, whatever the route did', () => {
    const html = endingInnerHtml({ title: 'T', message: 'M', body_html: HOSTILE });
    expect(html).not.toMatch(/<script|onclick|onerror|onmouseover|<img|<iframe|<style|javascript:|evil\.example|data:|style=|class="c"|target=/i);
    expect(html).toContain('<a href="/ok">four</a>');
    // the shared allowlist drops a link with an address it refuses, and keeps its text
    expect(html).toContain('<p>Hello </p>onetwothree<a href="/ok">four</a>');
    // and through a signed flash that someone filled without the sanitizer
    const page = formHtml(form, { flash: { ending: { title: 'T', body_html: '<p>ok</p><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><svg onload=alert(2)>' } } });
    expect(endingOf(page)).toBe('<h2 data-lw-ending-title>T</h2><div class="lw-ending__body" data-lw-ending-body><p>ok</p>x</div>');
  });

  it('a body with nothing allowed in it falls back to the plain message', () => {
    expect(endingInnerHtml({ title: 'T', message: 'M', body_html: '<script>alert(1)</script>' })).toBe('<h2 data-lw-ending-title>T</h2><p data-lw-ending-message>M</p>');
  });
});

describe('on a demo site', () => {
  it('a button that would buy, book or sign up elsewhere leads to the demo page; other buttons and paths stay', async () => {
    expect(demoButton({ label: 'Book a table', url: 'https://bookings.example/harbor' })).toEqual({ label: 'Book a table', url: DEMO_PATH });
    expect(demoButton({ label: 'Book a table', url: '/reservations' }).url).toBe('/reservations');
    expect(demoButton({ label: 'Read the guide', url: 'https://example.com/guide' }).url).toBe('https://example.com/guide');
    const res = await handleSubmit(fakeClient(rendered({ button: { label: 'Buy now', url: 'https://shop.example/' } })), 'quote', { answers: { email: 'ada@example.com' } }, { endingHtml: sanitizeEndingHtml, endingButton: demoButton });
    expect((res.body as { ending: Record<string, unknown> }).ending.button).toEqual({ label: 'Buy now', url: DEMO_PATH });
    // the rewrite is checked like the API's own button
    const bad = await handleSubmit(fakeClient(rendered()), 'quote', { answers: { email: 'ada@example.com' } }, { endingButton: (b) => ({ ...b, url: 'javascript:alert(1)' }) });
    expect((bad.body as { ending: Record<string, unknown> }).ending.button).toBeNull();
  });
});

describe('without JavaScript', () => {
  it('shows the title, the rich text and the button after the post, and the ending can take focus', async () => {
    const { r, flash, html } = await nativeRoundTrip(rendered());
    expect(r.status).toBe(303);
    expect(r.location).toBe('/forms/quote#lw-quote-ending');
    expect(flash!.ending).toEqual({ title: 'Thanks, Ada', message: 'We will reply within two working days.', body_html: sanitizeEndingHtml(BODY), button: { label: 'See our work', url: '/work' } });
    expect(html).toMatch(/<form [^>]* hidden>/);
    expect(html).toContain('<div class="lw-ending" id="lw-quote-ending" style="scroll-margin-top:8rem" data-lw-ending tabindex="-1"><h2 data-lw-ending-title>Thanks, Ada</h2><div class="lw-ending__body" data-lw-ending-body><p>We will reply to <strong>ada@example.com</strong>');
    expect(html).toContain('<a class="button button--primary" data-lw-ending-button href="/work">See our work</a>');
  });

  it('a hostile answer is cleaned before it is signed', async () => {
    const { flash, html } = await nativeRoundTrip(rendered({ body_html: HOSTILE, button: { label: 'Go', url: '//evil.example' } }));
    expect(flash!.ending!.body_html).toBe('<p>Hello </p><a>one</a><a>two</a><a>three</a><a href="/ok">four</a>');
    expect(flash!.ending!.button).toBeUndefined();
    expect(endingOf(html)).not.toMatch(/script|alert|onclick|onerror|<img|<iframe|javascript:|evil\.example|lw-ending__actions/i);
  });

  it('a route that passes no sanitizer shows the plain message', async () => {
    const { flash, html } = await nativeRoundTrip(rendered({ body_html: HOSTILE }), null);
    expect(flash!.ending!.body_html).toBeUndefined();
    expect(html).toContain('<p data-lw-ending-message>We will reply within two working days.</p>');
  });

  it('an older API: the plain ending, as before', async () => {
    const { flash, html } = await nativeRoundTrip({ id: 'done', title: 'Thanks!', message: 'We will be in touch.', redirect_url: null });
    expect(flash).toEqual({ ending: { title: 'Thanks!', message: 'We will be in touch.' } });
    expect(html).toContain('<h2 data-lw-ending-title>Thanks!</h2><p data-lw-ending-message>We will be in touch.</p></div>');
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
    expect(html).toContain(`<div class="lw-ending__body" data-lw-ending-body>${clean}</div>`);
    expect(html).toContain('data-lw-ending-button');
    const set = r.cookies.filter((c) => !/Max-Age=0/.test(c));
    expect(set.length).toBeLessThanOrEqual(4);
    for (const c of set) expect(c.split(';')[0]!.length).toBeLessThanOrEqual(3900);
    // well within the 8 KB of request headers that servers and proxies commonly allow
    expect(set.reduce((n, c) => n + c.split(';')[0]!.length, 0)).toBeLessThan(6000);
  });

  it('a body that cannot fit even compressed is left out: the plain message and the button show', async () => {
    // text that does not compress: 10,000 characters of pseudo-random letters and digits from many scripts
    let seed = 42;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    let noise = '';
    while (noise.length < 9_993) noise += String.fromCodePoint(0x4e00 + (next() % 20_000));
    const { flash, html, r } = await nativeRoundTrip(rendered({ body_html: `<p>${noise}</p>` }));
    expect(r.location).toBe('/forms/quote#lw-quote-ending');
    expect(flash!.ending).toEqual({ title: 'Thanks, Ada', message: 'We will reply within two working days.', button: { label: 'See our work', url: '/work' } });
    expect(html).toContain('<p data-lw-ending-message>We will reply within two working days.</p>');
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
