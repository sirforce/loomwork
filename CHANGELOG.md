# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Spec Implementation Tracking

When implementing specifications:

1. **Before Implementation**: Spec files are in `specs/`
2. **During Implementation**: Follow TDD - write tests first, then implementation
3. **After Implementation**: When a spec is fully implemented and tested:
   - Update this CHANGELOG with all changes under the spec heading
   - Move the spec file to `specs/implemented/`
4. **Verification**: Run all tests to confirm implementation is complete

### Implemented Specs

**CMS API (001-018)**
- [x] **001** - Project Setup and Architecture
- [x] **002** - Database Schema
- [x] **003** - Authentication
- [x] **004** - Pages API
- [x] **005** - Collections API
- [x] **006** - Blog Posts API
- [x] **007** - Media API (R2 + Imageflow)
- [x] **008** - Webhooks
- [x] **009** - Feeds API (RSS, Atom, Sitemap)
- [x] **010** - Admin Dashboard API
- [x] **011** - Async Job Processing (BullMQ)
- [x] **012** - Localization
- [x] **013** - Version History
- [x] **014** - Content Scheduling
- [x] **015** - Content Workflow
- [x] **016** - Preview URLs
- [x] **017** - Bulk Operations
- [x] **018** - Monitoring & Observability

**Admin UI (019-032)**
- [x] **019** - Admin UI Overview
- [x] **020** - Admin UI Architecture
- [x] **021** - Multi-Tenant Schema
- [x] **022** - Admin Authentication
- [x] **023** - User Management
- [x] **024** - Tenant & Environment Management
- [x] **025** - Content Management UI
- [x] **026** - API Key Management
- [x] **027** - Audit Logging
- [x] **028** - Development Environment Setup
- [x] **029** - Theming & Branding
- [x] **030** - Deep Linking & Collaboration
- [x] **031** - Super Admin Reporting
- [x] **032** - Backup & Restore

**Cross-Cutting (033-037)**
- [x] **033** - API Documentation (OpenAPI 3.1 + Scalar)
- [x] **034** - API Key Rotation
- [x] **035** - Security & Access Control
- [x] **036** - Admin UI Guidelines
- [x] **037** - Integration Testing

**Open Source Launch (038-051)**
- [ ] **038** - Open Source Launch Roadmap (planning document; tracks the launch)
- [x] **039** - SEO, Social Sharing, Structured Data and AEO
- [x] **041** - Storage Adapters
- [x] **049** - Environment Provisioning and Content Isolation
- [x] **050** - Content Export, Backup and Restore
- [x] **051** - Identities for Workflow, Bulk and Preview Routes
- [ ] **052** - Launch, Live Demos and a Dogfooded Website
- [x] **053** - Form Builder, Submissions Workflow and Reporting
- [ ] **054** - AI Agents and MCP for Implementors
- [ ] **055** - Implementor Tooling, Starter Features and the Conversion Site
- [x] **056** - Complete Audit Logging and Retention
- [x] **057** - Commerce: Catalog, Cart, Hosted Checkout and Orders
- [x] **058** - Showcase Operations
- [x] **059** - Showcase Demos: Event DJ and Product Launch
- [x] **060** - Site Themes
- [x] **061** - Notification Banners
- [x] **062** - Social Links and Sharing
- [x] **063** - Media Metadata and Discovery

**Workflow, security and content (065 handoff: 066-077)**
- [x] **066** - Form Variables and Step Outputs
- [x] **067** - Process Hooks: Code Modules and HTTP Gates
- [x] **068** - Form Dispositions: Email Action Links, Outcomes and Approval Chains
- [x] **069** - Two-Factor Sign-In, Magic Links and Sign-In Captcha
- [x] **070** - Generated Share Cards
- [x] **071** - Review Notes on Drafts
- [x] **072** - SEO Variables
- [x] **073** - Members-only Content
- [x] **074** - Blog Export Importer
- [x] **075** - Versioned Documentation Workspaces
- [x] **076** - Stale-Draft Protection, Editing Presence and Edit Locks
- [x] **078** - Copy and Sync Between Environments
- [x] **079** - Content Model Editor, Component Library and Model History
- [x] **080** - Form Endings with Content, and Endings on a Page
- [x] **081** - File Uploads in Forms on Sites
- [x] **082** - The Life of a Form Upload: Purge, Reconcile, Expire, Safer Downloads
- [x] **083** - Version History, Scheduling and Preview Links in the Admin UI

---

## [Unreleased]

### Spec 083, step 3: preview links in the Admin UI, and the page they open

**Deploy note.** No migration. Deploy the **API and the Admin UI together**: the preview page calls two routes
this release adds. To have links open the new page, **remove `PREVIEW_BASE_URL` from the API's settings** where it
is set to the API's own `/preview` (earlier deployment templates set it so; the templates in `deploy/` no longer
do), and make sure the API has `ADMIN_PUBLIC_URL` (the templates already set it). While `PREVIEW_BASE_URL` points
at the API, links keep opening the API's JSON, the card says so, and a team link cannot be made in the Admin UI.
Links made before keep working at the address they were given, and at the new one. No new setting. The Admin UI
needs what it already needs for its content proxy: `CMS_API_URL`, `PROVISIONING_SECRET`, `BETTER_AUTH_SECRET`.

**Changed for API users** (the TypeScript and .NET clients, the CLI and the MCP tools do not use preview links):

- `preview_url` is `<ADMIN_PUBLIC_URL>/preview/<token>` when the API knows the Admin UI's address and
  `PREVIEW_BASE_URL` is not set. The same token still answers at the API's `/preview/<token>`.
- `GET /v2/preview/{id}/content/` needs the Editor role (was Viewer). A team link is opened with its address:
  `POST /v2/preview/open/`.
- A Viewer's reads of links have `preview_url: null` and `address_withheld: true`.
- Making a link is refused (`400`) for a `version_number` or `locale` the item does not have, for a
  `version_number` without `locale` when the item has several languages, and for a `password` on a
  `login_required` link. Before, the first two made a link that answered `404`, and the password was stored and
  never asked for.
- The links of an item in the trash answer `404` (before, feedback could still be left on them).

**Added**

- **Preview links card** in the page, post and collection item editors: the item's links with who may open each,
  what it shows, when it expires, how often it was opened and who made it; **Copy link** (with the address shown
  selected when the browser does not allow copying), **Open**, **Views** (who opened it, when, and their response)
  and **Delete**; three in the card, the rest and the expired ones in a dialog. **New preview link…**: anyone with
  the link (with an optional password, shown only while typed), people on a list (off, with the reason, where the
  environment cannot send email), or team members; expiry of 1, 7, 30 or 90 days; the newest draft or one
  version; a title and a message; and a sentence that says what is handed out, to whom, until when, members-only
  content included.
- **The preview page**, `/preview/<token>` on the Admin UI: says it is a preview and not the site, names the item,
  the version and the language, shows the sender's title and message and the fields as text, asks for the
  password or the emailed code, and takes the reviewer's response. For a team link it asks to sign in, and shows
  the draft to a member of the link's environment only. Light and dark, phone width, keyboard and screen reader.
