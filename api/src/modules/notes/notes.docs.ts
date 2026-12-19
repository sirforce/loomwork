import { accepts, actor, data, documentRoutes, int, list, nullable, obj, oneOf, str, time } from '../../shared/http/route-docs.js';
import { createNoteSchema, listNotesQuery, NOTE_TYPES, replySchema, summaryQuery, updateNoteSchema, updateReplySchema } from './notes.types.js';

const anchor = obj({ field: { ...str, description: '`title`, `slug`, `body`, `summary`, `featured_image` or `fields.<key>`' }, 'block?': { ...str, description: 'A position in the list the field holds' } });
const reply = obj({ id: str, body: str, mentions: list(str), author: actor, created_at: time, edited_at: nullable(time) });
export const noteShape = obj({
  id: str,
  type: oneOf(...NOTE_TYPES),
  status: oneOf('open', 'resolved'),
  body: str,
  locale: nullable(str),
  version: nullable(int),
  anchor: { description: 'What the note is about; null for the whole item', anyOf: [anchor, { type: 'null' }] },
  anchor_lost: { description: 'The anchor it had before its field or block went away', anyOf: [anchor, { type: 'null' }] },
  mentions: list(str),
  author: actor,
  created_at: time,
  edited_at: nullable(time),
  resolved_at: nullable(time),
  resolved_by: { anyOf: [actor, { type: 'null' }] },
  replies: list(reply),
});
const mail = { ...oneOf('none', 'sent', 'limited', 'not_configured'), description: 'What happened to the mention mail' };
const base = '/v2/content/:contentType/:contentId/notes';

documentRoutes({
  [`GET ${base}/`]: { querystring: accepts(listNotesQuery), response: { 200: data(list(noteShape)) } },
  [`POST ${base}/`]: { body: accepts(createNoteSchema), response: { 201: obj({ data: noteShape, mail }) } },
  [`GET ${base}/:noteId/`]: { response: { 200: data(noteShape) } },
  [`PATCH ${base}/:noteId/`]: { body: accepts(updateNoteSchema), response: { 200: data(noteShape) } },
  [`POST ${base}/:noteId/resolve/`]: { response: { 200: data(noteShape) } },
  [`POST ${base}/:noteId/reopen/`]: { response: { 200: data(noteShape) } },
  [`POST ${base}/:noteId/replies/`]: { body: accepts(replySchema), response: { 201: obj({ data: noteShape, reply_id: str, mail }) } },
  [`PATCH ${base}/:noteId/replies/:replyId/`]: { body: accepts(updateReplySchema), response: { 200: data(noteShape) } },
  'GET /v2/admin/content-notes/summary/': {
    querystring: accepts(summaryQuery),
    response: {
      200: data(
        list(
          obj({
            type: oneOf('page', 'post', 'collection_item'),
            id: str,
            'slug?': str,
            'page_type?': nullable(str),
            'collection?': str,
            'item?': int,
            open: int,
            open_bugs: int,
          })
        )
      ),
    },
  },
  'GET /v2/admin/content-notes/mentionable/': {
    response: { 200: data(list(obj({ email: str, name: nullable(str), role: oneOf('VIEWER', 'EDITOR', 'ADMIN', 'OWNER') }))) },
  },
});
