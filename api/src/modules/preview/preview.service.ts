/**
 * Preview links (spec 016; rebuilt on spec 051).
 *
 * What changed from the first draft of this module, and why it matters:
 * - A link is made, listed and read **inside its organization**. Content used to be looked up by id alone.
 * - Email-gated links really gate. A six-digit code is drawn from the system's secure generator, stored only as a
 *   keyed hash, good for ten minutes, five attempts and one use, and never logged. Entering it returns a signed
 *   viewer pass, and only that pass opens the preview. (Before, anyone could claim an address somebody else had
 *   verified.)
 * - Link passwords are hashed. Link tokens are 32 random bytes.
 * - Who made a link, and which signed-in person viewed it, are stored actors.
 */
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Prisma, type ContentType, type PreviewAccessType, type PreviewFeedback, type PreviewLink, type PreviewView } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/index.js';
import { getConfig } from '../../config/index.js';
import { hashPassword, verifyPassword } from '../../shared/auth/password.js';
import { actorHasRole, actorView, storedActor, type Actor } from '../../shared/actor/index.js';
import { contentTypeName, locateContent, requireContent, type LocatedContent } from '../content/by-id.js';
import { sendEmail } from '../forms/resend.js';
import { adminBaseUrl } from '../forms/admin-links.js';
import {
  DEFAULT_EXPIRES_DAYS,
  MAX_FEEDBACK_PER_LINK,
  MAX_LINKS_PER_ITEM,
  type AccessNeed,
  type CreatePreviewLinkInput,
  type PreviewContentResponse,
  type PreviewLinkDetailResponse,
  type PreviewField,
  type PreviewLinkResponse,
  type PreviewModel,
  type ResponseCounts,
  type SubmitFeedbackInput,
  type ViewerProof,
} from './preview.types.js';

export const CODE_MINUTES = 10;
export const CODE_ATTEMPTS = 5;
/** Codes one address can be sent for one link in ten minutes */
export const CODES_PER_WINDOW = 3;
const PASS_HOURS = 24;
/**
 * Wrong passwords (and wrong codes) in a row before a reviewer is locked out of a link, and for how long. Counted
 * per reviewer (spec 083): whoever guesses locks themself, not the people the link was sent to.
 */
export const PASSWORD_FAILURES = 10;
const PASSWORD_LOCK_MINUTES = 15;
/** Wrong passwords from everyone together before the link itself locks: the stop for guesses from many addresses */
export const LINK_PASSWORD_FAILURES = 100;
/** Wrong codes one reviewer may enter for one address and link in a day, across every code they ask for */
export const CODE_FAILURES_PER_DAY = 15;
/** Codes one address is sent for one link in a day, whoever asks; and all addresses of a link together */
export const CODES_PER_ADDRESS_PER_DAY = 10;
export const CODES_PER_LINK_PER_DAY = 100;
/** Views kept as rows per link; after that only the count goes up */
export const MAX_VIEW_ROWS = 2000;

const ACCESS_TO_DB: Record<string, PreviewAccessType> = { public: 'PUBLIC', login_required: 'LOGIN_REQUIRED', email_allowlist: 'EMAIL_ALLOWLIST' };
const FEEDBACK_TO_DB: Record<string, PreviewFeedback> = { approved: 'APPROVED', changes_requested: 'CHANGES_REQUESTED', neutral: 'NEUTRAL' };

type Mailer = (message: { to: string; subject: string; text: string }) => Promise<void>;

/** Sends verification codes. Null when this server has no email configured. Replaced in tests. */
let mailer: Mailer | null | undefined;
export function setPreviewMailer(fn: Mailer | null | undefined): void {
  mailer = fn;
}
function currentMailer(): Mailer | null {
  if (mailer !== undefined) return mailer;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.FORMS_FROM;
  if (!apiKey || !from) return null;
  return ({ to, subject, text }) => sendEmail({ apiKey, from, to, subject, text });
}

/** A key for preview secrets, separate from every other use of the server's signing secret. */
const key = (purpose: string) => createHmac('sha256', getConfig().jwt.secret).update(`loomwork:preview:${purpose}`).digest();
const b64 = (value: string) => Buffer.from(value, 'utf8').toString('base64url');
const sameBytes = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** A reviewer, as guesses are counted by: a keyed hash of the address they come from, never the address */
export const visitorHash = (visitor: string) => createHmac('sha256', key('visitor')).update(visitor).digest('hex').slice(0, 40);

export const hashCode = (linkId: string, email: string, code: string) => createHmac('sha256', key('code')).update(`${linkId}:${email}:${code}`).digest('hex');

