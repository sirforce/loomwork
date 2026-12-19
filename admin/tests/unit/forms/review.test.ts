/** Spec 068 in the Admin UI: the review rules of the response page and the designer. */
import { describe, it, expect } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import { commentProblem, linkMessage, linkParams, modeText, outcomeLabel, withoutLinkParams, type ReviewOutcome } from '@/lib/forms/review';
import { dryRun, edgesOf, removeStep, renamePipelineStep, validatePipeline } from '@/lib/forms/pipeline';
import { describeEvent, eventTone } from '@/lib/forms/events';
import { outcomeId } from '@/components/forms/pipeline/review-extras';
import type { Pipeline, PipelineStep } from '@/lib/forms/types';

const TOKEN = `v1.1800000000.${'a'.repeat(43)}`;
const def: FormDefinition = { fields: [{ key: 'name', type: 'short_text', label: 'Name' }, { key: 'email', type: 'email', label: 'Email' }] };
const step = (s: Partial<PipelineStep> & Pick<PipelineStep, 'id' | 'type'>): PipelineStep => ({ config: {}, ...s }) as PipelineStep;
const pipeline = (config: Record<string, unknown> = {}): Pipeline => ({
  steps: [
    step({ id: 'legal', type: 'review', name: 'Legal', config: { reviewers: ['legal@example.com'], on_approve: 'yes', on_reject: 'no', ...config } }),
    step({ id: 'yes', type: 'update', config: { tags_add: ['approved'] }, next: 'done' }),
    step({ id: 'no', type: 'update', config: { tags_add: ['rejected'] }, next: 'done' }),
    step({ id: 'board', type: 'update', config: { tags_add: ['board'] } }),
    step({ id: 'done', type: 'end' }),
  ],
});
const outcome = (over: Partial<ReviewOutcome> = {}): ReviewOutcome => ({ id: 'approve', label: 'Approve', comment: 'optional', style: 'primary', ...over });

describe('an email action link in the address bar', () => {
  it('is read only when both parts are present and well formed', () => {
    expect(linkParams(`?decide=approve&t=${TOKEN}`)).toEqual({ decide: 'approve', token: TOKEN });
    for (const search of ['', '?decide=approve', `?t=${TOKEN}`, `?decide=<script>&t=${TOKEN}`, '?decide=approve&t=not-a-token', `?decide=${'a'.repeat(41)}&t=${TOKEN}`]) expect(linkParams(search)).toBeNull();
  });

  it('is taken out of the address once read, leaving the rest', () => {
    expect(withoutLinkParams('/content/forms/f1/entries/s1', `?decide=approve&t=${TOKEN}`)).toBe('/content/forms/f1/entries/s1');
    expect(withoutLinkParams('/content/forms/f1/entries/s1', `?tab=timeline&decide=approve&t=${TOKEN}`)).toBe('/content/forms/f1/entries/s1?tab=timeline');
  });

  it('says in a sentence why a link cannot be used, and nothing when it can', () => {
    expect(linkMessage({ state: 'ok', step: 'legal', name: 'Legal', outcome: outcome() })).toBeNull();
    expect(linkMessage({ state: 'wrong_person', for: 'm•••@example.com' })).toBe('This link was sent to m•••@example.com. You are signed in as someone else, so nothing was decided.');
    expect(linkMessage({ state: 'expired' })).toContain('expired');
    expect(linkMessage({ state: 'invalid' })).toContain('not valid for this review');
    expect(linkMessage({ state: 'decided', decision: 'request_changes', by: 'legal@example.com' })).toBe('This review was already decided (request changes) by legal@example.com.');
    expect(linkMessage({ state: 'decided' })).toBe('This response is not waiting for a review.');
    expect(linkMessage({ state: 'cannot_decide', reason: 'Deciding a review needs the Editor role or above in this environment' })).toContain('Editor role');
  });
});

