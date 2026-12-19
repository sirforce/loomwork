/**
 * Review notes on content (spec 071). Roles are checked by the routes; this checks whose note it is, that the
 * item is this organization's, and who may be mentioned.
 */
import { Prisma, type ContentNote, type ContentNoteReply, type ContentType } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorView, readStoredActor, sameActor, storedActor, type Actor } from '../../shared/actor/index.js';
import { rateStore } from '../../shared/rate-limit/store.js';
import { runAfter } from '../../shared/hooks/runner.js';
import { WebhooksService } from '../webhooks/webhooks.service.js';
import type { WebhookEventString } from '../webhooks/webhooks.types.js';
import { requireContent, type LocatedContent } from '../content/by-id.js';
import { loadSeoContext } from '../seo/site.service.js';
import { adminBaseUrl, contentNoteLink, type EditorTarget } from '../forms/admin-links.js';
import { sendEmail } from '../forms/resend.js';
import { anchorExists, anchorOf, schemaKeys } from './anchors.js';
import { membersOf, type Mentionable } from './members.js';
import {
  MAX_NOTES_PER_ITEM,
  MAX_REPLIES_PER_NOTE,
  type CreateNoteInput,
  type ListNotesQuery,
  type ReplyInput,
  type UpdateNoteInput,
} from './notes.types.js';

type NoteRow = ContentNote & { replies: ContentNoteReply[] };
type Log = { error: (...args: unknown[]) => void };
export type MailOutcome = 'none' | 'sent' | 'limited' | 'not_configured';

export const NOTE_MAIL_PER_HOUR = 100;
export const NOTE_MAIL_PER_PERSON_PER_HOUR = 10;

const webhooks = new WebhooksService();

// --- mail ---------------------------------------------------------------------------------------------------

export interface NoteMail {
  to: string[];
  subject: string;
  text: string;
}
type Mailer = (mail: NoteMail) => Promise<void>;
let mailerOverride: Mailer | null | undefined;

/** Tests: capture mail (a function), say there is no email configured (null), or restore (undefined). */
export function setNoteMailer(fn: Mailer | null | undefined): void {
  mailerOverride = fn;
}

function currentMailer(): Mailer | null {
  if (mailerOverride !== undefined) return mailerOverride;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.FORMS_FROM;
  if (!apiKey || !from) return null;
  return (mail) => sendEmail({ apiKey, from, to: mail.to, subject: mail.subject, text: mail.text });
}

const TYPE_LABEL: Record<string, string> = { bug: 'Bug', information: 'Information', suggestion: 'Suggestion', question: 'Question', task: 'Task', other: 'Note' };

function editorTarget(item: LocatedContent): EditorTarget {
  if (item.kind === 'page') return { kind: 'page', pageType: item.pageType, slug: item.slug };
  if (item.kind === 'post') return { kind: 'post', slug: item.slug };
  return { kind: 'collection_item', collectionKey: item.collectionKey, numericId: item.numericId };
}

/** The mail a mentioned person gets. Plain text; one line of a title cannot start a new header or paragraph. */
export function mentionMail(input: { to: string; by: string; title: string; type: string; body: string; reply: boolean; link: string | null }): NoteMail {
  const oneLine = (v: string) => v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 150);
  const title = oneLine(input.title) || 'an item';
  return {
    to: [input.to],
    subject: `${oneLine(input.by)} mentioned you on "${title}"`,
    text: [
      `${oneLine(input.by)} mentioned you in ${input.reply ? 'a reply to a review note' : 'a review note'} on "${title}".`,
      '',
      `${TYPE_LABEL[input.type] ?? 'Note'}:`,
      input.body,
      ...(input.link ? ['', 'Open the note:', input.link] : []),
    ].join('\n'),
  };
}

const actorName = (actor: Actor): string => (actor.type === 'admin_user' ? actor.email : actor.type === 'api_key' ? 'An API key' : 'The system');

