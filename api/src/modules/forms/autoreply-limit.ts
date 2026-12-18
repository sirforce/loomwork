/**
 * Per-recipient caps for autoreply and draft-resume emails, so a form cannot be used as an open relay (M1, M2).
 */
import { ApiError } from '../../shared/errors/api-error.js';

const WINDOW_MS = 10 * 60 * 1000;
/** At most this many autoreply/resume emails to one address per window. */
export const AUTOREPLY_PER_RECIPIENT = 3;

interface Bucket {
  count: number;
  resetAt: number;
}

const byRecipient = new Map<string, Bucket>();

/** Throw 429 when this address has already received too many autoreplies recently. */
export function assertAutoreplyRecipient(email: string, now = Date.now()): void {
  const key = email.trim().toLowerCase();
  if (!key) return;
  const cur = byRecipient.get(key);
  if (!cur || cur.resetAt <= now) {
    byRecipient.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  if (cur.count >= AUTOREPLY_PER_RECIPIENT) {
    throw ApiError.rateLimited(Math.max(1, Math.ceil((cur.resetAt - now) / 1000)));
  }
  cur.count += 1;
}

export function resetAutoreplyLimits(): void {
  byRecipient.clear();
}
