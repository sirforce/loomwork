/** The sentences of the public preview page (spec 083, step 3). Every state has its own, in plain words. */
import type { Refusal } from './api';

export const COMMENT_MAX = 2000;
export const NAME_MAX = 100;

export interface Notice {
  heading: string;
  text: string;
  /** The tab's title for this state: never the link's address */
  title: string;
  /** Worth trying the same address again later */
  retry?: boolean;
}

/** Who a reviewer asks: one name for them everywhere */
export const SENDER = 'the person who sent you the link';

/** A link that shows nothing. Unknown, deleted and trashed are one answer: the page says no more than the API does. */
export function closedWords(refusal: Exclude<Refusal, { kind: 'needs' }>): Notice {
  switch (refusal.kind) {
    case 'expired':
      return { heading: 'This preview link has expired', text: `Ask ${SENDER} for a new one.`, title: 'Link expired' };
    case 'limited':
      return { heading: 'Too many attempts', text: 'This link is closed to you for a while.', title: 'Too many attempts', retry: true };
    case 'unavailable':
      return { heading: 'The preview cannot be shown right now', text: 'Nothing is wrong with your link.', title: 'Not available right now', retry: true };
    default:
      return { heading: 'This preview link does not work', text: `It may have been deleted, or the address may be incomplete. Ask ${SENDER} for a new one.`, title: 'Link does not work' };
  }
}

