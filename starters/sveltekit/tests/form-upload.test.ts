/**
 * File uploads in forms (spec 081). One switch, three states (`LOOMWORK_FORM_FILES` = upload | demo | off). Where
 * the site takes files, the browser sends one file to the site's own route, which passes it on to the CMS and
 * answers the upload object; that object is the field's answer. Without JavaScript the form posts as multipart and
 * the server uploads first. The route is a public endpoint that takes bytes, so most of this file is about what it
 * refuses.
 */
import { render as svelteRender } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import LoomworkForm from '../src/lib/components/LoomworkForm.svelte';
import {
  advance,
  alertMessage,
  answer,
  FILE_MAX_BYTES,
  FILE_RATE_LIMITED,
  FILE_TOO_LARGE,
  FILE_TYPE_REFUSED,
  FILE_UPLOAD_FAILED,
  fileProblem,
  fileSize,
  formFilesMode,
  hasControl,
  initialState,
  isFormUpload,
  submission,
  toFormPayload,
  uploadFormFile,
  uploadPath,
  type Field,
  type FormPayload,
  type FormsApi,
  type FormUpload,
} from '../src/lib/loomwork/forms';
import { FILES_FIELD, handleNativeSubmit, isSameOrigin, nativeState, nativeStateValue, readFiles, readFlash, signFiles, withNative, type NativeResult } from '../src/lib/loomwork/form-native';
import { FILE_TOO_LARGE_HERE, handleUpload, mapUploadError, nativeBodyMax, NATIVE_BODY_MAX, parseForm, readCapped, readFormPost, UPLOAD_BODY_MAX, uploadOne, type UploadApi } from '../src/lib/loomwork/form-upload';

// Svelte's output, without its comments, empty attribute values and the whitespace between tags.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const render = async (component: any, props: Record<string, unknown>) => svelteRender(component, { props }).body.replace(/<!--[\s\S]*?-->/g, '').replace(/=""/g, '').replace(/>\s+</g, '><');

const SECRET = 'test-secret';
const UPLOAD: FormUpload = { id: 'up_1', name: 'resume.pdf', size: 34_567, type: 'application/pdf', url: 'https://files.example.com/forms/abc/resume.pdf' };

// A two-step form: who you are, then a required file and a message.
const definition: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'resume', type: 'file', label: 'Resume', required: true, accept: ['application/pdf', 'image/png'] },
    { key: 'message', type: 'long_text', label: 'Message', required: true },
  ],
  steps: [
    { id: 'who', title: 'About you', fields: ['name', 'email'] },
    { id: 'what', title: 'Your application', fields: ['resume', 'message'] },
  ],
  endings: [{ id: 'done', title: 'Thanks!', message: 'We will be in touch.' }],
};
const form = (files: FormPayload['files'] = 'upload'): FormPayload => ({ key: 'apply', name: 'Apply', definition, settings: { turnstile: false, closed: false }, started_token: 'st', ...(files && { files }) });
const resume = definition.fields[2] as Field;

const sameSite = (extra: Record<string, string> = {}) => {
  const h: Record<string, string> = { host: 'site.test', origin: 'http://site.test', 'sec-fetch-site': 'same-origin', ...extra };
  return (k: string) => h[k.toLowerCase()] ?? null;
};
const pdf = (name = 'resume.pdf', size = 1200, type = 'application/pdf') => new File([new Uint8Array(size)], name, { type });

/** A multipart request as a browser sends it: its headers and its body as a stream. */
async function multipart(parts: Array<[string, string | File]>, headers: Record<string, string> = {}) {
  const data = new FormData();
  for (const [k, v] of parts) data.append(k, v);
  const res = new Response(data);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const get = sameSite({ 'content-type': res.headers.get('content-type')!, 'content-length': String(bytes.byteLength), ...headers });
  return { get, body: new Response(bytes).body, bytes };
}

function fakeApi(uploadFile?: UploadApi['uploadFile']) {
  return { uploadFile: vi.fn(uploadFile ?? (async (_k: string, _f: string, file: Blob, o?: { filename?: string }) => ({ ...UPLOAD, name: o?.filename ?? 'file', size: file.size }))) };
}
const apiError = (status: number, code: string, body: unknown = {}) => Object.assign(new Error(`internal: bucket lw-prod-uploads at 10.0.0.7 said ${status}`), { status, code, body });

const up = async (api: ReturnType<typeof fakeApi>, parts: Array<[string, string | File]>, o: { mode?: FormPayload['files']; field?: string | null; headers?: Record<string, string>; key?: string } = {}) => {
  const req = await multipart(parts, o.headers);
  return handleUpload(api, o.key ?? 'apply', { get: req.get, body: req.body, field: o.field === undefined ? 'resume' : o.field }, { mode: o.mode ?? 'upload', sameOrigin: isSameOrigin, visitor: { visitorIp: '203.0.113.9', visitorUserAgent: 'Test/1.0' } });
};

