/**
 * Preview links of a page, a post or a collection item (spec 083, step 3): the calls of the editor's Preview
 * links card, and its words. A preview link shows one item's draft to people without an account; what it opens
 * is the public preview page (`@/app/preview/[token]`).
 */
import { ask, contentIdOf, type HistoryItem } from '@/lib/content-history';
import { proxyFetch } from '@/lib/proxy-fetch';
import { CMSApiError } from '@/lib/cms-api';

export type PreviewItem = HistoryItem;
export type Access = 'public' | 'email_allowlist' | 'login_required';

interface Person {
  type: string;
  id: string;
  email?: string;
  label?: string;
}
export interface PreviewLink {
  id: string;
  /** Null for a Viewer: the API withholds it */
  preview_url: string | null;
  address_withheld: boolean;
  /** `data`: the server does not know the Admin UI's address, so the link opens JSON on the API */
  opens: 'page' | 'data';
  content: { type: string; id: string };
  access_type: Access;
  /** Empty for a Viewer: who the reviewers are is for Editors and above. `people_count` says how many */
  allowed_emails: string[];
  people_count?: number;
  /** The name the link was made with: who a reviewer is told it is from */
  from_name?: string | null;
  responses?: { approved: number; changes_requested: number; neutral: number };
  password_protected: boolean;
  expires_at: string | null;
  expired: boolean;
  version_number: number | null;
  locale: string | null;
  title: string | null;
  message: string | null;
  view_count: number;
  last_viewed_at: string | null;
  created_at: string;
  created_by: Person;
}
export interface PreviewView {
  viewer_email: string | null;
  /** A name an anonymous reviewer gave with their response: as typed, not checked */
  viewer_name?: string | null;
  viewer?: Person;
  viewed_at: string;
  feedback: string | null;
  feedback_comment: string | null;
}
export interface PreviewLinkDetail extends PreviewLink {
  /** True for a Viewer: views say when and the verdict, not who or what they wrote */
  reviewers_hidden?: boolean;
  views: PreviewView[];
}
export interface PreviewList {
  links: PreviewLink[];
  canEmail: boolean;
  most: number;
  /** What a new link would open: a page, or (the server does not know the Admin UI's address) the API's JSON */
  opens: 'page' | 'data';
  /** Whether a link for team members has a page to open on */
  teamLinks: boolean;
}

export const previewApi = {
  /** Where an item's preview links are: found by its address once (links are kept by id) */
  pathOf: async (item: PreviewItem): Promise<string> => `/api/cms/content/${item.type}/${encodeURIComponent(await contentIdOf(item))}/preview/`,
  /** Every link, expired ones too (at most 200), newest first; and whether a list of people can be used here */
  async list(base: string): Promise<PreviewList> {
    const body = await ask<{ data: PreviewLink[]; meta?: { can_email?: boolean; most?: number; opens?: 'page' | 'data'; team_links?: boolean } }>(`${base}?include_expired=true`);
    const opens = body.meta?.opens ?? body.data?.[0]?.opens ?? 'page';
    return { links: body.data ?? [], canEmail: body.meta?.can_email !== false, most: body.meta?.most ?? 50, opens, teamLinks: body.meta?.team_links ?? opens === 'page' };
  },
  create: async (base: string, body: Record<string, unknown>): Promise<PreviewLink> => (await ask<{ data: PreviewLink }>(base, { method: 'POST', body: JSON.stringify(body) })).data,
  get: async (id: string): Promise<PreviewLinkDetail> => (await ask<{ data: PreviewLinkDetail }>(`/api/cms/preview/${encodeURIComponent(id)}/`)).data,
  async remove(id: string): Promise<void> {
    const response = await proxyFetch(`/api/cms/preview/${encodeURIComponent(id)}/`, { method: 'DELETE', credentials: 'include' });
    // Gone already (someone else deleted it) is what was asked for
    if (!response.ok && response.status !== 404) throw new CMSApiError(response.status, (await response.json().catch(() => ({}))) as ConstructorParameters<typeof CMSApiError>[1]);
  },
};

// ---------------------------------------------------------------------------------------------------------------
// A link in words

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

