import { describe, it, expect } from 'vitest';
import { maskEmail, newRunId, reviewConfig, reviewConfigProblems, sameEmail, signReviewToken, tally, verifyReviewToken, type ReviewDecisionRecord, type ReviewLink } from '../../../src/modules/forms/review.js';

const d = (by: string, outcome: string): ReviewDecisionRecord => ({ by, outcome, at: '2026-12-18T00:00:00.000Z' });
const STEPS = new Set(['legal', 'contract', 'declined', 'board']);

describe('review step settings (spec 068)', () => {
  it('a step saved before this spec means what it did: approve and reject, the first decision ends it', () => {
    expect(reviewConfig({ reviewers: ['a@x.test'], on_approve: 'contract', on_reject: 'declined' })).toEqual({
      mode: { kind: 'any' },
      outcomes: [
        { id: 'approve', label: 'Approve', goto: 'contract', comment: 'optional', style: 'primary', kind: 'approve' },
        { id: 'reject', label: 'Reject', goto: 'declined', comment: 'optional', style: 'danger', kind: 'reject' },
      ],
      linkDays: 7,
      changes: null,
    });
    expect(reviewConfig(undefined).outcomes.map((o) => o.id)).toEqual(['approve', 'reject']);
  });

  it('reads modes, custom outcomes and request changes, with defaults', () => {
    const c = reviewConfig({
      mode: { quorum: 2 },
      reject_comment: 'required',
      link_expires_days: 3,
      request_changes: {},
      outcomes: [{ id: 'escalate', label: ' Escalate\nto the board ', goto: 'board', comment: 'required', style: 'danger' }, { id: 'park', label: 'Park' }],
    });
    expect(c.mode).toEqual({ kind: 'quorum', quorum: 2 });
    expect(c.linkDays).toBe(3);
    expect(c.changes).toEqual({ maxRounds: 3, afterLimit: null });
    expect(c.outcomes.map((o) => [o.id, o.kind, o.comment, o.style, o.goto])).toEqual([
      ['approve', 'approve', 'optional', 'primary', null],
      ['reject', 'reject', 'required', 'danger', null],
      ['request_changes', 'request_changes', 'required', 'neutral', null],
      ['escalate', 'custom', 'required', 'danger', 'board'],
      ['park', 'custom', 'optional', 'neutral', null],
    ]);
    expect(c.outcomes[3]!.label).toBe('Escalate to the board');
    expect(reviewConfig({ mode: 'all', request_changes: { max_rounds: 5, after_limit: 'declined' } })).toMatchObject({ mode: { kind: 'all' }, changes: { maxRounds: 5, afterLimit: 'declined' } });
  });

  it('never takes a custom outcome that would shadow a built-in one, or a bad id', () => {
    const c = reviewConfig({ outcomes: [{ id: 'approve', label: 'Fake approve', goto: 'board' }, { id: 'request_changes', label: 'x' }, { id: '1bad', label: 'x' }, { id: 'ok', label: 'Fine' }, { id: 'ok', label: 'Twice' }, 'text', null] });
    expect(c.outcomes.map((o) => [o.id, o.label])).toEqual([['approve', 'Approve'], ['reject', 'Reject'], ['ok', 'Fine']]);
  });

  it('says what is wrong with settings that are not valid', () => {
    expect(reviewConfigProblems({ reviewers: ['a@x.test'] }, STEPS)).toEqual([]);
    expect(reviewConfigProblems({ mode: 'all', outcomes: [{ id: 'escalate', label: 'Escalate', goto: 'board', comment: 'required', style: 'neutral' }], request_changes: { max_rounds: 3, after_limit: 'declined' }, link_expires_days: 7, reject_comment: 'required' }, STEPS)).toEqual([]);
    const bad: Array<[Record<string, unknown>, RegExp]> = [
      [{ mode: 'most' }, /mode must be/],
      [{ mode: { quorum: 0 } }, /mode must be/],
      [{ mode: { quorum: 2, extra: 1 } }, /mode must be/],
      [{ reject_comment: 'never' }, /reject_comment/],
      [{ link_expires_days: 0 }, /link_expires_days/],
      [{ link_expires_days: 31 }, /link_expires_days/],
      [{ request_changes: true }, /request_changes must be an object/],
      [{ request_changes: { max_rounds: 11 } }, /max_rounds/],
      [{ request_changes: { after_limit: 'nowhere' } }, /after_limit "nowhere" is not a step/],
      [{ request_changes: { emails: ['x'] } }, /request_changes has no "emails"/],
      [{ outcomes: 'escalate' }, /outcomes must be a list/],
      [{ outcomes: Array.from({ length: 7 }, (_, i) => ({ id: `o${i}`, label: 'x' })) }, /at most 6/],
      [{ outcomes: [{ id: 'approve', label: 'x' }] }, /"approve" is already used/],
      [{ outcomes: [{ id: 'a', label: 'x' }, { id: 'A', label: 'y' }] }, /"A" is already used/],
      [{ outcomes: [{ id: 'bad id', label: 'x' }] }, /id must be a letter/],
      [{ outcomes: [{ id: 'a', label: '' }] }, /label must be 1 to 60/],
      [{ outcomes: [{ id: 'a', label: 'x', comment: 'always' }] }, /comment must be/],
      [{ outcomes: [{ id: 'a', label: 'x', style: 'huge' }] }, /style must be/],
      [{ outcomes: [{ id: 'a', label: 'x', goto: 'nowhere' }] }, /goto "nowhere" is not a step/],
      [{ outcomes: [{ id: 'a', label: 'x', reviewers: ['me'] }] }, /has no "reviewers"/],
      [{ outcomes: ['a'] }, /must be an object/],
    ];
    for (const [config, message] of bad) expect(reviewConfigProblems(config, STEPS).join(' | '), JSON.stringify(config)).toMatch(message);
  });
});