/** Mail the people newly mentioned. Never throws: the note is saved whatever happens to the mail. */
async function mailMentions(
  organizationId: string,
  item: LocatedContent,
  note: { id: string; type: string },
  body: string,
  to: string[],
  actor: Actor,
  reply: boolean,
  log: Log
): Promise<MailOutcome> {
  const own = actor.type === 'admin_user' ? actor.email.toLowerCase() : null;
  const recipients = to.filter((address) => address !== own);
  if (recipients.length === 0) return 'none';
  const send = currentMailer();
  if (!send) return 'not_configured';
  let sent = 0;
  let limited = false;
  let link: string | null = null;
  try {
    const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true } });
    link = contentNoteLink({ base: adminBaseUrl(), environmentId: org?.externalId, target: editorTarget(item), noteId: note.id });
  } catch (error) {
    log.error({ err: error }, 'Failed to build a note link');
  }
  for (const address of recipients) {
    try {
      // One person is not mailed more than ten times an hour about notes, whoever mentions them...
      const theirs = await rateStore().hit(`note-mail:${organizationId}:${address}`, NOTE_MAIL_PER_PERSON_PER_HOUR, 3_600_000);
      // ...and an environment sends at most a hundred
      const all = theirs.ok ? await rateStore().hit(`note-mail:${organizationId}`, NOTE_MAIL_PER_HOUR, 3_600_000) : theirs;
      if (!all.ok) {
        limited = true;
        continue;
      }
      await send(mentionMail({ to: address, by: actorName(actor), title: item.title, type: note.type, body, reply, link }));
      sent++;
    } catch (error) {
      // One address that fails does not stop the others
      log.error({ err: error }, 'Failed to send a note mention');
    }
  }
  return limited ? 'limited' : sent > 0 ? 'sent' : 'none';
}

// --- mentions -----------------------------------------------------------------------------------------------

async function environmentOf(organizationId: string): Promise<string | null> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true } });
  return org?.externalId ?? null;
}

/** Who can be mentioned here: the environment's members with at least Viewer. 503 when that cannot be found out. */
export async function mentionable(organizationId: string): Promise<Mentionable[]> {
  const environmentId = await environmentOf(organizationId);
  const members = environmentId ? await membersOf(environmentId) : null;
  if (!members) {
    throw new ApiError({ status: 503, code: 'MEMBERS_UNAVAILABLE', message: 'The members of this environment could not be looked up, so nobody can be mentioned right now.' });
  }
  return members;
}

/**
 * Every address must belong to a member of this environment. One answer for an address that is someone
 * elsewhere and one that is nobody: who exists is not for this route to say.
 */
async function assertMentionable(organizationId: string, mentions: string[]): Promise<void> {
  if (mentions.length === 0) return;
  const members = new Set((await mentionable(organizationId)).map((m) => m.email));
  if (!mentions.every((address) => members.has(address))) {
    throw new ApiError({ status: 422, code: 'MENTION_NOT_A_MEMBER', message: 'Only members of this environment can be mentioned.' });
  }
}

// --- shapes -------------------------------------------------------------------------------------------------

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

function replyView(reply: ContentNoteReply) {
  return { id: reply.id, body: reply.body, mentions: reply.mentions, author: actorView(reply.author), created_at: reply.createdAt.toISOString(), edited_at: iso(reply.editedAt) };
}

export function noteView(note: NoteRow, lost = false) {
  const anchor = anchorOf(note);
  return {
    id: note.id,
    type: note.type,
    status: note.status,
    body: note.body,
    locale: note.locale,
    version: note.versionNumber,
    // A note whose field or block is gone is shown on the whole item, with what it was on
    anchor: lost ? null : anchor,
    anchor_lost: lost ? anchor : null,
    mentions: note.mentions,
    author: actorView(note.author),
    created_at: note.createdAt.toISOString(),
    edited_at: iso(note.editedAt),
    resolved_at: iso(note.resolvedAt),
    resolved_by: note.resolvedBy ? actorView(note.resolvedBy) : null,
    replies: [...note.replies].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)).map(replyView),
  };
}
export type NoteView = ReturnType<typeof noteView>;

// --- anchors ------------------------------------------------------------------------------------------------

interface AnchorScope {
  found: boolean;
  fields: unknown;
  /** The keys the item's page type or collection defines, when it defines any */
  defined: Set<string> | null;
}

/**
 * What an anchor is checked against: the `fields` of the item's newest version in a locale (the first of
 * `locales` that has one), and the fields its type defines. Posts have neither.
 */