const peopleOn = (link: Pick<PreviewLink, 'allowed_emails' | 'people_count'>): number => link.people_count ?? link.allowed_emails.length;

export function accessWords(link: Pick<PreviewLink, 'access_type' | 'allowed_emails' | 'password_protected' | 'people_count'>): string {
  if (link.access_type === 'login_required') return 'Team members';
  if (link.access_type === 'email_allowlist') return `People on a list (${peopleOn(link)})${link.password_protected ? ', with the password' : ''}`;
  return link.password_protected ? 'Anyone with the link and the password' : 'Anyone with the link';
}

export function showsWords(link: Pick<PreviewLink, 'version_number' | 'locale'>): string {
  const language = link.locale && link.locale !== 'en' ? ` (${link.locale})` : '';
  return `${link.version_number ? `Version ${link.version_number}` : 'The newest draft'}${language}`;
}

/** Live now: the list may have been read a while ago */
export const isLive = (link: Pick<PreviewLink, 'expired' | 'expires_at'>, now: Date = new Date()): boolean =>
  !link.expired && (!link.expires_at || Date.parse(link.expires_at) > now.getTime());

/** To the nearest day, hour or minute: a link made for seven days "expires in 7 days", not 6 */
export function expiryWords(link: Pick<PreviewLink, 'expired' | 'expires_at'>, now: Date = new Date()): string {
  if (!link.expires_at) return 'Does not expire';
  const ms = Date.parse(link.expires_at) - now.getTime();
  const past = ms <= 0 || link.expired;
  const hours = Math.round(Math.abs(ms) / 3_600_000);
  const days = Math.round(Math.abs(ms) / 86_400_000);
  if (past) return hours < 24 ? 'Expired today' : `Expired ${days} ${plural(days, 'day', 'days')} ago`;
  if (hours >= 24) return `Expires in ${days} ${plural(days, 'day', 'days')}`;
  if (hours >= 1) return `Expires in ${hours} ${plural(hours, 'hour', 'hours')}`;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return `Expires in ${minutes} ${plural(minutes, 'minute', 'minutes')}`;
}

export function openedWords(link: Pick<PreviewLink, 'view_count'>): string {
  if (link.view_count <= 0) return 'Not opened yet';
  return link.view_count === 1 ? 'Opened once' : `Opened ${link.view_count.toLocaleString('en')} times`;
}

/** "No responses yet", "1 response: needs changes", "3 responses: 2 look good, 1 needs changes" */
export function responsesWords(link: Pick<PreviewLink, 'responses'>): string {
  const r = link.responses ?? { approved: 0, changes_requested: 0, neutral: 0 };
  const total = r.approved + r.changes_requested + r.neutral;
  if (total === 0) return 'No responses yet';
  const parts = [
    r.approved && (total === 1 ? 'looks good' : `${r.approved} ${plural(r.approved, 'looks good', 'look good')}`),
    r.changes_requested && (total === 1 ? 'needs changes' : `${r.changes_requested} ${plural(r.changes_requested, 'needs changes', 'need changes')}`),
    r.neutral && (total === 1 ? 'just a comment' : `${r.neutral} just ${plural(r.neutral, 'a comment', 'comments')}`),
  ].filter(Boolean);
  return `${total} ${plural(total, 'response', 'responses')}: ${parts.join(', ')}`;
}

