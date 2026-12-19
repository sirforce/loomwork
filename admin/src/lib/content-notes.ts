/**
 * Review notes on content (spec 071), through the content proxy.
 */
import { call } from './seo';
import { shareCardsApi, type ShareCardItem } from './share-cards';
import type { ViewerAccess } from './viewer-access';

export const NOTE_TYPES = ['bug', 'information', 'suggestion', 'question', 'task', 'other'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];
export const NOTE_TYPE_LABELS: Record<NoteType, string> = { bug: 'Bug', information: 'Information', suggestion: 'Suggestion', question: 'Question', task: 'Task', other: 'Other' };
export const NOTE_BODY_MAX = 5000;

/** How an editor knows the item (the same shape share cards use). */
export type NoteItem = ShareCardItem;

export interface NoteActor {
  type: string;
  id?: string;
  email?: string;
  label?: string;
}
export interface NoteAnchor {
  field: string;
  block?: string;
}
export interface NoteReply {
  id: string;
  body: string;
  mentions: string[];
  author: NoteActor;
  created_at: string;
  edited_at: string | null;
}
export interface ContentNote {
  id: string;
  type: NoteType;
  status: 'open' | 'resolved';
  body: string;
  locale: string | null;
  version: number | null;
  anchor: NoteAnchor | null;
  anchor_lost: NoteAnchor | null;
  mentions: string[];
  author: NoteActor;
  created_at: string;
  edited_at: string | null;
  resolved_at: string | null;
  resolved_by: NoteActor | null;
  replies: NoteReply[];
}
export interface Mentionable {
  email: string;
  name: string | null;
  role: string;
}
export interface NoteSummaryRow {
  type: string;
  id: string;
  slug?: string;
  page_type?: string | null;
  collection?: string;
  item?: number;
  open: number;
  open_bugs: number;
}
/** A field a note can be put on. */
export interface NoteField {
  /** `fields.price`, `body`, ... */
  path: string;
  label: string;
}

/** The fields of a page type or collection as places a note can go: its name, or its key made readable. */
export function noteFields(fields: ReadonlyArray<{ key: string; name?: string | null; label?: string | null }> | null | undefined): NoteField[] {
  const readable = (key: string) => {
    const words = key.replace(/[_-]+/g, ' ').trim();
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
  };
  return (fields ?? []).map((f) => ({ path: `fields.${f.key}`, label: f.name?.trim() || f.label?.trim() || readable(f.key) }));
}

const base = (type: string, id: string) => `/content/${type}/${encodeURIComponent(id)}/notes`;
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const contentNotesApi = {
  itemId: (item: NoteItem) => shareCardsApi.itemId(item),
  list: async (type: string, id: string) => (await call<{ data: ContentNote[] }>(`${base(type, id)}/`)).data,
  create: (type: string, id: string, input: { type: NoteType; body: string; anchor?: NoteAnchor | null; mentions?: string[] }) =>
    call<{ data: ContentNote; mail: string }>(`${base(type, id)}/`, post(input)),
  update: async (type: string, id: string, noteId: string, input: { body?: string; type?: NoteType }) =>
    (await call<{ data: ContentNote }>(`${base(type, id)}/${noteId}/`, { method: 'PATCH', body: JSON.stringify(input) })).data,
  resolve: async (type: string, id: string, noteId: string) => (await call<{ data: ContentNote }>(`${base(type, id)}/${noteId}/resolve/`, post({}))).data,
  reopen: async (type: string, id: string, noteId: string) => (await call<{ data: ContentNote }>(`${base(type, id)}/${noteId}/reopen/`, post({}))).data,
  remove: (type: string, id: string, noteId: string) => call<void>(`${base(type, id)}/${noteId}/`, { method: 'DELETE' }),
  reply: (type: string, id: string, noteId: string, input: { body: string; mentions?: string[] }) =>
    call<{ data: ContentNote; mail: string }>(`${base(type, id)}/${noteId}/replies/`, post(input)),
  updateReply: async (type: string, id: string, noteId: string, replyId: string, body: string) =>
    (await call<{ data: ContentNote }>(`${base(type, id)}/${noteId}/replies/${replyId}/`, { method: 'PATCH', body: JSON.stringify({ body }) })).data,
  removeReply: (type: string, id: string, noteId: string, replyId: string) => call<void>(`${base(type, id)}/${noteId}/replies/${replyId}/`, { method: 'DELETE' }),
  mentionable: async () => (await call<{ data: Mentionable[] }>('/admin/content-notes/mentionable/')).data,
  summary: async (type: 'page' | 'post' | 'collection_item') => (await call<{ data: NoteSummaryRow[] }>(`/admin/content-notes/summary/?type=${type}`)).data,
};

/** The key a list row and a summary row share: what an editor knows an item by. */
export function summaryKey(row: { slug?: string | undefined; page_type?: string | null | undefined; collection?: string | undefined; item?: number | undefined }): string {
  if (row.collection !== undefined) return `${row.collection}/${row.item}`;
  return row.page_type !== undefined ? `${row.page_type ?? '*'}/${row.slug}` : `${row.slug}`;
}

/** Open bugs per item, keyed by `summaryKey`. */
export function openBugs(rows: NoteSummaryRow[]): Map<string, number> {
  return new Map(rows.filter((r) => r.open_bugs > 0).map((r) => [summaryKey(r), r.open_bugs]));
}

/** What a note is about, in words. */
export function anchorLabel(note: Pick<ContentNote, 'anchor' | 'anchor_lost'>, fields: NoteField[]): string {
  const name = (a: NoteAnchor) => {
    const field = fields.find((f) => f.path === a.field)?.label ?? a.field.replace(/^fields\./, '');
    return a.block !== undefined ? `${field}, item ${Number(a.block) + 1}` : field;
  };
  if (note.anchor) return name(note.anchor);
  if (note.anchor_lost) return `Whole item. Was on: ${name(note.anchor_lost)}, which is no longer there`;
  return 'Whole item';
}

export const authorName = (actor: NoteActor): string => actor.email ?? (actor.type === 'api_key' ? 'An API key' : 'The system');

const ADMINS = new Set(['ADMIN', 'OWNER', 'SUPER_ADMIN']);
/** Resolve and reopen: Editor or better. Shown while the role loads; the API decides. */
export function canResolveNotes(access: ViewerAccess): boolean {
  if (access.isDemoVisitor) return false;
  if (access.isSuperAdmin) return true;
  return access.role !== 'VIEWER';
}
/** Delete: Admin or better. */
export function canDeleteNotes(access: ViewerAccess): boolean {
  if (access.isDemoVisitor) return false;
  if (access.isSuperAdmin) return true;
  return !access.role || ADMINS.has(access.role);
}
/** Adding and replying: everyone but the read-only demo visitor. */
export function canWriteNotes(access: ViewerAccess): boolean {
  return !access.isDemoVisitor;
}
