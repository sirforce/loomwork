/**
 * An ending on a page of the site (spec 080, step 2). With JavaScript the form keeps the rendered ending in
 * sessionStorage and goes to `ending.page.path`; that page shows it once, as a status panel at the top of its
 * content, and removes it from storage as it reads it. Without JavaScript, or without storage, the ending is shown
 * in place with a link to the page. A path that may not be followed is never followed, and whatever is found in
 * storage is treated as written by a stranger.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { isEndingPagePath as sharedRule, type FormDefinition } from '@loomwork-cms/forms';
import { endingView, handleSubmit, initialState, safeEnding, type FormsClient, type SiteForm } from '../../src/lib/loomwork/forms';
import { endingInnerHtml, formHtml } from '../../src/lib/loomwork/form-html';
import { handleNativeSubmit, readFlash, type NativeResult } from '../../src/lib/loomwork/form-native';
import { clearFormResult, endingPage, hasStoredResult, isEndingPagePath, mountFormResult, normalizePath, RESULT_KEY, RESULT_MAX_AGE, storeResult, type StoredResult } from '../../src/lib/loomwork/form-result';
import { resultPanelHtml, showFormResult, takeResult, type ResultDocument } from '../../src/lib/loomwork/form-result-dom';
import { sanitizeEndingHtml } from '../../src/lib/loomwork/html';

const SECRET = 'test-secret';
const NOW = 1_800_000_000_000;

const definition = {
  version: 1,
  layout: 'single',
  fields: [{ key: 'email', type: 'email', label: 'Email', required: true }],
  endings: [{ id: 'done', title: 'Thanks!', message: 'We will be in touch.', page: '/v2/pages/landing-page/thank-you/' }],
} as unknown as FormDefinition;
const form: SiteForm = { key: 'quote', name: 'Quote', definition, settings: {}, started_token: 'st', legacy: false };
const state = initialState(definition);

const BODY = '<p>We will reply to <strong>ada@example.com</strong>.</p><h3>Next</h3><p><a href="/work">Our work</a></p>';
const rendered = (extra: Record<string, unknown> = {}) => ({
  id: 'done',
  title: 'Thanks, Ada',
  message: 'We will reply within two working days.',
  redirect_url: null,
  body_html: BODY,
  button: { label: 'See our work', url: '/work' },
  page: { path: '/thank-you', title: 'Thank you' },
  ...extra,
});

function fakeClient(ending: unknown) {
  const forms = {
    getOrNull: vi.fn(async () => ({ key: form.key, name: form.name, definition: form.definition, settings: form.settings, started_token: 'st-fresh' })),
    submit: vi.fn(async () => ({ received: true, ending })),
    event: vi.fn(async () => undefined),
  };
  return { forms } as unknown as FormsClient;
}

/** A sessionStorage stand-in that records the order of what is done to it. */
function fakeStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(RESULT_KEY, initial);
  const log: string[] = [];
  return {
    data,
    log,
    getItem: (k: string) => (log.push('get'), data.get(k) ?? null),
    setItem: (k: string, v: string) => void (log.push('set'), data.set(k, v)),
    removeItem: (k: string) => void (log.push('remove'), data.delete(k)),
  };
}
const throwing = {
  getItem: () => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('quota');
  },
  removeItem: () => {
    throw new Error('denied');
  },
};

const entry = (extra: Partial<Record<keyof StoredResult, unknown>> = {}) =>
  JSON.stringify({ v: 1, path: '/thank-you', at: NOW - 1000, title: 'Thanks, Ada', body_html: BODY, button: { label: 'See our work', url: '/work' }, ...extra });

const HOSTILE_PATHS = ['//evil.example', '/\\evil.example', 'https://evil.example/', 'javascript:alert(1)', '/thank\nyou', '/thank you', '/a\tb', 'thank-you', '', ' /thank-you', `/${'a'.repeat(2000)}`, null, 5, {}];