- API: `opens`, `locale` and `address_withheld` on a link; `meta.can_email` and `meta.most` on the list;
  `model` and `preview.pinned` in what a link shows; `POST /preview/{token}/unlock/` (checks a password without
  reading or counting a view); `POST /v2/preview/open/` and `POST /v2/preview/open/feedback/` (a member, with the
  link's address in the body); an internal look-up for the Admin UI.
- Audit: `preview.link.created` says what kind of link, whether it has a password and how many people are on its
  list; `preview.link.opened` (a team member), `preview.password.checked`.

**Security**

- The preview page is the only page of the Admin UI that shows content without a session. Only its exact
  addresses are open; it reads only the API's public preview routes, from the server; it uses no Admin session
  except for a team link, after the API has said the link needs one. Every answer is `no-store`, `noindex`,
  `no-referrer` and unframeable, under a content policy of its own (pictures only from this site and the
  installation's media storage).
- Stored content is shown as text: no markup, no links, and no picture from another host (so opening a preview
  tells no third party who opened it).
- A password or a code is never in an address. What a reviewer has shown is kept in a sealed cookie that scripts
  cannot read, sent only to that link's address, for twelve hours at most.
- The page's forms accept only JSON from the same origin.
- A link's address is withheld from Viewers by the API. A sign-in for a team link does not carry the link in the
  sign-in page's address.
- Reviewers are rate limited each by their own address, which the Admin UI signs for the API.

**After review**

*Deploy note.* One migration, `20270114000000_preview_reviewers` (additive: `PreviewLink.fromName`,
`PreviewView.viewerName`, `PreviewVerificationCode.visitor`, and the table `PreviewGuess`). The worker does not use
these tables. On the **Admin UI** set `ADMIN_TRUSTED_PROXY_HOPS` to the number of proxies in front of it (see
`deploy/README.md`): without it the preview page names no reviewer to the API, and all reviewers share one rate
limit and lock.

- **Security.** The reviewer's address is read as the entry of `X-Forwarded-For` that many proxies from the right,
  never the leftmost (which the caller writes), and not at all when the setting is unset. Wrong passwords and
  wrong codes are counted per reviewer, before they are compared, so guesses sent at once cannot share a turn: ten
  in a row lock that reviewer for fifteen minutes and nobody else; a hundred wrong passwords from everyone lock
  the link. Somebody else's wrong codes, or somebody else asking for a code, no longer use up a reviewer's tries
  or end their code; an address is sent at most ten codes a day for a link, a link at most a hundred.
  `verify-email` answers before it does any work. A trashed item's link sends and checks no codes. The preview
  page's sign-in detour sets its cookie only for a link that needs a sign-in; a session without a token, or one
  ended elsewhere, is not a session; a request body is cut off at 8 KB before it is read; pictures are shown only
  from under the media storage's own address and folder. Reviewers' entries in the audit log are bounded per
  link (200 in ten minutes).
- **Changed for API users.** `verify-email` and `verify-code` answer `404` for an unknown link (as opening it
  does). `verify-code` answers `429` to a reviewer who entered ten wrong codes in a row. A Viewer's reads have an
  empty `allowed_emails` (with `people_count`) and views without who viewed or what they wrote
  (`reviewers_hidden`). New: `from_name` when making a link, `preview.from` in what a link shows; `name` and
  `response_id` on feedback, which answers `response_id`; `responses` on a link; `meta.opens` and
  `meta.team_links` on the list. A pinned version of a collection item is shown under the title it had.
- **The preview page.** After the link has let a reviewer in it says who it is from, by name; before that it says
  nothing of the item or the sender. A response says how it is signed; an anonymous reviewer may give a name, and
  can change their own response from the same browser. Where a link in the text leads is written out; pictures
  are captioned or said not to be shown; rows and sections are lists; empty fields are named in one line; the
  item's language is marked. The code gate has "I already have a code", takes a pasted code with whatever is
  around it, and says what to do when no email comes. A lock says the time it ends. Each state has its own page
  title. End states show a way on ("Try again", "Sign out and use another account").
- **The card.** Rows show responses; **Views and responses** starts each row with what it is, and for a list shows
  each person and whether they have opened the link. Untitled links are named by kind and day. A new 7-day link
  says "Expires in 7 days". The made state says what to do next for each kind (nobody is emailed). **Generate**
  makes a password. Copying and deleting inside the list of all links is confirmed there. Field errors go when
  the field changes. Motion is reduced for people who ask their system for it.
- The History tab's View shares the value rendering: there too, where a link leads is written out, scripts and
  style sheets in rich text are left out, and headings keep their weight.

**Not in this step:** a list of every link in an environment; changing or extending a link; a preview on the
tenant's own site; the titles of referenced items on the preview page (a reference is "A linked page").

### Spec 083, step 2: scheduling in the Admin UI

**Deploy note.** Two migrations (`20270112000000_schedule_who_and_why`: two nullable columns on `ContentSchedule` and
the state `FAILED`; `20270113000000_schedule_runs`: `claimedAt` and `attempts`). Deploy the **worker and the API
together** with this release, and before anyone schedules with it: an older worker does not know the state `FAILED`
and would end a run that cannot be done as `CANCELLED`, without a reason; an older API cannot read a schedule in
the state `FAILED` at all (its database client does not know the value, and the read fails). A schedule can only
fail once the new worker runs, so with both deployed in the same release neither happens.

- **A Schedule card** in the page, post and collection-item editors: schedule an item for a date, a time and a time
  zone, optionally with a time to take it down; a sentence says exactly what will happen before it is confirmed;
  change and cancel; who scheduled it and for when; a "Scheduled" mark beside the status. When the time has come the
  card says what happened by itself, including **why a schedule could not run and what to do next**.
- **Content → Scheduled**: everything scheduled in the environment, soonest first, with a link to each editor,
  filters, and a notice when schedules could not run.
- **Changed: what a scheduled publish puts on the site.** It now does what Publish in the editor would do at that
  moment: the newest saved version goes live, in every language. Before, an item that was already on the site was
  only "switched on" again with the text published last, so scheduling saved changes did nothing. (The default for
  the spec's question 2; one function and one sentence to change if the owner decides otherwise.)
- **API: a run goes through the content services**, for every item: the checks (the content fits its type, in every
  language; the publish hooks, before and after), a version saved by "Loomwork", the webhook event (also on
  unpublish), and word to whoever has the item open. Before, a run on an item that had been published once wrote
  the row directly, with none of these.
- **API: a run holds its schedule.** Two workers run a schedule once; a schedule replaced or cancelled during its run
  is not lost or marked done; a run that cannot be done ends as `failed` and keeps `failure` (`reason`, `message`,
  `at`) on the schedule, where only the audit log knew before.
- **API: schedules say who made them** (`created_by`, `created_at`; masked for the read-only demo visitor), and the
  list says where each item is (`content`) and takes `status=upcoming`.
- **API: refused now.** A publish time more than a minute in the past or ten years ahead; a take-down time that is
  not after it; a time zone that is not an IANA zone (offsets used to pass); unknown fields; ids longer than 64
  characters; a schedule for an item in review (409 `REVIEW_OPEN`); cancelling a schedule that has nothing left to
  do (409 `NOT_SCHEDULED`). Times may carry an offset as well as `Z`. Making and cancelling need the Editor role.
- **An item moved to the trash is no longer scheduled**, and is not scheduled again when it comes back.
- **Fixed:** the Admin UI's content proxy read schedules with the read key, which the API refuses (every read was a
  403); a failed schedule in a complete backup was restored as one that is waiting, and would have run at once.
- **After two reviews (API):**
  - No environment can hold up another's schedules: every due schedule is reached each minute, in turn by
    environment, and a recurring schedule with nothing to do is looked at again at its next window instead of
    every minute. A window that does not end later in the day than it starts is refused.
  - A run claims its schedule in one write and publishes outside any transaction, so publish hooks may take as
    long as they need without the run being repeated. Replacing or cancelling a schedule while it runs answers 409
    `SCHEDULE_RUNNING`.
  - A run that fails for a reason that may pass (the database, a hook that did not answer) is tried 30 times, about
    half an hour, then ends as failed (`kept_failing`), recorded once. A hook that did not answer is no longer
    taken for a refusal.
  - A review opened after an item was scheduled stops the run (`review_open`).
  - When a publish of several languages stops after some went live, sites are told of those, and the schedule
    says which (`published_locales`). This also holds for a review's final approval and bulk publishing.
  - A schedule may only take an item down (`unpublish_at` alone, for an item that is on the site).
  - A schedule that could not run can be dismissed, and is settled by itself once its item was published since.
  - Time zones are accepted under any name the time zone database has for them (`Asia/Kolkata`, `Europe/Kyiv`),
    not only the one name this server's runtime lists.
  - The worker tells whoever has an item open of a scheduled publish. (Its saves reached nobody: the listener was
    registered by the API's routes only.)
  - A restored or synced schedule is checked like one made through the routes; a restored schedule that is already
    overdue does not run by itself (`arrived_late`).
  - What a hook said when it refused a run is hidden from the read-only demo visitor.
- **After two reviews (Admin UI):** the same sentence everywhere for what a schedule will publish; every time with
  its zone and, where it differs, your own time; a warning when a schedule is overdue; "Schedule…" beside Publish;
  the mark says when and leads to the card; marks on the Pages, Posts and collection lists; a reminder after
  publishing by hand; a take-down on its own; failures with the time they were meant for, what to do, and Dismiss;
  zones by city with their offset; the trash dialogs say what happens to a schedule; cancel from Content → Scheduled.
- Known: feeds are cached in the API process for up to five minutes, and a scheduled take-down in the worker does
  not clear that cache.
- Recurring schedules and "embargo" stay API-only; the guide now says what they do and do not do.

### Spec 083, step 1: version history in the Admin UI

- **A History tab** in the page, post and collection-item editors, beside Content and SEO: every version with what
  it is to the site (on the site, a draft, was on the site), who saved it and when, and the fields it changed by
  their labels; one version read in full; any two compared side by side, with what only one has marked. Values are
  shown in words (rich text by paragraph, files by name with a thumbnail, references, rows and sections with their
  fields), never as JSON.
- **Restore as a draft or publish.** A draft is the default and leaves the site as it is. Publishing says which
  fields change against what is on the site, and outside Development needs a tick. The editor then shows the
  restored content. Restore waits while the editor has unsaved changes or someone else holds the edit lock.
  Viewers read and compare; Editors and above restore.
- **API: a restore is a save like any other.** `base_version` in the body refuses it with `409 STALE_DRAFT` when a
  newer version was saved; two restores at once no longer fail with a 500; it tells webhooks (`*.published` or
  `*.draft`) and whoever has the item open; a restore that publishes supersedes the version that was live and no
  longer resets the day of first publication (a post kept losing its date); it needs the Editor role when a person
  is signed for; its new version lists the names of what changed, and the audit entry carries the version numbers
  and those names.
- **API: versions say more.** `saved_by`, `is_draft` and `live` on the list and on one version, `seo` on one
  version, and `seo.<name>` changes in a comparison. Who saved a version is masked for the read-only demo visitor.
- **Fixed:** the Admin UI's content proxy read versions with the read key, which the API refuses: every read of the
  history through the Admin UI was a 403.
- **After two reviews:** a restore that publishes is one transaction, checks the other languages of an item that
  is not on the site yet, shows the publish gate the SEO fields and tells the after-publish hooks; version numbers,
  languages and ids are bounded (a number too large was a 500). The History tab reads markup in one pass (hostile
  text could hold the page for seconds), shows dates as dates and references by title, marks differences with −
  and + and the words that changed, folds what is the same, says why Restore waits, and puts the keyboard where
  the reader is after every panel, dialog and restore.
- **Fixed:** the daily version clean-up could delete the version a site is shown. It kept versions marked
  `PUBLISHED`, and a version that went live by a restore is marked `RESTORED`; after fifty newer drafts the site
  would have fallen back to older text. The newest version that is not a draft is now always kept.
- The spec (`specs/implemented/083-content-history-scheduling-previews.md`) also sets out the screens for scheduling (step 2)
  and preview links (step 3), what their APIs need first, and the questions still open.

### Fixed after spec 082

- Forms on a local install were always refused with `TURNSTILE_FAILED` when the spam check used Cloudflare's
  testing keys and the environment had a site address: the testing keys always report `example.com`, which never
  matched the site's host name. A result that Cloudflare marks as made with a testing key is now accepted without
  the host name check. Real keys are checked as before.

### Packages 0.2.0, 24 December

- `@loomwork-cms/client`, `@loomwork-cms/forms`, `@loomwork-cms/mcp`, `@loomwork-cms/cli`, `create-loomwork-site` (npm) and
  `Loomwork.Client` (NuGet) are published at 0.2.0 with everything since 0.1.0 (18 December): specs 065 to 082.
- Astro starter: a dependency of its dependencies, `domutils`, is pinned to the patched 4.1 (a high advisory in
  earlier versions). A site made from the starter carries the pin.

### Website content, 25 December

- **www (`samples/loomwork-site`):** three videos join the `videos` collection and the tour (version history,
  scheduling a publish, preview links; thirteen in all), with seven screenshots in the media. The home page shows the
  version history video, the publishing feature describes the three screens and carries it, the roadmap marks
  spec 083 as done and keeps approval workflows and bulk operations as open, and a post, "Version history, scheduling
  and preview links in the Admin", describes them with what is not there yet. The set's media budget in the sample
  tests is 32 MB (the other sets stay at 25 MB), because it carries the product videos.

### Website content, 24 December

- **www (`samples/loomwork-site`):** two videos join the `videos` collection and the tour (the content model in the
  Admin UI; form endings and file uploads), with six screenshots in the media. The home page shows the content model
  video, the Content modeling feature carries it, the Forms feature lists endings and uploads, the roadmap marks
  both as done, and a post, "The content model in the Admin, and forms that take files", describes them. The contact
  form's ending now uses the visitor's answers and a button.

### Spec 082: the life of a form upload

- **Every upload is recorded** (table `FormUpload`, one migration), in the request that stores the file. An upload
  whose record cannot be written is taken out of storage again and fails.
- **A daily sweep** (`form-upload-sweep`, 04:40 UTC, `FORM_UPLOAD_SWEEP_SCHEDULE`) removes files that no response and
  no draft uses once they are older than `FORM_UPLOAD_GRACE_HOURS` (24 by default): files never sent, replaced, or
  left by an expired draft or a deleted form. Use is read from the answers each time. The file goes first, its record
  second; at most 500 removals per environment and run; one sweep per environment at a time.
- **Expiry:** the retention setting gains `form_uploads_days`. Files of older responses are removed, the responses
  stay, and the answer keeps name, type and size with `expired: true` and no `url`. Backups carry the setting, and a
  restore never shortens it.
- **Reconcile:** the storage drivers can list (`list(prefix)`, paged, S3 and Azure) and stream (`getStream`). A file
  in storage with no record gets one when a response or draft uses it and is removed after the grace time otherwise;
  a record whose file is gone is removed and the answer gains `missing: true`. `POST
  /v2/admin/forms/uploads/reconcile/` runs it for one environment (`dry_run` by default; Owner role; audited with
  counts). `GET /v2/admin/forms/uploads/policy/` says what is in force.
- **Deleting promptly:** deleting a form, and retention deleting responses and drafts, remove their files then and
  there. A draft's file that a kept response still uses is kept.
- **Safer downloads:** `GET /v2/admin/forms/:id/submissions/:submissionId/files/:field/` streams a response's file
  as a download with `nosniff`, a sandbox policy, `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`
  and `Cross-Origin-Resource-Policy: same-site`; refused with masked personal data. The Admin UI downloads through
  it and shows "Expired" or "Missing"; it no longer links to the storage address. Merge tags, emails and the CSV and
  JSON exports name the file and do not give its address. Uploads are stored with `Cache-Control: private, no-store`.
- **Form settings** in the Admin UI show the grace time, the expiry and the retention in force, read-only.
- **Guide:** "Forms" (what happens to a file, the reconcile route, the download), "Security" (the headers to add for
  `/form-uploads/` on the media host), "Backups" (a backup holds responses, not their files), "Deploying" (settings).

### Spec 081: file uploads in forms on sites

- **TypeScript client:** `forms.uploadFile(key, field, file, { filename?, visitorIp?, visitorUserAgent? })` uploads
  the file of one file field and returns `FormUpload` (`{ id, name, size, type, url }`), the field's answer in
  `forms.submit`. It sends multipart with the key and the client's own headers, and runs wherever `fetch`, `FormData`
  and `Blob` are. New types `FormUpload` and `FormUploadOptions`.
- **.NET client:** `Forms.UploadFileAsync(key, field, stream, fileName, ct)`, the same with a `FormVisitor`, and the
  record `FormUpload`.
- **API:** a file answer is accepted only when its file is in storage, not on the shape of its address: an answer
  for a file that was never uploaded, or was removed, is refused with "Please upload the file again", in a submission
  and in a saved draft. The size kept with the answer is the stored file's. When storage cannot be reached the answer
  is `503 STORAGE_UNAVAILABLE` and nothing is stored.
- **Guide:** "Forms" describes file fields on a site (`LOOMWORK_FORM_FILES`: `upload`, `demo`, `off`), the upload
  from your own code with both clients, and what is kept and removed.

### Spec 080, step 2: an ending on a page

- **Endings:** an ending can send the respondent to a page of the site, where its title, content and button are
  shown at the top, once. `page` names the page as a reference field does, `/v2/pages/<page type>/<slug>/`. An ending
  with both `page` and `redirect_url` is refused.
- **Form engine (`@loomwork-cms/forms`):** `Ending` gains `page`; new `parseEndingPage(page)`,
  `endingPageProblems(page)`, `isEndingPagePath(path)` (the check a site makes before it follows a path), the type
  `EndingPage` and the exported `PAGE_PATH`. `validateDefinition` checks the shape of `page`.
- **API:** the answer to a submission gains `ending.page`, `{ path, title }` or `null`, on every path that answers
  an ending. The page is looked for in the form's environment, published, in the site's default language; `path`
  comes from the page type's URL pattern as the SEO settings give it, and a renamed slug is followed through the
  site's redirects to the page that lives there. A members-only page is answered with an empty title. The public form
  definition carries `page`. A form in full now has `validation.warnings` beside `validation.errors`: an ending whose
  page is missing or not published is a warning and stops neither a save nor a publish.
- **Form builder:** the ending editor leads with "After sending": show the ending here, go to a page of this site
  (a page picker with search by title or slug, the page type beside each page and a mark on pages that are not
  published), or go to another address. Switching clears what belonged to the other choice, as one step that undo
  brings back. The preview says where the respondent lands.
- **Clients:** `FormEnding.page` and the types `FormEndingPage` in `@loomwork-cms/client` and the .NET client;
  `FormEndingDefinition.page`.
- **Guide:** "Forms" describes the page option and the new answer.
- Fixed (Next.js and Astro starters, www): after a form was sent, its fields stayed on the page above the ending.
- A link in an ending whose address was refused is shown as plain text, not as a link that goes nowhere.

### Spec 080, step 1: form endings with content

- **Endings:** an ending can have rich content (`body`) and one button (`button: { label, url }`) beside its title
  and plain-text message. The content may hold only `p`, `br`, `strong`, `b`, `em`, `i`, `u`, `a` (with `href`), `ul`,
  `ol`, `li`, `h3`, `h4` and `blockquote`, at most 10,000 characters; a link goes to an `http(s)`, `mailto` or `tel`
  address or to a path that starts with one `/`. Nothing existing is renamed or removed: `message` stays as the
  plain-text version and `redirect_url` still wins.
- **Form engine (`@loomwork-cms/forms`):** new `endingBodyProblems(html)`, `sanitizeEndingBody(html)`,
  `endingButtonProblems(button)`, `isEndingHref(href)`, `isEndingButtonUrl(url)`, `ENDING_BODY_TAGS`,
  `ENDING_BODY_MAX`, `ENDING_BUTTON_LABEL_MAX`, `ENDING_BUTTON_URL_MAX` and the type `EndingButton`; `Ending` gains
  `body` and `button`, and `validateDefinition` checks both. The check and the sanitizer read markup in one pass, with
  no DOM and no dependency. The sanitizer adds `rel="noopener noreferrer"` to links that leave the site.
- **API:** the answer to a submission gains `ending.body_html` (the content with merge tags filled in, values
  HTML-escaped, and the allowlist applied again) and `ending.button` (`{ label, url }`, values URL-encoded in the
  address); both are `null` when the ending has none, on every path that answers an ending. The public form
  definition carries `body` and `button`. Saving a form whose ending content is outside the allowlist is refused with
  `422` naming the ending and the tag or attribute; a button that is not usable is reported with the draft's other
  problems and refused when the form is published. A button's address may have merge tags in its path or query
  only: one in the scheme or the host is refused, so a visitor's value never chooses where the button goes.
- **Form builder:** the ending editor has Content (a rich-text editor with bold, italic, link, lists, heading and
  quote, and the merge-tag picker), Button (label, and a URL or path), "Plain-text message" in place of "Message",
  and a preview of the ending as a site shows it, with sample values. With a redirect URL, Content and Button say
  that they are not shown. The live preview shows the content and the button too.
- **Clients:** `FormEnding` in `@loomwork-cms/client` gains `body_html` and `button`, with the new types
  `FormEndingButton` and `FormEndingDefinition`; `FormEnding` in the .NET client gains `BodyHtml` and `Button`.
- **Guide:** "Forms" describes what an ending shows and the new answer.
- Form builder: an ending can be removed from its chip; the chips and the help say which ending is the fallback (the
  first without a condition, not the last). A condition's field has a row of its own, so its name can be read in the
  side panel.

### Spec 079: editing presence on the Content model screen

- **Who else has a page type, a collection or a component open** is shown on its screen in Settings → Content model,
  with the banner of the content editors. The first to open it edits; the others read until they **Take over**
  (Admins and Owners; Editors and Viewers see who is there). The one who was editing is told, and keeps what was not
  saved for when the turn comes back.
- **A save by one is told to the others at once.** With nothing unsaved, **Load the newest** shows it. With unsaved
  changes, the bar says they cannot be saved over the newer version and lists what discarding them loses, as after
  a refused save. A person's own save is not reported to them as someone else's.
- API: the presence routes of spec 076 for the content model, with the same store and service:
  `GET`, `POST` (heartbeat) and `DELETE` (leave) on `/v2/admin/page-types/{id}/presence/`,
  `/v2/admin/collections/{id}/presence/` and `/v2/admin/components/{key}/presence/`, with `take-over/` (Admin role,
  audited as `schema.<kind>.lock_taken_over`) and `stream/` (server-sent events). The thing is looked up in the
  caller's environment first on every route. The lock stays soft: `409 STALE_MODEL` is what protects a definition.
- The stream's `saved` event comes from every way a version of the content model is written (a save, a restore, an
  import, a sync), once that version is committed. It carries the version number and who saved; no definition.
- The read-only demo visitor is shown no address in presence, in the answers and on the stream. This now holds for
  the presence of content items too, which showed them.
- Presence ends when the tab is closed and before the environment is switched (in the content editors too), not
  only when the editor is left. Heartbeats on the content model do not ask for share cards to be redrawn.
- A screen whose page type, collection or component was deleted or renamed by someone else says so.
- Not built: a mark in the lists of Settings → Content model for what is being edited. It would take one more route
  that reads the presence of every type.

### Spec 079, step 7: second review before release

- **Content model screen:** unsaved changes are asked about on Back, when switching environment or workspace, and
  on Discard, and nothing typed right after a save or while the screen opens is lost. A stale save says so in the bar
  and lists what discarding would lose. Refusals read in the screen's own words. The count of pages or items links to
  the content, empty lists say what to do first, and creating, deleting and restoring ask once more outside
  Development. Focus follows what you did, and moves are announced to screen readers.
- **MCP:** `update_page_type` asks the API what a change does and saves nothing that touches content before
  `confirm: true` (it used to look at top-level fields only). New tools `update_collection`, `list_retired_fields`,
  `restore_retired_field` and `content_report`. `create_draft` accepts a page's `title` and incomplete drafts, and tool
  descriptions say what values of each field type look like. `components` of `update_page_type` now adds to the type's
  own components and never sends the library's back.
- **API reference:** the introduction, the error format and codes, rate limits and examples now describe what the
  server does (they described a job queue and an error shape that do not exist). Every route documents the shape of
  its errors; content model routes name their codes. The reference calls the server it is served from.
- `GET`, `PATCH` and `DELETE` of one page type or collection answer with a trailing slash too. Creating one answers
  with its `version`, count and dates.
- **`component_versions`** on page types. A `PATCH` whose `components` would change a component of the library has to
  send it back as read (409 `STALE_MODEL` otherwise): an old copy can no longer be taken for a change, and a change
  that was meant is no longer refused.
- A field that shows components cannot be removed while those components have retired fields in the type, nor a
  component's field while blocks of it are kept in a retired field (409 `RETIRED_FIELDS_INSIDE`): one of the two could
  not have been put back whole.
- Fields can be nested 10 levels deep at most (400).
- Clients: `schema.components()` (TypeScript) and `Schema.ComponentsAsync()` (.NET); `version` and `updated_at` on
  page type and collection schemas. `@loomwork-cms/forms` documents `checkContent`.
- Starters: a form with a required file field said nothing when Send was pressed (the starters do not take files
  yet). The field now shows its required mark and says the form cannot be sent from that site; an optional file field
  never holds a form up.
- Starters: `LOOMWORK_DEMO_FILES=true` shows a file picker for file fields as a demonstration. The file never leaves
  the browser and nothing is sent for the field; a required file field still cannot be sent. Off by default. The guide
  has an example of handling a file in a site's own route (Forms, "Handling files yourself"); no starter runs it.
- `pnpm showcase:reset` makes a backup with the media first, and resets the installation's own site only when named
  with `--own-site`.
- Sample packs carry origin keys: importing one again adds nothing. An environment filled from an older pack gets its
  media once more on the first import of a new pack; use Replace for that one import.
- `create-loomwork-site`: generated Next.js and Astro sites keep their font step; all eight sample sets can be chosen;
  the generated project has a README of its own.
- Fixed: a signed-in Editor or Viewer was refused creating, changing or deleting page types and collections only by
  the Admin UI, not by the API itself.
- Fixed: the answer to a stale save named who saved, also when personal data was to be masked.
- Fixed: blocks kept in a retired field did not follow a rename in their component.
- Fixed: putting a field back gave rows of a list that look the same without it the value of the last one, in versions
  saved since.
- Fixed: removing or renaming a field with the key `title` took the titles of pages with it.
- Fixed: after a restore that put a field back over a newer one of its key, a sync retired the field in the target.
- Fixed: a sync gave a new field the values of a removed one of the same key, when the type had changed otherwise.
- Fixed: a component key `constructor` was not held to the rules of the library.

### Spec 079, step 6: the Content model screen

- **Settings → Content model**: make and change page types, collections and components in the Admin UI. Add fields by
  type, drag them into order, set what each holds, and see the form as editors will before saving.
- Saving first shows what happens to content that exists, and asks once more outside Development.
- Removed fields can be put back or deleted for good, and versions compared and restored. Each field shows how many
  items fill it in.
- Admins and Owners change the model; everyone else can look.

### Spec 079, step 5: history of the content model

- **Every change to a page type, collection or component is a version**, with who made it, when and what changed. List,
  read and compare them at `…/versions/` of each.
- **Restore a version**, after a preview, with the content: fields get their old keys back and removed ones their values.
- `version` on page types, collections and components, and `base_version` when changing one: a change made to an older
  version is refused (`409 STALE_MODEL`) instead of overwriting someone's work. So is a page type sent with an older copy
  of a component.
- `GET …/usage/` for page types, collections and components: how many items have something in each field.
- A restore knows a field by its history, not by its key: values come back that were removed under a later key, and never
  those of another field that had the same key.
- Complete backups carry the history.
- **Upgrading:** there is a migration that keeps what is there now as version 1. It changes nothing else.

### Spec 079, step 4: a component library

- **One library of components per environment**, at `/v2/admin/components/`. Page types that offer a component share its
  definition: change it once, with a preview, and the content of all of them follows. Read it with any key.
- `POST /v2/admin/page-types/:id/components/:key/separate/` gives one page type a component of its own. A component's key
  can be renamed, in types and in the blocks of all content. Retired fields work as for types.
- **Copy and sync carries renames.** A key renamed in Development takes the content in Production with it when the type is
  synced, and a removed field is retired there. The preview says which. Components are a kind of their own.
- Packages and backups carry the library (`components`; one is picked with `component:<key>`). Older packages still import.
- MCP tools `list_components`, `create_component` and `update_component`.
- Fixed: in a list inside a component, a removed field left its values behind and a rename was refused.
- Fixed: a sync overwrote a page type, collection or author that had changed on both sides although "leave the target's"
  was chosen for it.
- **Upgrading:** there is a migration that fills the library from your page types. It changes no page type, no content and
  no answer of the API. Where page types had different definitions of one component, each keeps its own; see `differs_in`.
  A `PATCH` of one page type can no longer change a component that others share (`409 COMPONENT_SHARED`): use the new
  routes. Page types may show once as changed on both sides in Copy and sync, where they differ between environments.
  Older installations refuse packages that have a component library.

### Spec 079, step 3: a type changes together with its content

- **Rename a field's key and its values move with it**, in every version and language: `renames` on
  `PATCH /v2/admin/page-types/:id` and `/collections/:id`, also for fields inside repeaters and components. SEO settings
  that name the field and review notes about it follow.
- **A removed field is retired.** So is one whose type changes to one that cannot hold its values. The values leave the
  content and are kept: `GET …/retired-fields/`, `POST …/retired-fields/:fieldId/restore/`, and
  `DELETE …/retired-fields/:fieldId/?confirm=<key>` to delete them for good. Backups include them.
- **`POST …/:id/preview/`** tells what a change would do, with counts, and which items could no longer be published.
- Text becomes rich text, and one reference or file a list, without losing the value.
- The MCP tool `update_page_type` takes `renames`.
- Fixed: the API reference said that nothing in the content report is enforced.
- **Upgrading:** there is a migration. Removing a field used to leave its values in the API's answers; they are now
  retired at once. Restore the field if a site still reads it.

### Spec 079, step 2: content that does not fit its type is refused

- **Every save** refuses a field that the page type or collection does not have, drafts included. **Whatever goes
  live** is refused while anything does not fit: an empty required field, a number out of range, a choice that is not
  offered, a reference to nothing. The answer is `422 CONTENT_INVALID` with every problem, never a value, and nothing
  is changed in any language.
- It covers single saves, publishing by id, bulk publishing, approvals, schedules, restoring a version as published,
  package imports, and Copy and sync when content arrives live. A schedule is cancelled with an audit entry. Restoring
  a backup is never refused.
- A value stored before its field left the type does not block an item while it stays unchanged.
- A process hook's change that adds a field the type does not have is dropped, and the save goes on without it.
- `POST /v2/admin/import/` takes `allow_invalid: true` to import such content anyway.
- The editors list what is wrong above the form and keep what was typed; a refused publish used to replace the screen.
- Fixed: a schedule for an item that had never been published marked it published, while visitors got a 404. It is
  published like any other now, in every language. An item this happened to is mended by publishing it once.
- Fixed: "Unpublished changes" showed unchanged references as changed.
- **Upgrading:** requests that send fields the type does not have, or publish incomplete content, worked before and are
  now refused. Run `GET /v2/admin/content-model/report/?status=all` first: it lists the content that would be refused
  when it is next published. What is live stays live.

### References the editors overwrote with copies

#### Fixed

- **Saving in the page and collection item editors replaced references with copies of the content behind them.**
  The editors read content with references expanded and saved it back that way, so a page kept showing the text a
  linked item had that day, drafts and members-only items included. They read references as stored now.

#### Added

- **`POST /v2/admin/content-model/repair-references/`** finds such copies in every version of the environment's
  pages and collection items and puts the references back. Without `{"apply": true}` it only says what it would do.
  A copy whose original is not certain is listed and left alone.

#### Upgrading

- If content was edited in the Admin UI before this version, run the repair once in each environment.
- An integration that reads content, changes it and saves it back must read with `levels=1`.

### Spec 079, step 2 (first part): content checked against its type

Nothing is enforced yet: saving and publishing work as before.

#### Added

- **`GET /v2/admin/content-model/report/`** lists the pages and collection items that do not fit their type, each
  problem with its path (`sections[2].headline`): empty required fields, number limits, dropdown choices, missing
  or wrong reference targets, unknown fields and values of the wrong kind. Values are never repeated.
- **`POST /v2/content/:type/:id/validate/`** checks one item, or a change to it, without saving.
- `checkContent` and `contentReferences` in `@loomwork-cms/forms`: the rules, for the API and the Admin UI alike.

### Spec 079, step 1: page types the API keeps whole

#### Fixed

- **The page type routes dropped part of a schema.** The fields inside a repeater, the components a picker offers
  or a component field uses, and the component definitions themselves were removed without a word, while the
  request succeeded. They are kept now, on create and on update.
- **MCP tools**: `create_page_type` and `update_page_type` take `components` and nested `fields`;
  `update_page_type` no longer removes a type's components when it changes something else; `create_collection`
  takes repeaters, as the API does.

#### Changed

- **An unknown property in a page type or collection schema is refused** (400) with its path
  (`schema.fields[2].colour`), in the `seo` block too. It was dropped before, or, in a collection's fields, stored.
- **A reference to a component, collection or page type that does not exist is refused** (422). One the stored
  type already had is let through.
- Schemas are stored as sent: `required: false` and `multiple: false` are no longer added.
- Errors for an invalid type or collection are keyed by the full path, not only by `schema`.

#### Upgrading

- An integration that sends page types or collections may now get a `400` or `422` where the extra property or the
  missing reference was let through. The error names each one; nothing is saved until it is fixed.
- A collection that already holds an unknown property keeps working. The next save of its schema is refused until
  the property is taken out.
- A page type that was saved through the API or the MCP tools before may lack its nested fields and components.
  Send its schema again. Types that came in with a package import were never affected.

### Added

- **The Admin UI works on a phone and a tablet.** Below 1024 px the sidebar is a drawer behind a menu button
  (it closes on a link, on Escape and on a tap outside); the header names the section you are in; the workspace
  and environment have a row of their own on a phone; the account actions sit behind the avatar. On wide screens
  the sidebar folds down to icons from a button in the header (each link keeps its name as a tooltip and for
  screen readers) and stays the way you left it. Breadcrumbs from tablet width up. The licence and the source
  link moved from the sidebar to a footer on every screen. A "Skip to content" link, and `aria-current` on the
  active menu link.

### Fixed

- **Opening an item marked it as changed.** The editors saved by themselves three seconds after a page, post or
  collection item was opened (what had just been loaded was taken for a change), and the API recorded a draft
  version for a save that changed nothing on a live item. So every live item that was merely opened showed
  "Unpublished changes". Autosave now starts from what was loaded (also after Publish, Discard and "Use theirs"),
  and a draft save identical to the live version records nothing.

- **Reference fields in the page editor.** The picker could not list what a field points at, showed a list of
  references as one nameless entry ("pages /"), and its X cleared the whole list. It now reads the schema
  (`reference_type`, `page_type`, `collection_key`, `multiple`), lists the pages or collection items without
  typing, shows each selected one by its title, removes one at a time, and saves references as the content API
  stores them (a page's path, an item's id).
- **View Live** on a published page opened a path on the Admin UI's own domain. It now opens the page's address
  on the site (from the site address and the type's URL pattern), and says where to set the site address when
  there is none.
- **Content lists.** The status filter and the search worked on the ten rows on screen, so "Draft" could say
  "No pages found" above "Showing 1-10 of 16". Pages, posts and collection items now filter and search across
  every row, and the count and paging follow the filter.
- **Unpublished changes were hard to find and impossible to drop.** A saved change to a live item waits as a
  draft until it is published. The lists now mark such items ("Unpublished changes", also a status filter); the
  editor shows which fields differ from what is on the site, the live value beside the draft; and **Discard
  changes** goes back to what is live (`POST /v2/content/{type}/{id}/draft/discard/`, Editor role, audited).
  Nothing is deleted: the discarded draft stays in the version history. Editors' lists carry
  `has_unpublished_changes`.
- A page type made through `POST /v2/admin/page-types/` lost its fields' names (the route dropped `name`), so
  the editor showed inputs with no labels. The route keeps `name`, `description` and `placeholder`, and the
  editor names a field after its key when a schema has none. Text inputs are tied to their labels.

### Security

- **An unpublished post is no longer served by its address.** `GET /v2/posts/{slug}/` checked for a published
  version of the text but not the post's own status, so a post set back to draft without an edit was still
  returned to a read key. It now answers 404, like a post that does not exist. Lists, search, feeds and sitemaps
  already left such posts out; pages and collection items were not affected.




#### Spec 066 - Form variables and step outputs

Item 1 of the 065 handoff.

**Added**
- **Variables everywhere a pipeline step takes text**: `{answers.<field>}`, `{submission.id}`, `{form.key}`,
  `{steps.<step id>.output.<name>}`, `{review.<step id>.decision|comment|by}`, beside the existing `{field}`,
  `{all_fields}`, `{score}` and `{form_name}`. In `notify` `to` and `cc`, `review` reviewers and instructions,
  `assign` `to`, `update` status, disposition and tags, and a webhook step's address, headers and body. Conditions
  can test `$steps.<id>.output.<name>`, `$review.<id>.decision` and `$submission.status`.
- **One resolver in `@loomwork-cms/forms`** (MIT), with a function per destination (`resolveText`, `resolveUrl`,
  `resolveUrlPath`, `resolveJson`, `resolveHeader`, `resolveEmails`). The escape is chosen by where a value goes,
  never by the author; there is no namespace for settings, keys or the environment.
- **Webhook steps can design their request**: variables after the host, up to 20 headers, a JSON body filled value
  by value (a string that is only a variable keeps its type).
- **Step outputs**: `capture: { name: "data.items[0].id" }` keeps up to 10 values from a receiver's JSON answer
  (64 KB read, 2 KB per value) for later steps. Review decisions are kept the same way.
- **The designer**: the Tags button lists only what is valid at each step; webhook steps gain headers, a JSON body
  editor and captures; the test run shows what every field resolves to and takes sample captured values.
- **The dry run** (`POST /v2/admin/forms/{id}/pipeline/test/`) returns `resolved` per step and accepts
  `sample_outputs`.
- `GET /v2/admin/forms/{id}/pipeline/variables/`: the variables each step may use, the same list the designer
  shows (the dry run returns it for unsaved steps). The rules are in `@loomwork-cms/forms` (`variablesAt`).
- Timeline events `recipients_dropped` and `capture_failed`.

**Changed**
- Saving a form checks every variable. An unknown name, a step that cannot have run before this one, a variable in
  a webhook's host, a body that is not a JSON object, a reserved header or an invalid capture path is refused with
  the step and the reason. A bare `{word}` that is no field stays text in subjects and bodies. Every sample form
  pack and built-in template still saves, and renders the same with every field answered (regression test over
  all 23).
- A notify step whose recipients were given but were not addresses fails, and the timeline says what was dropped.
  With no `to`, or only variables that have no value, it goes to the form's default recipients as before.
- A review step with no valid reviewer waits, marked unassigned, for someone to decide it in the inbox.
- Text from variables has control characters removed, and a variable with no value leaves no gap (so a line with
  an unanswered field can differ by a space from before).
- The address of a pipeline webhook call is written to the timeline with credential parameters hidden.

**Fixed**
- **A person below Admin who saved a form overwrote its webhook signing secret with the text `[redacted]`.** The
  Admin UI hides step credentials from Editors, and the placeholder came back on save. Placeholders now mean "keep
  what is stored", for the signing secret and for credential headers, body values and query parameters; a
  placeholder with nothing stored behind it is refused. Variables in a step's address are no longer
  percent-encoded by an Editor's save.

**Security**
- Injection is tested in every destination: text that tries to break out of JSON, line breaks in headers and
  addresses, `javascript:` and host changes in URLs, lists and header-looking text in recipient fields, hostile
  and oversized receiver responses, and prototype names in capture paths and variable names.
- Step credentials are hidden from people below Admin in every response, in dry runs and on the timeline, by one
  list of names. A hidden credential is kept on save only while the step's address is unchanged, so it cannot be
  redirected to another server by someone who cannot read it. (Found by the independent review before commit.)
- A review cannot be skipped by leaving its reviewer field empty; `..` in an answer cannot change a webhook's path.

#### Spec 078 - Copy and sync between environments

##### Added
- **Copy to…** in the page, post and collection item editors: what is saved goes to another environment of the
  tenant, with the files it shows and anything it refers to that the other environment lacks. An Editor of both
  environments can do it; an Editor's copy always arrives as a draft and never brings a schedule or changes a type.
- **Settings → Copy and sync** (Admins and Owners): choose two environments, compare, tick what to bring, tick
  what to remove, choose for what changed on both sides, choose how content arrives (as drafts to review, the
  default into Production, or as it is in the source), preview, run. **Replace** beside a kind makes that kind
  a mirror of the source; **Replace all** does it for every kind.
- **Webhook event `environment.synced`**: one per run that changed something, with the source, how it
  arrived, counts and the kinds that changed (never content), so a site rebuilds or revalidates once.
  Into Production, or when anything is removed, the target's name is typed.
- **The comparison** says for each thing: not in the target yet, only in the target, changed in the source,
  changed in the target, changed in both, waiting as a draft, different, or the same, with the names of the
  fields that differ and never their values.
- **The preview** lists every price that changes (old and new), new variants and the stock they arrive with,
  products that have orders in the target, products that would be removed while a paid order still waits for
  them, and schedules whose time has passed (left behind unless ticked).
- **API** (write key; each environment answers for itself): `GET /v2/admin/sync/manifest/`,
  `POST /v2/admin/sync/compare/`, `POST /v2/admin/sync/package/`, `POST /v2/admin/sync/run/`
  (`dry_run`, `confirm`, `arrive`, `remove`, `replace`, `replace_all`, `resolutions`, `run_past_schedules`),
  `POST /v2/admin/sync/record/`. Errors: `409 SYNC_CONFLICTS`, `409 SYNC_IN_PROGRESS`, `409 NAME_TAKEN`,
  `409 SOURCE_CHANGED`, `422 CONFIRMATION_REQUIRED`, `422 NOT_A_SIBLING`, `422 PACKAGE_NOT_FROM_SOURCE`.
- **A lasting identity.** Pages, posts, collection items, media and review notes have an origin key that is the
  same in every environment they were copied to. Packages carry it (`origin_key`). A second copy updates what
  the first made, also a collection item without a `slug` field, also after a rename, and a file copied once is
  not copied again. Things that existed in both before are paired by name (or, for items without a name, by
  identical content) and the pairing becomes permanent when a sync runs.
- Version history comes with a thing the first time it is copied; review notes (with who wrote them) and
  schedules follow their content. Each banner and the theme are things of their own to tick.
- Docs: "Copy and sync between environments".

##### Changed
- An import that brings text identical to an item's newest version no longer adds a version (importing the same
  package twice left two).
- An export no longer carries a draft that was published since as "the draft": imported elsewhere it became
  the newest version, as unpublished changes nobody had made.
- Provisioning tells the API which tenant an environment belongs to (`tenant_id`). Installations set up
  earlier: `pnpm --filter admin provision:backfill`, or compare the environments once in the Admin UI.
- An import from another environment matches by origin key before name, and a page or post renamed in the
  source is renamed in the target when the new name is free there.

##### Security
- **Stock, orders, form submissions, analytics, audit entries, API keys, members, signing secrets, payment
  provider settings and the site address never move.** Stock in the target is kept for every variant it has.
- Only between environments of one tenant on one installation. A file's bytes are read from another
  environment's storage only when the database says that file belongs to an environment of the same tenant.
- A sync package is signed by the installation over its content and everything beside it, and is good for 24
  hours: a run takes nothing it cannot check, so nobody can hand the target content, history or review-note
  authors that the source did not send.
- A sync never matches by name on its own: a thing is the same thing by its key or by a pairing the comparison
  showed. A name in use by something else stops the run (`409 NAME_TAKEN`). (Found by the independent review:
  a new page could otherwise have landed on, unpublished and rewritten a live page with the same address.)
- One sync at a time into an environment; stock is read again inside the transaction, so an order paid while a
  sync was being prepared keeps its effect.
- A file that anything in the target still shows is not removed.
- Nothing only in the target is removed unless it is named or its kind is replaced. A form is never removed. A
  product that a paid, unfulfilled order holds is removed only after the preview has warned about it; the order
  keeps what it was placed with. Removed content goes to the trash.
- Things changed in the target since the last sync are never overwritten without a choice for each
  (`409 SYNC_CONFLICTS`).
- A backup of the target is made before a run. Each run is one audit entry in each environment
  (`environment.synced`, `environment.sync.sent`), with counts and no content; no per-item webhooks, hooks or
  emails are sent, only the one `environment.synced` webhook event.
- The Admin UI names the person to each environment with the role they hold there, signed for that environment.

##### Database
- `originKey` on `Page`, `Post`, `CollectionItem`, `Media`, `ContentNote` and `ContentNoteReply` (filled by the
  database for existing rows; unique per environment), and the `SyncBaseline` table (checksums of each side at
  the last sync). Additive: nothing is changed or deleted.

#### Spec 076 - Stale-draft protection, editing presence and edit locks

Item 11 of the 065 handoff.

##### Added
- **Stale-draft protection.** `PATCH` and `PUT` on pages, posts, collection items and doc pages take
  `base_version`, the version the save started from. When the item has a newer version in that locale nothing is
  written and the answer is `409 STALE_DRAFT` with who saved, when, and the names of the fields that changed. Of
  several saves from one version at once, exactly one is written (version numbers are unique per item and
  locale). A save answers with the new `version`.
- Preview reads carry `version`, `version_saved_at` and `version_saved_by`. Versions record who saved them
  (`savedBy` on the three version tables; additive migration).
- **Presence.** `POST` / `GET` / `DELETE /v2/content/{type}/{id}/presence/` and a server-sent event stream at
  `…/presence/stream/`: who has an item open, with `state`, `saved`, `lock` and `closed` events. Entries live in
  Valkey with a 30 second TTL under a key of environment, kind and item; changes are published so every API
  instance tells its own streams. A session belongs to who made it. `PRESENCE_STORE` (`redis` or `memory`;
  Valkey in production, memory elsewhere).
- **Edit lock.** The first Editor holds a soft lock that expires with their heartbeat. Others read.
  `POST …/presence/take-over/` (Editor) moves it, tells the previous holder, and is audited
  (`content.lock.taken_over`). Heartbeats are not audited.
- Admin UI: the page, post and collection item editors send `base_version` with every save (autosave, Publish
  and Unpublish included). A refused save opens a dialog with the differences and **Keep mine** / **Use theirs**.
  A banner shows who else is here, who is editing (read-only editor, **Take over**), and a save by someone else.
- The Admin proxy relays event streams as they arrive and ends them when the person is no longer a member.
- Docs: `website/src/content/docs/editing-together.md`.

##### Fixed before commit (independent review: 1 high, 6 medium, low items)
- A stale save on a page or collection item changed the item's status, address or access before it was refused.
  The row is now changed after the versions are written; a refused save changes nothing.
- A save that lost the race no longer leaves the live version marked superseded.
- Read-only editors: both tabs open, the rich text editor and Delete are off.
- Doc pages keep `version` for the documentation's version; the text's is `text_version`.
- The Valkey presence store is tested against a real Valkey, with two instances.

##### Changed
- Preview reads and the check both take the newest version by number (they took it by time).
- The database test helper that hands out ports tries the next one when a port is still held (a run straight
  after another failed at random with `EADDRINUSE`).
- A save that names no base, racing another, is tried again on top instead of failing with a 500.
- `base_version` is optional, so existing callers are unaffected.

#### Spec 075 - Versioned documentation workspaces

Item 10 of the 065 handoff. The lean version: workspaces, versions, a page tree, delivery and SEO.

##### Added
- **Documentation workspaces.** A workspace (`key`, name, maintainers, URL pattern, optional locales) has
  versions; a version (label, draft / published / archived, `indexable`) has a tree of doc pages. Exactly one
  published version is the latest: switched in one transaction under a row lock, with a partial unique index
  behind it. The first version published becomes the latest.
- **Doc pages are pages.** Title, body and summary, a slug, a parent and an order; drafts, history, scheduling,
  review, review notes, localization, SEO fields, share cards and visitor access work as for any page. They are
  in no ordinary page list or search, and not found at a page address by a site.
- **A new version is a copy.** `POST /v2/admin/docs/{workspace}/versions/` copies another version's pages (tree,
  newest text per locale, access, SEO fields) as drafts, all or nothing.
- **Delivery.** `GET /v2/docs/`, `/v2/docs/{workspace}/`, `/v2/docs/{workspace}/{version}/` (the tree) and
  `/v2/docs/{workspace}/{version}/{path}/` (a page with breadcrumbs, previous and next, and where it is in the
  latest version). `latest` in place of a label is the latest version.
- **Search engines.** The latest version is canonical and indexed; an older version's pages are `noindex` and
  point at the same path in the latest (a version marked `indexable` is indexed and is its own canonical). The sitemap and `llms.txt`
  list doc pages at their docs addresses, and only those anyone can reach.
- **Roles.** Viewers read; Editors write pages; a workspace's maintainers (Editors named on it) and Admins manage
  versions; Admins manage workspaces. Maintainers are checked against the environment's members when set.
- **Two-stage review.** `POST /v2/admin/docs/review-workflow/` installs "Documentation review" (content, then
  technical) as a definition of the existing workflow engine. Installing it twice changes nothing.
- Routes under `/v2/admin/docs/` for all of it, each audited (`docs.workspace.*`, `docs.version.*`,
  `docs.page.*`, `docs.review_workflow.installed`).
- Packages and backups carry workspaces and versions (`docs`) and each page's place (`doc`). Maintainers stay
  behind. A doc page keeps its slug as a page on import when it is free, so history, schedules and notes in a
  backup still find it.
- Admin UI: **Content → Docs** (workspaces, versions and their actions, the page tree with move, re-parent, add
  and delete). The page editor shows a doc page's three fields and where it is.
- Clients: `docs.workspaces`, `docs.workspace`, `docs.tree`, `docs.page`, `docs.pageOrNull` in
  `@loomwork-cms/client`; `Docs.WorkspacesAsync`, `WorkspaceAsync`, `TreeAsync`, `PageAsync`, `PageOrNullAsync`
  in `Loomwork.Client`.
- Docs: `website/src/content/docs/versioned-docs.md`.

##### Changed
- The page routes refuse to rename a doc page (its slug as a page is made from its version and its name there);
  deleting one through any route moves the pages under it up.
- `SeoItem` takes `noindex` and `canonical_path`, so something other than a content type can place an item.

##### Fixed before commit (independent review: 2 high, 8 medium, low items)
- The Admin UI's proxy let only Admins reach the docs routes; Editors and Viewers now can, per the roles table.
- Delivery reads no longer load page histories: titles and summaries for the tree, one page's text for a page.
- Pages are written in the documentation's default locale, not `en` by habit; a locale it does not have is refused.
- Imports check the tree (loops, depth, page types, a latest among published versions); a restore rebuilds
  workspaces and versions and keeps maintainers.
- Moves and version deletes run under the workspace lock; a doc page is a doc page from the write that makes it.
- A reference field cannot embed a doc page.
- The Docs screen publishes pages one at a time or all at once, and says how many are waiting.

##### Security
- A public doc page under a members-only (or draft) page is left out of the tree, the sitemap and `llms.txt`,
  and is not found by its path: its address has its parent's name in it. Found by the restricted-content route
  sweep, which now asks the docs routes too.

#### Spec 074 - Importer for a blog export file

Item 9 of the 065 handoff.

##### Added
- **Import a site from a blog export file** (the XML a blog's own export tool writes). Upload, read a report of
  what would happen, then start: posts, pages (hierarchy as slugs), categories, tags, authors (matched or added),
  media (fetched from the source site only) and a redirect from every old address. Comments, menus and trashed
  items are skipped and counted.
- Routes under `/v2/admin/imports/` (Admin): upload (`POST …/blog/`, the file as the body, up to 100 MB), list,
  report and progress, per-item results, start, cancel, delete. Admin UI: **Settings → Import**.
- Content arrives as drafts by default; `status: "keep"` publishes what was published, with its original dates.
- Runs as a background job (`content-import` queue) with progress and cancel; a cancelled import carries on when
  started again. Importing the same site again updates what is there (`importRef` on posts, pages and media).
- A streaming parser that reads no DTD: a document type declaration ends the read, so there is no entity
  expansion and no external entity. Imported HTML goes through an allow-list sanitizer.
- Hooks and webhooks fire for each imported item; a gate's refusal is reported for that item.
- Redirects are never made over a redirect that is there, or from an address other content here has; the
  report lists the redirects before any is made.
- Importing again writes nothing for what has not changed, and never changes what is live: a change to a
  published item waits as a draft, and its author, categories and tags are left alone.
- Packages carry `import_ref` for pages and posts, so a copy of an environment still updates on re-import.
- Admin UI: the upload is streamed through to the API (it is not held in the Admin's memory).
- Docs: `website/src/content/docs/import-from-a-blog.md`.

##### Dependencies
- `saxes` 6.0.0 (ISC) in the API: the streaming XML parser.

#### Spec 073 - Members-only content for site visitors

Item 8 of the 065 handoff.

##### Added
- **Content access.** Pages, posts and collection items take `access: { mode: "public" | "restricted", tags }`.
  A restricted item is visible to a site visitor who holds any of its tags. In force as soon as it is saved, for
  every locale. Returned on reads (`access`, `meta.access` on collection items) and by
  `GET /v2/admin/content-items/` (with an `access` filter).
- **Visitor claims.** A site signs a short-lived token for a visitor (`X-Loomwork-Visitor-Claims`: HS256, `sub`,
  `access`, `aud`, `iat`, `exp`, at most 15 minutes) and sends it beside its read or write key. Claims count only
  for the environment of that key. A token that is sent and is not good answers `401 VISITOR_CLAIMS_INVALID`
  with a reason.
- **The visitor signing secret**, per environment: `/v2/admin/visitor-access/` (status, make, rotate with a grace
  period, revoke the replaced one, remove). Shown once, stored encrypted, never exported. Admin UI: **Settings →
  Visitor access**.
- **Not found means not found.** Without a matching claim a restricted item answers the same 404 as a missing
  one, and is left out of lists, `meta.count`, search, `recent_posts`, next and previous posts, the product
  catalog, quotes and checkout, and the counts a read key gets from the content model. References to it from
  public content are removed at every depth and at `levels=1`.
- Feeds, sitemaps, `llms.txt` and `llms-full.txt` never hold a restricted item. Restricted items are `noindex`
  and get no share card.
- **Caching.** A response to a request with claims has `Cache-Control: private, no-store`; every response to a
  request with a key has `Vary: X-Loomwork-Visitor-Claims`.
- Hook `content:access:before_read` (gate and transform): once per request with claims; it can take access tags
  away, never add them, and a hook that fails leaves the visitor with none. Part of contract version 1 (38
  events). Content write hooks cannot change `access`.
- `@loomwork-cms/client`: `signVisitorClaims`, `client.withVisitor(claims)`, `visitorClaims` on read options;
  such requests are fetched with `cache: 'no-store'`. `Loomwork.Client`: `VisitorClaims.Sign`, `WithVisitor`,
  `ReadOptions.VisitorClaims`.
- Next.js starter: a working members example (`/members`, a demo sign-in, a signed session cookie, per-request
  rendering for signed-in visitors while everyone else keeps the cached pages). The other starters document it.
- Admin UI: a **Visitor access** card in the page, post and collection item editors, and a **Members only** mark
  in the content lists.
- MCP: `set_visitor_access` (asks first), `access` on `create_draft`.
- Packages carry each item's access. A package made before this leaves an existing item's access as it is, in
  every import mode.
- Saving `access` alone makes no version and publishes nothing.
- Docs: `website/src/content/docs/members-only-content.md`.

##### Changed
- A read key's `item_count` and `page_count` (content model routes) now count what that key could list. They
  used to include drafts and trashed items. A write key's counts are unchanged.
- A restricted page or post that is renamed gets no automatic redirect.
- The API's feed cache is cleared when a post changes (it used to hold a feed for five minutes regardless).
- The Admin UI's reference picker lists drafts and members-only items too.

##### Security
- Media files stay public: restricting an item does not restrict its images or downloads.

#### Spec 072 - SEO variables

Item 7 of the 065 handoff.

**Added**
- **Variables in SEO text**: `{item.title}`, `{item.slug}`, `{item.summary}`, `{item.<field>}`, `{site.name}`,
  `{type.name}`, `{locale}` and `{page_number}`, in an item's `title`, `description`, `og_title`,
  `og_description` and `og_image_alt`, in a type's templates and in the site's defaults. Resolved by the resolver
  of spec 066 with its own table, shared by the API and the Admin UI's previews.
- A type's `description_template`, and site-wide defaults `seo_defaults.title_template` and
  `seo_defaults.description_template` (Settings → SEO), used where a type sets none.
- `?page_number=` on single page and post reads, for `{page_number}`.
- A description from a template is text only and at most 500 characters.
- `GET /v2/admin/seo/variables/` lists the variables.
- Admin UI: the search and share previews and the length bars show the resolved text; a variable that does not
  exist is flagged before saving.

**Changed**
- **An empty variable is removed with what it leaves hanging in the template**: a doubled or trailing separator,
  a comma or colon before it, empty brackets. A type's title template whose site name or field is empty no
  longer ends in `" |"`. Values are inserted as they are.
- **A name that is not a variable is refused when that text is saved** (an item's values when sent; a type's and
  the site's templates when changed), and named. Braces around other text are still text.
- **Nothing already stored changes.** An item's SEO text is filled only where a save noted variables in it
  (`seo_fields.variables`, kept by the API); text from before is shown as written. A type's `title_template`
  keeps every name it took, with the same meaning. The sample sites render exactly as before (tested for all
  eight packages).
- The Admin UI sends only the SEO values that changed.
- Share cards (spec 070) draw the resolved share title.

**Security**
- A value is inserted as text and never read for variables again, and only own properties of an item's fields
  are read. There is no variable for settings, keys or the environment.
- JSON-LD and meta tags are built as data from the resolved text; nothing is spliced into JSON.

#### Spec 071 - Review notes on drafts

Item 6 of the 065 handoff.

**Added**
- **Review notes** on pages, posts and collection items: a type (Bug, Information, Suggestion, Question, Task,
  Other), plain text up to 5,000 characters, an optional locale and version, replies, and open or resolved. A
  note is about the whole item, a field, or a position in a list field; when that field or position goes away
  the note stays on the whole item and says where it was.
- **Who may do what**, checked in the API: Viewers read, add and reply; authors edit their own; Editors resolve
  and reopen; Admins delete. A read key sees nothing, and no delivery route returns notes.
- **Mentions** of the environment's members, each mailed once with the note and a link that opens it. Mentioning
  anyone who is not a member of that environment is refused, with the same answer whether the address exists
  elsewhere or not. The API learns who the members are from the Admin UI over a signed question
  (`POST /api/internal/members`). At most 100 mention mails per environment per hour, and 10 to one person.
- **API** (write key): `GET`, `POST /v2/content/:type/:id/notes/`; `GET`, `PATCH`, `DELETE …/notes/:noteId/`;
  `POST …/resolve/`, `…/reopen/`, `…/replies/`; `PATCH`, `DELETE …/replies/:replyId/`;
  `GET /v2/admin/content-notes/summary/` and `/mentionable/`.
- **Admin UI:** a **Review** button in the three content editors, with the open count and open Bugs, opening a
  panel with filters, replies, resolve, a member picker for mentions, and delete after a confirmation. Content
  lists show open Bugs per item. A mail link opens the panel on its note.
- Webhooks `note.created`, `note.resolved`, `note.all` (who acted; never the text or who was mentioned). Hooks `notes:note:after_create`
  and `notes:note:after_resolve` (with the text).
- MCP: `content_notes` and `add_content_note`.
- Complete backups carry notes in a new `notes` section, named by the item's natural key, without people; a
  Replace restore puts them back on the restored items. Who wrote a note and who was mentioned travel in the
  encrypted `personal` section and come back only in the environment the backup was made in. Content export
  packages do not carry notes. A Replace restore deletes the notes of the content it replaces and says so.
- `GET /v2/admin/content-items/?page_type=*` finds pages without a type.

**Changed**
- The hook contract's event list has 37 events: the two `notes:` events joined contract version 1 before it
  shipped (it exists only on this branch).
- `/open/<environment>/…` links keep a `note` parameter (through sign-in too), open pages without a type
  (`/content/pages/*/<slug>`), and accept any slug up to 255 characters, encoded again in the address they open.
- Migration `20270102000000_content_notes`: two new tables, three webhook event values.

**Security**
- Notes are read with the write key only; ids of another environment or tenant answer exactly as unknown ids.
- A default backup holds no note author or mention. From an encrypted one, an author is rebuilt field by field
  (type, id, address), whatever else the file says.
- Note writes are limited per person, not per address.
- The demo visitor sees authors, mentions and addresses typed into notes masked.

#### Spec 070 - Generated share cards

Item 5 of the 065 handoff.

**Added**
- **Share cards.** A published, indexable page, post or collection item with no image of its own gets a 1200×630
  PNG drawn from its title, description, the site name, host and logo, in the site theme's colours and fonts. One
  card per locale. Its URL is the item's `open_graph.image` and `twitter.image`, after the item's own image and
  before the site's default.
- **Drawn in the background, never during a read.** A new `share-cards` queue and worker; a read does one indexed
  query for cards that are ready. Without a queue the API process draws after the response (`SHARE_CARDS=inline`);
  `SHARE_CARDS=off` switches cards off.
- **They follow the content.** Saving an item, publishing (also by schedule, in bulk and by the write worker),
  restoring a version, changing site settings, a page type or a collection, and finishing an import each ask for
  the cards to be brought up to date. A card whose inputs did not change is left alone (a hash of the inputs names the file), a
  changed one is redrawn and its old file removed, and one that should no longer exist (unpublished, deleted,
  `noindex`, got an image) is removed. A storm of saves is one run per environment per ten seconds.
- **Scripts:** Latin with extensions, Greek, Cyrillic, Arabic and Hebrew (shaped and laid out right-to-left, the
  card mirrored), and emoji in one colour. A title with a character the fonts do not have (Chinese, Japanese,
  Korean and others, and a few symbols such as arrows and stars) gets no card: the row says `skipped`,
  `unsupported_characters`. What the fonts have is read from the fonts themselves.
- **Readable whatever the theme:** text that would fall below 4.5:1 against the background is drawn black or
  white. Long titles step down in size, then end in an ellipsis; a missing or unusable logo is left off.
- **API** (write key): `GET /v2/admin/seo/share-cards/`, `GET /v2/admin/seo/share-cards/:type/:id/` (per locale:
  `ready`, `pending`, `skipped`, or `none` with the reason) and `POST /v2/admin/seo/share-cards/redraw/` (one
  item, or `{ "all": true }`; answers 202). In the Admin UI, Editors may regenerate an item's card; redrawing all
  needs Admin.
- **Admin UI:** the card and **Regenerate** on an item's SEO tab; counts, the newest card and **Redraw all** in
  Settings → SEO.
- **MCP:** `share_cards_list` and `share_cards_redraw`.
- The SEO audit no longer reports "no sharing image" for an item with a card, and a product's `seo` block in
  the catalog carries its card.
- Audit: `seo.share_cards.redraw_requested`, and one `seo.share_cards.reconciled` system event per run that drew
  or removed something, with counts only.

**Changed**
- The API now depends on `sharp` and on `@fontsource` font packages: the sixteen theme families, and three new
  ones for fallback, Noto Sans Arabic, Noto Sans Hebrew and Noto Emoji (OFL-1.1; three new entries in
  `scripts/license-exceptions.json`, approved by Brent on 19 December 2026; no CJK fonts). The fonts are unpacked
  to the temporary folder on first use.
- New table `ShareCard` (migration `20270101000000_share_cards`). Cards are derived data: not in exports or
  backups, drawn again after an import or restore.

**Fixed**
- Admin UI: images from local media storage on a port other than 80 (Azurite in the Docker setup) were refused
  by the page's content security policy. Plain http images are still limited to the known media hosts.
- API tests: on macOS a test's request could be answered by another program listening on the same port, failing
  a different test each run. Test servers now get ports nobody is listening on (`api/tests/loopback-listen.ts`).

**Security**
- A job re-checks that its item belongs to the organization in its payload and is refused for good otherwise.
- SVG logos are never rendered: a logo's first bytes must say PNG, JPEG, WebP, AVIF or GIF before any decoder
  sees it. A logo is fetched through the outbound guard unless it is one of the environment's own media files;
  2 MB and 16 megapixels at most.
- One card that cannot be drawn is recorded and skipped; it cannot stop an environment's other cards. (Found by
  the independent review before commit, with a title of one invisible character.)
- Titles are escaped for the text engine's markup and stripped of control characters.

#### Spec 069 - Two-factor sign-in, magic links and sign-in captcha

**Added**
- **Two-factor sign-in** for Admin UI accounts: an authenticator app (TOTP) with ten single-use backup codes,
  shown once and stored as keyed hashes. Turn it on under **Profile → Security**; nothing is on until a code
  from the app was accepted. Turning it off needs a current code and signs out the person's other sessions.
- **Policy**: an owner can require two-factor sign-in for a tenant (**Settings → Team**,
  `PUT /api/tenants/{id}/two-factor`); it is always required for super admins. A member without it is sent to
  set it up before they see anything of that tenant, however they signed in: the tenant switch, a direct
  address, the tenant's own routes and the CMS, forms and commerce proxies all refuse (403
  `TWO_FACTOR_REQUIRED`). They can switch to a tenant that does not require it.
- A session that came from **Google or a sign-in link** is asked for the code like a password sign-in.
- **Recovery**: backup codes; a super admin can reset someone's two-factor (**Admin → Users**,
  `POST /api/admin/users/{id}/two-factor/reset`): every session of that person ends, they are emailed, and it
  is in the audit log.
- **Sign-in links**: "Email me a sign-in link" on the sign-in page. Valid 15 minutes, once, stored hashed; the
  same answer and timing whether or not the address has an account; never creates an account.
- **Captcha** on sign-in, sign-in links, forgot password and register: `AUTH_CAPTCHA_PROVIDER` (`turnstile`,
  `recaptcha`, `hcaptcha`), `AUTH_CAPTCHA_SITE_KEY`, `AUTH_CAPTCHA_SECRET_KEY`. Off unless all three are set.
- **Rate limits** per IP address and per account on every sign-in step (429).
- `GET /api/two-factor` (one's own status), `POST /api/two-factor/disable`, `GET /api/auth-config`.
- Audit: `auth.two_factor.*`, `auth.magic_link.*`, `auth.sign_in.rate_limited`,
  `tenant.two_factor.required_changed`. No code, secret or link is recorded.
- Admin database: `User.twoFactorEnabled`, `Session.twoFactorVerifiedAt`, `Tenant.requireTwoFactor`, tables
  `TwoFactor` and `TwoFactorUsedCode` (migration `20261231000000_two_factor`, additive).

**Changed**
- **Super admins must set up two-factor sign-in at their next sign-in.** Until they do, every page sends them
  to the set-up page. On a local install only, `REQUIRE_SUPER_ADMIN_TWO_FACTOR=false` lifts this; it counts
  only together with `ALLOW_INSECURE_DEFAULT_SECRETS=true`, and the root compose file sets it.
- The Admin UI's middleware now runs on the Node runtime and reads the session from the database on every
  request (one query), so that requiring or resetting two-factor takes effect at once.
- The content security policy allows the three captcha providers' hosts (it is fixed at build time).
- The root compose file passes `RESEND_API_URL` to the Admin UI; the e2e stack sends the Admin UI's email to
  its mail catcher.

**Security**
- **A deleted session stops working at once.** The auth library accepted a cached copy of a session from its
  cookie for up to five minutes after the session row was gone (after a password reset, "sign out everywhere",
  a revoked session). The middleware now checks the row on every request.
- A session that owes its second factor can do nothing else with the account (no new backup codes, no list of
  sessions, no changes).
- `callbackUrl` values containing control characters or backslashes no longer leave the site after sign-in.
- A sign-in link is not sent to an account whose address was never confirmed.
- An authenticator code that was accepted cannot be used again inside its window.
- Ten wrong codes in a row lock the second factor for 15 minutes, also for a session that came without a
  password (the library counts only password sign-ins).
- The library's own "turn off" (password only), emailed codes and "trust this device" are closed.

#### Spec 068 - Form dispositions: email action links, outcomes and approval chains

**Added**
- **Outcomes**: a review step can have up to six outcomes of its own beside Approve and Reject, each with where
  it leads and whether it takes a comment. `{review.<step>.decision}` is the outcome id.
- **Approval chains**: `mode` `any` (default), `all` or `{ quorum: n }`. Each reviewer decides once and every
  decision is on the timeline.
- **Request changes**: sends a response back to its respondent with the reviewer's comment and a link that
  reopens the form with their answers; the resubmission updates the same response and returns to the same step.
  A limit on rounds (3 by default) with a path after it.
- **Email action links**: each reviewer gets their own email with a link per outcome. A link opens the response
  with the outcome preselected and asks for a confirmation; opening it decides nothing. Tokens are signed for
  the response, step, round, reviewer, outcome and expiry (7 days by default).
- `GET /v2/admin/forms/submissions/{id}/` returns `review`: the outcomes offered now, who was asked and who has
  decided. `POST …/review/link/` checks an email link without deciding.
- **Reviewers who cannot decide**: the designer warns on save; at run time a step that nobody asked can decide
  is held and the environment's Admins are emailed. The API asks the Admin UI who is a member
  (`POST /api/internal/reviewers`, signed; `ADMIN_INTERNAL_URL`).
- Webhook events `form.submission.decided` (any outcome) and `form.submission.changes_requested`.
- `RESEND_API_URL` (a Resend-compatible service), `FORMS_TOKEN_SECRET` in compose; a mail catcher for test
  stacks (`e2e/mail-catcher`), used by `scripts/e2e-stack.sh`.

**Changed**
- **Who can decide a review.** Only the reviewers the step names, who must hold Editor or above in that
  environment. Before, anyone with Editor access could. A review with no reviewer can still be decided by any
  Editor. A write key that names a person by email only (`X-Loomwork-Actor` without the signed id and role) is
  now refused on the review route; a write key on its own still decides, recorded as the key.
- **What an Editor can do around a review.** Running a response's pipeline again while a review waits, or from
  part way through a pipeline that has a review step, and changing the steps of a pipeline that has (or had) a
  review step, now need the Admin role or above (403 `ADMIN_REQUIRED`). The write key on its own can still do
  both. Editors keep everything else, including running a decided response again from the top.
- A decision by someone the round did not ask (a super admin, the write key) is an override: it ends the step
  with that outcome whatever the mode. Only the round's reviewers count in `all` and a quorum, each once.
- A round is decided by the settings the step had when it started; changes apply from the next round.
- The forms routes now get the signed identity of whoever is acting from the Admin UI, so process hooks on
  forms events see a person (`admin_user`) where they saw the key before.
- A resume token that belongs to a submitted response is no longer accepted as an ordinary draft: it answers
  only a request for changes (409 `CHANGES_NOT_WAITING`, 410 `LINK_EXPIRED` otherwise).
- "A review is held" is emailed to the Admins at most once per form and hour; every hold is on the timeline.
- Timeline: `review_decided` is not written for a request for changes that could not be sent (the route now
  answers 409 `CHANGES_NOT_SENT`); a step that ends at the limit of rounds fires `form.submission.decided`.
- Reviewers are emailed one by one (each person's links are theirs), and reminders go only to those who have
  not decided.
- The root compose file passes `RESEND_API_KEY`, `FORMS_FROM` and `ADMIN_PUBLIC_URL` to the API and worker.
  Without them the compose stack could not send form email or build review links.

**Security**
- One writer at a time for a response's pipeline state: decisions, reminders, step retries, reruns, resumed
  delays and resubmissions take a lease on the response (`FormSubmission.pipelineLock`, `pipelineLockUntil`;
  migration `20261230010000_form_pipeline_lock`) and read the state again. Two people deciding at once give one
  outcome, and a reminder or a retry can no longer write over a decision. A delayed job continues a response
  only where it still waits at that delay (before, a response that was run again could be carried on twice).
- The respondent's link for changes never replaces a response that is not waiting for it, never creates one,
  is used once, and does not last longer for being saved along the way.
- The Admin UI signs its answer about who can decide, bound to the question; anything else on that address is
  not believed. A read key is refused inside the service too, not only at the route.
- A link's token carries intent, never authority; `/open/` and the sign-in redirect keep only its two
  parameters.

#### Spec 067 - Process hooks: code modules and HTTP gates

Hooks run around an action and can change it or refuse it. Hook contract version 1 (public API from here on).

**Added**
- **35 events** named `<area>:<resource>:<stage>_<action>` (`content:page:before_publish`,
  `forms:submission:before_create`, `forms:review:before_decide`, …), typed in the API and in
  `@loomwork-cms/client` (`HOOK_EVENTS`).
- **Three kinds**: `announce` (after; told), `transform` (before; returns a changed input, checked by the same
  schema as the request and unable to change slug, type, language or status) and `gate` (before; allows or
  refuses with a message, and nothing is written). Transforms run first, then gates, each by priority then name.
- **A refusal** answers `422 HOOK_REFUSED` with the gate's message. In the background it fails the bulk item,
  cancels the scheduled publish with the reason, or reports `publish_error` on a review's approval.
- **HTTP gates** per environment (Admin role): `GET /v2/admin/hooks/`, `POST|GET|PATCH|DELETE
  /v2/admin/hooks/gates/…`, `…/rotate-secret/`, `…/test/`. Signed like webhooks, with a timestamp; `https` in
  production behind the outbound guard; timeout 2 s by default (10 s at most); **fail closed** by default, fail
  open per gate; the secret is shown once. A publish gate is told the item's current content.
- **Code hooks**: files in `HOOKS_DIR`, loaded only when named in `HOOKS_ENABLED`, each in its own worker thread
  with no environment variables. A call that passes its timeout ends the thread. A listed module that cannot be
  loaded stops the API and the worker from starting. Examples in `samples/hooks/`.
- **Forms**: `forms:submission:before_create` (a gate can refuse a response; a transform can change answers,
  which are validated again), `forms:review:before_decide`, and a new pipeline step `hook` that asks a gate or
  a code hook and gives `allow`, `message` and captured values to later steps.
- **Audit**: every gate decision (`hooks.gate.allowed`, `.refused`, `.failed`) and every change to a gate, never
  with the payload or the secret.
- **Admin UI**: Settings → Hooks (gates with Test, code hooks read-only); the pipeline designer's "Ask a hook"
  step.
- `verifyHookSignature` in `@loomwork-cms/client`: checks a gate request (or a webhook delivery) and refuses a
  timestamp more than five minutes old.
- Backups: gates travel in complete packages like webhooks, without their secrets.
- `HOOKS_DIR`, `HOOKS_ENABLED`, `HOOKS_TIMEOUT_MS`; the root compose mounts `./samples/hooks` at `/hooks`.

**Fixed before release (independent review)**
- The publish gate is asked for everything that goes live, including an edit of a live item, a draft saved over
  it and then published, another language, and bulk `update_fields` with `publish`. It had been asked only when
  the status first changed to published. `before_unpublish` is asked only for a real unpublish.
- On a form response, every gate and later transform sees the answers as the transforms before it left them.
- A pipeline `hook` step no longer sends answers to a gate that is not set to receive them.
- Bulk changes of a post's tags, categories and author, the plain contact form route and a version restored as
  published ask the gates. Bulk operations and a review's approval act as the person who started them.

**Changed**
- The page, post and collection item request schemas moved to `*.schemas.ts` (no change in what is accepted).
- Every content write goes through `create`/`update`/`delete` of the content services, which now run the hooks
  around `createNow`/`updateNow`/`deleteNow`. Imports and restores do not run hooks.

#### Spec 051 follow-up - API coverage for workflow, bulk operations and preview links

Everything spec 051 delivers can now be done with a write key alone (`e2e/fresh-install/051-api-only.mjs`).

**Added**
- `GET /v2/admin/content-items/`: lists the items of one type with their ids (filters: `slug`, `page_type`,
  `collection`, `item`, `status`, `trashed`). Until now no route gave the id that version history, scheduling,
  workflow, preview links and bulk operations take, and the trash could not be listed. Write key, any role.
- Bulk operations `update_fields` (saves drafts; `publish: true` publishes), `duplicate`, `move_locale` (copies a
  language as a draft and keeps the source), `export` (Admin; `GET /v2/bulk/{id}/download/` returns the package)
  and `hard_delete` (Admin; `confirm: true`; only items already in the trash). Each goes through the content
  services: validation, versions, events and audit as for one item.
- Review mail: the author is emailed when changes are requested, and so is a person an Admin reassigns an item
  to; `POST /v2/content/{type}/{id}/workflow/notify/` (Editor) emails chosen addresses, one mail each. Through the
  Admin UI only members of the tenant who hold Editor or higher in the environment can be named. An environment
  sends at most 100 review mails an hour.
- The API reference describes the request and reply of all 27 workflow, bulk, preview and lookup operations
  (`api/src/shared/http/route-docs.ts`, `*.docs.ts`). Documentation only: validation and the order of errors are
  unchanged. The authorization matrix checks each real reply against its documented shape.

**Changed**
- A bulk operation refuses a parameter it does not take (400).

**Fixed**
- `pnpm starters:test` runs the starters one at a time. Two of them rebuild the client and forms packages before
  testing, which removed files the others were importing mid-run and failed them at random.

**Fixed before release (independent review)**
- `duplicate` copied each language's oldest version instead of its latest; a copy lost its search settings.
- `update_fields` on posts now applies the post routes' limits to values.
- `hard_delete` checks the trash and deletes in one statement.

#### Spec 051 - Identities for workflow, bulk operations and preview links

Item 0 of the 065 handoff. Three groups of API routes that were written early and never switched on are now
registered, authenticated and tested. No Admin UI screens yet: the routes work through the Admin UI's proxy and
with write keys.

**Added**
- **Approval workflows work**: `/v2/workflows/…` (definitions, `my-assignments`) and
  `/v2/content/{type}/{id}/workflow/…` (start, status with history, action, reassign, cancel). Approving the last
  stage publishes the item through the content service (a published version and the usual events). Requesting
  changes returns the item to its author until they submit it again. An action names its stage (`stage_id`,
  required for a person) and is refused (`409`) when someone else has already moved the item on, or when the item
  was edited after it reached the stage (`CONTENT_CHANGED`, unless `acknowledge_changes`). One review in progress
  per item.
- **Bulk operations work**: `POST /v2/bulk/` runs `publish`, `unpublish`, `delete`, `add_tags`, `remove_tags`,
  `add_categories`, `change_author` or `workflow_submit` on up to 100 items in the background, with a result per
  item; list, read and cancel. The job worker now runs them (it was never started), a retried job carries on with
  the items still pending, and a cancel stops before the next item.
- **Preview links work**: make, list, read and delete links for an item; reviewers open `/preview/{token}` with no
  account, verify an address with a code where the link asks for it, and leave feedback.
- **Webhook events**: `workflow.started`, `workflow.stage_changed`, `workflow.approved`, `workflow.rejected`,
  `workflow.cancelled`, `workflow.all` (new; offered under Settings → Webhooks).
- **One `Actor`** (`api/src/shared/actor/`) for who did something: an Admin UI person, an API key, the system or a
  site visitor. The Admin UI's proxy now signs the person's user id and the role they hold in the environment
  (`X-Loomwork-Actor-Id`, `X-Loomwork-Actor-Role`, a `v2` part of `X-Loomwork-Actor-Signature` that also covers the
  environment). `holdsRole(userId, tenantId, environmentId, role)` in the Admin UI.
- **Route inventory test**: fails when a route has no authentication and is not on a public list with a reason
  (`api/src/shared/http/public-routes.ts`, 22 routes today).
- **Shared authorization fixture** for the API and the Admin UI (tenants A and B, three environments, keys, eight
  people) and table-driven tests over it: 20 routes × every refusal and allowance in the API (172 tests), and
  20 routes × 8 people × 3 environments in the Admin UI proxy (480 tests).
- Complete backups carry review workflow definitions (in `settings`).

**Changed**
- Who started, acted, made or viewed something is stored as `{ type, id, email }` JSON (migration
  `actor_identities`), not as a foreign key to the API's own user table. Existing values are copied into the new
  columns before the old ones are dropped. These tables were never written by a running installation.
- Workflow, bulk and preview-link reads need a write key (review state and preview links are unpublished
  information); the Admin UI proxy sends one for these areas and applies the roles: Viewers read, Editors act,
  Admins set up workflows, reassign, bulk delete and cancel other people's work.
- A Replace restore cancels reviews in progress on the content it replaces (history kept, with a note), removes
  its preview links and stops queued bulk operations, and says so in `to_finish`. Items in review, preview links
  and bulk operations are listed under `not_included` in every package.
- The read-only demo visitor sees no email addresses or reviewer comments in these responses, and no preview links.
- Bulk `hard_delete`, `update_fields`, `export`, `duplicate` and `move_locale` were refused by name in this first
  version (they wrote rows around validation, versions and events, or were never written); see the follow-up above.

**Fixed**
- **Audit log:** a create sent to the documented address with its trailing slash (`POST /v2/pages/`, `/v2/posts/`,
  `/v2/media/`, `/v2/admin/forms/` and others) was recorded under the generic action `api.post` since the move to
  Fastify 5. The event itself was recorded (who, path, status); only its action name was wrong. Entries written
  before this fix keep the generic name.
- An item that had been through review once could never be reviewed again (a unique index covered finished
  reviews too).

- **`pnpm lint` works again** in the API and the Admin UI (it had not run since the moves to ESLint 9 and
  Next.js 16): flat configurations, `typescript-eslint` 8 in the API, the scripts call `eslint` directly. Automatic
  fixes applied and a handful of real findings fixed (two unawaited promises, unused imports). The backlog in
  existing code is warnings (API 142, Admin 130), capped with `--max-warnings` so it can only shrink.

**Security** (all in code that was not reachable before this change)
- Starting a workflow, making a preview link and reading a preview looked content up by id alone; a workflow
  approval and the bulk operations changed rows by id alone. Everything is now found inside the caller's
  organization, and another environment's or tenant's id answers `404` exactly like a missing one.
- Email-gated preview links did not gate: once any address had been verified, a viewer was believed on saying
  they were that address. Codes came from a non-cryptographic generator, were written to the log and stored in
  clear, with unlimited attempts. Now: codes from the system's secure generator, stored as a keyed hash, five
  attempts, three codes per ten minutes, single use, never logged; and only the signed pass returned by
  verification opens the link.
- Link passwords were stored and compared in clear; they are hashed. Link tokens were 6 random bytes; they are 32.
  Viewer IP addresses are no longer stored.
- Preview link tokens never reach the request log or the audit log. Ten wrong passwords in a row lock a link for
  fifteen minutes; an address is stopped for a day after fifteen wrong codes. Found by the independent review of
  this change, before it was committed.
- A request that names a person the API cannot verify (a bad or old signature, another environment's, a raised
  role) is refused with `403` on these routes instead of being treated as the bare write key.
- Two people approving at once could both be recorded; transitions take a row lock.

#### Launch follow-ups
- Pre-publish checks for the first npm release, and what they found:
  - **Packages are published under `@loomwork-cms`** (`@loomwork-cms/client`, `/forms`, `/mcp`, `/cli`); the `@loomwork` scope on npm belongs to another project. `create-loomwork-site` keeps its name.
  - **Fixed: `npm install` failed in every JavaScript starter.** vitest 4.1 crashes npm 10 (the npm that ships with Node 22) while it resolves peer dependencies. The starters use vitest 5; the Next.js starter also lists `vite`, which Yarn does not install as a peer.
  - **Fixed: a new project's own tests failed.** Starter tests that read this repository (its sample sets, the other starters, its Dockerfile), or use a helper that does, are no longer copied into scaffolded projects. What is copied passes: 115 to 163 tests per JavaScript kit, 125 for ASP.NET Core.
  - **Fixed: CommonJS TypeScript users got the wrong types** from `client`, `forms` and `mcp`: the `exports` map now points `require` at the `.d.cts` declarations.
  - **Fixed: `npx @loomwork-cms/mcp --help` printed nothing and waited forever.** It has `--help` and `--version`, and says so when given an argument it does not know.
  - **Security: runtime images no longer contain a package manager.** A scan of the built images reported 1 critical and 37 high advisories per Node image, 35 of them in the npm bundled with the base image. The runtime stages remove npm, npx, corepack and Yarn (the worker image pnpm too) and run `apk upgrade`; the ASP.NET image runs `apt-get upgrade`. The Dockerfiles that `create-loomwork-site` writes do the same. What remains is in operating-system packages whose fixes are not published yet.
  - **Security:** the public repository's full history was scanned for secrets: 101 pattern matches, all test placeholders or public emulator values. One hard-coded home folder path was removed from the ASP.NET starter's tests.
  - Package READMEs gained install commands and a note that 0.x versions may change; `scripts/publish-npm.sh` publishes the five packages in order (`--dry-run` to rehearse); `pnpm starters:audit` also checks that npm can install each starter.
  - Known, not fixed: the ASP.NET Core kit needs `Loomwork.Client` on NuGet, which is not published yet; Astro carries one moderate advisory (`css-what`) with no compatible fix.
- Starter kits audited as a person gets them (installed on their own, without this repository's root overrides):
  - **Security:** a project made from the **Nuxt** starter resolved a vulnerable `tar` (1 high advisory, reached through 21 dependency paths) and `minimatch` (moderate), because the patched versions were pinned only in this repository's root. The starter now carries them (`loomwork.overrides` in its `package.json`), and `create-loomwork-site` writes them into the new project as `overrides`, `resolutions` and `pnpm.overrides`, so npm, Yarn and pnpm all apply them. Next.js, SvelteKit and ASP.NET Core were clean; Astro has one moderate advisory (`css-what`, through Astro itself) with no compatible patched version yet.
  - `pnpm starters:audit` repeats the check (fails on high or critical; `--all` on any).
  - The root now also pins `minimatch` 11 for the 7 to 10 range (moderate advisories in production dependencies: 13 to 11).
- Fixed: the provider cards in Settings → Commerce listed the wrong webhook events. Stripe's card left out `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed` (payment methods that settle later, such as bank debits, were then never marked paid or failed); PayPal's, Shopify's and Amazon Pay's lists also differed from what the API handles. The cards now show the list the API sends, the built-in lists match it (a test compares them), and Stripe's card says why the two async events matter. **Endpoints set up from the old list need those events added at the provider**; "Check this address at Stripe" reports which are missing.
- Webhook addresses are checked so none is in use twice (spec 064 §7.3):
  - **Outgoing webhooks on import.** A webhook restored from a sibling environment is not switched on while another environment of the tenant still calls the same address (compared without regard to case of host, default port or a trailing slash). The preview's `options.webhooks[].in_use_by` names who calls it; the Admin shows that in place of the "switch it on" choice; the report says what to do. Provider key fields carry `in_use_by` too. Other tenants are never looked at or named.
  - **Stripe has to know the environment's address.** `POST /v2/admin/commerce/providers/:provider/webhook-check/` asks Stripe for its webhook endpoints and answers `registered`, `missing_events`, `disabled`, `not_registered`, `other_environment`, `unknown` or `unsupported`. Switching Stripe on is refused (`422 WEBHOOK_NOT_REGISTERED`) while the account has no endpoint for this environment, has it switched off, or only sends to another environment. What cannot be checked does not block. The last result is kept as `webhook_check` in the provider's settings and shown on its card, with a "Check this address at Stripe" button.
  - **After a Stripe key is copied by an import**, the same check runs and its result is in the report's `to_finish`.
- Spec 064, step 3 part two (choosing what crosses into another environment):
  - **Per-item opt-ins.** A Replace import of a backup from another environment of the same tenant previews `options`: each webhook (switch on; copy its signing secret), each payment provider key field, orders as marked copies, and form submissions. Nothing crosses unless it is sent in `opt_in`; the Admin UI's Import card shows each as a tick box with its own warning and asks for a new preview when the choices change. `opted` in the report and the audit entry list what was carried over.
  - **Provider keys** are copied one field at a time into the target's own settings, never switch the provider on, and are refused when they do not fit (another mode; a live key on a test-only installation). A provider's own webhook signing secret is never copied.
  - **Orders cross only as marked copies**: imported, in test mode, without a provider reference. They cannot change status, be fulfilled or fire a webhook (`imported: true` on the order; the Admin shows "Imported copy" and locks fulfilment). Orders and form submissions are never copied twice.
  - **Siblings are recognised** (`relation: "tenant"`) by the tenant and installation recorded in the package and on the target. The Admin UI vouches for an environment's tenant with a signed header (`X-Loomwork-Tenant`, HMAC with `PROVISIONING_SECRET`, bound to the environment); the API remembers it (`Organization.tenantExternalId`). Between tenants or installations (`other`) personal data and secrets never cross, whatever is asked.
- Spec 064, granular restore and nightly encryption:
  - **Restore single items.** "Restore items…" beside each backup and nightly backup opens a browser built for large backups: one kind at a time with counts, server-side search, a filter on how each item compares with the environment now (not here, different, same), 50 rows a page, "select all that match", a selection kept across kinds and pages, then preview and restore. Nothing is deleted; a different item gets a new version; what an item needs (type, collection, author, taxonomy, media) comes with it.
  - API: `GET /v2/admin/backups/:id/contents/`, `GET /v2/admin/backups/nightly/:date/contents/` and `POST /v2/admin/contents/` (a package file) list items with `kind`, `q`, `state`, `offset`, `limit`, `selectors_only`; restore and import take `items` (selectors, up to 5,000), always as a merge.
  - An item restored into the environment it came from keeps its collection item number when that number is free.
  - **Nightly backups with personal data and secrets (step 4).** An owner sets a backup password once per tenant (Settings → Backups → Nightly backups), typed twice, with a hint, behind the warning that a lost password cannot be recovered. The API derives an X25519 key pair from it and keeps only the public half; each night's orders, form submissions and secrets are encrypted to it with a one-time key. Restoring them asks for the password. Without a backup password nightly backups hold neither. A new password applies from then on; older backups name the key they were made for.
  - Internal: `PUT`/`DELETE /v2/internal/organizations/:externalId/backup-key`; Admin `GET`/`PUT`/`DELETE /api/tenants/:tenantId/backup-password` (owners and super admins; audited without the password or hint).
- Admin UI: the browser tab title names the area, the environment and the tenant, e.g. `SEO | Production | Ember & Oak | Loomwork`, and follows navigation and tenant or environment switches. Super admin pages read `All Tenants | Super Admin | Loomwork`.
- Spec 064, step 3 (encrypted backups of personal data and secrets):
  - **Backup levels.** `level: "personal"` adds orders, form submissions and form statistics; `level: "everything"` also webhook signing secrets and payment providers' stored keys. Both are written **encrypted only** and need a `password` (at least 12 characters) and take an optional `hint`. `POST /v2/admin/backups/` and `POST /v2/admin/export/` (with `complete: true`) take them; the Admin UI's Backups page has the choice, the password typed twice, the hint, and the warning that a lost password cannot be recovered.
  - **The password is never stored**, logged or audited: scrypt (N=2^17) derives an AES-256-GCM key for that request only. The hint is stored unencrypted and may not contain the password. Encrypted sections have checksums over the ciphertext, so Verify needs no password.
  - **Restore** takes `password`. Without it the encrypted sections are skipped and the rest is restored (`encryption` in the report gives the hint). A wrong password is refused (`422 WRONG_PASSWORD`) with nothing changed and no safety backup made.
  - Personal data and secrets are restored only by a Replace restore **into the environment they came from**; into another environment they are always skipped. A restore sends no email, fires no webhook and charges nothing. The safety backup made first is encrypted with the same password.
  - Provider keys stay sealed with the installation's key inside the encrypted section; keys this installation cannot open are not written and are listed under `to_finish`.
  - The backup list shows `encrypted` and `hint`.
- Spec 064, step 2 (complete backups and careful restore):
  - **Backups are complete.** Beside content they hold the full version history, schedules, settings (languages, forms, retention) and integrations (webhooks and payment providers, never a secret), each section with its own checksum. `POST /v2/admin/export/` takes `complete: true` for the same. Nightly backups are complete too.
  - **A Replace restore backs the environment up first** ("Before restore of …", kept seven days, shown in the list as a safety backup), also for `POST /v2/admin/import/` with `mode: "replace"`; `safety_backup: false` skips it. The report names it.
  - **The Admin UI asks for the environment's name** before a Replace restore or import, and the tenant's name too for Production.
  - **Where a package comes from decides what is restored** (`relation` in the report). Same environment: history, schedules, settings and webhooks return to the backup; collection items keep their numbers. Another environment: webhooks arrive switched off, the target's own webhooks and payment providers are kept, version history is not copied, and the site address stays the target's. `sections` and `to_finish` in the report say what happened and what is left to do by hand.
  - A restore never shortens a retention period, changes audit log retention, or invents a secret.
  - The backup list shows what each backup holds and when it was last verified (`kind`, `expires_at`, `holds`, `last_verified_at`, `last_verified_ok`).
  - Fixed: importing or restoring an item that had a published version and newer unpublished changes in the same language failed with a database error (both versions were numbered 1), which failed the whole restore.
- Spec 064, step 1 (checksums and Verify):
  - Packages are written as **version 2**: a manifest with a SHA-256 checksum per section and per media file, and one over the manifest. Version 1 packages (sample packs, tools, hand-edited files) are read as before.
  - **Verify** checks a package without changing anything: `POST /v2/admin/verify/`, `GET /v2/admin/backups/:id/verify/`, `GET /v2/admin/backups/nightly/:date/verify/`; in the Admin UI a Verify button on each backup and nightly backup, and automatically on a file chosen for import.
  - Import and restore verify first. A damaged package is refused (`422 PACKAGE_DAMAGED`, nothing changed, also on a dry run) and names what is damaged. `allow_damaged: true` imports the rest, skipping each damaged section whole; the Admin UI asks first, and the audit log records it.
- Admin: after a switch, pages get the new tenant and environment in their first render (the tenant context lagged one render behind the layout), and the Nightly backups card ignores an out-of-date answer. The card could show the previous environment's backups, with Restore acting on them.
- Admin: pages that read the active tenant and environment from the tenant context follow a switch. The context copied them once, so after switching environment the Backups page still named the previous one ("Import into Production" while in Development), and its Nightly backups card listed, and would have restored, the previous environment's backups. Commerce, banners and other screens that key reloads on the environment id were affected the same way.
- Editing published content (pages, posts, collection items):
  - The editors say "Unpublished changes" for as long as a draft is waiting, also after a reload, and have a **Publish changes** button. Before, the notice was lost on reload and a published page or post with a draft had no way to publish it.
  - The collection item editor has a status, **Publish**, **Publish changes** and **Unpublish**. Since autosave began writing drafts it had none, so edits to items (products, menu items, FAQs) could not go live from the Admin UI. It and the collection list now read drafts too.
  - API: reads with `preview=1` report `has_unpublished_changes` on a page and a post, and `meta.status` and `meta.has_unpublished_changes` on collection items. A save that changes nothing no longer records a version (autosave and repeated Save used to add "No changes" versions).
- Security: no high or critical advisories are left in production dependencies (`pnpm audit --prod`: 83 high before). Overrides raise about twenty transitive packages to patched releases (`minimatch`, `brace-expansion`, `fast-uri`, `postcss`, `hono`, `ws`, `lodash`, `markdown-it`, `tar` 8 and others). Direct upgrades: `zod` 4 in the API and the Admin UI (`z.record()` now names its key type), `bcrypt` 6 (no `node-pre-gyp`), `@bull-board` 9, Tiptap 3.35. The Admin UI's unused `resend` package is removed (email goes through Resend's HTTP API). Prisma stays at 7.3 in the Admin UI: the newer CLI brings in `elkjs` (EPL-2.0).
- Starters: shop tiles in the bordered and elevated card styles have inner spacing for their text, the image runs to the card's edges, and a note on a tile sits at the bottom; the text used to touch the border.
- Admin: switching tenant keeps the kind of environment you are in (Production stays Production), falling back to the tenant's default. It used to pick the default or the first environment created, which for most tenants is Development, so settings meant for Production were saved there.
- CI: the workflow runs only when started by hand (`workflow_dispatch`); it no longer runs on pushes or pull requests.
- Security (review findings, low):
  - Feeds: the post HTML in Atom `<content>` goes through an allowlist (`sanitize-html`), like the sites' own rendering; author email addresses are no longer published (Atom has the name only, RSS uses `dc:creator` instead of `<author>`).
  - Media: every upload that is not an image, video or audio file (PDF, Word, zip, unknown types) is stored as a download with `nosniff`. `MEDIA_INLINE_PDF=true` keeps PDFs viewable in the browser. Files already in storage keep their headers.
  - Audit actor: in production the API believes a person named in `X-Loomwork-Actor` only with `X-Loomwork-Actor-Signature`, an HMAC made with `PROVISIONING_SECRET`; the Admin UI signs every request it proxies. A write key that only names someone is recorded as the key. Deploy the Admin UI before, or together with, the API: an older Admin UI's changes are recorded under the key until it is updated.
- SvelteKit and Nuxt starters: behind a proxy the visitor's address comes from `X-Forwarded-For` again. These two prefer the framework's connection address, which on a platform like Railway is the gateway's private address, so every visitor of a site shared one per-visitor limit (5 form submissions per 10 minutes for the whole site). A private or loopback connection address now gives way to the forwarded header.
- Starters and website: optional `LOOMWORK_API_INTERNAL_URL`, the API's private address for server-to-server calls at run time. Builds, Content-Security-Policy and image hosts keep using `LOOMWORK_API_URL`. With the sites on a private network, the API's `VISITOR_IP_TRUSTED_PROXIES=private` lets only them name a visitor's address.
- API: `TRUST_PROXY` as a hop count works again. Fastify 5 ignores a numeric `trustProxy`, so after the upgrade the API saw the platform gateway's address for every caller (rate limits and audit addresses). A count is now honoured when the nearest peer is a private address; forged entries to the left of the trusted hops are still ignored, and a peer that connects directly from a public address is not trusted.
- Security (review findings, medium):
  - Visitor address: the API never reads a caller-supplied `X-Forwarded-For` for forms and commerce; without `X-Loomwork-Visitor-IP` the caller is the visitor (`request.ip`). New `VISITOR_IP_TRUSTED_PROXIES` (addresses, CIDRs or `private`) limits who may send that header; unset, any caller with a key may, as before. Site servers on a starter from before the header existed must update, or all their visitors share one limit.
  - Rate limits live in Redis in production (`RATE_LIMIT_STORE`), so replicas share one count and a restart does not reset it: the global limiter and the per-visitor and per-key limits on forms and commerce. A Redis outage falls back to memory. `TRUST_PROXY=true` is refused in production. The MCP server's in-process calls count against the caller's address.
  - Webhooks (content webhooks and the form pipeline's webhook step) must be https in production; new `WEBHOOK_ALLOWED_HOSTS` is the complete list of hosts they may call when set. Delivery history records what the receiver answered ("Client error: 404") or "No response": no longer whether a connection was refused, timed out or failed to resolve.
- Security: the API runs on Fastify 5.12 (from 4.29) with its plugins (`@fastify/cors` 11, `helmet` 13, `jwt` 10, `multipart` 10, `rate-limit` 11, `sensible` 6, `swagger` 9), clearing Fastify's high advisories. Kept the same on purpose: a JSON content type with no body is still accepted (the Admin UI sends it on DELETEs; Fastify 5 refuses it by default), and lookups by route pattern (demo-visitor masking, audit actions, metrics labels) still see `/v2/pages/` for a prefix root route through the new `routePattern()` helper. Changed: `Strict-Transport-Security` is one year (was 180 days); a `;` in a path is no longer a query separator.
- Admin: the Content-Security-Policy allows images from any https host (media storage or a CDN, tenant logos, profile pictures, sample previews), as the sites' policy does; scripts and connections stay limited to known hosts. Sample previews from www.loomwork.link were blocked.
- Security: Astro 7.5.2 and `@astrojs/node` 11.2.1 in the Astro starter and the website (remote code execution through AVIF image optimization in Astro before 7.2.8); the website adds `@astrojs/markdown-remark` for its rehype plugin, which Astro 7 no longer installs by default.
- Admin: the Docker build takes `S3_PUBLIC_URL` / `AZURE_STORAGE_PUBLIC_URL` as build arguments, so the Content-Security-Policy allows the media host; with media on its own host every image in the Admin UI was blocked. Set the variable on the Admin service too.
- Security: overrides raise `proxy-addr` to 2.0.8 (IP spoofing through IPv4-mapped IPv6 trust), `cross-spawn` to 7.1.x and `tar` to 7.5.24.
- Docker: `admin/tests` and `admin/e2e` are left out of the build context; Next.js 16.5 type-checks them during `next build`, and one test imports from `api/`, which the Admin image does not contain.
- Security: Admin UI on Next.js 16.5.3 (from 16.1.6) and better-auth 1.7.30 (from 1.4.18), clearing their critical and high advisories; sign-up, sign-in, session, password change and reset, sign-out and the auth audit events were exercised against a real database.
- Repository: `internal/` holds private notes (the security status) and is left out of the public repository.
- Media uploads: M4A audio is recognised (it was taken for video), and zip files are accepted and always served as a download with `nosniff`; the database tests use real file bytes now that uploads are checked against their content.
- Admin: the cross-origin guard on `/api/*` also accepts the configured public address (`NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL`, `ADMIN_PUBLIC_URL`). Behind a TLS-terminating proxy the server sees its internal address, so every save was refused with "Cross-origin request refused".
- SvelteKit starter: `sanitize-html` is a devDependency, so adapter-node bundles it into the server; the Docker image (which carries no `node_modules`) crashed at start with it under `dependencies`.
- Railway runbook: two proxy hops, `TRUST_PROXY=2` on the API and `LOOMWORK_TRUSTED_PROXY_HOPS=2` on the sites (measured; with 1 the audit log recorded a Railway proxy address for every caller).
- Admin: the form entry view puts `'use client'` before its imports again (the production build refused the file).
- Publish scan: the env-file rule matches dotenv files only (`.env`, `.env.*`, `*.env`), not source files named `env.ts`; the scanner's own tests build their fake keys from parts.
- Security: `fast-jwt` 6.3.8 (algorithm confusion, cache confusion, empty HMAC secret and unsigned-token advisories) and `fast-xml-parser` 5.12.1 (entity encoding bypass and entity expansion DoS, through the AWS SDK used for S3/R2 media), raised through the root `pnpm.overrides`.

- **PostHog cookieless mode:** every starter (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core) and loomwork.link start posthog-js with `cookieless_mode: 'always'`. Nothing is stored in the browser, and PostHog counts unique visitors and sessions on its servers from a daily-salted hash of IP address and user agent, instead of counting every page load as a new visitor. The PostHog project needs Settings → Web analytics → Cookieless tracking turned on.
- Session recording and autocapture are now off in the Nuxt, SvelteKit and ASP.NET Core starters too, matching Next.js and Astro.
- Generated privacy pages explain the one-way hash, the daily salt and that no profile is created.
- **Marketing videos** in `marketing/videos/` (editing a page, blogging, forms and pipeline, shopping, site settings, media, trust and operations, overview reel), each in 16:9, 1:1 and 9:16 with a poster and `.srt` captions, and `pnpm marketing:videos` to re-record them from the local showcase.
- `scripts/publish-public.sh` leaves out the paths in `scripts/public-exclude.txt` (the video files for now).

- **Admin UI email through Resend** (`RESEND_API_KEY`, `EMAIL_FROM`; HTTP API, no new dependency): password reset, email verification (on sign-up and from the profile page), team invitations and resends, with branded HTML and text templates. Without a key, development logs the message and production logs only a warning. Failed sends are logged without secrets and audited as `email.send_failed`; the forgot-password answer is the same whether or not the account exists or the send fails.
- Team page: invite responses report `emailDelivery`, and the page offers the invite link to copy when the email wasn't sent.
- **Changed:** `EMAIL_PROVIDER` is no longer used; `requireEmailVerification` stays off so existing unverified accounts can still sign in.
- **Fixed:** Admin password reset. The forgot-password page called `/forget-password`, which BetterAuth 1.4 doesn't have (404); it now calls `/request-password-reset`, and the link is emailed instead of printed to the server log.
- **Security:** reset links, verification links and invite tokens are no longer written to logs in production.

- **Fixed:** Admin post editor: Create Post sends `author`, `categories` and `tags` (no more 400); drafts and scheduled posts open (`GET /v2/posts/{slug}/` honours `preview=1` with a write key); posts can be deleted and tagged; a deleted post's or page's slug can be reused (a live duplicate returns 409, never 500).
- **Fixed:** Admin landing-page sections show their fields (saved as `{ type, fields }`); gallery fields show thumbnails with add, replace and remove; Export is hidden from the demo visitor and roles the server refuses.
- **Fixed:** switching environment in the Admin header reloads the page content and the role for that environment.
- **Fixed:** the webhook dialog offers every event the API supports (forms, orders, media), grouped by area.
- **Fixed:** `create-loomwork-site` drops repo-only steps from chained scripts, so scaffolded Nuxt and SvelteKit sites build.
- **CI:** the database tests build the sample packages first.

- **Website videos:** the product videos on www.loomwork.link as CMS media: the overview reel on the home page, each feature's video on /features/, and a new /tour/ page; a `videos` collection and `video` section type in the loomwork-site sample; a native, lazy video player with transcripts; VideoObject JSON-LD and video sitemap entries; `pnpm marketing:web-cuts` (720p web cuts).
- **`pnpm showcase:provision --merge [--only <set>]`:** imports a sample over existing Production content without deleting anything.
- **Fixed:** merge and skip-existing imports matched collection items from another environment by number and added copies; they now match by `slug`.
- **Developer guide:** new pages for Forms, Products, Orders, Themes, Analytics, Audit log, Team and roles, and CLI tools; Commerce split into Products, Checkout and payments (same URL) and Orders; the sidebar is grouped by feature area.
- **Fixed:** Admin repeater rows are labelled by their content ("Size: 250 g", a variant's title or SKU) instead of "Item 1", and the add button names the item.
- **Security:** the Admin's pending-invites list no longer includes invite tokens (any member could list them, and a token is enough to join).

- **Security:** the Admin content proxy enforces the team-roles table: Editors can no longer change content types, collection schemas, locales, organization or SEO settings, the theme, delete authors or forms, or change commerce credentials; unknown `admin/*` areas are Admin-only. Editors can still save banners and social links.
- **Security:** Admin API key routes are for Owners, Admins and super admins only, by role in that environment, and only for an environment of the tenant in the URL (an Admin of one tenant could manage another tenant's keys). Environment details leave keys out below Admin.
- **Fixed:** form review and mention emails link to the response in the Admin (`/open/<environment>/content/forms/<form>/entries/<response>`); sign-in returns to `callbackUrl` when it is a path on this site.
- **Added:** the orders search also matches an exact SKU on any order line.

- **Fixed:** with two Admin tabs open, a change made in a tab showing one tenant could be saved to the tenant another tab had switched to. Requests to `/api/cms`, `/api/commerce` and `/api/forms` now name the environment the page shows (`X-Loomwork-Environment`); the proxies refuse a mismatch, and any write naming none, with `409 ENVIRONMENT_CHANGED` before anything reaches the API, and record `admin.environment_mismatch` (denied). A dialog explains it and offers Reload (never automatic).
- **Added:** Settings → Commerce says a disabled provider isn't offered at checkout, and a successful connection test of a disabled provider offers "Enable <provider> now".

#### Spec 061 - Notification banners

- **The `site.banners` site setting:** up to 10 ordered banners. Each has:
  - a message in limited Markdown, a title, a call to action and a tone;
  - a UTC start and end window, and a display time zone;
  - site or page scope: exact paths or `/prefix/*`, with exclusions;
  - dismissible and collapsible switches, locales and translations.

  The API validates them and sets `updated_at` on save, keeping it when a banner is unchanged.
- **`GET /v2/seo/site/`** returns only the banners active now, plus `banners_next_change_at`. With `preview=1` (write
  key) it returns all banners. Changes are audited as `seo.site.updated`, with field names only.
- **`@loomwork-cms/client`:** `SiteBanner`, `BannerLink`, `BannerText` and `BannerTone` types, and `seo.site({ preview })`.
- **Admin UI, Settings → Banners:**
  - status chips, and reorder by drag or buttons;
  - an editor with time-zone pickers showing UTC, path suggestions and a warning when a path matches no page;
  - a live themed preview in light and dark, at phone and desktop widths;
  - editors and above can save; viewers and the demo visitor get a read-only view.
- **Starters and the website:** banners sit under the demo bar and above the header.
  - The shared core is `activeBanners()`/`bannersHtml()`; ASP.NET Core has a C# port.
  - `/lw-banners.js` applies the dismissed and collapsed states before paint, keyed by id and `updated_at` in
    localStorage (no cookies). It is CSP-safe, and banners still show without JavaScript.
  - The theme gains AA-checked `--lw-banner-*` tone tokens.
  - Content caches expire at `banners_next_change_at`.
- **Samples:** banners on Ember & Oak (site-wide, dismissible), Harbor Table (`/reservations`, collapsible) and Relay
  (a maintenance warning). The pack validator checks banners.
- **Docs and checks:** a developer guide page, "Notification banners", an e2e `banners` project and banner checks in
  the responsive audit.

#### Spec 062 - Social links and sharing

- **`site.social`:** up to 12 profiles across 20 networks. When `organization.same_as` is empty it is derived from
  them, except email and RSS.
- **`site.sharing`:** the share networks in order, the page kinds that get a share bar, and a `via` handle.
- **Complete link previews per page kind:**
  - every kind has `og:url` (the canonical URL), `og:image:alt` and `twitter:image:alt`;
  - posts get `article:section` and `article:tag`;
  - collection items take their image from hero, featured or gallery fields, with alt text from `<field>_alt`;
  - products get `og:type=product` with `product:price:*` from the default variant;
  - events carry their date in the shared title and description.
- **Admin UI, Settings → Social:** an ordered profile list, the share options and a live preview. Changes are
  audited; viewers and the demo visitor get a read-only view.
- **Every starter and www:**
  - footer social links: icon and label, `rel="me noopener"`, 44 px targets, themed. The monochrome icons come
    from Simple Icons (CC0) or are drawn in-house;
  - a reusable `social_links` section;
  - a share bar after posts, and after pages, collection items and products when enabled. Links are built on the
    server, with no third-party scripts. Copy link and the device share sheet appear where supported, the bar
    always shares the canonical URL, and a `share` analytics event goes through the existing consent. The ASP.NET
    Core CSP is unchanged.
- **Samples:** fictional profiles on reserved `<network>.example` hosts, and share bars on every demo's posts,
  Wayfarer's destinations and Volta's and Ember & Oak's products. www's profiles stay empty until the real links
  exist.
- **Also:** a "Social links and sharing" guide page, an e2e `social` project, and a share-bar overflow check in the
  responsive audit.
- **Fixed:** Next.js post heads lost their `article:*` tags; product pages in Next.js, Astro and ASP.NET Core used
  the generic site SEO.

#### Spec 063 - Media metadata and discovery

- **Embedded IPTC/XMP metadata** in every sample-set and www image, with title, description (the alt text),
  creator, credit line, copyright, usage terms and licensor. Loomwork is credited only for media it made; photos
  carry their real photographer, source and licence, and GPS and camera data are stripped. Videos and PDFs get
  title, comment, artist and copyright. `pnpm media:metadata [<set>|www] [--check]` re-stamps idempotently, and the
  sample tests fail on missing metadata or leftover GPS data.
- **Media credit and licence fields:** migration `20261223000000_media_credits` adds them. They are set on import,
  included in export and backup, and editable through `PATCH /v2/media/{id}/` (audited) and in the Admin media
  library.
- **Structured data:** `resolveSeo` emits an `ImageObject` (with creditText, creator, license and
  acquireLicensePage) for pages, posts, items and products, and a `VideoObject` for each video. The starters'
  product and event JSON-LD use the same image object.
- **Sitemaps:** the API's page sitemaps and www's sitemap list images and videos.
### Showcase review build

- **Added:** the header's Menu button works without JavaScript (switched off, blocked or not loaded yet) in every
  starter and the website. "Menu" and "Close menu" links stand in for it with CSS `:target`, and the script hands
  over to the real button with no layout shift.
- **Fixed:** re-measuring the header while the menu was open closed it. A Next.js development hydration mismatch on
  notification banners is gone.
- **Fixed, deployment:**
  - the release image includes and builds the workspace packages, so the worker no longer fails with
    `ERR_MODULE_NOT_FOUND` for `@loomwork-cms/forms`;
  - the Dockerfiles have no build-cache mounts, which Railway's builder rejects.
- **Added:** `scripts/publish-public.sh` publishes HEAD to the public repository as one clean commit.

- **Changed:** demo sites end with a Loomwork panel after the footer, in Loomwork's own look on every theme. It has:
  - "This is a Loomwork demo", with a line saying the business is fictitious;
  - "Explore Loomwork →";
  - a "More demos" card for each other demo, with what it is, its starter and a colour swatch;
  - the project links.

  It replaces the plain "More demos" footer links. On demos, the site's footer keeps only its own Contact, Privacy
  and Cookie settings links.
- **Added, website:** a "Built with Loomwork" page (`/built-with-loomwork/`, a CMS page in the loomwork-site
  sample) on how loomwork.link runs on Loomwork: what it's made of, the features it uses, how a change reaches the
  page, and links to its source and content package. www's footer "Built with Loomwork" leads there.

- **Added:** gallery images open in the lightbox in every starter and the website, even without alt text. Each
  gallery is its own group, and its caption is never empty: the image's alt text, else "The Dolomites — photo 2 of 5" (the page title).
  Server-rendered links open the full image without JavaScript. Tiny images, logo grids and `data-no-lightbox`
  stay out.
- **Added:** `<field>_alt` lists (`gallery_alt`, `images_alt`) give each gallery image its own alt text and
  caption, and are never shown as facts. Every gallery in every sample set has one (65 galleries, 245
  descriptions). The schemas declare them, and a pack test checks them.
- **Changed, facts:**
  - choice values read as labels;
  - editorial flags are hidden;
  - an item's latitude and longitude become one "Location" linking to OpenStreetMap;
  - unit-suffixed numbers read naturally ("8 days").
- **Changed, ASP.NET Core:** repeater rows show their text without a heading and their facts on one line, and a
  section's only repeater is unlabelled.
- **Changed, form errors:** errors sit under their field with a marker; the field gets a bar and checkboxes an
  outline. The consent message says "Tick the box to continue".
- **Changed, samples:** Halcyon Hart's prices are up 33%; gift vouchers keep their face values.
- **Fixed:**
  - Nuxt and SvelteKit gallery photos no longer reuse the item's `image_alt`;
  - ASP.NET gallery alt is the image's own (no "Name (2/3)"), and quote and icon images read their `_alt`;
  - Astro and Next.js render logo lists as a logo grid.

- **Security:** site forms (Next.js, Astro, Nuxt and SvelteKit starters, and the website) no longer put what a
  visitor typed into the URL when the form is submitted before its script loads or without JavaScript. Every form
  posts to the site's own form route. The route refuses cross-site posts (a proxy-aware Sec-Fetch-Site/Origin check)
  and keeps the result in a signed, HttpOnly, 10-minute cookie scoped to the page; pages showing a result are
  never cached.
- **Fixed:** forms work without JavaScript. The server validates with the shared form engine and submits exactly as
  the script does, then redirects (post/redirect/get) to the errors and kept values, the next step, or the ending.
  A form with the Turnstile spam check says the check needs JavaScript and keeps the answers. In SvelteKit, the
  starter's own form-post check replaces the framework's, which refused same-site posts over http when `ORIGIN` was
  unset.
- **Security (Admin UI):**
  - sign-in over HTTPS no longer loops back to `/login` (the middleware now recognises the `__Secure-` session
    cookie);
  - forms with passwords or credentials always POST.
- **Fixed:** the Next.js Docker image has a writable `.next/cache`.

- **Added:** blog posts in every starter and on the website end with "Previous post" / "Next post" links
  (`nav.post-nav`, `rel="prev"`/`rel="next"`). They show the older and newer published post in the same locale and
  preview mode, with title, date and thumbnail, as two themed cards that stack on phones. The shared logic is
  `post-nav.ts`; ASP.NET Core has `Rendering/PostNav.cs`. They need one cached posts-list request.
- **Changed:** post bodies are a lightbox scope in every starter and the website, so content images enlarge,
  grouped per article. The website's post featured images always enlarge.
- **Added:** `pnpm showcase:lighthouse [--local] [--only=…]` runs Lighthouse for every showcase site, mobile and
  desktop, and prints a summary of the failing audits. Reports go to `.showcase/lighthouse/`. Only scores from the
  deployed sites are published.
- **Added:** `pnpm showcase:local --reimport` reloads every tenant's sample content. `--public=<template>` gives a
  remote preview through tunnels: media, the Admin origin, CORS, site URLs and the links between sites use the
  public URLs, and `.showcase/ngrok.yml` is written.
- **Changed:** the website's live demo links open in a new tab, announced to screen readers.
  `LOOMWORK_LINK_ORIGINS` (website) and `LOOMWORK_DEMO_LINKS` (starters) point them at the local or preview URLs.
- **Changed:** Ember & Oak has an editor-chosen menu of seven short links; About and FAQ move to the footer.
- **Fixed, from Lighthouse:**
  - www's hero image loads eagerly at high priority, and known images reserve their space;
  - code comments in the dark theme meet AA contrast;
  - ASP.NET repeater labels no longer skip a heading level;
  - Next.js and Astro sites have a site icon, so there is no `/favicon.ico` 404.
- **Fixed, from the end-to-end run:**
  - the SAMPLE SITE pill printed;
  - Volta's sequence slider lost keyboard input to the scroll that focusing it starts.
### Responsive design

- **Added:** `pnpm test:responsive`, an audit of every demo site and the website on 2024–2026 phones and tablets
  (portrait and landscape) and three desktop widths. It checks for horizontal overflow, overlapping text, touch
  targets, text size, iOS input zoom, broken images, fixed elements, demo-bar height, and the header menu's keyboard
  and screen-reader behaviour. Reports and screenshots go to `e2e/responsive/output/`.
- **Added:** a responsive header in every starter and the website: one row when the links fit, otherwise an
  accessible Menu button (Esc, focus return, scroll lock, 44 px targets). The shared core is `nav.ts`; ASP.NET uses
  `nav.js` and `NavLayout`.
- **Changed:** fluid layout foundations: grid children that can shrink, wrapping emails and URLs, CMS forms that
  size to their column, media capped at the column width, tables and code that scroll in their own box, 16 px form
  fields, 44 px link targets and whole-card links.
- **Changed:** the demo bar is at most two lines on phones (short text, with the full sentence kept for screen
  readers). The SAMPLE SITE pill has a 44 px target and respects safe areas, and the cookie banner and DJ player
  never cover it.
- **Fixed:** Ember & Oak's header wrapped and its cart was cut off at desktop widths, and its contact details
  overflowed. The main navigation could not be reached on phones in the Nuxt, SvelteKit and ASP.NET starters.
### Added

#### Lightbox

- **Image lightbox** in the Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core starters, and on the website.
  - **What opens:** content images (rich text, image and gallery fields and sections, steps, detail and post images, maps, product galleries, unlinked cards), and on the website the diagrams, feature art, how-it-works steps and demo screenshots.
  - **The dialog:** a native `<dialog>` with captions and "n of N"; ←/→ and swipe to browse; zoom to 2× with drag and arrow-key pan; Esc or backdrop to close, with focus returned; a live region. No dependencies.
- **Server markup** wraps eligible images in `<a href="<full image>" data-lightbox>`, so the image still opens without JavaScript.
  - Opt in with `data-lightbox` or `data-lightbox-scope`, opt out with `data-no-lightbox`, and group with `data-lightbox-group`.
  - The shared core is `lightbox.ts`; ASP.NET Core has `wwwroot/js/lightbox.js`. The Content-Security-Policy is unchanged.
- **Product pages** browse all of a product's images, and the link follows the selected variant.

#### Spec 060 - Site themes

- **The `theme` site setting:** mode, light and dark palettes (#RRGGBB), heading and body fonts from 16 open-source families (`THEME_FONTS`), corner radius, and header, hero, cards, buttons and density variants. The API validates it, and the TypeScript client has its types.
- **Distinct themes for the seven demos** (warm and earthy, editorial, fine dining, bright product, bold minimal, nightlife, product launch), checked against WCAG AA contrast in both schemes by the sample tests.
- **Admin UI, Settings → Theme:**
  - presets from the seven demo themes; light and dark palettes with live contrast checks and a one-click fix;
  - fonts shown in their own families, and layout variants as choice cards;
  - a live preview in both schemes;
  - saves through the site settings endpoint (audited), keeping other settings. Read-only for editors, viewers and the demo visitor.
- **Fixed:** the SEO settings page shows API validation errors by field, instead of "[object Object]".
- **Every starter and the website render the theme** (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core):
  - a pure `theme.ts` (C# port `Theming/SiteTheme.cs`, byte-for-byte equivalent) turns `site.theme` into `--lw-*`
    CSS custom properties for light and dark, with derived hover, soft, link, focus, danger and surface tokens;
  - `data-theme-header|hero|cards|buttons|radius|density` attributes on `<html>`, and the default colour scheme;
  - variant stylesheets for every option, built on the responsive header. The shop, forms, motion sections, player
    and footers follow the theme; the demo bar and SAMPLE SITE pill keep Loomwork's yellow;
  - no theme set means no change: no attributes, no styles and no font downloads.
- **Contrast guard:** text, muted, surface and button pairs below 4.5:1 are nudged to AA (the same algorithm as the
  Admin UI's theme editor), with a warning in development.
- **Self-hosted fonts:** the 16 `THEME_FONTS` families from `@fontsource` (SIL OFL, unmodified; latin
  400/600/700), copied in at build time by `scripts/fonts.mjs` (vendored into `wwwroot/fonts` for ASP.NET Core).
  Only the two families in use load, with `font-display: swap` and preloads.
- **`theme-color`, `color-scheme` and `/manifest.webmanifest`** come from the theme on every site.
- **ASP.NET Core** serves the theme tokens from `/theme.css` (ETag, content-hashed URL), so its strict CSP is unchanged.
- **The website** uses the Loomwork brand theme (`samples/loomwork-site`); its light/dark toggle defaults to the
  theme's mode.
- **Admin UI:** the theme editor's starter default uses pill buttons, matching the unthemed starters.
- **Fixed:** the website stylesheet had a `pre` rule left open, which swallowed the lightbox, grid and touch-target
  rules after it. The Next.js Docker image now includes `public/`.

#### Spec 059 - Showcase demos

- **`samples/halcyon-hart`,** "Halcyon Hart", a fictional event DJ:
  - content: a video hero, mixes, theme nights, packages with add-ons, an events calendar with booked dates, video case studies, testimonials, a press kit (PDF and ZIP), a gallery, social links and a small catalog;
  - forms: `booking` (a date check that jumps to "already booked", an estimate, and branching that sends weddings to review and corporate events to an assignment), `contact` and `newsletter`.
- **All Halcyon Hart media is generated by code (CC0):**
  - a seamless 16 s club-scene hero loop (WebM VP9 and MP4 H.264, 1080p and 720p, under 4 MB each), plus case-study clips and stills;
  - six mix previews from a small JavaScript synthesiser, with waveforms;
  - a press kit PDF and ZIP from the project's own writers;
  - `pnpm samples:av`. Sample tooling handles video, audio, PDF and ZIP with per-kind budgets.
- **Twelve showcase section types in the Nuxt/SvelteKit shared core:**
  - the sections: video hero, in-page navigation, mixes playlist, Spotify and Mixcloud embeds, theme nights, packages and pricing, events calendar (Event JSON-LD, .ics), video case studies with lightbox, testimonials, press-kit download, CMS form section and social links;
  - a persistent audio player that keeps playing across navigation (Media Session API, keyboard controls);
  - an `embeds` consent category with click-to-load placeholders, and per-category cookie settings.
- **Editor-chosen menus:** site settings accept `navigation.main` and `navigation.footer`. The Next.js/Astro core uses them when set and falls back to automatic menus otherwise. Volta's header is trimmed to six links.
- **Fixed:** the Volta exploded-view labels for the wheels, motor and drivetrain now sit clear of their parts.

#### Spec 058 - Showcase operations

- **Showcase manifest** (`scripts/showcase/showcase.json`): eight tenants, www plus seven demos.
- **`pnpm showcase:provision`** (idempotent):
  - tenants, branding and sample imports (dry run, then replace);
  - each site's base URL and form notifications, and 7-day retention on the demo tenants;
  - a read key and revalidation webhook per site, and the read-only visitor;
  - variables go to the gitignored `.showcase/railway-vars.env`.
  - Also `pnpm showcase:reset [set]`.
- **`pnpm showcase:local`:** the whole showcase on local ports, in its own compose project, for review before any deployment. `pnpm showcase:check [--local]` runs smoke checks for each host.
- **Read-only demo visitor** (`User.isDemoVisitor`):
  - personal data masked on the server (the `X-Loomwork-Mask-Personal-Data` header, honoured only with a write key or the provisioning secret);
  - a demo banner in the Admin UI;
  - no exports, keys, webhooks, backups, settings or account changes, and sign-ins rate-limited by IP.
- **Retention:** per-environment `settings.retention`, with a daily `retention-prune` job and a `retention.pruned` audit event.
- **Sample content gallery** in Settings, Sample content: sha256 check, dry run, and merge or replace import. Also `pnpm samples:index` and a release workflow that attaches the sample packages.
- **Nightly backups:** packages of every environment to a private S3-compatible bucket (`BACKUP_S3_*`, `BACKUP_RETENTION_DAYS`), listed and restorable (dry run first) in Admin Backups.
- **Runbook** (`deploy/railway/loomwork-link.md`), starting with "Step 0: review locally".
- **Changed:**
  - The worker starts every job from a registry, so scheduling and version cleanup now actually run.
  - Commerce quotes aren't written to the audit log.
  - The content proxy checks roles.
  - The import limit is configurable (`IMPORT_MAX_BYTES`).
  - Deploy templates generate `COMMERCE_SECRET_KEY`.
- **Fixed:** deleting or downloading an environment backup requires Owner or Admin.

- **`samples/volta`,** "Volta One", a fictional electric bike launch:
  - pages, features, specs, colourways, story moments, FAQs and a journal;
  - a pre-order deposit in 4 colours × 3 frame sizes, plus accessories;
  - forms: `book-test-ride` (routed to a studio per city), `contact` and `newsletter`.
- **Code-rendered media for Volta,** all drawn from one 3D model of an original bike (`pnpm samples:graphics volta`):
  - parallax hero layers, exploded-view part layers with alignment data, a 36-frame 360° spin, colourway renders, close-ups and story renders;
  - CC0 and public-domain city and landscape photos.
- **Motion sections in the Next.js and Astro shared core:**
  - the sections: `parallax_hero`, `pinned_sequence`, `exploded_view`, `image_sequence` (scroll scrubber), `counters`, `story_band` (horizontal scroll), `colour_switcher` (bound to commerce variants with `?sku=` deep links) and `feature_spotlight`;
  - they use CSS scroll-driven animations with a fallback, stay static under `prefers-reduced-motion`, and are readable without JavaScript;
  - cross-document view transitions;
  - axe finds 0 violations on the demo's pages.
- **Demo marking (spec 052 revision),** in every starter:
  - a compact signal-yellow demo bar and a fixed "SAMPLE SITE" badge, both in labelled landmarks;
  - footer links to loomwork.link, the demo gallery, the source and the project page;
  - a "More demos" list (`LOOMWORK_DEMO_LINKS`).
- **Launch demo screenshots and a scroll-through video** in `website/public/images/screenshots/demos/launch/`.
- **`create-loomwork-site`** offers the `volta` and `loomwork-site` samples.
- **Fixed:** choice fieldsets only carry `aria-required` as radio groups, and form links stay reachable on demo sites.

#### Spec 052/055 - Website

- **Website on Loomwork:** www.loomwork.link renders its marketing pages, quick starts and blog on request from the Loomwork tenant through `@loomwork-cms/client`.
  - Content is cached in memory for 5 minutes and cleared by a signed `/api/revalidate` webhook.
  - When the CMS is down, the last good copy is served; a freshly started server answers with a 503 page.
  - The developer guide stays Markdown in the repo. The site runs on Astro's Node adapter, with a Dockerfile and `railway.json`.
- **`samples/loomwork-site`:** the website's content as a sample set (four page types, four collections, 15 pages, 3 posts, and `contact` and `newsletter` forms), loadable like the demos. Sample tooling supports fenced code blocks and a `"fictional": false` flag for real sites.
- **Conversion pages:**
  - `/demos/` (seven demos), `/start/<framework>/` quick starts (with HowTo JSON-LD), `/roadmap/`, `/changelog/`, and `/samples/` with its `index.json`;
  - "Try the CMS" with the visitor login from the environment, and newsletter sign-up;
  - calls to action tracked as conversion events.
- **Launch features:** `/contact/`, a generated `/privacy/`, cookieless PostHog with consent for cookie-setting providers, footer credits, and share images drawn from CMS titles.
- **Changed:** the canonical host is `https://www.loomwork.link`.

#### Spec 057 - Commerce

- **"Commerce catalog" content template:**
  - collections `products` and `product-categories`;
  - a variants repeater with SKU, options, minor-unit prices (`format: "money"`), currency, stock and Shopify variant ids;
  - installable from Settings, Commerce or `POST /v2/admin/commerce/catalog/install/` (idempotent; merges into an existing shop collection).
- **Public commerce API (read key):**
  - products with flattened variants, availability and price ranges;
  - cart quotes re-priced from the published catalog, with `UNKNOWN_SKU`, `ARCHIVED`, `OUT_OF_STOCK`, `QUANTITY` and `MIXED_CURRENCY` problems;
  - checkout through Stripe Checkout Sessions, PayPal Orders v2 (server capture), the Shopify Storefront `cartCreate` and Amazon Pay Checkout v2 (signed button payload, server completion);
  - order status by token. Rate limits use the forwarded visitor IP.
- **Provider webhooks** at `/v2/commerce/webhooks/:provider/:environmentRef`: signatures are verified (Stripe, PayPal, Amazon Pay's SNS signature, Shopify HMAC), and each provider event id is handled once.
- **Orders:**
  - a state machine (pending → paid, failed or canceled; paid → refunded), with stock decremented when paid and a timeline;
  - an admin list, detail, fulfilment, notes and CSV export (formula-safe);
  - `order.*` webhook events, without personal data.
- **Write-only provider credentials** per environment, sealed with AES-256-GCM (`COMMERCE_SECRET_KEY`), with connection tests and webhook URLs. `COMMERCE_TEST_ONLY=true` refuses live payments.
- **Admin UI:**
  - Settings, Commerce: provider cards with write-only credentials, test or live mode, webhook URLs, connection tests and catalog install;
  - Commerce, Orders: list, filters, detail, fulfilment, notes and CSV export;
  - currency inputs that store minor units.
- **Starters (all five):**
  - `/shop`, `/shop/<slug>` (variant picker, Product and Offer JSON-LD), `/shop/cart` and `/shop/thanks`;
  - a cart in `localStorage`, re-priced through the site's `/api/commerce/quote` on every change;
  - hosted checkout through the site's server routes. PayPal's SDK and Amazon Pay's checkout.js load only after a visitor chooses them;
  - ecommerce analytics events for GA4, Google Tag Manager, PostHog and Plausible.
- **Clients:** `commerce.*` in `@loomwork-cms/client`, `Commerce.*Async` in `Loomwork.Client`.
- **Sample sets:** a shop catalog in all five, and a developer guide page "Commerce".
- **Changed:** collections can have repeater fields, and schemas keep extra field properties.
- **Security:**
  - Demo sites render checkout only in provider test mode, and refuse (`LIVE_MODE_IN_DEMO`) otherwise.
  - Orders, credentials and provider events are never exported, backed up, logged or audited by value.

#### Spec 056 - Audit logging

- **API audit store** (`AuditEvent`): records every write under `/v2/`, export downloads, and every 401, 403 and 429, with actor, action, outcome, resource and request context.
  - Writes are batched and never block a request.
  - A route-to-action map (`api/src/shared/audit/route-map.ts`) comes with a test that fails for any unmapped mutating route.
- **`X-Loomwork-Actor`:** the Admin UI's content and forms proxies send the person's email, and the MCP server sends `mcp`. The header is trusted only with write keys or the provisioning secret.
- **New endpoints:** `GET /v2/admin/audit/` (filters, cursor pagination) and `GET /v2/admin/audit/export.csv`.
- **System events:** scheduled publishing, failed webhook deliveries, form notifications, import and restore counts, and pruning.
- **Admin UI:**
  - every POST, PUT, PATCH and DELETE route records an entry, enforced by a route-scan test;
  - BetterAuth events are recorded: sign-in and failed sign-in, sign-up, sign-out, password change and reset, email verification, OAuth link and unlink;
  - Settings, Audit Log shows one timeline merging Admin and API events, with filters, a detail drawer, and CSV and JSON export (exports are audited).
- **Per-tenant retention:** 30, 60, 90, 180 or 365 days, 2 years, or forever (the default).
  - Owners or super admins only, with typed-name confirmation and a count of what would be pruned.
  - Synced to every environment's API organization.
  - Pruned daily by the API worker's `audit-prune` job and by `pnpm --filter admin audit:prune`, and each run records `audit.pruned`. Pruned entries cannot be recovered.
- **Removed:** the non-working `logAccessDecision`.
- **Security:** audit metadata stores only field names, versions and counts. Passwords, tokens, keys, Authorization headers and query strings are never recorded.

#### Showcase media

- **Sample media:** every post and collection item in the five sample sets now has its own lead image.
  - Ember & Oak: generated product shots for its 12 coffees.
  - Harbor Table: event posters, menu-section cards, and 8 CC0 or public-domain dish photos; events gained a `gallery` field.
  - Relay: 7 new product screens.
  - Northlight: identity boards for every case study.
  - Wayfarer: locator maps for 14 destinations, drawn from Natural Earth (public domain) coastlines.
- `samples/MEDIA-AUDIT.md` and `pnpm samples:audit [--write]` report image coverage per item. The sample-set tests fail on items without a lead image, lead images shared within a collection, and images over 1600 px or 350 KB. `pnpm samples:media` now fits photos inside those limits.
- **Website graphics generated by code** (`pnpm website:graphics`), in light and dark as SVG and WebP:
  - a hero, eight feature illustrations, the architecture and forms-pipeline diagrams, four how-it-works steps and text-only framework badges;
  - an image manifest (`website/src/lib/images.ts`) and `website/public/images/CREDITS.md`.
- `pnpm website:screenshots` (Playwright) captures the Admin UI and the demo sites.

#### Spec 052/053 - Starters: demo mode, CMS forms, analytics

- **Nuxt and SvelteKit** render CMS forms with `@loomwork-cms/forms`:
  - step-by-step and single-page layouts, progress, Back/Next and Enter, conditional fields, jump rules, calculations and hidden query fields;
  - accessible native controls for every field type, errors linked with `aria-describedby`, and focus moving to the first error;
  - the site's own `/api/forms/<key>/submit` and `/events` routes forward with the server-held key and map 422/403/409/429 errors;
  - Turnstile on the last step;
  - pages: `/contact` (the CMS `contact` form, or a built-in fallback), `/forms/<key>`, `/privacy` (generated from what is enabled) and `/demo`.
- **ASP.NET Core** has a C# port of the form engine (tests mirror `packages/forms`):
  - `/contact` and `/forms/{key}` run as a server-side step flow with encrypted state, antiforgery, Turnstile, view and start events, mapped API errors and a built-in fallback;
  - a Content-Security-Policy built from configuration;
  - the site listens on `$PORT`, and the container trusts forwarded headers.
- **Demo mode** (`LOOMWORK_DEMO=true`) in every starter: a banner saying the business and everything offered are fictitious, "Fictitious, for demonstration only" notices on listings, buy/book/sign-up actions pointing to `/demo`, "(Loomwork demo)" page titles, and a fictitious-business description in the organization JSON-LD.
- **Next.js and Astro** use a shared renderer on `@loomwork-cms/forms`:
  - `/contact`, `/forms/<key>`, `/privacy` and `/demo`;
  - the site's own `/api/forms/<key>` and `/events` routes, plus `/api/site-config`, which serves the public analytics and Turnstile settings at run time, so prerendered pages pick up the deployed environment without a rebuild.
- **The Astro starter now always uses the Node adapter:**
  - Content pages stay prerendered, but the static files are now in `dist/client`.
  - The forms, config and privacy pages run on demand.
  - The Docker image listens on `$PORT`, and `--build-arg LOOMWORK_ADAPTER=static` prerenders instead.
- **Removed:** `CONTACT_FORM_ACTION` and the mailto contact forms (replaced by CMS forms).
- **Footer on every page:** Built with Loomwork, Source code (AGPL-3.0), Made by Brent Ferree, Contact and Privacy.
- **Pluggable analytics:** PostHog and Plausible (both cookieless), and GA4 and GTM behind a consent banner with Consent Mode v2 defaulting to denied. One `track()` sends to every enabled provider. Each starter README has an Analytics section.

#### Spec 054 - AI agents and MCP

- `@loomwork-cms/mcp` (MIT): an MCP server for AI coding agents, run with `npx @loomwork-cms/mcp` (stdio) or served by the API at `/mcp` (stateless Streamable HTTP, `MCP_ENABLED=true`, same bearer keys; read keys get read tools only)
  - Read tools: `describe_content_model`, `list_content`, `get_content`, `search_content`, `get_seo`, `list_forms`, `get_form`
  - Write tools, registered only with a write key: `seo_audit`, `create_page_type`, `update_page_type`, `create_collection`, `create_draft`, `update_draft`, `publish`, `upload_media`, `form_submissions`, `form_report`, `export_content`
  - Resources: the developer guide, page-type and collection schemas, and the OpenAPI document; prompts: `implement_page_type`, `model_content`, `migrate_content`, `add_form`
  - Safety: drafts never publish; `publish`, edits to published content and removing page-type fields need `confirm: true`; results are size-capped and paginated; no tool reaches keys, users, tenants or webhooks; every request carries `X-Loomwork-Actor: mcp`
- `AGENTS.md` for the repository, the website, the packages and every starter (each with a `CLAUDE.md` pointer), an "AI-assisted development" section in each starter README, and the developer guide page "Build with AI agents"
- The API Docker image builds the workspace packages it depends on (`@loomwork-cms/client`, `@loomwork-cms/forms`, `@loomwork-cms/mcp`)

#### Spec 055 - Implementor tooling

- `create-loomwork-site` (MIT): scaffold a site from any of the five starters, interactively or with `--framework`, `--sample`, `--dir`, `--yes`, `--force`. It uses published dependency versions instead of workspace links, writes a standalone Dockerfile and a `.env` with fresh secrets (plus the demo stack's keys from `.env.demo`), prints the next steps, and refuses non-empty folders without `--force`. Templates are bundled at build time; inside the repository it copies `starters/` directly
- `@loomwork-cms/cli` (MIT): `loomwork codegen` generates TypeScript declarations or C# records (System.Text.Json) for page types, collections, components and published forms' answers, plus a `ContentTypes` map. Output is deterministic; `--check` is for CI and `--input` for offline models; settings come from the environment or `.env`
- Railway config as code (`railway.json`) for every starter, a "Deploy on Railway" section in each starter README, and `deploy/railway/starters.md` (variables and template steps)
- Dev container (`.devcontainer/`) for GitHub Codespaces: Docker in Docker, Node 22 with pnpm, .NET 11 and 8, `pnpm install` on create, forwarded API, Admin UI and Next.js starter ports; an "Open in Codespaces" badge in the README
- Root scripts: `pnpm create-site`, `pnpm codegen`, `pnpm tooling:test`

#### Spec 053 - Form builder

- **`@loomwork-cms/forms`** (`packages/forms`, MIT): the shared form engine. It covers definitions (21 input types plus statement, heading and section), conditional logic (`all`, `any`, 12 operators, `$score`, `$hidden.*`, `$meta.*`), cascading visibility, step paths and forward jump rules, coercion and cleaning, validation with readable messages, scoring, endings, safe calculation formulas (no `eval`), merge tags, and definition validation. 49 tests

- **Forms API:**
  - forms with draft definitions and published versions; publish, close, duplicate and versions; import and export of one form; nine built-in templates;
  - `GET /v2/forms/:key/` (the published definition without admin-only fields, public settings and a signed started token), view and start counters, file uploads (images and PDFs, 10 MB), and save and continue (30-day resume tokens, partial entries).
- **Submissions:**
  - validated with `@loomwork-cms/forms` against the published version; a 422 lists field errors;
  - Turnstile, honeypot and per-visitor rate limits use the forwarded visitor IP for key-authenticated server-to-server requests;
  - limits and scheduling return 409 `FORM_CLOSED`; spam rules (blocked emails or words, minimum time) mark responses without telling the sender;
  - endings render merge tags.
- **Processing pipeline:**
  - step types: notify, autoreply, webhook (signed, 4 attempts), assign (including round robin), update, branch, review (pause and decide), delay and end;
  - `when` conditions, including `$meta`; every step is recorded on the timeline;
  - runs inline or through the new forms queue and worker, with a sweep for delays and review reminders; dry-run endpoint.
- **Inbox:**
  - filters, search, sorting and pages; single and bulk updates with timeline events and the actor;
  - notes with @mentions, review decisions, reruns and resending notifications;
  - reports (totals, daily series, funnel, field summaries including NPS) and CSV/JSON exports protected against formula injection.
- **Form webhook events:** `form.submission.created`, `.updated`, `.status_changed`, `.disposition_set`, `.assigned`, `.review_requested`, `.approved`, `.rejected` and `.note_added`, plus `form.pipeline.step_failed`, `form.published`, `form.closed` and `form.all`.
  - Answers are sent only with `include_answers` on the subscription.
  - New delivery headers: `X-Loomwork-Event`, `X-Loomwork-Timestamp`, `X-Loomwork-Signature` and `X-Loomwork-Delivery`.
  - The webhooks guide has a "Form events" section with signature checks in Node and C#.
- **Transfer:** forms are included in export, selective export (`form:<key>`), backup and restore. Submissions never are.
- **Sample sets:** a `contact` form in all five, Harbor Table's `catering-inquiry` and Northlight Studio's `project-brief`.
- New env vars: `FORMS_TOKEN_SECRET` (falls back to `JWT_SECRET`), `FORMS_PIPELINE` (`queue` or `inline`), and `ADMIN_PUBLIC_URL`, which links reviewer and @mention emails to the Admin UI.
- **Admin UI, Forms** (under Content):
  - a list with status, responses and last response; a template gallery; blank forms; duplicate; JSON import and export; delete with typed confirmation;
  - a three-pane builder: a searchable palette with saved presets; a drag-and-drop canvas on a 12-column grid (reorder, move between pages, drag to resize, duplicate, delete); page and ending rails; and an inspector with General, Options (bulk paste, scores), Rules, Logic (nested condition builder) and Advanced tabs;
  - undo and redo, draft autosave, live desktop and mobile preview through `@loomwork-cms/forms`, publish with inline definition errors, version history with a field-level diff and restore, and keyboard shortcuts plus a keyboard alternative for every drag.
- **Admin UI, pipeline designer:** a visual designer with branch lanes, review steps with approve and reject exits, a step palette, a side panel per step with a merge-tag picker, validation on the canvas, and a dry run in the browser.
- **Admin UI, entries:**
  - an inbox with filters, search, bulk actions, star and read state, and CSV/JSON export;
  - entry detail with answers, timeline, notes, workflow fields, review decisions, resend, rerun and a print view.
- **Admin UI, reports and settings:**
  - reports with KPI tiles, submissions over time, a completion funnel and accessible SVG charts per question;
  - settings for workflow, spam, limits and scheduling, confirmation and integrations.
- **Admin UI proxy:** `/api/forms` forwards to `/v2/admin/forms` with role checks (Viewer reads, Editor changes, Admin deletes) and the `X-Loomwork-Actor` header. The Admin UI's dev, build, type-check, CI and Docker steps build the form engine first.

#### Spec 052 - Launch, live demos (in progress)

- **Forms API**: `POST /v2/forms/:form/submissions/` (read key) stores contact and other submissions (`FormSubmission`; no IP stored), verifies Cloudflare Turnstile when `TURNSTILE_SECRET_KEY` is set, drops honeypot (`website`) submissions silently, limits each IP to 5 per 10 minutes, and emails the environment's `settings.forms.notify_to` (or `FORMS_NOTIFY_TO`) through Resend (`RESEND_API_KEY`, `FORMS_FROM`) with Reply-To set to the sender; failed sends are recorded, not fatal. `GET /v2/admin/forms/submissions/` (write key) lists them
- **Client support**: `forms.submit()` in `@loomwork-cms/client`, `Forms.SubmitAsync()` in `Loomwork.Client`
- **robots.txt rules**: `settings.site.robots.rules` (Allow/Disallow paths per user agent, merged into that agent's group) and `robots.extra` (verbatim lines, control characters stripped); `noindex` still wins

- **CLA check** (`.github/workflows/cla.yml`, `scripts/cla-check.mjs`): every commit author in a pull request must be a maintainer, a bot, listed in `.github/cla-signatures.json`, or sign with the line from `CLA.md` (their own @username) in the description; unlinked commit authors fail. Tests in `scripts/tests/cla-check.test.mjs`
- **Licensing documents**: `LICENSING.md` (which folder is under which license and what that means for users), `COMMERCIAL.md` (commercial license for those who can't meet the AGPL), `CLA.md` (draft contributor license agreement, signed by a line in the first pull request; also in the PR template) and `TRADEMARKS.md` (use of the Loomwork name and logo). Copyright holder and licensor: Brent Ferree; contact info@loomwork.link
- **Source code link in the Admin UI** (AGPL-3.0 section 13): the sidebar links to the source, `NEXT_PUBLIC_LOOMWORK_SOURCE_URL` (build arg; `LOOMWORK_SOURCE_URL` in the root compose file) points it at a modified version's repository; non-http(s) values fall back to upstream
- **Starter kits: aspnetcore** (`starters/aspnetcore`): ASP.NET Core Razor Pages site for .NET 8 and .NET 11 on `Loomwork.Client`; schema-driven pages, sections, collections, blog, FAQ and locales; head tags from the `seo` block; output caching with tag eviction from a signed revalidation webhook; cookie-gated server-side preview; CMS redirects; proxied robots, sitemaps, llms and RSS; renderer tests over all five sample sets and live smoke tests; Dockerfile

#### Starter kits: Next.js, Astro
- **`starters/nextjs`** (Next.js 16 App Router): ISR with on-demand revalidation from a signed webhook (`revalidateTag`/`revalidatePath`), draft preview with `draftMode` (write key server-only), redirects and locale routing in `proxy.ts`, `generateMetadata` from the `seo` block, `next/image`, Dockerfile (standalone)
- **`starters/astro`** (Astro 6): static by default (`dist/_redirects` from Loomwork redirects, rebuild on webhook documented); `LOOMWORK_ADAPTER=node` adds on-request rendering with an in-memory cache, preview, a verified revalidation webhook that can trigger a build hook, and redirect middleware; secrets via `astro:env`; `astro:assets` responsive images; Dockerfile (Node server)
- Both render any sample set without code changes: content model discovered from the API, field types inferred from values, the 8 core section components plus generic rendering for others, FAQ, blog with pagination and category/tag/author listings, posts with author card and related posts, generic page types and collections, localized routes with a language switcher; `<head>` entirely from the `seo` block; `robots.txt`, sitemaps, `llms.txt`, `llms-full.txt` and `rss.xml`; light/dark, WCAG AA, no CSS framework
- Shared framework-neutral core (`src/lib/loomwork/`), unit tests over all 5 sample sets, a smoke test against the live demo, screenshots; root scripts `starters:test`, `starters:nextjs`, `starters:astro`

#### Starter kits: Nuxt, SvelteKit
- `starters/nuxt` (Nuxt 4, SSR on port 4200) and `starters/sveltekit` (SvelteKit 3, Svelte 5, adapter-node on port 4201): schema-driven sites that render any Loomwork environment, including all five sample sets, without code changes
- Routes from content: page type and collection `url_pattern`s (detail routes, parent listings, `#` anchors shown inline), the site's posts pattern (blog index with pagination, category, tag and author archives), a `/collections/<key>` fallback, and `/<locale>/` routes with a language switcher from `seo.alternates`; navigation built from the home, landing, FAQ and contact pages and the blog
- Components for the eight core sections, the hero, contact page, posts (author card, terms, related posts) and cards, plus a generic renderer for every field type (text, rich text, number, date, dropdown, boolean, media, reference, repeater, component, component picker)
- `<head>` from the resolved `seo` block via `headTags()` (`useHead` / `<svelte:head>`); robots.txt, sitemap index and child sitemaps, llms.txt, llms-full.txt and rss.xml proxied with the base URL swapped for `SITE_URL`; CMS redirects (including 410) in server middleware / `hooks.server`
- Draft preview with a signed httpOnly cookie and the write key kept server-side; `/api/revalidate` verifies the webhook HMAC and purges the in-memory stale-while-revalidate cache
- Unit tests over all five sample sets through a fake API (loader, routing, sections, components), smoke tests against the demo API (status, title, canonical, og:image, JSON-LD, no write key in HTML, JS or build), Playwright screenshots (light/dark, desktop/mobile), Dockerfiles and deploy notes
- Root scripts `pnpm starters:test`, `pnpm starters:build`, `pnpm starters:smoke`; `starters/*` added to the pnpm workspace

#### Spec 039 - SEO, Social Sharing, Structured Data and AEO
- **Data**: nullable `seo` JSON on page, post and collection item versions (localized, versioned, carried forward and restored with content); `Redirect` model; site settings in `Organization.settings.site`; per-type `schema.seo` on page types and collections (now kept by the admin schema routes); migration `20261218000000_seo_redirects`
- **resolveSeo**: a pure function from site settings, type config, item, raw `seo`, locale and alternates to a block with title, description, canonical, robots, answer, Open Graph, X card, hreflang alternates, JSON-LD (WebSite with SearchAction, Organization or local business, BreadcrumbList, the main node with `json_ld_map`, BlogPosting with author and publisher, FAQPage, HowTo, extra nodes) and ready-to-render `meta_tags` and `link_tags`
- **Delivery**: pages, posts and collection items (single and list) return `seo` and raw `seo_fields` (collection items in `meta`, so they can't collide with a field); `?seo=0` omits them; `?format=md` returns a page or post as Markdown
- **Writes** accept `seo` (Zod-validated: titles 255, descriptions 500, up to 50 FAQ entries, http(s) URLs); `null` clears a key. Pages and posts accept a new `slug`: a published item that moves gets a 301 from each locale's old path, and existing redirects are re-pointed so they never chain
- **Public routes** (read key): `/v2/seo/site/`, `robots.txt` (site noindex, AI crawler rules, sitemap), `llms.txt`, `llms-full.txt`, `sitemap.xml` (index) and `sitemaps/{pages|posts|<collection>}.xml` (lastmod, hreflang alternates, images), `redirects/` (with `?path=` lookup that counts hits)
- **Admin routes**: `GET|PUT /v2/admin/seo/site/`, `GET /v2/admin/seo/audit/` (missing and duplicate titles and descriptions, length, alt text, sharing image, noindex in production, broken internal links, orphan pages, incomplete structured data), `/v2/admin/redirects/` CRUD; internal `PUT /v2/internal/organizations/:id/site-defaults`
- **Packages** (spec 050, additive): `versions[].seo`, optional `site` (merged on import, never replacing the target's `base_url`), `redirects` as a new kind; media URL rewriting covers both
- **Admin UI**: SEO tab in the page, post and collection item editors (fields with counters, desktop and mobile search preview, Facebook/LinkedIn, X and Slack share previews, checklist, FAQ and how-to editors, generate description and answer from the content); Settings → SEO (site, organization, AI crawlers, llms.txt, robots.txt and llms.txt previews); Settings → Redirects; SEO audit page linking to each editor
- Non-production environments default to noindex: provisioning sets it unless the environment already has a value

#### Marketing kit
- `marketing/`: launch kit for spec 038 section L: positioning, messaging and boilerplate; launch blog post and four technical deep dives (SEO/AEO held until spec 039 ships); X, LinkedIn, Reddit, Show HN, Product Hunt and dev.to drafts; a two-week launch calendar; launch and onboarding emails; press kit with a founder-quote placeholder; 90-second demo script and storyboard with a 5-minute walkthrough outline
- Social and OG images (1200×630, 1080×1080, 1500×500, 1270×760) as SVG sources and PNGs, generated from the brand tokens and mark by `marketing/tools/render-assets.mjs` (sharp)
- All copy is a draft for owner review; nothing has been posted, and owner inputs are marked `[[OWNER: …]]`

#### Marketing website and developer guide
- `website/`: Astro static site for loomwork.link with Home, Features, Starters, Pricing, Blog, Community and 404 pages, in the Loomwork brand (Weave mark, palette, self-hosted Space Grotesk and Inter), light and dark themes (system default, toggle, no flash), responsive layouts and 44px touch targets
- Developer guide under `/docs` (18 Markdown pages: quick start, concepts, content modeling, delivery API with curl, TypeScript and .NET examples, API reference, SEO rendering, sitemaps/robots/llms.txt/redirects, webhooks, preview, localization, media and storage, environments and keys, backups, workflow and scheduling, deploying, security, contributing) with sidebar, on-page navigation, Pagefind search and copy buttons on code blocks
- Site SEO: per-page title, description and canonical; Open Graph and X cards with 1200×630 share images generated at build time (opentype.js + sharp, no system fonts); JSON-LD (Organization, WebSite, SoftwareApplication, BreadcrumbList, TechArticle, BlogPosting); sitemap, robots.txt, `llms.txt`, `llms-full.txt` and an RSS feed
- Launch blog post
- `website/tests/dist.test.mjs`: checks the built site (head tags, JSON-LD, internal links and fragments, sitemap coverage, text outputs, and that no other CMS products are named)
- Root scripts `pnpm website:dev`, `pnpm website:build` and `pnpm website:test`; `website` added to the pnpm workspace; reviewed license exceptions for the OFL-licensed brand fonts

#### Deployment templates
- `deploy/README.md`: choosing a target (effort, rough cost ranges, managed vs self-managed), the common architecture, a reference of every environment variable, media storage requirements, a security checklist, the migration/bootstrap/upgrade order, backups, observability, and app changes that would simplify deployments
- `deploy/docker-host/`: production compose for a single VM with Caddy (automatic HTTPS; `/v2/internal/*` and `/metrics` blocked on the API host), one PostgreSQL server with two databases, password-protected Valkey, no published data ports, healthchecks, resource limits, log rotation; `generate-secrets.sh`, `backup.sh` and a step-by-step Ubuntu guide
- `deploy/azure/`: Bicep + Azure Developer CLI template: VNet-integrated Container Apps (internal-only API behind a public gateway, Admin UI, worker, Valkey), migration and bootstrap Container Apps Jobs, private PostgreSQL Flexible Server, Blob Storage with a public `media` container, Key Vault secrets via managed identity, ACR remote builds, Log Analytics
- `deploy/aws/`: OpenTofu/Terraform module: VPC (or existing subnets), ECS Fargate services and one-off task definitions, ALB with HTTPS and rules that block `/v2/internal/*` and `/metrics`, RDS PostgreSQL, ElastiCache (Valkey), public-read S3 media bucket, Secrets Manager, ECR, CloudWatch logs
- `deploy/gcp/`: OpenTofu/Terraform module: Cloud Run (internal-only API, public gateway and Admin UI, worker pool), Cloud Run jobs for migrations and bootstrap, Cloud SQL PostgreSQL, Memorystore, Cloud Storage via the S3 API, Secret Manager, Artifact Registry
- `deploy/render/render.yaml` (Blueprint), `deploy/fly/` (`fly.toml` per app) and `deploy/railway/` (guide)
- `deploy/gateway/`: Caddy image that keeps `/v2/internal/*` and `/metrics` private on platforms that cannot block paths
- `deploy/images/release.Dockerfile`: worker image that also migrates both databases and runs the bootstrap (`loomwork-release migrate|bootstrap`), for platforms that cannot select a Dockerfile build target

#### Demo stack for starters
- `pnpm demo [sample-set]` (`scripts/demo-stack.sh`): isolated stack with a sample content set loaded into the Demo tenant's Development environment; writes the starter settings to `.env.demo`. `pnpm demo:down` removes it.
- `admin/scripts/environment-keys.ts`: print an environment's keys for local tooling

#### Deployment support in the API
- `REDIS_URL` supports `rediss://` (TLS), ACL usernames, URL-encoded passwords, database numbers and IPv6 hosts (resolves both address families)
- `TRUST_PROXY` (true, hop count or CIDR list) so rate limits see real client IPs behind a proxy

#### One-command local run
- Root `docker-compose.yml`: `docker compose up` runs the whole product with no cloud accounts: PostgreSQL (content + admin), Valkey, Azurite, migrations, CMS API, job worker and Admin UI, with healthchecks and ordered startup; every host port is configurable and there are no fixed container names, so `-p <name>` runs isolated copies
- Production Docker images: `api/Dockerfile` (Node 22 alpine, non-root; `runtime` target for API and worker, `migrate` target) and `admin/Dockerfile` (Next.js standalone server; `tools` target for migrations and bootstrap); repo-root `.dockerignore`
- First-run bootstrap (`pnpm --filter admin bootstrap`, run by the `bootstrap` service): idempotently creates a super admin (generated password printed once, or `LOOMWORK_ADMIN_EMAIL` / `LOOMWORK_ADMIN_PASSWORD`) and, on a fresh install, a "Demo" tenant whose Development, Staging and Production environments are provisioned in the API with working keys
- Root `README.md` with a quick start; root `.env.example` documents the compose settings and which secrets must be overridden outside local use
- Root scripts `pnpm docker:all` / `pnpm docker:all:down`

#### Sample content sets
- Five complete sample sets in `samples/` for fictional businesses, all text written for Loomwork and released under CC0: **Ember & Oak Coffee** (roaster: shop, brew guides with HowTo, cafés with opening hours, French translations), **Wayfarer Journal** (travel magazine: long-form stories, destinations with coordinates and galleries, day-by-day itineraries), **Relay** (SaaS: features, pricing, changelog, guides, customer stories, compare by category; doubles as a template for Loomwork's own site), **Harbor Table** (restaurant: menu with dietary flags, events, chefs, reservations with Restaurant JSON-LD) and **Northlight Studio** (agency: case studies, services, team, testimonials, careers)
- About 330 content items across the sets (75 pages, 63 posts, 227 collection items), each version with a full spec 039 `seo` object; every type has `schema.seo`; each set has `site` settings and redirects
- A shared core schema (`home`, `landing-page`, `contact-page`, section components, `faqs`) so starter kits can render any set
- 377 media files: CC0/public-domain photos (credited in each set's `media/CREDITS.md` and `credits.json`) and generated logos, share images, avatars, icons, product mockups, maps and portfolio pieces
- Tooling in `samples/tools/`: `pnpm samples:build` (sources to Loomwork packages in `samples/dist/`, media inline), `pnpm samples:load` (import through `POST /v2/admin/import/`, with `--mode` and `--dry-run`), `pnpm samples:test` (references, field schemas, media, SEO, lengths, credits), `pnpm samples:graphics`, `pnpm samples:media`, and an Openverse photo search with contact sheets
- DB test `api/tests/db/samples.db.test.ts`: every built pack imports with no warnings and the expected counts, and no placeholder media URL remains

#### Admin UI: Loomwork branding and dark mode
- Loomwork mark and wordmark in the sidebar and sign-in pages; `Loomwork` page titles; app icon as favicon
- Brand palette (Ink, Warp indigo, Weft saffron, Linen) as the light theme and a Night-based dark theme; Space Grotesk headings, Inter body
- Dark mode works: the theme provider is now mounted (it never was), with a light/dark/system toggle in the header
- The saved colour mode (profile or toggle) is applied on sign-in (`ThemeSync`) and by the profile page

#### `Loomwork.Client` (.NET client library)
- Typed client for .NET 8+ (pages, posts, collections, taxonomy, SEO endpoints), `LoomworkException`, `GetOrNullAsync`, `AddLoomworkClient()` for ASP.NET Core DI
- `HeadTags.Render(seo)`: HTML-encoded head tags with safely escaped JSON-LD

#### `@loomwork-cms/client` (TypeScript client library)
- Typed, dependency-free client for pages, posts, collections, authors, categories, tags, SEO endpoints and feeds; locale/preview/levels defaults; `LoomworkError`; `getOrNull`
- `headTags()` / `renderHeadTags()` turn an item's `seo` block into `<head>` elements, with JSON-LD escaped so content can't break out of the script tag

#### Spec 050 - Content Export, Backup and Restore (Admin UI)
- **Backups & transfer** page (Settings → Backups): create backups (optionally with media), download, restore with a dry-run preview, delete; export everything or a selection; import any package with a preview and a choice of merge, add only or replace
- **Export** button on page, post and collection item editors downloads that item with its dependencies
- Replaces the earlier environment backups, which stored no content and had no restore

#### Spec 050 - Content Export, Backup and Restore (API)
- One portable format, the Loomwork package (v1), for full, selective and per-item exports; content refers to content by slug/key, so packages import into any environment
- `POST /v2/admin/export/`: everything, a selection (`page:<type>/<slug>`, `post:<slug>`, `collection_item:<key>/<ref>`, whole kinds), or one item, always with its dependencies (page types, collections, authors, categories, tags, referenced media); media inline (base64) or by reference
- `POST /v2/admin/import/`: modes `merge`, `skip_existing`, `replace`; `dry_run`; transactional; media re-uploaded and every URL rewritten; collection item references remapped
- Stored backups (`/v2/admin/backups/`): create, list, download, restore (replace by default), delete; gzipped in the content database (`ContentBackup`), not public storage

#### Dashboard overview
- API: `GET /v2/admin/overview/` returns the environment's content counts (total and published) and its most recent changes
- Admin UI dashboard shows live counts and recent activity; the counts were hard-coded zeros before

#### Spec 041 - Storage Adapters
- Pluggable media storage (`api/src/shared/storage/`): Azure Blob driver and S3-compatible driver, selected by `STORAGE_DRIVER`
- Azurite (Azure Blob emulator) in all Docker Compose files; local uploads now work without a cloud account
- Legacy `R2_*` settings keep working through the S3 driver

#### Spec 049 - Environment Provisioning and Content Isolation
- Every Admin UI environment is its own organization in the CMS API, so content is now isolated per tenant and environment
- API: internal provisioning routes `/v2/internal/organizations/...` (shared-secret auth, `PROVISIONING_SECRET`); `Organization.externalId`
- Admin UI: keys are sealed with AES-256-GCM (`KEY_ENCRYPTION_SECRET`) and registered with or revoked in the API across their whole lifecycle (create, rotate, set, revoke, expire, delete environment)
- `pnpm --filter admin provision:backfill` provisions environments created earlier and revokes legacy unregistered keys
- Admin UI database now has migrations (`20261217000000_init`, `..._api_key_encrypted`); Prisma 7 config with datasource URL

#### Open source packaging
- GitHub Actions CI: type checks, API unit and database tests (PostgreSQL service), Admin UI tests, script tests, license audit, production builds
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, issue and pull request templates
- MIT `LICENSE`; `license` fields in all packages
- `pnpm license:audit`: dependency license audit with reviewed exceptions (`scripts/license-exceptions.json`)

#### Testing

- Admin UI end-to-end tests (Playwright, `pnpm test:e2e`) against an isolated Docker stack: sign-in and branding, dark mode, import with preview, environment isolation, backups, per-item export, media upload; any uncaught page error fails a test
- Database-backed tests refuse to run unless the database name ends in `_test`; the client is loaded only after the test URL is set
- Database-backed tests (`pnpm --filter api test:db`) against a real PostgreSQL test database, migrated per run and cleared per test

#### Spec 038 - Open Source Launch Roadmap (planning)
- Product named **Loomwork** (loomwork.link)
- `brand/`: Weave mark (light and dark), app icon, alternative concepts, `tokens.json`/`tokens.css`, brand guide
- `specs/038-open-source-launch-roadmap.md`: features, phases and follow-up specs 039-048 for SEO/AEO/JSON-LD, sharing, Azurite storage, client SDKs, five starter kits, sample content, MIT packaging, cloud deployment and marketing

#### Admin route access with API keys
- `adminAuth` middleware (`api/src/shared/middleware/admin-auth.ts`): admin routes accept an environment API key as well as an admin JWT. A write key acts as ADMIN and a read key as VIEWER, scoped to the key's organization. Applied to `/v2/admin/collections`, `/v2/admin/page-types` and `/v2/admin/webhooks` (webhooks still need ADMIN, so only a write key works).

#### Spec 028 - Development Environment Setup
- Monorepo structure with pnpm workspaces
- Root `package.json` with workspace scripts (dev, build, test, docker commands)
- `pnpm-workspace.yaml` configuration for api, admin, and packages
- Root `.env.example` with port configuration
- `.gitignore` for Node.js/TypeScript projects

**API Package (`api/`)**
- `package.json` with Fastify, Prisma, BullMQ, and test dependencies
- `tsconfig.json` with strict TypeScript configuration
- `.env.example` with API-specific environment variables
- Basic Prisma schema placeholder
- Vitest configuration for testing
- ESLint configuration

**Admin UI Package (`admin/`)**
- `package.json` with Next.js, shadcn/ui, BetterAuth dependencies
- `tsconfig.json` for Next.js App Router
- `.env.example` with Admin-specific environment variables
- Next.js configuration with App Router
- Tailwind CSS configuration with shadcn/ui theme
- Basic app layout and home page
- Prisma schema placeholder for admin database
- `scripts/create-admin.ts` for super admin bootstrap CLI
- Vitest configuration for React testing

**Shared Package (`packages/shared/`)**
- Port checking utilities (`isPortAvailable`, `findAvailablePort`)
- Unit tests for port utilities

**Docker Configuration (`docker/`)**
- `docker-compose.yml` for development (PostgreSQL x2, Redis)
- `docker-compose.preview.yml` for separate preview instance
- PostgreSQL init scripts for content and admin databases

**Scripts**
- `scripts/setup.sh` for first-time environment setup

#### Spec 001 - Project Setup and Architecture
- Fastify application with plugin architecture (`src/app.ts`)
- Environment configuration with Zod validation (`src/config/env.ts`)
- Application constants (`src/config/constants.ts`)
- Unified config loader (`src/config/index.ts`)

**Shared Infrastructure (`src/shared/`)**
- Prisma client wrapper with connection utilities (`shared/database/`)
- API error classes with factory methods (`shared/errors/api-error.ts`)
- Global error handler for Fastify (`shared/errors/error-handler.ts`)
- Request context middleware (`shared/middleware/request-context.ts`)
- Pagination types and utilities (`shared/types/pagination.ts`)
- Common API types and schemas (`shared/types/api.ts`)
- Slug generation utilities (`shared/utils/slug.ts`)
- Date utilities (`shared/utils/date.ts`)

**Modules Structure (`src/modules/`)**
- Base module types and patterns (`modules/base.types.ts`)
- Module registration plugin (`modules/index.ts`)
- Module pattern documentation (`modules/README.md`)

**Jobs Placeholder (`src/jobs/`)**
- Job queue constants for future implementation

**Plugins Configured**
- @fastify/cors - Cross-origin resource sharing
- @fastify/helmet - Security headers
- @fastify/rate-limit - Rate limiting with custom error responses
- @fastify/sensible - Sensible defaults
- @fastify/swagger - OpenAPI 3.1 specification
- @scalar/fastify-api-reference - API documentation UI at `/docs`

**Endpoints**
- `GET /health` - Health check endpoint
- `GET /docs` - OpenAPI documentation (Scalar UI)
- `GET /docs/json` - OpenAPI spec as JSON
- `GET /` - Redirect to docs
- `GET /v2/` - API v2 root endpoint

**Tests**
- Environment configuration tests (6 tests)
- Slug utility tests (10 tests)
- Health endpoint integration tests (5 tests)

#### Spec 002 - Database Schema
**Prisma Schema (`prisma/schema.prisma`)**
- Complete database schema with all CMS models
- Organization model for multi-tenancy
- User model with role-based access (OWNER, ADMIN, EDITOR, VIEWER)
- ApiToken model for API authentication (READ/WRITE tokens)
- PageType model for page schema definitions
- Page and PageVersion models for versioned page content
- Collection and CollectionItem models for collection content
- CollectionItemVersion for versioned collection items
- Post and PostVersion models for blog posts
- Author model for post authors
- Category and Tag models with many-to-many relations
- PostCategory and PostTag junction tables
- Media model for Cloudinary assets
- Webhook and WebhookDelivery models for webhook management
- Full-text search preview feature enabled
- Comprehensive indexes for query optimization
- Soft delete support (deletedAt field) on content models
- JSONB fields for flexible schema storage

**Database Migrations**
- Initial migration SQL generated (`prisma/migrations/20240101000000_initial/`)
- Creates all tables, enums, indexes, and foreign keys

**Seed Script (`prisma/seed.ts`)**
- Demo organization with settings
- Admin user account
- Read and write API tokens (demo-read-token, demo-write-token)
- Landing page type with field schema
- Sample pages (home, about)
- FAQ collection with sample items
- Sample authors (Jane Doe, John Smith)
- Categories (Tutorials, News, Best Practices)
- Tags (JavaScript, TypeScript, API, CMS)
- Sample blog posts with categories and tags
- Demo webhook configuration

**Database Utilities (`src/shared/database/`)**
- Soft delete helpers (`excludeDeleted`, `onlyDeleted`, `getSoftDeleteTimestamp`)
- Version query helpers (`getVersionWhere`, `orderByLatest`, `includeLatestVersion`)
- Transaction utilities (`withTransaction` with retry logic, `batchOperation`)

#### Spec 003 - Authentication System
**Token Utilities (`src/shared/auth/token.ts`)**
- `generateApiToken(type)` - Generates prefixed API tokens (cms_read_, cms_write_)
- `hashToken(token)` - SHA-256 hashing for secure storage
- `getTokenType(token)` - Extracts token type from prefix
- `isValidTokenFormat(token)` - Validates token format
- `extractToken(header, query)` - Extracts token from request

**Password Utilities (`src/shared/auth/password.ts`)**
- `hashPassword(password)` - bcrypt hashing with cost factor 12
- `verifyPassword(password, hash)` - bcrypt verification
- `validatePasswordStrength(password)` - Validates minimum 12 characters (NIST guidelines)
- `PASSWORD_MIN_LENGTH` constant (12)

**API Token Middleware (`src/shared/middleware/api-auth.ts`)**
- `apiAuth(requiredType?)` - Middleware for API token authentication
- Supports token from Authorization header or query param
- Validates token format, type, and expiration
- Attaches organization and tokenType to request
- Updates lastUsedAt on successful auth

**JWT Middleware (`src/shared/middleware/jwt-auth.ts`)**
- `jwtAuth(allowedRoles?)` - Middleware for JWT authentication
- Role-based access control (OWNER, ADMIN, EDITOR, VIEWER)
- `createJwtPayload(userId, orgId, role)` - Creates JWT payload
- `JWT_EXPIRES_IN` constant (7 days)

**Fastify Type Augmentation (`src/shared/types/fastify.ts`)**
- Extended FastifyRequest with organization, tokenType, user properties

**Admin Auth Routes (`src/modules/admin/auth.routes.ts`)**
- `POST /v2/admin/auth/login` - Login and receive JWT
- `POST /v2/admin/auth/logout` - Logout (client-side token removal)
- `GET /v2/admin/auth/me` - Get current authenticated user
- `POST /v2/admin/auth/password` - Change password (requires current password)
- `POST /v2/admin/auth/register` - Register new organization with owner

**Token Management Routes (`src/modules/admin/tokens.routes.ts`)**
- `GET /v2/admin/tokens` - List organization's API tokens
- `POST /v2/admin/tokens` - Create new API token (returns plain token once)
- `DELETE /v2/admin/tokens/:id` - Revoke/delete API token

**Configuration Updates**
- Added `JWT_SECRET` environment variable (min 32 characters)
- Added `@fastify/jwt` plugin registration
- Added `bcrypt` for password hashing

**Dependencies Added**
- `@fastify/jwt` ^8.0.1
- `bcrypt` ^5.1.1
- `@types/bcrypt` ^5.0.2 (dev)

**Tests (46 new tests)**
- Token utilities tests (16 tests)
- Password utilities tests (10 tests)
- API auth middleware tests (9 tests)
- JWT auth middleware tests (11 tests)
- Admin auth integration tests (9 tests)
- Token management integration tests (10 tests)

#### Spec 004 - Pages API
**Pages Module (`src/modules/pages/`)**

**Types (`pages.types.ts`)**
- `PageWithVersions` - Page with versions included
- `ListPagesOptions`, `GetPageOptions`, `SearchPagesOptions` - Query options
- `CreatePageInput`, `UpdatePageInput` - Mutation inputs
- `PaginatedResult<T>` - Paginated response wrapper
- `PageResponse` - API response format
- `parseSortOrder()` - Parse sort strings (e.g., `-published`)
- `parseFieldFilters()` - Parse `fields.*` query params

**Service (`pages.service.ts`)**
- `list(orgId, pageType, options)` - List pages with pagination, filtering, sorting
- `get(orgId, pageType, slug, options)` - Get single page with reference resolution
- `search(orgId, query, options)` - Full-text search using PostgreSQL
- `create(orgId, input)` - Create new page with version
- `update(orgId, pageType, slug, input)` - Update page (preserves omitted fields)
- `delete(orgId, pageType, slug)` - Soft delete page
- Reference resolution up to 5 levels deep
- Support for Single Pages via `*` wildcard page type

**Routes (`pages.routes.ts`)**
- `GET /v2/pages/search/` - Search pages by query
- `GET /v2/pages/:pageType/` - List pages by type
- `GET /v2/pages/:pageType/:slug/` - Get single page
- `POST /v2/pages/` - Create page (returns 202 Accepted)
- `PATCH /v2/pages/:pageType/:slug/` - Update page (partial)
- `PUT /v2/pages/:pageType/:slug/` - Update page (also partial per spec)
- `DELETE /v2/pages/:pageType/:slug/` - Soft delete (returns 204)
- Trailing slashes required on all endpoints
- Query param authentication supported for read operations

**Features Implemented**
- Page Type filtering (specific type or `*` for single pages)
- Pagination with `page` and `page_size` params
- Locale support via `locale` param
- Preview mode via `preview=1` (includes drafts)
- Reference expansion via `levels` param (1-5)
- Field filtering via `fields.*` query params
- Sorting via `order` param (e.g., `-published`, `fields.date`)
- Soft delete with `deletedAt` timestamp

**Tests (35 new tests)**
- Pages service unit tests (19 tests)
- Pages routes integration tests (16 tests)

#### Spec 005 - Collections API
**Collections Module (`src/modules/collections/`)**

**Types (`collections.types.ts`)**
- `CollectionItemWithVersions` - Item with versions included
- `ListCollectionOptions` - Query options for listing
- `CreateCollectionItemInput`, `UpdateCollectionItemInput` - Mutation inputs
- `CollectionPaginatedResult` - Paginated response with grouped data
- `CollectionItemResponse` - API response format with `meta.id`
- `parseCollectionKeys()` - Parse comma-separated collection keys
- `parseFieldFilters()`, `parseSortOrder()` - Query helpers

**Service (`collections.service.ts`)**
- `list(orgId, collectionKeys, options)` - List items from one or more collections
- `create(orgId, input)` - Create new item with auto-generated numeric ID
- `update(orgId, key, itemId, input, mode)` - Update with PUT (full) or PATCH (partial)
- `delete(orgId, key, itemId)` - Soft delete item
- Multi-collection queries with grouped response
- Field filtering and sorting

**Routes (`collections.routes.ts`)**
- `GET /v2/content/` - List items from multiple collections (keys param required)
- `GET /v2/content/:collectionKey/` - List items from single collection
- `POST /v2/content/` - Create collection item (returns 202 Accepted)
- `PUT /v2/content/:collectionKey/:itemId/` - Full update (replaces all fields)
- `PATCH /v2/content/:collectionKey/:itemId/` - Partial update (preserves omitted)
- `DELETE /v2/content/:collectionKey/:itemId/` - Soft delete (returns 204)
- Trailing slashes required on all endpoints

**Key Differences from Pages**
- Numeric IDs instead of slugs (`meta.id`)
- Response groups items by collection key
- PUT replaces entire item, PATCH is partial
- No components/repeaters support (simpler schema)

**Schema Updates**
- Added `collectionItemCounter` to Organization model
- Added `numericId` to CollectionItem model
- Added unique constraint on `[organizationId, numericId]`

**Tests (22 new tests)**
- Collections service unit tests (11 tests)
- Collections routes integration tests (11 tests)

#### Spec 006 - Blog Posts API
**Posts Module (`src/modules/posts/`)**

**Types (`posts.types.ts`)**
- `PostWithRelations` - Post with author, versions, categories, tags
- `PostPaginatedResult<T>` - Paginated response wrapper
- `PostListItem`, `PostDetail` - Response formats for list and single endpoints
- `PostNavigation` - Next/previous post navigation
- `PostWithNavigation` - Single post response with navigation
- `PostSearchResult` - Search result format
- `ListPostsOptions`, `SearchPostsOptions` - Query options
- `CreatePostInput`, `UpdatePostInput` - Mutation inputs
- `AuthorListItem`, `TaxonomyListItem` - Metadata response formats
- `slugToName()` - Convert slugs to readable names (e.g., "product-updates" → "Product Updates")
- `formatPostListItem()`, `formatPostDetail()` - Response formatters

**Posts Service (`posts.service.ts`)**
- `list(orgId, options)` - List posts with pagination, filtering by author/category/tag
- `get(orgId, slug, locale)` - Get single post with next/previous navigation
- `search(orgId, query, options)` - Full-text search using PostgreSQL weighted vectors
- `create(orgId, input)` - Create new post with author validation
- `update(orgId, slug, input)` - Update post (preserves omitted fields)
- `delete(orgId, slug)` - Soft delete post
- Auto-creation of categories and tags when they don't exist

**Metadata Services (`metadata.service.ts`)**
- `AuthorsService.list(orgId, options)` - List all authors with optional recent_posts
- `AuthorsService.get(orgId, slug, options)` - Get single author
- `CategoriesService.list(orgId, options)` - List all categories with optional recent_posts
- `CategoriesService.get(orgId, slug, options)` - Get single category
- `TagsService.list(orgId, options)` - List all tags with optional recent_posts
- `TagsService.get(orgId, slug, options)` - Get single tag

**Routes (`posts.routes.ts`)**
- `GET /v2/posts/` - List posts with filtering and pagination
- `GET /v2/posts/search/` - Search posts by query
- `GET /v2/posts/:slug/` - Get single post with navigation
- `POST /v2/posts/` - Create post (returns 202 Accepted)
- `PATCH /v2/posts/:slug/` - Update post (partial)
- `DELETE /v2/posts/:slug/` - Soft delete (returns 204)
- `GET /v2/authors/` - List all authors
- `GET /v2/authors/:slug/` - Get single author
- `GET /v2/categories/` - List all categories
- `GET /v2/categories/:slug/` - Get single category
- `GET /v2/tags/` - List all tags
- `GET /v2/tags/:slug/` - Get single tag
- Trailing slashes required on all endpoints
- Query param authentication supported for read operations

**Features Implemented**
- Fixed schema (unlike Pages/Collections)
- Filtering by author_slug, category_slug, tag_slug
- `exclude_body=true` for performance (list endpoint)
- Next/previous post navigation
- Full-text search with weighted ranking (title > summary > body)
- Preview mode via `preview=1` (includes drafts)
- Auto-creation of categories and tags on post creation/update
- `include=recent_posts` for author/category/tag endpoints
- Author must exist before post creation (validated)
- Slug immutable after creation

**Schema Updates**
- Added `featuredImageAlt` field to PostVersion model

**Tests (58 new tests)**
- Posts service unit tests (20 tests)
- Metadata services unit tests (13 tests)
- Posts routes integration tests (25 tests)

#### Spec 007 - Media API (R2 + Imageflow)
**Media Module (`src/modules/media/`)**

**Storage Configuration (`src/config/storage.ts`)**
- `createStorageClient()` - Creates S3Client configured for Cloudflare R2
- `isStorageConfigured()` - Checks if R2 credentials are set
- `getBucketName()` - Returns configured R2 bucket name
- `getPublicUrl()` - Returns R2 public URL base

**Storage Service (`storage.service.ts`)**
- `upload(key, body, contentType)` - Upload file to R2 with PutObjectCommand
- `delete(key)` - Delete file from R2 with DeleteObjectCommand
- `getMetadata(key)` - Get file metadata with HeadObjectCommand
- `getPublicUrl(key)` - Generate public URL for storage key

**Imageflow Service (`imageflow.service.ts`)**
- `generateUrl(imageUrl, options)` - Generate transformation URL
- Supports: width, height, mode (max/crop/pad/stretch), quality, format
- Supports: bgcolor, flip (h/v/hv), rotate (90/180/270)
- URL signing with HMAC-SHA256 for production security
- Querystring-based URL format (simpler than path-based alternatives)

**Media Types (`media.types.ts`)**
- `generateStorageKey(orgId, filename, folder)` - Generate unique R2 object key
- `extractFilenameFromUrl(url)` - Extract filename from external URL
- `getMimeTypeFromExtension(filename)` - Get MIME type from file extension
- `EXTENSION_TO_MIME` mapping for all supported file types
- `TransformOptions` interface for Imageflow transformations
- `MediaDetail` updated with `storage_key` instead of `public_id`

**Media Service (`media.service.ts`)**
- `list(orgId, options)` - List media with pagination, type filter, search
- `get(orgId, mediaId)` - Get single media item
- `uploadFromUrl(orgId, url, options)` - Fetch and upload from external URL
- `uploadBuffer(orgId, buffer, filename, options)` - Upload from multipart
- `delete(orgId, mediaId)` - Soft delete media
- `getTransformationUrl(orgId, mediaId, options)` - Generate Imageflow URL
- Built-in image dimension parsing for JPEG, PNG, GIF, WebP

**Routes (`media.routes.ts`)**
- `GET /v2/media/` - List media assets
- `GET /v2/media/:id/` - Get single media asset
- `GET /v2/media/:id/transform` - Get Imageflow transformation URL
- `POST /v2/media/` - Upload media (multipart or URL)
- `DELETE /v2/media/:id/` - Soft delete media
- Trailing slashes required on all endpoints
- Query param authentication supported for read operations

**Transformation Parameters**
- `w` - Target width
- `h` - Target height
- `mode` - Resize mode: max (fit), crop (fill), pad, stretch
- `quality` - Output quality (1-100)
- `format` - Output format: webp, jpg, png, gif
- `bgcolor` - Background color for padding (hex without #)
- `flip` - Flip: h (horizontal), v (vertical), hv (both)
- `rotate` - Rotation angle: 90, 180, 270

**Configuration Updates**
- Added R2 environment variables: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`
- Added Imageflow environment variables: `IMAGEFLOW_URL`, `IMAGEFLOW_SECURITY_KEY`, `IMAGEFLOW_ALLOW_UNSIGNED`
- Removed Cloudinary configuration

**Schema Updates**
- Renamed `publicId` to `storageKey` in Media model
- Updated index from `publicId` to `storageKey`
- Changed field comments to reflect R2 storage

**Dependencies Changed**
- Added `@aws-sdk/client-s3` ^3.700.0
- Removed `cloudinary` ^2.9.0

**Tests (22 new tests)**
- Media service unit tests (13 tests)
- Imageflow service unit tests (3 tests)
- Media type utilities tests (6 tests)
- Media routes integration tests (16 tests)

#### Spec 008 - Webhooks
**Webhooks Module (`src/modules/webhooks/`)**

**Types (`webhooks.types.ts`)**
- `WebhookEventType` - All supported event types (content.*, media.*, workflow.*)
- `WebhookPayload` - Event payload structure
- `WebhookDeliveryResult` - Delivery attempt result

**Signature Utility (`signature.ts`)**
- `generateSignature(payload, secret)` - HMAC-SHA256 signature generation
- `verifySignature(payload, signature, secret)` - Signature verification
- Timestamp-based replay protection

**Service (`webhooks.service.ts`)**
- `create(orgId, input)` - Create webhook with event subscriptions
- `list(orgId)` - List webhooks with last delivery info
- `get(orgId, webhookId)` - Get single webhook
- `update(orgId, webhookId, input)` - Update webhook configuration
- `delete(orgId, webhookId)` - Delete webhook
- `getDeliveries(orgId, webhookId, options)` - Paginated delivery history
- `testWebhook(orgId, webhookId)` - Send test event
- Auto-disable after 10 consecutive failures

**Routes (`webhooks.routes.ts`)**
- `POST /v2/admin/webhooks/` - Create webhook
- `GET /v2/admin/webhooks/` - List webhooks
- `GET /v2/admin/webhooks/:id/` - Get webhook details
- `PATCH /v2/admin/webhooks/:id/` - Update webhook
- `DELETE /v2/admin/webhooks/:id/` - Delete webhook
- `GET /v2/admin/webhooks/:id/deliveries/` - Delivery history
- `POST /v2/admin/webhooks/:id/test/` - Test webhook

**Tests**
- Webhook routes integration tests (10 tests)

#### Spec 009 - Feeds API
**Feeds Module (`src/modules/feeds/`)**

**Types (`feeds.types.ts`)**
- `FeedOptions` - Category, tag, locale filtering options
- `SitemapEntry` - URL, lastmod, changefreq, priority

**Service (`feeds.service.ts`)**
- `generateRss(orgId, options)` - RSS 2.0 feed with proper XML structure
- `generateAtom(orgId, options)` - Atom 1.0 feed
- `generateSitemap(orgId, options)` - XML Sitemap with priority calculation
- In-memory caching (5-minute TTL)
- Locale-based filtering with fallback
- Dynamic priority based on publish date

**Routes (`feeds.routes.ts`)**
- `GET /v2/feeds/rss/` - RSS 2.0 feed
- `GET /v2/feeds/atom/` - Atom 1.0 feed
- `GET /v2/feeds/sitemap/` - XML Sitemap
- All support category_slug, tag_slug, locale query params

**Dependencies Added**
- `fast-xml-parser` for XML generation

**Tests**
- Feeds service unit tests (21 tests)
- Feeds routes integration tests (18 tests)

#### Spec 010 - Admin Dashboard API
**Admin Module Extensions (`src/modules/admin/`)**

**Organization Routes (`organization.routes.ts`)**
- `GET /v2/admin/organization/` - Get organization settings
- `PATCH /v2/admin/organization/` - Update organization settings

**Users Routes (`users.routes.ts`)**
- `GET /v2/admin/users/` - List organization users
- `POST /v2/admin/users/invite/` - Invite new user
- `DELETE /v2/admin/users/:id/` - Remove user

**Page Types Routes (`page-types.routes.ts`)**
- `GET /v2/admin/page-types/` - List page type schemas
- `POST /v2/admin/page-types/` - Create page type
- `DELETE /v2/admin/page-types/:slug/` - Delete page type

**Collections Routes (`collections.routes.ts`)**
- `GET /v2/admin/collections/` - List collection schemas
- `POST /v2/admin/collections/` - Create collection

**Authors Routes (`authors.routes.ts`)**
- `GET /v2/admin/authors/` - List authors
- `POST /v2/admin/authors/` - Create author
- `DELETE /v2/admin/authors/:slug/` - Delete author

**Tests**
- Admin dashboard integration tests (25 tests)

#### Spec 011 - Async Job Processing
**Jobs Infrastructure (`src/jobs/`)**

**Queue Definitions**
- `bulk/` - Bulk operation processing
- `version-cleanup/` - Version retention cleanup
- `scheduling/` - Content scheduling automation
- `content/` - General content operations
- `search/` - Search indexing
- `webhooks/` - Webhook delivery with retries
- `dead-letter/` - Failed job handling

**Features**
- BullMQ integration with Redis
- Type-safe job definitions
- Configurable retry policies
- Dead letter queue for failed jobs
- Job progress tracking

**Dependencies**
- `bullmq` ^5.x
- `ioredis` ^5.x

**Tests**
- Queue initialization tests (3 tests)
- Job processing tests (15+ tests)

#### Spec 012 - Localization
**Localization Module (`src/modules/localization/`)**

**Types (`localization.types.ts`)**
- `LocaleCode` - ISO 639-1 with optional ISO 3166-1 region
- `TranslationStatus` - missing, draft, published

**Service (`localization.service.ts`)**
- `isValidLocaleCode(code)` - Validate locale format
- `getLocales(orgId)` - List configured locales
- `addLocale(orgId, code)` - Add new locale (append-only)
- `setDefaultLocale(orgId, code)` - Change default locale
- `getPageTranslationStatus(orgId, pageId)` - Translation progress
- `getPostTranslationStatus(orgId, postId)` - Translation progress
- `getCollectionItemTranslationStatus(orgId, itemId)` - Translation progress

**Admin Routes (`locales.routes.ts`)**
- `GET /v2/admin/locales/` - List locales
- `POST /v2/admin/locales/` - Add locale
- `PATCH /v2/admin/locales/default/` - Set default

**Tests**
- Localization service unit tests (12 tests)

#### Spec 013 - Version History
**Versions Module (`src/modules/versions/`)**

**Types (`versions.types.ts`)**
- `VersionStatus` - DRAFT, PUBLISHED, RESTORED, SUPERSEDED
- `VersionComparison` - Field-level change detection
- `VersionMetadata` - Change summary, changed fields

**Service (`versions.service.ts`)**
- `list(orgId, contentType, contentId, options)` - List versions with filters
- `get(orgId, contentType, contentId, versionNumber)` - Get specific version
- `compare(orgId, contentType, contentId, v1, v2)` - Compare two versions
- `restore(orgId, contentType, contentId, versionNumber, options)` - Restore version
- Deep equality checking for field changes
- Tracks added, modified, removed fields

**Routes (`versions.routes.ts`)**
- `GET /v2/content/:contentType/:contentId/versions/` - List versions
- `GET /v2/content/:contentType/:contentId/versions/compare/` - Compare versions
- `GET /v2/content/:contentType/:contentId/versions/:versionNumber/` - Get version
- `POST /v2/content/:contentType/:contentId/versions/:versionNumber/restore/` - Restore (202)

**Tests**
- Version service unit tests
- Version routes integration tests

#### Spec 014 - Content Scheduling
**Scheduling Module (`src/modules/scheduling/`)**

**Types (`scheduling.types.ts`)**
- `ScheduleType` - ONE_TIME, RECURRING, EMBARGO
- `ScheduleStatus` - PENDING, ACTIVE, INACTIVE, COMPLETED, CANCELLED
- `RecurringRule` - Frequency, days, months, time windows

**Service (`scheduling.service.ts`)**
- `create(orgId, contentType, contentId, schedule)` - Create/update schedule
- `get(orgId, contentType, contentId)` - Get current schedule
- `cancel(orgId, contentType, contentId)` - Cancel schedule
- `list(orgId, options)` - List all scheduled content
- `calculateNextExecution(schedule)` - Calculate next run time
- Timezone conversion via Intl API
- Window-based scheduling (business hours, etc.)

**Routes (`scheduling.routes.ts`)**
- `POST /v2/content/:contentType/:contentId/schedule/` - Create schedule (202)
- `GET /v2/content/:contentType/:contentId/schedule/` - Get schedule
- `DELETE /v2/content/:contentType/:contentId/schedule/` - Cancel (202)
- `GET /v2/schedules/` - List all schedules

**Features**
- One-time publish/unpublish
- Recurring rules (daily, weekly, monthly, yearly)
- Time windows (start/end times)
- Embargo support
- IANA timezone support

#### Spec 015 - Content Workflow
**Workflow Module (`src/modules/workflow/`)**

**Types (`workflow.types.ts`)**
- `WorkflowStage` - Name, allowed roles, actions, notifications
- `WorkflowInstance` - Content assignment tracking
- `WorkflowAction` - approve, reject, request_changes, skip, reassign, cancel

**Service (`workflow.service.ts`)**
- `createWorkflow(orgId, definition)` - Create workflow definition
- `listWorkflows(orgId)` - List workflow definitions
- `updateWorkflow(orgId, workflowId, updates)` - Update workflow
- `deleteWorkflow(orgId, workflowId)` - Delete (if no active instances)
- `startWorkflow(orgId, contentType, contentId, workflowId)` - Start instance
- `getWorkflowStatus(orgId, contentType, contentId)` - Get status
- `performAction(orgId, contentType, contentId, action, comment)` - Execute action
- `reassign(orgId, contentType, contentId, userId)` - Reassign current stage
- `cancelWorkflow(orgId, contentType, contentId)` - Cancel instance
- `getMyAssignments(userId, orgId)` - User's pending assignments

**Routes (`workflow.routes.ts`)**
- `GET /v2/workflows/` - List definitions
- `POST /v2/workflows/` - Create definition (201)
- `PATCH /v2/workflows/:workflowId/` - Update definition
- `DELETE /v2/workflows/:workflowId/` - Delete definition
- `POST /v2/content/:contentType/:contentId/workflow/start/` - Start (201)
- `GET /v2/content/:contentType/:contentId/workflow/` - Get status
- `POST /v2/content/:contentType/:contentId/workflow/action/` - Perform action (202)
- `POST /v2/content/:contentType/:contentId/workflow/reassign/` - Reassign (202)
- `POST /v2/content/:contentType/:contentId/workflow/cancel/` - Cancel (202)
- `GET /v2/workflows/my-assignments/` - User assignments

#### Spec 016 - Preview URLs
**Preview Module (`src/modules/preview/`)**

**Types (`preview.types.ts`)**
- `PreviewAccessType` - PUBLIC, LOGIN_REQUIRED, EMAIL_ALLOWLIST
- `PreviewFeedback` - approved, changes_requested, neutral
- `PreviewView` - Viewer tracking with email, user, IP

**Service (`preview.service.ts`)**
- `create(orgId, contentType, contentId, options)` - Create preview link
- `list(orgId, contentType, contentId)` - List preview links
- `get(previewId)` - Get preview details with analytics
- `revoke(orgId, previewId)` - Revoke preview link
- `verifyEmailAccess(token, email)` - Request verification code
- `verifyCode(token, code)` - Verify email code
- `submitFeedback(token, feedback, comment)` - Submit reviewer feedback
- 6-digit verification codes (15-minute expiry)
- Default 7-day expiry (max 30 days)

**Routes (`preview.routes.ts`)**
- `POST /v2/content/:contentType/:contentId/preview/` - Create preview (201)
- `GET /v2/content/:contentType/:contentId/preview/` - List previews
- `GET /v2/preview/:previewId/` - Get preview details
- `DELETE /v2/preview/:previewId/` - Revoke preview
- `GET /preview/:token` - Access preview (public)
- `POST /preview/:token/verify-email/` - Request code
- `POST /preview/:token/verify-code/` - Verify code
- `POST /preview/:token/feedback/` - Submit feedback

#### Spec 017 - Bulk Operations
**Bulk Module (`src/modules/bulk/`)**

**Types (`bulk.types.ts`)**
- `BulkOperationType` - 14+ operation types
- `BulkOperationStatus` - PENDING, IN_PROGRESS, COMPLETED, FAILED, PARTIALLY_COMPLETED, CANCELLED
- `BulkOperationResult` - Per-item results

**Supported Operations**
- `publish` - Publish multiple items
- `unpublish` - Unpublish multiple items
- `delete` - Soft delete items
- `hard_delete` - Permanently delete
- `update_fields` - Bulk field updates
- `add_tags` - Add tags to posts
- `remove_tags` - Remove tags from posts
- `add_categories` - Add categories to posts
- `change_author` - Change post author
- `export` - Export to JSON/CSV
- `duplicate` - Duplicate items
- `move_locale` - Move to different locale
- `workflow_submit` - Submit to workflow

**Service (`bulk.service.ts`)**
- `create(orgId, operation)` - Queue bulk operation
- `list(orgId, options)` - List operations with pagination
- `get(orgId, operationId)` - Get operation status
- `cancel(orgId, operationId)` - Cancel in-progress operation
- Per-operation rate limits (25-500 items)
- Progress tracking
- Partial completion handling

**Routes (`bulk.routes.ts`)**
- `POST /v2/bulk/` - Create operation (202)
- `GET /v2/bulk/` - List operations
- `GET /v2/bulk/:operationId/` - Get status
- `POST /v2/bulk/:operationId/cancel/` - Cancel (202)

**Tests**
- Bulk service unit tests (30+ tests)

#### Spec 018 - Monitoring & Observability
**Monitoring Module (`src/modules/monitoring/`)**

**Types (`monitoring.types.ts`)**
- `HealthStatus` - healthy, degraded, unhealthy
- `DependencyHealth` - Database, Redis status
- `MetricType` - counter, gauge, histogram

**Service (`monitoring.service.ts`)**
- `liveness()` - Lightweight liveness check
- `readiness()` - Comprehensive dependency checks
- `getMetrics()` - Prometheus-format metrics

**Metrics Tracked**
- HTTP: Duration, request count, active connections
- Database: Query duration, query count, pool connections
- Redis: Command duration
- BullMQ: Jobs processed, job duration, queue depth
- Business: Content operations, API requests, webhook deliveries

**Routes (`monitoring.routes.ts`)**
- `/health/live` - Liveness probe (Kubernetes)
- `/health/ready` - Readiness probe
- `/metrics` - Prometheus metrics endpoint

**Tests**
- Health check integration tests (8 tests)

---

### Admin UI Specs

#### Spec 019 - Admin UI Overview
- Architecture documentation and feature overview
- Component hierarchy planning
- Route structure design

#### Spec 020 - Admin UI Architecture
**Next.js App Router Structure**

**Core Layout (`admin/src/app/`)**
- Root layout with providers (theme, auth, tenant)
- Auth layout for login/register pages
- Dashboard layout with sidebar navigation

**Route Groups**
- `(auth)/` - Unauthenticated routes (login, register, reset-password)
- `(dashboard)/` - Authenticated routes with sidebar

**API Routes (`admin/src/app/api/`)**
- 42 API route handlers
- Session management endpoints
- CMS proxy endpoints
- Admin operation endpoints

**Components (`admin/src/components/`)**
- 77 React components
- shadcn/ui integration
- Custom form components
- Content editors

#### Spec 021 - Multi-Tenant Schema
**Admin Database Schema (`admin/prisma/schema.prisma`)**

**Core Models**
- `User` - Email, password hash, OAuth, preferences
- `Session` - Active tenant/environment tracking
- `Tenant` - Name, slug, branding (JSON), settings
- `Environment` - Type (DEV/STAGING/PROD), color coding
- `TenantMember` - User-tenant relationship with role
- `EnvironmentAccess` - Per-environment role overrides

**Role Hierarchy**
- OWNER - Full tenant control
- ADMIN - Team and settings management
- EDITOR - Content creation and editing
- VIEWER - Read-only access

**Environment Types**
- DEVELOPMENT (green) - Safe for testing
- STAGING (amber) - Pre-production
- PRODUCTION (red) - Live content

#### Spec 022 - Admin Authentication
**BetterAuth Integration (`admin/src/lib/auth/`)**

**Features**
- Email/password authentication
- Google OAuth integration
- Session management (7-day expiry)
- Password requirements (12+ chars, bcrypt cost 12)

**Server Functions**
- `getServerSession()` - Get current session
- `requireAuth()` - Auth guard middleware
- `requireSuperAdmin()` - Super admin guard
- `requireRole(role)` - Role-based guard
- `getSessionContext()` - Full context with tenant/env

**Pages**
- `/login` - Email/password and OAuth login
- `/register` - New user registration
- `/forgot-password` - Password reset request
- `/reset-password` - Password reset form
- `/invite/[token]` - Accept invitation

#### Spec 023 - User Management
**Team Management**

**Models**
- `TenantMember` - Role-based membership
- `Invite` - Pending invitations (7-day expiry)
- `EnvironmentAccess` - Role overrides per environment

**Features**
- Invite users via email
- Assign roles (Owner/Admin/Editor/Viewer)
- Environment-specific role overrides
- Role permission checking
- Member removal

**Pages**
- `/settings/team` - Team member list and invites
- `/admin/users` - Super admin user management

**API Routes**
- `POST /api/tenants/[id]/members` - Add member
- `PATCH /api/tenants/[id]/members/[userId]` - Update role
- `DELETE /api/tenants/[id]/members/[userId]` - Remove member
- `POST /api/tenants/[id]/invites` - Send invite
- `GET /api/tenants/[id]/invites` - List invites

#### Spec 024 - Tenant & Environment Management
**Tenant Administration**

**Features**
- Create tenants with default environments
- Tenant settings and branding
- Environment CRUD operations
- Default environment selection
- Environment color coding

**Pages**
- `/admin/tenants` - Tenant list (super admin)
- `/admin/tenants/[id]` - Tenant details
- `/settings/environments` - Environment list
- `/settings/environments/[id]` - Environment editor

**API Routes**
- `GET /api/admin/tenants` - List all tenants
- `POST /api/admin/tenants` - Create tenant
- `PATCH /api/admin/tenants/[id]` - Update tenant
- `GET /api/tenants/[id]/environments` - List environments
- `POST /api/tenants/[id]/environments` - Create environment
- `PATCH /api/tenants/[id]/environments/[envId]` - Update
- `DELETE /api/tenants/[id]/environments/[envId]` - Delete

#### Spec 025 - Content Management UI
**Content Editors**

**Field Components (`admin/src/components/content/fields/`)**
- `ShortText` - Single line text input
- `LongText` - Multi-line textarea
- `WYSIWYG` - Tiptap rich text editor
- `Number` / `Decimal` - Numeric inputs
- `Date` / `DateTime` - Date pickers
- `Boolean` - Toggle switch
- `Dropdown` - Select with options
- `Media` - Media picker with preview
- `Reference` - Content reference picker
- `Repeater` - Repeatable field groups
- `Component` - Component picker

**Pages**
- `/content/pages` - Page type list
- `/content/pages/[pageType]/[slug]` - Page editor
- `/content/posts` - Post list
- `/content/posts/[slug]` - Post editor
- `/content/collections` - Collection list
- `/content/collections/[key]` - Collection items
- `/content/collections/[key]/[itemId]` - Item editor

**Features**
- Auto-save drafts
- Version history panel
- Preview integration
- Validation feedback
- Field length limits

#### Spec 026 - API Key Management
**API Key UI**

**Features**
- Create read/write tokens
- Display token once at creation
- Prefix display (cms_rd_ab..., cms_wr_xy...)
- Usage tracking (last used, count)
- Revocation with reason

**Models**
- Extended ApiToken with usage tracking
- Revocation metadata

**Pages**
- `/settings/api-keys` - Key list and creation

**API Routes**
- `GET /api/tenants/[id]/environments/[envId]/keys` - List keys
- `POST /api/tenants/[id]/environments/[envId]/keys` - Create key
- `DELETE /api/tenants/[id]/environments/[envId]/keys/[keyId]` - Revoke

#### Spec 027 - Audit Logging
**Audit Trail System**

**Model (`AuditLog`)**
- Timestamp, actor (user/API key/system)
- Action category (AUTH, CONTENT, MEDIA, ADMIN, API_KEY, WEBHOOK, SYSTEM)
- Outcome (SUCCESS, FAILURE, DENIED)
- Resource type and ID
- Request metadata (IP, user agent, request ID)

**Service (`audit-service.ts`)**
- Batched async writes
- Configurable retention (30-365 days)
- Query filtering by action, actor, date range

**Pages**
- `/settings/audit-log` - Filterable log list
- `/settings/audit-log/[logId]` - Detailed view

**API Routes**
- `GET /api/tenants/[id]/audit-logs` - Query logs
- `GET /api/tenants/[id]/audit-logs/[logId]` - Get detail

#### Spec 029 - Theming & Branding
**Tenant Branding**

**Customizable Elements**
- Logo URL with dimensions
- Primary color with foreground
- Accent color with foreground
- Favicon URL

**Context Provider (`BrandingProvider`)**
- Tenant-specific branding injection
- CSS variables for colors
- Dynamic logo rendering

**Theme System**
- Light / Dark / System mode
- next-themes integration
- User preference persistence

**Pages**
- `/settings/branding` - Branding editor

#### Spec 030 - Deep Linking & Collaboration
**URL-Based Navigation**

**URL Structure**
- `/t/[tenantSlug]/e/[envSlug]/content/...` - Deep links
- Bookmarkable content URLs
- Shareable links

**Link Resolution (`deep-link.ts`)**
- Tenant slug resolution
- Environment slug resolution
- Access permission checking
- Super admin bypass

**Short Links**
- `ShortLink` model for URL shortening
- `/go/[code]` - Redirect handler

**Pages**
- `/t/[tenantSlug]/e/[envSlug]/` - Deep-linked dashboard
- `/t/.../content/pages/[type]/[slug]` - Deep-linked page
- `/t/.../content/posts/[slug]` - Deep-linked post
- `/link-not-found` - Invalid link handler

#### Spec 031 - Super Admin Reporting
**Platform Analytics**

**Metrics**
- Tenant counts (total, new, active)
- Environment stats by type
- User stats (total, new, active, super admins)
- Activity metrics (API calls, content edits, logins)

**Service (`reports-service.ts`)**
- Aggregate queries
- Trend calculations
- Export formatting

**Pages**
- `/admin/dashboard` - Platform overview
- `/admin/reports/tenants` - Tenant report
- `/admin/reports/activity` - Activity trends

#### Spec 032 - Backup & Restore
**Backup System**

**Model (`Backup`)**
- Level: ENVIRONMENT, TENANT, PLATFORM
- Manifest with version, format, metadata
- Checksums for integrity
- Storage URL (internal/external)
- Auto-expiry support

**Service (`backup-service.ts`)**
- `create(level, options)` - Create backup
- `validate(backupId)` - Verify integrity
- `restore(backupId, options)` - Restore data
- Include media option
- Include audit logs option

**Pages**
- `/settings/backups` - Backup list and actions

---

### Cross-Cutting Specs

#### Spec 033 - API Documentation
**OpenAPI 3.1 Integration**
- Full API specification in OpenAPI 3.1 format
- Scalar documentation viewer at `/docs`
- JSON spec available at `/docs/json`
- SDK examples for common operations

#### Spec 034 - API Key Rotation
**Primary/Secondary Key System**

**Features**
- Generate secondary key from primary
- Grace period for migration (default 7 days)
- Promote secondary to primary
- Auto-expire secondary if not promoted
- Time-limited secondary keys

**Service (`api-key-rotation.ts`)**
- `createSecondary(keyId, gracePeriod)` - Generate secondary
- `promoteSecondary(keyId)` - Promote to primary
- `extendSecondary(keyId, days)` - Extend grace period

#### Spec 035 - Security & Access Control
**Token-Level Permissions**

**Features**
- READ tokens for public content
- WRITE tokens for mutations
- Token scope validation per endpoint
- Data isolation by tenant + environment
- Audit trail for all operations

**Middleware (`access-control.ts`)**
- Permission checking per route
- Automatic 401/403 responses

**Tests**
- Access control tests (8 tests)

#### Spec 036 - Admin UI Guidelines
**Smart Input Component (`smart-input.tsx`)**

**Input Types**
- Email → `type="email"` (mobile keyboard)
- Phone → `type="tel"` (phone keyboard)
- URL → `type="url"` (URL keyboard)
- Number → `inputMode="numeric"` (number pad)

**Features**
- Character counters
- Pattern validation with error messages
- 44px minimum touch targets

**Field Length Limits**
- Title: 255 max
- Slug: 255 max
- Short description: 500 max
- Rich text: 100,000 max

**Responsive Breakpoints**
- Mobile: < 640px
- Tablet: 768px
- Desktop: 1024px+

**Tests**
- UI guidelines compliance tests

#### Spec 037 - Integration Testing
**API Client Validation**

**Test Suite (`client-compatibility.test.ts`)**
- Response structure validation for all content types
- Pagination compatibility tests
- Authentication method tests
- Error handling tests
- Feed format validation

**Configuration**
- Data volume settings (minimal/moderate/stress/custom)
- Configurable seed data

**Test Count**
- 75+ tests validating client SDK compatibility

---

### Test Summary

**Total Tests: 726**

**API Tests**
- Integration tests: 9 files, 200+ tests
- Unit tests: 15 files, 150+ tests
- API compatibility: 75+ tests

**Admin UI Tests**
- Component tests: 14 files, 150+ tests
- Service tests: Coverage for all major features

### Changed

- **License: AGPL-3.0-only for the server, MIT for what you build on.** The root `LICENSE` is now the GNU AGPL-3.0; `api`, `admin`, `packages/shared`, the website and marketing tools declare `AGPL-3.0-only`. `packages/client`, `packages/dotnet`, `starters/`, `samples/` and `deploy/` keep MIT through their own `LICENSE` files. The OpenAPI document, website (footer, pricing, home, community, docs, llms.txt, JSON-LD), README, contributing guide and marketing kit (copy and rendered images) say so. Nothing was released under MIT before this change.

- Admin UI builds a standalone server when `NEXT_OUTPUT=standalone` (used by the Docker image); `api/Dockerfile` rewritten for the pnpm workspace (Node 22, build context = repo root)
- Admin UI logs Prisma queries only in development (`PRISMA_LOG_QUERIES=true|false` overrides)
- Redis replaced by Valkey 8 (BSD-3 licensed, Redis-protocol compatible) in all Docker Compose files; new volume `cms-valkey-data`

- N/A

### Deprecated

- N/A

### Removed

- All references to a third-party CMS product, across code, tests, API docs, specs and project docs:
  - API docs examples now call the REST API directly over HTTP
  - the compatibility report no longer reports a vendor SDK version
  - the vendor-named client test is now `verify/client-compatibility.test.ts`
- `docs/cms.md`, a copy of third-party API documentation; to be replaced by this project's own API reference

- N/A

### Fixed

- **Fixes from the showcase end-to-end suite** (`e2e/showcase`, `pnpm test:showcase-e2e[:twice]`):
  - **Images:** Astro's `LOOMWORK_IMAGES_UNOPTIMIZED` for media the server can't reach.
  - **Sample content:**
    - Wayfarer's `/shop` is no longer retired with a 410.
    - Ember & Oak's and Relay's broken links are fixed, and Ember & Oak's wholesale price list is now a generated PDF.
    - Pack tests refuse shadowed shop paths and links to unpublished posts or missing files.
  - **Starters:**
    - no footer links to catalog collections when a site has a shop;
    - ASP.NET feeds and sitemaps answer HEAD;
    - "More demos" leaves out the current site by `LOOMWORK_SITE_ID` or site name;
    - DJ gig pages get "Get tickets", "Add to calendar" and Event JSON-LD;
    - the Volta spin slider works from the keyboard with motion on;
    - no Back button on single-step forms;
    - no `[NUXT_E5002]` errors (Nuxt app manifest off).
  - **Website:** the form events route exists, and links to loomwork.link in Markdown use https.
  - **Admin UI:**
    - a session without an active environment gets a sensible default;
    - the demo visitor is refused API keys, webhooks, backups, commerce, environments and invites by address, not only in the sidebar.
  - **Visitor details on form entries:** entries record the visitor's browser (`X-Loomwork-Visitor-User-Agent`, honoured only with a key). The Nuxt, SvelteKit and ASP.NET starters now also forward the visitor's IP, so visitors no longer share one rate limit.
- **License audit and AND expressions**: SPDX expressions such as `Apache-2.0 AND MIT` are now parsed properly (every part must be allowed; OR needs one), so `posthog-js` passes without being hidden as a dev dependency
- **Rate limiting answered 500**: the limiter's error had no `statusCode`, so every rate-limited request returned 500 INTERNAL_ERROR; it now throws `ApiError.rateLimited` (429 RATE_LIMITED), covered by a test
- **ASP.NET Core starter smoke test without a demo API**: `Redirects_from_the_cms_are_applied` called the API before the skip check and failed in CI; the API helper now skips like the other smoke tests
- The API reference at `/docs` rendered blank in production: the strict Content Security Policy blocked Scalar's inline script. `/docs` now has its own policy (inline script and styles from the same origin only; the API keeps the strict one), uses bundled fonts and has Scalar's hosted "Ask AI" agent turned off, so the page makes no third-party requests
- Sample "about" page (Ember & Oak): a focus keyword that matches its own copy
- Both clients list the content model (`schema.pageTypes()`/`collections()`, `Schema.PageTypesAsync()`/`CollectionsAsync()`, read key) and media (`Media.ListAsync` in .NET)
- A redirect lookup miss (`/v2/seo/redirects/?path=`) says which path had no match; a page whose type is `FAQPage` gets its FAQ questions in that node instead of a second `FAQPage` node
- Reference expansion follows the schema into `component_picker` sections, components and repeaters, and expands collection references (`{ meta: { id, collection, locale }, ...fields }`) as well as page references (now with `page_type` and `title`), in page reads and collection lists. `levels` counts reference hops (cycle-safe). Collections default to `levels=2`, so their references now arrive expanded; all five starters accept both forms
- RSS/Atom/feed sitemap use the site settings (name, base URL, posts `url_pattern`) and write valid XML (`isPermaLink="true"`, was a bare attribute); the legacy `blog_*` settings still apply
- `@loomwork-cms/client`: `headTags` uses the API's ready-made `meta_tags`/`link_tags` (so `article:*` and `twitter:image:alt` are rendered); `SeoBlock` gains `url`, `answer`, tag lists and `article`; collection item `seo` lives in `meta` as the API returns it; new `media.list()`
- Single author, category and tag reads return `{ data: … }` like every other delivery route (they returned the bare object, so the clients' `get` returned nothing)
- Collection item lists report the real total in `meta.count` (it was the page size plus one)
- hreflang alternates include every locale the site declares (`site.locales`), so translations get `hreflang` links
- Page responses (single, list, search) include the version `title`
- Clients send the key in the `Authorization: Bearer` header instead of `?auth_token=`; `twitter:image:alt` rendered; author social field names match the API
- Admin UI repeater editor: shows the repeater's sub-fields (it never read them) and saves rows as plain objects (it wrapped them as `{ id, fields }`, corrupting content); old wrapped rows are still read
- Admin UI dropdown fields accept options stored as plain strings
- SEO description fallback uses prose only, skipping links, icon names, button labels and alt text
- Import prepares storage before uploading media; on a fresh install the storage container didn't exist yet and media imports failed
- Site settings in packages: unknown keys are dropped with a warning instead of failing the whole import; `locales` is now a site setting
- Import remaps collection item references nested in components, component pickers and repeaters (not just top-level fields), following `schema.components`
- OpenAPI document titled "Loomwork API" with project contact; media upload docs no longer name a single storage provider
- Webhooks now fire on content changes: every page, post and collection item create, update (published, draft, unpublished) and delete queues deliveries to subscribed, active webhooks. Before, only test deliveries were ever sent. A webhook failure never fails the content write.
- Post editor and the create-page/create-post dialogs crashed in the browser: "none" dropdown options used an empty value, which Radix Select rejects (found by the new end-to-end tests)
- Pages: status is stored as the database enum (`PUBLISHED`/`DRAFT`) and returned lowercase; creating, updating and listing pages failed against a real database
- Page search used non-existent table names and never worked; rewritten with bound parameters
- Post search no longer errors on input such as `C++` or `don't` (`websearch_to_tsquery`)
- Bulk operations store a real database NULL for empty parameters
- API docs default to the JavaScript client sample
- API: 0 TypeScript errors (from 219)

- One key format everywhere (`cms_(read|write)_` + 32 hex, as the API requires); Admin UI keys previously used formats the API rejected
- Admin UI production build (unused imports); 0 type errors in the Admin UI
- API: 212 TypeScript errors fixed without behaviour change (typed route generics, optional-property handling)

#### Local setup and Media page (December 2026)
- `admin:create` script: construct PrismaClient with the `pg` adapter (required by Prisma 7), load `.env.local`/`.env`, and send an `Origin` header so BetterAuth accepts the signup
- API migrations: added `20261216000000_sync_schema_drift`, bringing the database in line with `schema.prisma` (workflow, scheduling, preview, bulk-operation tables and later columns were missing from the initial migration)
- CMS proxy (`/api/cms/[...path]`): forwards the request's own content type and raw body bytes, so multipart uploads arrive intact
- Trailing slashes: `skipTrailingSlashRedirect` is now on, and `middleware.ts` reproduces the `/foo/` → `/foo` redirect for everything except `/api/cms/`, so proxied requests keep the slash the CMS API requires
- Media page: calls the CMS API through the `/api/cms` proxy, so requests carry the active environment's API key, instead of calling the API directly with no credentials
- Pages list: with no page type selected, requests `/pages/*/` (single pages) instead of the nonexistent `/pages/`
- Collections in the Admin UI:
  - client uses `/v2/admin/collections/` and exposes `schema.fields` as `fields`
  - `getCollection` resolves a collection by key
  - collection item lists are unwrapped from the keyed collection shape
  - `getCollectionItem` pages through the list, since the API has no single-item read route
- Admin collection routes now return `schema` contents; the response schema had been stripping them to `{}`
- Seed: FAQ collection fields now have keys and valid types (`short_text`, `wysiwyg`), and re-seeding refreshes them
- Rich text field: Tiptap `immediatelyRender: false`, fixing the SSR crash on collection item pages
- Page types in the Admin UI:
  - client uses `/v2/admin/page-types/`, exposing `schema.fields` as `fields`
  - admin page-type routes now return `schema` contents
  - seeded Landing Page fields now have keys and valid types
- Pages list "All types" merges single pages (`*`) with every page type, newest first, and paginates the result in the client
- `/settings` (the header's Settings link) redirects to `/settings/environments` instead of returning 404
- Webhooks page: calls the CMS API through the `/api/cms` proxy, instead of calling the API directly with no credentials
- CMS proxy:
  - sends the write key for `/admin/` routes, including reads, since they hold settings such as webhook secrets
  - passes 204/205/304 responses through without a body; deletes had been returning 500

- N/A

### Security

- API request logs redact `auth_token` values
- Draft preview (`preview=1`) now requires a write key; read keys get 403. Before, any read key could read unpublished drafts. The Admin UI's CMS proxy uses the write key for previews.
- Provisioning now re-registers an environment's existing keys with the API, so `provision:backfill` repairs an API database that was reset or restored
- Bulk operations now check every item belongs to the caller's organization; before, any write key could publish or delete another organization's content by id
- Page search no longer interpolates the page type into SQL (SQL injection)
- The Admin UI's CMS proxy no longer uses hard-coded shared demo tokens, and reads the active environment from the current session rather than the user's latest one
- Admin UI no longer logs newly created plaintext API keys

- N/A
