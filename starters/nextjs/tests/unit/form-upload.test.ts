/**
 * File uploads in forms (spec 081). One switch decides what a file field does (`LOOMWORK_FORM_FILES`: upload, demo,
 * off). Where files are uploaded, the browser posts one file to the site's own route, which passes it on to the
 * forms API and answers the upload; that object is the field's answer. Without JavaScript the form posts multipart
 * and the handler uploads the file first. The upload's address is an answer: never a link, never fetched.
 */
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import {
  alertMessage,
  FILE_MAX_BYTES,
  FILE_RATE_LIMITED,
  FILE_TOO_LARGE,
  FILE_TYPE_REFUSED,
  FILE_UPLOAD_FAILED,
  fileAccepted,
  fileLabel,
  fileProblem,
  formatFileSize,
  formFilesMode,
  goNext,
  handleSubmit,
  hasControl,
  initialState,
  isFormUpload,
  loadForm,
  setAnswer,
  submission,
  type FormsClient,
  type FormUpload,
  type SiteForm,
} from '../../src/lib/loomwork/forms';
import { formHtml } from '../../src/lib/loomwork/form-html';
import { FILES_FIELD, handleNativeMultipart, handleNativeSubmit, isSameOrigin, NATIVE_TOO_LARGE, nativeState, readFiles, readFlash, signFiles, type NativeResult } from '../../src/lib/loomwork/form-native';
import { handleFileUpload, mapUploadError, nativeBodyMax, readBytesWithLimit, UPLOAD_BODY_MAX, type UploadFile } from '../../src/lib/loomwork/form-upload';

const SECRET = 'test-secret';

const definition: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name' },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'resume', type: 'file', label: 'Résumé', required: true, accept: ['application/pdf', 'image/png'] },
    { key: 'message', type: 'long_text', label: 'Message' },
  ],
  steps: [
    { id: 'who', title: 'About you', fields: ['name', 'email'] },
    { id: 'what', title: 'Your application', fields: ['resume', 'message'] },
  ],
  endings: [{ id: 'done', title: 'Thanks!', message: 'We will be in touch.' }],
};
const site = (files?: SiteForm['files']): SiteForm => ({ key: 'apply', name: 'Apply', definition, settings: {}, started_token: 'st', legacy: false, ...(files && { files }) });
const form = site('upload');

const UPLOAD: FormUpload = { id: 'up_1', name: 'resume.pdf', size: 348_160, type: 'application/pdf', url: 'https://files.example/forms/apply/up_1/resume.pdf' };

function fakeClient(f: SiteForm = form, submit?: (key: string, body: unknown) => Promise<unknown>) {
  const forms = {
    getOrNull: vi.fn(async () => ({ key: f.key, name: f.name, definition: f.definition, settings: f.settings, started_token: 'st-fresh' })),
    submit: vi.fn(submit ?? (async () => ({ received: true, ending: null }))),
    event: vi.fn(async () => undefined),
  };
  return Object.assign({ forms }, f.files && { files: f.files }) as unknown as FormsClient & { forms: { submit: ReturnType<typeof vi.fn> } };
}

const sameSite = (extra: Record<string, string> = {}) => {
  const h: Record<string, string> = { host: 'site.test', origin: 'http://site.test', 'sec-fetch-site': 'same-origin', ...extra };
  return (k: string) => h[k.toLowerCase()] ?? null;
};
const crossSite = sameSite({ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' });

/** An error as the client library reports one from the API: status, code, message and the API's answer as body. */
class UploadError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public body?: unknown
  ) {
    super(message);
  }
}

const pdf = (name = 'resume.pdf', size = 2048, type = 'application/pdf') => new File([new Uint8Array(size)], name, { type });

/** A multipart request as a browser builds it. */
function multipart(url: string, parts: Array<[string, string | File]>, headers: Record<string, string> = {}): Request {
  const body = new FormData();
  for (const [k, v] of parts) body.append(k, v);
  return new Request(url, { method: 'POST', body, headers });
}

const upload = (answer: FormUpload | Error = UPLOAD) => vi.fn<UploadFile>(async () => (answer instanceof Error ? Promise.reject(answer) : answer));
const route = (req: Request, o: { mode?: SiteForm['files']; get?: (k: string) => string | null; upload?: UploadFile; field?: string | null; key?: string } = {}) =>
  handleFileUpload(req, o.key ?? 'apply', o.field === undefined ? 'resume' : o.field, { mode: o.mode ?? 'upload', sameOrigin: isSameOrigin(o.get ?? sameSite()), upload: o.upload ?? upload() });
const fileRequest = (parts: Array<[string, string | File]> = [['file', pdf()]]) => multipart('http://site.test/api/forms/apply/files?field=resume', parts);