describe('the path of the page', () => {
  it('is a path on this site that starts with one slash', () => {
    for (const p of ['/', '/thank-you', '/thank-you/', '/fr/merci', '/a/b?c=d#e', '/caf%C3%A9']) expect(isEndingPagePath(p), p).toBe(true);
  });

  it('anything else is refused', () => {
    for (const p of HOSTILE_PATHS) expect(isEndingPagePath(p), String(p)).toBe(false);
  });

  it('is the rule of the form engine (written out in form-result.ts so that not every page loads the engine)', () => {
    for (const p of ['/', '/thank-you', '/fr/merci', '/a\\b', '/a/b?c=d#e', '/\u00e9', '/\u2028', '/\u00a0', '/\u007f', '/\u0085', ...HOSTILE_PATHS]) {
      expect(isEndingPagePath(p), JSON.stringify(p)).toBe(typeof p === 'string' && sharedRule(p));
    }
  });

  it('`ending.page` is read defensively: an older API has none', () => {
    expect(endingPage({ path: '/thank-you', title: ' Thank you ' })).toEqual({ path: '/thank-you', title: 'Thank you' });
    expect(endingPage({ path: '/thank-you' })).toEqual({ path: '/thank-you', title: '' });
    expect(endingPage({ path: '/thank-you', title: 7 })).toEqual({ path: '/thank-you', title: '' });
    for (const raw of [null, undefined, 'x', [], { title: 'T' }, ...HOSTILE_PATHS.map((path) => ({ path, title: 'T' }))]) expect(endingPage(raw)).toBeNull();
  });

  it('paths are compared without a trailing slash, query or fragment, and with their locale prefix', () => {
    expect(normalizePath('/thank-you/')).toBe('/thank-you');
    expect(normalizePath('/thank-you?x=1#top')).toBe('/thank-you');
    expect(normalizePath('/')).toBe('/');
    expect(normalizePath('/fr/merci/')).toBe('/fr/merci');
    expect(normalizePath('/fr/merci')).not.toBe(normalizePath('/merci'));
  });
});

describe('the submit route’s answer', () => {
  const send = async (ending: unknown) => ((await handleSubmit(fakeClient(ending), 'quote', { answers: { email: 'ada@example.com' } }, { endingHtml: sanitizeEndingHtml })).body as { ending: Record<string, unknown> }).ending;

  it('passes a good page on', async () => {
    expect((await send(rendered())).page).toEqual({ path: '/thank-you', title: 'Thank you' });
  });

  it('answers a page that may not be followed as none', async () => {
    for (const path of HOSTILE_PATHS) expect((await send(rendered({ page: { path, title: 'T' } }))).page, String(path)).toBeNull();
    expect((await send(rendered({ page: null }))).page).toBeNull();
  });

  it('an older API (no page) is passed on as it is', async () => {
    const old = { id: 'done', title: 'Thanks!', message: 'We will be in touch.', redirect_url: null, body_html: null, button: null };
    expect(await send(old)).toEqual(old);
    expect('page' in (await send(old))).toBe(false);
  });
});

