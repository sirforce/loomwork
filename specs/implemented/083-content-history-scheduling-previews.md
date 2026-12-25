# Spec 083: Version history, scheduling and preview links in the Admin UI

Status: **all three steps built, reviewed and tested, 24 December 2026.** They are built on the defaults of section 8, each marked there as awaiting the owner. Asked for by Brent on
24 December: "all - ensure there are documented e2e and unit tests, security reviews and ux/ui reviews, all fields
are functioning as expected - really be comprehensive on testing and checking all for each (history, scheduling,
previews), checking all of the details on each before moving to the next."

## 1. What is wrong today

The API has had version history (spec 013), scheduling (spec 014) and preview links (spec 051) for a long time. The
Admin UI has no screen for any of them (`CLAUDE.md`, "Not built yet"). A person who saves a page cannot see what it
said yesterday, cannot put it back, cannot say "publish this on Monday at nine", and cannot send a draft to someone
outside the team, unless they use the API by hand.

Reading the three modules for this spec also found that each of them does less, or something else, than a screen
would promise. Those findings are listed per step (2.1, 3.1, 4.1): a screen is built on what the API does, and where
the API is wrong it is put right in the API, test first, never papered over in the screen.

## 2. Decisions (Brent, 24 December 2026)

1. **All three get screens, one at a time, in this order: history, scheduling, preview links.** Each is built,
   tested and reviewed (security, and how it looks and reads) before the next starts.
2. **History is a tab** in the page, post and collection-item editors, beside Content and SEO, like the History tab
   of the Content model screen (spec 079, 4.6): the list of versions, two compared, one restored.
3. **A restore asks: draft or publish.** A draft is the default. Publishing straight away is offered too, with a
   confirmation that says what changes on the site; outside Development that confirmation needs a tick, as the
   dialogs of the Content model screen do.
4. **Checking is comprehensive**: documented unit tests and browser tests; every field and control used; roles;
   error and empty states; a phone's width; the keyboard and a screen reader's basics.
5. When a step passes every test it may be merged and pushed to the private repository without asking again. The
   public repository, production and packages are not part of this.

## 3. What holds for all three steps

- **Roles** (per environment; a per-environment override wins over the tenant role; super admins pass everywhere,
  through `holdsRole()` / `checkPermission()`, never a membership query alone):

  | | Viewer | Editor | Admin, Owner | Read-only demo visitor |
  |---|---|---|---|---|
  | See history, schedules | yes | yes | yes | yes, people's names masked |
  | Restore a version | no | yes | yes | no |
  | Make, change, cancel a schedule | no | yes | yes | no |
  | See preview links | yes, without the link itself (4.1) | yes | yes | no (already refused by the proxy) |
  | Make, delete a preview link | no | yes | yes | no |

  The Admin proxy (`admin/src/lib/cms-proxy-rules.ts`) already gives exactly this for the three path groups: `GET`
  is Viewer, everything else Editor. The API checks the signed identity again where it has an actor check. A
  screen hides what the person cannot do; the proxy and the API decide.
- **The key.** Versions, schedules and preview links are unpublished information: the API gives them to a write key
  only. `cmsNeedsWriteKey` (`admin/src/lib/proxy-path.ts`) must list the path, or every read through the proxy is
  answered 403. (It listed none of versions and schedules before this spec; versions are added in step 1.)
- **Personal data.** A response that names a person (who saved, who scheduled, who made a link, who may open it,
  who opened it) has a masker in `api/src/shared/privacy/plugin.ts`, so the demo visitor sees `a•••@e•••.com`. A
  masker touches the people in a response and never its content.
- **Audit.** Every route that changes something has an `AUDIT_ROUTES` entry; the entry's metadata holds names of
  fields, version numbers and counts, never values, tokens or passwords. The screens call the API through the
  content proxy, so no new Admin route handler is needed; if one is added it calls `recordAudit()`.
- **Published content.** Whatever puts content on the site or takes it off goes through the same checks as Publish
  in the editor (the content fits its type, the publish hook agrees), tells webhooks with `emitContentEvent` (which
  also asks for share cards), tells whoever has the item open (spec 076), and is a version in the history.
- **Environments.** Outside Development, an action that changes the site at once is confirmed with a tick.
- **Controls** are at least 44 px high, work at 390 px wide without sideways scrolling, have a name a screen reader
  says, and take and give back the keyboard when a panel or dialog opens and closes.
- **Languages.** The three editors read and write the API's default locale (`en`) and have no language switch. Each
  step follows the editor it sits in. Histories are per locale in the API; schedules are per item; a preview link
  has an optional locale. A language switch in the editors is its own piece of work (question 1).

---

## 4. Step 1: the History tab (built)

### 4.1 What the API did, and what was changed

`GET /v2/content/{type}/{id}/versions/`, `…/{n}/`, `…/compare/?from=&to=` and `POST …/{n}/restore/`
(`api/src/modules/versions/`). Found, and put right in the API with tests first
(`api/tests/db/content-history.db.test.ts`):

| Found | Now |
|---|---|
| A version did not say who saved it, though it is stored (`savedBy`, spec 076) | `saved_by: { type, name }` on the list and on one version; masked for the demo visitor (content fields are left alone, whatever they are called) |
| Nothing said which version the site shows. `status` is how a version came about, and a restored one is `restored` whether it is live or not | `is_draft` and `live` on every version. `live` is the newest version of the locale that is not a draft, while the item is published |
| The Admin proxy read versions with the read key: every read was a 403 | Reads of `content/{type}/{id}/versions…` use the write key |
| A restore took its number from a separate query and wrote without the stale-draft check: two at once could fail with a 500, and one could bury a save made a second before | A restore is a save (spec 076): the newest version is read in the step that numbers the new one, `guarded()` handles a lost race, and `base_version` in the body refuses with `409 STALE_DRAFT` when something newer was saved |
| A restore told nobody: no webhook (a site with a cache kept the old text), no word to open editors | `emitContentEvent` (`*.published`, or `*.draft` for a draft) and the presence stream's `saved` |
| A restore that published left the version that was live marked `published` | It becomes `superseded`, after the new version is in |
| A restore that published set `publishedAt` to now: a post lost its date on the site | The day of first publication is kept, as on Publish in the editor |
| The restored version listed no changed fields | The names of what differs from the version it was written on top of, SEO fields as `seo.<name>` |
| SEO fields are restored with a version, but one version and a comparison did not show them | `seo` on one version; a comparison includes `seo.<name>` changes |
| The audit entry had the route's version only | `locale`, `restored_version`, `new_version`, `restore_as`, `changed_fields` (names) |
| No role check in the route: a signed Viewer who reached it could restore | `actorWith(request, 'EDITOR', …)`; a bare write key is an Admin, as everywhere |
| `change_summary` had no length limit | 500 characters |