describe('the switch', () => {
  it('uploads by default, is off on a demo site, and LOOMWORK_DEMO_FILES=true still means demo', () => {
    expect(formFilesMode({})).toBe('upload');
    expect(formFilesMode({ LOOMWORK_DEMO: 'true' })).toBe('off');
    expect(formFilesMode({ LOOMWORK_DEMO: 'true', LOOMWORK_FORM_FILES: 'upload' })).toBe('upload');
    expect(formFilesMode({ LOOMWORK_FORM_FILES: ' Demo ' })).toBe('demo');
    expect(formFilesMode({ LOOMWORK_FORM_FILES: 'off' })).toBe('off');
    // nothing that was set before changes meaning
    expect(formFilesMode({ LOOMWORK_DEMO_FILES: 'true' })).toBe('demo');
    expect(formFilesMode({ LOOMWORK_DEMO_FILES: 'true', LOOMWORK_FORM_FILES: 'upload' })).toBe('demo');
    expect(formFilesMode({ LOOMWORK_DEMO_FILES: 'false', LOOMWORK_FORM_FILES: 'upload' })).toBe('upload');
    // a value nobody knows is not a reason to take files
    expect(formFilesMode({ LOOMWORK_FORM_FILES: 'yes' })).toBe('off');
    expect(formFilesMode({ LOOMWORK_FORM_FILES: 'uploads' })).toBe('off');
  });

  it('marks the forms the server loads', () => {
    const fromApi = { key: 'apply', name: 'Apply', definition };
    expect(toFormPayload(fromApi, { files: 'upload' }).files).toBe('upload');
    expect(toFormPayload(fromApi, { files: 'demo' }).files).toBe('demo');
    expect(toFormPayload(fromApi, { files: 'off' }).files).toBeUndefined();
  });
});

describe('the upload object', () => {
  it('is recognised by its shape only', () => {
    expect(isFormUpload(UPLOAD)).toBe(true);
    for (const bad of [null, 'x', [], {}, { ...UPLOAD, id: '' }, { ...UPLOAD, size: -1 }, { ...UPLOAD, size: '12' }, { ...UPLOAD, size: Infinity }, { ...UPLOAD, name: 'x'.repeat(256) }, { ...UPLOAD, url: 5 }, { ...UPLOAD, type: undefined }]) {
      expect(isFormUpload(bad), JSON.stringify(bad)?.slice(0, 60)).toBe(false);
    }
  });

  it('sizes read as bytes, whole KB, then MB with one decimal', () => {
    expect(fileSize(512)).toBe('512 bytes');
    expect(fileSize(34_567)).toBe('34 KB');
    expect(fileSize(2_500_000)).toBe('2.4 MB');
  });
});

describe('the courtesy check in the browser', () => {
  it('refuses a file over 10 MB and a type outside the field’s accept, before anything is sent', () => {
    expect(fileProblem(resume, { name: 'a.pdf', type: 'application/pdf', size: 1000 })).toBeNull();
    expect(fileProblem(resume, { name: 'a.png', type: 'image/png', size: FILE_MAX_BYTES })).toBeNull();
    expect(fileProblem(resume, { name: 'a.pdf', type: 'application/pdf', size: FILE_MAX_BYTES + 1 })).toBe(FILE_TOO_LARGE);
    expect(fileProblem(resume, { name: 'a.exe', type: 'application/x-msdownload', size: 10 })).toBe(FILE_TYPE_REFUSED);
    expect(fileProblem(resume, { name: 'a.pdf', type: '', size: 10 })).toBe(FILE_TYPE_REFUSED);
    // extensions and wildcards, as `accept` allows them; no accept, no type check (the API still checks)
    expect(fileProblem({ ...resume, accept: ['.pdf', 'image/*'] }, { name: 'A.PDF', type: '', size: 10 })).toBeNull();
    expect(fileProblem({ ...resume, accept: ['.pdf', 'image/*'] }, { name: 'a.webp', type: 'image/webp', size: 10 })).toBeNull();
    expect(fileProblem({ ...resume, accept: undefined }, { name: 'a.exe', type: 'application/x-msdownload', size: 10 })).toBeNull();
  });
});

