/** Spec 068 in the pipeline: outcomes, approval chains, request changes, action links and held reviews. */
import { describe, it, expect, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import { executePipeline, validatePipeline, type PipelineDeps, type PipelineState, type PipelineStep, type WorkItem } from '../../../src/modules/forms/pipeline.js';
import { verifyReviewToken } from '../../../src/modules/forms/review.js';

const def: FormDefinition = { fields: [{ key: 'name', type: 'short_text', label: 'Name' }, { key: 'email', type: 'email', label: 'Email' }, { key: 'manager', type: 'email', label: 'Manager' }] };
const SECRET = 'forms-token-secret-for-tests-0123456789';
const NOW = new Date('2026-06-01T12:00:00Z');
const item = (): WorkItem => ({
  id: 'sub1', formId: 'form1', formName: 'Inquiry', formKey: 'inquiry', createdAt: '2026-06-01T11:00:00.000Z',
  answers: { name: 'Ada', email: 'ada@example.com', manager: 'boss@example.com' }, hidden: {}, score: 0, meta: {},
  status: 'new', disposition: null, assignee: null, tags: [], dueAt: null, respondentEmail: 'ada@example.com',
});
function deps(over: Partial<PipelineDeps> = {}) {
  const emails: Array<Parameters<PipelineDeps['sendEmail']>[0]> = [];
  const sentBack: Array<Parameters<NonNullable<PipelineDeps['requestChanges']>>[0]> = [];
  const d: PipelineDeps = {
    now: () => NOW,
    sendEmail: vi.fn(async (m) => void emails.push(m)),
    postWebhook: vi.fn(async () => ({ status: 200 })),
    sleep: async () => {},
    roundRobinIndex: async () => 0,
    reviewLink: (id, action) => `https://cms.example/open/env1/content/forms/form1/entries/${id}${action ? `?decide=${action.decide}&t=${action.t}` : ''}`,
    tokenSecret: SECRET,
    requestChanges: async (input) => (sentBack.push(input), { sent: true }),
    ...over,
  };
  return { d, emails, sentBack };
}
const review = (config: Record<string, unknown>): PipelineStep => ({ id: 'rev', name: 'Legal', type: 'review', config: { reviewers: ['a@x.test', 'b@x.test', 'c@x.test'], on_approve: 'yes', on_reject: 'no', ...config } });
const STEPS = (config: Record<string, unknown> = {}): PipelineStep[] => [
  review(config),
  { id: 'yes', type: 'update', config: { tags_add: ['approved'] }, next: 'fin' },
  { id: 'no', type: 'update', config: { tags_add: ['rejected'] }, next: 'fin' },
  { id: 'board', type: 'update', config: { tags_add: ['escalated-{review.rev.decision}'] }, next: 'fin' },
  { id: 'fin', type: 'end' },
];
const decide = (steps: PipelineStep[], d: PipelineDeps, state: PipelineState, work: WorkItem, actor: string, decision: string, comment?: string) =>
  executePipeline(steps, def, work, d, { state, decision: { decision, actor, ...(comment && { comment }) } });
const types = (r: { events: Array<{ type: string }> }) => r.events.map((e) => e.type);

describe('review steps: saving', () => {
  it('accepts the new settings and names what is wrong', () => {
    expect(validatePipeline(STEPS({ mode: 'all', outcomes: [{ id: 'escalate', label: 'Escalate', goto: 'board', comment: 'required' }], request_changes: { max_rounds: 2, after_limit: 'no' } }), def)).toEqual([]);
    expect(validatePipeline(STEPS({ mode: { quorum: 2 }, request_changes: { after_limit: 'board' } }), def)).toEqual([]);
    // A step that only an outcome leads to counts as reachable; with no way to it, its variables are refused
    expect(validatePipeline(STEPS(), def)).toEqual(['board: tag: "{review.rev.decision}": review step "rev" does not exist or cannot have run before this step']);
    expect(validatePipeline(STEPS({ mode: 'most' }), def)).toContain('rev: mode must be "any", "all" or { "quorum": a whole number from 1 to 50 }');
    expect(validatePipeline(STEPS({ outcomes: [{ id: 'approve', label: 'Mine' }] }), def)[0]).toContain('rev: outcome 1: the id "approve" is already used');
    expect(validatePipeline(STEPS({ outcomes: [{ id: 'x', label: 'X', goto: 'nowhere' }] }), def)[0]).toContain('goto "nowhere" is not a step');
  });
});

describe('review steps: asking', () => {
  it('emails each reviewer their own links, one per outcome, that verify only for them, this round and that outcome', async () => {
    const { d, emails } = deps();
    const r = await executePipeline(STEPS({ outcomes: [{ id: 'escalate', label: 'Escalate to the board', goto: 'board' }], request_changes: {} }), def, item(), d);
    expect(emails.map((e) => e.to)).toEqual([['a@x.test'], ['b@x.test'], ['c@x.test']]);
    const round = r.state.review!;
    expect(round).toMatchObject({ step: 'rev', reviewers: ['a@x.test', 'b@x.test', 'c@x.test'], decisions: [], expires_at: '2026-06-08T12:00:00.000Z' });
    expect(round.run).toMatch(/^[A-Za-z0-9_-]{12}$/);

    const text = emails[0]!.text;
    expect(text).toContain('nothing is decided by opening it');
    expect(text).toContain('These links are for a@x.test and work until 2026-06-08.');
    const links = [...text.matchAll(/^(.+): (https:\/\/cms\.example\/open\/env1\/content\/forms\/form1\/entries\/sub1\?decide=([a-z_]+)&t=(\S+))$/gm)];
    expect(links.map((m) => [m[1], m[3]])).toEqual([['Approve', 'approve'], ['Reject', 'reject'], ['Request changes', 'request_changes'], ['Escalate to the board', 'escalate']]);
    const link = (email: string, outcome: string) => ({ submissionId: 'sub1', step: 'rev', run: round.run!, email, outcome });
    const approveToken = decodeURIComponent(links[0]![4]!);
    expect(verifyReviewToken(approveToken, link('a@x.test', 'approve'), SECRET, NOW.getTime())).toBe('ok');
    expect(verifyReviewToken(approveToken, link('b@x.test', 'approve'), SECRET, NOW.getTime())).toBe('invalid');
    expect(verifyReviewToken(approveToken, link('a@x.test', 'reject'), SECRET, NOW.getTime())).toBe('invalid');
    // b's email holds b's tokens, not a's
    expect(emails[1]!.text).not.toContain(approveToken);
  });

  it('sends the plain link when links cannot be signed, and none when there is no Admin address', async () => {
    const plain = deps({ tokenSecret: undefined as never });
    await executePipeline(STEPS(), def, item(), plain.d);
    expect(plain.emails[0]!.text).toContain('Decide here: https://cms.example/open/env1/content/forms/form1/entries/sub1');
    expect(plain.emails[0]!.text).not.toContain('decide=');
    const none = deps({ reviewLink: () => null });
    await executePipeline(STEPS(), def, item(), none.d);
    expect(none.emails[0]!.text).not.toContain('http');
  });

  it('holds the step and tells the Admins when nobody who was asked can decide, or a chain cannot be met', async () => {
    const nobody = deps({ checkReviewers: async () => ({ can: [], admins: ['admin@x.test', 'owner@x.test'] }) });
    const r = await executePipeline(STEPS(), def, item(), nobody.d);
    expect(r.state).toMatchObject({ status: 'paused', waiting: 'review', review: { held: 'none of the reviewers can decide in this environment' } });
    expect(r.events.find((e) => e.type === 'review_held')!.data).toMatchObject({ step: 'rev', reason: 'none of the reviewers can decide in this environment' });
    expect(nobody.emails[0]).toMatchObject({ to: ['admin@x.test', 'owner@x.test'], subject: '[Inquiry] A review is held: Legal' });
    expect(nobody.emails[0]!.text).toContain('A reviewer must be a member with the Editor role or above');
    // The Admins are written to at most so often: the hold is recorded either way, without the email
    const quiet = deps({ checkReviewers: async () => ({ can: [], admins: ['admin@x.test'] }), heldMailAllowed: async () => false });
    const again = await executePipeline(STEPS(), def, item(), quiet.d);
    expect(again.state.review!.held).toBeTruthy();
    expect(again.events.find((e) => e.type === 'review_held')!.data).toMatchObject({ mailed: false });
    expect(quiet.emails.filter((e) => e.subject.includes('A review is held'))).toEqual([]);

    const two = deps({ checkReviewers: async () => ({ can: ['A@x.test', 'b@x.test'], admins: ['admin@x.test'] }) });
    expect((await executePipeline(STEPS({ mode: 'all' }), def, item(), two.d)).state.review!.held).toBe('only 2 of the 3 reviewers needed can decide in this environment');
    expect((await executePipeline(STEPS({ mode: { quorum: 2 } }), def, item(), two.d)).state.review!.held).toBeUndefined();
    expect((await executePipeline(STEPS(), def, item(), two.d)).state.review!.held).toBeUndefined();
  });

  it('goes ahead unchecked, and says so, when the Admin UI cannot be asked', async () => {
    for (const checkReviewers of [async () => null, async () => Promise.reject(new Error('down'))]) {
      const { d, emails } = deps({ checkReviewers });
      const r = await executePipeline(STEPS(), def, item(), d);
      expect(types(r)).toContain('reviewers_unchecked');
      expect(r.state.review!.held).toBeUndefined();
      expect(emails).toHaveLength(3);
    }
  });
});

describe('review steps: deciding', () => {
  const start = async (config: Record<string, unknown> = {}, over: Partial<PipelineDeps> = {}) => {
    const h = deps(over);
    const steps = STEPS(config);
    const r = await executePipeline(steps, def, item(), h.d);
    return { ...h, steps, r };
  };

  it('any: the first decision ends the step, with the outcome id as the decision', async () => {
    const { d, steps, r } = await start();
    const done = await decide(steps, d, r.state, r.item, 'b@x.test', 'reject', 'Too late');
    expect(types(done).slice(0, 2)).toEqual(['review_decided', 'rejected']);
    expect(done.state.reviews!.rev).toEqual({ decision: 'reject', comment: 'Too late', by: 'b@x.test' });
    expect(done.item.tags).toEqual(['rejected']);
    expect(done.state.status).toBe('done');
  });

  it('all: waits for everyone, records each decision, and one rejection ends it', async () => {
    const { d, steps, r } = await start({ mode: 'all' });
    const one = await decide(steps, d, r.state, r.item, 'a@x.test', 'approve');
    expect(one.state).toMatchObject({ status: 'paused', waiting: 'review', current: 'rev' });
    expect(one.state.review!.decisions).toEqual([{ by: 'a@x.test', outcome: 'approve', at: '2026-06-01T12:00:00.000Z' }]);
    expect(types(one)).toEqual(['review_decided']);
    expect(one.events[0]!.data).toMatchObject({ decided: 1, of: 3 });
    // The round is the same one: the others' links still fit
    expect(one.state.review!.run).toBe(r.state.review!.run);
    const two = await decide(steps, d, one.state, one.item, 'b@x.test', 'approve', 'Fine');
    expect(two.state.status).toBe('paused');
    const three = await decide(steps, d, two.state, two.item, 'c@x.test', 'approve');
    expect(three.state.status).toBe('done');
    expect(three.item.tags).toEqual(['approved']);
    expect(three.state.reviews!.rev).toMatchObject({ decision: 'approve', by: 'c@x.test' });
    expect(three.state.reviews!.rev!.decisions!.map((x) => [x.by, x.outcome])).toEqual([['a@x.test', 'approve'], ['b@x.test', 'approve'], ['c@x.test', 'approve']]);

    const rejected = await decide(steps, d, one.state, one.item, 'b@x.test', 'reject', 'No budget');
    expect(rejected.state.status).toBe('done');
    expect(rejected.item.tags).toEqual(['rejected']);
    expect(rejected.state.reviews!.rev).toMatchObject({ decision: 'reject', by: 'b@x.test', comment: 'No budget' });
  });

  it('quorum: enough approvals end it; so do rejections that make the quorum unreachable', async () => {
    const { d, steps, r } = await start({ mode: { quorum: 2 } });
    const a = await decide(steps, d, r.state, r.item, 'a@x.test', 'reject');
    expect(a.state.status).toBe('paused');
    const b = await decide(steps, d, a.state, a.item, 'b@x.test', 'approve');
    expect(b.state.status).toBe('paused');
    expect((await decide(steps, d, b.state, b.item, 'c@x.test', 'approve')).item.tags).toEqual(['approved']);
    expect((await decide(steps, d, b.state, b.item, 'c@x.test', 'reject')).item.tags).toEqual(['rejected']);
  });

  it('someone who was not asked does not vote: an override ends the step, and never fills a chain', async () => {
    const { d } = deps();
    const steps = STEPS({ mode: 'all' });
    const asked = await executePipeline(steps, def, item(), d);
    const one = await decide(steps, d, asked.state, asked.item, 'a@x.test', 'approve');
    // Without the override mark, a stranger's approval counts for nothing
    const stranger = await decide(steps, d, one.state, one.item, 'api_key:cms_write_ab', 'approve');
    expect(stranger.state).toMatchObject({ status: 'paused', waiting: 'review' });
    const over = await executePipeline(steps, def, one.item, d, { state: one.state, decision: { decision: 'reject', actor: 'root@x.test', super_admin: true, override: true } });
    expect(over.item.tags).toEqual(['rejected']);
    expect(over.state.reviews!.rev).toMatchObject({ decision: 'reject', by: 'root@x.test' });
    expect(over.state.reviews!.rev!.decisions!.at(-1)).toMatchObject({ by: 'root@x.test', override: true, super_admin: true });
    expect(over.events.find((e) => e.type === 'review_decided')!.data).toMatchObject({ override: true });
  });

  it('a round is decided by the settings it started with', async () => {
    const { d } = deps();
    const asked = await executePipeline(STEPS({ mode: 'all' }), def, item(), d);
    expect(asked.state.review!.config).toMatchObject({ mode: 'all', on_approve: 'yes' });
    // The step is changed while the response waits: any one reviewer, and approval now leads to "no"
    const changed = STEPS({ mode: 'any', on_approve: 'no' });
    const one = await decide(changed, d, asked.state, asked.item, 'a@x.test', 'approve');
    expect(one.state).toMatchObject({ status: 'paused', waiting: 'review' });
    const two = await decide(changed, d, one.state, one.item, 'b@x.test', 'approve');
    const three = await decide(changed, d, two.state, two.item, 'c@x.test', 'approve');
    expect(three.item.tags).toEqual(['approved']);
  });

  it('a custom outcome ends the step at once and goes where it says; later steps read its id', async () => {
    const { d, steps, r } = await start({ mode: 'all', outcomes: [{ id: 'escalate', label: 'Escalate to the board', goto: 'board', comment: 'required' }] });
    const done = await decide(steps, d, r.state, r.item, 'a@x.test', 'escalate', 'Above my limit');
    expect(types(done).slice(0, 2)).toEqual(['review_decided', 'decided']);
    expect(done.events[1]!.data).toMatchObject({ step: 'rev', outcome: 'escalate', label: 'Escalate to the board', comment: 'Above my limit' });
    expect(done.item.tags).toEqual(['escalated-escalate']);
    expect(done.state.reviews!.rev).toMatchObject({ decision: 'escalate', by: 'a@x.test' });
  });

  it('an outcome the step does not have fails the run and decides nothing', async () => {
    const { d, steps, r } = await start();
    const bad = await decide(steps, d, r.state, r.item, 'a@x.test', 'escalate');
    expect(bad.state.status).toBe('failed');
    expect(bad.state.reviews).toBeUndefined();
    expect(bad.item.tags).toEqual([]);
  });

  it('is marked when a super admin decided', async () => {
    const { d, steps, r } = await start();
    const done = await executePipeline(steps, def, r.item, d, { state: r.state, decision: { decision: 'approve', actor: 'root@x.test', super_admin: true } });
    expect(done.events[0]!.data).toMatchObject({ super_admin: true });
  });
});

describe('review steps: request changes', () => {
  const config = { request_changes: { max_rounds: 2, after_limit: 'board' } };

  it('sends the response back, waits for it, and goes back to the same step for a new round', async () => {
    const { d, emails, sentBack } = deps();
    const steps = STEPS(config);
    const asked = await executePipeline(steps, def, item(), d);
    const back = await decide(steps, d, asked.state, asked.item, 'a@x.test', 'request_changes', 'Add the venue');
    expect(sentBack).toEqual([{ step: 'rev', comment: 'Add the venue', by: 'a@x.test', days: 7 }]);
    expect(back.state).toMatchObject({ status: 'paused', waiting: 'changes', current: 'rev', rounds: { rev: 1 }, changes: { step: 'rev', round: 1, by: 'a@x.test', comment: 'Add the venue' } });
    expect(back.state.review).toBeUndefined();
    expect(types(back)).toEqual(['review_decided', 'changes_requested']);
    expect(back.item.tags).toEqual([]);

    // The respondent sends the form again: the step runs again, as a new round with new links
    emails.length = 0;
    const again = await executePipeline(steps, def, back.item, d, { from: 'rev', state: back.state });
    expect(again.state).toMatchObject({ status: 'paused', waiting: 'review', rounds: { rev: 1 } });
    expect(again.state.changes).toBeUndefined();
    expect(again.state.review!.run).not.toBe(asked.state.review!.run);
    expect(again.events.find((e) => e.type === 'review_requested')!.data).toMatchObject({ round: 2 });
    expect(emails).toHaveLength(3);
  });

  it('stops at the limit: the next request takes the path set for it, and nobody is emailed', async () => {
    const { d, sentBack } = deps();
    const steps = STEPS(config);
    let r = await executePipeline(steps, def, item(), d);
    for (let round = 1; round <= 2; round++) {
      r = await decide(steps, d, r.state, r.item, 'a@x.test', 'request_changes', `Round ${round}`);
      expect(r.state.waiting).toBe('changes');
      r = await executePipeline(steps, def, r.item, d, { from: 'rev', state: r.state });
    }
    expect(sentBack).toHaveLength(2);
    const over = await decide(steps, d, r.state, r.item, 'a@x.test', 'request_changes', 'Once more');
    expect(sentBack).toHaveLength(2);
    expect(types(over)).toContain('changes_limit_reached');
    expect(over.state.status).toBe('done');
    expect(over.item.tags).toEqual(['escalated-request_changes']);
    // Without a path of its own, the limit leads to the reject path
    const plain = STEPS({ request_changes: { max_rounds: 1 } });
    let p = await executePipeline(plain, def, item(), d);
    p = await decide(plain, d, p.state, p.item, 'a@x.test', 'request_changes', 'x');
    p = await executePipeline(plain, def, p.item, d, { from: 'rev', state: p.state });
    expect((await decide(plain, d, p.state, p.item, 'a@x.test', 'request_changes', 'y')).item.tags).toEqual(['rejected']);
  });

  it('when it cannot be sent, nothing changes: the review still waits, without that decision', async () => {
    const { d } = deps({ requestChanges: async () => ({ sent: false, reason: 'the response has no email address to write to' }) });
    const steps = STEPS(config);
    const asked = await executePipeline(steps, def, item(), d);
    const tried = await decide(steps, d, asked.state, asked.item, 'a@x.test', 'request_changes', 'Add the venue');
    expect(tried.state).toMatchObject({ status: 'paused', waiting: 'review' });
    expect(tried.state.review!.decisions).toEqual([]);
    expect(tried.state.rounds).toBeUndefined();
    expect(tried.events.find((e) => e.type === 'changes_not_sent')!.data).toMatchObject({ reason: 'the response has no email address to write to' });
    // Whoever asked is told, and nothing says that a decision was made
    expect(tried.refused).toEqual({ code: 'CHANGES_NOT_SENT', reason: 'the response has no email address to write to' });
    expect(types(tried)).not.toContain('review_decided');
  });

  it('a link for changes has an end, kept with the request', async () => {
    const { d } = deps();
    const steps = STEPS({ ...config, link_expires_days: 3 });
    const asked = await executePipeline(steps, def, item(), d);
    const back = await decide(steps, d, asked.state, asked.item, 'a@x.test', 'request_changes', 'Add the venue');
    expect(back.refused).toBeUndefined();
    expect(back.state.changes).toMatchObject({ step: 'rev', round: 1, expires_at: '2026-06-04T12:00:00.000Z' });
  });
});

describe('review steps: a dry run', () => {
  it('follows the outcome given for each step, and stops where a response would be sent back', async () => {
    const { d, emails } = deps({ dryRun: true });
    const steps = STEPS({ outcomes: [{ id: 'escalate', label: 'Escalate', goto: 'board' }], request_changes: {} });
    expect((await executePipeline(steps, def, item(), d)).path).toEqual(['rev', 'yes', 'fin']);
    expect((await executePipeline(steps, def, item(), d, { decisions: { rev: 'escalate' } })).path).toEqual(['rev', 'board', 'fin']);
    expect((await executePipeline(steps, def, item(), d, { decisions: { rev: 'reject' } })).path).toEqual(['rev', 'no', 'fin']);
    const back = await executePipeline(steps, def, item(), d, { decisions: { rev: 'request_changes' } });
    expect(back.path).toEqual(['rev']);
    expect(back.state).toMatchObject({ status: 'paused', waiting: 'changes' });
    expect(emails).toEqual([]);
  });
});
