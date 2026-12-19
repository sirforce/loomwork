# 071: Review notes on drafts

Status: implemented. Item 6 of [065](../065-handoff-workflow-security-content.md).

## Problem

A review workflow (spec 051) carries one comment per transition. There is nowhere to say "this headline has a
typo" or "is this price right?" on the content itself, to answer, and to mark it dealt with.

## A note

A note belongs to **one content item** (a page, post or collection item) **in one environment**.

| Field | |
|---|---|
| `type` | `bug`, `information`, `suggestion`, `question`, `task` or `other` |
| `body` | plain text, 1 to 5,000 characters |
| `status` | `open` or `resolved` |
| `locale` | optional: the locale the note is about |
| `version` | optional: the version number (of that locale) it was written against; needs `locale` |
| `anchor` | whole item (null), or `{ "field": "<path>" }`, or `{ "field": "<path>", "block": "<n>" }` |
| `mentions` | addresses of the members it names, at most 20 |
| `author` | an `Actor` (spec 051): the person, or the key |
| `replies` | each with `body`, `mentions`, `author`; oldest first; at most 200 on a note |

- **Anchor paths** are the paths the SEO settings already use: `title`, `slug`, `body`, `summary`,
  `featured_image` for a post, `fields.<key>` (dots for nested keys) for pages and collection items. `block` is a
  position (`0`, `1`, …) in the list that field holds (a repeater row, a component in a picker).
- **Which fields exist.** A field exists when the item's page type or collection defines it, filled in or not
  ("add a subtitle here" is a fair note on an empty field). A nested key or a block position is looked up in the
  item's newest version for the note's locale (or the default locale). An item with no type, or a type with no
  field list, is judged by its content alone.
- **A lost anchor.** When the field is taken out of the type (even while old content still holds a value for
  it), or the nested key or block position is no longer there, the note stays and becomes a whole-item note:
  `anchor` is null and `anchor_lost` holds the anchor it had. This is worked out on every read and stored
  nowhere: reading changes nothing, and a field put back (a type edited by mistake and corrected) has its notes
  again. A note with no locale of its own is judged by the environment's default locale.
- A note can only be created with an anchor that exists at that moment (`422`).
- Notes are plain text everywhere. Nothing in a body is rendered as markup.

**Decision (agent):** a block is its position, not an id: repeater rows and picked components have no ids today.
A row inserted above moves the anchor to its neighbour; the note text still says what it is about. Giving blocks
ids would change stored content, which this item must not.

**Decision (agent):** a note on a version is information for the reader ("written against version 7"), not a
link that breaks: version cleanup may delete version 7, and the note stays.

## Who may do what

| | Viewer | Editor | Admin, Owner | A write key |
|---|---|---|---|---|
| Read notes, add a note, reply | ✓ | ✓ | ✓ | ✓ |
| Edit a note or reply | own | own | own | own |
| Resolve, reopen | | ✓ | ✓ | ✓ |
| Delete a note or a reply | | | ✓ | ✓ |

- Checked **in the API** from the signed identity (spec 051). A bare write key acts as Admin and is the author
  `{ type: "api_key" }` of what it writes; "own" for a key means written by that key.
- Editing changes `body` (and, for a note, `type`), sets `edited_at`, and sends no mail.
- The demo visitor reads. The Admin UI's proxy refuses its writes, as everywhere.
- A read key gets `403`. Notes are never in delivery responses (`/v2/pages/…`, `/v2/posts/…`, `/v2/content/…`
  collection routes, feeds, search), whatever the key and whatever `preview` says.
- A resolved note takes no more replies until reopened (`409 NOTE_RESOLVED`).

## Mentions

- A mention is an address in `mentions`. The Admin UI's picker fills it (without oneself).
- **Only members with at least Viewer in that environment can be mentioned.** The API does not hold members, so
  it asks the Admin UI, signed with `PROVISIONING_SECRET` (the way a form review asks who its reviewers are):
  `POST /api/internal/members` with the environment and, optionally, addresses. Any address that is not such a
  member refuses the whole request: `422 MENTION_NOT_A_MEMBER`, naming no one (the answer is the same for an
  address that exists elsewhere and one that does not exist). When the Admin UI cannot be asked, a request with
  mentions is refused (`503 MEMBERS_UNAVAILABLE`); one without mentions is not affected.
- Each mentioned person gets **one email** with the note text, who wrote it, the item's title and a link:
  `<admin>/open/<environment id>/content/<editor path>?note=<note id>`. The link signs the reader in if needed,
  switches to the environment and opens the item with the Review panel on that note. Mail is sent only for
  mentions that are new in that note or reply; nobody is mailed about themselves.