describe('how decisions add up', () => {
  const three = ['a@x.test', 'b@x.test', 'c@x.test'];

  it('any: the first decision ends the step', () => {
    expect(tally({ kind: 'any' }, three, [])).toBeNull();
    expect(tally({ kind: 'any' }, three, [d('a@x.test', 'approve')])).toBe('approve');
    expect(tally({ kind: 'any' }, three, [d('b@x.test', 'reject')])).toBe('reject');
  });

  it('all: everyone approves, or one rejection ends it', () => {
    const all = { kind: 'all' } as const;
    expect(tally(all, three, [d('a@x.test', 'approve')])).toBeNull();
    expect(tally(all, three, [d('a@x.test', 'approve'), d('b@x.test', 'approve')])).toBeNull();
    expect(tally(all, three, [d('a@x.test', 'approve'), d('b@x.test', 'approve'), d('c@x.test', 'approve')])).toBe('approve');
    expect(tally(all, three, [d('a@x.test', 'approve'), d('b@x.test', 'reject')])).toBe('reject');
  });

  it('quorum: n approvals, or a rejection once n can no longer be reached', () => {
    const two = { kind: 'quorum', quorum: 2 } as const;
    expect(tally(two, three, [d('a@x.test', 'approve')])).toBeNull();
    expect(tally(two, three, [d('a@x.test', 'approve'), d('b@x.test', 'approve')])).toBe('approve');
    expect(tally(two, three, [d('a@x.test', 'reject')])).toBeNull();
    expect(tally(two, three, [d('a@x.test', 'reject'), d('b@x.test', 'reject')])).toBe('reject');
    expect(tally(two, three, [d('a@x.test', 'reject'), d('b@x.test', 'approve'), d('c@x.test', 'approve')])).toBe('approve');
    // A quorum larger than the people asked is met when all of them approve
    expect(tally({ kind: 'quorum', quorum: 5 }, three, [d('a@x.test', 'approve'), d('b@x.test', 'approve')])).toBeNull();
    expect(tally({ kind: 'quorum', quorum: 5 }, three, [d('a@x.test', 'approve'), d('b@x.test', 'approve'), d('c@x.test', 'approve')])).toBe('approve');
  });

  it('a custom outcome or request changes ends the step at once, in every mode', () => {
    for (const mode of [{ kind: 'any' }, { kind: 'all' }, { kind: 'quorum', quorum: 3 }] as const) {
      expect(tally(mode, three, [d('a@x.test', 'approve'), d('b@x.test', 'escalate')])).toBe('escalate');
      expect(tally(mode, three, [d('a@x.test', 'request_changes')])).toBe('request_changes');
    }
  });

  it('with nobody asked, the first decision ends it', () => {
    expect(tally({ kind: 'all' }, [], [d('someone@x.test', 'approve')])).toBe('approve');
    expect(tally({ kind: 'quorum', quorum: 2 }, [], [d('someone@x.test', 'reject')])).toBe('reject');
  });

  it('counts only the reviewers of the round, each once', () => {
    // Someone who was not asked does not fill a chain, and nobody counts twice
    expect(tally({ kind: 'all' }, ['a@x.test', 'b@x.test'], [d('a@x.test', 'approve'), d('other@x.test', 'approve')])).toBeNull();
    expect(tally({ kind: 'quorum', quorum: 2 }, three, [d('a@x.test', 'approve'), d('A@x.test ', 'approve')])).toBeNull();
    expect(tally({ kind: 'quorum', quorum: 2 }, three, [d('api_key:cms_write_ab', 'approve'), d('api_key:cms_write_ab', 'approve')])).toBeNull();
  });

  it('an override ends the step at once, whatever the mode', () => {
    const over = (by: string, outcome: string): ReviewDecisionRecord => ({ ...d(by, outcome), override: true });
    expect(tally({ kind: 'all' }, three, [over('root@x.test', 'approve')])).toBe('approve');
    expect(tally({ kind: 'all' }, three, [d('a@x.test', 'approve'), over('api_key:cms_write_ab', 'reject')])).toBe('reject');
    expect(tally({ kind: 'quorum', quorum: 3 }, three, [over('root@x.test', 'approve')])).toBe('approve');
  });

  it('compares addresses without case, and masks one for display', () => {
    expect(sameEmail(' Legal@Example.com', 'legal@example.com ')).toBe(true);
    expect(sameEmail('legal@example.com', 'legal+x@example.com')).toBe(false);
    expect(maskEmail('morgan@example.com')).toBe('m•••@example.com');
    expect(newRunId()).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(newRunId()).not.toBe(newRunId());
  });
});