describe('the switch: LOOMWORK_FORM_FILES', () => {
  it('uploads by default, and is off by default on a demo site', () => {
    expect(formFilesMode({})).toBe('upload');
    expect(formFilesMode({ LOOMWORK_DEMO: 'true' })).toBe('off');
    expect(formFilesMode({ LOOMWORK_DEMO: 'true', LOOMWORK_FORM_FILES: 'upload' })).toBe('upload');
  });

  it('takes upload, demo or off, in any case; anything else is off', () => {
    expect(formFilesMode({ LOOMWORK_FORM_FILES: ' Upload ' })).toBe('upload');
    expect(formFilesMode({ LOOMWORK_FORM_FILES: 'demo' })).toBe('demo');
    expect(formFilesMode({ LOOMWORK_FORM_FILES: 'off' })).toBe('off');
    expect(formFilesMode({ LOOMWORK_FORM_FILES: 'yes' })).toBe('off');
    expect(formFilesMode({ LOOMWORK_FORM_FILES: 'true' })).toBe('off');
  });

  it('LOOMWORK_DEMO_FILES=true keeps meaning demo, whatever else is set', () => {
    expect(formFilesMode({ LOOMWORK_DEMO_FILES: 'true' })).toBe('demo');
    expect(formFilesMode({ LOOMWORK_DEMO_FILES: '1', LOOMWORK_FORM_FILES: 'upload' })).toBe('demo');
    expect(formFilesMode({ LOOMWORK_DEMO_FILES: 'true', LOOMWORK_FORM_FILES: 'off', LOOMWORK_DEMO: 'true' })).toBe('demo');
    expect(formFilesMode({ LOOMWORK_DEMO_FILES: 'false', LOOMWORK_FORM_FILES: 'upload' })).toBe('upload');
    expect(formFilesMode({ LOOMWORK_DEMO_FILES: '' })).toBe('upload');
  });

  it('the forms client carries the mode to every form it loads; off leaves the form as it was', async () => {
    expect((await loadForm(fakeClient(site('upload')), 'apply'))!.files).toBe('upload');
    expect((await loadForm(fakeClient(site('demo')), 'apply'))!.files).toBe('demo');
    expect('files' in (await loadForm(fakeClient(site('off')), 'apply'))!).toBe(false);
    expect('files' in (await loadForm(fakeClient(site()), 'apply'))!).toBe(false);
  });
});

