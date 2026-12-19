/** Deciding a form review in the Admin UI (spec 068): what the API says a response offers, and the page's rules. */

export interface ReviewOutcome {
  id: string;
  label: string;
  comment: 'none' | 'optional' | 'required';
  style: 'primary' | 'neutral' | 'danger';
}

export interface ReviewDecisionRecord {
  by: string;
  outcome: string;
  comment?: string;
  at: string;
  super_admin?: boolean;
}

/** `review` on a submission: waiting for reviewers, or sent back to the respondent */
export type ReviewInfo =
  | {
      waiting: 'review';
      step: string;
      name: string | null;
      mode: 'any' | 'all' | { quorum: number };
      reviewers: string[];
      decisions: ReviewDecisionRecord[];
      requested_at: string;
      expires_at: string | null;
      held?: string;
      changes?: { round: number; max_rounds: number; at_limit: boolean; unavailable?: string };
      outcomes: ReviewOutcome[];
    }
  | { waiting: 'changes'; step: string; round: number; requested_at: string; requested_by: string; comment: string };

/** What the API says about an email action link */
export type LinkCheck =
  | { state: 'ok'; step: string; name: string | null; outcome: ReviewOutcome }
  | { state: 'wrong_person'; for: string }
  | { state: 'expired' | 'invalid' }
  | { state: 'decided'; decision?: string; by?: string }
  | { state: 'cannot_decide'; reason: string };

const DECIDE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const TOKEN = /^v1\.\d{1,12}\.[A-Za-z0-9_-]{43}$/;

/** The two parameters of an email action link, when both are present and well formed */
export function linkParams(search: string): { decide: string; token: string } | null {
  const q = new URLSearchParams(search);
  const decide = q.get('decide');
  const token = q.get('t');
  return decide && token && DECIDE.test(decide) && TOKEN.test(token) ? { decide, token } : null;
}

/** The address without the link's parameters, to put in the address bar once they have been read */
export function withoutLinkParams(pathname: string, search: string): string {
  const q = new URLSearchParams(search);
  q.delete('decide');
  q.delete('t');
  const rest = q.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}

export function modeText(mode: 'any' | 'all' | { quorum: number }, reviewers: number): string {
  if (reviewers === 0) return 'Nobody was asked by name: any Editor can decide.';
  if (mode === 'all') return `All ${reviewers} reviewers must approve. One rejection ends the review.`;
  if (typeof mode === 'object') return `${Math.min(mode.quorum, reviewers)} of ${reviewers} reviewers must approve.`;
  return reviewers === 1 ? 'One reviewer decides.' : 'The first reviewer to decide ends the review.';
}

/** Why a decision cannot be sent yet, or null */
export function commentProblem(outcome: ReviewOutcome, comment: string): string | null {
  const text = comment.trim();
  if (outcome.comment === 'required' && !text) return outcome.id === 'request_changes' ? 'Say what needs to change: it is sent to the respondent.' : `“${outcome.label}” needs a comment.`;
  if (text.length > 5000) return 'A comment can be at most 5,000 characters.';
  return null;
}

/** What a link that cannot be used says, in a sentence. Null when the link can be confirmed. */
export function linkMessage(check: LinkCheck): string | null {
  switch (check.state) {
    case 'ok':
      return null;
    case 'wrong_person':
      return `This link was sent to ${check.for}. You are signed in as someone else, so nothing was decided.`;
    case 'expired':
      return 'This link has expired. You can still decide below if the review is waiting for you.';
    case 'invalid':
      return 'This link is not valid for this review. It may be from an earlier round. You can still decide below if the review is waiting for you.';
    case 'decided':
      return check.by ? `This review was already decided${check.decision ? ` (${check.decision.replace(/_/g, ' ')})` : ''} by ${check.by}.` : 'This response is not waiting for a review.';
    case 'cannot_decide':
      return check.reason;
  }
}

export const outcomeLabel = (outcomes: ReviewOutcome[], id: string) => outcomes.find((o) => o.id === id)?.label ?? id.replace(/_/g, ' ');
