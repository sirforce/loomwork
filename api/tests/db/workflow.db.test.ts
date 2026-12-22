/**
 * Content workflow against the real database (spec 051): the review pipeline end to end, who may act at each
 * stage, change requests, simultaneous approvals, and the events that follow.
 */
import { describe, it, expect, beforeEach, vi, afterAll } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { REVIEW_MAIL_PER_HOUR, setWorkflowMailer } from '../../src/modules/workflow/workflow.service.js';
import { routeDoc } from '../../src/shared/http/route-docs.js';
import { problems } from './conforms.js';
import { resetRateStore } from '../../src/shared/rate-limit/store.js';
import { createAccessFixture, createPageType, REVIEW_PIPELINE as PIPELINE, type AccessFixture, type PersonName } from './fixtures.js';

const app = await buildApp({ logger: false });
await app.ready();
afterAll(() => app.close());

describe('content workflow (database)', () => {
  let fx: AccessFixture;
  let pageId: string;

  const call = (person: PersonName | 'key', method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
    app.inject({ method, url, headers: person === 'key' ? fx.bearer(fx.env.aDev.write) : fx.as(person, 'aDev')!, ...(payload !== undefined && { payload: payload as object }) });
  /** People say which stage they are acting on (it is required of them); by default, the one the item is at */
  const act = async (person: PersonName | 'key', action: string, comment?: string, stage?: string) => {
    const at = stage ?? (person === 'key' ? undefined : (await prisma.workflowInstance.findFirst({ where: { contentId: pageId }, orderBy: { startedAt: 'desc' } }))?.currentStageId);
    return call(person, 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action, ...(comment && { comment }), ...(at && { stage_id: at }) });
  };
  const events = () => add.mock.calls.map((c) => (c[1] as { event: string }).event);
  const lastEvent = () => (add.mock.calls.at(-1)![1] as { payload: { data: Record<string, any> } }).payload.data;

  let mail: Array<{ to: string[]; subject: string; text: string }>;

  beforeEach(async () => {
    mail = [];
    setWorkflowMailer(async (m) => void mail.push(m));
    resetRateStore();
    add.mockClear();
    fx = await createAccessFixture();
    await createPageType(fx.env.aDev.id);
    const created = await call('key', 'POST', '/v2/pages/', { page_type: 'landing-page', slug: 'launch', status: 'draft', fields: { headline: 'Launch day' } });
    expect(created.statusCode).toBe(202);
    pageId = (await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'launch' } })).id;
    await prisma.webhook.create({ data: { organizationId: fx.env.aDev.id, name: 'All', url: 'https://hooks.example/all', events: ['WORKFLOW_ALL', 'PAGE_ALL'], isActive: true } });
    add.mockClear();
    expect((await call('aAdmin', 'POST', '/v2/workflows/', PIPELINE)).statusCode).toBe(201);
  });

  it('takes an item from draft to published through every stage, recording who did what', async () => {
    const started = await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
    expect(started.statusCode).toBe(201);
    expect(started.json().data).toMatchObject({
      status: 'in_progress',
      content: { type: 'page', id: pageId },
      current_stage: { id: 'editorial', name: 'Editorial review' },
      started_by: { type: 'admin_user', id: 'usr_a_editor', email: 'editor@a.test' },
      assigned_to: null,
    });
    expect(events()).toEqual(['workflow.started']);
    expect(lastEvent()).toMatchObject({ type: 'workflow', content: { type: 'page', id: pageId, title: 'launch' }, stage: { id: 'editorial' }, actor: { id: 'usr_a_editor' } });

    // Editorial: any Editor or Admin
    let res = await act('aEditor', 'approve', 'Reads well');
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ previous_stage: 'Editorial review', current_stage: { id: 'legal' }, status: 'in_progress', published: false });

    // Legal: assigned to one named person. Another Editor cannot act; the named Admin can.
    expect((await call('aEditor', 'GET', `/v2/content/page/${pageId}/workflow/`)).json().data.assigned_to).toEqual({ id: 'usr_a_admin' });
    res = await act('aEditor', 'approve');
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toMatch(/assigned to someone else/);
    expect((await act('aAdmin', 'approve')).statusCode).toBe(200);

    // Final: waits for the Owner role. Still a draft until the last approval.
    const waiting = (await call('aOwner', 'GET', '/v2/workflows/my-assignments/')).json();
    expect(waiting.meta.count).toBe(1);
    expect(waiting.data[0]).toMatchObject({ content: { id: pageId, title: 'launch' }, current_stage: { id: 'final' }, assigned_to_role: 'OWNER' });
    expect((await call('aEditor', 'GET', '/v2/workflows/my-assignments/')).json().meta.count).toBe(0);
    expect((await prisma.page.findUniqueOrThrow({ where: { id: pageId } })).status).toBe('DRAFT');

    add.mockClear();
    res = await act('aOwner', 'approve');
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ status: 'approved', current_stage: null, published: true });
    // A finished review has the shape the API reference gives (the matrix only sees reviews in progress)
    expect(problems(routeDoc('POST', '/v2/content/:contentType/:contentId/workflow/action/')!.response![200]!, res.json())).toEqual([]);

    // Published the way the editor publishes: a published version, and the page's own event
    const page = await prisma.page.findUniqueOrThrow({ where: { id: pageId }, include: { versions: { orderBy: { versionNumber: 'desc' } } } });
    expect(page.status).toBe('PUBLISHED');
    expect(page.versions[0]).toMatchObject({ status: 'PUBLISHED', isDraft: false, fields: { headline: 'Launch day' } });
    expect(events().sort()).toEqual(['page.published', 'workflow.approved']);
    const live = await app.inject({ method: 'GET', url: `/v2/pages/landing-page/launch/?auth_token=${fx.env.aDev.read}` });
    expect(live.statusCode).toBe(200);

    const read = await call('aViewer', 'GET', `/v2/content/page/${pageId}/workflow/`);
    expect(problems(routeDoc('GET', '/v2/content/:contentType/:contentId/workflow/')!.response![200]!, read.json())).toEqual([]);
    const history = read.json().data;
    expect(history.status).toBe('approved');
    expect(history.available_actions).toEqual([]);
    expect(history.history.map((h: any) => [h.action, h.actor.id, h.to_stage])).toEqual([
      ['approve', 'usr_a_owner', 'Final sign-off'],
      ['approve', 'usr_a_admin', 'Final sign-off'],
      ['approve', 'usr_a_editor', 'Legal review'],
      ['submit', 'usr_a_editor', 'Editorial review'],
    ]);
    expect(history.history[2].comment).toBe('Reads well');

    // Stored as a person, never with the role they held
    const rows = await prisma.workflowHistory.findMany();
    expect(rows.every((r) => !('role' in (r.actor as object)))).toBe(true);
  });

  it('returns an item to its author when changes are requested, and takes it back on resubmit', async () => {
    await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
    let res = await act('aAdmin', 'request_changes', 'Tighten the intro');
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ status: 'in_progress', current_stage: { id: 'editorial' } });

    let status = (await call('aViewer', 'GET', `/v2/content/page/${pageId}/workflow/`)).json().data;
    expect(status).toMatchObject({ status: 'changes_requested', assigned_to: { id: 'usr_a_editor', email: 'editor@a.test' } });
    expect(status.available_actions.map((a: any) => a.action)).toEqual(['submit', 'cancel']);
    expect((await call('aEditor', 'GET', '/v2/workflows/my-assignments/')).json().data[0]).toMatchObject({ status: 'changes_requested' });

    // Nothing but a resubmit moves it, and only its author or an Admin can
    expect((await act('aAdmin', 'approve')).statusCode).toBe(400);
    expect((await act('aEditor', 'submit')).statusCode).toBe(200);
    status = (await call('aViewer', 'GET', `/v2/content/page/${pageId}/workflow/`)).json().data;
    expect(status).toMatchObject({ status: 'in_progress', current_stage: { id: 'editorial' }, assigned_to: null });

    // A stage can also send it to a named earlier stage
    await act('aAdmin', 'approve');
    res = await act('aAdmin', 'request_changes');
    expect(res.json().data).toMatchObject({ current_stage: { id: 'editorial' }, status: 'in_progress' });
    expect(events().filter((e) => e === 'workflow.stage_changed').length).toBe(4);
  });

  it('enforces stage rules: comments, skipping, rejection, who may cancel', async () => {
    await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});

    expect((await act('aViewer', 'approve')).statusCode).toBe(403);
    expect((await act('aEditor', 'reject')).json()).toMatchObject({ status: 400, message: 'A comment is required for this action' });
    expect((await act('aEditor', 'submit')).json().message).toBe('"submit" is not available at this stage');
    expect((await act('aEditor', 'publish')).statusCode).toBe(400);

    // Skipping needs a role the stage lists
    expect((await act('aEditor', 'skip')).json()).toMatchObject({ status: 403, message: 'Your role cannot skip this stage' });
    expect((await act('aAdmin', 'skip')).json().data).toMatchObject({ current_stage: { id: 'legal' } });
    expect((await act('aAdmin', 'skip')).json()).toMatchObject({ status: 400, message: 'This stage cannot be skipped' });

    // Cancel: the person who started it or an Admin, nobody else
    const other = await call('aViewer', 'POST', `/v2/content/page/${pageId}/workflow/cancel/`, {});
    expect(other.statusCode).toBe(403);
    const cancelled = await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/cancel/`, { comment: 'Not ready' });
    expect(cancelled.json().data).toMatchObject({ status: 'cancelled', current_stage: null });
    expect(events().at(-1)).toBe('workflow.cancelled');
    expect((await prisma.page.findUniqueOrThrow({ where: { id: pageId } })).status).toBe('DRAFT');

    // Finished: nothing more to act on, and the item can go through review again
    expect((await act('aAdmin', 'approve')).statusCode).toBe(404);
    expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {})).statusCode).toBe(201);
    expect((await act('aAdmin', 'reject', 'Off brief')).json().data).toMatchObject({ status: 'rejected' });
    expect(await prisma.workflowInstance.count({ where: { contentId: pageId } })).toBe(2);
  });

  it('gives one outcome when two people approve at the same moment', async () => {
    await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
    // Each says which stage they are looking at, as the Admin UI does
    const results = await Promise.all([act('aEditor', 'approve', undefined, 'editorial'), act('aAdmin', 'approve', undefined, 'editorial'), act('aOwner', 'approve', undefined, 'editorial')]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json()).toMatchObject({ code: 'CONFLICT' });

    const instance = await prisma.workflowInstance.findFirstOrThrow({ where: { contentId: pageId }, include: { history: true } });
    expect(instance.currentStageId).toBe('legal');
    expect(instance.history.filter((h) => h.action === 'APPROVE')).toHaveLength(1);

    // A stale screen: the item is at legal now, the person still sees editorial
    expect((await act('aAdmin', 'approve', undefined, 'editorial')).statusCode).toBe(409);
    expect((await act('aAdmin', 'approve', undefined, 'legal')).statusCode).toBe(200);
  });

  it('allows one workflow in progress per item, however many starts arrive together', async () => {
    const starts = await Promise.all([1, 2, 3, 4].map(() => call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {})));
    expect(starts.map((r) => r.statusCode).sort()).toEqual([201, 409, 409, 409]);
    expect(await prisma.workflowInstance.count()).toBe(1);
    expect(events().filter((e) => e === 'workflow.started')).toHaveLength(1);
  });

  it('asks a person which stage they mean; a key acting alone may leave it out', async () => {
    await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
    const bare = await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action: 'approve' });
    expect(bare.json()).toMatchObject({ status: 400, message: 'stage_id is required: the stage you are acting on' });
    expect((await call('key', 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action: 'approve' })).statusCode).toBe(200);
  });

  it('does not approve an item that was edited after it reached the stage, unless the reviewer says they saw it', async () => {
    await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
    await new Promise((r) => setTimeout(r, 15));
    expect((await call('key', 'PATCH', '/v2/pages/landing-page/launch/', { status: 'draft', fields: { headline: 'Changed after it was sent' } })).statusCode).toBe(202);

    const blind = await act('aAdmin', 'approve');
    expect(blind.json()).toMatchObject({ status: 409, code: 'CONTENT_CHANGED' });
    expect((await prisma.workflowInstance.findFirstOrThrow()).currentStageId).toBe('editorial');
    // Other actions are not about the text being right
    expect((await act('aAdmin', 'request_changes')).statusCode).toBe(200);
    // The author resubmits: the stage starts again, with the text as it now is
    await new Promise((r) => setTimeout(r, 15));
    expect((await act('aEditor', 'submit')).statusCode).toBe(200);
    expect((await act('aAdmin', 'approve')).statusCode).toBe(200);

    // Edited again while at legal: approved knowingly
    await new Promise((r) => setTimeout(r, 15));
    await call('key', 'PATCH', '/v2/pages/landing-page/launch/', { status: 'draft', fields: { headline: 'One more change' } });
    expect((await act('aAdmin', 'approve')).statusCode).toBe(409);
    const seen = await call('aAdmin', 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action: 'approve', stage_id: 'legal', acknowledge_changes: true });
    expect(seen.statusCode).toBe(200);
  });

  it('says what is wrong when the approved item does not fit its type (spec 079)', async () => {
    const { pageType } = await prisma.page.findFirstOrThrow({ where: { id: pageId }, select: { pageType: true } });
    const { fields } = pageType!.schema as { fields: object[] };
    await prisma.pageType.update({ where: { id: pageType!.id }, data: { schema: { fields: [...fields, { key: 'lead', name: 'Lead', type: 'short_text', required: true }] } } });
    await call('key', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
    for (let n = 0; n < 2; n++) await call('key', 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action: 'approve' });
    const res = await call('key', 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action: 'approve' });
    expect(res.json().data).toMatchObject({ status: 'approved', published: false, publish_error: expect.stringContaining('Lead is required') });
    expect(await prisma.page.findFirst({ where: { id: pageId } })).toMatchObject({ status: 'DRAFT' });
  });

  it('keeps the approval when publishing fails, and says the item is not live', async () => {
    await call('key', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
    await call('key', 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action: 'approve' });
    await call('key', 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action: 'approve' });
    add.mockClear();
    const { PagesService } = await import('../../src/modules/pages/pages.service.js');
    const broken = vi.spyOn(PagesService.prototype, 'update').mockRejectedValueOnce(new Error('database went away at host 10.0.0.5'));
    const res = await call('key', 'POST', `/v2/content/page/${pageId}/workflow/action/`, { action: 'approve' });
    broken.mockRestore();

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ status: 'approved', published: false, publish_error: 'The review is approved, but the item could not be published. Publish it from the editor.' });
    expect(res.body).not.toContain('10.0.0.5');
    expect((await prisma.workflowInstance.findFirstOrThrow()).status).toBe('APPROVED');
    expect((await prisma.page.findUniqueOrThrow({ where: { id: pageId } })).status).toBe('DRAFT');
    expect(events()).toEqual(['workflow.approved']);
    // Put right the ordinary way
    expect((await call('key', 'PATCH', '/v2/pages/landing-page/launch/', { status: 'published' })).statusCode).toBe(202);
    expect((await prisma.page.findUniqueOrThrow({ where: { id: pageId } })).status).toBe('PUBLISHED');
  });

  it('reads a workflow whose stored stages are not what the API would have written, without failing', async () => {
    const wf = await prisma.workflowDefinition.findFirstOrThrow();
    await prisma.workflowDefinition.update({ where: { id: wf.id }, data: { stages: [{ id: 'odd', name: 'Odd', order: 1 }, null, 'x', { name: 'no id' }] } });
    expect((await call('aViewer', 'GET', `/v2/workflows/${wf.id}/`)).json().data.stages).toEqual([expect.objectContaining({ id: 'odd', assignable_roles: [], actions: [] })]);
    expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {})).statusCode).toBe(201);
    expect((await call('aOwner', 'GET', '/v2/workflows/my-assignments/')).statusCode).toBe(200);
    expect((await call('aEditor', 'GET', '/v2/workflows/my-assignments/')).json().meta.count).toBe(0);
    expect((await act('aEditor', 'approve')).statusCode).toBe(400);
    expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/cancel/`, {})).statusCode).toBe(200);
  });

  describe('review mail (API coverage)', () => {
    it('tells a named assignee when an item is handed to them or returned for changes, never the person who acted', async () => {
      await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
      // The first stage waits for a role: the API knows no addresses for a role, so nothing is sent by itself
      expect(mail).toEqual([]);

      await call('aAdmin', 'POST', `/v2/content/page/${pageId}/workflow/reassign/`, { assign_to_user_id: 'usr_a_owner', assign_to_email: 'owner@a.test' });
      expect(mail).toHaveLength(1);
      expect(mail[0]).toMatchObject({ to: ['owner@a.test'], subject: 'Review needed: launch' });
      expect(mail[0]!.text).toContain('Workflow: Editorial');
      expect(mail[0]!.text).toContain('Stage: Editorial review');
      expect(mail[0]!.text).toContain('Sent by: admin@a.test');

      // Changes requested: back to the author, who is told
      await act('aOwner', 'request_changes', 'Tighten the intro');
      expect(mail.at(-1)).toMatchObject({ to: ['editor@a.test'], subject: 'Changes requested: launch' });
      // The author resubmits; nobody is named at the stage again, so no mail. Reassigning to yourself sends none either.
      const before = mail.length;
      await act('aEditor', 'submit');
      await call('aAdmin', 'POST', `/v2/content/page/${pageId}/workflow/reassign/`, { assign_to_user_id: 'usr_a_admin', assign_to_email: 'admin@a.test' });
      expect(mail).toHaveLength(before);
    });

    it('lets a caller tell chosen people about the stage, in a fixed shape', async () => {
      await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
      const res = await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/notify/`, { emails: ['Admin@A.test', 'admin@a.test', 'owner@a.test'], message: 'Needed by Friday\r\nThanks' });
      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual({ sent: 2 });
      // One mail each: nobody sees who else was asked
      expect(mail.map((m) => m.to)).toEqual([['admin@a.test'], ['owner@a.test']]);
      expect(mail[0]).toMatchObject({ subject: 'Review needed: launch' });
      expect(mail[0]!.text).toContain('Needed by Friday\nThanks');
      expect(mail[0]!.text).toContain('Sent by: editor@a.test');
      expect(mail[0]!.text).not.toContain('headline');

      const bad = async (body: object) => (await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/notify/`, body)).statusCode;
      expect(await bad({})).toBe(400);
      expect(await bad({ emails: [] })).toBe(400);
      expect(await bad({ emails: ['not an address'] })).toBe(400);
      expect(await bad({ emails: Array.from({ length: 21 }, (_, i) => `p${i}@a.test`) })).toBe(400);
      expect(await bad({ emails: ['a@a.test'], message: 'x'.repeat(501) })).toBe(400);
      expect(await bad({ emails: ['a@a.test'], subject: 'My own subject' })).toBe(400);
      expect((await call('aViewer', 'POST', `/v2/content/page/${pageId}/workflow/notify/`, { emails: ['a@a.test'] })).statusCode).toBe(403);
      expect(mail).toHaveLength(2);
    });

    it('caps what one environment sends in an hour, whoever asks', async () => {
      await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
      const twenty = (n: number) => ({ emails: Array.from({ length: 20 }, (_, i) => `p${n}-${i}@a.test`) });
      for (let n = 0; n < REVIEW_MAIL_PER_HOUR / 20; n++) expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/notify/`, twenty(n))).statusCode).toBe(200);
      expect(mail).toHaveLength(REVIEW_MAIL_PER_HOUR);
      // The next one is refused, also for an Admin and for a bare key: the cap is the environment's
      for (const who of ['aEditor', 'aAdmin'] as const) expect((await call(who, 'POST', `/v2/content/page/${pageId}/workflow/notify/`, { emails: ['one@a.test'] })).statusCode).toBe(429);
      expect(mail).toHaveLength(REVIEW_MAIL_PER_HOUR);
      // A hand-over still works; its mail is skipped
      expect((await call('aAdmin', 'POST', `/v2/content/page/${pageId}/workflow/reassign/`, { assign_to_user_id: 'usr_a_owner', assign_to_email: 'owner@a.test' })).statusCode).toBe(200);
      expect(mail).toHaveLength(REVIEW_MAIL_PER_HOUR);
    });

    it('tells the people asked that changes are with the author, not with them', async () => {
      await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
      await act('aAdmin', 'request_changes', 'Shorter');
      mail.length = 0;
      await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/notify/`, { emails: ['owner@a.test'] });
      expect(mail[0]!.text).toContain('It is with its author');
      expect(mail[0]!.text).not.toContain('back with you');
    });

    it('only while a review is in progress, and says so when the server cannot send mail', async () => {
      const body = { emails: ['admin@a.test'] };
      expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/notify/`, body)).statusCode).toBe(404);
      await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
      setWorkflowMailer(null);
      const none = await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/notify/`, body);
      expect(none.json()).toMatchObject({ status: 400, message: expect.stringMatching(/no email configured/) });
      // A mail failure never fails the action that caused it
      setWorkflowMailer(async () => {
        throw new Error('provider down');
      });
      const re = await call('aAdmin', 'POST', `/v2/content/page/${pageId}/workflow/reassign/`, { assign_to_user_id: 'usr_a_owner', assign_to_email: 'owner@a.test' });
      expect(re.statusCode).toBe(200);
    });
  });

  it('reassigns to a named person and records it', async () => {
    await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
    const res = await call('aAdmin', 'POST', `/v2/content/page/${pageId}/workflow/reassign/`, { assign_to_user_id: 'usr_a_owner', assign_to_email: 'owner@a.test', comment: 'Yours' });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ assigned_to: { id: 'usr_a_owner', email: 'owner@a.test' }, assigned_to_role: null });
    expect(res.json().data.history[0]).toMatchObject({ action: 'reassign', actor: { id: 'usr_a_admin' }, comment: 'Yours' });
    // Now it is the Owner's, and no longer open to other Editors
    expect((await act('aEditor', 'approve')).statusCode).toBe(403);
    expect((await call('aOwner', 'GET', '/v2/workflows/my-assignments/')).json().meta.count).toBe(1);
    expect((await call('aAdmin', 'POST', `/v2/content/page/${pageId}/workflow/reassign/`, { assign_to_user_id: 'not a valid id!' })).statusCode).toBe(400);
  });

  it('a write key with no person acts as the key, with Admin rights in its environment', async () => {
    expect((await call('key', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {})).json().data.started_by).toMatchObject({ type: 'api_key' });
    expect((await act('key', 'skip')).statusCode).toBe(200);
    expect((await call('key', 'GET', '/v2/workflows/my-assignments/')).json().meta.count).toBe(1);
    const row = await prisma.workflowHistory.findFirstOrThrow({ where: { action: 'SKIP' } });
    expect(row.actor).toMatchObject({ type: 'api_key', label: fx.env.aDev.write.slice(0, 12) });
    expect(JSON.stringify(row.actor)).not.toContain(fx.env.aDev.write);
  });

  describe('definitions', () => {
    it('validates stages and refuses what would strand or erase work', async () => {
      const bad = (over: object) => call('aAdmin', 'POST', '/v2/workflows/', { ...PIPELINE, name: 'Other', is_default: false, ...over });
      expect((await bad({ stages: [] })).statusCode).toBe(400);
      expect((await bad({ stages: [PIPELINE.stages[0], PIPELINE.stages[0]] })).statusCode).toBe(400);
      expect((await bad({ stages: [{ ...PIPELINE.stages[0], actions: [{ action: 'approve', next_stage_id: 'nowhere' }] }] })).statusCode).toBe(400);
      expect((await bad({ stages: [{ ...PIPELINE.stages[0], assignable_roles: [] }] })).statusCode).toBe(400);
      expect((await bad({ stages: [{ ...PIPELINE.stages[0], assignable_roles: ['ROOT'] }] })).statusCode).toBe(400);
      expect((await bad({ name: 'x'.repeat(101) })).statusCode).toBe(400);
      expect((await bad({ content_types: ['media'] })).statusCode).toBe(400);
      expect((await bad({ surprise: true })).statusCode).toBe(400);
      expect((await call('aAdmin', 'POST', '/v2/workflows/', PIPELINE)).json()).toMatchObject({ status: 409, code: 'CONFLICT' });

      const id = (await call('aViewer', 'GET', '/v2/workflows/')).json().data[0].id;
      await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
      // Items are waiting at "editorial": it cannot be removed, and the workflow cannot be deleted
      const fewer = await call('aAdmin', 'PATCH', `/v2/workflows/${id}/`, { stages: [PIPELINE.stages[2]] });
      expect(fewer.json()).toMatchObject({ status: 409 });
      expect((await call('aAdmin', 'DELETE', `/v2/workflows/${id}/`)).json()).toMatchObject({ status: 409 });
      expect((await call('aAdmin', 'PATCH', `/v2/workflows/${id}/`, { is_active: false, description: 'Paused' })).json().data).toMatchObject({ is_active: false, description: 'Paused' });
    });

    it('keeps one default per kind of content, and reads back exactly what was saved', async () => {
      const second = await call('aAdmin', 'POST', '/v2/workflows/', { ...PIPELINE, name: 'Posts only', content_types: ['post'], is_default: true });
      expect(second.statusCode).toBe(201);
      const list = (await call('aViewer', 'GET', '/v2/workflows/')).json().data;
      expect(list.map((w: any) => [w.name, w.is_default])).toEqual([['Editorial', false], ['Posts only', true]]);

      // Save → read → save again gives the same definition
      const first = (await call('aViewer', 'GET', `/v2/workflows/${second.json().data.id}/`)).json().data;
      const again = await call('aAdmin', 'PATCH', `/v2/workflows/${first.id}/`, { stages: first.stages });
      expect(again.statusCode).toBe(200);
      expect(again.json().data.stages).toEqual(first.stages);

      // No default for pages any more: starting needs a workflow named
      const start = await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, {});
      expect(start.json()).toMatchObject({ status: 400 });
      const named = await call('aEditor', 'POST', `/v2/content/page/${pageId}/workflow/start/`, { workflow_id: list[0].id });
      expect(named.statusCode).toBe(201);
      // A never-used workflow can be deleted
      expect((await call('aAdmin', 'DELETE', `/v2/workflows/${first.id}/`)).statusCode).toBe(204);
    });
  });
});