describe('what the form does after a submit', () => {
  it('knows the page to go to, and none for a bad path, a null page or an older API', () => {
    expect(endingView(state, safeEnding(rendered(), sanitizeEndingHtml)).page).toEqual({ path: '/thank-you', title: 'Thank you' });
    for (const path of HOSTILE_PATHS) expect(endingView(state, rendered({ page: { path, title: 'T' } })).page, String(path)).toBeUndefined();
    expect(endingView(state, rendered({ page: null })).page).toBeUndefined();
    const old = endingView(state, { id: 'done', title: 'Thanks!', message: 'We will be in touch.' });
    expect(old).toEqual({ title: 'Thanks!', message: 'We will be in touch.', body_html: null, button: null });
    // never the definition's own reference to a page
    expect(endingView(state, null).page).toBeUndefined();
  });

  it('keeps the rendered ending (title, rich text, button: no answer) under one key, with its path and the time', () => {
    const view = endingView(state, safeEnding(rendered(), sanitizeEndingHtml));
    const storage = fakeStorage();
    expect(storeResult(view, view.page!, storage, NOW)).toBe(true);
    expect([...storage.data.keys()]).toEqual([RESULT_KEY]);
    expect(JSON.parse(storage.data.get(RESULT_KEY)!)).toEqual({ v: 1, path: '/thank-you', at: NOW, title: 'Thanks, Ada', body_html: sanitizeEndingHtml(BODY), button: { label: 'See our work', url: '/work' } });
    expect(hasStoredResult(storage)).toBe(true);
  });

  it('an ending without rich text keeps its plain message instead', () => {
    const storage = fakeStorage();
    storeResult({ title: 'T', message: 'Plain', body_html: null, button: null }, { path: '/thank-you/', title: '' }, storage, NOW);
    expect(JSON.parse(storage.data.get(RESULT_KEY)!)).toEqual({ v: 1, path: '/thank-you', at: NOW, title: 'T', message: 'Plain', body_html: null, button: null });
  });

  it('storage that throws, no storage, a bad path or an entry that is too long: not kept, so the ending is shown in place', () => {
    const view = endingView(state, safeEnding(rendered(), sanitizeEndingHtml));
    expect(storeResult(view, view.page!, throwing, NOW)).toBe(false);
    expect(storeResult(view, view.page!, null, NOW)).toBe(false);
    expect(storeResult(view, { path: '//evil.example', title: '' }, fakeStorage(), NOW)).toBe(false);
    expect(storeResult({ ...view, body_html: 'x'.repeat(300_000) }, view.page!, fakeStorage(), NOW)).toBe(false);
    expect(hasStoredResult(throwing)).toBe(false);
    expect(hasStoredResult(null)).toBe(false);
    // in place: the ending as in step 1, then a link to the page
    expect(endingInnerHtml(view)).toBe(
      `<h2 data-lw-ending-title>Thanks, Ada</h2><div class="lw-ending__body" data-lw-ending-body>${sanitizeEndingHtml(BODY)}</div>` +
        '<p class="lw-ending__actions"><a class="button button--primary" data-lw-ending-button href="/work">See our work</a></p>' +
        '<p class="lw-ending__continue"><a data-lw-ending-continue href="/thank-you">Continue to Thank you</a></p>'
    );
  });
});

describe('the ending shown in place', () => {
  it('links to the page: "Continue to <title>", or "Continue" without a title, escaped', () => {
    expect(endingInnerHtml({ title: 'T', message: 'M', page: { path: '/a?b=1&c=2', title: 'Fish & <chips>' } })).toBe(
      '<h2 data-lw-ending-title>T</h2><p data-lw-ending-message>M</p><p class="lw-ending__continue"><a data-lw-ending-continue href="/a?b=1&amp;c=2">Continue to Fish &amp; &lt;chips&gt;</a></p>'
    );
    expect(endingInnerHtml({ title: 'T', message: 'M', page: { path: '/a', title: '' } })).toContain('<a data-lw-ending-continue href="/a">Continue</a>');
  });

  it('a page that may not be followed, or none: exactly as in step 1', () => {
    const plain = endingInnerHtml({ title: 'T', message: 'M' });
    for (const path of HOSTILE_PATHS) expect(endingInnerHtml({ title: 'T', message: 'M', page: { path, title: 'T' } }), String(path)).toBe(plain);
    expect(endingInnerHtml({ title: 'T', message: 'M', page: null })).toBe(plain);
  });
});

