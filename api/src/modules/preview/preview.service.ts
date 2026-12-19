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
import type { ContentType, PreviewAccessType, PreviewFeedback, PreviewLink, PreviewView } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/index.js';
import { getConfig } from '../../config/index.js';
import { hashPassword, verifyPassword } from '../../shared/auth/password.js';
import { actorView, storedActor, type Actor } from '../../shared/actor/index.js';
import { contentTypeName, requireContent } from '../content/by-id.js';
import { sendEmail } from '../forms/resend.js';
import {
  DEFAULT_EXPIRES_DAYS,
  MAX_FEEDBACK_PER_LINK,
  MAX_LINKS_PER_ITEM,
  type AccessNeed,
  type CreatePreviewLinkInput,
  type PreviewContentResponse,
  type PreviewLinkDetailResponse,
  type PreviewLinkResponse,
  type SubmitFeedbackInput,
  type ViewerProof,
} from './preview.types.js';

export const CODE_MINUTES = 10;
export const CODE_ATTEMPTS = 5;
/** Codes one address can be sent for one link in ten minutes */
export const CODES_PER_WINDOW = 3;
const PASS_HOURS = 24;
/** Wrong passwords in a row before a link locks, and for how long */
export const PASSWORD_FAILURES = 10;
const PASSWORD_LOCK_MINUTES = 15;
/** Wrong codes one address may enter for one link in a day, across every code it asks for */
export const CODE_FAILURES_PER_DAY = 15;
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

export function previewBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const base = env.PREVIEW_BASE_URL || (env.API_PUBLIC_URL ? `${env.API_PUBLIC_URL.replace(/\/+$/, '')}/preview` : `http://localhost:${env.API_PORT || 3000}/preview`);
  return base.replace(/\/+$/, '');
}

const expired = (link: { expiresAt: Date | null }, now = new Date()) => !!link.expiresAt && link.expiresAt <= now;