/** `v1.<link id>.<email>.<expires, unix seconds>.<mac>`: proof that this address was verified for this link. */
export function signViewerPass(linkId: string, email: string, expiresAt: Date): string {
  const body = `v1.${linkId}.${b64(email)}.${Math.floor(expiresAt.getTime() / 1000)}`;
  return `${body}.${createHmac('sha256', key('pass')).update(body).digest('base64url')}`;
}

/** The verified address a pass carries for this link, or null. */
export function readViewerPass(pass: string | undefined, linkId: string, now: number = Date.now()): string | null {
  if (!pass || pass.length > 600) return null;
  const parts = pass.split('.');
  if (parts.length !== 5 || parts[0] !== 'v1' || parts[1] !== linkId) return null;
  const body = parts.slice(0, 4).join('.');
  const expected = createHmac('sha256', key('pass')).update(body).digest();
  if (!sameBytes(expected, Buffer.from(parts[4]!, 'base64url'))) return null;
  if (!/^\d{1,12}$/.test(parts[3]!) || Number(parts[3]) * 1000 < now) return null;
  return Buffer.from(parts[2]!, 'base64url').toString('utf8');
}

/** Whether this server can send verification codes (so a link for a list of people can be made) */
export const canEmailCodes = (): boolean => currentMailer() !== null;

const trimmed = (url: string) => url.replace(/\/+$/, '');

/**
 * Where preview links open, and what a person sees there (spec 083, step 3):
 * 1. `PREVIEW_BASE_URL`, when the operator set one (their own preview page);
 * 2. else the Admin UI's preview page, `<ADMIN_PUBLIC_URL>/preview`, when the API knows where the Admin UI is
 *    (the setting review emails already use: one for the whole server, never a tenant's or a request's);
 * 3. else the API's own `/preview`, which answers JSON.
 * `opens` is `data` when the address is the API's own, also when `PREVIEW_BASE_URL` says so (deployment
 * templates used to set it to that).
 */
export function previewAddress(env: Record<string, string | undefined> = process.env): { base: string; opens: 'page' | 'data' } {
  const own = env.API_PUBLIC_URL ? `${trimmed(env.API_PUBLIC_URL)}/preview` : `http://localhost:${env.API_PORT || 3000}/preview`;
  if (env.PREVIEW_BASE_URL) {
    const base = trimmed(env.PREVIEW_BASE_URL);
    return { base, opens: base === own ? 'data' : 'page' };
  }
  const admin = adminBaseUrl(env);
  if (admin) return { base: `${trimmed(admin)}/preview`, opens: 'page' };
  return { base: own, opens: 'data' };
}

export function previewBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return previewAddress(env).base;
}

/** Of a field definition, what a page that shows values needs; never help texts, placeholders or rules */
const MODEL_KEYS = ['name', 'key', 'type', 'options', 'reference', 'reference_type', 'page_type', 'collection_key', 'multiple', 'component', 'components', 'format', 'currency'] as const;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function modelFields(value: unknown, depth = 0): PreviewField[] {
  if (!Array.isArray(value) || depth > 6) return [];
  return value.slice(0, 300).flatMap((field): PreviewField[] => {
    if (!isRecord(field) || typeof field.key !== 'string' || typeof field.type !== 'string') return [];
    const out: Record<string, unknown> = {};
    for (const key of MODEL_KEYS) if (field[key] !== undefined) out[key] = field[key];
    if (Array.isArray(field.fields)) out.fields = modelFields(field.fields, depth + 1);
    return [out as PreviewField];
  });
}

/** The content model of a page type or a collection, cut down to what names and formats its values */
export function previewModel(schema: unknown): PreviewModel {
  const source = Array.isArray(schema) ? { fields: schema } : isRecord(schema) ? schema : {};
  const components: PreviewModel['components'] = {};
  if (isRecord(source.components)) {
    for (const [key, component] of Object.entries(source.components).slice(0, 200)) {
      if (!isRecord(component)) continue;
      components[key] = { ...(typeof component.name === 'string' && { name: component.name }), fields: modelFields(component.fields) };
    }
  }
  return { fields: modelFields(source.fields), components };
}

const expired = (link: { expiresAt: Date | null }, now = new Date()) => !!link.expiresAt && link.expiresAt <= now;

export type OpenResult =
  | { ok: true; link: PreviewLink; viewerEmail: string | null }
  | { ok: false; status: 404 | 410 }
  /** Locked for this reviewer, or for everyone */
  | { ok: false; status: 429; retryAfter: number }
  | { ok: false; status: 401; needs: AccessNeed };

export class PreviewService {
  // ---------------------------------------------------------------------------------------------------------
  // Managing links (authenticated)
  // ---------------------------------------------------------------------------------------------------------

