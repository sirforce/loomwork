# 074: Importer for a blog export file

Status: implemented. Item 9 of [065](../065-handoff-workflow-security-content.md).

## Summary

Loomwork moves content between its own environments, and could not bring a site in from elsewhere. This adds an
importer for the **blog export file**: the XML (RSS 2.0 with export namespaces) that the most widely used blogging
platform writes from its "export" tool. An Admin uploads the file, reads a report of what would happen, and only
then starts the import, which runs as a background job with progress, cancel and a final report.

The platform is named nowhere: the UI and docs say "blog export file". The namespace URIs in the parser are the
format's own.

## Flow

1. **Upload** (`POST /v2/admin/imports/blog/`, the file as the request body). The file is read as a stream and
   never stored: what it holds is turned into prepared rows (one per author, term, media file, post and page),
   and the answer is the **report**. Nothing is written to content.
2. **Report** (`GET /v2/admin/imports/{id}/`): counts per type; what is skipped and why (comments, menus,
   trashed items, other post types); authors and who they would be matched to; slug conflicts and what each
   becomes; items already imported before (they will be updated); shortcodes and embeds found; media to fetch and
   media on other hosts that will not be fetched; redirects to make; items that cannot be imported and why.
3. **Start** (`POST /v2/admin/imports/{id}/start/`) with the choices: `status` (`draft`, the default, or `keep`),
   the author mapping, `media` and `redirects` (both on by default).
4. **Run:** a job (`content-import` queue) works through the rows in order: authors, categories, tags, media,
   posts, pages (parents first). Progress is on the import. **Cancel** stops it after the item in hand; what was
   imported stays, and starting the same file again carries on.
5. **Final report:** per item what was created, updated, skipped or failed, with the reason.

Until an import completes, its rows hold what was read (the text of drafts and private posts, authors'
addresses). When it completes they are cleared at once (titles, statuses and messages stay for the report), and
the report is deleted after 30 days. An import that is never started, is cancelled or stops is deleted after 7
days. At most five imports can wait to be started in an environment.

## Mapping

| In the export | Becomes |
|---|---|
| Post | A post: title, body, summary (the excerpt), author, categories, tags, featured image, original publish date when its status is kept |
| Page | A single page (`page_type` none) with fields `title`, `body`, `summary`, `featured_image`. **Hierarchy becomes the path:** a page `team` under `about` gets the slug `about-team` (slugs have no slashes) and a redirect from `/about/team` |
| Category, tag | A category or tag with its name; matched by slug |
| Author | Matched to an existing author by email, then by slug; otherwise created. The Admin can map each to an existing author before starting |
| Attachment | A media file, downloaded from the source site (below). Its address is replaced in the text of posts and pages, sized variants included (`photo-300x200.jpg`) |
| Featured image | The post's `featured_image`, when the attachment was imported |
| Old address | **A redirect** from the path of every imported post and page to its new address, when the two differ. An address that is only a query (`/?p=12`) cannot be redirected and is counted. **Never over anything:** not from an address other content here has, not over a redirect that is there. The report lists them first |
| Comment | Skipped, counted. Nothing of a comment is kept |
| Menus, revisions, other types | Skipped, counted by type |
| Trashed items | Skipped, counted |

- **Status.** By default everything arrives as a **draft**. With `status: "keep"`, `publish` becomes published
  with its original date; `draft`, `pending`, `future` and `private` stay drafts. An item that had a password is
  always a draft, and the report says so (the password is not read).
- **Slugs** are made safe (`a-z`, `0-9`, `-`). When a slug is taken by content that did not come from this
  source, the import uses `slug-2`, `slug-3`, … and says so.
- **HTML** goes through a sanitizer with an allow-list: scripts, styles, forms, iframes, objects, event
  attributes and every scheme but `http`, `https`, `mailto` and `tel` are removed. Classic text without
  paragraphs gets them (blank lines become paragraphs). Titles and names are text: markup in them is removed.
- **Shortcodes.** `[caption]` becomes a figure with a caption. Every other shortcode is left as text and listed
  in the report with a count, as are embeds that were removed.
