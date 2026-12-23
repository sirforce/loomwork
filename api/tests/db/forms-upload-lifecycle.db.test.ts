/** Spec 082: the life of a form upload. Records, the sweep, expiry, reconcile, prompt deletes and the download. */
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
import { sweepAllFormUploads, sweepFormUploads, graceHours } from '../../src/modules/forms/upload-sweep.js';
import { processFormUploadSweep, sweepSchedule } from '../../src/jobs/form-upload-sweep/index.js';
import { pruneRetention, setRetention } from '../../src/modules/retention/retention.service.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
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
    { key: 'cv', type: 'file', label: 'CV' },
    { key: 'photo', type: 'file', label: 'Photo' },
  ],
};
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
type Uploaded = { id: string; name: string; size: number; type: string; url: string };
const NOTHING = { count: 0, bytes: 0 };

describe('The life of a form upload (database)', () => {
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
    resetStorageDriver(storage.driver as never);
    orgId = (await createOrganization('ul')).id;
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
    vi.stubEnv('FORMS_TOKEN_SECRET', 'test-secret');
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-change-in-production-32chars');
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'e1' }), { status: 200 }));
  });
  afterEach(() => {
    resetStorageDriver();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const auth = (key = write) => ({ authorization: `Bearer ${key}` });
  const person = (email: string, role: string) => ({ 'x-loomwork-actor': email, 'x-loomwork-actor-id': `usr_${email.split('@')[0]}`, 'x-loomwork-actor-role': role });
  const admin = {
    get: (path: string, headers: object = {}) => request(app.server).get(`/v2/admin/forms${path}`).set({ ...auth(), ...headers }),
    post: (path: string, body: object = {}, headers: object = {}) => request(app.server).post(`/v2/admin/forms${path}`).set({ ...auth(), ...headers }).send(body),
    delete: (path: string) => request(app.server).delete(`/v2/admin/forms${path}`).set(auth()),
  };
  const started = (formId: string) => signStartedToken(formId, Date.now() - 60_000, 'test-secret');

  async function publishedForm(key = 'jobs', settings: object = {}, key2 = write) {
    const created = await request(app.server).post('/v2/admin/forms/').set(auth(key2)).send({ key, name: key, definition, settings });
    expect(created.status, created.text).toBe(201);
    const id = created.body.data.id as string;
    expect((await request(app.server).post(`/v2/admin/forms/${id}/publish/`).set(auth(key2)).send({})).status).toBe(200);
    return id;
  }
  const upload = async (key = 'jobs', field = 'cv', buf = pdf, name = 'My CV.pdf', readKey = read): Promise<Uploaded> => {
    resetVisitorLimits();
    const res = await request(app.server).post(`/v2/forms/${key}/files/?auth_token=${readKey}&field=${field}`).attach('file', buf, name);
    expect(res.status, res.text).toBe(201);
    return res.body.data;
  };
  const submit = async (key: string, formId: string, answers: object, readKey = read) => {
    resetVisitorLimits();
    const res = await request(app.server).post(`/v2/forms/${key}/submissions/?auth_token=${readKey}`).send({ answers, started_token: started(formId) });
    expect(res.status, res.text).toBe(202);
    return (await prisma.formSubmission.findFirstOrThrow({ where: { formId }, orderBy: { createdAt: 'desc' } })).id;
  };
  const later = (hours = 25) => new Date(Date.now() + hours * HOUR);
  const keyOf = (file: Uploaded) => [...storage.files.keys()].find((k) => k.includes(file.id));
  const stored = (file: Uploaded) => keyOf(file) !== undefined;
  const record = (file: Uploaded) => prisma.formUpload.findUnique({ where: { id: file.id } });
  const answersOf = async (id: string) => (await prisma.formSubmission.findUniqueOrThrow({ where: { id } })).answers as Record<string, any>;
  /** An object in storage as one was made before uploads were recorded */
  const legacy = async (formId: string, name = 'old.pdf', organizationId = orgId) => {
    const id = crypto.randomUUID();
    const key = `${organizationId}/form-uploads/${formId}/${id}/${name}`;
    await storage.driver.put(key, pdf, 'application/pdf');
    return { id, name, size: pdf.length, type: 'application/pdf', url: storage.driver.publicUrl(key) } as Uploaded;
  };

  describe('the record', () => {
    it('is written with the upload, and the object is stored as a private download', async () => {
      const formId = await publishedForm();
      const file = await upload();
      expect(await record(file)).toMatchObject({ id: file.id, organizationId: orgId, formId, field: 'cv', name: 'My_CV.pdf', type: 'application/pdf', size: pdf.length, storageKey: keyOf(file) });
      expect(storage.files.get(keyOf(file)!)!.options).toEqual({
        contentDisposition: 'attachment; filename="My_CV.pdf"',
        contentTypeOptions: 'nosniff',
        contentSecurityPolicy: "default-src 'none'; sandbox",
        cacheControl: 'private, no-store',
      });
    });

    it('an upload whose record cannot be written is taken out of storage again, and fails', async () => {
      await publishedForm();
      vi.spyOn(prisma.formUpload, 'create').mockRejectedValueOnce(new Error('connection lost to db-host-7'));
      const res = await request(app.server).post(`/v2/forms/jobs/files/?auth_token=${read}&field=cv`).attach('file', pdf, 'cv.pdf');
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ code: 'UPLOAD_NOT_RECORDED' });
      expect(JSON.stringify(res.body)).not.toContain('db-host-7');
      expect(storage.files.size).toBe(0);
      expect(await prisma.formUpload.count()).toBe(0);
    });
  });

  describe('the sweep', () => {
    it('removes an upload nothing uses, after the grace time and not before', async () => {
      await publishedForm();
      const file = await upload();
      const early = await sweepFormUploads(orgId, { now: later(23) });
      expect(early.unused_deleted).toEqual(NOTHING);
      expect(stored(file)).toBe(true);

      const r = await sweepFormUploads(orgId, { now: later(25) });
      expect(r).toEqual({
        dry_run: false,
        unused_deleted: { count: 1, bytes: pdf.length },
        expired: NOTHING,
        objects_without_record_deleted: NOTHING,
        objects_without_record_adopted: NOTHING,
        records_without_object_removed: NOTHING,
        answers_marked_missing: 0,
        failed: 0,
        stopped_early: false,
      });
      expect(stored(file)).toBe(false);
      expect(await record(file)).toBeNull();
    });

    it('keeps what a response uses, what only a draft uses, and what a response sent back for changes uses', async () => {
      const formId = await publishedForm('jobs', { save_and_continue: true });
      const sent = await upload();
      const drafted = await upload('jobs', 'photo', png, 'me.png');
      const inChanges = await upload('jobs', 'cv', pdf, 'second.pdf');
      const unused = await upload('jobs', 'cv', pdf, 'never.pdf');
      const submissionId = await submit('jobs', formId, { email: 'a@example.com', cv: sent });
      const draft = await request(app.server).post(`/v2/forms/jobs/drafts/?auth_token=${read}`).send({ answers: { photo: drafted } });
      expect(draft.status).toBe(201);
      // A response a reviewer sent back: its draft is tied to a response that is not partial, and holds a new file
      await prisma.formDraft.create({ data: { formId, tokenHash: 'changes-draft', submissionId, answers: { email: 'a@example.com', cv: inChanges }, expiresAt: new Date(Date.now() + 30 * DAY) } });

      const r = await sweepFormUploads(orgId, { now: later() });
      expect(r.unused_deleted).toEqual({ count: 1, bytes: pdf.length });
      expect([stored(sent), stored(drafted), stored(inChanges), stored(unused)]).toEqual([true, true, true, false]);
      expect(await prisma.formUpload.count()).toBe(3);
      expect(r.answers_marked_missing).toBe(0);
    });

    it('removes a file that was replaced before sending, and keeps the one that was sent', async () => {
      const formId = await publishedForm();
      const first = await upload('jobs', 'cv', pdf, 'first.pdf');
      const second = await upload('jobs', 'cv', pdf, 'second.pdf');
      await submit('jobs', formId, { email: 'a@example.com', cv: second });
      // Not yet: the first could still be on its way into a form
      await sweepFormUploads(orgId, { now: later(2) });
      expect(stored(first)).toBe(true);
      await sweepFormUploads(orgId, { now: later() });
      expect([stored(first), stored(second)]).toEqual([false, true]);
    });

    it('removes the files of a draft that expired', async () => {
      const formId = await publishedForm('jobs', { save_and_continue: true });
      const file = await upload();
      await request(app.server).post(`/v2/forms/jobs/drafts/?auth_token=${read}`).send({ answers: { cv: file } });
      await sweepFormUploads(orgId, { now: later() });
      expect(stored(file)).toBe(true);
      await prisma.formDraft.deleteMany({ where: { formId } });
      await sweepFormUploads(orgId, { now: later() });
      expect(stored(file)).toBe(false);
    });

    it('a dry run reports the same and changes nothing', async () => {
      const formId = await publishedForm();
      const unused = await upload();
      const orphan = await legacy(formId);
      const kept = await legacy(formId, 'kept.pdf');
      const gone = await upload('jobs', 'photo', png, 'me.png');
      const id = await submit('jobs', formId, { email: 'a@example.com', cv: kept, photo: gone });
      storage.files.delete(keyOf(gone)!);
      const before = { files: [...storage.files.keys()].sort(), records: await prisma.formUpload.count(), answers: await answersOf(id) };

      const dry = await sweepFormUploads(orgId, { dryRun: true, now: later() });
      expect(dry).toMatchObject({
        dry_run: true,
        unused_deleted: { count: 1, bytes: pdf.length },
        objects_without_record_deleted: { count: 1, bytes: pdf.length },
        objects_without_record_adopted: { count: 1, bytes: pdf.length },
        records_without_object_removed: { count: 1, bytes: png.length },
        answers_marked_missing: 1,
        failed: 0,
      });
      expect({ files: [...storage.files.keys()].sort(), records: await prisma.formUpload.count(), answers: await answersOf(id) }).toEqual(before);

      const real = await sweepFormUploads(orgId, { now: later() });
      expect({ ...real, dry_run: true }).toEqual(dry);
      expect([stored(unused), stored(orphan), stored(kept)]).toEqual([false, false, true]);
    });

    it('never removes more than its limit in a run, and says that it stopped early', async () => {
      await publishedForm();
      for (let i = 0; i < 3; i++) await upload('jobs', 'cv', pdf, `f${i}.pdf`);
      const first = await sweepFormUploads(orgId, { now: later(), limit: 2 });
      expect(first).toMatchObject({ unused_deleted: { count: 2 }, stopped_early: true });
      expect(storage.files.size).toBe(1);
      const second = await sweepFormUploads(orgId, { now: later(), limit: 2 });
      expect(second).toMatchObject({ unused_deleted: { count: 1 }, stopped_early: false });
      expect(storage.files.size).toBe(0);
    });

    it('interrupted between the object and the record: the record stays, and the next run finishes', async () => {
      await publishedForm();
      const file = await upload();
      vi.spyOn(prisma.formUpload, 'deleteMany').mockRejectedValueOnce(new Error('database went away'));
      const first = await sweepFormUploads(orgId, { now: later() });
      expect(first).toMatchObject({ unused_deleted: NOTHING, failed: 1 });
      expect(stored(file)).toBe(false);
      expect(await record(file)).not.toBeNull();
      const second = await sweepFormUploads(orgId, { now: later() });
      expect(second).toMatchObject({ unused_deleted: { count: 1 }, failed: 0, records_without_object_removed: NOTHING });
      expect(await record(file)).toBeNull();
    });

    it('when storage refuses a removal, the record is not touched', async () => {
      await publishedForm();
      const file = await upload();
      const real = storage.driver.delete;
      storage.driver.delete = async () => {
        throw new Error('storage said no');
      };
      expect(await sweepFormUploads(orgId, { now: later() })).toMatchObject({ unused_deleted: NOTHING, failed: 1 });
      expect(stored(file)).toBe(true);
      expect(await record(file)).not.toBeNull();
      storage.driver.delete = real;
      expect(await sweepFormUploads(orgId, { now: later() })).toMatchObject({ unused_deleted: { count: 1 }, failed: 0 });
    });

    it('when storage cannot be listed, nothing is concluded about what is missing', async () => {
      const formId = await publishedForm();
      const file = await upload();
      const id = await submit('jobs', formId, { email: 'a@example.com', cv: file });
      storage.driver.list = async () => {
        throw new Error('listing timed out');
      };
      const r = await sweepFormUploads(orgId, { now: later() });
      expect(r).toMatchObject({ records_without_object_removed: NOTHING, answers_marked_missing: 0, failed: 1 });
      expect((await answersOf(id)).cv.url).toBe(file.url);
      expect(await record(file)).not.toBeNull();
    });

    it('two sweeps of one environment do not run at once', async () => {
      await publishedForm();
      await upload();
      let release!: () => void;
      let listing!: () => void;
      const reached = new Promise<void>((r) => (listing = r));
      const gate = new Promise<void>((r) => (release = r));
      const list = storage.driver.list;
      storage.driver.list = async (prefix: string, cursor?: string, limit?: number) => {
        listing();
        await gate;
        return list(prefix, cursor, limit);
      };
      const first = sweepFormUploads(orgId, { now: later() });
      await reached;
      const second = await sweepFormUploads(orgId, { now: later() });
      expect(second).toMatchObject({ skipped: 'busy', unused_deleted: NOTHING });
      // Another environment is not held up
      const other = (await createOrganization('ul-other')).id;
      storage.driver.list = list;
      expect((await sweepFormUploads(other, { now: later() })).skipped).toBeUndefined();
      release();
      expect((await first).unused_deleted.count).toBe(1);
      // And the turn is free again
      expect((await sweepFormUploads(orgId, { now: later() })).skipped).toBeUndefined();
    });

    it('never lists or touches what belongs to another environment', async () => {
      const other = (await createOrganization('ul-b')).id;
      const otherRead = await token(other, 'READ');
      const otherWrite = await token(other, 'WRITE');
      const otherForm = await publishedForm('jobs', {}, otherWrite);
      const theirs = await upload('jobs', 'cv', pdf, 'theirs.pdf', otherRead);
      const theirOrphan = await legacy(otherForm, 'old.pdf', other);
      await publishedForm();
      const mine = await upload();
      const prefixes: string[] = [];
      const list = storage.driver.list;
      storage.driver.list = async (prefix: string, cursor?: string, limit?: number) => {
        prefixes.push(prefix);
        return list(prefix, cursor, limit);
      };
      const r = await sweepFormUploads(orgId, { now: later() });
      expect(r.unused_deleted.count).toBe(1);
      expect(r.objects_without_record_deleted.count).toBe(0);
      expect(new Set(prefixes)).toEqual(new Set([`${orgId}/form-uploads/`]));
      expect([stored(mine), stored(theirs), stored(theirOrphan)]).toEqual([false, true, true]);
      expect(await prisma.formUpload.count({ where: { organizationId: other } })).toBe(1);
    });

    it('does nothing without storage', async () => {
      await publishedForm();
      await upload();
      resetStorageDriver(null);
      expect(await sweepFormUploads(orgId, { now: later() })).toMatchObject({ skipped: 'no_storage', unused_deleted: NOTHING });
      expect(await prisma.formUpload.count()).toBe(1);
    });

    it('runs for every environment as the daily job, and one environment in trouble does not stop the rest', async () => {
      await publishedForm();
      const file = await upload();
      await prisma.formUpload.updateMany({ data: { createdAt: new Date(Date.now() - 2 * DAY) } });
      await createOrganization('ul-empty');
      const totals = await processFormUploadSweep({ data: {} });
      expect(totals).toMatchObject({ environments: 1, removed: 1, bytes: pdf.length, failed: 0 });
      expect(stored(file)).toBe(false);
      expect(await sweepAllFormUploads({ organizationId: orgId })).toMatchObject({ environments: 0, removed: 0 });
    });

    it('reads its grace time and its schedule from the environment, with safe defaults', () => {
      expect(graceHours({})).toBe(24);
      expect(graceHours({ FORM_UPLOAD_GRACE_HOURS: '48' })).toBe(48);
      for (const bad of ['0', '-5', 'soon', '']) expect(graceHours({ FORM_UPLOAD_GRACE_HOURS: bad }), bad).toBe(24);
      expect(sweepSchedule({})).toBe('40 4 * * *');
      expect(sweepSchedule({ FORM_UPLOAD_SWEEP_SCHEDULE: '5 3 * * 0' })).toBe('5 3 * * 0');
      expect(sweepSchedule({ FORM_UPLOAD_SWEEP_SCHEDULE: 'nightly' })).toBe('40 4 * * *');
    });
  });

  describe('reconcile', () => {
    it('gives a record to an object a response uses, and removes one nothing uses after the grace time', async () => {
      const formId = await publishedForm();
      const used = await legacy(formId, 'used.pdf');
      const unused = await legacy(formId, 'unused.pdf');
      await submit('jobs', formId, { email: 'a@example.com', cv: used });
      // Young: an upload may be between its object and its record
      const early = await sweepFormUploads(orgId, { now: later(2) });
      expect(early.objects_without_record_deleted).toEqual(NOTHING);
      expect(early.objects_without_record_adopted).toEqual({ count: 1, bytes: pdf.length });
      expect(await record(used)).toMatchObject({ formId, field: 'cv', name: 'used.pdf', type: 'application/pdf', size: pdf.length, storageKey: keyOf(used) });

      const r = await sweepFormUploads(orgId, { now: later() });
      expect(r.objects_without_record_deleted).toEqual({ count: 1, bytes: pdf.length });
      expect(r.objects_without_record_adopted).toEqual(NOTHING);
      expect([stored(used), stored(unused)]).toEqual([true, false]);
    });

    it('leaves alone what is under the prefix but is not an upload', async () => {
      await publishedForm();
      await storage.driver.put(`${orgId}/form-uploads/readme.txt`, Buffer.from('x'), 'text/plain');
      await storage.driver.put(`${orgId}/uploads/photo.png`, png, 'image/png');
      const r = await sweepFormUploads(orgId, { now: later() });
      expect(r.objects_without_record_deleted).toEqual(NOTHING);
      expect(storage.files.size).toBe(2);
    });

    it('removes a record whose object is gone and marks the answer missing, leaving the response as it is', async () => {
      const formId = await publishedForm();
      const file = await upload();
      const id = await submit('jobs', formId, { email: 'a@example.com', cv: file });
      storage.files.delete(keyOf(file)!);
      const r = await sweepFormUploads(orgId, { now: later() });
      expect(r).toMatchObject({ records_without_object_removed: { count: 1, bytes: pdf.length }, answers_marked_missing: 1, unused_deleted: NOTHING });
      expect(await record(file)).toBeNull();
      expect(await answersOf(id)).toEqual({ email: 'a@example.com', cv: { id: file.id, name: 'My_CV.pdf', type: 'application/pdf', size: pdf.length, missing: true } });
      const download = await admin.get(`/${formId}/submissions/${id}/files/cv/`);
      expect(download.status).toBe(404);
      expect(download.body).toMatchObject({ code: 'FILE_MISSING', message: 'This file is no longer in storage.' });
      // Once is enough
      expect(await sweepFormUploads(orgId, { now: later() })).toMatchObject({ records_without_object_removed: NOTHING, answers_marked_missing: 0 });
    });

    it('marks the answers of a restored response whose files are not there: no record is made for them', async () => {
      const formId = await publishedForm();
      // As a restore leaves it: the answers, no record, no object
      const id = crypto.randomUUID();
      const sub = await prisma.formSubmission.create({ data: { organizationId: orgId, form: 'jobs', formId, answers: { email: 'a@example.com', cv: { id, name: 'cv.pdf', type: 'application/pdf', size: 9, url: `http://blob.test/media/${orgId}/form-uploads/${formId}/${id}/cv.pdf` } } } });
      const r = await sweepFormUploads(orgId, { now: later() });
      expect(r).toMatchObject({ answers_marked_missing: 1, objects_without_record_adopted: NOTHING });
      expect(await prisma.formUpload.count()).toBe(0);
      expect((await answersOf(sub.id)).cv).toEqual({ id, name: 'cv.pdf', type: 'application/pdf', size: 9, missing: true });
    });
  });

  describe('expiry', () => {
    it('removes the files of old responses and keeps the responses and their other answers', async () => {
      const formId = await publishedForm();
      const old = await upload('jobs', 'cv', pdf, 'old.pdf');
      const oldPhoto = await upload('jobs', 'photo', png, 'old.png');
      const recent = await upload('jobs', 'cv', pdf, 'recent.pdf');
      const oldId = await submit('jobs', formId, { email: 'old@example.com', cv: old, photo: oldPhoto });
      await prisma.formSubmission.update({ where: { id: oldId }, data: { createdAt: new Date(Date.now() - 40 * DAY) } });
      const recentId = await submit('jobs', formId, { email: 'new@example.com', cv: recent });

      // Not set: nothing expires
      expect((await sweepFormUploads(orgId)).expired).toEqual(NOTHING);
      await setRetention(orgId, { form_submissions_days: null, test_orders_days: null, form_uploads_days: 30 });
      const r = await sweepFormUploads(orgId);
      expect(r).toMatchObject({ expired: { count: 2, bytes: pdf.length + png.length }, answers_marked_missing: 0, records_without_object_removed: NOTHING, unused_deleted: NOTHING, failed: 0 });
      expect([stored(old), stored(oldPhoto), stored(recent)]).toEqual([false, false, true]);
      expect(await prisma.formUpload.count()).toBe(1);
      expect(await prisma.formSubmission.count({ where: { formId } })).toBe(2);
      expect(await answersOf(oldId)).toEqual({
        email: 'old@example.com',
        cv: { id: old.id, name: 'old.pdf', type: 'application/pdf', size: pdf.length, expired: true },
        photo: { id: oldPhoto.id, name: 'old.png', type: 'image/png', size: png.length, expired: true },
      });
      expect((await answersOf(recentId)).cv.url).toBe(recent.url);

      const download = await admin.get(`/${formId}/submissions/${oldId}/files/cv/`);
      expect(download.status).toBe(404);
      expect(download.body.code).toBe('FILE_EXPIRED');
      expect(download.body.message).toMatch(/expired/);
      expect((await admin.get(`/${formId}/submissions/${recentId}/files/cv/`)).status).toBe(200);
      // Nothing more to do, and the expired answers are not taken for missing ones
      expect(await sweepFormUploads(orgId, { now: later() })).toMatchObject({ expired: NOTHING, answers_marked_missing: 0 });
    });

    it('interrupted after the file and before the answer: the next run marks the answer expired, not missing', async () => {
      const formId = await publishedForm();
      const file = await upload();
      const id = await submit('jobs', formId, { email: 'a@example.com', cv: file });
      await prisma.formSubmission.update({ where: { id }, data: { createdAt: new Date(Date.now() - 40 * DAY) } });
      await setRetention(orgId, { form_submissions_days: null, test_orders_days: null, form_uploads_days: 30 });
      vi.spyOn(prisma, '$executeRaw').mockRejectedValueOnce(new Error('database went away'));
      const first = await sweepFormUploads(orgId, { now: later() });
      expect(first).toMatchObject({ expired: NOTHING, failed: 1 });
      expect(stored(file)).toBe(false);
      expect((await answersOf(id)).cv.expired).toBeUndefined();
      const second = await sweepFormUploads(orgId, { now: later() });
      expect(second).toMatchObject({ expired: { count: 1 }, answers_marked_missing: 0, failed: 0 });
      expect((await answersOf(id)).cv).toMatchObject({ expired: true });
      expect((await answersOf(id)).cv.missing).toBeUndefined();
    });

    it('is refused as a setting when it is not a number of days', async () => {
      await expect(setRetention(orgId, { form_submissions_days: null, test_orders_days: null, form_uploads_days: 30 })).resolves.toMatchObject({ form_uploads_days: 30 });
      const { retentionSchema } = await import('../../src/modules/retention/retention.service.js');
      for (const bad of [0, -1, 1.5, '30', 4000]) expect(retentionSchema.safeParse({ form_uploads_days: bad }).success, String(bad)).toBe(false);
      expect(retentionSchema.parse({})).toEqual({ form_submissions_days: null, test_orders_days: null, form_uploads_days: null });
    });
  });

  describe('deleting promptly', () => {
    it('a deleted form takes its recorded files with it at once; the sweep takes the rest', async () => {
      const formId = await publishedForm();
      const sent = await upload();
      const unsent = await upload('jobs', 'photo', png, 'me.png');
      const older = await legacy(formId);
      await submit('jobs', formId, { email: 'a@example.com', cv: sent });
      const otherForm = await publishedForm('other');
      const other = await upload('other');
      await submit('other', otherForm, { email: 'a@example.com', cv: other });

      expect((await admin.delete(`/${formId}/`)).status).toBe(204);
      expect([stored(sent), stored(unsent), stored(older), stored(other)]).toEqual([false, false, true, true]);
      expect(await prisma.formUpload.count({ where: { formId } })).toBe(0);
      expect(await prisma.formUpload.count()).toBe(1);

      const r = await sweepFormUploads(orgId, { now: later() });
      expect(r.objects_without_record_deleted).toEqual({ count: 1, bytes: pdf.length });
      expect([stored(older), stored(other)]).toEqual([false, true]);
    });

    it('a form is deleted even when storage refuses; its files are left to the sweep', async () => {
      const formId = await publishedForm();
      const file = await upload();
      const real = storage.driver.delete;
      storage.driver.delete = async () => {
        throw new Error('storage said no');
      };
      expect((await admin.delete(`/${formId}/`)).status).toBe(204);
      expect(await prisma.form.count({ where: { id: formId } })).toBe(0);
      expect(stored(file)).toBe(true);
      expect(await record(file)).not.toBeNull();
      storage.driver.delete = real;
      expect((await sweepFormUploads(orgId, { now: later() })).unused_deleted.count).toBe(1);
      expect(stored(file)).toBe(false);
    });

    it('retention removes the files of the responses and drafts it deletes, and keeps a file a kept response still uses', async () => {
      const formId = await publishedForm('jobs', { save_and_continue: true });
      const ofOld = await upload('jobs', 'cv', pdf, 'old.pdf');
      const ofDraft = await upload('jobs', 'photo', png, 'draft.png');
      const shared = await upload('jobs', 'cv', pdf, 'shared.pdf');
      const oldId = await submit('jobs', formId, { email: 'old@example.com', cv: ofOld });
      const keptId = await submit('jobs', formId, { email: 'new@example.com', cv: shared });
      const longAgo = new Date(Date.now() - 40 * DAY);
      await prisma.formSubmission.update({ where: { id: oldId }, data: { createdAt: longAgo } });
      await prisma.formDraft.create({ data: { formId, tokenHash: 'old-draft', answers: { photo: ofDraft, cv: shared }, expiresAt: longAgo, createdAt: longAgo } });
      await setRetention(orgId, { form_submissions_days: 30, test_orders_days: null, form_uploads_days: null });

      const pruned = await pruneRetention({ organizationId: orgId });
      expect(pruned.organizations).toEqual([{ organizationId: orgId, submissions: 1, orders: 0, files: 2 }]);
      expect([stored(ofOld), stored(ofDraft), stored(shared)]).toEqual([false, false, true]);
      expect((await prisma.formUpload.findMany()).map((r) => r.id)).toEqual([shared.id]);
      expect((await answersOf(keptId)).cv.url).toBe(shared.url);
      expect(await prisma.formDraft.count({ where: { formId } })).toBe(0);
    });
  });

  describe('the reconcile route', () => {
    const reconcile = (body: object = {}, headers: object = {}) => admin.post('/uploads/reconcile/', body, headers);

    it('is a dry run unless told otherwise, answers counts and bytes, and is audited with counts only', async () => {
      await publishedForm();
      const file = await upload('jobs', 'cv', pdf, 'Very Private Name.pdf');
      await prisma.formUpload.updateMany({ data: { createdAt: new Date(Date.now() - 2 * DAY) } });

      const dry = await reconcile();
      expect(dry.status).toBe(200);
      expect(dry.body.data).toMatchObject({ dry_run: true, unused_deleted: { count: 1, bytes: pdf.length }, stopped_early: false });
      expect(stored(file)).toBe(true);
      expect((await reconcile({ dry_run: true })).body.data.dry_run).toBe(true);
      expect(stored(file)).toBe(true);

      const real = await reconcile({ dry_run: false });
      expect(real.body.data).toMatchObject({ dry_run: false, unused_deleted: { count: 1, bytes: pdf.length } });
      expect(stored(file)).toBe(false);

      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: orgId, action: 'forms.uploads.reconciled' }, orderBy: { timestamp: 'asc' } });
      expect(events).toHaveLength(3);
      expect(events.map((e) => (e.metadata as { dry_run: boolean }).dry_run)).toEqual([true, true, false]);
      expect(events[2]!.metadata).toMatchObject({ unused_deleted: 1, expired: 0, failed: 0, stopped_early: false });
      expect(JSON.stringify(events)).not.toMatch(/Very|Private|\.pdf/);
    });

    it('needs the Owner role, or the write key on its own', async () => {
      for (const role of ['VIEWER', 'EDITOR', 'ADMIN']) {
        const res = await reconcile({ dry_run: false }, person('someone@a.test', role));
        expect(res.status, role).toBe(403);
        expect(res.body.code, role).toBe('OWNER_REQUIRED');
      }
      expect((await reconcile({}, person('owner@a.test', 'OWNER'))).status).toBe(200);
      expect((await reconcile()).status).toBe(200);
      const withRead = await request(app.server).post('/v2/admin/forms/uploads/reconcile/').set(auth(read)).send({});
      expect([401, 403]).toContain(withRead.status);
      expect((await request(app.server).post('/v2/admin/forms/uploads/reconcile/').send({})).status).toBe(401);
    });

    it('refuses a body it does not know', async () => {
      for (const body of [{ dry_run: 'no' }, { dry_run: 0 }, { limit: 0 }, { limit: 5001 }, { limit: '5' }, { force: true }]) {
        expect((await reconcile(body)).status, JSON.stringify(body)).toBe(422);
      }
      expect((await reconcile({ dry_run: false, limit: 1 })).status).toBe(200);
    });

    it('says what is in force', async () => {
      vi.stubEnv('FORM_UPLOAD_GRACE_HOURS', '48');
      await setRetention(orgId, { form_submissions_days: 365, test_orders_days: null, form_uploads_days: 90 });
      const res = await admin.get('/uploads/policy/');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ grace_hours: 48, form_uploads_days: 90, form_submissions_days: 365, sweep_schedule: '40 4 * * *' });
    });
  });

  describe('the download', () => {
    async function withFile() {
      const formId = await publishedForm();
      const file = await upload('jobs', 'cv', pdf, 'My CV (final).pdf');
      const id = await submit('jobs', formId, { email: 'a@example.com', cv: file });
      return { formId, file, id };
    }

    it('streams the file as a download with every header', async () => {
      const { formId, id } = await withFile();
      const res = await admin.get(`/${formId}/submissions/${id}/files/cv/`).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(res.status).toBe(200);
      expect(Buffer.compare(res.body as Buffer, pdf)).toBe(0);
      expect(res.headers).toMatchObject({
        'content-type': 'application/pdf',
        'content-length': String(pdf.length),
        'content-disposition': 'attachment; filename="My_CV_final_.pdf"',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox",
        'cache-control': 'private, no-store',
        'referrer-policy': 'no-referrer',
        'cross-origin-resource-policy': 'same-site',
      });
      // Any role of the environment may read a response's file
      expect((await admin.get(`/${formId}/submissions/${id}/files/cv/`, person('viewer@a.test', 'VIEWER'))).status).toBe(200);
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: orgId, action: 'forms.submission.file_downloaded' } });
      expect(events.length).toBe(2);
      expect(events[0]).toMatchObject({ resourceId: id, outcome: 'success' });
      expect(JSON.stringify(events)).not.toMatch(/My_CV|a@example\.com/);
    });

    it('answers 404 for everything that is not a file of this response of this form', async () => {
      const { formId, id } = await withFile();
      const otherForm = await publishedForm('other');
      const otherFile = await upload('other');
      const otherId = await submit('other', otherForm, { email: 'b@example.com', cv: otherFile });
      const paths = [
        `/${formId}/submissions/${id}/files/email/`,
        `/${formId}/submissions/${id}/files/photo/`,
        `/${formId}/submissions/${id}/files/nope/`,
        `/${formId}/submissions/${id}/files/__proto__/`,
        `/${formId}/submissions/${id}/files/constructor/`,
        `/${formId}/submissions/${id}/files/CV/`,
        `/${formId}/submissions/${id}/files/..%2F..%2F${otherId}%2Ffiles%2Fcv/`,
        `/${formId}/submissions/${id}/files/cv%2F..%2Fcv/`,
        `/${formId}/submissions/${id}/files/%2e%2e/`,
        `/${formId}/submissions/${otherId}/files/cv/`,
        `/${otherForm}/submissions/${id}/files/cv/`,
        `/${formId}/submissions/nope/files/cv/`,
        `/nope/submissions/${id}/files/cv/`,
      ];
      for (const path of paths) {
        const res = await admin.get(path);
        expect(res.status, path).toBe(404);
        expect(JSON.stringify(res.body), path).not.toContain('My_CV');
      }
      expect((await admin.get(`/${otherForm}/submissions/${otherId}/files/cv/`)).status).toBe(200);
    });

    it('is not for another organization, a read key, or nobody', async () => {
      const { formId, id } = await withFile();
      const other = (await createOrganization('ul-c')).id;
      const otherWrite = await token(other, 'WRITE');
      const path = `/v2/admin/forms/${formId}/submissions/${id}/files/cv/`;
      expect((await request(app.server).get(path).set(auth(otherWrite))).status).toBe(404);
      expect([401, 403]).toContain((await request(app.server).get(path).set(auth(read))).status);
      expect((await request(app.server).get(path)).status).toBe(401);
      expect((await request(app.server).get(`${path}?auth_token=${write}`)).status).not.toBe(200);
    });

    it('is refused for the demo visitor, whose personal data is masked', async () => {
      const { formId, id } = await withFile();
      const res = await admin.get(`/${formId}/submissions/${id}/files/cv/`, { 'x-loomwork-mask-personal-data': 'true' });
      expect(res.status).toBe(403);
      expect(res.headers['content-type']).toMatch(/json/);
      expect(JSON.stringify(res.body)).not.toContain('%PDF');
      // ...also without the trailing slash
      expect((await admin.get(`/${formId}/submissions/${id}/files/cv`, { 'x-loomwork-mask-personal-data': 'true' })).status).not.toBe(200);
    });

    it('says so when storage cannot be reached, and when the file is gone', async () => {
      const { formId, id, file } = await withFile();
      const real = storage.driver.getStream;
      storage.driver.getStream = async () => {
        throw Object.assign(new Error('connect ETIMEDOUT secret-account'), { name: 'TimeoutError' });
      };
      const down = await admin.get(`/${formId}/submissions/${id}/files/cv/`);
      expect(down.status).toBe(503);
      expect(down.body.code).toBe('STORAGE_UNAVAILABLE');
      expect(JSON.stringify(down.body)).not.toContain('secret-account');
      storage.driver.getStream = real;
      storage.files.delete(keyOf(file)!);
      const gone = await admin.get(`/${formId}/submissions/${id}/files/cv/`);
      expect(gone.status).toBe(404);
      expect(gone.body.code).toBe('FILE_MISSING');
    });

    it('reads a file from before uploads were recorded', async () => {
      const formId = await publishedForm();
      const old = await legacy(formId, 'old.pdf');
      const id = await submit('jobs', formId, { email: 'a@example.com', cv: old });
      expect((await admin.get(`/${formId}/submissions/${id}/files/cv/`)).status).toBe(200);
    });
  });

  describe('what people are given', () => {
    it('exports name the file and do not give its storage address; the API still holds it', async () => {
      const formId = await publishedForm();
      const file = await upload();
      const id = await submit('jobs', formId, { email: 'a@example.com', cv: file });
      const csv = await admin.get(`/${formId}/export.csv`);
      expect(csv.text).toContain('My_CV.pdf');
      expect(csv.text).not.toContain('blob.test');
      const json = await admin.get(`/${formId}/export.json`);
      expect(json.body.data[0].answers.cv).toEqual({ id: file.id, name: 'My_CV.pdf', type: 'application/pdf', size: pdf.length });
      expect(JSON.stringify(json.body)).not.toContain('blob.test');
      expect((await admin.get(`/submissions/${id}/`)).body.data.answers.cv.url).toBe(file.url);
    });
  });
});