  async createPreviewLink(organizationId: string, contentType: ContentType, contentId: string, actor: Actor, input: CreatePreviewLinkInput): Promise<PreviewLinkResponse> {
    const content = await requireContent(organizationId, contentType, contentId);
    if (input.access_type === 'email_allowlist' && !currentMailer()) {
      throw ApiError.badRequest('This server has no email configured (RESEND_API_KEY and FORMS_FROM), so it cannot send verification codes. Use a password-protected public link instead.');
    }
    const live = await prisma.previewLink.count({ where: { organizationId, contentType, contentId: content.id, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
    if (live >= MAX_LINKS_PER_ITEM) throw ApiError.badRequest(`An item can have at most ${MAX_LINKS_PER_ITEM} preview links at a time. Delete some first.`);

    const locale = await this.localeFor(content, input);
    const expiresAt = new Date(Date.now() + (input.expires_in_days ?? DEFAULT_EXPIRES_DAYS) * 24 * 3600_000);
    const link = await prisma.previewLink.create({
      data: {
        organizationId,
        contentType,
        contentId: content.id,
        versionNumber: input.version_number ?? null,
        locale,
        accessType: ACCESS_TO_DB[input.access_type]!,
        allowedEmails: [...new Set(input.allowed_emails ?? [])],
        password: input.password ? await hashPassword(input.password) : null,
        token: randomBytes(32).toString('base64url'),
        expiresAt,
        workflowStageId: input.workflow_stage_id ?? null,
        title: input.title || null,
        message: input.message || null,
        fromName: input.from_name || null,
        createdBy: storedActor(actor),
      },
    });
    return this.format(link, actor);
  }

  /**
   * The language a new link is for, checked against what the item has (spec 083). Version numbers count per
   * language, so a pinned version needs one: the item's only language when it has one, else it must be named.
   * Null: the newest version, in whatever language.
   */
  private async localeFor(content: LocatedContent, input: CreatePreviewLinkInput): Promise<string | null> {
    if (input.locale && !content.locales.includes(input.locale)) throw ApiError.badRequest(`This item has no content in "${input.locale}"`);
    const number = input.version_number;
    if (number === undefined || number === null) return input.locale ?? null;
    const locale = input.locale ?? (content.locales.length === 1 ? content.locales[0]! : undefined);
    if (!locale) {
      throw ApiError.badRequest(content.locales.length ? `Say which language: this item has versions in ${[...content.locales].sort().join(', ')}` : 'This item has no versions yet');
    }
    const where = { versionNumber: number, locale };
    const found =
      content.kind === 'page' ? await prisma.pageVersion.findFirst({ where: { pageId: content.id, ...where }, select: { id: true } })
      : content.kind === 'post' ? await prisma.postVersion.findFirst({ where: { postId: content.id, ...where }, select: { id: true } })
      : await prisma.collectionItemVersion.findFirst({ where: { collectionItemId: content.id, ...where }, select: { id: true } });
    if (!found) throw ApiError.badRequest(`This item has no version ${number} in "${locale}"`);
    return locale;
  }

  async getPreviewLink(organizationId: string, previewId: string, reader?: Actor): Promise<PreviewLinkDetailResponse> {
    const link = await prisma.previewLink.findFirst({ where: { id: previewId, organizationId }, include: { views: { orderBy: { viewedAt: 'desc' }, take: 200 } } });
    if (!link) throw ApiError.notFound('Preview link');
    const hidden = !!reader && !actorHasRole(reader, 'EDITOR');
    const responses = await this.responsesOf([link.id]);
    return { ...this.format(link, reader, responses.get(link.id)), reviewers_hidden: hidden, views: link.views.map((v) => this.formatView(v, hidden)) };
  }

  /** How many responses each link has, by verdict */
  private async responsesOf(linkIds: string[]): Promise<Map<string, ResponseCounts>> {
    const out = new Map<string, ResponseCounts>();
    if (linkIds.length === 0) return out;
    const rows = await prisma.previewView.groupBy({ by: ['previewLinkId', 'feedback'], where: { previewLinkId: { in: linkIds }, feedback: { not: null } }, _count: { _all: true } });
    for (const row of rows) {
      const counts = out.get(row.previewLinkId) ?? { approved: 0, changes_requested: 0, neutral: 0 };
      if (row.feedback) counts[row.feedback.toLowerCase() as keyof ResponseCounts] = row._count._all;
      out.set(row.previewLinkId, counts);
    }
    return out;
  }

  async listPreviewLinks(organizationId: string, contentType: ContentType, contentId: string, options: { includeExpired?: boolean; reader?: Actor } = {}): Promise<PreviewLinkResponse[]> {
    const content = await requireContent(organizationId, contentType, contentId);
    const links = await prisma.previewLink.findMany({
      where: { organizationId, contentType, contentId: content.id, ...(!options.includeExpired && { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const responses = await this.responsesOf(links.map((l) => l.id));
    return links.map((l) => this.format(l, options.reader, responses.get(l.id)));
  }

  async deletePreviewLink(organizationId: string, previewId: string): Promise<void> {
    const { count } = await prisma.previewLink.deleteMany({ where: { id: previewId, organizationId } });
    if (count === 0) throw ApiError.notFound('Preview link');
    await prisma.previewVerificationCode.deleteMany({ where: { previewLinkId: previewId } });
  }

  /** The live team link with this address in this environment, or 404/410 (the same 404 whatever is wrong) */
  private async teamLink(organizationId: string, token: string): Promise<PreviewLink> {
    const link = token.length >= 20 && token.length <= 100 ? await prisma.previewLink.findUnique({ where: { token } }) : null;
    if (!link || link.organizationId !== organizationId || link.accessType !== 'LOGIN_REQUIRED') throw ApiError.notFound('Preview link');
    if (expired(link)) throw new ApiError({ status: 410, code: 'PREVIEW_EXPIRED', message: 'This preview link has expired' });
    return link;
  }

  /**
   * A team link, opened with its address by a signed-in member of its environment (spec 083): what the Admin
   * UI's preview page calls once it has checked the person's session and membership. Recorded as their view.
   */
  async openForMember(organizationId: string, token: string, actor: Actor): Promise<{ linkId: string; content: PreviewContentResponse }> {
    const link = await this.teamLink(organizationId, token);
    const content = await this.content(link);
    await this.recordView(link, actor.type === 'admin_user' ? (actor.email ?? null) : null, actor);
    return { linkId: link.id, content };
  }

  /** A member's verdict on a team link: one per person and link (the latest) */
  async memberFeedback(organizationId: string, token: string, actor: Actor, input: SubmitFeedbackInput): Promise<string> {
    const link = await this.teamLink(organizationId, token);
    await requireContent(link.organizationId, link.contentType, link.contentId);
    await this.submitFeedback(link, actor.type === 'admin_user' ? (actor.email ?? null) : null, { feedback: input.feedback, comment: input.comment });
    return link.id;
  }

  /**
   * Which environment a live team link belongs to (its Admin UI id), for the Admin UI alone: it has to know
   * where to check the signed-in person's membership before anything is shown. Null for every other link.
   */
  async environmentOfTeamLink(token: string): Promise<string | null> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const link = await prisma.previewLink.findUnique({ where: { token }, select: { organizationId: true, accessType: true, expiresAt: true, contentType: true, contentId: true } });
    if (!link || link.accessType !== 'LOGIN_REQUIRED' || expired(link)) return null;
    if (!(await locateContent(link.organizationId, link.contentType, link.contentId))) return null;
    return (await prisma.organization.findUnique({ where: { id: link.organizationId }, select: { externalId: true } }))?.externalId ?? null;
  }

  /** The content behind a link, for a signed-in person in the link's environment (Editors and above: it asks for no password). */
  async contentForMember(organizationId: string, previewId: string, actor: Actor): Promise<PreviewContentResponse> {
    const link = await prisma.previewLink.findFirst({ where: { id: previewId, organizationId } });
    if (!link) throw ApiError.notFound('Preview link');
    if (expired(link)) throw new ApiError({ status: 410, code: 'PREVIEW_EXPIRED', message: 'This preview link has expired' });
    const content = await this.content(link);
    await this.recordView(link, actor.type === 'admin_user' ? actor.email : null, actor);
    return content;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Opening a link (public)
  // ---------------------------------------------------------------------------------------------------------

  /** The organization a live link belongs to, so what reviewers do is recorded in that environment's audit log. */
  async organizationOf(token: string): Promise<string | undefined> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return undefined;
    return (await prisma.previewLink.findUnique({ where: { token }, select: { organizationId: true } }))?.organizationId;
  }

  /** Whether this viewer may see the link's content, and what they still have to show if not. */
  async open(token: string, proof: ViewerProof, visitor = 'unknown'): Promise<OpenResult> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return { ok: false, status: 404 };
    const link = await prisma.previewLink.findUnique({ where: { token } });
    if (!link) return { ok: false, status: 404 };
    if (expired(link)) return { ok: false, status: 410 };
    // Spec 083: the links of an item in the trash stop answering with it (and answer again if it is restored)
    if (!(await locateContent(link.organizationId, link.contentType, link.contentId))) return { ok: false, status: 404 };

    if (link.accessType === 'LOGIN_REQUIRED') return { ok: false, status: 401, needs: 'login' };
    if (link.password) {
      // Locked for everyone (wrong passwords from many addresses): nothing is said or tried until it ends
      const lockedFor = link.passwordLockedUntil ? link.passwordLockedUntil.getTime() - Date.now() : 0;
      if (lockedFor > 0) return { ok: false, status: 429, retryAfter: Math.ceil(lockedFor / 1000) };
      if (!proof.password) return { ok: false, status: 401, needs: 'password' };
      const checked = await this.checkPassword(link, proof.password, visitor);
      if (checked !== 'right') return checked === 'wrong' ? { ok: false, status: 401, needs: 'password' } : { ok: false, status: 429, retryAfter: checked.retryAfter };
    }
    if (link.accessType === 'EMAIL_ALLOWLIST') {
      const email = readViewerPass(proof.pass, link.id);
      // The list may have changed since the pass was issued
      if (!email || !link.allowedEmails.includes(email)) return { ok: false, status: 401, needs: 'email_verification' };
      return { ok: true, link, viewerEmail: email };
    }
    return { ok: true, link, viewerEmail: null };
  }

  /**
   * One guess by this reviewer at this link, taken before anything is compared: a conditional increment, so
   * guesses sent at once cannot share a turn. Refused (with how long is left) when the reviewer is locked or has
   * used their turns. `kind`: wrong passwords and wrong codes are counted apart.
   */
  private async takeGuess(linkId: string, visitor: string, kind: 'password' | 'code'): Promise<{ ok: true; id: string } | { ok: false; retryAfter: number }> {
    const where = { previewLinkId_visitor_kind: { previewLinkId: linkId, visitor: visitorHash(visitor), kind } };
    const row = await prisma.previewGuess.upsert({ where, create: { previewLinkId: linkId, visitor: visitorHash(visitor), kind }, update: {} }).catch(() => prisma.previewGuess.findUniqueOrThrow({ where }));
    const now = new Date();
    const { count } = await prisma.previewGuess.updateMany({
      where: { id: row.id, failures: { lt: PASSWORD_FAILURES }, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
      data: { failures: { increment: 1 } },
    });
    if (count === 1) return { ok: true, id: row.id };
    const current = await prisma.previewGuess.findUnique({ where: { id: row.id }, select: { lockedUntil: true } });
    let until = current?.lockedUntil && current.lockedUntil > now ? current.lockedUntil : null;
    // Out of turns and not locked yet (the guess that should have locked it is still being compared): lock now
    if (!until) until = await this.lockGuess(row.id);
    return { ok: false, retryAfter: Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000)) };
  }

  private async lockGuess(id: string): Promise<Date> {
    const until = new Date(Date.now() + PASSWORD_LOCK_MINUTES * 60_000);
    await prisma.previewGuess.update({ where: { id }, data: { failures: 0, lockedUntil: until } });
    // Old counts of this link go when a lock is made: the table does not grow with every address that ever guessed
    await prisma.previewGuess.deleteMany({ where: { updatedAt: { lt: new Date(Date.now() - 24 * 3600_000) }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: new Date() } }] } });
    return until;
  }

  /** A wrong guess stays counted; the tenth locks the reviewer. A right one clears their count. */
  private async settleGuess(id: string, right: boolean): Promise<void> {
    if (right) {
      await prisma.previewGuess.updateMany({ where: { id }, data: { failures: 0 } });
      return;
    }
    const row = await prisma.previewGuess.findUnique({ where: { id }, select: { failures: true, lockedUntil: true } });
    if (row && row.failures >= PASSWORD_FAILURES && !(row.lockedUntil && row.lockedUntil > new Date())) await this.lockGuess(id);
  }

  /**
   * Whether the password is right. Two counts stand before the comparison (spec 083): the reviewer's own (ten
   * wrong in a row lock that reviewer for a quarter of an hour, and nobody else), and the link's (a hundred
   * wrong from everyone together lock the link, which is what stops guessing from many addresses).
   */
  private async checkPassword(link: PreviewLink, password: string, visitor: string): Promise<'right' | 'wrong' | { retryAfter: number }> {
    const turn = await this.takeGuess(link.id, visitor, 'password');
    if (!turn.ok) return { retryAfter: turn.retryAfter };
    const taken = await prisma.previewLink.updateMany({
      where: { id: link.id, passwordFailures: { lt: LINK_PASSWORD_FAILURES }, OR: [{ passwordLockedUntil: null }, { passwordLockedUntil: { lte: new Date() } }] },
      data: { passwordFailures: { increment: 1 } },
    });
    const lockLink = () => prisma.previewLink.update({ where: { id: link.id }, data: { passwordFailures: 0, passwordLockedUntil: new Date(Date.now() + PASSWORD_LOCK_MINUTES * 60_000) } });
    if (taken.count === 0) {
      await prisma.previewGuess.updateMany({ where: { id: turn.id, failures: { gt: 0 } }, data: { failures: { decrement: 1 } } });
      const now = await prisma.previewLink.findUnique({ where: { id: link.id }, select: { passwordLockedUntil: true } });
      if (!(now?.passwordLockedUntil && now.passwordLockedUntil > new Date())) await lockLink();
      return { retryAfter: PASSWORD_LOCK_MINUTES * 60 };
    }
    const right = await verifyPassword(password.slice(0, 200), link.password!).catch(() => false);
    await this.settleGuess(turn.id, right);
    if (right) {
      // The link's count is of wrong passwords: this one is taken back
      await prisma.previewLink.updateMany({ where: { id: link.id, passwordFailures: { gt: 0 } }, data: { passwordFailures: { decrement: 1 } } });
      return 'right';
    }
    const { passwordFailures } = await prisma.previewLink.findUniqueOrThrow({ where: { id: link.id }, select: { passwordFailures: true } });
    if (passwordFailures >= LINK_PASSWORD_FAILURES) await lockLink();
    return 'wrong';
  }

  /** Whether a link's code routes answer at all: a live link of an item that is not in the trash */
  async answers(token: string): Promise<boolean> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return false;
    const link = await prisma.previewLink.findUnique({ where: { token }, select: { organizationId: true, contentType: true, contentId: true } });
    return !!link && !!(await locateContent(link.organizationId, link.contentType, link.contentId));
  }

  /** Mail that is still being handed over (the answer to verify-email does not wait for it); for tests */
  private pending = new Set<Promise<unknown>>();
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }
  /** Do this after the answer has gone: the answer then takes the same time whatever there is to do */
  afterAnswer(work: () => Promise<unknown>): void {
    const run = work().catch(() => undefined);
    this.pending.add(run);
    void run.finally(() => this.pending.delete(run));
  }

