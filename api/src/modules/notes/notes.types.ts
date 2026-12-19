/**
 * Review notes on content (spec 071): what a request may say.
 */
import { z } from 'zod';

export const NOTE_TYPES = ['bug', 'information', 'suggestion', 'question', 'task', 'other'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];
export const NOTE_BODY_MAX = 5000;
export const MAX_MENTIONS = 20;
export const MAX_NOTES_PER_ITEM = 500;
export const MAX_REPLIES_PER_NOTE = 200;

/** `title`, `slug`, `body`, `summary`, `featured_image`, or `fields.<key>` with up to eight nested keys. */
export const ANCHOR_FIELD = /^(title|slug|body|summary|featured_image|fields(\.[A-Za-z0-9_-]{1,64}){1,8})$/;

export interface NoteAnchor {
  field: string;
  block?: string | undefined;
}

const body = z.string().trim().min(1, 'A note needs some text').max(NOTE_BODY_MAX, `At most ${NOTE_BODY_MAX} characters`);
const mentions = z
  .array(z.string().trim().toLowerCase().email().max(254))
  .max(MAX_MENTIONS, `At most ${MAX_MENTIONS} mentions`)
  .transform((list) => [...new Set(list)]);
const anchor = z
  .object({
    field: z.string().max(600).regex(ANCHOR_FIELD, 'A field path such as "fields.price" or "body"'),
    // A position in the list the field holds
    block: z.string().regex(/^(0|[1-9]\d{0,3})$/, 'A position in the list, from 0').optional(),
  })
  .strict();

export const createNoteSchema = z
  .object({
    type: z.enum(NOTE_TYPES),
    body,
    locale: z.string().regex(/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/).max(35).optional(),
    version: z.number().int().min(1).max(2_147_483_647).optional(),
    anchor: anchor.nullable().optional(),
    mentions: mentions.optional(),
  })
  .strict()
  .refine((v) => v.version === undefined || v.locale !== undefined, { message: 'A version needs its locale', path: ['version'] });

export const updateNoteSchema = z
  .object({ type: z.enum(NOTE_TYPES).optional(), body: body.optional() })
  .strict()
  .refine((v) => v.type !== undefined || v.body !== undefined, { message: 'Give a type or a body to change', path: ['body'] });

export const replySchema = z.object({ body, mentions: mentions.optional() }).strict();
export const updateReplySchema = z.object({ body }).strict();
/** Resolve and reopen take no fields. */
export const emptySchema = z.object({}).strict();

// Query strings are not strict: a client's cache-buster or paging parameter is ignored, not refused
export const listNotesQuery = z.object({
  status: z.enum(['open', 'resolved']).optional(),
  type: z.enum(NOTE_TYPES).optional(),
  locale: z.string().regex(/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/).max(35).optional(),
});

export const summaryQuery = z.object({ type: z.enum(['page', 'post', 'collection_item']) });

export type CreateNoteInput = z.output<typeof createNoteSchema>;
export type UpdateNoteInput = z.output<typeof updateNoteSchema>;
export type ReplyInput = z.output<typeof replySchema>;
export type ListNotesQuery = z.output<typeof listNotesQuery>;