/** A time of day as the reader's clock shows it: "3:45 PM" */
export function clockWords(at: Date): string {
  return at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** How long to wait. `at`: the reader's own clock time when the wait ends, when the reader's clock is known. */
export function waitWords(seconds: number | null, at?: string): string {
  if (!seconds || seconds <= 0) return 'Try again in a few minutes.';
  if (at) return `Try again after ${at}.`;
  if (seconds < 90) return 'Try again in a minute.';
  return `Try again in ${Math.ceil(seconds / 60)} minutes.`;
}

/** When the wait ends, on the clock of whoever is reading (only where their clock is known: in the browser) */
export const waitUntil = (seconds: number | null, now: number = Date.now()): string | undefined => (seconds && seconds > 0 ? clockWords(new Date(now + seconds * 1000)) : undefined);

export type FormProblem = 'wrong' | 'empty' | 'limited' | 'expired' | 'gone' | 'unavailable' | 'not-set-up' | 'full' | 'too-long' | 'choose' | 'sign-in';

export function passwordWords(problem: FormProblem, retryAfter: number | null = null, at?: string): string {
  switch (problem) {
    case 'empty':
      return 'Enter the password.';
    case 'wrong':
      return 'That password is not right. Check it and try again.';
    case 'limited':
      return `Too many wrong passwords. ${waitWords(retryAfter, at)}`;
    default:
      return commonWords(problem);
  }
}

export function emailWords(problem: FormProblem, retryAfter: number | null = null, at?: string): string {
  switch (problem) {
    case 'empty':
      return 'Enter your email address, like name@example.com.';
    case 'limited':
      return `Too many requests. ${waitWords(retryAfter, at)}`;
    default:
      return commonWords(problem);
  }
}

export function codeWords(problem: FormProblem, retryAfter: number | null = null, at?: string): string {
  switch (problem) {
    case 'empty':
      return 'Enter the six digits from the email.';
    case 'wrong':
      return 'That code did not work. It may be mistyped, already used, or older than 10 minutes. Press “Send a new code” and use the newest email.';
    case 'limited':
      return `Too many wrong codes. ${waitWords(retryAfter, at)}`;
    default:
      return commonWords(problem);
  }
}

export function feedbackWords(problem: FormProblem, retryAfter: number | null = null, at?: string): string {
  switch (problem) {
    case 'choose':
      return 'Choose one of the three answers first.';
    case 'too-long':
      return `The comment is too long. Keep it under ${COMMENT_MAX.toLocaleString('en')} characters.`;
    case 'full':
      return `This preview cannot take more responses. Send your comments to ${SENDER}.`;
    case 'limited':
      return `Too many responses from your connection. ${waitWords(retryAfter, at)}`;
    case 'wrong':
      return 'This page has to ask for its password or code again before your response can be sent. Copy your comment first, then reload the page.';
    case 'sign-in':
      return 'You are no longer signed in. Copy your comment first, then reload the page and sign in.';
    case 'expired':
      return `This preview link has expired, so your response was not sent. Copy your comment first, and send it to ${SENDER}.`;
    case 'gone':
      return `This preview link no longer works, so your response was not sent. Copy your comment first, and send it to ${SENDER}.`;
    default:
      return commonWords(problem);
  }
}

function commonWords(problem: FormProblem): string {
  switch (problem) {
    case 'expired':
      return `This preview link has expired. Ask ${SENDER} for a new one.`;
    case 'gone':
      return `This preview link no longer works. Ask ${SENDER} for a new one.`;
    case 'not-set-up':
      return 'This server cannot keep you let in to the preview: its administrator has to finish setting it up.';
    case 'sign-in':
      return 'Sign in again, then try once more.';
    default:
      return 'That did not go through. Nothing is wrong with your link: try again in a few minutes.';
  }
}

export const SENT_WORDS = 'If this address may open the preview, a code is on its way. It works once, for 10 minutes.';
export const NO_MAIL_WORDS = `No email after a few minutes? Check your spam folder, or ask ${SENDER} whether this is the address they used.`;

/** What a reviewer reads before the link has let them in: nothing about the item, the team or who sent it */
export const GATE_WORDS = 'You were sent this link by someone who wants you to look at a draft. If you did not expect it, close this page.';

export const VERDICTS = [
  { value: 'approved', label: 'Looks good', said: 'You said it looks good.' },
  { value: 'changes_requested', label: 'Needs changes', said: 'You asked for changes.' },
  { value: 'neutral', label: 'Just a comment', said: 'Your comment was sent.' },
] as const;

/** Who the link let in, which decides how a response is signed */
export type Reviewer = 'public' | 'list' | 'team';
export const READERS = 'the team that shared this preview';

export function signedWords(who: Reviewer): string {
  if (who === 'list') return 'Your response is sent with your email address.';
  if (who === 'team') return 'Your response is sent with your name.';
  return 'Your response is sent without your name. Add your name below if the sender should know who it is from.';
}

/** "A page that is on the site. You see version 4, which may not be the one on the site." */
export function whatWords(kind: string, status: string, version: number, pinned: boolean): string {
  if (status !== 'published') return `A ${kind} that is not on the site yet.`;
  return pinned ? `A ${kind} that is on the site. You see version ${version}, which may not be the one on the site.` : `A ${kind} that is on the site. You see its newest draft, which may differ from what is on the site.`;
}

export function versionWords(version: number, pinned: boolean): string {
  return pinned ? `Version ${version}. It stays as it is, whatever is saved later.` : `The newest draft: version ${version} at the moment. It shows later changes when you open the link again.`;
}

/** "Message from Ada Lovelace"; without a name, "Message from the sender" */
export const fromWords = (name: string | null | undefined): string => `Message from ${name?.trim() || 'the sender'}`;
export const sharedWords = (name: string | null | undefined): string | null => (name?.trim() ? `${name.trim()} shared this with you.` : null);

export const contentWords = (kind: string): string => `The fields of this ${kind}, shown as plain text. On the site it has its own design; pictures and links are named here, not shown.`;
export function emptyWords(labels: string[]): string | null {
  if (labels.length === 0) return null;
  return `${labels.length === 1 ? 'Empty field' : 'Empty fields'}: ${labels.join(', ')}.`;
}

const LANGUAGES: Record<string, string> = { en: 'English', fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', nl: 'Dutch', pt: 'Portuguese', sv: 'Swedish', da: 'Danish', nb: 'Norwegian', fi: 'Finnish', pl: 'Polish', ja: 'Japanese', zh: 'Chinese', ko: 'Korean', ar: 'Arabic' };
export function languageWords(locale: string): string {
  const name = LANGUAGES[locale.toLowerCase().split('-')[0] ?? ''];
  return name ? `${name} (${locale})` : locale;
}
/** A locale as a `lang` attribute takes it, or undefined when it is not one */
export const langOf = (locale: string | null | undefined): string | undefined => (locale && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(locale) ? locale : undefined);

export const KIND_WORDS: Record<string, string> = { page: 'page', post: 'post', collection_item: 'item' };