  async view(link: PreviewLink, viewerEmail: string | null): Promise<PreviewContentResponse> {
    const content = await this.content(link);
    await this.recordView(link, viewerEmail, null);
    return content;
  }

  /**
   * Send a verification code, if the address is on the link's list. The answer is the same either way, and does
   * not wait for this (see the route), so neither the answer nor its timing says whether an address is listed.
   * Bounds (spec 083): three codes per reviewer, address and link in ten minutes; ten a day per address and a
   * hundred a day per link, whoever asks. A new code ends that reviewer's earlier ones, not anybody else's.
   */
  async sendVerificationCode(token: string, email: string, log: { error: (...args: unknown[]) => void } = console, visitor = 'unknown'): Promise<void> {
    const link = await prisma.previewLink.findUnique({ where: { token } });
    if (!link || expired(link) || link.accessType !== 'EMAIL_ALLOWLIST' || !link.allowedEmails.includes(email)) return;
    const send = currentMailer();
    if (!send) return;
    const who = visitorHash(visitor);

    const since = new Date(Date.now() - CODE_MINUTES * 60_000);
    const day = new Date(Date.now() - 24 * 3600_000);
    const recent = await prisma.previewVerificationCode.count({ where: { previewLinkId: link.id, email, visitor: who, createdAt: { gt: since } } });
    if (recent >= CODES_PER_WINDOW) return;
    if ((await prisma.previewVerificationCode.count({ where: { previewLinkId: link.id, email, createdAt: { gt: day } } })) >= CODES_PER_ADDRESS_PER_DAY) return;
    if ((await prisma.previewVerificationCode.count({ where: { previewLinkId: link.id, createdAt: { gt: day } } })) >= CODES_PER_LINK_PER_DAY) return;
    if (await this.tooManyWrongCodes(link.id, email, who)) return;

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    // Only this reviewer's newest code counts
    await prisma.previewVerificationCode.updateMany({ where: { previewLinkId: link.id, email, visitor: who, usedAt: null }, data: { expiresAt: new Date(0) } });
    await prisma.previewVerificationCode.create({
      data: { previewLinkId: link.id, email, visitor: who, codeHash: hashCode(link.id, email, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) },
    });
    // The code is in the body only (subjects show on lock screens and in provider dashboards)
    await send({
      to: email,
      subject: `Your code to open “${link.title ?? 'a preview'}”`,
      text: [
        'Someone shared a preview of a draft with you, and asked that only invited people can open it.',
        `Type this code on the page where you entered your email address:\n\n${code}`,
        `It works once, for ${CODE_MINUTES} minutes.`,
        'If you did not ask for this code, ignore this email: nothing opens without it.',
      ].join('\n\n'),
    }).catch(() => {
      // Never the code, the address, or what the mail provider said (it can quote the address)
      log.error({ previewLinkId: link.id }, 'Could not send a preview verification code');
    });
  }