describe('without JavaScript', () => {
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
  async function roundTrip(ending: unknown) {
    const r = await handleNativeSubmit(fakeClient(ending), 'quote', new URLSearchParams([['email', 'ada@example.com'], ['_lw_state', '{}']]), { secret: SECRET, get, url: 'http://site.test/api/forms/quote', endingHtml: sanitizeEndingHtml });
    const flash = await readFlash(SECRET, 'quote', jar(r));
    return { r, flash, html: flash ? formHtml(form, { flash }) : '' };
  }

  it('the ending is shown in place, on the form’s page, followed by a link to the page', async () => {
    const { r, flash, html } = await roundTrip(rendered());
    // the form's own page, never the destination: nothing is carried to a page the server would have to render
    expect(r.location).toBe('/forms/quote#lw-quote-ending');
    expect(flash!.ending!.page).toEqual({ path: '/thank-you', title: 'Thank you' });
    expect(html).toContain('<h2 data-lw-ending-title>Thanks, Ada</h2>');
    expect(html).toMatch(/data-lw-ending-button href="\/work">See our work<\/a><\/p><p class="lw-ending__continue"><a data-lw-ending-continue href="\/thank-you">Continue to Thank you<\/a><\/p><\/div>$/);
  });

  it('a bad path, a null page or an older API: no link', async () => {
    for (const page of [{ path: '//evil.example', title: 'T' }, { path: 'https://evil.example/', title: 'T' }, null]) {
      const { flash, html } = await roundTrip(rendered({ page }));
      expect(flash!.ending!.page).toBeUndefined();
      expect(html).not.toMatch(/lw-ending__continue|evil\.example/);
    }
    const { flash, html } = await roundTrip({ id: 'done', title: 'Thanks!', message: 'We will be in touch.', redirect_url: null });
    expect(flash).toEqual({ ending: { title: 'Thanks!', message: 'We will be in touch.' } });
    expect(html).not.toContain('lw-ending__continue');
  });

  it('a redirect still wins over a page', async () => {
    const { r, flash } = await roundTrip(rendered({ redirect_url: 'https://example.com/thanks' }));
    expect(r.location).toBe('https://example.com/thanks');
    expect(flash).toBeNull();
  });
});

