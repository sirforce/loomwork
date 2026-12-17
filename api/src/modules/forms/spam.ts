/**
 * Spam rules (spec 053). A match marks the submission as spam (stored, not processed) instead of rejecting it,
 * so nobody learns the rule.
 */
import { DEFAULT_MIN_SECONDS, type FormSettings } from './settings.js';

export type SpamReason = 'blocked_email' | 'blocked_word' | 'too_fast' | 'invalid_start_token';

export interface SpamInput {
  email: string | null;
  /** Every text answer, joined. */
  text: string;
  /** When the respondent loaded the form (ms), null when no token was sent, 'invalid' for a bad token. */
  startedAt: number | null | 'invalid';
  now: number;
}

export function spamReason(spam: FormSettings['spam'] | undefined, input: SpamInput): SpamReason | null {
  const s = spam ?? {};
  const email = input.email?.toLowerCase() ?? '';
  if (email && (s.block_emails ?? []).some((b) => {
    const rule = b.toLowerCase();
    return rule.startsWith('@') ? email.endsWith(rule) : email === rule;
  })) return 'blocked_email';
  const text = input.text.toLowerCase();
  if ((s.block_words ?? []).some((w) => text.includes(w.toLowerCase()))) return 'blocked_word';
  if (input.startedAt === 'invalid') return 'invalid_start_token';
  const min = s.min_seconds ?? DEFAULT_MIN_SECONDS;
  if (input.startedAt !== null && min > 0 && input.now - input.startedAt < min * 1000) return 'too_fast';
  return null;
}
