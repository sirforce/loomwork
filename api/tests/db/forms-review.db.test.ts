/**
 * Deciding a form review (spec 068), through the real routes and database, on the shared authorization fixture:
 * only a named reviewer with the Editor role decides; a link's token carries intent, never authority; chains add
 * up; a response can be sent back to its respondent and comes in again as the same response.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { createHmac } from 'node:crypto';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { signStartedToken } from '../../src/modules/forms/tokens.js';
import { resumeDelayNow, runnerIo, sweepPipelines } from '../../src/modules/forms/runner.js';
import { tryPipelineLock, withPipelineLock } from '../../src/modules/forms/lock.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import { resetAutoreplyLimits } from '../../src/modules/forms/autoreply-limit.js';
import { signReviewToken } from '../../src/modules/forms/review.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { setHookSource } from '../../src/shared/hooks/index.js';
import { ACCESS_SECRET, createAccessFixture, inProduction, memoryStorage, PEOPLE, type AccessFixture, type EnvName, type PersonName } from './fixtures.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { storeUpload } from '../../src/modules/forms/uploads.js';

const TOKEN_SECRET = 'forms-review-token-secret-0123456789';
const definition = { fields: [{ key: 'name', type: 'short_text', label: 'Your name', required: true }, { key: 'email', type: 'email', label: 'Email', required: true }, { key: 'venue', type: 'short_text', label: 'Venue' }] };
type Mail = { to: string[]; subject: string; text: string };

describe('deciding a form review (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let mail: Mail[];
  /** What the Admin UI answers when the API asks who can decide; null: it cannot be reached */
  let directory: { can: string[]; admins: string[] } | null;
  let asked: Array<{ url: string; headers: Record<string, string>; body: string }>;
  /** Whether the Admin UI signs its answer (it always does; a stranger on its address cannot) */
  let answerSigned: boolean;
  /** Subjects of emails that fail to send */
  let failMail: RegExp | null;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    runnerIo.sleep = async () => {};
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    resetVisitorLimits();
    resetAutoreplyLimits();
    fx = await createAccessFixture();
    for (const env of ['aDev', 'aProd', 'bDev'] as const) {
      await prisma.organization.update({ where: { id: fx.env[env].id }, data: { settings: { site: { base_url: 'https://site.example' }, forms: { notify_to: 'info@a.test' } } } });
    }
    mail = [];
    asked = [];
    directory = null;
    answerSigned = true;
    failMail = null;
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubEnv('FORMS_FROM', 'Forms <forms@loomwork.test>');
    vi.stubEnv('FORMS_TOKEN_SECRET', TOKEN_SECRET);
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-change-in-production-32chars');
    vi.stubEnv('ADMIN_PUBLIC_URL', 'https://cms.example');
    vi.stubEnv('ADMIN_INTERNAL_URL', 'http://admin.internal:3801');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).includes('resend')) {
        const m = JSON.parse(init!.body as string) as { to: string | string[]; subject: string; text: string };
        if (failMail?.test(m.subject)) return new Response(JSON.stringify({ message: 'mail is down' }), { status: 500 });
        mail.push({ to: Array.isArray(m.to) ? m.to : [m.to], subject: m.subject, text: m.text });
        return new Response(JSON.stringify({ id: 'e1' }), { status: 200 });
      }
      if (String(url).startsWith('http://admin.internal:3801/api/internal/reviewers')) {
        asked.push({ url: String(url), headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])), body: String(init?.body) });
        if (!directory) return new Response('down', { status: 503 });
        const answer = JSON.stringify(directory);
        const question = asked.at(-1)!.headers['x-loomwork-signature']!;
        const signature = `v1=${createHmac('sha256', answerSigned ? ACCESS_SECRET : 'someone-else').update(`reviewers-answer:${question}:${answer}`).digest('hex')}`;
        return new Response(answer, { status: 200, headers: { 'Content-Type': 'application/json', 'X-Loomwork-Signature': signature } });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    add.mockClear();
  });
  afterEach(() => {
    setHookSource('test', null);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  type Who = PersonName | 'key';
  const headersOf = (who: Who, env: EnvName = 'aDev') => (who === 'key' ? fx.bearer(fx.env[env].write) : fx.as(who, env));
  const call = (who: Who, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown, env: EnvName = 'aDev') =>
    app.inject({ method, url, headers: headersOf(who, env) ?? {}, ...(payload !== undefined && { payload: payload as object }) });
  const REVIEWERS = ['editor@a.test', 'viewer@a.test', 'owner@b.test'];
  const steps = (config: Record<string, unknown> = {}) => [
    { id: 'legal', name: 'Legal sign-off', type: 'review', config: { reviewers: REVIEWERS, on_approve: 'yes', on_reject: 'no', ...config } },
    { id: 'yes', type: 'update', config: { tags_add: ['approved'] }, next: 'fin' },
    { id: 'no', type: 'update', config: { tags_add: ['rejected'] }, next: 'fin' },
    { id: 'board', type: 'update', config: { tags_add: ['board'] }, next: 'fin' },
    { id: 'fin', type: 'end' },
  ];
  let n = 0;
  /** A published form with one response waiting at its review step */
  async function waiting(config: Record<string, unknown> = {}, env: EnvName = 'aDev', answers: object | ((formId: string) => Promise<object>) = { name: 'Ada', email: 'ada@example.com' }, formDefinition: object = definition) {
    const key = `f${++n}${Math.random().toString(36).slice(2, 7)}`;
    const made = await call('key', 'POST', '/v2/admin/forms/', { key, name: 'Booking', definition: formDefinition, settings: { pipeline: { steps: steps({ outcomes: [{ id: 'escalate', label: 'Escalate', goto: 'board', comment: 'required' }], ...config }) } } }, env);
    expect(made.statusCode, made.body).toBe(201);
    const formId = made.json().data.id as string;
    expect((await call('key', 'POST', `/v2/admin/forms/${formId}/publish/`, {}, env)).statusCode).toBe(200);
    resetVisitorLimits();
    const sent = await app.inject({ method: 'POST', url: `/v2/forms/${key}/submissions/?auth_token=${fx.env[env].read}`, payload: { answers: typeof answers === 'function' ? await answers(formId) : answers, page_url: 'https://site.example/book', started_token: signStartedToken(formId, Date.now() - 60_000, TOKEN_SECRET) } });
    expect(sent.statusCode, sent.body).toBeLessThan(300);
    const sub = await prisma.formSubmission.findFirstOrThrow({ where: { formId } });
    return { key, formId, id: sub.id };
  }
  const row = (id: string) => prisma.formSubmission.findUniqueOrThrow({ where: { id } });
  const state = async (id: string) => (await row(id)).pipeline as any;
  const decide = (who: Who, id: string, body: object, env: EnvName = 'aDev') => call(who, 'POST', `/v2/admin/forms/submissions/${id}/review/`, body, env);
  const timeline = async (id: string) => (await prisma.formSubmissionEvent.findMany({ where: { submissionId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map((e) => e.type);
  const tokenFor = async (id: string, email: string, outcome: string, over: Partial<{ run: string; step: string; submissionId: string; expires: Date }> = {}) => {
    const round = (await state(id)).review;
    return signReviewToken({ submissionId: over.submissionId ?? id, step: over.step ?? round.step, run: over.run ?? round.run, email, outcome }, over.expires ?? new Date(Date.now() + 86_400_000), TOKEN_SECRET);
  };

  describe('who may decide', () => {
    const EXPECTED: Record<PersonName, number> = {
      // Named reviewers of the step: editor@a.test (Editor here), viewer@a.test (Viewer here), owner@b.test (another tenant)
      aEditor: 200,
      aViewer: 403,
      aAdmin: 403,
      aOwner: 403,
      superAdmin: 200,
      bOwner: 404,
      nobody: 401,
      demoVisitor: 403,
    };
    it.each(Object.keys(PEOPLE) as PersonName[])('%s', async (person) => {
      const { id } = await waiting();
      const headers = fx.as(person, 'aDev');
      // Someone with no role here has no signed identity for this environment: they come as themselves elsewhere, or with nothing
      const res = headers
        ? await app.inject({ method: 'POST', url: `/v2/admin/forms/submissions/${id}/review/`, headers, payload: { decision: 'approve' } })
        : person === 'bOwner'
          ? await decide('bOwner', id, { decision: 'approve' }, 'bDev')
          : await app.inject({ method: 'POST', url: `/v2/admin/forms/submissions/${id}/review/`, payload: { decision: 'approve' } });
      expect([person, res.statusCode]).toEqual([person, EXPECTED[person]]);
      const after = await row(id);
      if (EXPECTED[person] === 200) {
        expect(after.tags).toEqual(['approved']);
        expect((after.pipeline as any).reviews.legal).toMatchObject({ decision: 'approve', by: PEOPLE[person].email });
        const decided = (await prisma.formSubmissionEvent.findFirstOrThrow({ where: { submissionId: id, type: 'review_decided' } })).data as any;
        expect(!!decided.super_admin).toBe(person === 'superAdmin');
      } else {
        // Refused: nothing changed
        expect(after.tags).toEqual([]);
        expect((after.pipeline as any).status).toBe('paused');
        expect((after.pipeline as any).review.decisions).toEqual([]);
      }
    });

    it('says why: the role first, then whether they were asked', async () => {
      const { id } = await waiting();
      expect((await decide('aViewer', id, { decision: 'approve' })).json()).toMatchObject({ status: 403, message: 'Deciding a review needs the Editor role or above in this environment' });
      expect((await decide('aAdmin', id, { decision: 'approve' })).json()).toMatchObject({ status: 403, code: 'NOT_A_REVIEWER' });
    });

    it('a reviewer who is only a Viewer in another environment cannot decide there', async () => {
      // editor@a.test is Editor in A-Dev and Viewer in A-Prod
      const { id } = await waiting({}, 'aProd');
      expect((await decide('aEditor', id, { decision: 'approve' }, 'aProd')).statusCode).toBe(403);
      // ...and an identity signed for A-Dev says nothing in A-Prod
      const replayed = await app.inject({ method: 'POST', url: `/v2/admin/forms/submissions/${id}/review/`, headers: fx.replay('aEditor', 'aDev', 'aProd'), payload: { decision: 'approve' } });
      expect(replayed.statusCode).toBe(403);
      expect((await state(id)).status).toBe('paused');
    });

    it('keys: a read key never, the write key on its own yes and recorded as the key, a forged or unsigned name never', async () => {
      const { id } = await waiting();
      expect((await app.inject({ method: 'POST', url: `/v2/admin/forms/submissions/${id}/review/`, headers: fx.bearer(fx.env.aDev.read), payload: { decision: 'approve' } })).statusCode).toBe(403);
      expect((await app.inject({ method: 'POST', url: `/v2/admin/forms/submissions/${id}/review/`, headers: fx.bearer(fx.env.bDev.write), payload: { decision: 'approve' } })).statusCode).toBe(404);
      // A name with no signature, or signed with another secret, is refused in production: it is not downgraded to the key
      const forged = { ...fx.bearer(fx.env.aDev.write), 'X-Loomwork-Actor': 'editor@a.test', 'X-Loomwork-Actor-Id': 'usr_a_editor', 'X-Loomwork-Actor-Role': 'EDITOR' };
      const sig = `t=${Math.floor(Date.now() / 1000)},v1=${createHmac('sha256', 'not-the-secret').update('x').digest('hex')},v2=${createHmac('sha256', 'not-the-secret').update('y').digest('hex')}`;
      for (const headers of [forged, { ...forged, 'X-Loomwork-Actor-Signature': sig }]) {
        const res = await inProduction(() => app.inject({ method: 'POST', url: `/v2/admin/forms/submissions/${id}/review/`, headers, payload: { decision: 'approve' } }));
        expect(res.statusCode).toBe(403);
      }
      expect((await state(id)).review.decisions).toEqual([]);
      const byKey = await decide('key', id, { decision: 'approve' });
      expect(byKey.statusCode).toBe(200);
      expect((await state(id)).reviews.legal.by).toMatch(/^api_key:cms_write_/);
    });

    it('a review that nobody was asked to do can be decided by any Editor, and not by a Viewer', async () => {
      // The only reviewer is a field that was left empty
      const { id } = await waiting({ reviewers: ['{venue}'] });
      expect((await state(id)).review.reviewers).toEqual([]);
      expect((await decide('aViewer', id, { decision: 'approve' })).statusCode).toBe(403);
      expect((await decide('aAdmin', id, { decision: 'approve' })).statusCode).toBe(200);
    });
  });

  describe('no way round a review for someone who may not decide it', () => {
    const rerun = (who: Who, id: string, body: object = {}) => call(who, 'POST', `/v2/admin/forms/submissions/${id}/rerun/`, body);
    const pipelineOf = async (formId: string) => (await call('key', 'GET', `/v2/admin/forms/${formId}/`)).json().data.settings.pipeline.steps as Array<{ id: string; config: Record<string, unknown> }>;

    it('running the pipeline again past a review, or while one waits, needs an Admin', async () => {
      const { id } = await waiting({ reviewers: ['admin@a.test'] });
      // An Editor who was not asked cannot start after the review, nor drop it by starting again
      for (const body of [{ from_step: 'yes' }, {}, { from_step: 'legal' }]) {
        expect((await rerun('aEditor', id, body)).json(), JSON.stringify(body)).toMatchObject({ status: 403, code: 'ADMIN_REQUIRED' });
      }
      expect((await state(id))).toMatchObject({ status: 'paused', waiting: 'review' });
      expect((await row(id)).tags).toEqual([]);
      expect(await timeline(id)).not.toContain('rerun');
      // Once it is decided, an Editor may start it again from the top (it meets the review again), not from part way
      expect((await decide('aAdmin', id, { decision: 'reject', comment: 'No' })).statusCode).toBe(200);
      expect((await rerun('aEditor', id, { from_step: 'yes' })).json()).toMatchObject({ status: 403, code: 'ADMIN_REQUIRED' });
      expect((await rerun('aEditor', id)).statusCode).toBe(200);
      expect((await state(id))).toMatchObject({ status: 'paused', waiting: 'review' });
      // An Admin, an Owner and the key can do all of it
      expect((await rerun('aAdmin', id, { from_step: 'yes' })).statusCode).toBe(200);
      expect((await row(id)).tags).toContain('approved');
      expect((await rerun('key', id)).statusCode).toBe(200);
      expect((await rerun('key', id, { from_step: 'no' })).statusCode).toBe(200);
    });

    it('changing a pipeline that has a review step needs an Admin: an Editor cannot name themselves or route round it', async () => {
      const { formId } = await waiting({ reviewers: ['admin@a.test'] });
      const steps = await pipelineOf(formId);
      const patch = (who: Who, body: object) => call(who, 'PATCH', `/v2/admin/forms/${formId}/`, body);
      const selfNamed = steps.map((x) => (x.id === 'legal' ? { ...x, config: { ...x.config, reviewers: ['editor@a.test'] } } : x));
      const without = steps.filter((x) => x.id !== 'legal');
      for (const changed of [selfNamed, without]) {
        expect((await patch('aEditor', { settings: { pipeline: { steps: changed } } })).json()).toMatchObject({ status: 403, code: 'ADMIN_REQUIRED' });
      }
      expect(await pipelineOf(formId)).toEqual(steps);
      // Everything else about the form is still an Editor's to change, with the pipeline sent back as it is
      expect((await patch('aEditor', { name: 'Booking requests' })).statusCode).toBe(200);
      const reordered = steps.map((x) => Object.fromEntries(Object.entries(x).reverse()));
      expect((await patch('aEditor', { settings: { pipeline: { steps: reordered }, save_and_continue: true } })).statusCode).toBe(200);
      expect((await patch('aAdmin', { settings: { pipeline: { steps: selfNamed } } })).statusCode).toBe(200);
      expect((await patch('key', { settings: { pipeline: { steps: without } } })).statusCode).toBe(200);
      // ...and once the review step is gone, adding one back is an Admin's too
      expect((await patch('aEditor', { settings: { pipeline: { steps: selfNamed } } })).json()).toMatchObject({ status: 403, code: 'ADMIN_REQUIRED' });
    });

    it('a round is decided by the settings it started with, whatever the step says now', async () => {
      const { id, formId } = await waiting({ mode: 'all', reviewers: ['editor@a.test', 'admin@a.test'] });
      const steps = await pipelineOf(formId);
      const loosened = steps.map((x) => (x.id === 'legal' ? { ...x, config: { ...x.config, mode: 'any', on_approve: 'no' } } : x));
      expect((await call('aAdmin', 'PATCH', `/v2/admin/forms/${formId}/`, { settings: { pipeline: { steps: loosened } } })).statusCode).toBe(200);
      // Still everyone, still the path it had
      expect((await decide('aEditor', id, { decision: 'approve' })).statusCode).toBe(200);
      expect((await state(id))).toMatchObject({ status: 'paused', waiting: 'review' });
      expect((await call('aEditor', 'GET', `/v2/admin/forms/submissions/${id}/`)).json().data.review.mode).toBe('all');
      expect((await decide('aAdmin', id, { decision: 'approve' })).statusCode).toBe(200);
      expect((await row(id)).tags).toEqual(['approved']);
    });
  });

  describe('someone who was not asked does not vote', () => {
    it('a super admin\'s decision ends the step at once, recorded as an override', async () => {
      const { id } = await waiting({ mode: 'all', reviewers: ['editor@a.test', 'admin@a.test'] });
      expect((await decide('aEditor', id, { decision: 'approve' })).statusCode).toBe(200);
      expect((await decide('superAdmin', id, { decision: 'reject', comment: 'Stopped.' })).statusCode).toBe(200);
      const after = await state(id);
      expect(after.reviews.legal).toMatchObject({ decision: 'reject', by: 'super@loomwork.test' });
      expect(after.reviews.legal.decisions.at(-1)).toMatchObject({ by: 'super@loomwork.test', super_admin: true, override: true });
      expect((await row(id)).tags).toEqual(['rejected']);
    });

    it('the write key cannot fill a chain by deciding again and again: its first decision is the outcome', async () => {
      const { id } = await waiting({ mode: { quorum: 2 }, reviewers: ['editor@a.test', 'admin@a.test', 'owner@a.test'] });
      const first = await decide('key', id, { decision: 'approve' });
      expect(first.statusCode).toBe(200);
      expect((await state(id)).reviews.legal.decisions ?? [(await state(id)).reviews.legal]).toHaveLength(1);
      expect((await decide('key', id, { decision: 'approve' })).json()).toMatchObject({ status: 409, code: 'ALREADY_DECIDED' });
      expect((await timeline(id)).filter((t) => t === 'review_decided')).toHaveLength(1);
    });
  });

  describe('what can be chosen', () => {
    it('GET says what a response offers now: the outcomes, who was asked, who has decided', async () => {
      const { id } = await waiting({ mode: 'all', request_changes: {} });
      const review = (await call('aViewer', 'GET', `/v2/admin/forms/submissions/${id}/`)).json().data.review;
      expect(review).toMatchObject({ waiting: 'review', step: 'legal', name: 'Legal sign-off', mode: 'all', reviewers: REVIEWERS, decisions: [], changes: { round: 1, max_rounds: 3, at_limit: false } });
      expect(review.outcomes).toEqual([
        { id: 'approve', label: 'Approve', comment: 'optional', style: 'primary' },
        { id: 'reject', label: 'Reject', comment: 'optional', style: 'danger' },
        { id: 'request_changes', label: 'Request changes', comment: 'required', style: 'neutral' },
        { id: 'escalate', label: 'Escalate', comment: 'required', style: 'neutral' },
      ]);
      expect(Date.parse(review.expires_at)).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    });

    it('refuses an outcome the step does not have, a missing required comment, and a body that is not a decision', async () => {
      const { id } = await waiting({ reject_comment: 'required' });
      for (const body of [{}, { decision: '' }, { decision: 'approve', extra: 1 }, { decision: 'delete_everything' }, { decision: 'request_changes', comment: 'x' }, { decision: 'escalate' }, { decision: 'escalate', comment: '   ' }, { decision: 'reject' }, { decision: 'approve', comment: 'x'.repeat(5001) }]) {
        const res = await decide('aEditor', id, body);
        expect([JSON.stringify(body).slice(0, 50), res.statusCode]).toEqual([JSON.stringify(body).slice(0, 50), 422]);
      }
      expect((await state(id)).review.decisions).toEqual([]);
      const ok = await decide('aEditor', id, { decision: 'escalate', comment: 'Above my limit' });
      expect(ok.statusCode).toBe(200);
      expect((await row(id)).tags).toEqual(['board']);
      expect((await state(id)).reviews.legal).toMatchObject({ decision: 'escalate', comment: 'Above my limit', by: 'editor@a.test' });
    });
  });

  describe('email action links', () => {
    it('each reviewer is emailed their own links through /open/, one per outcome', async () => {
      const { id, formId } = await waiting();
      const toEditor = mail.find((m) => m.to[0] === 'editor@a.test')!;
      expect(mail.filter((m) => m.subject.includes('Review needed')).map((m) => m.to)).toEqual([['editor@a.test'], ['viewer@a.test'], ['owner@b.test']]);
      const links = [...toEditor.text.matchAll(/^(\w[\w ]*): (https:\/\/cms\.example\/open\/env_a_dev\/content\/forms\/[^/]+\/entries\/[^?]+)\?decide=(\w+)&t=(\S+)$/gm)];
      expect(links.map((m) => m[3])).toEqual(['approve', 'reject', 'escalate']);
      expect(links[0]![2]).toBe(`https://cms.example/open/env_a_dev/content/forms/${formId}/entries/${id}`);
      // The token in the email is the one the API accepts for that person and outcome
      expect(decodeURIComponent(links[0]![4]!)).toBe(await tokenFor(id, 'editor@a.test', 'approve', { expires: new Date((await state(id)).review.expires_at) }));
    });

    const check = (who: Who, id: string, body: object) => call(who, 'POST', `/v2/admin/forms/submissions/${id}/review/link/`, body);

    it('checking a link changes nothing, however often it is opened', async () => {
      const { id } = await waiting();
      const token = await tokenFor(id, 'editor@a.test', 'approve');
      const before = JSON.stringify(await row(id));
      const events = await timeline(id);
      for (let i = 0; i < 3; i++) {
        const res = await check('aEditor', id, { decision: 'approve', token });
        expect(res.json().data).toEqual({ state: 'ok', step: 'legal', name: 'Legal sign-off', outcome: { id: 'approve', label: 'Approve', comment: 'optional', style: 'primary' } });
        await call('aEditor', 'GET', `/v2/admin/forms/submissions/${id}/`);
      }
      expect(JSON.stringify(await row(id))).toBe(before);
      expect(await timeline(id)).toEqual(events);
    });

    it('says who a link was for (masked) when someone else opens it, and decides nothing for them', async () => {
      const { id } = await waiting();
      const token = await tokenFor(id, 'viewer@a.test', 'approve');
      expect((await check('aEditor', id, { decision: 'approve', token })).json().data).toEqual({ state: 'wrong_person', for: 'v•••@a.test' });
      // Sent along with a decision by someone it was not made for: refused, though that person may decide
      const res = await decide('aEditor', id, { decision: 'approve', token });
      expect(res.json()).toMatchObject({ status: 409, code: 'LINK_NOT_VALID' });
      expect((await state(id)).review.decisions).toEqual([]);
    });

    it('a token carries intent, never authority: with a perfect token, a person who may not decide still may not', async () => {
      const { id } = await waiting();
      // Another tenant's Owner is a named reviewer and has a real token for themselves
      const forB = await tokenFor(id, 'owner@b.test', 'approve');
      expect((await decide('bOwner', id, { decision: 'approve', token: forB }, 'bDev')).statusCode).toBe(404);
      // A Viewer who is a named reviewer
      const forViewer = await tokenFor(id, 'viewer@a.test', 'approve');
      expect((await decide('aViewer', id, { decision: 'approve', token: forViewer })).statusCode).toBe(403);
      expect((await check('aViewer', id, { decision: 'approve', token: forViewer })).json().data).toMatchObject({ state: 'cannot_decide' });
      // An Admin who was not asked, holding the Editor's token
      const forEditor = await tokenFor(id, 'editor@a.test', 'approve');
      expect((await decide('aAdmin', id, { decision: 'approve', token: forEditor })).statusCode).toBe(403);
      // The bare key with someone's token: the token names a person, the key is nobody
      expect((await decide('key', id, { decision: 'approve', token: forEditor })).json()).toMatchObject({ status: 409, code: 'LINK_NOT_VALID' });
      expect((await state(id)).review.decisions).toEqual([]);
    });

    it('refuses a token when any part of it is for something else, or it has expired', async () => {
      const { id } = await waiting();
      const other = await waiting();
      const good = await tokenFor(id, 'editor@a.test', 'approve');
      const cases: Array<[string, string, string]> = [
        ['another outcome', await tokenFor(id, 'editor@a.test', 'reject'), 'invalid'],
        ['another round', await tokenFor(id, 'editor@a.test', 'approve', { run: 'another-run1' }), 'invalid'],
        ['another step', await tokenFor(id, 'editor@a.test', 'approve', { step: 'finance' }), 'invalid'],
        ['another response', await tokenFor(other.id, 'editor@a.test', 'approve'), 'invalid'],
        ['a changed signature', `${good.slice(0, -2)}${good.endsWith('AA') ? 'BB' : 'AA'}`, 'invalid'],
        ['a later expiry written in', good.replace(/^v1\.(\d+)\./, (_m, e) => `v1.${Number(e) + 86_400}.`), 'invalid'],
        ['not a token', 'v1.123.nonsense', 'invalid'],
        ['expired', await tokenFor(id, 'editor@a.test', 'approve', { expires: new Date(Date.now() - 1000) }), 'expired'],
      ];
      for (const [what, token, expected] of cases) {
        expect([what, (await check('aEditor', id, { decision: 'approve', token })).json().data.state]).toEqual([what, expected]);
        expect([what, (await decide('aEditor', id, { decision: 'approve', token })).json().code]).toEqual([what, 'LINK_NOT_VALID']);
      }
      expect((await state(id)).review.decisions).toEqual([]);
      // The good one decides, once
      expect((await decide('aEditor', id, { decision: 'approve', token: good })).statusCode).toBe(200);
      expect((await check('aEditor', id, { decision: 'approve', token: good })).json().data).toMatchObject({ state: 'decided', decision: 'approve', by: 'editor@a.test' });
      expect((await decide('aEditor', id, { decision: 'approve', token: good })).json()).toMatchObject({ status: 409, code: 'ALREADY_DECIDED' });
    });
  });

  describe('one outcome, however many decide at once', () => {
    it('two reviewers at once in any mode: one decides, the other is told who did', async () => {
      const { id } = await waiting({ reviewers: ['editor@a.test', 'admin@a.test'] });
      const [a, b] = await Promise.all([decide('aEditor', id, { decision: 'approve' }), decide('aAdmin', id, { decision: 'reject', comment: 'No' })]);
      expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
      const lost = a.statusCode === 409 ? a : b;
      expect(lost.json()).toMatchObject({ code: 'ALREADY_DECIDED', details: { by: expect.stringMatching(/@a\.test$/) } });
      const after = await row(id);
      expect(after.tags).toHaveLength(1);
      expect((await timeline(id)).filter((t) => t === 'approved' || t === 'rejected')).toHaveLength(1);
      expect((await timeline(id)).filter((t) => t === 'review_decided')).toHaveLength(1);
    });

    it('a double submit decides once', async () => {
      const { id } = await waiting({ mode: 'all', reviewers: ['editor@a.test', 'admin@a.test'] });
      const results = await Promise.all([1, 2, 3].map(() => decide('aEditor', id, { decision: 'approve' })));
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409, 409]);
      expect((await state(id)).review.decisions).toHaveLength(1);
    });
  });

  describe('one writer at a time for a response', () => {
    it('a reminder does not write over a decision that is being recorded, and a decision waits its turn', async () => {
      const { id } = await waiting({ reviewers: ['editor@a.test'], reminder_hours: 1 });
      const later = new Date(Date.now() + 2 * 3_600_000);
      let reminded = -1;
      let busy: unknown;
      // While something holds the response (a decision in progress), the sweep leaves it and comes back later
      const held = await tryPipelineLock(id, async () => {
        reminded = (await sweepPipelines(later)).reminded;
        busy = await withPipelineLock(id, async () => 'ran', 150).catch((e: unknown) => e);
        expect((await tryPipelineLock(id, async () => 'ran')).ran).toBe(false);
      });
      expect(held.ran).toBe(true);
      expect(reminded).toBe(0);
      expect(busy).toMatchObject({ status: 409, code: 'BUSY' });
      expect(await timeline(id)).not.toContain('review_reminder');
      // Released: the reminder goes out, and the decision that follows is kept
      expect((await sweepPipelines(later)).reminded).toBe(1);
      expect((await decide('aEditor', id, { decision: 'approve' })).statusCode).toBe(200);
      expect((await sweepPipelines(new Date(later.getTime() + 2 * 3_600_000))).reminded).toBe(0);
      expect((await row(id)).tags).toEqual(['approved']);
    });

    it('a lease that was never given back runs out by itself', async () => {
      const { id } = await waiting({ reviewers: ['editor@a.test'] });
      await prisma.formSubmission.update({ where: { id }, data: { pipelineLock: 'gone', pipelineLockUntil: new Date(Date.now() - 1000) } });
      expect((await decide('aEditor', id, { decision: 'approve' })).statusCode).toBe(200);
      expect(await row(id)).toMatchObject({ pipelineLock: null, pipelineLockUntil: null });
    });

    it('a delay that is over is continued only where the response still waits', async () => {
      const { id } = await waiting({ reviewers: ['editor@a.test'] });
      // A job made for a delay this response is not at (it was run again since): nothing happens
      expect(await resumeDelayNow(id, 'yes')).toBe(false);
      expect((await state(id))).toMatchObject({ status: 'paused', waiting: 'review' });
      expect((await row(id)).tags).toEqual([]);
    });
  });

  describe('approval chains', () => {
    it('all: waits for everyone and records each decision; the response shows who has decided', async () => {
      const { id } = await waiting({ mode: 'all', reviewers: ['editor@a.test', 'admin@a.test', 'owner@a.test'] });
      expect((await decide('aEditor', id, { decision: 'approve', comment: 'Fine by me' })).json().data.pipeline.status).toBe('paused');
      expect((await decide('aEditor', id, { decision: 'approve' })).json()).toMatchObject({ status: 409, message: 'You have already decided this review' });
      const review = (await call('aAdmin', 'GET', `/v2/admin/forms/submissions/${id}/`)).json().data.review;
      expect(review.decisions).toMatchObject([{ by: 'editor@a.test', outcome: 'approve', comment: 'Fine by me' }]);
      await decide('aAdmin', id, { decision: 'approve' });
      expect((await row(id)).tags).toEqual([]);
      await decide('aOwner', id, { decision: 'approve' });
      expect((await row(id)).tags).toEqual(['approved']);
      expect((await state(id)).reviews.legal.decisions.map((d: any) => d.by)).toEqual(['editor@a.test', 'admin@a.test', 'owner@a.test']);
      expect((await timeline(id)).filter((t) => t === 'review_decided')).toHaveLength(3);
    });

    it('all: one rejection ends it; quorum: enough approvals, or no longer reachable', async () => {
      const three = ['editor@a.test', 'admin@a.test', 'owner@a.test'];
      const all = await waiting({ mode: 'all', reviewers: three });
      await decide('aEditor', all.id, { decision: 'approve' });
      await decide('aAdmin', all.id, { decision: 'reject', comment: 'No budget' });
      expect((await row(all.id)).tags).toEqual(['rejected']);
      expect((await decide('aOwner', all.id, { decision: 'approve' })).statusCode).toBe(409);

      const met = await waiting({ mode: { quorum: 2 }, reviewers: three });
      await decide('aEditor', met.id, { decision: 'reject' });
      await decide('aAdmin', met.id, { decision: 'approve' });
      expect((await row(met.id)).tags).toEqual([]);
      await decide('aOwner', met.id, { decision: 'approve' });
      expect((await row(met.id)).tags).toEqual(['approved']);

      const lost = await waiting({ mode: { quorum: 2 }, reviewers: three });
      await decide('aEditor', lost.id, { decision: 'reject' });
      await decide('aAdmin', lost.id, { decision: 'reject' });
      expect((await row(lost.id)).tags).toEqual(['rejected']);
    });
  });

  describe('request changes', () => {
    const resumeLink = () => /https:\/\/site\.example\/book\?resume=([A-Za-z0-9_-]+)/.exec(mail.at(-1)!.text)!;

    it('a response that is sent back keeps its uploaded file (spec 081)', async () => {
      const storage = memoryStorage();
      resetStorageDriver(storage.driver);
      try {
        const withFile = { ...definition, fields: [...definition.fields, { key: 'cv', type: 'file', label: 'CV' }] };
        let file: { id: string; url: string; name: string } | undefined;
        const { id, key, formId } = await waiting({ request_changes: {}, reviewers: ['editor@a.test'] }, 'aDev', async (formId) => {
          file = await storeUpload(fx.env.aDev.id, formId, withFile as never, 'cv', { filename: 'cv.pdf', buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n') });
          return { name: 'Ada', email: 'ada@example.com', cv: file };
        }, withFile);
        expect(((await row(id)).answers as { cv: { url: string } }).cv.url).toBe(file!.url);
        mail.length = 0;
        expect((await decide('aEditor', id, { decision: 'request_changes', comment: 'Please add the venue.' })).statusCode).toBe(200);
        const token = resumeLink()[1]!;
        // The link gives the answers back, the file among them
        const draft = await app.inject({ method: 'GET', url: `/v2/forms/${key}/drafts/${token}/?auth_token=${fx.env.aDev.read}` });
        expect(draft.json().data.answers.cv).toMatchObject({ id: file!.id, url: file!.url });
        // Sending the form again: the same file is still the answer
        const again = await app.inject({ method: 'POST', url: `/v2/forms/${key}/submissions/?auth_token=${fx.env.aDev.read}`, payload: { answers: { ...draft.json().data.answers, venue: 'The Harbour Room' }, resume_token: token, started_token: signStartedToken(formId, Date.now() - 500, TOKEN_SECRET) } });
        expect(again.statusCode, again.body).toBeLessThan(300);
        expect(await prisma.formSubmission.count({ where: { formId } })).toBe(1);
        expect((await row(id)).answers).toMatchObject({ venue: 'The Harbour Room', cv: { id: file!.id, url: file!.url, name: 'cv.pdf', type: 'application/pdf' } });
        expect(storage.files.size).toBe(1);
      } finally {
        resetStorageDriver();
      }
    });

    it('sends the response back with the comment, takes it in again as the same response, and asks again', async () => {
      const { id, key, formId } = await waiting({ request_changes: { max_rounds: 2 }, reviewers: ['editor@a.test'] });
      mail.length = 0;
      const back = await decide('aEditor', id, { decision: 'request_changes', comment: 'Please add the venue.' });
      expect(back.statusCode).toBe(200);
      expect((await state(id))).toMatchObject({ status: 'paused', waiting: 'changes', changes: { step: 'legal', round: 1, by: 'editor@a.test' } });
      expect(mail).toHaveLength(1);
      expect(mail[0]).toMatchObject({ to: ['ada@example.com'], subject: 'Changes needed: your Booking response' });
      expect(mail[0]!.text).toContain('Please add the venue.');
      const token = resumeLink()[1]!;
      // Nothing can be decided while it is with the respondent
      expect((await decide('aEditor', id, { decision: 'approve' })).statusCode).toBe(409);
      expect((await call('aViewer', 'GET', `/v2/admin/forms/submissions/${id}/`)).json().data.review).toMatchObject({ waiting: 'changes', round: 1, requested_by: 'editor@a.test', comment: 'Please add the venue.' });

      // The respondent opens the link: their answers are there
      const draft = await app.inject({ method: 'GET', url: `/v2/forms/${key}/drafts/${token}/?auth_token=${fx.env.aDev.read}` });
      expect(draft.json().data.answers).toEqual({ name: 'Ada', email: 'ada@example.com' });
      // ...and sends the form again
      mail.length = 0;
      const again = await app.inject({ method: 'POST', url: `/v2/forms/${key}/submissions/?auth_token=${fx.env.aDev.read}`, payload: { answers: { name: 'Ada', email: 'ada@example.com', venue: 'The Harbour Room' }, resume_token: token, started_token: signStartedToken(formId, Date.now() - 500, TOKEN_SECRET) } });
      expect(again.statusCode, again.body).toBeLessThan(300);
      expect(await prisma.formSubmission.count({ where: { formId } })).toBe(1);
      const after = await row(id);
      expect(after.answers).toEqual({ name: 'Ada', email: 'ada@example.com', venue: 'The Harbour Room' });
      expect(after.spam).toBe(false);
      expect(after.pipeline).toMatchObject({ status: 'paused', waiting: 'review', rounds: { legal: 1 } });
      expect(await timeline(id)).toEqual(expect.arrayContaining(['changes_requested', 'resubmitted']));
      // The reviewer is asked again, with links of the new round
      expect(mail.filter((m) => m.subject.includes('Review needed')).map((m) => m.to)).toEqual([['editor@a.test']]);
      // The link is used up
      expect((await app.inject({ method: 'GET', url: `/v2/forms/${key}/drafts/${token}/?auth_token=${fx.env.aDev.read}` })).statusCode).toBe(404);

      // Round two, then the limit: a third request takes the reject path and writes to nobody
      await decide('aEditor', id, { decision: 'request_changes', comment: 'And the date.' });
      const second = resumeLink()[1]!;
      await app.inject({ method: 'POST', url: `/v2/forms/${key}/submissions/?auth_token=${fx.env.aDev.read}`, payload: { answers: { name: 'Ada', email: 'ada@example.com', venue: 'The Harbour Room, 4 May' }, resume_token: second } });
      expect((await call('aEditor', 'GET', `/v2/admin/forms/submissions/${id}/`)).json().data.review.changes).toEqual({ round: 3, max_rounds: 2, at_limit: true });
      mail.length = 0;
      const over = await decide('aEditor', id, { decision: 'request_changes', comment: 'Once more.' });
      expect(over.statusCode).toBe(200);
      expect(mail.filter((m) => m.to[0] === 'ada@example.com')).toEqual([]);
      expect((await row(id)).tags).toEqual(['rejected']);
      expect(await timeline(id)).toContain('changes_limit_reached');
    });

    it('is not offered, and is refused by name, when the response cannot be sent back', async () => {
      await prisma.organization.update({ where: { id: fx.env.aDev.id }, data: { settings: {} } });
      const { id } = await waiting({ request_changes: {}, reviewers: ['editor@a.test'] });
      const review = (await call('aEditor', 'GET', `/v2/admin/forms/submissions/${id}/`)).json().data.review;
      expect(review.outcomes.map((o: any) => o.id)).toEqual(['approve', 'reject', 'escalate']);
      expect(review.changes.unavailable).toBe('the environment has no site address (Settings → SEO)');
      const res = await decide('aEditor', id, { decision: 'request_changes', comment: 'x' });
      expect(res.json()).toMatchObject({ status: 409, code: 'CHANGES_UNAVAILABLE' });
      expect((await state(id)).review.decisions).toEqual([]);
    });

    const send = (key: string, token: string | undefined, answers: object, formId?: string) =>
      app.inject({ method: 'POST', url: `/v2/forms/${key}/submissions/?auth_token=${fx.env.aDev.read}`, payload: { answers, ...(token && { resume_token: token }), ...(formId && { started_token: signStartedToken(formId, Date.now() - 10_000, TOKEN_SECRET) }) } });
    const sentBack = async (config: Record<string, unknown> = {}) => {
      const made = await waiting({ request_changes: {}, reviewers: ['editor@a.test'], ...config });
      expect((await decide('aEditor', made.id, { decision: 'request_changes', comment: 'Add the venue.' })).statusCode).toBe(200);
      return { ...made, token: resumeLink()[1]! };
    };
    const changed = { name: 'Ada', email: 'ada@example.com', venue: 'Late' };
    const original = { name: 'Ada', email: 'ada@example.com' };

    it('an expired link changes nothing', async () => {
      const { id, key, token } = await sentBack();
      await prisma.formDraft.updateMany({ where: { submissionId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await send(key, token, changed)).json()).toMatchObject({ status: 410, code: 'LINK_EXPIRED' });
      expect((await row(id)).answers).toEqual(original);
      expect((await state(id)).waiting).toBe('changes');
    });

    it('a link of another form is no link here: it neither changes that response nor counts as its answer', async () => {
      const first = await sentBack();
      const other = await waiting({ reviewers: ['editor@a.test'] });
      const res = await send(other.key, first.token, changed, other.formId);
      expect(res.statusCode, res.body).toBeLessThan(300);
      expect((await row(first.id)).answers).toEqual(original);
      expect((await state(first.id)).waiting).toBe('changes');
      expect(await prisma.formSubmission.count({ where: { formId: other.formId } })).toBe(2);
    });

    it('a link whose response no longer waits for changes changes nothing: run again, decided, or marked as spam', async () => {
      // Run again by an Admin: the review starts over, and the old link is not a way to replace the answers
      const rerun = await sentBack();
      expect((await call('aAdmin', 'POST', `/v2/admin/forms/submissions/${rerun.id}/rerun/`, {})).statusCode).toBe(200);
      expect((await send(rerun.key, rerun.token, changed)).json()).toMatchObject({ status: 409, code: 'CHANGES_NOT_WAITING' });
      expect((await decide('aEditor', rerun.id, { decision: 'approve' })).statusCode).toBe(200);
      expect((await send(rerun.key, rerun.token, changed)).json()).toMatchObject({ status: 409, code: 'CHANGES_NOT_WAITING' });
      const after = await row(rerun.id);
      expect(after.answers).toEqual(original);
      expect(after.tags).toEqual(['approved']);
      expect(await prisma.formSubmission.count({ where: { formId: rerun.formId } })).toBe(1);
      expect((await timeline(rerun.id)).filter((t) => t === 'created')).toHaveLength(1);

      // Marked as spam while it waits: the link does not clear the mark or start the pipeline again
      const spam = await sentBack();
      expect((await call('aAdmin', 'PATCH', `/v2/admin/forms/submissions/${spam.id}/`, { spam: true })).statusCode).toBe(200);
      expect((await send(spam.key, spam.token, changed)).json()).toMatchObject({ status: 409, code: 'CHANGES_NOT_WAITING' });
      expect(await row(spam.id)).toMatchObject({ spam: true, answers: original });
    });

    it('saving along the way keeps the answers in the draft: the response changes when the form is sent, and the link lasts no longer', async () => {
      const { id, key, formId, token } = await sentBack();
      const form = (await call('key', 'GET', `/v2/admin/forms/${formId}/`)).json().data;
      expect((await call('key', 'PATCH', `/v2/admin/forms/${formId}/`, { settings: { ...form.settings, partial_entries: true, save_and_continue: true } })).statusCode).toBe(200);
      const before = await prisma.formDraft.findFirstOrThrow({ where: { submissionId: id } });
      const saved = await app.inject({ method: 'POST', url: `/v2/forms/${key}/drafts/?auth_token=${fx.env.aDev.read}`, payload: { answers: { name: 'A' }, resume_token: token } });
      expect(saved.statusCode, saved.body).toBeLessThan(300);
      expect(saved.json().data).toMatchObject({ resume_token: token, expires_at: before.expiresAt.toISOString() });
      const draft = await prisma.formDraft.findFirstOrThrow({ where: { submissionId: id } });
      expect(draft.answers).toEqual({ name: 'A' });
      expect(draft.expiresAt).toEqual(before.expiresAt);
      // The response itself is as it was, and still one response
      expect(await row(id)).toMatchObject({ answers: original, email: 'ada@example.com', partial: false });
      expect(await prisma.formSubmission.count({ where: { formId } })).toBe(1);
      expect((await state(id)).waiting).toBe('changes');
    });

    it('the form sent twice at once with the same link is one resubmission', async () => {
      const { id, key, formId, token } = await sentBack();
      mail.length = 0;
      const results = await Promise.all([send(key, token, changed), send(key, token, changed)]);
      expect(results.map((r) => (r.statusCode < 300 ? 'ok' : r.json().code)).sort()).toEqual(['CHANGES_NOT_WAITING', 'ok']);
      expect(await prisma.formSubmission.count({ where: { formId } })).toBe(1);
      expect((await timeline(id)).filter((t) => t === 'resubmitted')).toHaveLength(1);
      expect(mail.filter((m) => m.subject.includes('Review needed'))).toHaveLength(1);
      expect((await row(id)).answers).toEqual(changed);
    });

    it('a form that has closed since still takes the answer it asked for', async () => {
      const { id, key, formId, token } = await sentBack();
      expect((await call('key', 'POST', `/v2/admin/forms/${formId}/close/`, {})).statusCode).toBe(200);
      const res = await send(key, token, changed);
      expect(res.statusCode, res.body).toBeLessThan(300);
      expect((await row(id)).answers).toEqual(changed);
      expect((await state(id)).waiting).toBe('review');
      // ...and nobody else gets in
      expect((await send(key, undefined, changed, formId)).statusCode).toBeGreaterThanOrEqual(400);
    });

    it('a request that could not be sent is refused by name: nothing is recorded as decided', async () => {
      const { id } = await waiting({ request_changes: {}, reviewers: ['editor@a.test'] });
      failMail = /^Changes needed/;
      const res = await decide('aEditor', id, { decision: 'request_changes', comment: 'Add the venue.' });
      expect(res.json()).toMatchObject({ status: 409, code: 'CHANGES_NOT_SENT' });
      expect((await state(id))).toMatchObject({ status: 'paused', waiting: 'review', review: { decisions: [] } });
      const events = await timeline(id);
      expect(events).toContain('changes_not_sent');
      expect(events).not.toContain('review_decided');
      expect(events).not.toContain('changes_requested');
      expect(await prisma.formDraft.count({ where: { submissionId: id } })).toBe(0);
      // The reviewer can still decide
      failMail = null;
      expect((await decide('aEditor', id, { decision: 'approve' })).statusCode).toBe(200);
    });

    it('a response that never comes in again returns to its reviewers when the link runs out', async () => {
      const { id, key, token } = await sentBack();
      const current = await state(id);
      expect(new Date(current.changes.expires_at).getTime()).toBeGreaterThan(Date.now());
      expect((await sweepPipelines(new Date())).resumed).toBe(0);
      expect((await state(id)).waiting).toBe('changes');
      mail.length = 0;
      await sweepPipelines(new Date(new Date(current.changes.expires_at).getTime() + 1000));
      expect((await state(id))).toMatchObject({ status: 'paused', waiting: 'review', rounds: { legal: 1 } });
      expect(await timeline(id)).toContain('changes_expired');
      expect(mail.filter((m) => m.subject.includes('Review needed')).map((m) => m.to)).toEqual([['editor@a.test']]);
      // The link is gone with it: used now, it is an ordinary new response, never a change to this one
      await send(key, token, changed);
      expect((await row(id)).answers).toEqual(original);
    });
  });

  describe('reviewers who cannot decide', () => {
    it('asks the Admin UI with a signed question, holds the step when nobody can decide, and tells the Admins', async () => {
      directory = { can: [], admins: ['admin@a.test', 'owner@a.test'] };
      const { id } = await waiting();
      expect(asked).toHaveLength(1);
      const question = JSON.parse(asked[0]!.body);
      expect(question).toEqual({ environment_id: 'env_a_dev', emails: REVIEWERS });
      const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(asked[0]!.headers['x-loomwork-signature']!)!;
      expect(v1).toBe(createHmac('sha256', ACCESS_SECRET).update(`reviewers:${t}:env_a_dev:${asked[0]!.body}`).digest('hex'));
      // No key and no secret went along
      expect(JSON.stringify(asked[0])).not.toContain(fx.env.aDev.write);
      expect(JSON.stringify(asked[0])).not.toContain(ACCESS_SECRET);

      expect((await state(id)).review.held).toBe('none of the reviewers can decide in this environment');
      expect(await timeline(id)).toContain('review_held');
      expect(mail.find((m) => m.subject.includes('A review is held'))).toMatchObject({ to: ['admin@a.test', 'owner@a.test'] });
      expect((await call('aAdmin', 'GET', `/v2/admin/forms/submissions/${id}/`)).json().data.review.held).toBeTruthy();
    });

    it('believes only an answer the Admin UI signed for this very question', async () => {
      directory = { can: [], admins: ['attacker@elsewhere.test'] };
      answerSigned = false;
      const { id } = await waiting();
      expect(await timeline(id)).toContain('reviewers_unchecked');
      expect((await state(id)).review.held).toBeUndefined();
      expect(mail.some((m) => m.to.includes('attacker@elsewhere.test'))).toBe(false);
    });

    it('goes ahead, and says the reviewers were not checked, when the Admin UI cannot be asked', async () => {
      directory = null;
      const { id } = await waiting();
      expect(await timeline(id)).toContain('reviewers_unchecked');
      expect((await state(id)).review.held).toBeUndefined();
      expect((await decide('aEditor', id, { decision: 'approve' })).statusCode).toBe(200);
    });
  });

  describe('hooks, events and the audit log', () => {
    it('a gate can refuse a decision; webhooks say what was decided', async () => {
      await prisma.webhook.create({ data: { organizationId: fx.env.aDev.id, name: 'All', url: 'https://hooks.example/all', events: ['FORM_ALL'], isActive: true } });
      const { id } = await waiting();
      setHookSource('test', (event) => (event === 'forms:review:before_decide' ? [{ name: 'four-eyes', kind: 'gate' as const, source: 'module' as const, priority: 1, timeoutMs: 500, failMode: 'closed' as const, call: async (p: any) => ({ allow: p.input.decision !== 'reject', message: 'A rejection needs a second reviewer.' }) }] : []));
      expect((await decide('aEditor', id, { decision: 'reject', comment: 'No' })).json()).toMatchObject({ status: 422, code: 'HOOK_REFUSED', message: 'A rejection needs a second reviewer.' });
      expect((await state(id)).review.decisions).toEqual([]);
      add.mockClear();
      expect((await decide('aEditor', id, { decision: 'escalate', comment: 'Above my limit' })).statusCode).toBe(200);
      const events = add.mock.calls.map((c) => (c[1] as { event: string }).event);
      expect(events).toContain('form.submission.decided');
      expect(events).not.toContain('form.submission.approved');
      const decided = add.mock.calls.map((c) => c[1] as any).find((j) => j.event === 'form.submission.decided');
      expect(JSON.stringify(decided)).toContain('escalate');
    });

    it('approve still fires approved, and decided beside it; request changes fires its own event', async () => {
      await prisma.webhook.create({ data: { organizationId: fx.env.aDev.id, name: 'All', url: 'https://hooks.example/all', events: ['FORM_ALL'], isActive: true } });
      const a = await waiting({ reviewers: ['editor@a.test'] });
      add.mockClear();
      await decide('aEditor', a.id, { decision: 'approve' });
      const events = () => add.mock.calls.map((c) => (c[1] as { event: string }).event);
      expect(events()).toEqual(expect.arrayContaining(['form.submission.approved', 'form.submission.decided']));
      const b = await waiting({ reviewers: ['editor@a.test'], request_changes: {} });
      add.mockClear();
      await decide('aEditor', b.id, { decision: 'request_changes', comment: 'Add the venue.' });
      expect(events()).toContain('form.submission.changes_requested');
    });

    it('records who decided, with no token and no comment text in the audit log', async () => {
      const { id } = await waiting();
      const token = await tokenFor(id, 'editor@a.test', 'approve');
      await decide('aEditor', id, { decision: 'approve', comment: 'Confidential remark', token });
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id, action: 'forms.submission.reviewed' } });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ actorLabel: 'editor@a.test', outcome: 'success', resourceId: id });
      const text = JSON.stringify(events);
      expect(text).not.toContain(token);
      expect(text).not.toContain('Confidential remark');
    });
  });
});
