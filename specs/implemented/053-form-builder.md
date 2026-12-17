# 053: Form builder, submissions workflow and reporting

Status: in progress (December 2026). It extends the forms API from spec 052 and must ship before the launch.

## Goal

A full form system inside Loomwork:
- editors design forms (one question at a time, like a conversational survey, or as a classic single page) with
  conditional logic;
- sites render them from the CMS;
- every submission is validated on the server, routed, worked through a workflow to a disposition, reported on
  and exported.

## Parts

| Part | Where | License |
|---|---|---|
| Form engine: definition types, conditions, visibility, validation, steps, scoring, endings | `packages/forms` (`@loomwork/forms`), with no dependencies | MIT |
| Forms back end: forms, versions, submissions, workflow, routing, reports, exports | `api/src/modules/forms` | AGPL |
| Builder, inbox and reports | Admin UI, `/content/forms` | AGPL |
| Rendering | the five starters and the website, through the engine (ASP.NET: a C# port of the evaluator) | MIT |

The engine is the single source of truth. The API validates with it, the Admin UI previews with it, and the
JavaScript sites render with it.

## Definition (`FormDefinition`, JSON)

```json
{
  "version": 1,
  "layout": "steps",
  "fields": [
    { "key": "name", "type": "short_text", "label": "Your name", "required": true },
    { "key": "email", "type": "email", "label": "Email", "required": true },
    { "key": "topic", "type": "single_choice", "label": "What is it about?", "required": true,
      "options": [{ "value": "catering", "label": "Catering", "score": 10 }, { "value": "other", "label": "Something else" }] },
    { "key": "guests", "type": "number", "label": "How many guests?", "validation": { "min": 1, "max": 500 },
      "show_if": { "all": [{ "field": "topic", "op": "eq", "value": "catering" }] } },
    { "key": "utm_source", "type": "hidden", "source": "query" }
  ],
  "steps": [
    { "id": "who", "title": "About you", "fields": ["name", "email"] },
    { "id": "what", "fields": ["topic", "guests"],
      "next": [{ "when": { "all": [{ "field": "topic", "op": "eq", "value": "other" }] }, "goto": "end-general" }] }
  ],
  "endings": [
    { "id": "end-catering", "title": "Thanks!", "message": "Our events team replies within a day.",
      "when": { "all": [{ "field": "topic", "op": "eq", "value": "catering" }] } },
    { "id": "end-general", "title": "Thanks!", "message": "We'll be in touch." }
  ]
}
```

- **Layouts:** `single` (all visible fields on one page), `steps` (one step at a time; with no `steps`, each field is
  its own step, Typeform-style).
- **Field types:**
  - text and contact: `short_text`, `long_text`, `email`, `phone`, `url`, `number`;
  - dates: `date`, `time`;
  - choices: `single_choice`, `multi_choice`, `dropdown`, `yes_no`;
  - scales: `rating` (1 to `max`, default 5), `nps` (0 to 10), `scale` (`min` to `max`, with labels);
  - other inputs: `consent` (must be true when required), `file` (media upload; images and PDF up to 10 MB), `hidden`
    (filled from the query string, `source: "query"`, or a `default`);
  - display only: `statement` (text, no value) and `heading`.
- **Field properties:** `key` (`[a-z][a-z0-9_]{0,39}`, unique), `label`, `help`, `placeholder`, `required`,
  `default`, `options` (`value`, `label`, optional `score`), `validation` (`min`, `max`, `min_length`,
  `max_length`, `pattern`, `min_choices`, `max_choices`), `show_if` (a Condition), `max` and `labels` for scales,
  and `accept` for files.
- **Condition:** `{ all: [...] }` or `{ any: [...] }`, nesting allowed, up to 4 deep. Leaves are `{ field, op, value }`.
  - ops: `eq`, `neq`, `in`, `nin`, `gt`, `gte`, `lt`, `lte`, `contains`, `not_contains`, `empty`, `not_empty`;
  - `field` may also be `$score` or `$hidden.<key>`.
- **Visibility:** a field is visible when its `show_if` passes, and is on a reachable step. Hidden fields' answers
  are dropped on submit. `required` applies only to visible fields.
- **Steps:**
  - `next` rules are tried in order, and the first match sends the visitor to `goto` (a step id or an ending id);
  - with no match, they go to the following step, and after the last step, to an ending;
  - a loop never repeats a step.
- **Scoring:** `$score` is the sum of the chosen options' `score` values, plus numeric answers that have
  `"score": "value"`.
- **Endings:** the first ending whose `when` passes, or else the last one. An ending may have a `redirect_url`
  (http(s) only).

The engine exports:
- `validateDefinition(def)`, which checks structure: unique keys, known types, conditions that reference real
  fields, goto targets that exist, and no step-to-step cycles with no exit;
- `visibleFields(def, answers)`, `evaluate(cond, ctx)`, `validateAnswers(def, answers) → { ok, errors }` and
  `cleanAnswers(def, answers)`, which drops hidden and unknown answers and coerces types;
- `nextStep(def, currentStepId, answers)`, `stepsFor(def)`, `score(def, answers)` and `endingFor(def, answers)`.

## Data

- **`Form`:** `id`, `organizationId`, `key` (unique per environment), `name`, `description`, `status`
  (`draft`, `published` or `closed`), `definition` (the draft), `settings`, `publishedVersion`,
  `responseCount`, timestamps.
- **`FormVersion`:** `formId`, `version`, `definition` and `publishedAt`. Publishing snapshots the draft, and each
  submission records the version it answered.
- **`FormSubmission`** (from spec 052) gains:
  - `formId?`, `version?`, `answers` (Json), `score?`, `hidden` (Json), `meta` (referrer, UTM, page URL, user
    agent, duration in seconds);
  - workflow: `status`, `disposition?`, `assignee?` (email), `tags` (string[]), `dueAt?`, `spam` (bool);
  - `ending?` (the id shown).
  The legacy columns (name, email, message, fields) stay for the plain contact form.
- **`FormSubmissionEvent`:** `submissionId`, `type`, `actor`, `data` and `createdAt`. The types are `created`,
  `routed`, `email_sent`, `email_failed`, `webhook_sent`, `status_changed`, `disposition_set`, `assigned`, `tagged`,
  `note` and `marked_spam`. This is the timeline and audit trail.
- **`FormStat`:** `formId`, `day`, `views`, `starts`, `submissions`. These are counters for completion rates, with
  nothing personal stored.

## Settings (`Form.settings`)

- `notify`: default notification emails (`to[]`, falling back to `settings.forms.notify_to`), on or off.
- `autoreply`: an optional confirmation email to the field named in `email_field`, with a subject and a body
  template that may use `{{field_key}}` placeholders. Values are escaped, and the body is plain text.
- `pipeline`: the processing workflow, designed visually (see "Processing pipeline" below). It replaces simple
  routing rules.
- `workflow`: `statuses` (ordered; default `new`, `in_review`, `in_progress`, `waiting`, `done`), `dispositions`
  (default `qualified`, `not_qualified`, `resolved`, `duplicate`, `spam`) and `default_assignee?`.
- `spam`:
  - `turnstile` (default true when the server has a key);
  - the honeypot is always on;
  - `min_seconds` (default 3, using a signed start token), `block_emails[]` and `block_words[]`. A match is
    marked `spam`, not rejected, so nobody learns the rule.
- `limits`: `max_responses?`, `close_at?`, `one_per_email` (bool).
- `confirmation`: endings live in the definition. `redirect_url?` overrides them.

## Processing pipeline

Every submission runs through the form's pipeline: an ordered graph of steps the editor designs in a visual flow
editor. Steps run in order unless a branch sends the submission elsewhere. Automated steps run immediately, in the
job queue when it's available. A **review** step pauses the submission until a person acts.

| Step type | Config | What it does |
|---|---|---|
| `notify` | `to[]` (addresses or `{field}` merge tags), `cc[]`, `subject`, `body` (merge tags), `when?` | Sends an email through Resend. |
| `autoreply` | `email_field`, `subject`, `body` | Sends a confirmation email to the respondent. |
| `webhook` | `url`, `secret`, `include` (`answers`, `meta`) | JSON POST signed with HMAC-SHA256 (`X-Loomwork-Signature`), retried 3 times. |
| `assign` | `to` (an email) or `round_robin[]` | Sets the assignee and records it. |
| `update` | `status?`, `disposition?`, `tags_add[]`, `tags_remove[]`, `due_in_hours?` | Changes workflow fields. |
| `branch` | `paths: [{ name, when, goto }]`, `otherwise` | Conditional routing: goes to the first matching path's step. |
| `review` | `reviewers[]` (emails), `instructions`, `due_in_hours`, `on_approve`, `on_reject`, `reminder_hours?` | Pauses the submission (status `in_review`) until a reviewer approves or rejects it in the inbox, then continues at `on_approve` or `on_reject`. Reviewers get an email with a link to the submission. |
| `delay` | `hours` | Waits, through the queue, before the next step. |
| `end` | | Stops the pipeline. |

- Steps have `id`, `name`, `type`, `config`, an optional `when` (the step is skipped when it fails), and an
  optional `next` (the default is the following step).
- Conditions can use answers, `$score`, `$hidden.*` and `$meta.*` (for example `$meta.utm_source`).
- **Execution state** lives on the submission (`pipeline`: current step, status and history). Each step adds a
  timeline event: `step_started`, `step_done`, `step_skipped`, `step_failed`, `review_requested`, `approved`,
  `rejected`.
- A failed step is recorded and retried by the queue. The pipeline continues unless the step is marked
  `required`.
- **Validation on save:** step ids are unique; `goto`, `next`, `on_approve` and `on_reject` targets exist;
  reachable cycles must pass through a review or a delay step; there are at most 50 steps.
- With no pipeline, the default is one `notify` step to the environment's `forms.notify_to`.
- `POST /v2/admin/forms/submissions/:sid/review/` takes `{ decision: "approve" | "reject", comment }` and continues
  the pipeline. `POST .../rerun/` runs it again from a chosen step.

## Builder capabilities

- **Layout:** a 12-column grid. Field `width` is full, half, third, two thirds, quarter or three quarters.
  `section` fields group and title parts of a page. Steps work as pages, with a progress bar.
- **Fields:** everything in the definition above, plus `name` (prefix, first, middle, last, suffix), `address`
  (configurable parts) and `calculation` (a safe formula over other fields, such as
  `round({guests} * 45 + {extras}, 0)`, shown read-only). `admin_only` fields hold internal notes in the inbox
  and are never rendered on sites.
- **Merge tags** (`{field}`, `{field:label}`, `{all_fields}`, `{score}`, `{form_name}`, `{hidden.key}`) work in
  notification subjects and bodies, auto-replies, ending messages and redirect URLs (URL-encoded there).
- **Prefill:** `hidden` fields from the query string, and any field's `default` from the query string when
  `prefill: true`.
- **Save and continue:** `POST /v2/forms/:key/drafts/` stores partial answers and returns a resume token, valid
  for 30 days. The site shows a resume link, and can email it with the respondent's consent.
- **Partial entries** (optional, per form): step-by-step forms save progress on each step, so editors can see
  where people drop off.
- **Import and export** of a single form (definition and settings) as JSON, plus form duplication.
- **Scheduling and limits:** open from and until, a maximum number of entries, one entry per email, and a
  custom closed message.
- **Entry tools:** print view, star, mark read or unread, notes with an @mention email, a timeline, and
  resending notifications.

## API

**Public contract** (fixed; the clients and starters rely on it):

```jsonc
// GET /v2/forms/:key/  -> 200 (404 NOT_FOUND when there is no published, open form)
{ "data": { "key": "contact", "name": "Contact", "definition": { /* FormDefinition, admin_only fields removed */ },
  "settings": { "turnstile": true, "closed": false, "closed_message": null, "save_and_continue": false },
  "started_token": "<signed, issued now; send back on submit for the minimum-time check>" } }

// POST /v2/forms/:key/submissions/  body:
{ "answers": { "name": "Ada" }, "hidden": { "utm_source": "ads" }, "page_url": "https://…", "started_token": "…",
  "turnstile_token": "…", "website": "", "resume_token": "optional" }
// -> 202 { "data": { "received": true, "ending": { "id": "…", "title": "…", "message": "…", "redirect_url": null } } }
// -> 422 { "code": "VALIDATION_ERROR", "details": { "errors": { "<field_key>": ["message"] } } }
// -> 403 TURNSTILE_FAILED, 409 FORM_CLOSED, 429 RATE_LIMITED
// Legacy (spec 052): a body with "email" and "message" and no "answers", for a key with no published form.

// POST /v2/forms/:key/events/  { "type": "view" | "start" }  -> 202
```

**Public** (read key):
- `GET /v2/forms/:key/` returns the published definition and the public settings (layout, Turnstile on or off,
  closed or open). It never includes routing, emails or webhook secrets.
- `POST /v2/forms/:key/events/` takes `{ type: "view" | "start" }`. It increments counters and is rate-limited.
- `POST /v2/forms/:key/submissions/` takes `{ answers, hidden?, page_url?, started_token?, turnstile_token?,
  website? }`.
  - The server checks Turnstile, the honeypot, the rate limit, the limits and spam, then validates `answers` with
    the engine against the published version (`422` lists field errors) and cleans them.
  - Then it stores the submission, records `created`, runs routing and notifications (in the queue when
    available), and fires the `form.submission.created` webhook.
  - Response: `202 { data: { received: true, ending: { id, title, message, redirect_url } } }`.
  - **Legacy:** for a form key that has no published Form, the spec 052 body (`name`, `email`, `message`, `fields`)
    is still accepted.

**Admin** (write key):
- forms CRUD: `GET`/`POST /v2/admin/forms/`, `GET`/`PATCH`/`DELETE /v2/admin/forms/:id/`;
- `POST .../publish/`, `POST .../close/`, `GET .../versions/`, `POST .../duplicate/`;
- `GET /v2/admin/forms/templates/` and `POST /v2/admin/forms/from-template/`;
- submissions: `GET /v2/admin/forms/:id/submissions/` (filters: status, disposition, assignee, tag, spam, q,
  from, to; sort; pages);
- `GET`/`PATCH /v2/admin/forms/submissions/:sid/` (status, disposition, assignee, tags, due_at, spam);
- `POST .../notes/` and `GET .../events/`;
- bulk: `PATCH /v2/admin/forms/:id/submissions/` with `{ ids, set }`;
- `GET /v2/admin/forms/:id/report/?from&to` returns totals by status and disposition, daily submissions, views,
  starts, completion rate, and a summary for each field (choice counts, numeric average, median and
  distribution, NPS score, a sample of recent text answers);
- `GET /v2/admin/forms/:id/export.csv` and `export.json` (same filters; the CSV escapes formula injection).

Webhook events: `form.submission.created`, `form.submission.updated`.

Every change is an event with the actor (the API key, or the Admin user's email through `X-Loomwork-Actor`
from the Admin UI proxy).

**Transfer:** forms (definition, settings and published version) are part of export, backup and restore (spec
050). Submissions are not, because they are personal data.

## Templates

Built in:
- Contact
- Quote request
- Catering or event inquiry
- Event registration
- Newsletter sign-up
- NPS survey
- Customer feedback
- Job application (with file upload)
- Support request (routing by topic)

The sample sets include forms, such as Harbor Table's catering inquiry and Northlight's project brief, so the
demos show the builder.

## Admin UI (`/content/forms`)

- **Forms list:** status, number of responses, last response, and creating from a template.
- **Builder:** a three-pane designer.
  - **Left:** a field palette, grouped as basic, choice, contact, advanced and layout, searchable, plus saved
    field presets.
  - **Center:** a drag-and-drop canvas (`@dnd-kit`) on a 12-column grid, with drag to reorder, drag between steps,
    drag to resize width, duplicate and delete. A step rail lets you add, reorder and rename steps, and an
    endings rail does the same for endings.
  - **Right:** a property inspector with tabs: General (label, help, placeholder, required, width), Options (bulk
    paste, scores), Validation, Logic (a visual condition builder: "Show this field when … all / any …") and
    Advanced (key, default, prefill, admin-only).
  - **Toolbar:** undo and redo, desktop and mobile preview, live preview in both layouts using the engine, publish,
    version history with a field-level diff, and an import or export of the form as JSON.
  - **Keyboard:** add a field, move it up or down, duplicate, and delete all have shortcuts, and every
    drag-and-drop action has a keyboard alternative.
- **Pipeline designer:** a visual flow (a vertical flowchart with branch lanes).
  - Add steps from a palette, drag to reorder, and click a step to configure it in a side panel with the same
    condition builder and merge-tag picker.
  - Branches draw as labelled lanes, and review steps show their approve and reject exits.
  - Validation errors (missing targets, cycles) appear on the canvas.
  - A test run sends a sample entry through the pipeline as a dry run, with no email or webhook sent, and shows
    the path it took.
- **Settings tabs:** workflow (statuses, dispositions), spam, limits and scheduling, confirmation and integrations
  (webhooks).
- **Inbox:**
  - filters and search; a table and a detail view with the answers, the timeline, notes, status, disposition,
    assignee, tags and due date;
  - bulk actions, mark as spam, and export.
- **Reports:** KPI tiles, submissions over time, a completion funnel (views, starts, submissions) and a chart for
  each field. The charts are small SVG components, with no new dependency.

## Sites

Each starter's `/contact` page renders the CMS form `contact` with the engine. Form fields render as accessible,
native controls:
- labels, error text linked with `aria-describedby`, and focus moving to the first error;
- in step layout, a progress indicator, Back and Next, and Enter to continue.

The Turnstile widget goes on the last step. The site's server route proxies submissions, so keys stay on the
server, and it sends view and start events. Demo sites add other forms where they fit (catering inquiry and so
on), always under the demo notice.

## Tests

- **Engine:** every operator, nesting, visibility, required only when visible, step jumps, cycles, scoring,
  endings, cleaning and coercion, and definition validation errors.
- **API:** CRUD, publish and versions, public definition redaction, server validation, legacy body, spam rules,
  limits, routing actions (email, webhook signed and retried, assign, status, tag, due), events and timeline,
  report numbers, CSV escaping, bulk updates, transfer round trip.
- **Admin UI:** the builder adds, reorders and edits fields, the logic editor, preview, inbox actions, and report
  rendering.
- **Starters:** step navigation, conditional fields, error mapping and the submit proxy.