describe('the page reads what is waiting', () => {
  it('removes it from storage first, then returns it for this page', () => {
    const storage = fakeStorage(entry());
    const result = takeResult('/thank-you/', storage, NOW);
    expect(storage.log).toEqual(['get', 'remove']);
    expect(storage.data.size).toBe(0);
    expect(result).toEqual({ title: 'Thanks, Ada', message: '', body_html: BODY, button: { label: 'See our work', url: '/work' } });
    // a reload shows the page without it
    expect(takeResult('/thank-you/', storage, NOW)).toBeNull();
  });

  it('matches with or without a trailing slash, and with a query on the page', () => {
    expect(takeResult('/thank-you', fakeStorage(entry({ path: '/thank-you/' })), NOW)).not.toBeNull();
    expect(takeResult('/fr/merci/', fakeStorage(entry({ path: '/fr/merci' })), NOW)).not.toBeNull();
  });

  it('an entry for another page, an old one or one from the future is removed and not shown', () => {
    const cases: Array<[string, string, string]> = [
      ['another page', entry(), '/contact'],
      ['another locale', entry({ path: '/fr/thank-you' }), '/thank-you'],
      ['11 minutes old', entry({ at: NOW - 11 * 60 * 1000 }), '/thank-you'],
      ['just too old', entry({ at: NOW - RESULT_MAX_AGE - 1 }), '/thank-you'],
      ['from the future', entry({ at: NOW + 60_000 }), '/thank-you'],
      ['no time', entry({ at: undefined }), '/thank-you'],
      ['a time that is not a number', entry({ at: '1800000000000' }), '/thank-you'],
      ['a path that may not be followed', entry({ path: '//evil.example' }), '//evil.example'],
      ['another version', entry({ v: 2 }), '/thank-you'],
      ['a title that is not text', entry({ title: { toString: 'x' } }), '/thank-you'],
      ['not JSON', '{"v":1,', '/thank-you'],
      ['JSON that is not an object', '[1,2]', '/thank-you'],
      ['a string', '"hello"', '/thank-you'],
      ['empty', '', '/thank-you'],
      ['5 MB', 'x'.repeat(5 * 1024 * 1024), '/thank-you'],
      ['5 MB of body', entry({ body_html: `<p>${'x'.repeat(5 * 1024 * 1024)}</p>` }), '/thank-you'],
    ];
    for (const [name, raw, path] of cases) {
      const storage = fakeStorage(raw);
      expect(takeResult(path, storage, NOW), name).toBeNull();
      expect(storage.data.size, name).toBe(0);
    }
    expect(takeResult('/thank-you', fakeStorage(entry({ at: NOW - RESULT_MAX_AGE })), NOW)).not.toBeNull();
  });

  it('a tampered entry: a script in the body and a javascript: button never reach the page', () => {
    const storage = fakeStorage(
      entry({
        title: '<img src=x onerror=alert(1)>',
        body_html: '<p onclick="x()">Hello<script>alert(1)</script><img src=x onerror=alert(2)></p><a href="javascript:alert(3)">one</a><a href="//evil.example">two</a><iframe src="https://evil.example"></iframe>',
        button: { label: 'Go', url: 'javascript:alert(4)' },
      })
    );
    const result = takeResult('/thank-you', storage, NOW)!;
    expect(result.body_html).toBe('<p>Hello</p>onetwo');
    expect(result.button).toBeNull();
    const html = resultPanelHtml(result);
    expect(html).not.toMatch(/<script|<img|<iframe|onclick|onerror=alert\(2\)|javascript:|evil\.example|data-lw-ending-button/);
    expect(html).toContain('<h2 class="lw-result__title" id="lw-result-title">&lt;img src=x onerror=alert(1)&gt;</h2>');
    // a button that only looks safe when read loosely
    for (const url of ['//evil.example', '/\\evil.example', 'data:text/html,x', 'mailto:a@example.com']) {
      expect(takeResult('/thank-you', fakeStorage(entry({ button: { label: 'Go', url } })), NOW)!.button, url).toBeNull();
    }
  });

  it('storage that throws: nothing is shown', () => {
    expect(takeResult('/thank-you', throwing, NOW)).toBeNull();
    expect(takeResult('/thank-you', null, NOW)).toBeNull();
  });

  it('a plain message is shown when there is no rich text, escaped', () => {
    const result = takeResult('/thank-you', fakeStorage(entry({ body_html: null, message: 'We <b>will</b> reply.' })), NOW)!;
    expect(result).toEqual({ title: 'Thanks, Ada', message: 'We <b>will</b> reply.', body_html: '', button: { label: 'See our work', url: '/work' } });
    expect(resultPanelHtml(result)).toContain('<p class="lw-result__message">We &lt;b&gt;will&lt;/b&gt; reply.</p>');
  });
});

describe('a client-side navigation', () => {
  it('takes a shown result off the page (a framework may keep the same <main> for the next page)', () => {
    const removed: string[] = [];
    const doc = { querySelectorAll: (sel: string) => (sel === '[data-lw-result]' ? [{ remove: () => removed.push('panel') }] : []) } as unknown as Document;
    clearFormResult(doc);
    expect(removed).toEqual(['panel']);
    // no document (the server): nothing to do
    expect(() => clearFormResult(undefined)).not.toThrow();
  });
});