async function anchorScope(item: LocatedContent, locales: Array<string | null | undefined>): Promise<AnchorScope> {
  if (item.kind === 'post') return { found: true, fields: null, defined: null };
  const schema =
    item.kind === 'page'
      ? (await prisma.page.findUnique({ where: { id: item.id }, select: { pageType: { select: { schema: true } } } }))?.pageType?.schema
      : (await prisma.collectionItem.findUnique({ where: { id: item.id }, select: { collection: { select: { schema: true } } } }))?.collection.schema;
  const defined = schemaKeys(schema);
  const wanted = [...new Set(locales.filter((l): l is string => !!l))];
  for (const locale of [...wanted, null]) {
    const where = locale ? { locale } : {};
    const version =
      item.kind === 'page'
        ? await prisma.pageVersion.findFirst({ where: { pageId: item.id, ...where }, orderBy: { versionNumber: 'desc' }, select: { fields: true } })
        : await prisma.collectionItemVersion.findFirst({ where: { collectionItemId: item.id, ...where }, orderBy: { versionNumber: 'desc' }, select: { fields: true } });
    if (version) return { found: true, fields: version.fields, defined };
  }
  return { found: false, fields: null, defined };
}

/**
 * The notes whose field or block is not there now. Worked out on every read and stored nowhere: reading changes
 * nothing, and a field put back (a type edited by mistake and corrected) has its notes again.
 */
async function lostAnchors(organizationId: string, item: LocatedContent, notes: NoteRow[]): Promise<Set<string>> {
  const lost = new Set<string>();
  if (!notes.some((n) => n.anchorField)) return lost;
  const fallback = await defaultLocale(organizationId);
  const byLocale = new Map<string, AnchorScope>();
  for (const note of notes) {
    const anchor = anchorOf(note);
    if (!anchor) continue;
    const key = note.locale ?? '';
    if (!byLocale.has(key)) byLocale.set(key, await anchorScope(item, [note.locale, fallback]));
    const scope = byLocale.get(key)!;
    // No version to look at (should not happen for an item that exists): leave the note as it is
    if (scope.found && !anchorExists(item.kind, scope.fields, anchor, scope.defined)) lost.add(note.id);
  }
  return lost;
}

/** The environment's default locale: what a note with no locale of its own is checked against. */
async function defaultLocale(organizationId: string): Promise<string> {
  return (await loadSeoContext(organizationId)).defaultLocale;
}

// --- events -------------------------------------------------------------------------------------------------

function eventPayload(item: LocatedContent, note: NoteRow, actor: Actor) {
  return {
    type: 'note',
    id: note.id,
    note_type: note.type,
    status: note.status,
    anchor: anchorOf(note),
    locale: note.locale,
    content: { type: item.kind, id: item.id, title: item.title },
    actor: actorView(storedActor(actor)),
  };
}

/** Webhooks (no body, no addresses: a receiver is outside the environment) and hooks (with the body). Never throws. */
async function announce(organizationId: string, event: 'created' | 'resolved', item: LocatedContent, note: NoteRow, actor: Actor, log: Log): Promise<void> {
  const payload = eventPayload(item, note, actor);
  try {
    await webhooks.trigger(organizationId, `note.${event}` as WebhookEventString, payload);
  } catch (error) {
    log.error({ err: error, event }, 'Failed to queue a note webhook');
  }
  void runAfter({
    event: event === 'created' ? 'notes:note:after_create' : 'notes:note:after_resolve',
    organizationId,
    target: { note_id: note.id, note_type: note.type, status: note.status, content_type: item.kind, content_id: item.id },
    input: { body: note.body, anchor: anchorOf(note), locale: note.locale },
    actor,
    log,
  });
}

// --- the service --------------------------------------------------------------------------------------------

const include = { replies: true } as const;

async function requireNote(organizationId: string, type: ContentType, contentId: string, noteId: string): Promise<NoteRow> {
  if (typeof noteId !== 'string' || noteId.length === 0 || noteId.length > 64) throw ApiError.notFound('Note');
  const note = await prisma.contentNote.findFirst({ where: { id: noteId, organizationId, contentType: type, contentId }, include });
  if (!note) throw ApiError.notFound('Note');
  return note;
}

const isOwn = (actor: Actor, author: unknown): boolean => sameActor(storedActor(actor), readStoredActor(author));

