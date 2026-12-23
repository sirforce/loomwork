/** Spec 081, 3.4: a file answer is accepted only when its object is in storage. Through HTTP, real database. */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { runnerIo } from '../../src/modules/forms/runner.js';
import { signStartedToken } from '../../src/modules/forms/tokens.js';
import { createOrganization, memoryStorage } from './fixtures.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import { resetAutoreplyLimits } from '../../src/modules/forms/autoreply-limit.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

const definition = {
  version: 1,
  layout: 'single',
  fields: [
    { key: 'email', type: 'email', required: true },
    { key: 'cv', type: 'file', label: 'CV', required: true, accept: ['application/pdf'] },
    { key: 'photo', type: 'file', label: 'Photo' },
  ],
};
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const AGAIN = ['Please upload the file again'];

describe('File answers and storage (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let read: string;
  let write: string;
  let storage: ReturnType<typeof memoryStorage>;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    runnerIo.sleep = async () => {};
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    add.mockClear();
    resetVisitorLimits();
    resetAutoreplyLimits();
    storage = memoryStorage();
    resetStorageDriver(storage.driver);
    orgId = (await createOrganization('fu')).id;
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
    vi.stubEnv('FORMS_TOKEN_SECRET', 'test-secret');
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-change-in-production-32chars');
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'e1' }), { status: 200 }));
  });
  afterEach(() => {
    resetStorageDriver();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const admin = (path: string, body: object = {}) => request(app.server).post(`/v2/admin/forms${path}`).set({ authorization: `Bearer ${write}` }).send(body);
  const upload = (key: string, field: string, buf: Buffer, name: string) => request(app.server).post(`/v2/forms/${key}/files/?auth_token=${read}&field=${field}`).attach('file', buf, name);
  const started = (formId: string) => signStartedToken(formId, Date.now() - 60_000, 'test-secret');
  const submit = (key: string, formId: string, answers: object, more: object = {}) =>
    request(app.server).post(`/v2/forms/${key}/submissions/?auth_token=${read}`).send({ answers, started_token: started(formId), ...more });
  const saveDraft = (key: string, body: object) => request(app.server).post(`/v2/forms/${key}/drafts/?auth_token=${read}`).send(body);

  async function publishedForm(key = 'jobs', settings: object = {}) {
    const created = await admin('/', { key, name: key, definition, settings });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;
    expect((await admin(`/${id}/publish/`)).status).toBe(200);
    return id;
  }
  const uploaded = async (key = 'jobs', field = 'cv', buf = pdf, name = 'My CV.pdf') => {
    const res = await upload(key, field, buf, name);
    expect(res.status).toBe(201);
    return res.body.data as { id: string; name: string; size: number; type: string; url: string };
  };

  it('accepts a file that was uploaded, and keeps what storage says about it', async () => {
    const formId = await publishedForm();
    const file = await uploaded();
    // What the visitor says about the size does not count
    const res = await submit('jobs', formId, { email: 'a@example.com', cv: { ...file, size: 1, type: 'text/html', name: 'evil.html' } });
    expect(res.status).toBe(202);
    const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId } });
    expect((row.answers as { cv: object }).cv).toEqual({ id: file.id, name: 'My_CV.pdf', type: 'application/pdf', size: pdf.length, url: file.url });
  });

  it('refuses a well-shaped answer whose file was never uploaded', async () => {
    const formId = await publishedForm();
    const real = await uploaded();
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const never = { id, name: 'cv.pdf', size: 10, type: 'application/pdf', url: real.url.replace(real.id, id).replace(real.name, 'cv.pdf') };
    const res = await submit('jobs', formId, { email: 'a@example.com', cv: never });
    expect(res.status).toBe(422);
    expect(res.body.details.errors).toEqual({ cv: AGAIN });
    expect(await prisma.formSubmission.count({ where: { formId } })).toBe(0);
    // The right id with another name is another object
    const renamed = await submit('jobs', formId, { email: 'a@example.com', cv: { ...real, url: real.url.replace(real.name, 'other.pdf') } });
    expect(renamed.status).toBe(422);
    expect(renamed.body.details.errors).toEqual({ cv: AGAIN });
    // The real one goes through
    expect((await submit('jobs', formId, { email: 'a@example.com', cv: real })).status).toBe(202);
  });

  it('refuses a file that was removed from storage after it was uploaded', async () => {
    const formId = await publishedForm();
    const file = await uploaded();
    storage.files.clear();
    const res = await submit('jobs', formId, { email: 'a@example.com', cv: file });
    expect(res.status).toBe(422);
    expect(res.body.details.errors).toEqual({ cv: AGAIN });
  });

  it('refuses the upload of another form, of another environment, and addresses that leave the form\'s folder', async () => {
    const formId = await publishedForm('jobs');
    const otherId = await publishedForm('other');
    const elsewhere = await uploaded('other');
    const mine = await uploaded('jobs');
    expect(storage.files.size).toBe(2);
    const bad: unknown[] = [
      elsewhere,
      // The other form's object under this form's address shape
      { ...elsewhere, url: elsewhere.url.replace(otherId, formId) },
      { ...mine, url: mine.url.replace(orgId, 'another-environment') },
      { ...mine, url: mine.url.replace(`/${mine.name}`, `/../../${otherId}/${elsewhere.id}/${elsewhere.name}`) },
      { ...mine, url: `${mine.url}/../x.pdf` },
      { ...mine, url: `${mine.url}?x=1` },
      { ...mine, url: `${mine.url}#x` },
      { ...mine, url: mine.url.replace(mine.name, '..') },
      { ...mine, url: mine.url.replace(mine.name, '%2e%2e%2fx.pdf') },
      { ...mine, url: mine.url.replace('http://blob.test', 'http://evil.example') },
      { ...mine, id: elsewhere.id },
      { ...mine, id: mine.id.toUpperCase() },
      { ...mine, url: 42 },
      { id: mine.id },
      mine.url,
      [mine],
      null,
    ];
    for (const cv of bad) {
      resetVisitorLimits();
      const res = await submit('jobs', formId, { email: 'a@example.com', cv });
      expect(res.status, JSON.stringify(cv)).toBe(422);
      expect(Object.keys(res.body.details.errors), JSON.stringify(cv)).toEqual(['cv']);
    }
    expect(await prisma.formSubmission.count({ where: { formId } })).toBe(0);
  });

  it('checks every file field, and names the one that is missing', async () => {
    const formId = await publishedForm();
    const cv = await uploaded();
    const photo = await uploaded('jobs', 'photo', png, 'me.png');
    storage.files.delete([...storage.files.keys()].find((k) => k.includes(photo.id))!);
    const res = await submit('jobs', formId, { email: 'a@example.com', cv, photo });
    expect(res.status).toBe(422);
    expect(res.body.details.errors).toEqual({ photo: AGAIN });
  });

  it('keeps a file in a saved draft, and submits it after resuming', async () => {
    const formId = await publishedForm('jobs', { save_and_continue: true });
    const file = await uploaded();
    const saved = await saveDraft('jobs', { answers: { cv: file } });
    expect(saved.status).toBe(201);
    const resumed = await request(app.server).get(`/v2/forms/jobs/drafts/${saved.body.data.resume_token}/?auth_token=${read}`);
    expect(resumed.body.data.answers.cv).toEqual(file);
    const res = await submit('jobs', formId, { ...resumed.body.data.answers, email: 'a@example.com' }, { resume_token: saved.body.data.resume_token });
    expect(res.status).toBe(202);
    expect(((await prisma.formSubmission.findFirstOrThrow({ where: { formId } })).answers as { cv: { url: string } }).cv.url).toBe(file.url);

    // A draft cannot hold a file that is not there either
    const never = await saveDraft('jobs', { answers: { cv: { ...file, id: '0f8fad5b-d9cb-469f-a165-70867728950e', url: file.url.replace(file.id, '0f8fad5b-d9cb-469f-a165-70867728950e') } } });
    expect(never.status).toBe(422);
    expect(never.body.details.errors).toEqual({ cv: AGAIN });
  });

  it('when storage cannot be reached: says so, stores nothing, blames nobody, and works again afterwards', async () => {
    const formId = await publishedForm('jobs', { save_and_continue: true });
    const file = await uploaded();
    const head = storage.driver.head;
    storage.driver.head = async () => {
      throw Object.assign(new Error('connect ETIMEDOUT 10.0.0.9:443 secret-account-name'), { name: 'TimeoutError' });
    };
    for (let i = 0; i < 4; i++) {
      const res = await submit('jobs', formId, { email: 'a@example.com', cv: file });
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ code: 'STORAGE_UNAVAILABLE', message: 'Files cannot be checked right now. Please try again in a moment.' });
      expect(JSON.stringify(res.body)).not.toMatch(/ETIMEDOUT|secret-account-name|10\.0\.0\.9/);
      expect(res.body.details?.errors).toBeUndefined();
    }
    expect((await saveDraft('jobs', { answers: { cv: file } })).status).toBe(503);
    expect(await prisma.formSubmission.count({ where: { formId } })).toBe(0);
    expect(await prisma.formDraft.count({ where: { formId } })).toBe(0);
    // With storage back, the same answers are taken
    storage.driver.head = head;
    expect((await submit('jobs', formId, { email: 'a@example.com', cv: file })).status).toBe(202);
  });

  it('a form without file answers never asks storage', async () => {
    const formId = await publishedForm();
    let asked = 0;
    const head = storage.driver.head;
    storage.driver.head = async (key: string) => {
      asked++;
      return head(key);
    };
    const res = await submit('jobs', formId, { email: 'a@example.com' });
    expect(res.status).toBe(422); // cv is required
    expect(asked).toBe(0);
  });

  it('with no storage configured, a file answer is refused as before', async () => {
    const formId = await publishedForm();
    const file = await uploaded();
    resetStorageDriver(null);
    const res = await submit('jobs', formId, { email: 'a@example.com', cv: file });
    expect(res.status).toBe(422);
    expect(res.body.details.errors).toEqual({ cv: AGAIN });
    expect(await prisma.formSubmission.count({ where: { formId } })).toBe(0);
  });
});