describe('email action link tokens', () => {
  const SECRET = 'forms-token-secret-for-tests-0123456789';
  const link: ReviewLink = { submissionId: 'sub_1', step: 'legal', run: 'run_abc', email: 'legal@example.com', outcome: 'approve' };
  const NOW = Date.UTC(2026, 11, 18);
  const token = signReviewToken(link, new Date(NOW + 7 * 86_400_000), SECRET);

  it('verifies for exactly what it was made for', () => {
    expect(token).toMatch(/^v1\.\d+\.[A-Za-z0-9_-]{43}$/);
    expect(verifyReviewToken(token, link, SECRET, NOW)).toBe('ok');
    // The address is compared without case
    expect(verifyReviewToken(token, { ...link, email: 'Legal@Example.com' }, SECRET, NOW)).toBe('ok');
  });

  it('is not valid when any field differs: submission, step, round, person, outcome, expiry or secret', () => {
    const changes: Array<Partial<ReviewLink>> = [{ submissionId: 'sub_2' }, { step: 'finance' }, { run: 'run_xyz' }, { email: 'other@example.com' }, { outcome: 'reject' }, { outcome: 'escalate' }];
    for (const change of changes) expect([JSON.stringify(change), verifyReviewToken(token, { ...link, ...change }, SECRET, NOW)]).toEqual([JSON.stringify(change), 'invalid']);
    expect(verifyReviewToken(token, link, 'another-secret', NOW)).toBe('invalid');
    // A later expiry written into the token does not verify: the expiry is signed
    const [v, expires, signature] = token.split('.');
    expect(verifyReviewToken(`${v}.${Number(expires) + 86_400}.${signature}`, link, SECRET, NOW)).toBe('invalid');
    expect(verifyReviewToken(`${v}.${expires}.${signature!.slice(0, -1)}A`, link, SECRET, NOW)).toBe('invalid');
  });

  it('cannot be made to collide by moving text between fields', () => {
    const a = signReviewToken({ ...link, step: 'ab', run: 'c' }, new Date(NOW + 1000), SECRET);
    expect(verifyReviewToken(a, { ...link, step: 'a', run: 'bc' }, SECRET, NOW)).toBe('invalid');
    expect(verifyReviewToken(a, { ...link, step: 'ab|1:c', run: '' }, SECRET, NOW)).toBe('invalid');
  });

  it('expires', () => {
    expect(verifyReviewToken(token, link, SECRET, NOW + 7 * 86_400_000 + 1000)).toBe('expired');
    expect(verifyReviewToken(token, link, SECRET, NOW + 6 * 86_400_000)).toBe('ok');
  });

  it('refuses what is not a token', () => {
    for (const bad of [undefined, null, '', 'v1', 'v2.1.abc', 'v1.soon.abc', 'x'.repeat(500), 42, {}, `v1.1.${'a'.repeat(42)}`]) expect(verifyReviewToken(bad, link, SECRET, NOW)).toBe('invalid');
  });
});