export type OpenResult =
  | { ok: true; link: PreviewLink; viewerEmail: string | null }
  | { ok: false; status: 404 | 410 }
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

    const expiresAt = new Date(Date.now() + (input.expires_in_days ?? DEFAULT_EXPIRES_DAYS) * 24 * 3600_000);
    const link = await prisma.previewLink.create({
      data: {
        organizationId,
        contentType,
        contentId: content.id,
        versionNumber: input.version_number ?? null,
        locale: input.locale ?? null,
        accessType: ACCESS_TO_DB[input.access_type]!,
        allowedEmails: [...new Set(input.allowed_emails ?? [])],
        password: input.password ? await hashPassword(input.password) : null,
        token: randomBytes(32).toString('base64url'),
        expiresAt,
        workflowStageId: input.workflow_stage_id ?? null,
        title: input.title || null,
        message: input.message || null,
        createdBy: storedActor(actor),
      },
    });
    return this.format(link);
  }

  async getPreviewLink(organizationId: string, previewId: string): Promise<PreviewLinkDetailResponse> {
    const link = await prisma.previewLink.findFirst({ where: { id: previewId, organizationId }, include: { views: { orderBy: { viewedAt: 'desc' }, take: 200 } } });
    if (!link) throw ApiError.notFound('Preview link');
    return { ...this.format(link), views: link.views.map((v) => this.formatView(v)) };
  }

  async listPreviewLinks(organizationId: string, contentType: ContentType, contentId: string, options: { includeExpired?: boolean } = {}): Promise<PreviewLinkResponse[]> {
    const content = await requireContent(organizationId, contentType, contentId);
    const links = await prisma.previewLink.findMany({
      where: { organizationId, contentType, contentId: content.id, ...(!options.includeExpired && { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return links.map((l) => this.format(l));
  }

  async deletePreviewLink(organizationId: string, previewId: string): Promise<void> {
    const { count } = await prisma.previewLink.deleteMany({ where: { id: previewId, organizationId } });
    if (count === 0) throw ApiError.notFound('Preview link');
    await prisma.previewVerificationCode.deleteMany({ where: { previewLinkId: previewId } });
  }

  /** The content behind a link, for a signed-in person in the link's environment (how `login_required` links open). */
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
  async open(token: string, proof: ViewerProof): Promise<OpenResult> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return { ok: false, status: 404 };
    const link = await prisma.previewLink.findUnique({ where: { token } });
    if (!link) return { ok: false, status: 404 };
    if (expired(link)) return { ok: false, status: 410 };

    if (link.accessType === 'LOGIN_REQUIRED') return { ok: false, status: 401, needs: 'login' };
    if (link.password) {
      // Guesses are counted on the link itself, so they are limited whatever address they come from and
      // whether or not the address limiter is reachable
      const lockedFor = link.passwordLockedUntil ? link.passwordLockedUntil.getTime() - Date.now() : 0;
      if (lockedFor > 0) return { ok: false, status: 429, retryAfter: Math.ceil(lockedFor / 1000) };
      if (!proof.password) return { ok: false, status: 401, needs: 'password' };
      if (!(await verifyPassword(proof.password.slice(0, 200), link.password).catch(() => false))) {
        const { passwordFailures } = await prisma.previewLink.update({ where: { id: link.id }, data: { passwordFailures: { increment: 1 } }, select: { passwordFailures: true } });
        if (passwordFailures >= PASSWORD_FAILURES) {
          await prisma.previewLink.update({ where: { id: link.id }, data: { passwordFailures: 0, passwordLockedUntil: new Date(Date.now() + PASSWORD_LOCK_MINUTES * 60_000) } });
        }
        return { ok: false, status: 401, needs: 'password' };
      }
      if (link.passwordFailures > 0) await prisma.previewLink.update({ where: { id: link.id }, data: { passwordFailures: 0 } });
    }
    if (link.accessType === 'EMAIL_ALLOWLIST') {
      const email = readViewerPass(proof.pass, link.id);
      // The list may have changed since the pass was issued
      if (!email || !link.allowedEmails.includes(email)) return { ok: false, status: 401, needs: 'email_verification' };
      return { ok: true, link, viewerEmail: email };
    }
    return { ok: true, link, viewerEmail: null };
  }

  async view(link: PreviewLink, viewerEmail: string | null): Promise<PreviewContentResponse> {
    const content = await this.content(link);
    await this.recordView(link, viewerEmail, null);
    return content;
  }

  /**
   * Send a verification code, if the address is on the link's list. The answer is the same either way, so the
   * list cannot be probed. At most three codes per address and link in ten minutes.
   */
  async sendVerificationCode(token: string, email: string, log: { error: (...args: unknown[]) => void } = console): Promise<void> {
    const link = await prisma.previewLink.findUnique({ where: { token } });
    if (!link || expired(link) || link.accessType !== 'EMAIL_ALLOWLIST' || !link.allowedEmails.includes(email)) return;
    const send = currentMailer();
    if (!send) return;

    const since = new Date(Date.now() - CODE_MINUTES * 60_000);
    const recent = await prisma.previewVerificationCode.count({ where: { previewLinkId: link.id, email, createdAt: { gt: since } } });
    if (recent >= CODES_PER_WINDOW) return;
    if (await this.tooManyWrongCodes(link.id, email)) return;

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    // Only the newest code counts
    await prisma.previewVerificationCode.updateMany({ where: { previewLinkId: link.id, email, usedAt: null }, data: { expiresAt: new Date(0) } });
    await prisma.previewVerificationCode.create({
      data: { previewLinkId: link.id, email, codeHash: hashCode(link.id, email, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) },
    });
    // Not awaited: the answer takes the same time whether or not there was anything to send. The code is in the
    // body only (subjects show on lock screens and in provider dashboards).
    void send({
      to: email,
      subject: `Your code for "${link.title ?? 'a content preview'}"`,
      text: `Use this code to open the preview you were sent:\n\n${code}\n\nIt works once, for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this message.`,
    }).catch(() => {
      // Never the code, the address, or what the mail provider said (it can quote the address)
      log.error({ previewLinkId: link.id }, 'Could not send a preview verification code');
    });
  }

  /** An address that keeps entering wrong codes for a link is stopped for the day, however many codes it asks for. */
  private async tooManyWrongCodes(linkId: string, email: string): Promise<boolean> {
    const day = new Date(Date.now() - 24 * 3600_000);
    const wrong = await prisma.previewVerificationCode.aggregate({ where: { previewLinkId: linkId, email, usedAt: null, createdAt: { gt: day } }, _sum: { attempts: true } });
    return (wrong._sum.attempts ?? 0) >= CODE_FAILURES_PER_DAY;
  }

  /** Check a code. On success, a viewer pass for this link and address; otherwise null, whatever the reason. */
  async verifyCode(token: string, email: string, code: string): Promise<{ pass: string; expires_at: string } | null> {
    const link = await prisma.previewLink.findUnique({ where: { token } });
    if (!link || expired(link) || link.accessType !== 'EMAIL_ALLOWLIST' || !link.allowedEmails.includes(email)) return null;

    const row = await prisma.previewVerificationCode.findFirst({
      where: { previewLinkId: link.id, email, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!row) return null;
    if (await this.tooManyWrongCodes(link.id, email)) return null;
    // Count the attempt first, atomically: guesses made in parallel cannot share one attempt
    const { count } = await prisma.previewVerificationCode.updateMany({ where: { id: row.id, usedAt: null, attempts: { lt: CODE_ATTEMPTS } }, data: { attempts: { increment: 1 } } });
    if (count === 0) return null;
    if (!sameBytes(Buffer.from(row.codeHash, 'hex'), Buffer.from(hashCode(link.id, email, code), 'hex'))) return null;
    const used = await prisma.previewVerificationCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count === 0) return null;

    const until = new Date(Math.min(Date.now() + PASS_HOURS * 3600_000, link.expiresAt?.getTime() ?? Infinity));
    return { pass: signViewerPass(link.id, email, until), expires_at: until.toISOString() };
  }

  /** A reviewer's verdict. A verified address has one verdict per link (the latest); anonymous ones are separate. */
  async submitFeedback(link: PreviewLink, viewerEmail: string | null, input: SubmitFeedbackInput): Promise<void> {
    const data = { feedback: FEEDBACK_TO_DB[input.feedback]!, feedbackComment: input.comment || null };
    if (viewerEmail) {
      const existing = await prisma.previewView.findFirst({ where: { previewLinkId: link.id, viewerEmail }, orderBy: { viewedAt: 'desc' } });
      if (existing) {
        await prisma.previewView.update({ where: { id: existing.id }, data });
        return;
      }
    }
    const given = await prisma.previewView.count({ where: { previewLinkId: link.id, feedback: { not: null } } });
    if (given >= MAX_FEEDBACK_PER_LINK) throw ApiError.badRequest('This preview has received as much feedback as it can hold');
    await prisma.previewView.create({ data: { previewLinkId: link.id, viewerEmail, ...data } });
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
    const preview = { title: link.title, message: link.message, expires_at: link.expiresAt?.toISOString() ?? null };
    const base = { content_type: contentTypeName(link.contentType), content_id: item.id, status: item.status, preview };

    if (item.kind === 'page') {
      const v = await prisma.pageVersion.findFirst({ where: { pageId: item.id, ...where }, orderBy });
      if (!v) throw ApiError.notFound('Content');
      return { ...base, version_number: v.versionNumber, locale: v.locale, title: v.title, slug: item.slug, fields: (v.fields ?? {}) as Record<string, unknown>, last_modified: v.createdAt.toISOString() };
    }
    if (item.kind === 'post') {
      const v = await prisma.postVersion.findFirst({ where: { postId: item.id, ...where }, orderBy });
      if (!v) throw ApiError.notFound('Content');
      return {
        ...base, version_number: v.versionNumber, locale: v.locale, title: v.title, slug: item.slug, last_modified: v.createdAt.toISOString(),
        fields: { title: v.title, body: v.body, summary: v.summary, featured_image: v.featuredImage, featured_image_alt: v.featuredImageAlt, seo_title: v.seoTitle, meta_description: v.seoDescription },
      };
    }
    const v = await prisma.collectionItemVersion.findFirst({ where: { collectionItemId: item.id, ...where }, orderBy });
    if (!v) throw ApiError.notFound('Content');
    return { ...base, version_number: v.versionNumber, locale: v.locale, title: item.title, slug: null, fields: (v.fields ?? {}) as Record<string, unknown>, last_modified: v.createdAt.toISOString() };
  }

  private format(link: PreviewLink): PreviewLinkResponse {
    return {
      id: link.id,
      preview_url: `${previewBaseUrl()}/${link.token}`,
      content: { type: contentTypeName(link.contentType), id: link.contentId },
      access_type: link.accessType.toLowerCase(),
      allowed_emails: link.allowedEmails,
      password_protected: !!link.password,
      expires_at: link.expiresAt?.toISOString() ?? null,
      expired: expired(link),
      version_number: link.versionNumber,
      workflow_stage_id: link.workflowStageId,
      title: link.title,
      message: link.message,
      view_count: link.viewCount,
      last_viewed_at: link.lastViewedAt?.toISOString() ?? null,
      created_at: link.createdAt.toISOString(),
      created_by: actorView(link.createdBy),
    };
  }

  private formatView(view: PreviewView): PreviewLinkDetailResponse['views'][number] {
    return {
      viewer_email: view.viewerEmail,
      ...(view.viewer ? { viewer: actorView(view.viewer) } : {}),
      viewed_at: view.viewedAt.toISOString(),
      feedback: view.feedback ? view.feedback.toLowerCase() : null,
      feedback_comment: view.feedbackComment,
    };
  }
}

export const previewService = new PreviewService();