describe('the result panel', () => {
  it('is a status region that can take focus: title as h2, rich text, button, Dismiss', () => {
    expect(resultPanelHtml({ title: 'Thanks, Ada', message: '', body_html: BODY, button: { label: 'See <our> work', url: 'https://example.com/w?a=1&b=2' } })).toBe(
      '<section class="lw-result" data-lw-result role="status" tabindex="-1" aria-labelledby="lw-result-title">' +
        '<h2 class="lw-result__title" id="lw-result-title">Thanks, Ada</h2>' +
        `<div class="lw-result__body" data-lw-ending-body>${BODY}</div>` +
        '<p class="lw-result__actions"><a class="button button--primary" data-lw-ending-button href="https://example.com/w?a=1&amp;b=2" rel="noopener noreferrer">See &lt;our&gt; work</a>' +
        '<button type="button" class="lw-result__dismiss" data-lw-result-dismiss>Dismiss</button></p>' +
        '</section>'
    );
    // the body's headings (h3, h4) sit under the panel's h2
    expect(resultPanelHtml({ title: 'T', message: '', body_html: BODY, button: null })).toMatch(/<h2[^>]*>T<\/h2>.*<h3>Next<\/h3>/);
  });

  /** A stand-in for the page: <main> with what `showFormResult` touches. */
  function fakePage(pathname: string) {
    const calls: string[] = [];
    let click: (() => void) | undefined;
    const panel = {
      focus: () => calls.push('focus'),
      remove: () => calls.push('remove'),
      querySelector: () => ({ addEventListener: (_: string, fn: () => void) => (click = fn) }),
    };
    let html = '';
    const main = {
      insertAdjacentHTML: (where: string, h: string) => {
        calls.push(`insert:${where}`);
        html = h;
      },
      querySelector: () => (html ? panel : null),
    };
    const doc = { location: { pathname }, querySelector: (sel: string) => (sel === 'main' ? main : null), body: null } as unknown as ResultDocument;
    return { doc, calls, html: () => html, dismiss: () => click?.() };
  }

  it('is put first in the main content and focused, after the entry has left storage; Dismiss removes it', () => {
    const storage = fakeStorage(entry());
    const page = fakePage('/thank-you');
    const original = main_insert_guard(storage, page);
    expect(showFormResult(page.doc, storage, NOW)).toBe(true);
    expect(original.emptyAtInsert).toBe(true);
    expect(page.calls).toEqual(['insert:afterbegin', 'focus']);
    expect(page.html()).toContain('role="status"');
    page.dismiss();
    expect(page.calls).toEqual(['insert:afterbegin', 'focus', 'remove']);
  });

  /** Records whether storage was already empty when the panel was inserted. */
  function main_insert_guard(storage: ReturnType<typeof fakeStorage>, page: ReturnType<typeof fakePage>) {
    const seen = { emptyAtInsert: false };
    const main = page.doc.querySelector('main') as unknown as { insertAdjacentHTML: (w: string, h: string) => void };
    const insert = main.insertAdjacentHTML;
    main.insertAdjacentHTML = (w, h) => {
      seen.emptyAtInsert = storage.data.size === 0;
      insert(w, h);
    };
    return seen;
  }

  it('another page shows nothing, and the entry is gone', () => {
    const storage = fakeStorage(entry());
    const page = fakePage('/contact');
    expect(showFormResult(page.doc, storage, NOW)).toBe(false);
    expect(page.calls).toEqual([]);
    expect(storage.data.size).toBe(0);
  });

  it('a page with nothing waiting does not load the reader at all', async () => {
    const load = vi.fn(async () => ({ showFormResult: () => true }));
    // no sessionStorage in this environment: nothing is waiting
    mountFormResult(load);
    expect(load).not.toHaveBeenCalled();
    const store = fakeStorage(entry());
    vi.stubGlobal('sessionStorage', store);
    try {
      mountFormResult(load);
      expect(load).toHaveBeenCalledTimes(1);
      // a reader that fails to load is swallowed
      mountFormResult(async () => Promise.reject(new Error('offline')));
      await Promise.resolve();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the stylesheet', () => {
  const css = readFileSync(fileURLToPath(new URL('../../src/styles/globals.css', import.meta.url)), 'utf8');
  const rule = (selector: string) => {
    const at = css.indexOf(selector);
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
  };

  // `.lw-form { display: grid }` wins over the hidden attribute: without this rule the form stays on the page
  // above its ending (seen in a browser; nothing that reads markup alone can catch it)
  it('hides the form once its ending shows', () => {
    expect(rule('.lw-form[hidden]')).toMatch(/display:\s*none/);
    expect(css.indexOf('.lw-form[hidden]')).toBeGreaterThan(css.indexOf('.lw-form {'));
  });

  it('does not dress a link without an address as a link', () => {
    for (const body of ['.lw-result__body', '.lw-ending__body']) {
      expect(rule(`${body} a:not([href])`)).toMatch(/text-decoration:\s*none/);
      expect(css).not.toContain(`${body} a {`);
    }
  });
});
