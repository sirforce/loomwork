---
paths:
  - "api/src/modules/scheduling/**"
  - "api/src/jobs/scheduling/**"
  - "admin/src/lib/content-schedule.ts"
  - "admin/src/components/content/schedule-card.tsx"
  - "admin/src/components/content/scheduled-list.tsx"
  - "admin/src/components/content/editor-schedule.tsx"
---

# Content scheduling (spec 083, step 2)

Design, decisions and what is still open: `specs/implemented/083-content-history-scheduling-previews.md`, section 5. Public
description: `website/src/content/docs/workflow-scheduling.md`, "Scheduling".

- **A run does what Publish does at that moment** (`publishContent` → `publishById`, as the system): the newest
  saved version of every language goes live, through the content services. Never write `status` on the item's row
  from the scheduler. This is the default for the spec's question 2 (awaiting the owner); `scheduleSentence` in
  `admin/src/lib/content-schedule.ts` says the same thing to the person, and the two change together.
- **A run claims its schedule** (`runClaimed`): one conditional write sets `claimedAt` on a row that is due and that
  no run has. Of two workers one gets it; while it is claimed, replacing or cancelling answers 409
  `SCHEDULE_RUNNING`. The publish happens outside any transaction (hooks may take long); the new state is written
  afterwards with `where: { id, claimedAt }` and lets go of the claim. A claim older than `CLAIM_MS` (the worker
  died) is taken over: the publish then finds nothing to do and the schedule is finished. Do not go back to a
  transaction held across the publish.
- **Every due schedule is reached each minute** (`processPendingSchedules`: all due ids by cursor, then in turn by
  environment). Whatever is selected as due must stop being due after its run: a recurring schedule with nothing to
  do gets its `nextExecutionAt` moved on (next window, at the latest tomorrow). Never add a "due" condition that a
  run can leave true for ever.
- **Reasons that last** (`lastingFailure`): the item is gone, a hook said no, the content does not fit its type, a
  review is open. The schedule becomes `FAILED` with `failure: { reason, message, at, step, published_locales? }`
  (names and what a hook said, never content), audited once. **Reasons that may pass** (the database, a hook that
  did not answer: `HookRefusedError` with `details.unavailable`): `attempts` counts them, and after `MAX_ATTEMPTS`
  the schedule fails as `kept_failing`. Do not treat an unavailable hook as a refusal.
- A publish by id writes each language in turn. When it stops after some went live, `setStatus` (`content/by-id.ts`)
  emits the event for those and `publishedBefore(error)` names them; the scheduler keeps them on the failure.
- `settleFailures` (each run): a failed publish whose item was published since becomes `CANCELLED`. `DELETE` on a
  failed schedule dismisses it the same way. Both keep the count of "could not run" honest.
- The worker has no routes: `jobs/listeners.ts` registers what the API registers through them (presence). A new
  listener that a worker's writes must reach goes there.
- What a package says about time (`transfer/complete.ts`, `sync/sync.service.ts`) is checked with `scheduling/zones.ts`
  like the routes' input, and a restored schedule that is overdue becomes `FAILED` (`arrived_late`), never a run.
- After a publish the scheduler calls `announceSaved` per language; `publishById`/`unpublishById` emit the content
  event and run the hooks. Do not add a second event.
- `cancel.ts` has no imports but the database and the audit writer: the content services call `cancelSchedulesOf`
  when an item goes to the trash, and must not depend on the scheduler (which depends on them).
- One schedule per item (unique on type, id, organization). `replaced` in the POST answer is true when one was
  waiting. Only `PENDING`, `ACTIVE`, `INACTIVE` (`WAITING`) can be cancelled; a `FAILED` one is dismissed.
- `created_by` names a person: the three routes that return it have maskers in `api/src/shared/privacy/plugin.ts`
  (`maskCreatedBy`). Packages (backups, sync) carry schedules without it.
- Inputs: moments with `Z` or an offset; `timezone` is a place name that `Intl.DateTimeFormat` accepts, or `UTC`
  (`isValidTimeZone` in `zones.ts`: never `Intl.supportedValuesOf`, which lists one name per zone and lacks
  `Asia/Kolkata`, `Europe/Kyiv` and others); a minute's grace for a time just past; ten years ahead at most;
  `unpublish_at` alone only for an item that is on the site (it waits as `ACTIVE`). The Admin UI checks the same
  in `checkTimes` before it sends.
- **Clock arithmetic is `zonedToInstant` / `wallOf`**, with `Intl` only (no date library). A time the clocks skip
  is the moment an hour on (`missing`); one they show twice is the first (`twice`). Tests cover both directions, zones
  ahead of and behind UTC, half-hour zones and the date line: keep them when touching it.
- The Admin proxy reads `content/{type}/{id}/schedule` and `schedules` with the write key (`cmsNeedsWriteKey`);
  `GET` is Viewer, `POST` and `DELETE` Editor, and the API checks Editor again (`actorWith`).
- Admin UI: what a schedule will publish is said in one place (`publishDoes` / `publishWords`) and shown in the
  dialog, on the card and in the reminder after a manual publish; every scheduled time is shown with `whenZone`
  (its zone beside it). An editor shares its schedule through `useEditorSchedule` (card, mark, button, reminder).
- The Schedule card is **outside** the editors' `ReadOnly` fieldsets on purpose: scheduling is not an edit of the
  content, and a disabled fieldset would switch its buttons off without a reason.
- **Recurring and embargo are API-only and known to be faulty** (windows in server time, overnight windows refused,
  no take-down without `window_end`, `frequency` unread; embargo hides nothing). The screen shows them read-only. Fix
  and test them before offering them.