describe('the site’s upload route', () => {
  it('passes the one file on with the field key and the visitor, and answers the upload', async () => {
    const api = fakeApi();
    const res = await up(api, [['file', pdf()]]);
    expect(res).toEqual({ status: 200, body: { ok: true, file: { ...UPLOAD, size: 1200 } } });
    expect(api.uploadFile).toHaveBeenCalledTimes(1);
    const [key, field, file, options] = api.uploadFile.mock.calls[0]!;
    expect([key, field]).toEqual(['apply', 'resume']);
    expect((file as Blob).size).toBe(1200);
    expect(options).toEqual({ filename: 'resume.pdf', visitorIp: '203.0.113.9', visitorUserAgent: 'Test/1.0' });
  });

  it('does not exist where the site does not take files (demo, off): 404, nothing read, nothing sent on', async () => {
    for (const mode of ['demo', 'off'] as const) {
      const api = fakeApi();
      const res = await up(api, [['file', pdf()]], { mode });
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(api.uploadFile).not.toHaveBeenCalled();
    }
  });

  it('refuses a cross-site post', async () => {
    const api = fakeApi();
    const crossSite: Array<Record<string, string>> = [{ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }, { 'sec-fetch-site': '', origin: 'https://evil.example' }, { origin: 'null' }];
    for (const headers of crossSite) {
      const res = await up(api, [['file', pdf()]], { headers });
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ ok: false, code: 'CROSS_SITE' });
    }
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it('refuses a body over the cap by its declared length, before reading any of it', async () => {
    const api = fakeApi();
    let read = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        read++;
        c.enqueue(new Uint8Array(1024));
      },
    });
    const get = sameSite({ 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(UPLOAD_BODY_MAX + 1) });
    const res = await handleUpload(api, 'apply', { get, body, field: 'resume' }, { mode: 'upload', sameOrigin: isSameOrigin });
    expect(res).toEqual({ status: 413, body: { ok: false, code: 'TOO_LARGE', message: FILE_TOO_LARGE } });
    expect(read).toBeLessThanOrEqual(1);
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it('stops reading at the cap when the length is not declared, or lies', async () => {
    const api = fakeApi();
    let sent = 0;
    const endless = () =>
      new ReadableStream<Uint8Array>({
        pull(c) {
          sent += 1024 * 1024;
          c.enqueue(new Uint8Array(1024 * 1024));
        },
      });
    for (const length of [undefined, '100']) {
      sent = 0;
      const get = sameSite({ 'content-type': 'multipart/form-data; boundary=x', ...(length && { 'content-length': length }) });
      const res = await handleUpload(api, 'apply', { get, body: endless(), field: 'resume' }, { mode: 'upload', sameOrigin: isSameOrigin });
      expect(res.status).toBe(413);
      // a chunk or two past the cap at most: never the whole stream
      expect(sent).toBeLessThanOrEqual(UPLOAD_BODY_MAX + 3 * 1024 * 1024);
    }
    expect(api.uploadFile).not.toHaveBeenCalled();
    expect(await readCapped(new Response(new Uint8Array(10)).body, 10)).toHaveLength(10);
    expect(await readCapped(new Response(new Uint8Array(11)).body, 10)).toBe('too_large');
    expect(await readCapped(null, 10)).toHaveLength(0);
  });

  it('a small body over its cap is read to its end and thrown away (the browser gets the refusal); nothing of it is kept', async () => {
    let pulled = 0;
    const body = () =>
      new ReadableStream<Uint8Array>({
        pull(c) {
          pulled++;
          if (pulled > 150) return c.close();
          c.enqueue(new Uint8Array(1000));
        },
      });
    // undeclared: 150,000 bytes against a cap of 100,000
    expect(await readCapped(body(), 100_000)).toBe('too_large');
    expect(pulled).toBe(151);
    // declared: the same
    pulled = 0;
    expect(await readCapped(body(), 100_000, '150000')).toBe('too_large');
    expect(pulled).toBe(151);
    // but never more than 1 MB in all: an endless small-cap body is cut
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        sent += 65_536;
        c.enqueue(new Uint8Array(65_536));
      },
    });
    expect(await readCapped(endless, 100_000)).toBe('too_large');
    expect(sent).toBeLessThanOrEqual(1024 * 1024 + 3 * 65_536);
  });

  it('a server in front with a lower body limit of its own (413 while reading): too large for this site', async () => {
    const api = fakeApi();
    const limited = new ReadableStream<Uint8Array>({
      pull(c) {
        c.error(Object.assign(new Error('Content-length of 600000 exceeds limit of 524288 bytes.'), { status: 413 }));
      },
    });
    const get = sameSite({ 'content-type': 'multipart/form-data; boundary=x', 'content-length': '600000' });
    expect(await handleUpload(api, 'apply', { get, body: limited, field: 'resume' }, { mode: 'upload', sameOrigin: isSameOrigin })).toEqual({ status: 413, body: { ok: false, code: 'TOO_LARGE', message: FILE_TOO_LARGE_HERE } });
    // any other failure while reading is a plain refusal
    const broken = new ReadableStream<Uint8Array>({ pull: (c) => c.error(new Error('socket hang up at 10.0.0.7')) });
    expect(await handleUpload(api, 'apply', { get, body: broken, field: 'resume' }, { mode: 'upload', sameOrigin: isSameOrigin })).toEqual({ status: 400, body: { ok: false, code: 'BAD_REQUEST', message: FILE_UPLOAD_FAILED } });
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it('a file of more than 10 MB inside an allowed body is refused without the API', async () => {
    const api = fakeApi();
    expect((await uploadOne(api, 'apply', 'resume', new Blob([new Uint8Array(FILE_MAX_BYTES + 1)]))).status).toBe(413);
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it('takes exactly one file, in the part named `file`', async () => {
    const api = fakeApi();
    const cases: Array<[string, Array<[string, string | File]>]> = [
      ['two file parts', [['file', pdf('a.pdf')], ['file', pdf('b.pdf')]]],
      ['a second file under another name', [['file', pdf('a.pdf')], ['other', pdf('b.pdf')]]],
      ['a file under another name', [['upload', pdf()]]],
      ['a file under the field’s name', [['resume', pdf()]]],
      ['no file at all', [['file', 'just text']]],
      ['an empty file', [['file', pdf('empty.pdf', 0)]]],
    ];
    for (const [name, parts] of cases) {
      const res = await up(api, parts);
      expect(res.status, name).toBe(400);
      expect(res.body, name).toEqual({ ok: false, code: 'BAD_REQUEST', message: FILE_UPLOAD_FAILED });
    }
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it('sends nothing on but the file and the field key: other parts of the post are dropped', async () => {
    const api = fakeApi();
    const res = await up(api, [['file', pdf()], ['answers', '{"email":"ada@example.com"}'], ['url', 'https://evil.example/x']]);
    expect(res.status).toBe(200);
    expect(api.uploadFile.mock.calls[0]).toHaveLength(4);
    expect(JSON.stringify(api.uploadFile.mock.calls[0]!.slice(3))).not.toMatch(/evil|ada@/);
  });

  it('refuses a body that is not multipart, a missing or odd field key, and an odd form key', async () => {
    const api = fakeApi();
    const json = await handleUpload(api, 'apply', { get: sameSite({ 'content-type': 'application/json' }), body: new Response('{}').body, field: 'resume' }, { mode: 'upload', sameOrigin: isSameOrigin });
    expect(json.status).toBe(400);
    for (const field of [null, '', 'a b', '../x', 'x'.repeat(65), 'résumé']) expect((await up(api, [['file', pdf()]], { field })).status, String(field)).toBe(400);
    expect((await up(api, [['file', pdf()]], { key: 'Bad Key' })).status).toBe(404);
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it('a field key that is not a file field: the API refuses, and its words are shown', async () => {
    const api = fakeApi(async () => Promise.reject(apiError(422, 'VALIDATION_ERROR', { status: 422, code: 'VALIDATION_ERROR', message: 'Validation failed', details: { errors: { field: ['Not a file field of this form'] } } })));
    const res = await up(api, [['file', pdf()]], { field: 'email' });
    expect(api.uploadFile.mock.calls[0]![1]).toBe('email');
    expect(res).toEqual({ status: 422, body: { ok: false, code: 'FILE_REFUSED', message: 'Not a file field of this form' } });
  });

  it('the API’s refusals of size and type come back at the field, in its words when it has some for people', async () => {
    const refusing = (status: number, details?: unknown) => fakeApi(async () => Promise.reject(apiError(status, 'VALIDATION_ERROR', { details })));
    expect((await up(refusing(422, { errors: { file: ['Allowed: application/pdf, image/png'] } }), [['file', pdf()]])).body).toEqual({ ok: false, code: 'FILE_REFUSED', message: 'Allowed: application/pdf, image/png' });
    expect((await up(refusing(422, { errors: { file: 'The file is empty' } }), [['file', pdf()]])).body).toMatchObject({ message: 'The file is empty' });
    expect((await up(refusing(422), [['file', pdf()]])).body).toEqual({ ok: false, code: 'FILE_REFUSED', message: FILE_TYPE_REFUSED });
    expect(await up(refusing(413), [['file', pdf()]])).toEqual({ status: 413, body: { ok: false, code: 'TOO_LARGE', message: FILE_TOO_LARGE } });
    expect((await up(refusing(413, { errors: { file: ['Files can be up to 10 MB'] } }), [['file', pdf()]])).body).toMatchObject({ code: 'TOO_LARGE', message: 'Files can be up to 10 MB' });
  });

  it('too many uploads (429) says so', async () => {
    const res = await up(fakeApi(async () => Promise.reject(apiError(429, 'RATE_LIMITED', { message: 'Rate limit exceeded, retry in 600 seconds' }))), [['file', pdf()]]);
    expect(res).toEqual({ status: 429, body: { ok: false, code: 'RATE_LIMITED', message: FILE_RATE_LIMITED } });
  });

  it('a 500 from the API, a network failure or an answer that is not an upload: plain words, no internals', async () => {
    const failures = [
      fakeApi(async () => Promise.reject(apiError(500, 'INTERNAL', { message: 'File uploads are not available: storage is not configured', stack: 'at uploads.ts:82' }))),
      fakeApi(async () => Promise.reject(apiError(503, 'STORAGE_UNAVAILABLE', { message: 'Files cannot be checked right now.' }))),
      fakeApi(async () => Promise.reject(new TypeError('fetch failed: ECONNREFUSED 10.0.0.7:3800'))),
      fakeApi(async () => ({ id: 'x' }) as unknown as FormUpload),
      fakeApi(async () => ({ ...UPLOAD, size: 'big' }) as unknown as FormUpload),
    ];
    for (const api of failures) {
      const res = await up(api, [['file', pdf()]]);
      expect(res).toEqual({ status: 502, body: { ok: false, code: 'UPLOAD_FAILED', message: FILE_UPLOAD_FAILED } });
      expect(JSON.stringify(res)).not.toMatch(/storage|bucket|10\.0\.0\.7|ECONNREFUSED|uploads\.ts|configured/);
    }
    expect(mapUploadError(undefined).status).toBe(502);
    expect(mapUploadError(apiError(404, 'NOT_FOUND')).status).toBe(404);
  });

  it('the route’s address carries the form key and the field, encoded', () => {
    expect(uploadPath('apply', 'resume')).toBe('/api/forms/apply/files?field=resume');
    expect(uploadPath('a/b', 'x&y')).toBe('/api/forms/a%2Fb/files?field=x%26y');
  });
});

describe('the browser’s upload (XMLHttpRequest, for progress)', () => {
  /** A stand-in for XMLHttpRequest: records what is sent and lets the test answer. */
  class FakeXhr {
    static last: FakeXhr;
    upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    status = 0;
    responseText = '';
    method = '';
    url = '';
    body: FormData | null = null;
    headers: Record<string, string> = {};
    constructor() {
      FakeXhr.last = this;
    }
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(k: string, v: string) {
      this.headers[k] = v;
    }
    send(body: FormData) {
      this.body = body;
    }
    abort() {
      this.onabort?.();
    }
    answer(status: number, text: string) {
      this.status = status;
      this.responseText = text;
      this.onload?.();
    }
  }
  const start = (onProgress?: (n: number) => void) => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    try {
      return { handle: uploadFormFile('apply', 'resume', pdf(), onProgress), xhr: FakeXhr.last };
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it('posts the one file to this site’s route, reports progress, and resolves with the upload', async () => {
    const seen: number[] = [];
    const { handle, xhr } = start((n) => seen.push(n));
    expect([xhr.method, xhr.url]).toEqual(['POST', '/api/forms/apply/files?field=resume']);
    expect([...xhr.body!.keys()]).toEqual(['file']);
    expect((xhr.body!.get('file') as File).name).toBe('resume.pdf');
    xhr.upload.onprogress!({ lengthComputable: true, loaded: 300, total: 1200 });
    xhr.upload.onprogress!({ lengthComputable: true, loaded: 1200, total: 1200 });
    xhr.upload.onprogress!({ lengthComputable: false, loaded: 5, total: 0 });
    expect(seen).toEqual([25, 100]);
    xhr.answer(200, JSON.stringify({ ok: true, file: UPLOAD }));
    expect(await handle.done).toEqual({ ok: true, file: UPLOAD });
  });

  it('a refusal resolves with the route’s words, or the site’s own when there are none', async () => {
    const cases: Array<[number, string, string]> = [
      [422, JSON.stringify({ ok: false, code: 'FILE_REFUSED', message: 'Allowed: application/pdf, image/png' }), 'Allowed: application/pdf, image/png'],
      [429, JSON.stringify({ ok: false, code: 'RATE_LIMITED', message: FILE_RATE_LIMITED }), FILE_RATE_LIMITED],
      // a proxy or the framework answered before the route did (a body limit): no JSON
      [413, '<html>Request Entity Too Large</html>', FILE_TOO_LARGE],
      [429, '', FILE_RATE_LIMITED],
      [502, 'Bad Gateway', FILE_UPLOAD_FAILED],
      [500, '{"stack":"at uploads.ts:82"}', FILE_UPLOAD_FAILED],
      // a 200 that does not hold an upload is not an answer
      [200, JSON.stringify({ ok: true, file: { id: 'x' } }), FILE_UPLOAD_FAILED],
      [200, JSON.stringify({ ok: true }), FILE_UPLOAD_FAILED],
      [200, 'not json', FILE_UPLOAD_FAILED],
    ];
    for (const [status, text, message] of cases) {
      const { handle, xhr } = start();
      xhr.answer(status, text);
      expect(await handle.done, `${status} ${text.slice(0, 30)}`).toEqual({ ok: false, message });
    }
  });

  it('a lost connection says so, and Remove aborts quietly', async () => {
    const offline = start();
    offline.xhr.onerror!();
    expect(await offline.handle.done).toMatchObject({ ok: false, message: expect.stringMatching(/connection/) });
    const removed = start();
    removed.handle.abort();
    expect(await removed.handle.done).toEqual({ ok: false, message: '', aborted: true });
  });
});

describe('the form’s state with an uploaded file', () => {
  const second = (files: FormPayload['files']) => ({ ...initialState(definition, {}, files ?? 'off'), step: 'what', history: ['who'], answers: { name: 'Ada', email: 'ada@example.com', message: 'Hello' } });

  it('a required file field is satisfied by its upload, and the upload is the field’s answer, unchanged', () => {
    const missing = advance(definition, second('upload'));
    expect(missing.type).toBe('invalid');
    expect(Object.keys(missing.state.errors)).toEqual(['resume']);
    // an error like any other: at the field, not a sentence above the form
    expect(missing.state.errors.resume).not.toMatch(/cannot take files/);
    expect(alertMessage(definition, missing.state.errors, 'Please check the highlighted fields.', 'upload')).toBe('Please check the highlighted fields.');
    expect(hasControl(resume, 'upload')).toBe(true);
    expect(hasControl(resume, 'off')).toBe(false);
    expect(hasControl(resume, 'demo')).toBe(false);

    const done = advance(definition, answer(second('upload'), 'resume', UPLOAD));
    expect(done.type).toBe('submit');
    expect(submission(definition, done.state, {}).answers).toEqual({ name: 'Ada', email: 'ada@example.com', message: 'Hello', resume: UPLOAD });
  });

  it('only an upload is sent for a file field, and only where the site takes files', () => {
    for (const junk of ['C:\\fakepath\\resume.pdf', { id: 'x' }, { name: 'resume.pdf' }, 7]) {
      expect(submission(definition, answer(second('upload'), 'resume', junk), {}).answers).not.toHaveProperty('resume');
    }
    for (const mode of ['off', 'demo', undefined] as const) {
      expect(submission(definition, answer(second(mode), 'resume', UPLOAD), {}).answers).not.toHaveProperty('resume');
    }
  });
});

describe('the field on the page (upload)', () => {
  const onStep2 = (answers: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ ...form(), native: { returnTo: '/forms/apply', flash: { step: 'what', history: ['who'], answers: { name: 'Ada', email: 'ada@example.com', ...answers }, ...extra } } });

  it('is a labelled file input with its required mark, a live status line, and a multipart form', async () => {
    const html = await render(LoomworkForm, { form: onStep2() });
    expect(html).toMatch(/<form class="contact-form" method="post" action="\/api\/forms\/apply\/submit" enctype="multipart\/form-data"/);
    expect(html).toMatch(/<label for="lwf-apply-resume" class="form-label">\s*Resume<span class="required" aria-hidden="true">/);
    expect(html).toMatch(/<input id="lwf-apply-resume" class="form-upload__input" type="file" name="resume" data-lw-upload="resume" accept="application\/pdf,image\/png" required[^>]*aria-describedby="lwf-apply-resume-status"/);
    expect(html).toMatch(/<p id="lwf-apply-resume-status" class="form-upload__status" data-lw-upload-status aria-live="polite"><\/p>/);
    expect(html).not.toMatch(/data-lw-upload-attached|data-lw-upload-remove|data-lw-upload-progress|cannot take files|Demonstration only/);
  });

  it('a form without a file field, or on a site that does not take files, stays as it was (not multipart)', async () => {
    expect(await render(LoomworkForm, { form: { ...form(), definition: { ...definition, fields: definition.fields.filter((f) => f.type !== 'file'), steps: undefined, layout: 'single' } } })).not.toContain('enctype');
    for (const mode of ['off', 'demo'] as const) {
      const html = await render(LoomworkForm, { form: { ...form(mode), native: { returnTo: '/forms/apply', flash: { step: 'what', history: ['who'], answers: {} } } } });
      expect(html).not.toMatch(/enctype|data-lw-upload|name="resume"|_lw_files/);
    }
  });

  it('without JavaScript, a file attached on an earlier post is named, and can be replaced', async () => {
    const html = await render(LoomworkForm, { form: { ...onStep2({ resume: UPLOAD }, { errors: { message: 'This field is required' }, message: 'Please check the highlighted fields.' }), native: { ...onStep2({ resume: UPLOAD }).native, flash: { step: 'what', history: ['who'], answers: { name: 'Ada', email: 'ada@example.com', resume: UPLOAD }, errors: { message: 'This field is required' } }, files: 'signed.token' } } });
    expect(html).toContain('<p id="lwf-apply-resume-attached" class="form-help" data-lw-upload-attached>Attached: resume.pdf (34 KB). Choose another file to replace it.</p>');
    // the input is still there, no longer required, and described by what is attached
    expect(html).toMatch(/<input id="lwf-apply-resume"[^>]*type="file" name="resume"[^>]*aria-describedby="lwf-apply-resume-attached lwf-apply-resume-status"/);
    expect(/<input id="lwf-apply-resume"[^>]*>/.exec(html)![0]).not.toContain('required');
    // the upload travels to the next post in the signed field, never in the state the browser writes
    expect(html).toMatch(new RegExp(`<input type="hidden" name="${FILES_FIELD}" value="signed\\.token"\\s*/?>`));
    expect(/name="_lw_state" value="([^"]*)"/.exec(html)![1]).not.toMatch(/resume|up_1|files\.example/);
  });

  it('a refusal is shown at the field, linked to the input', async () => {
    const html = await render(LoomworkForm, { form: onStep2({}, { errors: { resume: FILE_TYPE_REFUSED }, message: 'Please check the highlighted fields.' }) });
    expect(html).toMatch(/<input id="lwf-apply-resume"[^>]*aria-invalid="true"[^>]*aria-describedby="lwf-apply-resume-error lwf-apply-resume-status"/);
    expect(html).toContain(`<p id="lwf-apply-resume-error" class="form-error">${FILE_TYPE_REFUSED}</p>`);
  });

  it('the upload’s address is never on the page: not as a link, not as a source, not as text', async () => {
    for (const url of ['javascript:alert(document.domain)', 'https://evil.example/steal?c=', 'data:text/html,<script>alert(1)</script>', '//evil.example/x']) {
      const hostile = { ...UPLOAD, url, name: '<img src=x onerror=alert(1)>.pdf', type: 'text/html"><script>alert(2)</script>' };
      const html = await render(LoomworkForm, { form: { ...onStep2({ resume: hostile }), native: { returnTo: '/forms/apply', flash: { step: 'what', history: ['who'], answers: { resume: hostile } }, files: 'signed.token' } } });
      expect(html, url).not.toMatch(/javascript:|evil\.example|data:text|<script|<img src=x/);
      expect(html).not.toMatch(/<a [^>]*href=[^>]*>[^<]*\.pdf/);
      // the name is text, escaped
      expect(html).toContain('Attached: &lt;img src=x onerror=alert(1)>.pdf (34 KB).');
    }
  });
});

describe('without JavaScript: the multipart post', () => {
  function jar(r: NativeResult) {
    const out: Record<string, string> = {};
    for (const c of r.cookies) {
      const [pair] = c.split(';');
      const [k, ...v] = pair!.split('=');
      if (!/Max-Age=0/.test(c)) out[k!] = v.join('=');
    }
    return (name: string) => out[name];
  }
  const submitApi = (submit?: (key: string, body: unknown) => Promise<unknown>) => ({ submit: vi.fn(submit ?? (async () => ({ received: true, ending: null }))) }) as unknown as FormsApi & { submit: ReturnType<typeof vi.fn> };

  /** A post as the route hands it over: read (capped), parsed, files apart. */
  async function post(parts: Array<[string, string | File]>, o: { api?: ReturnType<typeof submitApi>; uploads?: ReturnType<typeof fakeApi>; site?: FormPayload } = {}) {
    const site = o.site ?? form();
    const req = await multipart([...parts, ['_lw_return', '/forms/apply']]);
    const posted = await readFormPost(req, nativeBodyMax(site.definition, site.files ?? 'off'));
    if (posted === 'too_large' || !posted) throw new Error(`not read: ${String(posted)}`);
    const api = o.api ?? submitApi();
    const uploads = o.uploads ?? fakeApi();
    const r = await handleNativeSubmit(api, 'apply', posted.fields, {
      secret: SECRET,
      get: sameSite(),
      url: 'http://site.test/api/forms/apply/submit',
      loadForm: async () => site,
      files: posted.files,
      upload: (field, file) => uploadOne(uploads, 'apply', field, file, { visitorIp: '203.0.113.9' }),
    });
    const flash = await readFlash(SECRET, 'apply', jar(r));
    const page = flash ? (await withNative({ f: site }, '/forms/apply', SECRET, jar(r))).forms.f : site;
    return { r, flash, api, uploads, page, html: flash ? await render(LoomworkForm, { form: page }) : '' };
  }
  const state = (s: Record<string, unknown>) => JSON.stringify(s);
  const STEP2 = { step: 'what', history: ['who'], answers: { name: 'Ada', email: 'ada@example.com' }, started_token: 'st' };

  it('a required file on step two of a form: uploaded first, then submitted with the upload as the answer', async () => {
    // step one: no file yet
    const one = await post([['name', 'Ada'], ['email', 'ada@example.com'], ['_lw_state', state({ step: 'who', started_token: 'st' })]]);
    expect(one.flash!.step).toBe('what');
    expect(one.uploads.uploadFile).not.toHaveBeenCalled();
    expect(one.html).toMatch(/<input id="lwf-apply-resume"[^>]*type="file" name="resume"/);
    // step two: the file and the message
    const carried = /name="_lw_state" value="([^"]*)"/.exec(one.html)![1]!.replace(/&quot;/g, '"');
    const two = await post([['resume', pdf()], ['message', 'Hello'], ['_lw_state', carried]]);
    expect(two.uploads.uploadFile).toHaveBeenCalledTimes(1);
    expect(two.uploads.uploadFile.mock.calls[0]!.slice(0, 2)).toEqual(['apply', 'resume']);
    expect(two.uploads.uploadFile.mock.calls[0]![3]).toEqual({ filename: 'resume.pdf', visitorIp: '203.0.113.9' });
    expect(two.api.submit).toHaveBeenCalledTimes(1);
    expect((two.api.submit.mock.calls[0]![1] as { answers: unknown }).answers).toEqual({ name: 'Ada', email: 'ada@example.com', message: 'Hello', resume: { ...UPLOAD, size: 1200 } });
    expect(two.flash!.ending).toEqual({ title: 'Thanks!', message: 'We will be in touch.' });
    expect(two.r.location).not.toMatch(/resume|files\.example/);
  });

  it('without the file the step is shown again with the error at the field, and nothing is submitted', async () => {
    const { flash, api, html, uploads } = await post([['resume', pdf('', 0)], ['message', 'Hello'], ['_lw_state', state(STEP2)]]);
    expect(uploads.uploadFile).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
    expect(Object.keys(flash!.errors!)).toEqual(['resume']);
    expect(flash!.message).toBe('Please check the highlighted fields.');
    expect(html).toMatch(/<input id="lwf-apply-resume"[^>]*aria-invalid="true"/);
    expect(html).toContain('lwf-apply-resume-error');
  });

  it('a step that fails keeps the uploaded file: the page names it, and the next post carries it signed', async () => {
    const first = await post([['resume', pdf()], ['message', ''], ['_lw_state', state(STEP2)]]);
    expect(first.api.submit).not.toHaveBeenCalled();
    expect(Object.keys(first.flash!.errors!)).toEqual(['message']);
    expect(first.flash!.answers!.resume).toEqual({ ...UPLOAD, size: 1200 });
    expect(first.html).toContain('data-lw-upload-attached>Attached: resume.pdf (1 KB). Choose another file to replace it.</p>');
    const token = new RegExp(`name="${FILES_FIELD}" value="([^"]+)"`).exec(first.html)![1]!;
    expect(await readFiles(SECRET, 'apply', token)).toEqual({ resume: { ...UPLOAD, size: 1200 } });
    const carried = /name="_lw_state" value="([^"]*)"/.exec(first.html)![1]!.replace(/&quot;/g, '"');
    expect(carried).not.toMatch(/resume|up_1/);

    // the next post brings no new file: the one attached is the answer
    const second = await post([['resume', pdf('', 0)], ['message', 'Hello'], ['_lw_state', carried], [FILES_FIELD, token]]);
    expect(second.uploads.uploadFile).not.toHaveBeenCalled();
    expect((second.api.submit.mock.calls[0]![1] as { answers: Record<string, unknown> }).answers.resume).toEqual({ ...UPLOAD, size: 1200 });

    // or another file replaces it
    const replaced = await post([['resume', pdf('newer.pdf', 900)], ['message', 'Hello'], ['_lw_state', carried], [FILES_FIELD, token]]);
    expect((replaced.api.submit.mock.calls[0]![1] as { answers: Record<string, unknown> }).answers.resume).toMatchObject({ name: 'newer.pdf', size: 900 });
  });

  it('a file the API refuses is an error at the field; a file attached before stays attached', async () => {
    const refusing = fakeApi(async () => Promise.reject(apiError(422, 'VALIDATION_ERROR', { details: { errors: { file: ['Allowed: application/pdf, image/png'] } } })));
    const token = await signFiles(SECRET, 'apply', { resume: UPLOAD });
    const { flash, api, html } = await post([['resume', pdf('cv.pdf')], ['message', 'Hello'], ['_lw_state', state(STEP2)], [FILES_FIELD, token]], { uploads: refusing });
    expect(api.submit).not.toHaveBeenCalled();
    expect(flash!.errors).toEqual({ resume: 'Allowed: application/pdf, image/png' });
    expect(flash!.answers!.resume).toEqual(UPLOAD);
    expect(flash!.answers!.message).toBe('Hello');
    expect(html).toContain('<p id="lwf-apply-resume-error" class="form-error">Allowed: application/pdf, image/png</p>');
    expect(html).toContain('Attached: resume.pdf (34 KB).');
  });

  it('the courtesy checks run on the server too: a wrong type or 429 or 500 never reaches submit', async () => {
    const wrong = await post([['resume', pdf('run.exe', 100, 'application/x-msdownload')], ['message', 'Hello'], ['_lw_state', state(STEP2)]]);
    expect(wrong.uploads.uploadFile).not.toHaveBeenCalled();
    expect(wrong.flash!.errors).toEqual({ resume: FILE_TYPE_REFUSED });
    const limited = await post([['resume', pdf()], ['message', 'Hello'], ['_lw_state', state(STEP2)]], { uploads: fakeApi(async () => Promise.reject(apiError(429, 'RATE_LIMITED'))) });
    expect(limited.flash!.errors).toEqual({ resume: FILE_RATE_LIMITED });
    const broken = await post([['resume', pdf()], ['message', 'Hello'], ['_lw_state', state(STEP2)]], { uploads: fakeApi(async () => Promise.reject(apiError(500, 'INTERNAL', { message: 'storage is not configured' }))) });
    expect(broken.flash!.errors).toEqual({ resume: FILE_UPLOAD_FAILED });
    expect(JSON.stringify(broken.flash)).not.toMatch(/storage|bucket|10\.0\.0\.7/);
    for (const r of [wrong, limited, broken]) expect(r.api.submit).not.toHaveBeenCalled();
  });

  it('reads exactly one file per file field of the step: other file parts are dropped', async () => {
    const { uploads, api } = await post([['resume', pdf('first.pdf')], ['resume', pdf('second.pdf')], ['message', pdf('sneaky.pdf')], ['other', pdf('other.pdf')], ['file', pdf('file.pdf')], ['message', 'Hello'], ['_lw_state', state(STEP2)]]);
    expect(uploads.uploadFile).toHaveBeenCalledTimes(1);
    expect(uploads.uploadFile.mock.calls[0]![3]).toMatchObject({ filename: 'first.pdf' });
    expect((api.submit.mock.calls[0]![1] as { answers: Record<string, unknown> }).answers.message).toBe('Hello');
    // a file for a field of another step is not uploaded either
    const early = await post([['resume', pdf()], ['name', 'Ada'], ['email', 'ada@example.com'], ['_lw_state', state({ step: 'who' })]]);
    expect(early.uploads.uploadFile).not.toHaveBeenCalled();
    expect(early.flash!.answers).not.toHaveProperty('resume');
  });

  it('an upload smuggled into the state the browser writes is ignored', async () => {
    const smuggled = { ...STEP2, answers: { ...STEP2.answers, resume: { ...UPLOAD, url: 'https://evil.example/somebody-elses-file.pdf' } } };
    const { api, flash } = await post([['message', 'Hello'], ['_lw_state', state(smuggled)]]);
    expect(api.submit).not.toHaveBeenCalled();
    expect(Object.keys(flash!.errors!)).toEqual(['resume']);
    expect(JSON.stringify(flash)).not.toContain('evil.example');
    expect(nativeState(form(), new URLSearchParams([['_lw_state', state(smuggled)]])).state.answers).not.toHaveProperty('resume');
    expect(nativeStateValue(form(), { ...initialState(definition, {}, 'upload'), answers: { name: 'Ada', resume: UPLOAD } })).toBe('{"step":"who","answers":{"name":"Ada"},"started_token":"st"}');
  });

  it('a tampered `_lw_files`, one signed for another form or with another secret, or a junk one: no file', async () => {
    const good = await signFiles(SECRET, 'apply', { resume: UPLOAD });
    expect(await readFiles(SECRET, 'apply', good)).toEqual({ resume: UPLOAD });
    const [payload, signature] = good.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ resume: { ...UPLOAD, url: 'https://evil.example/x.pdf' } })).toString('base64url');
    const bad = [
      `${forged}.${signature}`,
      `${payload}.${signature.slice(0, -2)}AA`,
      await signFiles(SECRET, 'other-form', { resume: UPLOAD }),
      await signFiles('another-secret', 'apply', { resume: UPLOAD }),
      payload,
      '.',
      'not a token',
      `${'x'.repeat(30_000)}.${signature}`,
    ];
    for (const token of bad) {
      expect(await readFiles(SECRET, 'apply', token), token.slice(0, 40)).toEqual({});
      const { api, flash } = await post([['message', 'Hello'], ['_lw_state', state(STEP2)], [FILES_FIELD, token]]);
      expect(api.submit).not.toHaveBeenCalled();
      expect(Object.keys(flash!.errors!)).toEqual(['resume']);
    }
    // a signed value that holds something else than an upload, or an upload for a field that is not a file field
    expect(await readFiles(SECRET, 'apply', await signFiles(SECRET, 'apply', { resume: { id: 'x' } as unknown as FormUpload }))).toEqual({});
    const elsewhere = await signFiles(SECRET, 'apply', { message: UPLOAD });
    expect(nativeState(form(), new URLSearchParams([['_lw_state', state(STEP2)], ['message', 'Hello']]), await readFiles(SECRET, 'apply', elsewhere)).state.answers.message).toBe('Hello');
    // a flash signature is not a files signature (the two are kept apart)
    const flashLike = await post([['name', 'Ada'], ['email', 'ada@example.com'], ['_lw_state', state({ step: 'who' })]]);
    const cookie = flashLike.r.cookies[0]!.split(';')[0]!.split('=').slice(1).join('=');
    expect(await readFiles(SECRET, 'apply', cookie)).toEqual({});
  });

  it('where the site does not take files, a posted file is never uploaded and the form says why it cannot be sent', async () => {
    for (const mode of ['off', 'demo'] as const) {
      const token = await signFiles(SECRET, 'apply', { resume: UPLOAD });
      const { uploads, api, flash } = await post([['resume', pdf()], ['message', 'Hello'], ['_lw_state', state(STEP2)], [FILES_FIELD, token]], { site: form(mode) });
      expect(uploads.uploadFile).not.toHaveBeenCalled();
      expect(api.submit).not.toHaveBeenCalled();
      expect(flash!.message).toMatch(mode === 'demo' ? /only demonstrates the file picker/ : /cannot take files/);
      expect(flash!.answers).not.toHaveProperty('resume');
    }
  });

  it('the post is read within a cap that follows the form’s file fields, and refused beyond it', async () => {
    expect(nativeBodyMax(definition, 'upload')).toBe(NATIVE_BODY_MAX + FILE_MAX_BYTES);
    expect(nativeBodyMax(definition, 'off')).toBe(NATIVE_BODY_MAX);
    expect(nativeBodyMax(definition, 'demo')).toBe(NATIVE_BODY_MAX);
    expect(nativeBodyMax(null, 'upload')).toBe(NATIVE_BODY_MAX);
    const req = await multipart([['resume', pdf('big.pdf', NATIVE_BODY_MAX + 10)], ['message', 'Hello']]);
    // a site that does not take files reads no more than a form without files needs
    expect(await readFormPost(req, nativeBodyMax(definition, 'off'))).toBe('too_large');
    const undeclared = { get: sameSite({ 'content-type': req.get('content-type')! }), body: new Response(req.bytes).body };
    expect(await readFormPost(undeclared, nativeBodyMax(definition, 'off'))).toBe('too_large');
    // not a form body at all
    expect(await readFormPost({ get: sameSite({ 'content-type': 'application/json' }), body: new Response('{}').body }, 1000)).toBeNull();
    expect(await parseForm(new Uint8Array([1, 2, 3]), 'multipart/form-data; boundary=x')).toBeNull();
    // urlencoded posts are read by the same bounded path
    const plain = await readFormPost({ get: sameSite({ 'content-type': 'application/x-www-form-urlencoded' }), body: new Response('email=a%40b.co&x=1').body }, 1000);
    expect(plain && plain !== 'too_large' && plain.fields.get('email')).toBe('a@b.co');
  });
});
