/**
 * Review steps of a form pipeline (spec 068): what a step offers and how individual decisions add up. Pure rules,
 * shared by the API, the designer and any other client so that they give the same answer.
 */
import { cleanText } from './variables.js';

export const BUILT_IN_OUTCOMES = ['approve', 'reject', 'request_changes'] as const;
export const MAX_CUSTOM_OUTCOMES = 6;
export const DEFAULT_LINK_DAYS = 7;
export const MAX_LINK_DAYS = 30;
export const DEFAULT_MAX_ROUNDS = 3;
export const MAX_ROUNDS = 10;
const OUTCOME_ID = /^[a-z][a-z0-9_]{0,39}$/i;

export type CommentRule = 'none' | 'optional' | 'required';
export type OutcomeStyle = 'primary' | 'neutral' | 'danger';
export interface Outcome {
  id: string;
  label: string;
  /** A step id; null: the following step */
  goto: string | null;
  comment: CommentRule;
  style: OutcomeStyle;
  kind: 'approve' | 'reject' | 'request_changes' | 'custom';
}
export type ReviewMode = { kind: 'any' } | { kind: 'all' } | { kind: 'quorum'; quorum: number };

export interface ReviewConfig {
  mode: ReviewMode;
  outcomes: Outcome[];
  linkDays: number;
  /** Null: request changes is off */
  changes: { maxRounds: number; afterLimit: string | null } | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const whole = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined);

/** What a review step's config means, with defaults. Never throws: `reviewConfigProblems` says what is wrong. */
export function reviewConfig(config: Record<string, unknown> | undefined): ReviewConfig {
  const c = config ?? {};
  const mode: ReviewMode = c.mode === 'all' ? { kind: 'all' } : isObj(c.mode) && whole(c.mode.quorum, 1, 50) ? { kind: 'quorum', quorum: c.mode.quorum as number } : { kind: 'any' };
  const outcomes: Outcome[] = [
    { id: 'approve', label: 'Approve', goto: str(c.on_approve) ?? null, comment: 'optional', style: 'primary', kind: 'approve' },
    { id: 'reject', label: 'Reject', goto: str(c.on_reject) ?? null, comment: c.reject_comment === 'required' ? 'required' : 'optional', style: 'danger', kind: 'reject' },
  ];
  const changes = isObj(c.request_changes) ? { maxRounds: whole(c.request_changes.max_rounds, 1, MAX_ROUNDS) ?? DEFAULT_MAX_ROUNDS, afterLimit: str(c.request_changes.after_limit) ?? null } : null;
  if (changes) outcomes.push({ id: 'request_changes', label: 'Request changes', goto: null, comment: 'required', style: 'neutral', kind: 'request_changes' });
  for (const raw of Array.isArray(c.outcomes) ? c.outcomes.slice(0, MAX_CUSTOM_OUTCOMES) : []) {
    // Never an id of a built-in outcome, whether or not that outcome is switched on
    if (!isObj(raw) || typeof raw.id !== 'string' || !OUTCOME_ID.test(raw.id)) continue;
    const id = raw.id.toLowerCase();
    if ((BUILT_IN_OUTCOMES as readonly string[]).includes(id) || outcomes.some((o) => o.id.toLowerCase() === id)) continue;
    outcomes.push({
      id: raw.id,
      label: cleanText(str(raw.label) ?? raw.id, true).slice(0, 60),
      goto: str(raw.goto) ?? null,
      comment: raw.comment === 'none' || raw.comment === 'required' ? raw.comment : 'optional',
      style: raw.style === 'primary' || raw.style === 'danger' ? raw.style : 'neutral',
      kind: 'custom',
    });
  }
  return { mode, outcomes, linkDays: whole(c.link_expires_days, 1, MAX_LINK_DAYS) ?? DEFAULT_LINK_DAYS, changes };
}