  /** A reviewer who keeps entering wrong codes for an address is stopped for the day, however many codes they ask for. */
  private async tooManyWrongCodes(linkId: string, email: string, visitor: string): Promise<boolean> {
    const day = new Date(Date.now() - 24 * 3600_000);
    const wrong = await prisma.previewVerificationCode.aggregate({ where: { previewLinkId: linkId, email, visitor, usedAt: null, createdAt: { gt: day } }, _sum: { attempts: true } });
    return (wrong._sum.attempts ?? 0) >= CODE_FAILURES_PER_DAY;
  }

  /**
   * Check a code. On success, a viewer pass for this link and address; null when it did not work, whatever the
   * reason; `{ retryAfter }` when this reviewer has entered ten wrong codes in a row.
   *
   * Tries are counted against whoever makes them (spec 083): a wrong code uses up a try of the reviewer's own
   * code (five each) and of the reviewer (ten in a row lock them out for a quarter of an hour). Somebody else's
   * wrong codes use up nothing of a reviewer's.
   */
  async verifyCode(token: string, email: string, code: string, visitor = 'unknown'): Promise<{ pass: string; expires_at: string } | { retryAfter: number } | null> {
    const link = await prisma.previewLink.findUnique({ where: { token } });
    if (!link || expired(link) || link.accessType !== 'EMAIL_ALLOWLIST' || !link.allowedEmails.includes(email)) return null;
    const who = visitorHash(visitor);
    const turn = await this.takeGuess(link.id, visitor, 'code');
    if (!turn.ok) return { retryAfter: turn.retryAfter };

    const live = await prisma.previewVerificationCode.findMany({
      where: { previewLinkId: link.id, email, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const own = live.find((row) => row.visitor === who);
    let usable = live.filter((row) => row.attempts < CODE_ATTEMPTS);
    if (own) {
      const spent = (await this.tooManyWrongCodes(link.id, email, who)) ? 0 : (await prisma.previewVerificationCode.updateMany({ where: { id: own.id, usedAt: null, attempts: { lt: CODE_ATTEMPTS } }, data: { attempts: { increment: 1 } } })).count;
      // Out of tries on their own code: it no longer opens anything for them
      if (spent === 0) usable = usable.filter((row) => row.id !== own.id);
    }
    const given = Buffer.from(hashCode(link.id, email, code), 'hex');
    const match = usable.find((row) => sameBytes(Buffer.from(row.codeHash, 'hex'), given));
    const used = match ? await prisma.previewVerificationCode.updateMany({ where: { id: match.id, usedAt: null }, data: { usedAt: new Date() } }) : { count: 0 };
    await this.settleGuess(turn.id, used.count === 1);
    if (used.count === 0) return null;

    const until = new Date(Math.min(Date.now() + PASS_HOURS * 3600_000, link.expiresAt?.getTime() ?? Infinity));
    return { pass: signViewerPass(link.id, email, until), expires_at: until.toISOString() };
  }

  /**
   * A reviewer's verdict; answers the id of the response. A verified address, or a team member, has one verdict
   * per link (the latest). An anonymous reviewer's are separate, unless they send the id of their own earlier
   * response (their browser keeps it), which is then replaced. A name they give is kept as they typed it: it is
   * not checked, and is shown as such.
   */
  async submitFeedback(link: PreviewLink, viewerEmail: string | null, input: SubmitFeedbackInput): Promise<string> {
    const data = { feedback: FEEDBACK_TO_DB[input.feedback]!, feedbackComment: input.comment || null };
    if (viewerEmail) {
      const existing = await prisma.previewView.findFirst({ where: { previewLinkId: link.id, viewerEmail }, orderBy: { viewedAt: 'desc' } });
      if (existing) {
        await prisma.previewView.update({ where: { id: existing.id }, data });
        return existing.id;
      }
    } else if (input.response_id) {
      // Only an anonymous response of this very link: an id from anywhere else replaces nothing
      const changed = await prisma.previewView.updateMany({
        where: { id: input.response_id, previewLinkId: link.id, viewerEmail: null, viewer: { equals: Prisma.DbNull }, feedback: { not: null } },
        data: { ...data, viewerName: input.name || null },
      });
      if (changed.count === 1) return input.response_id;
    }
    const given = await prisma.previewView.count({ where: { previewLinkId: link.id, feedback: { not: null } } });
    if (given >= MAX_FEEDBACK_PER_LINK) throw ApiError.badRequest('This preview has received as much feedback as it can hold');
    const made = await prisma.previewView.create({ data: { previewLinkId: link.id, viewerEmail, ...data, ...(!viewerEmail && input.name && { viewerName: input.name }) } });
    return made.id;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------------------------------------

  private async recordView(link: PreviewLink, viewerEmail: string | null, viewer: Actor | null): Promise<void> {
    const count = prisma.previewLink.update({ where: { id: link.id }, data: { viewCount: { increment: 1 }, lastViewedAt: new Date() } });
    // A public link can be opened any number of times: past a point only the count is kept
    if (link.viewCount >= MAX_VIEW_ROWS) {
      await count;
      return;
    }
    await prisma.$transaction([
      prisma.previewView.create({ data: { previewLinkId: link.id, viewerEmail, ...(viewer && { viewer: storedActor(viewer) }) } }),
      count,
    ]);
  }

  /** The version a link shows, always inside the link's organization. 404 when the item or version is gone. */
  private async content(link: PreviewLink): Promise<PreviewContentResponse> {
    const item = await requireContent(link.organizationId, link.contentType, link.contentId);
    const where = { ...(link.versionNumber && { versionNumber: link.versionNumber }), ...(link.locale && { locale: link.locale }) };
    const orderBy = [{ createdAt: 'desc' as const }, { versionNumber: 'desc' as const }];
    const preview = { title: link.title, message: link.message, from: link.fromName, expires_at: link.expiresAt?.toISOString() ?? null, pinned: link.versionNumber !== null };
    const base = { content_type: contentTypeName(link.contentType), content_id: item.id, status: item.status, preview };

    if (item.kind === 'page') {
      const v = await prisma.pageVersion.findFirst({ where: { pageId: item.id, ...where }, orderBy });
      if (!v) throw ApiError.notFound('Content');
      const type = await prisma.page.findUnique({ where: { id: item.id }, select: { pageType: { select: { schema: true } } } });
      return { ...base, model: previewModel(type?.pageType?.schema), version_number: v.versionNumber, locale: v.locale, title: v.title, slug: item.slug, fields: (v.fields ?? {}) as Record<string, unknown>, last_modified: v.createdAt.toISOString() };
    }
    if (item.kind === 'post') {
      const v = await prisma.postVersion.findFirst({ where: { postId: item.id, ...where }, orderBy });
      if (!v) throw ApiError.notFound('Content');
      return {
        ...base, model: null, version_number: v.versionNumber, locale: v.locale, title: v.title, slug: item.slug, last_modified: v.createdAt.toISOString(),
        fields: { title: v.title, body: v.body, summary: v.summary, featured_image: v.featuredImage, featured_image_alt: v.featuredImageAlt, seo_title: v.seoTitle, meta_description: v.seoDescription },
      };
    }
    const v = await prisma.collectionItemVersion.findFirst({ where: { collectionItemId: item.id, ...where }, orderBy });
    if (!v) throw ApiError.notFound('Content');
    const collection = await prisma.collectionItem.findUnique({ where: { id: item.id }, select: { collection: { select: { schema: true } } } });
    // The title the version itself has (a pinned version keeps the title it had), else the item's
    const own = (v.fields ?? {}) as Record<string, unknown>;
    const title = [own.title, own.name].find((t): t is string => typeof t === 'string' && t.trim().length > 0) ?? item.title;
    return { ...base, model: previewModel(collection?.collection.schema), version_number: v.versionNumber, locale: v.locale, title, slug: null, fields: (v.fields ?? {}) as Record<string, unknown>, last_modified: v.createdAt.toISOString() };
  }

  /** `reader`: who the answer is for. The address goes to Editors and above (and to a key, which is Admin). */
  private format(link: PreviewLink, reader?: Actor, responses?: ResponseCounts): PreviewLinkResponse {
    const address = previewAddress();
    const withheld = !!reader && !actorHasRole(reader, 'EDITOR');
    return {
      id: link.id,
      preview_url: withheld ? null : `${address.base}/${link.token}`,
      address_withheld: withheld,
      opens: address.opens,
      content: { type: contentTypeName(link.contentType), id: link.contentId },
      access_type: link.accessType.toLowerCase(),
      // Who the reviewers are is for Editors and above (spec 083): a Viewer gets the number
      allowed_emails: withheld ? [] : link.allowedEmails,
      people_count: link.allowedEmails.length,
      from_name: link.fromName,
      responses: responses ?? { approved: 0, changes_requested: 0, neutral: 0 },
      password_protected: !!link.password,
      expires_at: link.expiresAt?.toISOString() ?? null,
      expired: expired(link),
      version_number: link.versionNumber,
      locale: link.locale,
      workflow_stage_id: link.workflowStageId,
      title: link.title,
      message: link.message,
      view_count: link.viewCount,
      last_viewed_at: link.lastViewedAt?.toISOString() ?? null,
      created_at: link.createdAt.toISOString(),
      created_by: actorView(link.createdBy),
    };
  }

  /** `hidden`: for a reader below Editor, who viewed and what they wrote are left out; when and the verdict stay */
  private formatView(view: PreviewView, hidden = false): PreviewLinkDetailResponse['views'][number] {
    return {
      viewer_email: hidden ? null : view.viewerEmail,
      viewer_name: hidden ? null : view.viewerName,
      ...(view.viewer && !hidden ? { viewer: actorView(view.viewer) } : {}),
      viewed_at: view.viewedAt.toISOString(),
      feedback: view.feedback ? view.feedback.toLowerCase() : null,
      feedback_comment: hidden ? null : view.feedbackComment,
    };
  }
}

export const previewService = new PreviewService();