- At most 100 mention mails an hour per environment, and at most 10 an hour to any one person. Over either,
  the note is still saved, the others are still mailed, and the response says `mail: "limited"`. Without email
  configured: `mail: "not_configured"`. One address that fails does not stop the others.
- `GET /v2/admin/content-notes/mentionable/` lists who can be mentioned (name, address, role), for pickers.

**Decision (agent):** mentions are an explicit list, not addresses fished out of the body as form notes do.
Parsing free text is how a typo mails a stranger.

**Decision (agent):** `/open/` links (spec 068) now keep a `note` parameter (letters and digits, at most 40),
accept `*` as a path segment (a page without a type is edited at `/content/pages/*/<slug>`) and segments up to
255 characters (a slug's limit). It still opens only Admin pages under `content`, `commerce` and `settings`.

## API coverage

Everything with a write key. `:type` is `page`, `post` or `collection_item`; `:id` is the item's id
(`GET /v2/admin/content-items/` finds it). An id of another environment answers `404`, the same as an unknown id.

| Capability | Route |
|---|---|
| List an item's notes with their replies | `GET /v2/content/:type/:id/notes/` (`status`, `type`, `locale`) |
| Add a note | `POST /v2/content/:type/:id/notes/` |
| Read one | `GET /v2/content/:type/:id/notes/:noteId/` |
| Edit one's own | `PATCH /v2/content/:type/:id/notes/:noteId/` |
| Resolve, reopen | `POST …/notes/:noteId/resolve/`, `POST …/notes/:noteId/reopen/` |
| Delete | `DELETE …/notes/:noteId/` |
| Reply | `POST …/notes/:noteId/replies/` |
| Edit one's own reply, delete a reply | `PATCH`, `DELETE …/notes/:noteId/replies/:replyId/` |
| Open counts per item, for lists | `GET /v2/admin/content-notes/summary/?type=page` |
| Who can be mentioned | `GET /v2/admin/content-notes/mentionable/` |

A note in a response:

```json
{ "id": "…", "type": "bug", "status": "open", "body": "The price is last year's.",
  "locale": "en", "version": 7, "anchor": { "field": "fields.price" }, "anchor_lost": null,
  "mentions": ["kim@example.com"], "author": { "type": "admin_user", "id": "…", "email": "ana@example.com" },
  "created_at": "…", "edited_at": null, "resolved_at": null, "resolved_by": null,
  "replies": [{ "id": "…", "body": "Fixed.", "mentions": [], "author": { … }, "created_at": "…", "edited_at": null }] }
```

Validation errors are `400` with the field errors (the style of the other id-based content routes). Limits: 500
notes on an item (`409 TOO_MANY_NOTES`), 200 replies on a note, and 60 writes per ten minutes on each route per
person (per key, for a key on its own): counted by who is acting, not by address, because everyone behind the
Admin UI arrives from its one address. Unknown query parameters are ignored.

MCP: `content_notes` (read) and `add_content_note`.

## Events

- Webhooks: `note.created` and `note.resolved` (and `note.all`), with the note's id, type, status, anchor, the
  item (`type`, `id`, `title`) and who acted. **Not the body and not the mentions**: a webhook receiver is
  outside the environment's members.
- Hooks: `notes:note:after_create` and `notes:note:after_resolve` (announce only), with the same payload plus the
  body: a code hook runs inside the installation.
- Audit: `content.note.created`, `.updated`, `.resolved`, `.reopened`, `.deleted`, `content.note.reply_created`,
  `.reply_updated`, `.reply_deleted`, with the note id and type. Never the body or the addresses.

**Decision (agent): the two hook events join contract version 1.** Spec 067 says the event list grows in a later
contract version. Version 1 has not shipped: it exists only on this branch. Adding the events before it does
breaks no one, and a version 2 that differs by two announce events would make every gate receiver handle a new
number for nothing. Spec 067 and the docs now list 37 events.

## Admin UI

- **Review** button in the page, post and collection item editors, with the count of open notes and, in red, of
  open Bugs. It opens a panel: filters (open or all; type), the notes with replies, and a form: type, what it is
  about (the whole item or one of its fields), text, and **Mention** (a picker of the environment's members).
- Reply; edit one's own; Resolve and Reopen (Editors and up); Delete (Admins), after a confirmation.
- A lost anchor shows "Was on: <field>, which is no longer there".
- A link with `?note=<id>` opens the panel scrolled to that note, outlined.
- Content lists show the count of open Bugs beside an item's status.

## Storage, backups, deleting

- `ContentNote` and `ContentNoteReply` (migration `20270102000000_content_notes`: two new tables and three
  webhook event values; nothing existing changes). Like workflow and schedule rows, a note names its item by
  type and id without a foreign key.
- **Not in content export packages.** In **complete backups**, in their own `notes` section: the text, type,
  status, anchor and dates, named by the item's natural key (page type and slug, post slug, collection and
  number), since ids change on a Replace restore. **No people**: who wrote a note, who resolved it and who was
  mentioned are staff addresses, and a default backup holds no personal data. They travel in the encrypted
  `personal` section (spec 064) when the backup has one, and come back only in the environment the backup was
  made in. Restored without them, a note's author is "restored" and nobody can edit it as their own.
- A Replace restore deletes the notes of the content it replaces, whether or not the package carries notes (their
  items are gone), says how many in its report, and puts the package's notes on the restored items. Notes whose
  item is not in the package are counted as left out. Other import modes leave notes alone.
- A package is a file: a restore keeps of a note only fields of the type and size the API writes, and keeps a
  note's own id only when no other note has it.
- Deleting an item for good deletes its notes. An item in the trash keeps them (they come back with it).
- The demo visitor sees authors and mentions masked, like every other address.

## Tests

- Unit: schemas and limits; anchor paths and losing one; mail text and link; `/open/` rules; hook and webhook
  lists.
- Database: the authorization matrix on the shared fixture (every route; own versus someone else's; ids of
  another environment and tenant; read keys; forged identities), mentioning a non-member (refused, nothing
  saved, nothing sent), threads, resolved notes, anchors lost by a later save, limits, concurrency (two resolves),
  audit without bodies, webhooks and hooks fired by real requests, backup and Replace restore, export without
  notes, hard delete, delivery routes never carrying notes.
- Admin: the internal members route (signature, roles per environment), the proxy matrix, the panel.
- Playwright: add a note with a mention, the mail's link opens the note, reply, resolve.
- Fresh install (`e2e/fresh-install/071-review-notes.mjs`) with a key alone, and the mail in the catcher.

## Found by the checks, and fixed here

- **The fresh-install proof** showed that "the field was removed" could not be made to happen by saving content
  (a partial save keeps the other fields) and that an empty field could not take a note. Which fields exist now
  follows the item's type.
- **The proof** also showed that the middleware, which sends signed-out people to sign in, dropped `?note=` on
  the way. It keeps it.
- **The Admin proxy's matrix test** showed notes were being read with the read key. They are read with the write
  key, like every other unpublished thing.

## Independent review

A separate agent that did not write the code reviewed the whole change before the commit. It found the role
checks and the separation of environments sound, with nothing critical or high. Everything below was fixed, with
a test, before committing.

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | Medium | A default (unencrypted) backup carried note authors' and mentioned people's addresses, and a restore copied them into any environment | People are not in the `notes` section; they travel in the encrypted `personal` section and return only where the backup was made |
| 2 | Medium | A Replace restore from a package without notes left every existing note pointing at content that no longer existed, silently | Notes of replaced content are deleted with it, and the report says how many |
| 3 | Medium | The write limit was counted per address, and everyone behind the Admin UI has its address: one person could lock out all | Counted per person (per key) |
| 4 | Medium | Pages without a type could not be looked up, so their Review panel said "save this item first" | `page_type=*` finds them |
| 5 | Medium | A mail link for an item whose slug has a dot, a space or an accent answered "Not found" | `/open/` takes any one path segment and encodes it again |
| 6 | Low | A restored note kept whatever its author object said in the file (a role, another user's id) | Authors come only from the encrypted section, each field checked |
| 7 | Low | A note with no locale was judged by the locale with the most versions, not the default locale | The environment's default locale |
| 8 | Low | Reading notes wrote to the database, and a lost anchor never came back | Worked out on read, stored nowhere |
| 9 | Low | One failing address stopped the mail to the rest; "no email was sent" was shown when some were; nothing bounded mail to one person | Each address on its own; honest wording; 10 an hour per person |
| 10 | Low | An unknown query parameter was refused | Ignored |
| 11 | Low | Admin UI: own notes recognised by address, not id; no way to delete a reply; a small touch target; oneself in the picker | Fixed |
| 12 | Low | Statements in the spec, changelog and docs that the code did not do | Corrected |
| 13 | Low | Tests that proved less than their titles | Rewritten; tests added for all of the above |

Left as they are: the 500 and 200 limits are checked before the insert, so two requests at the same instant can
exceed them by one; a key's id (never the key) is visible as an author's `id`; after a key is rotated, a script
can no longer edit the notes its old key wrote.