/** What is wrong with a review step's new settings (spec 068), as sentences without the step id */
export function reviewConfigProblems(config: Record<string, unknown> | undefined, stepIds: ReadonlySet<string>): string[] {
  const c = config ?? {};
  const problems: string[] = [];
  const target = (what: string, value: unknown) => {
    if (value === undefined || value === null || value === '') return;
    if (typeof value !== 'string' || !stepIds.has(value)) problems.push(`${what} "${String(value)}" is not a step`);
  };
  if (c.mode !== undefined && c.mode !== 'any' && c.mode !== 'all') {
    if (!isObj(c.mode) || Object.keys(c.mode).some((k) => k !== 'quorum') || whole(c.mode.quorum, 1, 50) === undefined) problems.push('mode must be "any", "all" or { "quorum": a whole number from 1 to 50 }');
  }
  if (c.reject_comment !== undefined && c.reject_comment !== 'optional' && c.reject_comment !== 'required') problems.push('reject_comment must be "optional" or "required"');
  if (c.link_expires_days !== undefined && whole(c.link_expires_days, 1, MAX_LINK_DAYS) === undefined) problems.push(`link_expires_days must be a whole number from 1 to ${MAX_LINK_DAYS}`);
  if (c.request_changes !== undefined && c.request_changes !== null) {
    if (!isObj(c.request_changes)) problems.push('request_changes must be an object');
    else {
      for (const key of Object.keys(c.request_changes)) if (key !== 'max_rounds' && key !== 'after_limit') problems.push(`request_changes has no "${key}"`);
      if (c.request_changes.max_rounds !== undefined && whole(c.request_changes.max_rounds, 1, MAX_ROUNDS) === undefined) problems.push(`request_changes.max_rounds must be a whole number from 1 to ${MAX_ROUNDS}`);
      target('request_changes.after_limit', c.request_changes.after_limit);
    }
  }
  if (c.outcomes !== undefined) {
    if (!Array.isArray(c.outcomes)) problems.push('outcomes must be a list');
    else {
      if (c.outcomes.length > MAX_CUSTOM_OUTCOMES) problems.push(`a review step can have at most ${MAX_CUSTOM_OUTCOMES} outcomes of its own`);
      const seen = new Set<string>(BUILT_IN_OUTCOMES);
      c.outcomes.forEach((raw: unknown, n: number) => {
        const at = `outcome ${n + 1}`;
        if (!isObj(raw)) return void problems.push(`${at} must be an object`);
        for (const key of Object.keys(raw)) if (!['id', 'label', 'goto', 'comment', 'style'].includes(key)) problems.push(`${at} has no "${key}"`);
        if (typeof raw.id !== 'string' || !OUTCOME_ID.test(raw.id)) problems.push(`${at}: id must be a letter, then letters, digits or _ (at most 40)`);
        else if (seen.has(raw.id.toLowerCase())) problems.push(`${at}: the id "${raw.id}" is already used`);
        else seen.add(raw.id.toLowerCase());
        if (typeof raw.label !== 'string' || !raw.label.trim() || raw.label.length > 60) problems.push(`${at}: label must be 1 to 60 characters`);
        if (raw.comment !== undefined && !['none', 'optional', 'required'].includes(raw.comment as string)) problems.push(`${at}: comment must be "none", "optional" or "required"`);
        if (raw.style !== undefined && !['primary', 'neutral', 'danger'].includes(raw.style as string)) problems.push(`${at}: style must be "primary", "neutral" or "danger"`);
        target(`${at}: goto`, raw.goto);
      });
    }
  }
  return problems;
}

export interface ReviewDecisionRecord {
  /** The person's email (lower case), or `api_key:<prefix>` */
  by: string;
  outcome: string;
  comment?: string;
  at: string;
  super_admin?: true;
  /**
   * Decided by someone the round did not ask (a super admin, or the environment's write key): it is not a vote.
   * It ends the step with this outcome, whatever the mode, and is recorded as an override.
   */
  override?: true;
}

export const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Whether the decisions so far end the step, and with which outcome.
 *  - a custom outcome or request changes ends it at once: they are exits, not votes;
 *  - `any`: the first decision;
 *  - `all`: every reviewer approved, or one rejected;
 *  - quorum n: n approvals, or so many rejections that n can no longer be reached.
 * With nobody asked (an unassigned review) the first decision ends it.
 */
export function tally(mode: ReviewMode, reviewers: readonly string[], decisions: readonly ReviewDecisionRecord[]): string | null {
  const last = decisions[decisions.length - 1];
  if (!last) return null;
  if (last.override) return last.outcome;
  if (last.outcome !== 'approve' && last.outcome !== 'reject') return last.outcome;
  if (mode.kind === 'any' || reviewers.length === 0) return last.outcome;
  // Only the people who were asked count, each once (their latest)
  const votes = new Map<string, string>();
  for (const d of decisions) {
    const reviewer = reviewers.find((r) => sameEmail(r, d.by));
    if (reviewer && (d.outcome === 'approve' || d.outcome === 'reject')) votes.set(reviewer.trim().toLowerCase(), d.outcome);
  }
  const approvals = [...votes.values()].filter((o) => o === 'approve').length;
  const rejections = votes.size - approvals;
  const asked = new Set(reviewers.map((r) => r.trim().toLowerCase())).size;
  const needed = mode.kind === 'all' ? asked : Math.min(mode.quorum, Math.max(asked, 1));
  if (approvals >= needed) return 'approve';
  if (asked - rejections < needed) return 'reject';
  return null;
}

/** `m•••@example.com`: enough to recognise your own address, not to learn someone else's */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
}