/** What a link is called: its title, or (it has none) what kind it is and when it was made: "Link made 24 Dec" */
export function nameOf(link: Pick<PreviewLink, 'title' | 'access_type' | 'password_protected' | 'created_at'>): string {
  if (link.title?.trim()) return link.title.trim();
  const kind = link.access_type === 'login_required' ? 'Team link' : link.access_type === 'email_allowlist' ? 'List link' : link.password_protected ? 'Password link' : 'Link';
  const made = new Date(link.created_at);
  return Number.isNaN(made.getTime()) ? kind : `${kind} made ${made.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

export function byWords(link: Pick<PreviewLink, 'created_by'>): string {
  const who = link.created_by;
  if (who?.email) return who.email;
  if (who?.type === 'api_key') return `an API key${who.label ? ` (${who.label})` : ''}`;
  if (who?.type === 'system') return 'the system';
  return 'a team member';
}

/** Who a view or a response is from. A name a reviewer typed is said to be just that. */
export function viewerWords(view: PreviewView): string {
  if (view.viewer?.email) return `${view.viewer.email} (team member)`;
  if (view.viewer) return 'A team member';
  if (view.viewer_email) return view.viewer_email;
  if (view.viewer_name) return `${view.viewer_name} (name given, not checked)`;
  return 'Someone with the link';
}

export function verdictWords(feedback: string | null): string {
  return feedback === 'approved' ? 'Looks good' : feedback === 'changes_requested' ? 'Needs changes' : feedback === 'neutral' ? 'Just a comment' : '';
}

/** How a row of the Views dialog starts, so that the rows and the counts above them say the same */
export const rowWords = (view: Pick<PreviewView, 'feedback'>): string => (view.feedback ? 'Response' : 'Opened');

/** The people on a link's list, each with whether they have opened it (by the address they proved) */
export function peopleOf(detail: Pick<PreviewLinkDetail, 'allowed_emails' | 'views'>): Array<{ email: string; opened: boolean }> {
  const opened = new Set(detail.views.map((v) => v.viewer_email?.toLowerCase()).filter(Boolean));
  return detail.allowed_emails.map((email) => ({ email, opened: opened.has(email.toLowerCase()) }));
}

export const TITLE_FALLBACK = 'Preview link';

// ---------------------------------------------------------------------------------------------------------------
// A new link

export const EXPIRY_CHOICES = [
  { days: 1, label: '1 day' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
] as const;
export const MAX_PEOPLE = 50;
export const TITLE_MAX = 200;
export const MESSAGE_MAX = 1000;

export interface NewLink {
  access: Access;
  password: string;
  /** As typed: addresses by line, comma, semicolon or space */
  people: string;
  days: number;
  /** Null: the newest draft, whatever it is when the link is opened */
  version: { number: number; locale: string } | null;
  title: string;
  message: string;
}

const ADDRESS = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:.]{2,}$/;

export function parseEmails(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const part of text.split(/[\s,;]+/)) {
    const address = part.trim().toLowerCase();
    if (!address) continue;
    if (address.length > 254 || !ADDRESS.test(address)) invalid.push(part.trim());
    else if (!emails.includes(address)) emails.push(address);
  }
  return { emails, invalid };
}

export type NewLinkErrors = Partial<Record<'access' | 'password' | 'people' | 'title' | 'message', string>>;

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** What is wrong with a new link, by field, before it is sent (the API checks again) */
export function checkNewLink(input: NewLink, can: { canEmail: boolean; opens: 'page' | 'data'; teamLinks?: boolean }): NewLinkErrors {
  const errors: NewLinkErrors = {};
  if (input.access === 'email_allowlist' && !can.canEmail) errors.access = 'This environment cannot send email, so it cannot send the codes a list needs. Use a link with a password instead.';
  if (input.access === 'login_required' && (can.opens === 'data' || can.teamLinks === false)) errors.access = "A link for team members opens on the Admin UI's preview page, which this server is not set up to use.";
  if (input.access !== 'login_required' && input.password) {
    if (input.password.length < 8) errors.password = 'Use at least 8 characters, or leave it empty for no password.';
    else if (bytes(input.password) > 72) errors.password = 'That password is too long. Use at most 72 characters (fewer with accents or emoji).';
  }
  if (input.access === 'email_allowlist' && !errors.access) {
    const { emails, invalid } = parseEmails(input.people);
    if (invalid.length) errors.people = `${invalid.length === 1 ? 'Not an email address' : 'Not email addresses'}: ${invalid.slice(0, 5).join(', ')}${invalid.length > 5 ? ` and ${invalid.length - 5} more` : ''}`;
    else if (emails.length === 0) errors.people = 'Enter at least one email address.';
    else if (emails.length > MAX_PEOPLE) errors.people = `A list can have at most ${MAX_PEOPLE} people. This one has ${emails.length}.`;
  }
  if (input.title.trim().length > TITLE_MAX) errors.title = `Keep the title under ${TITLE_MAX} characters.`;
  if (input.message.trim().length > MESSAGE_MAX) errors.message = `Keep the message under ${MESSAGE_MAX.toLocaleString('en')} characters.`;
  return errors;
}

/** The body of the request: only what this kind of link takes */
export function newLinkBody(input: NewLink): Record<string, unknown> {
  const title = input.title.trim();
  const message = input.message.trim();
  return {
    access_type: input.access,
    expires_in_days: input.days,
    ...(input.access === 'email_allowlist' && { allowed_emails: parseEmails(input.people).emails }),
    ...(input.access !== 'login_required' && input.password && { password: input.password }),
    ...(input.version && { version_number: input.version.number, locale: input.version.locale }),
    ...(title && { title }),
    ...(message && { message }),
  };
}

/** The display name to send as who the link is from: a name, never an address (the API refuses one) */
export function fromNameOf(name: string | null | undefined): string | undefined {
  const clean = name?.trim().slice(0, 100);
  return clean && !clean.includes('@') ? clean : undefined;
}

/** A password to hand out: five groups of four letters and digits, without the ones that are mistaken for each other */
export function generatePassword(random: (values: Uint8Array) => Uint8Array = (v) => crypto.getRandomValues(v)): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = random(new Uint8Array(40));
  let out = '';
  for (const byte of bytes) {
    // (Unbiased: a byte that does not fall in a whole number of alphabets is skipped)
    if (byte >= 256 - (256 % letters.length)) continue;
    out += letters[byte % letters.length];
    if (out.replace(/-/g, '').length === 20) break;
    if (out.replace(/-/g, '').length % 4 === 0) out += '-';
  }
  return out;
}

/** What to do with the link that was just made, by its kind */
export function madeWords(link: Pick<PreviewLink, 'access_type' | 'allowed_emails' | 'people_count'>): string {
  if (link.access_type === 'email_allowlist') {
    const n = peopleOn(link);
    if (n === 1) return 'Nobody has been emailed. Send this link to the person on the list yourself. They are asked for their email address and get a code there.';
    return `Nobody has been emailed. Send this link to the ${n} people on the list yourself. Each of them is asked for their email address and gets a code there.`;
  }
  if (link.access_type === 'login_required') return 'Send this link to your team members. They sign in to open it.';
  return 'Whoever has this link can open the preview. Send it only to the people it is for.';
}

export interface HandOut {
  access: Access;
  password: boolean;
  people: number;
  /** One version, as it is now: not "whatever is saved to it later" */
  pinned?: boolean;
  until: Date;
  /** "page", "post", "item" */
  what: string;
  environment: { name: string; type: string } | null;
}

/** The sentence above the button: what making this link hands out, to whom, until when */
export function handOutWords(o: HandOut): string {
  const day = o.until.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const where = o.environment && o.environment.type !== 'DEVELOPMENT' ? ` in ${o.environment.name}` : '';
  const later = o.pinned ? '' : ' and whatever is saved to it later';
  const draft = `this ${o.what}'s draft${later}${where} until ${day}, including content that is for members only`;
  if (o.access === 'login_required') return `Team members of this environment who have this link can read ${draft}, after signing in.`;
  if (o.access === 'email_allowlist') {
    const who = o.people === 1 ? 'The person on the list' : o.people > 1 ? `The ${o.people} people on the list` : 'The people on the list';
    return `${who} can read ${draft}.${o.password ? ' Each needs the password too.' : ''} Each proves their address with a code sent by email.`;
  }
  return `Anyone who has this link${o.password ? ' and the password' : ''} can read ${draft}.`;
}

export const DATA_NOTE = 'This server does not know the Admin UI\'s public address, so this link opens the draft as data (JSON), not as a page. Whoever runs the server can set ADMIN_PUBLIC_URL for the API.';
export const NO_PREVIEW_LINKS = 'You do not have permission to make preview links here. Ask an Editor or an Admin.';
export const NO_ADDRESSES = 'You can see these links, but not their addresses or who the reviewers are. Ask an Editor or an Admin.';

/** To the clipboard, when the browser has one and allows it. False: show the text selected, to copy by hand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
