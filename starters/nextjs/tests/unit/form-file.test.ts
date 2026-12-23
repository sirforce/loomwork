/**
 * File fields: the site cannot take files, so a file field is a label and a note. A required one can never be
 * answered here, so the form says so (at the field and in the alert) instead of stopping without a word; an optional
 * one never blocks. With and without JavaScript, and when the API reports an error for a field with no control.
 */
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import { alertMessage, FILE_BLOCKED, FILE_DEMO_BLOCKED, FILE_DEMO_NOTE, FILE_NOTE, goNext, initialState, loadForm, setAnswer, submission, withServerErrors, type FormsClient, type SiteForm } from '../../src/lib/loomwork/forms';
import { formHtml } from '../../src/lib/loomwork/form-html';
import { handleNativeSubmit, readFlash, type NativeResult } from '../../src/lib/loomwork/form-native';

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
const site = (required: boolean): SiteForm => ({ key: 'apply', name: 'Apply', definition: def(required), settings: {}, started_token: null, legacy: false });

function fakeClient(form: SiteForm, submit?: (key: string, body: unknown) => Promise<unknown>) {
  const forms = {
    getOrNull: vi.fn(async () => ({ key: form.key, name: form.name, definition: form.definition, settings: form.settings, started_token: 'st' })),
    submit: vi.fn(submit ?? (async () => ({ received: true, ending: null }))),
    event: vi.fn(async () => undefined),
  };
  return { forms } as unknown as FormsClient & { forms: { submit: ReturnType<typeof vi.fn> } };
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
const post = (form: SiteForm, fields: Array<[string, string]>, client = fakeClient(form)) =>
  handleNativeSubmit(client, form.key, new URLSearchParams(fields), { secret: SECRET, get: headers, url: 'http://site.test/api/forms/apply' });
const rejects = (errors: Record<string, string[]>) => async () => Promise.reject(Object.assign(new Error('invalid'), { status: 422, code: 'VALIDATION_ERROR', body: { details: { errors } } }));

describe('a file field in the markup', () => {
  it('optional: the plain note, no required mark, no error', () => {
    const html = formHtml(site(false));
    expect(html).toContain(`<p class="lw-label" id="lw-apply-resume" tabindex="-1">Resume</p><p class="lw-note" id="lw-apply-resume-note">${FILE_NOTE}</p>`);
    expect(html).toContain('<p class="lw-error" id="lw-apply-resume-error" hidden></p>');
    expect(html).not.toContain('cannot take files');
  });

  it('required: the same required mark as other fields, and a note that the form cannot be sent here', () => {
    const html = formHtml(site(true), { fileNote: 'File uploads are not available on this site.' });
    expect(html).toContain('Resume<span class="lw-required" aria-hidden="true"> *</span></p>');
    expect(html).toContain(`<p class="lw-note" id="lw-apply-resume-note">${FILE_BLOCKED}</p>`);
    expect(html).not.toContain(FILE_NOTE);
  });

  it('after a refused submit: the message in the alert and as the error at the field', () => {
    const html = formHtml(site(true), { flash: { errors: { resume: FILE_BLOCKED }, message: FILE_BLOCKED } });
    expect(html).toContain(`data-lw-alert>${FILE_BLOCKED}</div>`);
    expect(html).toContain(`<p class="lw-note" id="lw-apply-resume-note" hidden>${FILE_BLOCKED}</p><p class="lw-error" id="lw-apply-resume-error">${FILE_BLOCKED}</p>`);
  });

  it('lists only errors that have a control to link to', () => {
    const html = formHtml(site(true), { flash: { errors: { email: 'Please enter a valid email address', resume: FILE_BLOCKED, ref: 'Too long' }, message: 'x' } });
    expect(html).toContain('<a href="#lw-apply-email">Email: Please enter a valid email address</a>');
    expect(html).not.toContain('href="#lw-apply-resume"');
    expect(html).not.toContain('href="#lw-apply-ref"');
  });
});

describe('the state machine', () => {
  it('a required file field blocks Send with a message that says why', () => {
    const s = setAnswer(initialState(def(true)), 'email', 'ada@example.com');
    const r = goNext(s);
    expect(r.done).toBe(false);
    expect(r.state.errors).toEqual({ resume: FILE_BLOCKED });
    expect(alertMessage(def(true), r.state.errors)).toBe(FILE_BLOCKED);
  });

  it('an optional file field never blocks', () => {
    const r = goNext(setAnswer(initialState(def(false)), 'email', 'ada@example.com'));
    expect(r.done).toBe(true);
    expect(r.state.errors).toEqual({});
  });

  it('the alert: nothing extra for fields with a control, every error without one in words', () => {
    const d = def(true);
    expect(alertMessage(d, { email: 'This field is required' })).toBe('');
    expect(alertMessage(d, { email: 'This field is required' }, 'Please correct the highlighted answers.')).toBe('Please correct the highlighted answers.');
    expect(alertMessage(d, { email: 'This field is required', resume: FILE_BLOCKED }, 'Please correct the highlighted answers.')).toBe(`Please correct the highlighted answers. ${FILE_BLOCKED}`);
    expect(alertMessage(d, { resume: FILE_BLOCKED }, 'Please correct the highlighted answers.')).toBe(FILE_BLOCKED);
    expect(alertMessage(d, { ref: 'Too long', gone: 'Not a field' }, 'Please correct the highlighted answers.')).toBe('ref: Too long. gone: Not a field.');
    expect(alertMessage(d, {}, 'Could not send.')).toBe('Could not send.');
  });

  it('an API error for a file field becomes the same message', () => {
    const s = withServerErrors(setAnswer(initialState(def(true)), 'email', 'ada@example.com'), { resume: 'This field is required' });
    expect(s.errors).toEqual({ resume: FILE_BLOCKED });
  });
});

describe('without JavaScript', () => {
  it('a required file field: back to the alert with the message, and nothing is sent', async () => {
    const form = site(true);
    const client = fakeClient(form);
    const r = await post(form, [['email', 'ada@example.com']], client);
    expect(r.location).toBe('/forms/apply#lw-apply-alert');
    expect(client.forms.submit).not.toHaveBeenCalled();
    const flash = await readFlash(SECRET, 'apply', jar(r));
    expect(flash!.errors).toEqual({ resume: FILE_BLOCKED });
    expect(flash!.message).toBe(FILE_BLOCKED);
    expect(flash!.answers!.email).toBe('ada@example.com');
    expect(formHtml(form, { flash })).toContain(`data-lw-alert>${FILE_BLOCKED}</div>`);
  });

  it('with another error too: both are said', async () => {
    const form = site(true);
    const flash = await readFlash(SECRET, 'apply', jar(await post(form, [['email', '']])));
    expect(flash!.message).toBe(`Please correct the highlighted answers. ${FILE_BLOCKED}`);
    expect(Object.keys(flash!.errors!).sort()).toEqual(['email', 'resume']);
  });

  it('an optional file field: the form is sent without it', async () => {
    const form = site(false);
    const client = fakeClient(form);
    const r = await post(form, [['email', 'ada@example.com']], client);
    expect(client.forms.submit).toHaveBeenCalledWith('apply', expect.objectContaining({ answers: { email: 'ada@example.com' } }));
    expect(r.location).toBe('/forms/apply#lw-apply-ending');
  });

  it('an API error for a field with no control is shown in the alert', async () => {
    const form = site(false);
    const r = await post(form, [['email', 'ada@example.com']], fakeClient(form, rejects({ ref: ['Too long'], resume: ['This field is required'] })));
    expect(r.location).toBe('/forms/apply#lw-apply-alert');
    const flash = await readFlash(SECRET, 'apply', jar(r));
    expect(flash!.message).toBe(`${FILE_BLOCKED} ref: Too long.`);
    expect(formHtml(form, { flash })).toContain(`data-lw-alert>${FILE_BLOCKED} ref: Too long.</div>`);
  });
});

// LOOMWORK_DEMO_FILES=true (or LOOMWORK_FORM_FILES=demo): the site's forms client carries `files: 'demo'`, and so does every form it loads.
describe('demonstration mode (LOOMWORK_DEMO_FILES=true)', () => {
  const demo = (required: boolean): SiteForm => ({ ...site(required), files: 'demo' });
  const withAccept = (form: SiteForm): SiteForm => ({ ...form, definition: { ...form.definition, fields: form.definition.fields.map((f) => (f.type === 'file' ? { ...f, accept: ['application/pdf', 'image/png'] } : f)) } });
  const demoClient = (form: SiteForm, submit?: (key: string, body: unknown) => Promise<unknown>) => Object.assign(fakeClient(form, submit), { files: 'demo' as const });

  it('is off unless the forms client says so, and then every loaded form carries it', async () => {
    expect((await loadForm(fakeClient(site(false)), 'apply'))!.files).toBeUndefined();
    expect((await loadForm(demoClient(site(false)), 'apply'))!.files).toBe('demo');
    expect(formHtml(site(false))).not.toContain('type="file"');
  });

  it('renders a real file picker with the note, and nothing that could send the file', () => {
    const html = formHtml(withAccept(demo(false)));
    expect(html).toContain(`<label class="lw-label" for="lw-apply-resume">Resume</label><input type="file" id="lw-apply-resume" class="lw-file" data-lw-file="resume" accept="application/pdf,image/png" aria-describedby="lw-apply-resume-note lw-apply-resume-error"><p class="lw-note" id="lw-apply-resume-note">${FILE_DEMO_NOTE}</p>`);
    const input = /<input type="file"[^>]*>/.exec(html)![0];
    // no name: a control without one is never part of what a form posts; and the script only reads data-lw-input
    expect(input).not.toMatch(/\sname=/);
    expect(input).not.toContain('data-lw-input');
    expect(html).not.toMatch(/enctype|multipart/);
    expect(html).not.toContain(FILE_NOTE);
    expect(formHtml(demo(false))).not.toContain('accept=');
  });

  it('an optional file field never blocks and nothing is sent for it, with or without JavaScript', async () => {
    const form = demo(false);
    const s = setAnswer(initialState(form.definition, {}, 'demo'), 'email', 'ada@example.com');
    const r = goNext(s);
    expect(r.done).toBe(true);
    expect(submission(r.state, {}).answers).toEqual({ email: 'ada@example.com' });
    const client = demoClient(form);
    // even a post that names the field (a hand-made request) is not read or passed on
    const res = await post(form, [['email', 'ada@example.com'], ['resume', 'cv.pdf']], client);
    expect(client.forms.submit).toHaveBeenCalledWith('apply', expect.objectContaining({ answers: { email: 'ada@example.com' } }));
    expect(res.location).toBe('/forms/apply#lw-apply-ending');
  });

  it('a required file field: the mark, the picker, and a note that the form cannot be sent', () => {
    const html = formHtml(demo(true));
    expect(html).toContain('<label class="lw-label" for="lw-apply-resume">Resume<span class="lw-required" aria-hidden="true"> *</span></label><input type="file"');
    expect(html).toContain(`<p class="lw-note" id="lw-apply-resume-note">${FILE_DEMO_NOTE} ${FILE_DEMO_BLOCKED}</p>`);
  });

  it('a required file field still blocks, in words that fit the picker', async () => {
    const form = demo(true);
    const r = goNext(setAnswer(initialState(form.definition, {}, 'demo'), 'email', 'ada@example.com'));
    expect(r.done).toBe(false);
    expect(r.state.errors).toEqual({ resume: FILE_DEMO_BLOCKED });
    expect(alertMessage(form.definition, r.state.errors)).toBe(FILE_DEMO_BLOCKED);
    expect(withServerErrors(r.state, { resume: 'This field is required' }).errors).toEqual({ resume: FILE_DEMO_BLOCKED });
    const client = demoClient(form);
    const res = await post(form, [['email', 'ada@example.com']], client);
    expect(client.forms.submit).not.toHaveBeenCalled();
    const flash = await readFlash(SECRET, 'apply', jar(res));
    expect(flash!.message).toBe(FILE_DEMO_BLOCKED);
    const html = formHtml(form, { flash });
    expect(html).toContain(`data-lw-alert>${FILE_DEMO_BLOCKED}</div>`);
    expect(html).toContain(`<p class="lw-error" id="lw-apply-resume-error">${FILE_DEMO_BLOCKED}</p>`);
  });
});