- **Limits of a post:** a body over 100,000 characters (the API's own limit) cannot be imported and is reported.

## Re-runs

Every imported post, page and media file keeps the source's id for it (`importRef`: `blog:<host>:<id>`). A second
import of the same site matches on it and **updates** instead of adding. Authors, categories and tags match by
slug. What has not changed is not written. **What is live does not change:** a change to a published item
goes in as a draft over it, and its author, categories and tags are left as they are here. The reference is
carried in packages (`import_ref`), so a copy of the environment behaves the same.

## Media

Fetched by the job through the outbound guard (no private addresses in production), and only from the **source
site's own host** (with or without `www.`, http or https). A redirect is followed only to that host, at most
three times. The source host must be a public site name (no address in numbers, no `localhost`, no name of an
internal network). Files on any other host are not fetched, and are listed. Size and type as for any upload
(10 MB images, 25 MB documents, 100 MB video; the extension allow-list), and the bytes must be what the
extension says (content sniffing). At most 5,000 files and 2 GB an import. A file that fails is reported, and the content keeps its old
address.

## Safety

- **Parser:** streaming (`saxes`, ISC). A document type declaration ends the read, so there are no entity
  declarations: no entity expansion and no external entities. Only the predefined entities and numeric
  references are understood. Limits: 100 MB a file, 2 MB of content and 2,000 characters of any other text per
  item, 200,000 entries, depth 24.
- **A guard before the parser.** The parser builds a whole tag, attributes and all, before it reports
  anything. Every piece of the file passes a small scanner first, which bounds one tag (8 KB), one comment, one
  run of text and the depth, and refuses a declaration; a piece that breaks a limit never reaches the parser.
- **Nothing that can be made slow.** The text treatment walks its input once; there are time budgets in the
  tests for text built to trip a pattern.
- The file is never written to disk or to media storage (which is public).
- Every value is validated like normal input: content is created through the same services as the API's own
  writes, so slugs, lengths and locales are checked, and **hooks fire for each item**: a gate can refuse one, and
  it is then reported as failed with the gate's message.
- Admin only. Every route is audited; the job records `import.completed`, `import.cancelled` or `import.failed`
  with counts.

## API coverage

| Capability | Route | Role |
|---|---|---|
| Upload and get the report | `POST /v2/admin/imports/blog/` | Admin |
| List imports | `GET /v2/admin/imports/` | Admin |
| Report and progress | `GET /v2/admin/imports/{id}/` | Admin |
| Per-item results | `GET /v2/admin/imports/{id}/items/` | Admin |
| Start | `POST /v2/admin/imports/{id}/start/` | Admin |
| Cancel | `POST /v2/admin/imports/{id}/cancel/` | Admin |
| Delete an import that is not running | `DELETE /v2/admin/imports/{id}/` | Admin |

All with a write key. The Admin UI (**Settings → Import**) calls these routes.

## Decisions (agent)

- The file is the request body (`application/xml`), not a multipart form: it can be streamed into the parser
  without being held.
- Pages become single pages with a small fixed set of fields. A site that wants them in a page type can move
  them afterwards.
- Redirects are made for drafts too: when the content is published its old address already works.
- Media is fetched by the job, not at upload, and only from the source host.
- An import belongs to the environment; any Admin of it can see, cancel or delete it.
- **An update to something already published goes in as a draft on top of it.** A second import must not change
  what visitors see without someone looking.
- **One run at a time per import.** A job can be delivered twice (a stalled worker, a retry). Each run takes the
  import under its own id and keeps a heartbeat; a second delivery finds it busy, leaves, and looks again
  later; it takes over when the first has been quiet for ten minutes. Each row is claimed before it is worked.
  A row a dead run had begun is worked again as a retry, and takes up what that run made (same slug, no
  reference yet, made since the import started) instead of making it twice. A file the dead run had stored may
  be stored twice.
- An import that stops (out of retries, an error outside any item, a day of silence) is `failed`, is recorded
  as `import.failed`, and can be started again.
- Categories and tags are made by the importer with their real names (the post service would name them from
  their slugs). Authors are made by the importer too: there is no route that makes one with a key (recorded in
  the handoff as a gap of its own).
- Old page addresses are redirected to `/{slug}`, the address a single page has here.

## Known limits

- Imports run one at a time per worker: a large one (5,000 files) makes other environments' imports wait.
- A post's local date is read as UTC when the export has no UTC date for it (unpublished drafts).
- Markup inside a title element (not escaped) is not read; the title is then taken from the slug.
- A reply to "which redirects" is a sample of 200 in the report; the count is exact.
- Outside production the outbound guard does not refuse private addresses (as for webhooks and media from a
  URL); the rule that the source host is a public site name holds everywhere.
- A client that stops sending in the middle of an upload holds its request until it disconnects.
- Media uploads over 10 MB through the Admin UI are cut by the Admin's middleware (see the handoff): older than
  this spec, and not fixed by it. The export upload has its own path around that.

## Found by the checks

- **Large uploads through the Admin UI are silently cut at 10 MB**: the framework holds a request body that
  passes its middleware and truncates it beyond a default limit, and the middleware also refuses a body that is
  not JSON. The export upload is therefore the one path left out of the middleware; the content proxy runs the
  middleware's checks for it and streams the body on, holding none of it.
- **A large file refused partway got no answer**: the server replied and the connection was cut under the
  sender, who saw a network error instead of the reason (found by the fresh-install proof, over a real
  connection; injected requests do not show it). The rest of a refused upload is now read out and thrown away
  before the answer goes.
- Two deliveries of one job worked the same rows at once (a duplicate author, a missing post): hence the run
  lock above.
- A cancel that arrived during an item lost that item from the counts.
- Markup in an author's display name became a first and a last name after it was split; names are now made
  text before they are taken apart.
- A classic post with a caption got no paragraphs, because the caption had become a block.

## Independent review

A separate agent that did not write the code reviewed the change before the commit, and ran the pure functions
against inputs of its own. Verdict: not ready, for the first four. Everything below was fixed, with tests, before
committing, or is listed under "Known limits".

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | A tag with megabytes of attributes: 2.2 GB of heap and a process blocked for 23 seconds from one upload (the parser builds the whole tag first) | A guard scans every piece before the parser and bounds tags, comments, runs of text and depth |
| 2 | High | The caption conversion was quadratic: a 400 KB text made to trip it took 54 seconds, a 2 MB one minutes | Rewritten as one walk of the text; time budgets in the tests |
| 3 | High | Redirects could take over a live page here (old `/about` → the imported `about-2`), overwrite or delete redirects someone made, and were not shown beforehand | Made only where nothing is; listed in the report; `recordMove` is not used |
| 4 | High | The upload route's body limit let a 100 MB JSON body be read whole before the key was checked | The route has no body limit of its own; the stream is bounded by the parser |
| 5 | Medium | Importing again changed a published post's author, categories and tags at once | Left alone for what is published |
| 6 | Medium | Importing again wrote a draft over every published item, changed or not | Unchanged items are not written |
| 7 | Medium | An item worked twice (a crash between making it and marking it, a takeover) was made twice as `slug-2` | Rows are claimed; a retry takes up what was made; the quiet window is ten minutes with a heartbeat before each fetch |
| 8 | Medium | A failed import could not be started again, was never recorded as failed, and one that went silent stayed "running" | `failed` can be started again, is audited, and the daily clean-up marks a day of silence |
| 9 | Medium | The Admin's body limit had been raised to 105 MB for every route, before sign-in | Reverted; the upload is streamed around the middleware, with its checks run in the proxy |
| 10 | Medium | Deep nesting kept the parser busy after the limit was hit (minutes for one large piece) | Depth is checked by the guard, before the parser |
| 11 | Medium | Paragraphing broke code samples and lists in classic posts | Text with any block markup is left as it is |
| 12 | Medium | No cap on the total of fetched files; a second delivery could sit in the only worker slot for half an hour | 2 GB an import; a busy import is left at once and looked at again later |
| 13 | Medium | Replacing file addresses cost one scan per file per post (hours for a large site), missed `www.` variants and matched past the end of a name | One walk of the text with a lookup; exact names; either spelling of the host |
| 14 | Medium | "Add as a new author" was ignored when someone here had the same address | Sent and honoured as such |
| 15 | Medium | What an import read was kept 30 days after a cancel or a stop; no cap on waiting imports; the reference was lost in a copy | 7 days; five waiting; `import_ref` in packages |
| 16 | Low | The source host could be an address in numbers or an internal name | A public site name only |
| 17 | Low | A bad escape in a file's address was logged as an unexpected error | Read as it came |
