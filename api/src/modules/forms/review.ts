/**
 * Review steps (spec 068). The rules for what a step offers and how decisions add up live in the MIT forms
 * package (shared with the designer); this adds what only the server does: round ids and email link tokens.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export {
  BUILT_IN_OUTCOMES, DEFAULT_LINK_DAYS, DEFAULT_MAX_ROUNDS, MAX_CUSTOM_OUTCOMES, MAX_LINK_DAYS, MAX_ROUNDS,
  maskEmail, reviewConfig, reviewConfigProblems, sameEmail, tally,
  type CommentRule, type Outcome, type OutcomeStyle, type ReviewConfig, type ReviewDecisionRecord, type ReviewMode,
} from '@loomwork-cms/forms';

/** A fresh id for one round of one review step: links of an earlier round do not fit a later one */
export const newRunId = () => randomBytes(9).toString('base64url');

// --- Email action links -----------------------------------------------------------------------------------------

export interface ReviewLink {
  submissionId: string;
  step: string;
  run: string;
  email: string;
  outcome: string;
}

const linkSignature = (link: ReviewLink, expires: number, secret: string) =>
  createHmac('sha256', secret)
    // Length-prefixed parts: no two different links can produce the same text
    .update(['review-link', link.submissionId, link.step, link.run, link.email.trim().toLowerCase(), link.outcome, String(expires)].map((p) => `${p.length}:${p}`).join('|'))
    .digest('base64url');

/** `v1.<expiry in seconds>.<signature>`. It carries intent, never authority. */
export function signReviewToken(link: ReviewLink, expiresAt: Date, secret: string): string {
  const expires = Math.floor(expiresAt.getTime() / 1000);
  return `v1.${expires}.${linkSignature(link, expires, secret)}`;
}

export type TokenCheck = 'ok' | 'expired' | 'invalid';

/** Whether a token was made for exactly this submission, step, round, person and outcome, and is still in date */
export function verifyReviewToken(token: unknown, link: ReviewLink, secret: string, now = Date.now()): TokenCheck {
  if (typeof token !== 'string' || token.length > 200) return 'invalid';
  const match = /^v1\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return 'invalid';
  const expires = Number(match[1]);
  const expected = Buffer.from(linkSignature(link, expires, secret));
  const given = Buffer.from(match[2]!);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'invalid';
  return expires * 1000 < now ? 'expired' : 'ok';
}