describe('the decision panel', () => {
  it('says who has to decide', () => {
    expect(modeText('any', 1)).toBe('One reviewer decides.');
    expect(modeText('any', 3)).toBe('The first reviewer to decide ends the review.');
    expect(modeText('all', 3)).toBe('All 3 reviewers must approve. One rejection ends the review.');
    expect(modeText({ quorum: 2 }, 3)).toBe('2 of 3 reviewers must approve.');
    expect(modeText({ quorum: 5 }, 3)).toBe('3 of 3 reviewers must approve.');
    expect(modeText('all', 0)).toBe('Nobody was asked by name: any Editor can decide.');
  });

  it('asks for a comment where the outcome needs one', () => {
    expect(commentProblem(outcome(), '')).toBeNull();
    expect(commentProblem(outcome({ id: 'escalate', label: 'Escalate', comment: 'required' }), '   ')).toBe('“Escalate” needs a comment.');
    expect(commentProblem(outcome({ id: 'request_changes', label: 'Request changes', comment: 'required' }), '')).toBe('Say what needs to change: it is sent to the respondent.');
    expect(commentProblem(outcome({ comment: 'required' }), 'Fine')).toBeNull();
    expect(commentProblem(outcome(), 'x'.repeat(5001))).toContain('5,000');
    expect(outcomeLabel([outcome({ id: 'escalate', label: 'Escalate to the board' })], 'escalate')).toBe('Escalate to the board');
    expect(outcomeLabel([], 'request_changes')).toBe('request changes');
  });

  it('reads on the timeline as what happened', () => {
    const e = (type: string, data: Record<string, unknown>) => describeEvent({ type, data } as never);
    expect(e('review_decided', { actor: 'legal@example.com', outcome: 'approve', decided: 1, of: 3 })).toBe('legal@example.com chose approve (1 of 3 have decided)');
    expect(e('review_decided', { actor: 'root@example.com', outcome: 'reject', super_admin: true, comment: 'No budget' })).toBe('root@example.com (super admin) chose reject: No budget');
    expect(e('decided', { outcome: 'escalate', label: 'Escalate to the board' })).toBe('Review ended: Escalate to the board');
    expect(e('changes_requested', { round: 1, of: 3, comment: 'Add the venue' })).toBe('Sent back to the respondent (round 1 of 3): Add the venue');
    expect(e('resubmitted', { round: 1 })).toBe('The respondent sent the form again (round 1)');
    expect(e('review_held', { reason: 'none of the reviewers can decide in this environment' })).toContain('Review held: none of the reviewers can decide');
    expect(eventTone('review_held')).toBe('danger');
  });
});

describe('a review step in the designer', () => {
  const custom = { outcomes: [{ id: 'escalate', label: 'Escalate to the board', goto: 'board', comment: 'required' }], request_changes: { max_rounds: 2, after_limit: 'board' } };

  it('draws an exit for each outcome of its own, and for the changes limit', () => {
    const p = pipeline(custom);
    expect(edgesOf(p.steps[0]!, p.steps).map((e) => [e.label, e.to, e.kind])).toEqual([
      ['Approved', 'yes', 'approve'],
      ['Rejected', 'no', 'reject'],
      ['Escalate to the board', 'board', 'outcome'],
      ['Changes: limit reached', 'board', 'outcome'],
    ]);
    expect(edgesOf(pipeline().steps[0]!, pipeline().steps)).toHaveLength(2);
  });

  it('shows the same problems the API reports on save', () => {
    expect(validatePipeline(pipeline(custom), def).filter((x) => x.step === 'legal')).toEqual([]);
    const messages = (config: Record<string, unknown>) => validatePipeline(pipeline(config), def).filter((x) => x.step === 'legal').map((x) => x.message).join(' | ');
    expect(messages({ mode: { quorum: 0 } })).toContain('mode must be');
    expect(messages({ outcomes: [{ id: 'approve', label: 'Mine' }] })).toContain('"approve" is already used');
    expect(messages({ outcomes: [{ id: 'x', label: 'X', goto: 'gone' }] })).toContain('goto "gone" is not a step');
    expect(messages({ request_changes: { max_rounds: 99 } })).toContain('max_rounds');
  });

  it('follows the chosen outcome in a test run, and stops where a response would be sent back', () => {
    const p = pipeline(custom);
    const run = (decision?: string) => dryRun(p, def, { answers: { name: 'Ada' }, ...(decision && { decisions: { legal: decision } }) }, 'Inquiry');
    expect(run().map((e) => e.step)).toEqual(['legal', 'yes', 'done']);
    expect(run('reject').map((e) => e.step)).toEqual(['legal', 'no', 'done']);
    expect(run('escalate').map((e) => e.step)).toEqual(['legal', 'board', 'done']);
    expect(run('escalate')[0]!.detail).toContain('simulated: “Escalate to the board”');
    const back = run('request_changes');
    expect(back.map((e) => e.step)).toEqual(['legal']);
    expect(back[0]!.detail).toContain('sent back to the respondent');
  });

  it('keeps outcome targets right when a step is renamed or removed', () => {
    const renamed = renamePipelineStep(pipeline(custom), 'board', 'directors');
    expect((renamed.steps[0]!.config.outcomes as Array<{ goto: string }>)[0]!.goto).toBe('directors');
    expect((renamed.steps[0]!.config.request_changes as { after_limit: string }).after_limit).toBe('directors');
    const removed = removeStep(pipeline(custom), 'board');
    expect((removed.steps[0]!.config.outcomes as Array<{ goto?: string }>)[0]!.goto).toBeFalsy();
    expect((removed.steps[0]!.config.request_changes as { after_limit?: string }).after_limit).toBeFalsy();
    expect(validatePipeline(removed, def).filter((x) => x.step === 'legal')).toEqual([]);
  });

  it('makes an id from an outcome\'s label that is free and never a built-in one', () => {
    expect(outcomeId('Escalate to the board', [])).toBe('escalate_to_the_board');
    expect(outcomeId('Approve', [])).toBe('approve_2');
    expect(outcomeId('Park', ['park', 'park_2'])).toBe('park_3');
    expect(outcomeId('123 !!!', [])).toBe('outcome');
  });
});