describe('an upload, and the courtesy checks before one', () => {
  it('is five properties of the right kind', () => {
    expect(isFormUpload(UPLOAD)).toBe(true);
    for (const bad of [null, 'x', [], {}, { ...UPLOAD, id: '' }, { ...UPLOAD, size: '1' }, { ...UPLOAD, size: -1 }, { ...UPLOAD, size: Infinity }, { ...UPLOAD, name: 'x'.repeat(256) }, { ...UPLOAD, url: 5 }, { id: 'a' }]) {
      expect(isFormUpload(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('shows a name and a size, never an address', () => {
    expect(formatFileSize(812)).toBe('812 bytes');
    expect(formatFileSize(348_160)).toBe('340 KB');
    expect(formatFileSize(2_516_582)).toBe('2.4 MB');
    expect(fileLabel(UPLOAD)).toBe('resume.pdf (340 KB)');
  });

  it('refuses a file over 10 MB and a type outside the field’s list, before anything is sent', () => {
    const f = definition.fields[2]!;
    expect(fileProblem(f, { size: 2048, type: 'application/pdf', name: 'a.pdf' })).toBeNull();
    expect(fileProblem(f, { size: FILE_MAX_BYTES, type: 'image/png', name: 'a.png' })).toBeNull();
    expect(fileProblem(f, { size: FILE_MAX_BYTES + 1, type: 'application/pdf', name: 'a.pdf' })).toBe(FILE_TOO_LARGE);
    expect(fileProblem(f, { size: 10, type: 'application/x-msdownload', name: 'a.exe' })).toBe(FILE_TYPE_REFUSED);
    // a type the browser does not know is left to the API
    expect(fileProblem(f, { size: 10, type: '', name: 'a' })).toBeNull();
    expect(fileAccepted(['image/*', '.pdf'], { type: 'image/webp', name: 'a.webp' })).toBe(true);
    expect(fileAccepted(['image/*', '.pdf'], { type: '', name: 'A.PDF' })).toBe(true);
    expect(fileAccepted(['image/*'], { type: 'text/html', name: 'a.html' })).toBe(false);
    expect(fileAccepted(undefined, { type: 'anything/at-all' })).toBe(true);
  });
});

describe('the field', () => {
  const stepTwo = { history: ['who', 'what'], answers: { email: 'ada@example.com' } };

  it('upload: a file input with its label and required mark, a status line, progress and Remove; the form is multipart', () => {
    const html = formHtml(form, { flash: stepTwo });
    expect(html).toMatch(/<form [^>]*method="post"[^>]*enctype="multipart\/form-data"/);
    expect(html).toContain('<label class="lw-label" for="lw-apply-resume">Résumé<span class="lw-required" aria-hidden="true"> *</span></label>');
    expect(html).toContain('<input type="file" id="lw-apply-resume" name="resume" class="lw-file" data-lw-upload="resume" accept="application/pdf,image/png" aria-required="true" aria-describedby="lw-apply-resume-status lw-apply-resume-error">');
    expect(html).toContain('<p class="lw-upload__status" id="lw-apply-resume-status" data-lw-upload-status aria-live="polite"></p>');
    expect(html).toContain('<progress class="lw-upload__progress" data-lw-upload-progress max="100" value="0" aria-label="Upload progress" hidden></progress>');
    expect(html).toMatch(/<button type="button" class="button button--secondary lw-upload__remove" data-lw-upload-remove="resume" hidden>Remove<span class="visually-hidden"> the file for Résumé<\/span><\/button>/);
    expect(html).not.toContain('not available on this site');
    expect(html).not.toContain('Demonstration only');
    expect(hasControl(definition.fields[2], 'upload')).toBe(true);
    expect(hasControl(definition.fields[2], 'off')).toBe(false);
    expect(hasControl(definition.fields[2])).toBe(false);
  });

  it('a form without a file field is not multipart, and neither is one on a site that takes no files', () => {
    const noFile: SiteForm = { ...form, definition: { ...definition, fields: definition.fields.filter((f) => f.type !== 'file'), steps: undefined, layout: 'single' } };
    expect(formHtml(noFile)).not.toContain('enctype');
    expect(formHtml(site('demo'))).not.toContain('enctype');
    expect(formHtml(site('off'))).not.toContain('enctype');
    expect(formHtml(site())).not.toContain('enctype');
  });

  it('demo and off are as they were: a picker without a name and the demonstration note; a note in place of the field', () => {
    const demo = formHtml(site('demo'), { flash: stepTwo });
    expect(demo).toContain('Demonstration only: the file you choose is not uploaded or kept.');
    expect(demo).toMatch(/<input type="file" id="lw-apply-resume" class="lw-file" data-lw-file="resume"/);
    expect(demo).not.toMatch(/data-lw-upload|name="resume"/);
    const off = formHtml(site('off'), { flash: stepTwo });
    expect(off).toContain('This form asks for a file, and this site cannot take files. It cannot be sent from here.');
    expect(off).not.toMatch(/type="file"|data-lw-upload/);
    expect(formHtml(site(), { flash: stepTwo })).toBe(off.replaceAll('', ''));
  });

  it('an upload made already is named with its size, and its address is nowhere on the page', () => {
    for (const url of [UPLOAD.url, 'javascript:alert(1)', 'https://evil.example/x.pdf', '"><script>alert(1)</script>']) {
      const html = formHtml(form, { flash: { ...stepTwo, answers: { ...stepTwo.answers, resume: { ...UPLOAD, url } }, files: 'signed.token' } });
      expect(html).toContain('<p class="lw-note" id="lw-apply-resume-attached" data-lw-upload-attached>Attached: resume.pdf (340 KB). Choose another file to replace it.</p>');
      expect(html).toContain('aria-describedby="lw-apply-resume-attached lw-apply-resume-status lw-apply-resume-error"');
      expect(html).not.toMatch(/files\.example|javascript:|evil\.example|<script|up_1/);
      expect(html).not.toMatch(/<a [^>]*resume|href="[^"]*(pdf|up_1)/);
      // carried signed, in its own field; never in the state the browser writes
      expect(html).toContain(`<input type="hidden" name="${FILES_FIELD}" value="signed.token">`);
      expect(/name="_lw_state" value="([^"]*)"/.exec(html)![1]).not.toMatch(/resume|up_1/);
    }
  });

  it('a hostile file name is escaped', () => {
    const html = formHtml(form, { flash: { ...stepTwo, answers: { resume: { ...UPLOAD, name: '<img src=x onerror=alert(1)>.pdf' } } } });
    expect(html).toContain('Attached: &lt;img src=x onerror=alert(1)&gt;.pdf (340 KB).');
    expect(html).not.toContain('<img src=x');
  });

  it('an object that is not an upload is not shown as attached', () => {
    const html = formHtml(form, { flash: { ...stepTwo, answers: { resume: { name: 'x.pdf', url: 'javascript:alert(1)' } } } });
    expect(html).not.toContain('data-lw-upload-attached');
  });
});

describe('the answer', () => {
  const answered = (files: SiteForm['files'], resume: unknown) => {
    let s = initialState(definition, {}, files);
    s = setAnswer(setAnswer(s, 'email', 'ada@example.com'), 'resume', resume);
    return { ...s, history: ['who', 'what'] };
  };

  it('a required file field is satisfied by the upload, and its own error is shown where files are uploaded', () => {
    const missing = goNext(answered('upload', undefined));
    expect(missing.done).toBe(false);
    expect(Object.keys(missing.state.errors)).toEqual(['resume']);
    expect(missing.state.errors.resume).not.toMatch(/cannot take files|demonstrates/);
    // the error is at the field, so the alert only leads to it
    expect(alertMessage(definition, missing.state.errors, 'Please correct the highlighted answers.', 'upload')).toBe('Please correct the highlighted answers.');
    expect(goNext(answered('upload', UPLOAD)).done).toBe(true);
  });

  it('is the upload’s five properties, sent back unchanged; nothing for the field in demo or off', () => {
    expect(submission(answered('upload', { ...UPLOAD, extra: 'x' }), {}).answers.resume).toEqual(UPLOAD);
    expect('resume' in submission(answered('upload', { name: 'x' }), {}).answers).toBe(false);
    expect('resume' in submission(answered('demo', UPLOAD), {}).answers).toBe(false);
    expect('resume' in submission(answered('off', UPLOAD), {}).answers).toBe(false);
  });

  it('the submit route passes the object on as it is: whether the file exists is the API’s check', async () => {
    const client = fakeClient();
    const foreign = { ...UPLOAD, url: 'https://evil.example/x.pdf' };
    await handleSubmit(client, 'apply', { answers: { email: 'ada@example.com', resume: foreign } });
    expect(client.forms.submit).toHaveBeenCalledWith('apply', expect.objectContaining({ answers: { email: 'ada@example.com', resume: foreign } }));
    // and what the API says about it comes back at the field
    const err = Object.assign(new Error('invalid'), { status: 422, code: 'VALIDATION_ERROR', body: { details: { errors: { resume: ['Please upload the file again'] } } } });
    const refused = await handleSubmit(fakeClient(form, async () => Promise.reject(err)), 'apply', { answers: { email: 'ada@example.com', resume: foreign } });
    expect(refused).toMatchObject({ status: 422, body: { errors: { resume: 'Please upload the file again' } } });
  });
});

describe('the site’s upload route', () => {
  it('passes the one file and the field key on, and answers the upload', async () => {
    const up = upload();
    const res = await route(fileRequest(), { upload: up });
    expect(res).toEqual({ status: 200, body: { ok: true, file: UPLOAD } });
    expect(up).toHaveBeenCalledTimes(1);
    const [key, field, file, name] = up.mock.calls[0]!;
    expect([key, field, name]).toEqual(['apply', 'resume', 'resume.pdf']);
    expect((file as File).size).toBe(2048);
    expect((file as File).type).toBe('application/pdf');
  });

  it('drops every other part: nothing but the file travels', async () => {
    const up = upload();
    const res = await route(fileRequest([['note', 'x'.repeat(1000)], ['file', pdf()], ['_lw_state', '{}']]), { upload: up });
    expect(res.status).toBe(200);
    expect(up.mock.calls[0]).toHaveLength(4);
  });

  it('answers only the five properties of what the API made', async () => {
    const res = await route(fileRequest(), { upload: upload({ ...UPLOAD, key: 'storage/secret/path', internal: true } as FormUpload) });
    expect(res.body).toEqual({ ok: true, file: UPLOAD });
  });

  it('refuses a cross-site post without reading it', async () => {
    const up = upload();
    const req = fileRequest();
    const res = await route(req, { get: crossSite, upload: up });
    expect(res).toMatchObject({ status: 403, body: { ok: false, code: 'CROSS_SITE' } });
    expect(up).not.toHaveBeenCalled();
    expect(req.bodyUsed).toBe(false);
  });

  it('does not exist where the site demonstrates or takes no files: 404 before anything else', async () => {
    for (const mode of ['demo', 'off', undefined] as const) {
      const up = upload();
      const req = fileRequest();
      const res = await handleFileUpload(req, 'apply', 'resume', { mode: mode as never, sameOrigin: true, upload: up });
      expect(res).toMatchObject({ status: 404, body: { ok: false, code: 'NOT_FOUND' } });
      expect(up).not.toHaveBeenCalled();
      expect(req.bodyUsed).toBe(false);
    }
  });

  it('refuses a body over the cap on its declared length, before a byte is read', async () => {
    const up = upload();
    const req = new Request('http://site.test/api/forms/apply/files?field=resume', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(UPLOAD_BODY_MAX + 1) },
      body: 'x',
    });
    const res = await route(req, { upload: up });
    expect(res).toEqual({ status: 413, body: { ok: false, code: 'TOO_LARGE', message: FILE_TOO_LARGE } });
    expect(req.bodyUsed).toBe(false);
    expect(up).not.toHaveBeenCalled();
  });

  it('stops reading a body that turns out longer than the cap (no length, or a wrong one)', async () => {
    let sent = 0;
    let cancelled = false;
    const chunk = new Uint8Array(1024 * 1024);
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const req = new Request('http://site.test/api/forms/apply/files?field=resume', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body: endless, duplex: 'half' } as RequestInit);
    const up = upload();
    const res = await route(req, { upload: up });
    expect(res).toMatchObject({ status: 413, body: { code: 'TOO_LARGE' } });
    expect(cancelled).toBe(true);
    // it read to the cap and no further (a chunk or two of slack for what was already queued)
    expect(sent).toBeLessThanOrEqual(UPLOAD_BODY_MAX + 3 * chunk.byteLength);
    expect(up).not.toHaveBeenCalled();
    expect(await readBytesWithLimit(new Request('http://site.test/', { method: 'POST', body: 'abc' }), 2)).toEqual({ tooLarge: true });
    expect(await readBytesWithLimit(new Request('http://site.test/', { method: 'POST', body: 'abc' }), 3)).toMatchObject({ bytes: expect.any(Uint8Array) });
  });

  it('refuses a file of more than 10 MB that fits under the cap with its wrapping', async () => {
    const up = upload();
    const res = await route(fileRequest([['file', pdf('big.pdf', FILE_MAX_BYTES + 1)]]), { upload: up });
    expect(res).toMatchObject({ status: 413, body: { code: 'TOO_LARGE', message: FILE_TOO_LARGE } });
    expect(up).not.toHaveBeenCalled();
  });

  it('refuses two file parts, a file under another name, no file, an empty file, and what is not multipart', async () => {
    const cases: Array<[string, Request]> = [
      ['two file parts', fileRequest([['file', pdf('a.pdf')], ['file', pdf('b.pdf')]])],
      ['a second file under another name', fileRequest([['file', pdf('a.pdf')], ['other', pdf('b.pdf')]])],
      ['a file under another name', fileRequest([['resume', pdf()]])],
      ['no file', fileRequest([['file', 'just text']])],
      ['an empty file', fileRequest([['file', pdf('empty.pdf', 0)]])],
      ['json', new Request('http://site.test/api/forms/apply/files?field=resume', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })],
      ['a broken multipart body', new Request('http://site.test/api/forms/apply/files?field=resume', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body: 'not multipart' })],
      ['no body', new Request('http://site.test/api/forms/apply/files?field=resume', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' } })],
    ];
    for (const [name, req] of cases) {
      const up = upload();
      const res = await route(req, { upload: up });
      expect(res, name).toMatchObject({ status: 400, body: { ok: false, code: 'BAD_REQUEST', message: FILE_UPLOAD_FAILED } });
      expect(up, name).not.toHaveBeenCalled();
    }
  });

  it('refuses a form key or a field key that is not one', async () => {
    for (const [key, field] of [['Bad Key', 'resume'], ['apply', ''], ['apply', null], ['apply', '../x'], ['apply', 'a b'], ['apply', 'x'.repeat(65)]] as Array<[string, string | null]>) {
      const up = upload();
      const res = await route(fileRequest(), { key, field, upload: up });
      expect(res.status, `${key} ${field}`).toBe(404);
      expect(up).not.toHaveBeenCalled();
    }
  });

  it('a field key that is not a file field: the API refuses, and its words reach the visitor', async () => {
    const err = new UploadError(422, 'VALIDATION_ERROR', 'Validation failed', { status: 422, code: 'VALIDATION_ERROR', message: 'Validation failed', details: { errors: { file: ['This form has no file field "email"'] } } });
    const res = await route(fileRequest(), { field: 'email', upload: upload(err) });
    expect(res).toEqual({ status: 422, body: { ok: false, code: 'FILE_REFUSED', message: 'This form has no file field "email"' } });
  });

  it('the API’s refusals in the site’s words: size, type, too many uploads', async () => {
    const api = (status: number, body: unknown = {}) => new UploadError(status, 'X', 'internal words', body);
    expect((await route(fileRequest(), { upload: upload(api(413, { details: { errors: { file: ['The file is larger than 10 MB'] } } })) })).body).toEqual({ ok: false, code: 'TOO_LARGE', message: 'The file is larger than 10 MB' });
    expect((await route(fileRequest(), { upload: upload(api(413)) })).body).toEqual({ ok: false, code: 'TOO_LARGE', message: FILE_TOO_LARGE });
    expect((await route(fileRequest(), { upload: upload(api(422, { details: { errors: { file: 'Only PDF files are accepted' } } })) })).body).toEqual({ ok: false, code: 'FILE_REFUSED', message: 'Only PDF files are accepted' });
    expect((await route(fileRequest(), { upload: upload(api(422)) })).body).toEqual({ ok: false, code: 'FILE_REFUSED', message: FILE_TYPE_REFUSED });
    const limited = await route(fileRequest(), { upload: upload(api(429, { code: 'RATE_LIMITED', message: 'Too many requests from 203.0.113.9' })) });
    expect(limited).toEqual({ status: 429, body: { ok: false, code: 'RATE_LIMITED', message: FILE_RATE_LIMITED } });
  });

  it('a failure in the API is "could not be uploaded": nothing of its insides', async () => {
    const inside = 'S3 bucket loomwork-prod-forms: AccessDenied at /srv/api/uploads.ts:88';
    for (const e of [new UploadError(500, 'INTERNAL', inside, { message: inside, stack: inside }), new UploadError(503, 'STORAGE', inside), new TypeError('fetch failed: ECONNREFUSED 10.0.0.7:3800'), new UploadError(401, 'UNAUTHORIZED', 'Invalid key cms_read_x'), 'boom', null]) {
      const res = await route(fileRequest(), { upload: upload(e as Error) });
      expect(res).toEqual({ status: 502, body: { ok: false, code: 'UPLOAD_FAILED', message: FILE_UPLOAD_FAILED } });
      expect(JSON.stringify(res)).not.toMatch(/S3|bucket|srv|ECONNREFUSED|cms_read|10\.0\.0/);
    }
    // an answer from the API that is not an upload is a failure too
    expect((await route(fileRequest(), { upload: vi.fn(async () => ({ id: 'x' }) as FormUpload) })).status).toBe(502);
    expect(mapUploadError({ status: 404 }).status).toBe(404);
  });
});