export const notesService = {
  async list(organizationId: string, type: ContentType, contentId: string, query: ListNotesQuery): Promise<NoteView[]> {
    const item = await requireContent(organizationId, type, contentId);
    const notes = await prisma.contentNote.findMany({
      where: { organizationId, contentType: type, contentId, ...(query.status && { status: query.status }), ...(query.type && { type: query.type }), ...(query.locale && { locale: query.locale }) },
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: MAX_NOTES_PER_ITEM,
    });
    const lost = await lostAnchors(organizationId, item, notes);
    return notes.map((n) => noteView(n, lost.has(n.id)));
  },

  async get(organizationId: string, type: ContentType, contentId: string, noteId: string): Promise<NoteView> {
    const item = await requireContent(organizationId, type, contentId);
    const note = await requireNote(organizationId, type, contentId, noteId);
    return noteView(note, (await lostAnchors(organizationId, item, [note])).has(note.id));
  },

  async create(organizationId: string, type: ContentType, contentId: string, actor: Actor, input: CreateNoteInput, log: Log = console): Promise<{ note: NoteView; mail: MailOutcome }> {
    const item = await requireContent(organizationId, type, contentId);
    if (input.locale && !item.locales.includes(input.locale)) throw ApiError.badRequest('Invalid request body', { errors: { fieldErrors: { locale: ['The item has no version in this locale'] }, formErrors: [] } });
    if (input.version !== undefined) {
      const where = { locale: input.locale!, versionNumber: input.version };
      const exists =
        item.kind === 'page'
          ? await prisma.pageVersion.count({ where: { pageId: item.id, ...where } })
          : item.kind === 'post'
            ? await prisma.postVersion.count({ where: { postId: item.id, ...where } })
            : await prisma.collectionItemVersion.count({ where: { collectionItemId: item.id, ...where } });
      if (!exists) throw ApiError.badRequest('Invalid request body', { errors: { fieldErrors: { version: ['The item has no such version in this locale'] }, formErrors: [] } });
    }
    if (input.anchor) {
      const scope = await anchorScope(item, [input.locale, await defaultLocale(organizationId)]);
      if (!scope.found || !anchorExists(item.kind, scope.fields, input.anchor, scope.defined)) {
        throw new ApiError({ status: 422, code: 'ANCHOR_NOT_FOUND', message: 'The item has no such field or block to put the note on.' });
      }
    }
    const mentions = input.mentions ?? [];
    await assertMentionable(organizationId, mentions);
    if ((await prisma.contentNote.count({ where: { organizationId, contentType: type, contentId } })) >= MAX_NOTES_PER_ITEM) {
      throw new ApiError({ status: 409, code: 'TOO_MANY_NOTES', message: `An item holds at most ${MAX_NOTES_PER_ITEM} notes. Delete resolved ones first.` });
    }
    const note = await prisma.contentNote.create({
      data: {
        organizationId,
        contentType: type,
        contentId,
        locale: input.locale ?? null,
        versionNumber: input.version ?? null,
        anchorField: input.anchor?.field ?? null,
        anchorBlock: input.anchor?.block ?? null,
        type: input.type,
        body: input.body,
        mentions,
        author: storedActor(actor),
      },
      include,
    });
    await announce(organizationId, 'created', item, note, actor, log);
    const mail = await mailMentions(organizationId, item, note, note.body, mentions, actor, false, log);
    return { note: noteView(note), mail };
  },

  /** The author changes the type or the text. Mentions stay as they were; no mail. */
  async update(organizationId: string, type: ContentType, contentId: string, noteId: string, actor: Actor, input: UpdateNoteInput): Promise<NoteView> {
    await requireContent(organizationId, type, contentId);
    const note = await requireNote(organizationId, type, contentId, noteId);
    if (!isOwn(actor, note.author)) throw ApiError.forbidden('Only its author can edit a note');
    const updated = await prisma.contentNote.update({
      where: { id: note.id },
      data: { ...(input.type && { type: input.type }), ...(input.body !== undefined && { body: input.body }), editedAt: new Date() },
      include,
    });
    return noteView(updated);
  },

  /** Resolve or reopen. Doing it again changes nothing and announces nothing. */
  async setStatus(organizationId: string, type: ContentType, contentId: string, noteId: string, actor: Actor, status: 'open' | 'resolved', log: Log = console): Promise<{ note: NoteView; changed: boolean }> {
    const item = await requireContent(organizationId, type, contentId);
    await requireNote(organizationId, type, contentId, noteId);
    // One winner when two people resolve at once: only the update that finds the other status counts
    const { count } = await prisma.contentNote.updateMany({
      where: { id: noteId, organizationId, status: status === 'resolved' ? 'open' : 'resolved' },
      data: status === 'resolved' ? { status, resolvedAt: new Date(), resolvedBy: storedActor(actor) } : { status, resolvedAt: null, resolvedBy: Prisma.DbNull },
    });
    const note = await requireNote(organizationId, type, contentId, noteId);
    if (count > 0 && status === 'resolved') await announce(organizationId, 'resolved', item, note, actor, log);
    return { note: noteView(note), changed: count > 0 };
  },

  async remove(organizationId: string, type: ContentType, contentId: string, noteId: string): Promise<void> {
    await requireContent(organizationId, type, contentId);
    const note = await requireNote(organizationId, type, contentId, noteId);
    await prisma.contentNote.deleteMany({ where: { id: note.id, organizationId } });
  },

  async reply(organizationId: string, type: ContentType, contentId: string, noteId: string, actor: Actor, input: ReplyInput, log: Log = console): Promise<{ note: NoteView; reply_id: string; mail: MailOutcome }> {
    const item = await requireContent(organizationId, type, contentId);
    const note = await requireNote(organizationId, type, contentId, noteId);
    if (note.status === 'resolved') throw new ApiError({ status: 409, code: 'NOTE_RESOLVED', message: 'This note is resolved. Reopen it to reply.' });
    const mentions = input.mentions ?? [];
    await assertMentionable(organizationId, mentions);
    if (note.replies.length >= MAX_REPLIES_PER_NOTE) {
      throw new ApiError({ status: 409, code: 'TOO_MANY_REPLIES', message: `A note holds at most ${MAX_REPLIES_PER_NOTE} replies.` });
    }
    const reply = await prisma.contentNoteReply.create({ data: { noteId: note.id, body: input.body, mentions, author: storedActor(actor) } });
    // Only people this reply is the first to mention in the thread get mail
    const before = new Set([...note.mentions, ...note.replies.flatMap((r) => r.mentions)]);
    const mail = await mailMentions(organizationId, item, note, input.body, mentions.filter((m) => !before.has(m)), actor, true, log);
    return { note: noteView(await requireNote(organizationId, type, contentId, noteId)), reply_id: reply.id, mail };
  },

  async updateReply(organizationId: string, type: ContentType, contentId: string, noteId: string, replyId: string, actor: Actor, body: string): Promise<NoteView> {
    await requireContent(organizationId, type, contentId);
    const note = await requireNote(organizationId, type, contentId, noteId);
    const reply = note.replies.find((r) => r.id === replyId);
    if (!reply) throw ApiError.notFound('Reply');
    if (!isOwn(actor, reply.author)) throw ApiError.forbidden('Only its author can edit a reply');
    await prisma.contentNoteReply.updateMany({ where: { id: reply.id, noteId: note.id }, data: { body, editedAt: new Date() } });
    return noteView(await requireNote(organizationId, type, contentId, noteId));
  },

  async removeReply(organizationId: string, type: ContentType, contentId: string, noteId: string, replyId: string): Promise<void> {
    await requireContent(organizationId, type, contentId);
    const note = await requireNote(organizationId, type, contentId, noteId);
    if (!note.replies.some((r) => r.id === replyId)) throw ApiError.notFound('Reply');
    await prisma.contentNoteReply.deleteMany({ where: { id: replyId, noteId: note.id } });
  },

  /** Open notes and open bugs per item of one kind, for lists. Items in the trash are left out. */
  async summary(organizationId: string, kind: 'page' | 'post' | 'collection_item') {
    const type: ContentType = kind === 'page' ? 'PAGE' : kind === 'post' ? 'POST' : 'COLLECTION_ITEM';
    const grouped = await prisma.contentNote.groupBy({ by: ['contentId', 'type'], where: { organizationId, contentType: type, status: 'open' }, _count: { _all: true } });
    const counts = new Map<string, { open: number; open_bugs: number }>();
    for (const g of grouped) {
      const c = counts.get(g.contentId) ?? { open: 0, open_bugs: 0 };
      c.open += g._count._all;
      if (g.type === 'bug') c.open_bugs += g._count._all;
      counts.set(g.contentId, c);
    }
    const ids = [...counts.keys()];
    if (ids.length === 0) return [];
    const where = { id: { in: ids }, organizationId, deletedAt: null };
    const rows: Array<Record<string, unknown> & { id: string }> =
      kind === 'page'
        ? (await prisma.page.findMany({ where, select: { id: true, slug: true, pageType: { select: { slug: true } } } })).map((p) => ({ id: p.id, slug: p.slug, page_type: p.pageType?.slug ?? null }))
        : kind === 'post'
          ? (await prisma.post.findMany({ where, select: { id: true, slug: true } })).map((p) => ({ id: p.id, slug: p.slug }))
          : (await prisma.collectionItem.findMany({ where, select: { id: true, numericId: true, collection: { select: { key: true } } } })).map((i) => ({ id: i.id, collection: i.collection.key, item: i.numericId }));
    return rows.map((row) => ({ type: kind, ...row, ...counts.get(row.id)! })).sort((a, b) => a.id.localeCompare(b.id));
  },
};

