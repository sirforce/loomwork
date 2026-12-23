/**
 * File fields: the site cannot take files, so a file field is a label and a note. A required one can never be
 * answered here, so the form says so (at the field and in the message above the form) instead of failing at the
 * API; an optional one never blocks. With and without JavaScript, and when the API reports an error for a field
 * with no control.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import LoomworkForm from '../app/components/LoomworkForm.vue';
import { advance, alertMessage, answer, demoFilesOn, FILE_BLOCKED, FILE_DEMO_BLOCKED, FILE_DEMO_NOTE, fileNote, initialState, submission, toFormPayload, touchField, withServerErrors, type FormPayload, type FormsApi } from '../shared/loomwork/forms';
import { handleNativeSubmit, readFlash, type NativeResult } from '../shared/loomwork/form-native';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const render = async (component: any, props: Record<string, unknown>) => (await renderToString(createSSRApp({ render: () => h(component, props) }))).replace(/<!--[\s\S]*?-->/g, '');

const SECRET = 'test-secret';
const def = (required: boolean): FormDefinition => ({
  version: 1,
  layout: 'single',
  fields: [
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'resume', type: 'file', label: 'Resume', required },
    { key: 'ref', type: 'hidden', source: 'query' },
  ],
  endings: [{ id: 'done', title: 'Thanks!', message: 'We will be in touch.' }],
});
const site = (required: boolean): FormPayload => ({ key: 'apply', name: 'Apply', definition: def(required), settings: { turnstile: false, closed: false } });
const count = (html: string, text: string) => html.split(text).length - 1;

function fakeApi(submit?: (key: string, body: unknown) => Promise<unknown>) {
  return { submit: vi.fn(submit ?? (async () => ({ received: true, ending: null }))) } as unknown as FormsApi & { submit: ReturnType<typeof vi.fn> };
}
const headers = (k: string) => ({ host: 'site.test', origin: 'http://site.test', 'sec-fetch-site': 'same-origin' })[k.toLowerCase()] ?? null;
function jar(r: NativeResult) {
  const out: Record<string, string> = {};
  for (const c of r.cookies) {
    const [pair] = c.split(';');
    const [k, ...v] = pair!.split('=');
    if (!/Max-Age=0/.test(c)) out[k!] = v.join('=');
  }
  return (name: string) => out[name];
}
const post = (form: FormPayload, fields: Array<[string, string]>, api = fakeApi()) =>
  handleNativeSubmit(api, form.key, new URLSearchParams([...fields, ['_lw_return', '/forms/apply']]), { secret: SECRET, get: headers, url: 'http://site.test/api/forms/apply/submit', loadForm: async (k) => (k === form.key ? form : null) });
const rejects = (errors: Record<string, string[]>) => async () => Promise.reject(Object.assign(new Error('invalid'), { status: 422, code: 'VALIDATION_ERROR', body: { details: { errors } } }));

describe('a file field in the markup', () => {
  it('optional: the plain note, no required mark', async () => {
    const html = await render(LoomworkForm, { form: site(false) });
    expect(html).toMatch(/<p id="lwf-apply-resume" class="form-help"[^>]*>File uploads aren/);
    expect(html).not.toMatch(/Resume\s*<span class="required"/);
    expect(html).not.toContain('cannot take files');
  });

  it('required: the same required mark as other fields, and a note that the form cannot be sent here', async () => {
    const html = await render(LoomworkForm, { form: site(true) });
    expect(html).toMatch(/Email\s*<span class="required" aria-hidden="true">/);
    expect(html).toMatch(/Resume\s*<span class="required" aria-hidden="true">/);
    expect(html).toMatch(new RegExp(`<p id="lwf-apply-resume" class="form-help"[^>]*>${FILE_BLOCKED}</p>`));
    expect(html).not.toContain('File uploads aren');
    expect(fileNote(def(true).fields[1]!)).toBe(FILE_BLOCKED);
  });

  it('after a refused submit: the message above the form, and the note becomes the error at the field', async () => {
    const html = await render(LoomworkForm, { form: { ...site(true), native: { returnTo: '/forms/apply', flash: { errors: { resume: FILE_BLOCKED }, message: FILE_BLOCKED } } } });
    expect(html).toMatch(new RegExp(`<p class="form-message" role="alert"[^>]*>${FILE_BLOCKED}</p>`));
    expect(html).toMatch(new RegExp(`<p id="lwf-apply-resume" class="form-error"[^>]*>${FILE_BLOCKED}</p>`));
    expect(count(html, FILE_BLOCKED)).toBe(2);
  });
});

describe('the state machine', () => {
  it('a required file field blocks Send with a message that says why', () => {
    const d = def(true);
    const r = advance(d, answer(initialState(d), 'email', 'ada@example.com'));
    expect(r.type).toBe('invalid');
    expect(r.state.errors).toEqual({ resume: FILE_BLOCKED });
    expect(r.type === 'invalid' && r.focus).toBe('resume');
    expect(alertMessage(d, r.state.errors)).toBe(FILE_BLOCKED);
    // leaving another field does not bring it up before Send
    expect(touchField(d, answer(initialState(d), 'email', 'ada@example.com'), 'email').errors).toEqual({});
  });

  it('an optional file field never blocks, and is never sent', () => {
    const d = def(false);
    const r = advance(d, answer(initialState(d), 'email', 'ada@example.com'));
    expect(r.type).toBe('submit');
    expect(submission(d, r.state, {}).answers).toEqual({ email: 'ada@example.com' });
  });

  it('the message: nothing extra for fields with a control, every error without one in words', () => {
    const d = def(true);
    const lead = 'Please check the highlighted fields.';
    expect(alertMessage(d, { email: 'This field is required' })).toBe('');
    expect(alertMessage(d, { email: 'This field is required' }, lead)).toBe(lead);
    expect(alertMessage(d, { email: 'This field is required', resume: FILE_BLOCKED }, lead)).toBe(`${lead} ${FILE_BLOCKED}`);
    expect(alertMessage(d, { resume: FILE_BLOCKED }, lead)).toBe(FILE_BLOCKED);
    expect(alertMessage(d, { ref: 'Too long', gone: 'Not a field' }, lead)).toBe('ref: Too long. gone: Not a field.');
    expect(alertMessage(d, {}, 'Could not send.')).toBe('Could not send.');
  });

  it('an API error for a file field becomes the same message', () => {
    const d = def(true);
    const moved = withServerErrors(d, answer(initialState(d), 'email', 'ada@example.com'), { resume: 'This field is required' });
    expect(moved.state.errors).toEqual({ resume: FILE_BLOCKED });
  });
});

describe('without JavaScript', () => {
  it('a required file field: back with the message, and nothing is sent', async () => {
    const form = site(true);
    const api = fakeApi();
    const r = await post(form, [['email', 'ada@example.com']], api);
    expect(r.location).toBe('/forms/apply#lwf-apply');
    expect(api.submit).not.toHaveBeenCalled();
    const flash = await readFlash(SECRET, 'apply', jar(r));
    expect(flash!.errors).toEqual({ resume: FILE_BLOCKED });
    expect(flash!.message).toBe(FILE_BLOCKED);
    expect(flash!.answers!.email).toBe('ada@example.com');
  });

  it('with another error too: both are said', async () => {
    const flash = await readFlash(SECRET, 'apply', jar(await post(site(true), [['email', '']])));
    expect(flash!.message).toBe(`Please check the highlighted fields. ${FILE_BLOCKED}`);
    expect(Object.keys(flash!.errors!).sort()).toEqual(['email', 'resume']);
  });

  it('an optional file field: the form is sent without it', async () => {
    const api = fakeApi();
    const r = await post(site(false), [['email', 'ada@example.com']], api);
    expect(api.submit).toHaveBeenCalledWith('apply', expect.objectContaining({ answers: { email: 'ada@example.com' } }));
    expect((await readFlash(SECRET, 'apply', jar(r)))!.ending).toBeTruthy();
  });

  it('an API error for a field with no control is shown in the message', async () => {
    const r = await post(site(false), [['email', 'ada@example.com']], fakeApi(rejects({ ref: ['Too long'], resume: ['This field is required'] })));
    const flash = await readFlash(SECRET, 'apply', jar(r));
    expect(flash!.message).toBe(`${FILE_BLOCKED} ref: Too long.`);
  });
});

// LOOMWORK_DEMO_FILES=true (or LOOMWORK_FORM_FILES=demo): the site's server marks every form it loads with `files: 'demo'`.
describe('demonstration mode (LOOMWORK_DEMO_FILES=true)', () => {
  const demo = (required: boolean): FormPayload => ({ ...site(required), files: 'demo' });
  const withAccept = (form: FormPayload): FormPayload => ({ ...form, definition: { ...form.definition, fields: form.definition.fields.map((f) => (f.type === 'file' ? { ...f, accept: ['application/pdf', 'image/png'] } : f)) } });
  const fromApi = { key: 'apply', name: 'Apply', definition: def(false) };

  it('is off unless the switch is "true"', async () => {
    expect(demoFilesOn(undefined)).toBe(false);
    expect(demoFilesOn('')).toBe(false);
    expect(demoFilesOn('false')).toBe(false);
    expect(demoFilesOn(' TRUE ')).toBe(true);
    expect(toFormPayload(fromApi).files).toBeUndefined();
    expect(toFormPayload(fromApi, { files: 'demo' }).files).toBe('demo');
    expect(await render(LoomworkForm, { form: site(false) })).not.toContain('type="file"');
  });

  it('renders a real file picker with the note, and nothing that could send the file', async () => {
    const html = await render(LoomworkForm, { form: withAccept(demo(false)) });
    const input = /<input[^>]*type="file"[^>]*>/.exec(html)![0];
    expect(input).toContain('id="lwf-apply-resume"');
    expect(input).toContain('accept="application/pdf,image/png"');
    expect(input).toContain('aria-describedby="lwf-apply-resume-note"');
    // no name: a control without one is never part of what a form posts; and the component keeps no value for it
    expect(input).not.toMatch(/\sname=/);
    expect(html).not.toMatch(/enctype|multipart/);
    expect(html).toMatch(new RegExp(`<p id="lwf-apply-resume-note" class="form-help"[^>]*>${FILE_DEMO_NOTE}</p>`));
    expect(html).not.toContain('File uploads aren');
    expect(await render(LoomworkForm, { form: demo(false) })).not.toContain('accept=');
  });

  it('an optional file field never blocks and nothing is sent for it, with or without JavaScript', async () => {
    const form = demo(false);
    const d = form.definition;
    const r = advance(d, answer(initialState(d, {}, 'demo'), 'email', 'ada@example.com'));
    expect(r.type).toBe('submit');
    // even if something put a value in the state, it is not sent
    expect(submission(d, answer(r.state, 'resume', 'cv.pdf'), {}).answers).toEqual({ email: 'ada@example.com' });
    const api = fakeApi();
    // a hand-made post that names the field is not read or passed on
    const res = await post(form, [['email', 'ada@example.com'], ['resume', 'cv.pdf']], api);
    expect(api.submit).toHaveBeenCalledWith('apply', expect.objectContaining({ answers: { email: 'ada@example.com' } }));
    expect((await readFlash(SECRET, 'apply', jar(res)))!.ending).toBeTruthy();
  });

  it('a required file field: the mark, the picker, and a note that the form cannot be sent', async () => {
    const html = await render(LoomworkForm, { form: demo(true) });
    expect(html).toMatch(/Resume\s*<span class="required" aria-hidden="true">/);
    expect(html).toMatch(/<input[^>]*type="file"/);
    expect(html).toContain(`${FILE_DEMO_NOTE} ${FILE_DEMO_BLOCKED}</p>`);
    expect(fileNote(def(true).fields[1]!, 'demo')).toBe(`${FILE_DEMO_NOTE} ${FILE_DEMO_BLOCKED}`);
  });

  it('a required file field still blocks, in words that fit the picker', async () => {
    const form = demo(true);
    const d = form.definition;
    const r = advance(d, answer(initialState(d, {}, 'demo'), 'email', 'ada@example.com'));
    expect(r.type).toBe('invalid');
    expect(r.state.errors).toEqual({ resume: FILE_DEMO_BLOCKED });
    expect(alertMessage(d, r.state.errors)).toBe(FILE_DEMO_BLOCKED);
    expect(withServerErrors(d, r.state, { resume: 'This field is required' }).state.errors).toEqual({ resume: FILE_DEMO_BLOCKED });
    const api = fakeApi();
    const res = await post(form, [['email', 'ada@example.com']], api);
    expect(api.submit).not.toHaveBeenCalled();
    const flash = await readFlash(SECRET, 'apply', jar(res));
    expect(flash!.message).toBe(FILE_DEMO_BLOCKED);
    const html = await render(LoomworkForm, { form: { ...form, native: { returnTo: '/forms/apply', flash } } });
    expect(html).toMatch(new RegExp(`<p class="form-message" role="alert"[^>]*>${FILE_DEMO_BLOCKED.replace(/[()]/g, '\\$&')}</p>`));
    expect(html).toMatch(new RegExp(`<p id="lwf-apply-resume-note" class="form-error"[^>]*>${FILE_DEMO_BLOCKED.replace(/[()]/g, '\\$&')}</p>`));
  });
});