describe('without JavaScript', () => {
  function jar(r: NativeResult) {
    const out: Record<string, string> = {};
    for (const c of r.cookies) {
      const [pair] = c.split(';');
      const [k, ...v] = pair!.split('=');
      if (!/Max-Age=0/.test(c)) out[k!] = v.join('=');
    }
    return (name: string) => out[name];
  }
  const post = (parts: Array<[string, string | File]>, o: { client?: ReturnType<typeof fakeClient>; upload?: UploadFile; get?: (k: string) => string | null; form?: SiteForm } = {}) =>
    handleNativeMultipart(o.client ?? fakeClient(o.form ?? form), 'apply', multipart('http://site.test/api/forms/apply', parts), { secret: SECRET, get: o.get ?? sameSite(), url: 'http://site.test/api/forms/apply', upload: o.upload ?? upload() });
  const hidden = (html: string, name: string) => (new RegExp(`name="${name}" value="([^"]*)"`).exec(html)?.[1] ?? '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const stepTwoState = JSON.stringify({ history: ['who', 'what'], answers: { name: 'Ada', email: 'ada@example.com' } });

  it('a required file on the second step of a form: uploaded first, then sent as the field’s answer', async () => {
    const client = fakeClient();
    const up = upload();
    // step one, posted as multipart like every step of this form
    const one = await post([['name', 'Ada'], ['email', 'ada@example.com'], ['_lw_state', '{}']], { client, upload: up });
    expect(one.location).toBe('/forms/apply#lw-apply-form');
    const flashOne = await readFlash(SECRET, 'apply', jar(one));
    expect(flashOne!.history).toEqual(['who', 'what']);
    expect(up).not.toHaveBeenCalled();
    const page = formHtml(form, { flash: flashOne });
    // step two: the file travels with the post
    const two = await post([['resume', pdf()], ['message', 'Hello'], ['_lw_state', hidden(page, '_lw_state')]], { client, upload: up });
    expect(up).toHaveBeenCalledTimes(1);
    expect(up.mock.calls[0]!.slice(0, 2)).toEqual(['apply', 'resume']);
    expect(client.forms.submit).toHaveBeenCalledWith('apply', expect.objectContaining({ answers: { name: 'Ada', email: 'ada@example.com', resume: UPLOAD, message: 'Hello' } }));
    expect(two.location).toBe('/forms/apply#lw-apply-ending');
    expect(two.location).not.toMatch(/resume|files\.example/);
  });

  it('a required file that is missing keeps the respondent on the step, with the error at the field', async () => {
    const client = fakeClient();
    const r = await post([['message', 'Hello'], ['_lw_state', stepTwoState]], { client });
    expect(client.forms.submit).not.toHaveBeenCalled();
    expect(r.location).toBe('/forms/apply#lw-apply-alert');
    const flash = await readFlash(SECRET, 'apply', jar(r));
    expect(Object.keys(flash!.errors!)).toEqual(['resume']);
    const html = formHtml(form, { flash });
    expect(html).toMatch(/data-lw-upload="resume"[^>]*aria-invalid="true"/);
    expect(html).toMatch(/<li><a href="#lw-apply-resume">Résumé: /);
  });

  it('a step that fails for another reason keeps the uploaded file: the page says which, and it is not uploaded again', async () => {
    const strict: SiteForm = { ...form, definition: { ...definition, fields: definition.fields.map((f) => (f.key === 'message' ? { ...f, required: true } : f)) } };
    const client = fakeClient(strict);
    const up = upload();
    const first = await post([['resume', pdf()], ['message', ''], ['_lw_state', stepTwoState]], { client, upload: up, form: strict });
    expect(client.forms.submit).not.toHaveBeenCalled();
    const flash = await readFlash(SECRET, 'apply', jar(first));
    expect(Object.keys(flash!.errors!)).toEqual(['message']);
    expect(flash!.answers!.resume).toEqual(UPLOAD);
    const html = formHtml(strict, { flash });
    expect(html).toContain('data-lw-upload-attached>Attached: resume.pdf (340 KB). Choose another file to replace it.</p>');
    expect(html).not.toMatch(/files\.example/);
    // the next post carries no new file (an empty file input posts an empty part): the signed field brings the upload
    const again = await post([['resume', new File([], '')], ['message', 'Hello'], ['_lw_state', hidden(html, '_lw_state')], [FILES_FIELD, hidden(html, FILES_FIELD)]], { client, upload: up, form: strict });
    expect(up).toHaveBeenCalledTimes(1);
    expect(client.forms.submit).toHaveBeenCalledWith('apply', expect.objectContaining({ answers: expect.objectContaining({ resume: UPLOAD, message: 'Hello' }) }));
    expect(again.location).toBe('/forms/apply#lw-apply-ending');
  });

  it('choosing another file replaces the one attached', async () => {
    const client = fakeClient();
    const other: FormUpload = { ...UPLOAD, id: 'up_2', name: 'cv.png', type: 'image/png' };
    const token = await signFiles(SECRET, 'apply', { resume: UPLOAD });
    await post([['resume', pdf('cv.png', 100, 'image/png')], ['_lw_state', stepTwoState], [FILES_FIELD, token]], { client, upload: upload(other) });
    expect(client.forms.submit).toHaveBeenCalledWith('apply', expect.objectContaining({ answers: expect.objectContaining({ resume: other }) }));
  });

  it('a file answer is never taken from the state the browser writes', async () => {
    const client = fakeClient();
    const smuggled = JSON.stringify({ history: ['who', 'what'], answers: { email: 'ada@example.com', resume: { ...UPLOAD, url: 'https://evil.example/x.pdf' } } });
    const r = await post([['message', 'Hello'], ['_lw_state', smuggled]], { client });
    expect(client.forms.submit).not.toHaveBeenCalled();
    expect(Object.keys((await readFlash(SECRET, 'apply', jar(r)))!.errors!)).toEqual(['resume']);
    expect(nativeState(form, new URLSearchParams([['_lw_state', smuggled]])).state.answers.resume).toBeUndefined();
    // nor from a text part named like the field
    const text = await post([['resume', JSON.stringify(UPLOAD)], ['_lw_state', stepTwoState]], { client });
    expect(Object.keys((await readFlash(SECRET, 'apply', jar(text)))!.errors!)).toEqual(['resume']);
  });

  it('`_lw_files` counts only when this site signed it for this form', async () => {
    const good = await signFiles(SECRET, 'apply', { resume: UPLOAD });
    expect(await readFiles(SECRET, 'apply', good, ['resume'])).toEqual({ resume: UPLOAD });
    const [payload, sig] = good.split('.');
    const forged = Buffer.from(JSON.stringify({ resume: { ...UPLOAD, url: 'https://evil.example/x.pdf' } })).toString('base64url');
    const cases: Array<[string, string | null]> = [
      ['a changed payload', `${forged}.${sig}`],
      ['a changed signature', `${payload}.${sig!.slice(0, -2)}xx`],
      ['no signature', payload!],
      ['signed for another form', await signFiles(SECRET, 'other', { resume: UPLOAD })],
      ['signed with another secret', await signFiles('another-secret', 'apply', { resume: UPLOAD })],
      ['bare JSON', JSON.stringify({ resume: UPLOAD })],
      ['very long', `${'a'.repeat(30_000)}.${sig}`],
      ['absent', null],
    ];
    for (const [name, raw] of cases) {
      expect(await readFiles(SECRET, 'apply', raw, ['resume']), name).toEqual({});
      const client = fakeClient();
      await post([['message', 'Hello'], ['_lw_state', stepTwoState], ...(raw === null ? [] : ([[FILES_FIELD, raw]] as Array<[string, string]>))], { client });
      expect(client.forms.submit, name).not.toHaveBeenCalled();
    }
    // a signed upload for a field the form does not have as a file field is dropped, and so is one that is not an upload
    expect(await readFiles(SECRET, 'apply', await signFiles(SECRET, 'apply', { email: UPLOAD, resume: { id: 'x' } as FormUpload }), ['resume'])).toEqual({});
  });

  it('takes one file per file field of the step and drops every other file part', async () => {
    const client = fakeClient();
    const up = upload();
    await post([['resume', pdf('first.pdf')], ['resume', pdf('second.pdf')], ['email', pdf('as-email.pdf')], ['other', pdf('other.pdf')], ['message', 'Hello'], ['_lw_state', stepTwoState]], { client, upload: up });
    expect(up).toHaveBeenCalledTimes(1);
    expect(up.mock.calls[0]![3]).toBe('first.pdf');
    // a file for a field of another step is not uploaded either
    const early = upload();
    await post([['resume', pdf()], ['name', 'Ada'], ['email', 'ada@example.com'], ['_lw_state', '{}']], { upload: early });
    expect(early).not.toHaveBeenCalled();
  });

  it('a refused file is an error at the field, in the site’s words, and the form is not sent', async () => {
    const cases: Array<[string, File, UploadFile, string]> = [
      ['over 10 MB (never sent on)', pdf('big.pdf', FILE_MAX_BYTES + 1), upload(), FILE_TOO_LARGE],
      ['a type outside the list (never sent on)', pdf('a.exe', 10, 'application/x-msdownload'), upload(), FILE_TYPE_REFUSED],
      ['the API refuses the content', pdf(), upload(new UploadError(422, 'X', 'x', { details: { errors: { file: ['Only PDF and PNG files are accepted'] } } })), 'Only PDF and PNG files are accepted'],
      ['too many uploads', pdf(), upload(new UploadError(429, 'RATE_LIMITED', 'x')), FILE_RATE_LIMITED],
      ['the API fails', pdf(), upload(new UploadError(500, 'INTERNAL', 'S3 AccessDenied /srv/api')), FILE_UPLOAD_FAILED],
    ];
    for (const [name, file, up, message] of cases) {
      const client = fakeClient();
      const big: SiteForm = form;
      const r = await handleNativeMultipart(client, 'apply', multipart('http://site.test/api/forms/apply', [['resume', file], ['message', 'Hello'], ['_lw_state', stepTwoState]]), { secret: SECRET, get: sameSite(), url: 'http://site.test/api/forms/apply', upload: up, form: big });
      expect(client.forms.submit, name).not.toHaveBeenCalled();
      const flash = await readFlash(SECRET, 'apply', jar(r));
      expect(flash!.errors, name).toEqual({ resume: message });
      expect(flash!.answers!.message, name).toBe('Hello');
      expect(JSON.stringify(flash), name).not.toMatch(/S3|srv/);
      if (/never sent/.test(name)) expect(up, name).not.toHaveBeenCalled();
    }
  });

  it('refuses a cross-site post before reading it, and a post that is too large comes back with the reason', async () => {
    const up = upload();
    const req = multipart('http://site.test/api/forms/apply', [['resume', pdf()], ['_lw_state', stepTwoState]]);
    const cross = await handleNativeMultipart(fakeClient(), 'apply', req, { secret: SECRET, get: crossSite, upload: up });
    expect(cross.status).toBe(403);
    expect(req.bodyUsed).toBe(false);
    expect(up).not.toHaveBeenCalled();
    // one file field: 10 MB and the answers
    expect(nativeBodyMax(definition, 'upload')).toBe(FILE_MAX_BYTES + 256 * 1024);
    expect(nativeBodyMax(definition, 'off')).toBe(256 * 1024);
    expect(nativeBodyMax(definition, 'demo')).toBe(256 * 1024);
    const huge = new Request('http://site.test/api/forms/apply', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(nativeBodyMax(definition, 'upload') + 1) }, body: 'x' });
    const r = await handleNativeMultipart(fakeClient(), 'apply', huge, { secret: SECRET, get: sameSite(), upload: up });
    expect(huge.bodyUsed).toBe(false);
    expect(r.status).toBe(303);
    expect(r.location).toBe('/forms/apply#lw-apply-alert');
    expect((await readFlash(SECRET, 'apply', jar(r)))!.message).toBe(NATIVE_TOO_LARGE);
  });

  it('where the site takes no files, a multipart post is capped at the answers and its files are dropped', async () => {
    for (const mode of ['off', 'demo'] as const) {
      const closed = site(mode);
      const client = fakeClient(closed);
      const up = upload();
      const r = await post([['resume', pdf()], ['message', 'Hello'], ['_lw_state', stepTwoState]], { client, upload: up, form: closed });
      expect(up).not.toHaveBeenCalled();
      expect(client.forms.submit).not.toHaveBeenCalled();
      expect((await readFlash(SECRET, 'apply', jar(r)))!.message).toMatch(mode === 'demo' ? /only demonstrates the file picker/ : /cannot take files/);
      const big = multipart('http://site.test/api/forms/apply', [['resume', pdf('big.pdf', 300 * 1024)], ['_lw_state', stepTwoState]]);
      expect((await handleNativeMultipart(client, 'apply', big, { secret: SECRET, get: sameSite(), upload: up, form: closed })).status).toBe(303);
      expect(up).not.toHaveBeenCalled();
    }
  });

  it('a urlencoded post of a form with a required file cannot smuggle one either', async () => {
    const client = fakeClient();
    const r = await handleNativeSubmit(client, 'apply', new URLSearchParams([['resume', JSON.stringify(UPLOAD)], ['message', 'x'], ['_lw_state', stepTwoState]]), { secret: SECRET, get: sameSite(), url: 'http://site.test/api/forms/apply' });
    expect(client.forms.submit).not.toHaveBeenCalled();
    expect(Object.keys((await readFlash(SECRET, 'apply', jar(r)))!.errors!)).toEqual(['resume']);
  });
});