Not changed, and said on the screen or in the guide instead:

- A version holds the fields and SEO fields of one locale. A post's author, categories and tags, an item's address
  (slug) and who may read it (spec 073) are not versioned: a restore leaves them as they are.
- A restore as a draft is not checked against the content model (a draft may be incomplete); a restore that
  publishes is, and is refused with the problems named (spec 079).
- A restore as a draft runs no content hooks at all, on purpose (`CLAUDE.md`): it copies what was saved before and
  changes nothing that is public. A restore that publishes asks the publish gate (spec 067) with the fields and the
  SEO fields that go live, and the after-publish hooks hear of it, as for a publish from the editor.
- A request that names no `locale` means `en`, on these routes as on the page, post and collection routes; the
  editors send none. (A review asked for the environment's default language here. That would have shown a history
  the editor does not write to: the content routes default to `en` in their schemas, whatever the default language
  is. `api/tests/db/content-history.db.test.ts` holds the two together.)
- The daily clean-up keeps the newest 50 versions per item by default, plus published ones and the first.

### 4.1a After the reviews (security, and how it looks and reads), 24 December

- **API.** A restore that publishes is one transaction (the version, what it supersedes, the item's row); it
  checks the newest version of every other language first when the item is not on the site yet; the gate sees the
  SEO fields. Version numbers are bounded (1,000,000), `locale` must be a language code, an id is at most 64
  characters; the list reads no text columns, and the restore reads the item's address without its versions.
- **The clean-up job never removes the version a site is shown.** It kept versions whose status is `PUBLISHED`; a
  version that went live by a restore has the status `RESTORED`, and fifty autosaved drafts later it would have
  been deleted and the site would have fallen back to older text.
- **The screen.** Markup is read in one pass (the patterns it used took seconds on hostile text). "Draft" is the
  newest version only, drafts under it are "Earlier draft", and "restored" is in the summary, not the badge. Times
  show seconds where two versions share a minute. What changed is said against the version before. A comparison
  puts the older version on the left, marks lines with − and + and a bar as well as a tint, marks the words that
  differ within a reworded line, folds long stretches that are the same, and says when a difference is too far
  down to show. Dates are dates, references are titles. Fields no longer in the content model say so. View and
  Compare have their own Restore, close back to the button that opened them, and only one is open at a time. A
  Restore that waits stays focusable and says why. The dialog says what happens to the draft in the editor and why
  its button is off. After a restore the notice takes the keyboard. Network failures and refusals have their own
  words. Paging says how many of how many.
- **Left as it was, with the reason:** the wording of the "This page is live…" banner (spec 076's, with its own
  tests); the names of files in storage (no lookup by address exists: see question 13).

### 4.2 The screen

A third tab, **History**, in the page, post and collection-item editors (`EditorTabs`). The tab asks the API each
time it is opened.

**The list** (`ol`, "Versions, newest first"), 20 at a time, **Show older versions** for the next 20. Each version:

- `Version N`; a **Newest** badge on the first; what it is to the site: **On the site**, **Draft**, **Was on the
  site**, each with ", restored" when it was made by a restore;
- when it was saved (the browser's date format) and who saved it (a person's address, `API key <prefix>`, or
  nothing for versions from before spec 076);
- the summary when it says more than the fields do ("Restored from version 2", "Draft discarded …");
- **Changed: Body, Price and 2 more**: the changed fields by their labels in the content model, SEO fields as
  "SEO: Title", at most six.
- **View** (every version), **Compare** (every version but the newest: opens it against the newest), **Restore**
  (every version but the newest; Editors and above only).

**View** opens a panel above the list, which takes the keyboard: every field of the version in the order of the
content model, then its SEO fields; **Close**.

**Compare** opens a panel above the list with two selects, **From** and **To**, holding every version loaded: any
two can be compared. It says "2 fields differ: Body, Stops" and shows each field with the two versions side by side
(under each other on a phone). Lines that only one side has are marked (`<del>` on the left, `<ins>` on the right,
with a colour and without a strike-through), so a screen reader says them too. The same version on both sides:
"Choose two different versions." (not asked of the API).

**Values are read, never dumped** (`linesOf` in `admin/src/lib/content-history.ts`): rich text is a line per
paragraph, heading and list item, without markup, an image in it by its description and file name; a file is its
name with a thumbnail when it is a picture; a reference is `Page “fjord-walk” (tour)` or `Item 12 in guides`; a
list of rows is `Stop 1: Harbour` with its fields under it; a component and a list of sections are named by the
component with their fields under them; yes/no, money and choices are as the editor shows them; a value the
content model no longer describes is still lines. At most 400 lines a value.

**Restore** opens a dialog:

- **Restore as a draft** (chosen) or **Restore and publish**.
- What it does, in a sentence that changes with the choice and with whether the item is on the site:
  "The site stays as it is. The content of version 2 becomes a new draft (version 6)…", or "The site changes
  straight away: visitors see the content of version 2 in place of what is on the site now (version 4)."
- **Fields that change**, by label: compared with the newest version for a draft, with the version on the site for
  a publish.
- That the SEO fields come back with it; that a post's author, categories and tags, the address and who may read
  it do not.
- Publishing outside Development: a tick box, "Publish to **Production** now. Visitors see the change straight
  away." The button is off until it is ticked. A draft needs no tick anywhere.
- The button says what it does: **Restore as a draft** / **Restore and publish**.

After a restore the editor reads the item again, shows the restored content on the Content tab, and says above it
what was done ("Version 2 is restored as a draft, version 6. This page shows it below; the site has not
changed."), until dismissed.

**Restore and the editor's own saves.** A restore is sent with the newest version the list showed as its
`base_version`. While the editor has a change that is not saved, a save running, a save that failed, a stale save
waiting for a choice (spec 076), or while someone else holds the edit lock, Restore is off and a line says why.
View and Compare always work.

### 4.3 States

| State | What is shown |
|---|---|
| Loading | "Loading the history…" |
| The list cannot be read | The API's words in an alert, **Try again** |
| No version | "No versions yet. The first save of this page adds one." |
| One version | The version, and "This is the only version. When this page is saved with a change, the version before stays here, to compare with and to restore." No Compare, no Restore |
| A version or comparison cannot be read | An alert in its panel; the list stays |
| Restore refused, newer version (409 `STALE_DRAFT`) | "<who> saved a newer version while this was open. Nothing was restored." and **Show the newest versions**, which closes the dialog and reads the list again |
| Restore refused, content does not fit (422 `CONTENT_INVALID`), or a hook refuses | The API's words, with each problem |
| Viewer | Everything but Restore, and "Editors can restore a version." |
| Demo visitor | As a Viewer, with addresses masked |

### 4.4 Audit

`content.version.restored` (API store), resource = the item, actor = the person, metadata as in 4.1. Reads are not
recorded. A refused restore is recorded as a failure, without content.

### 4.5 Tests that exist

- **API, database** `api/tests/db/content-history.db.test.ts`: who saved and what is live in the list; one version
  with SEO and a comparison with `seo.*`; masking (and a content field called `saved_by` left alone); restore as a
  draft (versions, changed names, the site unchanged, presence told, `page.draft` event and its payload); restore
  and publish (superseded, live, `page.published`, audit metadata without content); stale restore refused and
  nothing written; two restores at once with and without a base; a Viewer reads and is refused a restore, unknown
  version 404, bad body 400; an item never published; another locale; posts (every field, date kept) and
  collection items. `api/tests/db/versions.db.test.ts` (tenant isolation) is unchanged and passes.
- **API, unit** `api/tests/unit/versions/versions.service.test.ts`: restore's number, changed fields, superseding
  and `publishedAt`.
- **Admin, unit** `admin/tests/unit/content/content-history.test.ts` (every kind of value in words; differences in
  order with marks; labels; status, who and summary words; the calls and their errors),
  `history-panel.test.tsx` (list, one version, none, load error and retry, paging, view, compare any two, restore
  as a draft, restore and publish with the tick, stale, refused with problems, Viewer, blocked, an item not live,
  44 px), `editor-history.test.tsx` (when Restore is off and why, who is offered it, the notice, the tab);
  `tests/unit/security/proxy-path.test.ts` (the write key for versions).
- **Browser** `admin/e2e/content-history.spec.ts`: an Editor's page with rich text, a picture, a reference, rows
  and sections is saved several times; the list; View; Compare; restore as a draft, and the editor shows it while
  the site does not; restore and publish in Production with the tick; a Viewer who looks and cannot restore; an
  item with one version; a post and a collection item; 390 px; the audit entry. Screens are saved to
  `marketing/screenshots/083/` with `E2E_SCREENSHOTS`.

---

## 5. Step 2: scheduling (built on the defaults of section 8)

### 5.1 What the API does today

`api/src/modules/scheduling/`; routes need a write key and have **no role check of their own** (the proxy's is the
only one).

- `POST /v2/content/{type}/{id}/schedule/` makes or replaces the item's one schedule (one row per item, ever).
  Body: `schedule_type` `one_time | recurring | embargo`; `publish_at`, `unpublish_at` (ISO, must end in `Z`);
  `recurring_rule` (`frequency`, `days_of_week`, `days_of_month`, `months`, `start_date`, `end_date`,
  `exclude_dates`); `window_start`, `window_end` (`HH:MM`); `timezone` (IANA, default `UTC`). `202`.
- `GET` the same path: the schedule, also when it is cancelled or completed; `404` when there never was one.
- `DELETE` the same path: sets `CANCELLED`, keeps the row; `202`.
- `GET /v2/schedules/`: the environment's schedules, by `content_type`, `status`, `from`, `to`, paged; with
  `content_title`; cancelled ones only on request.
- States: `PENDING` → `ACTIVE` (when there is an `unpublish_at`) → `COMPLETED`; `CANCELLED`. A worker job runs
  every minute; the worker must be running.
- Audit: `content.schedule.created` (also for a replacement), `content.schedule.cancelled`; a run records
  `content.<type>.published` / `.unpublished` as `system`; a run that cannot be done records
  `content.schedule.failed` with a reason and cancels the schedule.

Found, in the order a screen meets them. **Each is to be confirmed with a failing test before it is fixed**; they
come from reading the code and the existing tests, not from running it.

1. **Reads go out with the read key** through the Admin proxy (`cmsNeedsWriteKey` lists neither
   `content/…/schedule` nor `schedules`): 403. Fix first.
2. **A scheduled publish of an item that is already on the site does not publish its waiting draft.** It switches
   the item on with the text published last (the guide says so). The most common use of scheduling, "these changes
   go live on Monday", does not work for a live item. See question 2.
3. A run for an item that was published before changes the row directly: **no version, no webhook event, no word
   to open editors**; an unpublish likewise. (A never-published item goes through `publishById` and is right.)
   This breaks the rule in section 3.
4. The schedule does not say **who** made it, and a failed schedule does not say **why** (only the audit log
   knows). A screen needs both.
5. `publish_at` may be in the past (it runs within a minute) and `unpublish_at` may be before `publish_at`.
6. Times are accepted in UTC only; `timezone` is stored and not used for `one_time` and `embargo`.
7. `embargo` hides nothing more than a draft does: it runs as `one_time` without the unpublish.
8. `recurring` has several faults (no `window_end`: never unpublishes; window times are compared as server time,
   not the schedule's time zone; overnight windows never match; `frequency` is not read; the rule goes in as
   `days_of_week` and comes back as `daysOfWeek`). No database test runs a recurring schedule.
9. Trashing an item leaves its schedule in the list; it is cancelled as `content_not_found` when due.
10. Publishing, unpublishing, restoring or discarding by hand does not touch a pending schedule; a schedule can
    publish an item that is in review (spec 051). `ContentStatus.SCHEDULED` exists and is never set.
11. Cancelling during a run, or replacing a schedule during a run, can go wrong (the run checks the id and status
    only).

### 5.1a What the tests found, and what was done (24 December)

Each finding of 5.1 was put to a failing test before anything was changed
(`api/tests/db/content-scheduling.db.test.ts`; the proxy's key in `admin/tests/unit/api/cms-proxy-051.test.ts`).

| 5.1 | Found | Done |
|---|---|---|
| 1 | **Confirmed.** Every read of a schedule through the proxy went out with the read key | The write key for `content/{type}/{id}/schedule` and `schedules` |
| 2 | **Confirmed.** A run on a live item with a waiting draft left the site as it was | A run does what Publish does at that moment (question 2's default) |
| 3 | **Confirmed.** No version, no webhook event (also none on unpublish), nobody told, for an item published before | Publish and unpublish go through `publishById` / `unpublishById`, as the system; presence is told |
| 4 | **Confirmed.** No "who", and a failure known to the audit log only | `created_by`, `created_at`, and `failure` kept on the schedule with the new state `FAILED` (one migration) |
| 5 | **Confirmed.** A past time was accepted (and, as found, got no `next_execution_at`, though it still ran); an end before its start too | Both refused, in the API and in the dialog; a minute's grace; ten years ahead at most |
| 6 | **Confirmed.** `+01:00` was refused as "Invalid ISO datetime" | Offsets accepted. The zone is still a label for one-time schedules, and the screen says which zone its times are in |
| 7 | **Confirmed**, and kept: an embargo hides nothing (a test holds it as documented) | Not offered in the screen; the guide and the route say what it does |
| 8 | **Not put to a test, not fixed.** Read in the code only | Recurring is not offered in the screen; its faults are listed in the guide, the route and the rules note |
| 9 | **Confirmed.** A trashed item kept its schedule | Cancelled when the item goes to the trash, with the reason in the audit log (question 6's default) |
| 10 | **Confirmed** that a manual publish leaves the schedule (kept, question 7's default) and that an item in review could be scheduled | 409 `REVIEW_OPEN` (question 8's default). `ContentStatus.SCHEDULED` is still never set |
| 11 | **Confirmed.** A schedule replaced during its run was marked done and lost | A run holds the row (`FOR UPDATE SKIP LOCKED`); a replacement waits and is still to come; two workers run it once |

Found on the way, and fixed: the time zone check accepted offsets (`+01:00`), which are not zones; `window_start`
accepted `99:99`; a failed schedule in a complete backup was restored as waiting and would have run at once;
cancelling a schedule that had already run answered 202 (now 409 `NOT_SCHEDULED`, so the person is told that it ran).

Corrections to 5.1 as written: "the run records `content.schedule.failed` … and cancels the schedule" is now "ends
it as `FAILED`"; a transient error is still retried every minute without a limit (left as it was).

Differences from 5.2 as written: the list has no "who made it" filter and no cancel of its own (a schedule is
changed in the item's editor, which the row links to); an active schedule (published, waiting to come down) can be
cancelled, not changed; the card re-reads itself when a schedule's time has come, so the failed state shows without
a reload. The Schedule card stands outside the editors' read-only fieldsets: scheduling is not an edit of the
content, and someone who is reading while another person edits can still schedule.

Not done: a limit on retries of transient errors; recurring and embargo in the screen; a time-zone-aware display of
"your own time" beside the schedule's zone; cancelling from the list.

### 5.1b After the reviews (security, and how it looks and reads), 24 December

- **Runs.** A run claims its schedule with one conditional write (`claimedAt`) instead of holding a transaction
  across the publish: hooks may take as long as they need, two workers still run a schedule once, and a claim
  whose worker died is taken over after ten minutes. Replacing or cancelling a schedule while it runs answers 409
  `SCHEDULE_RUNNING` in words (it used to wait; a wait that outlasted the request would have been a 500).
- **Nobody holds up anybody.** Every due schedule is reached each minute, by cursor and in turn by environment
  (it was the oldest 500 of all environments together). A recurring schedule that is due and has nothing to do
  moves its next look on; a window that does not end later in the day than it starts is refused.
- **Retries have an end** (question 15, default built): 30 tries, about half an hour, then `FAILED` with
  `kept_failing`, audited once. A hook that did not answer or could not be reached is a reason that may pass, no
  longer a refusal (`HookRefusedError` says which it was).
- **Reviews.** A review opened after scheduling, or a schedule that arrived by sync or a backup, is caught by the
  run (`review_open`), not only when the schedule is made.
- **Halfway.** Each language is its own write. When a gate refuses a later one, the languages that went live are
  named on the failure and sites are told of them. (Asking every language's gates before the first write would
  ask each gate twice; a gate may count or log what it is asked.)
- **Packages.** Restore and sync check time zones, rules and windows like the routes; a restored schedule that is
  overdue comes back as failed (`arrived_late`) and does not run. Sync already left overdue schedules behind
  unless asked.
- **Presence.** The worker now registers the listener that tells open editors of a save.
- **Time zones** are accepted under any name of the time zone database. (`Intl.supportedValuesOf` lists one name
  per zone and is not asked: on this runtime it lacks `Asia/Kolkata` and `Europe/Kyiv`.)
- **The screen.** One sentence for what a schedule will publish, used in the dialog, on the card and in a reminder
  after publishing by hand; every time with its zone, and your own time where it differs (question 16, built); an
  overdue warning; "Schedule…" beside Publish; the mark with its date as a link to the card; marks on the three
  lists; a take-down on its own; failures with the time they were meant for, the step that failed, what to do, and
  Dismiss; zones by city with their offset on the chosen day; trash dialogs that say what happens to a schedule;
  cancel from the list; the list named for what it shows.
- **Left, with the reason.** The feed cache is per API process: a scheduled take-down in the worker cannot clear
  it (up to five minutes; said in the guide). Recurring and embargo stay as they were.

### 5.2 The screen

Conservative scope for step 2: **one-time schedules only** (publish at a time, and optionally unpublish at a later
time). Recurring windows and "embargo" are left out of the screen until their faults are fixed and tested
(questions 3 and 4); a recurring or embargo schedule made through the API is shown read-only with its type named,
and can be cancelled.

**In the editor**, a **Schedule** card in the sidebar of the page, post and item editors (under Status):

- No schedule: "Not scheduled." and **Schedule…** (Editors and above).
- A pending schedule: "Publishes on 5 Jan 2027, 09:00 (Europe/London)", "Unpublishes on …" when set, who made it
  and when, **Change…**, **Cancel schedule**.
- An active one (published, waiting to unpublish), a completed one, a cancelled one, and a failed one **with the
  reason in words** ("The publish hook refused it: …", "The content no longer fits its type: …").
- The header of the editor shows a **Scheduled** badge beside the status while a schedule is pending.

**The dialog** (make or change):

- **Publish on**: a date and a time (`type="date"`, `type="time"`: a phone shows its pickers), in the time zone
  shown beside them. The time zone is the browser's, and can be changed (a select of IANA zones). The API is sent
  the instant in UTC and the zone's name.
- **Unpublish on** (optional, behind "Also take it down at a time").
- What will happen, in a sentence, before saving: "On Monday 5 January 2027 at 09:00 London time (in 11 days) this
  page is published **as it is saved at that moment**", or the wording question 2 decides. For a live item with a
  waiting draft the sentence says plainly what goes live.
- Refused before sending: a time in the past, an unpublish time that is not after the publish time, a date that
  does not exist. The API refuses the same (to be added).
- Outside Development: no tick to make a schedule (nothing changes yet); the sentence names the environment.
- Replacing a pending schedule says that it replaces it. **Cancel schedule** asks first.

**A list**, **Content → Scheduled** (or a filter on the content lists; question 5): every pending and active
schedule of the environment, soonest first, with the item's title and type, the times, who made it; a link to the
item's editor; filters for type and state; an empty state ("Nothing is scheduled."); failed ones marked with their
reason.

### 5.3 Roles, audit, masking

Section 3. The API gains `actorWith(…, 'EDITOR')` on `POST` and `DELETE`. `created_by` is masked for the demo
visitor on the three `GET` routes. Audit entries gain the times and the time zone (not content) in metadata, and a
replacement is told from a new schedule.

### 5.4 What the API needs first (each with a failing test first)

1. The write key for reads (5.1, 1).
2. The decision of question 2, then a run that goes through the content services for every item: a version, the
   stale-draft protection (`guarded`, the number from the same row), `emitContentEvent`, presence. `scheduling`
   must not write the row by itself.
3. `created_by` and `created_at` on the schedule; `failure: { reason, message, at }` kept on it; both in the
   responses. A migration.
4. Refuse a past `publish_at` (with a minute's grace) and an `unpublish_at` that is not after it; accept an offset
   as well as `Z`.
5. A schedule of a trashed item is cancelled when the item is trashed, and comes back with it or not (question 6).
6. What a manual publish or unpublish does to a pending schedule (question 7), and a schedule on an item in review
   (question 8).
7. The race of 5.1, 11: the run takes the schedule with a conditional update before it touches content.

### 5.5 Tests that must exist before step 2 counts as done

- **API, database**: every route as Viewer, Editor, Admin, a bare key, another tenant's key (404), a read key (403);
  create, replace, read, cancel, cancel twice; past time and inverted times refused; a run publishes a never-
  published item; a run on a live item with a waiting draft does what question 2 decides; each run writes a
  version, emits the event once, tells presence, records audit as `system`; a run with a stale editor open: the
  editor's next save is refused as stale; unpublish at its time; a failed run keeps its reason and is shown; a
  trashed item; a cancel during a run; the list's filters and paging; masking of `created_by`.
- **Admin, unit**: the date, time and zone arithmetic (a summer-time change, a zone ahead of and behind UTC, the
  day line), the sentence, the validations, every state of the card, the list and its empty state, the proxy's
  key and role for every path and method.
- **Browser** `admin/e2e/content-scheduling.spec.ts`: schedule a draft a minute or two ahead and see it go live
  (the e2e stack runs the worker); schedule and cancel; change a schedule; publish and unpublish times; a live
  page with a draft; the failed state (a required field emptied before the run); a Viewer sees and cannot change;
  the list; 390 px; keyboard only through the dialog; screens to `marketing/screenshots/083/`.

---

## 6. Step 3: preview links (built)

### 6.1 What the API does today

`api/src/modules/preview/` (spec 051). Managing needs a write key and an actor:

| Route | Role | |
|---|---|---|
| `POST /v2/content/{type}/{id}/preview/` | Editor | `access_type` `public \| login_required \| email_allowlist`; `allowed_emails` (≤ 50); `password` (8 to 72); `expires_in_days` (1 to 90, default 7); `version_number`; `locale`; `title` (≤ 200); `message` (≤ 1000); `workflow_stage_id`. `201` |
| `GET` the same path, `?include_expired=` | Viewer | The item's links (≤ 200), newest first |
| `GET /v2/preview/{id}/` | Viewer | One link with its latest 200 views |
| `GET /v2/preview/{id}/content/` | Viewer | The content, as a signed-in member; records a view |
| `DELETE /v2/preview/{id}/` | Editor | `204` |

A link: `preview_url`, `access_type`, `allowed_emails`, `password_protected`, `expires_at`, `expired`,
`version_number`, `title`, `message`, `view_count`, `last_viewed_at`, `created_at`, `created_by`. Opening one
without a key: `GET /preview/{token}` (JSON: `title`, `slug`, `status`, `fields`, …), with `X-Preview-Password`
or, for an allowlist, a code sent by email (`verify-email`, `verify-code`) and then `X-Preview-Pass`;
`POST /preview/{token}/feedback/` (`approved | changes_requested | neutral`, a comment). Limits: 50 live links per
item; ten wrong passwords lock a link for 15 minutes; rate limits per address. Audit: `preview.link.created`,
`preview.link.deleted`, `preview.code.requested`, `preview.code.checked`, `preview.feedback.submitted`; tokens are
never recorded. Masking: `maskPeople` on the three managing reads; the demo visitor is refused every preview path
by the proxy already.

The table and the paragraph above are the API **before** this step; 6.1a says what each finding came to and 6.3a what
the API is now.

Found (each confirmed with a failing test before it was fixed; results in 6.1a):

1. **`preview_url` opens JSON**, on the API's own address (`PREVIEW_BASE_URL`, else `API_PUBLIC_URL`/`preview`): a
   server setting, the same for every tenant. No page anywhere shows a preview to a person: not in the Admin UI,
   not in the starters. A link sent to a client today shows them a JSON document. See question 9.
2. A link with `login_required` cannot be opened at its `preview_url` at all (401 `login`); only the member route
   opens it.
3. `locale` is stored and not returned: a screen cannot say which language a link shows.
4. `version_number` is not checked when the link is made (a wrong one is a 404 when opened), and version numbers
   are per locale, so a pinned version without a locale is ambiguous.
5. **`GET /v2/preview/{id}/content/` gives a Viewer any link's content and ignores its password.** A Viewer can
   already read drafts in the editor, so nothing new is exposed, but the route should not exist in two strengths.
6. **A Viewer receives the full `preview_url`, token included**, for every link. A Viewer can read the draft
   anyway, but with the token they can hand it to anyone outside. Conservative default: Viewers see that links
   exist, their settings and their views, not the address (the table in section 3).
7. A password is accepted on `login_required` and never asked for; `workflow_stage_id` is stored, unchecked and
   without effect.
8. No environment-wide list; a link cannot be changed or extended, only deleted and made again; nothing says
   whether email is set up (an allowlist link is refused with a 400 when it is not).
9. A link shows members-only content (spec 073) without a visitor check (the guide says so); the screen must too.
10. A trashed item's links stay as rows; backups do not include links.

### 6.1a What the tests found (step 3)

All in `api/tests/db/content-previews.db.test.ts`, each failing before its fix.

| # | Finding | Result |
|---|---|---|
| 1 | `preview_url` opens JSON | **Confirmed, fixed.** The link opens the Admin UI's preview page when the API knows the Admin UI's address (`ADMIN_PUBLIC_URL`); `opens` says `page` or `data`. Found on the way: every deployment template set `PREVIEW_BASE_URL` to the API's own `/preview`, so the override would have kept production on JSON: the templates no longer set it, and a `PREVIEW_BASE_URL` equal to the API's address is reported as `data` |
| 2 | `login_required` cannot be opened at its address | **Confirmed, fixed.** The preview page opens it for a signed-in member of the link's environment (6.3a) |
| 3 | `locale` not returned | **Confirmed, fixed** |
| 4 | `version_number` unchecked, ambiguous without a locale | **Confirmed, fixed.** Checked per language when the link is made; with several languages the language must be named; with one it is taken and returned. An unknown `locale` is refused too |
| 5 | The member content route gives a Viewer any link's content | **Confirmed, changed** (question 11): Editors and above |
| 6 | A Viewer receives the address | **Confirmed, fixed** in the API (`preview_url: null`, `address_withheld: true`), by the signed role |
| 7 | A password on `login_required`; `workflow_stage_id` | Password: **confirmed, refused** (400). `workflow_stage_id`: still stored, unchecked and without effect (**not changed**: approval pipelines have no screens yet) |
| 8 | No environment-wide list; no change or extend; nothing says whether email is set up | Email: **fixed** (`meta.can_email`). The list and changing a link: **not built** |
| 9 | Members-only content shown without a check | As designed; the dialog's sentence says so |
| 10 | A trashed item's links stay | **Partly refuted.** Opening one already answered 404 (the content is looked up without trashed items). But feedback could still be left on it, and the list said nothing. **Fixed**: every route of a trashed item's link answers 404, and again 200 once the item is restored. The rows stay (a restore brings the links back). Backups still do not include links (unchanged, documented) |

Also found and fixed: the public routes are rate limited per address, and the preview page calls them from the
Admin UI's server, so every reviewer would have shared one allowance: the page names the reviewer's address, signed
with the shared secret (`visitor.ts`). And a preview page has to check a password before showing anything, which
the API could only do by serving the content and counting a view: `POST /preview/{token}/unlock/`.

### 6.2 The screen

**In the editor**, a **Preview links** card in the sidebar (or a fourth tab if the card is too small for the list;
question 10), in the page, post and item editors:

- The item's links, newest first: its title (or "Preview link"), who may open it (**Anyone with the link**,
  **Anyone with the link and the password**, **People on a list (3)**, **Team members**), what it shows ("the
  newest draft" or "version 4"), when it expires ("in 7 days", to the nearest day, with the date; **Expired** ones behind "Show expired
  links"), how often and when it was last opened, who made it.
- **Copy link** (Editors and above; with a "Copied" said to screen readers), **Open** (in a new tab,
  `rel="noopener noreferrer"`), **Views** (who opened it and when, their verdict and comment, when the link asks
  for one), **Delete** (asks first: "Whoever has this link can no longer open it.").
- **New preview link…** opens a dialog:
  - **Who may open it**: the three kinds above. `login_required` is offered only once question 9 gives it a page
    that a signed-in member can open; until then it is left out.
  - **Password** (optional, for "anyone with the link"; at least 8 characters; shown while typing with a
    show/hide control; never shown again afterwards, and the dialog says so).
  - **People** (for a list): addresses, one per line or separated by commas, at most 50, each checked as an
    address before sending (`type="email"` semantics, lower-cased). When email is not set up for the environment
    the choice is off with the reason.
  - **Expires in**: 1 day, 7 days (chosen), 30 days, 90 days.
  - **What it shows**: "The newest draft, whatever it is when the link is opened" (chosen) or "This version: N"
    (the versions of step 1's list).
  - **Title** and **Message** for the person who opens it (optional; limits as the API's).
  - A line that says what is being handed out: "Anyone who has this link can read this draft until 31 December,
    including content that is for members only." Outside Development the same line names the environment; no
    tick (nothing on the site changes).
- After it is made: the link, selected, with **Copy link**.

The link is shown to Editors and above only. The demo visitor sees none of this (the card says that preview links
are not available in the demo).

### 6.3 What the API needs first (each with a failing test first)

1. The decision of question 9 and the page it needs.
2. `locale` in the response; `version_number` checked against the item and locale when the link is made.
3. The address withheld from Viewers (`preview_url: null`, and a field that says so), from the signed identity.
4. `GET /v2/preview/{id}/content/`: decide (question 11) whether it stays; if it does, document it as "a member
   reads the draft" and keep the view record.
5. `GET /v2/admin/…` or a field on an existing read that says whether an allowlist link can be made (email set
   up), so the dialog knows before the 400.
6. A trashed item's links are deleted or stop answering with it.

### 6.2a The screen as built

As 6.2, with these differences: the three kinds are all offered (a team link is off, with the reason, where links
open as data); the list is three rows in the card and a dialog for the rest and for expired links (question 10);
a link also says what it opens when that is data; "Views" lists the latest 200.

### 6.3a The API as built, and the preview page

| Route | Role | |
|---|---|---|
| `POST /v2/content/{type}/{id}/preview/` | Editor | As before, and: 400 for a version or language the item does not have, and for a password on `login_required` |
| `GET` the same path | Viewer | `meta.can_email`, `meta.most`; no address for a Viewer |
| `GET /v2/preview/{id}/` | Viewer | No address for a Viewer |
| `GET /v2/preview/{id}/content/` | **Editor** | By id, without the password |
| `POST /v2/preview/open/` | Viewer | `{ token }`: a team link, by a member of its environment; a view by that person |
| `POST /v2/preview/open/feedback/` | Viewer | `{ token, feedback, comment }` |
| `DELETE /v2/preview/{id}/` | Editor | |
| `POST /v2/internal/preview-links/locate/` | provisioning secret | `{ token }` → the environment of a live team link |
| `POST /preview/{token}/unlock/` | public | Whether the link opens: no content, no view |

**The preview page** (`admin/src/app/preview/[token]/`, `admin/src/lib/preview-page/`): what is public is exactly
`previewPath()`; the page reads the API's public routes from the server; what a reviewer has shown is in a sealed
cookie of that link's path; the four actions take same-origin JSON; content is rendered as text with `linesOf`;
pictures only from the installation's media origins. A team link: session, then the link's environment, then the
person's role there, then two-factor entry, then the API. The reasons are in `.claude/rules/preview-links.md`.

### 6.3b After the reviews of step 3

**Security**

- *The reviewer's address.* The page read the leftmost `X-Forwarded-For` entry, which the caller writes. It now
  reads the entry `ADMIN_TRUSTED_PROXY_HOPS` from the right, and names nobody when that is unset (the API then
  counts all reviewers against the Admin UI's own address: shared, but not dodgeable). The same leftmost reading
  is still in `admin/src/lib/demo-visitor-auth.ts`, `admin/src/lib/audit/auth-events.ts` and
  `admin/src/lib/audit/audit-context.ts`: **a follow-up, not changed here.**
- *Locks.* Chosen: **per reviewer** (not "a right password opens during a lock": that would let guessing go on
  through the lock, since a wrong guess and a lock answer the same). Table `PreviewGuess`, keyed by a keyed hash
  of the reviewer's address: a conditional increment before the comparison; ten wrong in a row lock that
  reviewer for fifteen minutes. The link's own lock stays as the stop for guesses from many addresses, at a
  hundred. Where `ADMIN_TRUSTED_PROXY_HOPS` is unset every reviewer through the page is one, and one person's
  wrong passwords still make everyone wait: said in the deploy docs.
- *Codes.* Tries are counted against the reviewer who makes them; a reviewer's new code ends only their own.
  Sent: 3 per reviewer, address and link in ten minutes; 10 a day per address; 100 a day per link. What is left:
  someone who knows a listed address and has the link can use up that address's ten codes for the day (ten
  mails to the victim, who then cannot get a code until tomorrow). Bounded, not removed.
- *Password guesses across routes.* The rate limiter keeps a count per route and cannot share one, so "the same
  key" on the feedback route would not have joined the counts. What bounds guesses across opening, checking and
  responding is the reviewer's own count in the service (test: fifteen wrong guesses spread over the three
  routes give ten verdicts).
- *Content policy.* `script-src` keeps `'unsafe-inline'`: the framework's start-up scripts are inline and the
  Admin UI has no nonce. Nothing stored reaches the document as markup, so this is an accepted gap in depth.

**Screens**: as the changelog lists. Two things are defaults that await the owner (questions 21 and 24).

### 6.4 Tests (all exist)

- **API, database**: every route per role, a bare key, another tenant (404), a read key; the demo visitor's mask
  on every managing read; each access type opened rightly and wrongly (no password, wrong, right; no code, wrong,
  right, used twice; expired; deleted); the lock after ten wrong passwords; the pinned version and the newest
  draft, per locale; the 50-link limit; the address withheld from a Viewer; audit entries without tokens,
  passwords or addresses of the people on a list beyond what the audit rules allow; a trashed item.
- **Admin, unit**: every control of the dialog and its validations; the list in every state (none, live, expired,
  many); copy; delete with its confirmation; views with and without verdicts; what a Viewer and the demo visitor
  see; the proxy's key and role for every path and method (exists in `cms-proxy-051.test.ts`; extend).
- **Browser** `admin/e2e/content-previews.spec.ts`: make a link of each kind and open it in a context that is not
  signed in (with the password; with a code read from the mail catcher); the pinned version stays while the draft
  moves on; expiry shown; delete and the link stops working; a Viewer sees links without addresses; 390 px;
  keyboard only through the dialog; screens to `marketing/screenshots/083/`.
- **Where they are**: `api/tests/db/content-previews.db.test.ts`, `preview.db.test.ts`, `access-051.db.test.ts`;
  `admin/tests/unit/preview-page/` (addresses and the middleware, the sealed cookie, the API client, the actions,
  the member path, the page in every state, the forms), `admin/tests/unit/content/content-previews.test.ts` and
  `preview-links-card.test.tsx`, `cms-proxy-051.test.ts`; `admin/e2e/content-previews.spec.ts` (screens 35 to 58).
  Not in the browser test: an expired link's page (a link cannot be made already expired; the unit and database
  tests cover it).

---

## 7. Order of work

1. Step 1 (this branch, `feat/083-content-history`): built; reviews of security and of how it looks and reads
   before it is merged.
2. Step 2: questions 2 to 8 answered, then 5.4 in the API, then 5.2, then 5.5.
3. Step 3: questions 9 to 11 answered, then 6.3, then 6.2, then 6.4.
4. After each step: the guide page, `CHANGELOG.md`, `CLAUDE.md` ("Not built yet"), a rules note where a later
   agent needs one. When all three are done this file moves to `specs/implemented/` and is ticked.

## 8. Questions for Brent

Each has the conservative default that is built unless you say otherwise. Questions 2 to 8 are built that way in step 2; each is one small place to change: 2 is `publishContent` in `scheduling.service.ts` and `scheduleSentence` in `admin/src/lib/content-schedule.ts`; 3 and 4 are `isOneTime` and what the card offers; 5 is the page and its navigation entry; 6 is `cancelSchedulesOf` in the three delete paths; 7 is nothing (a line on the card); 8 is `assertNoOpenReview`.

1. **Languages in the editors.** The editors work in `en` only; histories are per language. Default: History shows
   the editor's language; a language switch in the editors is a spec of its own.
2. _(Default built in step 2, awaiting the owner.)_ **What does a scheduled publish put on the site for an item that is already live with a draft waiting?**
   Today: nothing new (the last published text again). Default proposed: **the newest saved version at that
   moment**, the same as pressing "Publish changes" then, with the dialog saying exactly that. The reviewer of the screen considers this the strongest case for pinning a version instead: a schedule made today publishes whatever is saved at its time, finished or not, and a schedule that is forgotten after a manual publish does the same. The screen now says so in the dialog, on the card and in a reminder after publishing by hand; pinning the version that was newest when the schedule was made would remove the risk, at the cost of a version column on the schedule and a rule for what an edit after scheduling means. (The alternative,
   "the version that was newest when the schedule was made", needs a version pinned on the schedule.)
3. _(Default built in step 2, awaiting the owner.)_ **Recurring schedules** (seasonal windows). Default: not in the first screen; fix and test the API first.
4. _(Default built in step 2, awaiting the owner.)_ **Embargo.** It does nothing a one-time schedule does not. Default: not offered in the screen; the API keeps
   accepting it. Remove it from the guide's table, or build real embargo behaviour?
5. _(Default built in step 2, awaiting the owner.)_ **Where the list of schedules lives**: a page under Content, or a "Scheduled" filter on the Pages, Posts and
   collection lists. Default: a page **Content → Scheduled**.
6. _(Default built in step 2, awaiting the owner.)_ **A scheduled item that is trashed.** Default: its schedule is cancelled and does not come back when the item
   is restored from the trash (the person is told when trashing).
7. _(Default built in step 2, awaiting the owner.)_ **Publishing or unpublishing by hand while a schedule is pending.** Default: the schedule stays, and the editor
   says "This is still scheduled to publish on …" with **Cancel schedule** beside it. (The alternative: a manual
   publish cancels a pending publish.)
8. _(Default built in step 2, awaiting the owner.)_ **A schedule on an item that is in review** (spec 051). Default: making one is refused while a review is open
   ("Finish the review first"), since a schedule would publish past the reviewers.
9. _(Default built in step 3, awaiting the owner. To change: `previewAddress()` in `api/src/modules/preview/preview.service.ts`.)_ **What a preview link opens.** Today: JSON on the API's address. Options: (a) a preview page served by the
   Admin UI at a public path (`/preview/<token>`), that renders the fields readably (as the History tab's View
   does), asks for the password or the emailed code, and takes the verdict and comment: works for every tenant
   with no site work, but does not look like the site; (b) the tenant's site renders it: the link goes to the
   site address from Settings → SEO plus a path the starters implement (`/preview/<token>`), which looks right
   and needs every site to add the route; (c) both: (b) when the environment has a preview address set, else (a).
   Default: **(a)** first, (c) afterwards.
10. _(Default built in step 3, awaiting the owner. To change: `SHOWN_IN_CARD` and where `<EditorPreviewLinks>` is placed in the three editors.)_ **Preview links: a sidebar card or a fourth tab.** Default: a card, with the list in a dialog when there are
    more than three.
11. _(Default built in step 3, awaiting the owner. To change: the role in that route in `preview.routes.ts`, and `cmsRequiredRole`. Team links are opened by `POST /v2/preview/open/` instead, for every member.)_ **`GET /v2/preview/{id}/content/`** (a member reads a link's content, whatever its password). Default: keep,
    Editors and above only, documented as what "Open" uses for team-only links.
13. **Autosaved drafts in the history.** Every autosave that changed something is a version (the editor saves
    three seconds after the last change), and the clean-up keeps the newest 50 per item and language. An hour of
    editing can push every earlier draft out. Options: fold consecutive drafts by one person within some minutes
    into one row on the screen (nothing changes in the data); have autosave update the current draft version in
    place while it is the same person and nobody else has saved (fewer rows, less history); or raise the default.
    Default: nothing changes until you decide; the guide now says how it works.
14. **Names of files.** Storage names uploads by an id, so History says "Picture 18f27cba (png)" beside the
    thumbnail. Showing the media library's name and alt text needs a way to ask the library for files by address
    (it is listed in pages, by date). Default: left as it is.
15. _(Default built in step 2, after review.)_ **A run that keeps failing for a passing reason** is tried 30
    times (about half an hour), then ends as failed and says so once. Say if it should be longer, or if Admins
    should be told by email.
16. _(Built in step 2, after review.)_ **"Your time" beside a schedule's zone** is shown wherever the reader's zone
    differs from the schedule's.
17. **Take-down only**, **dismissing a failure** and **cancelling from the list** were added after the review.
    Say if any should go.
18. _(Built in step 3; say if it should differ.)_ **Who opens a team link.** Anyone with a role in the link's
    environment, Viewers included (they can read the draft in the editor), and super admins; never the demo
    visitor. The view is recorded under their name.
19. _(Needs the owner.)_ **`PREVIEW_BASE_URL` in production** is set to the API's own `/preview` (as the old
    templates had it). Until it is removed from the API's settings, links there keep opening JSON.
20. _(Built in step 3; say if it should differ.)_ **Pictures on the preview page** are loaded only from the media
    address the Admin UI's server is configured with (`AZURE_STORAGE_PUBLIC_URL`, `S3_PUBLIC_URL`, `CMS_API_URL`);
    where it has none of these at run time, pictures are named and not shown. Every other host's picture is
    named, never loaded.
21. _(Built in step 3; say if it should differ.)_ **The preview page shows no tenant name, logo or colours**:
    none of that is public today. It says "Preview" and nothing about who runs it. _(After review, awaiting the
    owner:)_ once the link has let a reviewer in, the page **does** say who it is from: the display name of the
    person who made the link ("Message from Ada Lovelace"), never an email address. The name is what the Admin
    UI sends when the link is made (`from_name`); a link made through the API has none unless it sends one.
22. _(Built in step 3; say if it should differ.)_ **A reviewer stays let in for twelve hours** per link (or until
    the emailed pass ends, a day at most), in that browser.
24. _(Default built after review, awaiting the owner. To change: `formatView` and `format` in
    `preview.service.ts`.)_ **What a Viewer sees of reviewers.** Counts, times and verdicts; not the people on a
    list, who viewed or responded, or their comments. (A Viewer can read the draft, but reviewers' addresses and
    words are other people's.)
25. _(Built after review; say if it should differ.)_ **A reference on the preview page** is "A linked page" or
    "A linked item", never the item's title, slug or number: a reviewer is outside the team, and the item
    referred to may be unpublished or for members only. Showing the title where it is already public is not
    built.
23. **Not built:** a list of every link in an environment; changing or extending a link; a preview on the
    tenant's own site (question 9, option c); `workflow_stage_id`.
12. **Restore, step 1, already built this way; say if it should differ:** Restore is off while the editor has
    unsaved changes or someone else holds the edit lock; Viewers see the whole history, including drafts (they
    can already read drafts in the editor); the tick is asked only for "Restore and publish" outside Development,
    not for a draft.
