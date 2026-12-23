---
title: Forms
nav: Forms
description: Build forms in the Admin UI, process responses with a pipeline, work them in the inbox, and render and submit forms from any starter or through the API.
updated: 2026-12-23
---

Loomwork has a form builder. Editors build a form in the Admin UI and publish it. Your site renders the published
definition and posts answers to the API. Each response is stored, checked for spam, and run through the form's
**pipeline** (email, auto-reply, assignment, review, webhooks), then worked in the **inbox**.

| You want to | Go to |
|---|---|
| Build, publish or close a form | [Build a form](#build-a-form) |
| Send email, assign, review or call a webhook for each response | [The pipeline](#the-pipeline) |
| Read, sort and answer responses | [The inbox](#the-inbox) |
| See numbers or download responses | [Reports and exports](#reports-and-exports) |
| Put a form on your site | [Render a form on your site](#render-a-form-on-your-site) |
| Submit without a starter | [Submit through the API](#submit-through-the-api) |

## Build a form

Open **Content → Forms**. Start from a blank form or a template (contact, quote request, event inquiry, event
registration, newsletter, NPS survey, customer feedback, job application, support request), or import a form
exported from another environment. Each form has a **key** (lowercase letters, digits and hyphens, up to 40
characters) that your site uses to find it, and five tabs: **Build**, **Pipeline**, **Entries**, **Reports** and
**Settings**.

### Field types

There are 21 input types and three display types:

| Kind | Types |
|---|---|
| Text | `short_text`, `long_text`, `email`, `phone`, `url`, `number`, `date`, `time` |
| Choices | `single_choice`, `multi_choice`, `dropdown`, `yes_no` |
| Scales | `rating`, `nps`, `scale` |
| Compound | `name` (prefix, first, middle, last, suffix), `address` (line 1 and 2, city, region, postal code, country) |
| Other | `consent`, `file`, `calculation`, `hidden` |
| Display | `heading`, `statement`, `section` |

Every field has a `key` (a lowercase letter, then letters, digits or underscores, up to 40 characters), a label, help
text, a placeholder, `required`, a default and a width (full, half, third, two thirds, quarter, three quarters).
Validation covers minimum and maximum values and lengths, a pattern, and the number of choices. `hidden` fields can
be filled from the page's query string (`source: "query"`), for UTM values. Mark a field **admin only** to keep it out
of the public form; editors fill it in the inbox.

### Logic, steps, calculations and endings

- **Show and hide.** Any field can have a `show_if` condition: `all` or `any` of rules such as
  `{ "field": "topic", "op": "eq", "value": "catering" }`. Operators: `eq`, `neq`, `in`, `nin`, `gt`, `gte`, `lt`,
  `lte`, `contains`, `not_contains`, `empty`, `not_empty`. Rules can also test `$score` and `$hidden.<key>`. Fields
  hidden by a condition are not validated and their answers are not stored.
- **Steps.** A form is one page (`layout: "single"`) or several steps (`layout: "steps"`). A step can jump ahead to
  another step or straight to an ending when a condition passes. Jumps only go forward.
- **Calculations.** A `calculation` field shows a formula over other fields, such as `round({guests} * {per_person}, 0)`:
  numbers, `+ - * /`, parentheses, and `min`, `max`, `round`, `abs`, `ceil` and `floor`. Empty answers count as 0.
- **Scoring.** Choice options can carry a `score`; number fields can add their value. The total is `$score`, usable in
  conditions, the pipeline and the inbox.
- **Endings.** A form can have up to 20 endings, each with a title, content, a button, a plain-text message, what
  happens after sending (the ending in place, a page of the site, or another address) and a condition. The respondent sees the ending a jump chose, else the first ending whose
  condition passes, else the first ending without a condition.

Ending titles, content, messages and emails can use merge tags: `{field}`, `{field:label}`, `{all_fields}`,
`{score}`, `{form_name}` and `{hidden.key}`.

#### What an ending shows

An ending is shown in place of the form, or at the top of a page of the site: the title, then the content, then the
button.

- **Content** (`body`) is rich text of at most 10,000 characters. It may hold only `p`, `br`, `strong`, `b`, `em`,
  `i`, `u`, `a` (with `href`), `ul`, `ol`, `li`, `h3`, `h4` and `blockquote`. A link goes to an `http(s)://`,
  `mailto:` or `tel:` address, or to a path that starts with one `/`. Anything else (another tag, any other
  attribute, a comment, a tag that is not closed) is refused with `422` when the form is saved; the message names
  the ending and the tag or attribute. Nothing is dropped silently.
- **Merge tags in the content** are filled in HTML-escaped, so an answer can never add markup. A merge tag inside a
  link's address is refused: the form's owner writes where a link goes, not the respondent.
- **Button** (`button`) has a `label` (1 to 60 characters of plain text) and a `url`: an `http(s)` URL or a path
  that starts with one `/`, at most 2,000 characters. Merge tags in the `url` are URL-encoded, and are only
  allowed in the path or the query: one in the scheme or the host is refused.
- **Plain-text message** (`message`) is shown where rich content cannot be: in emails, and on sites that have not
  been updated. A site that knows the content shows it instead of the message.
- **Page** (`page`) sends the respondent to a page of the site, where the ending is shown at the top, once: a reload
  or a shared link shows the page without it, and nothing of the form is ever put in the address. `page` names the
  page as a reference field in content does, `/v2/pages/<page type>/<slug>/` (`*` for a single page), so it travels in
  packages, backups and Copy and sync. A page that is missing or not published does not stop a save or a publish: it
  is listed in the form's `validation.warnings`, and the ending is shown in place until the page is live. An ending
  cannot have both `page` and `redirect_url`.
- **Redirect URL** (`redirect_url`) wins: with one, the respondent leaves for that address and sees no title,
  content or button. A redirect address with a merge tag in its host follows what the visitor sends, so keep merge
  tags to the path and the query there too.

The builder's ending editor leads with **After sending** ("Show this ending here", "Go to a page of this site" with
a page picker, "Go to another address"), and has a small rich-text editor for the content, the button's label and
address, and a preview of the ending with sample values that says where the respondent lands. `@loomwork-cms/forms` exports the same rule the API applies,
`endingBodyProblems(html)` and `sanitizeEndingBody(html)`, for sites and scripts.

Limits per form: 200 fields, 50 steps, 20 endings, 200 options per field, conditions nested 4 deep.

### Publish and close

The builder edits a draft. **Publish** validates the definition and the pipeline and makes a new version; sites only
ever see the published version. Publishing an unchanged draft makes no new version. **Close** stops new responses
(the site shows the closed message); publish again to reopen. Under **Settings** you can also close a form
automatically: `max_responses`, `open_at`, `close_at` and `one_per_email`.

A minimal definition, as the API and `@loomwork-cms/forms` accept it:

```json
{
  "version": 1,
  "layout": "steps",
  "fields": [
    { "key": "name", "type": "short_text", "label": "Your name", "required": true },
    { "key": "email", "type": "email", "label": "Email", "required": true },
    { "key": "topic", "type": "single_choice", "label": "Topic", "required": true,
      "options": [{ "value": "catering", "label": "Catering", "score": 10 }, { "value": "other", "label": "Other" }] },
    { "key": "guests", "type": "number", "label": "Guests", "validation": { "min": 1, "max": 500 },
      "show_if": { "all": [{ "field": "topic", "op": "eq", "value": "catering" }] } },
    { "key": "utm_source", "type": "hidden", "source": "query" }
  ],
  "steps": [{ "id": "who", "fields": ["name", "email"] }, { "id": "what", "fields": ["topic", "guests"] }],
  "endings": [
    { "id": "end-catering", "title": "Thanks!", "message": "We'll send a quote for {guests} guests.",
      "when": { "all": [{ "field": "topic", "op": "eq", "value": "catering" }] } },
    { "id": "end-general", "title": "Thanks, {name}", "message": "We will reply within two working days.",
      "body": "<p>We will reply to <strong>{email}</strong> within two working days.</p>",
      "button": { "label": "See our work", "url": "/work" } }
  ]
}
```

## The pipeline

The **Pipeline** tab is a designer for what happens to each response. Steps run in order; each can have a `when`
condition and a `next` step.

| Step | What it does |
|---|---|
| `notify` | Email people (`to`, `cc`). Replies go to the respondent's email answer. |
| `autoreply` | Email the respondent a confirmation, using an email field of the form |
| `assign` | Assign the response to a person, or round-robin across several |
| `update` | Set the status or disposition, add or remove tags, set a due date |
| `branch` | Go to a different step depending on conditions, with an `otherwise` |
| `review` | Wait for reviewers to decide (with reminders), then continue on the path of the outcome: approve, reject, one of the step's own, or back to the respondent for changes. See [Reviews](#reviews) |
| `delay` | Wait a number of hours |
| `webhook` | POST the response to a URL, signed with the step's secret (see [Pipeline webhook steps](/docs/webhooks/#pipeline-webhook-steps)) |
| `hook` | Ask an HTTP gate or a code hook about the response, and give its answer (`allow`, `message` and captured values) to later steps (see [Hooks in a form pipeline](/docs/hooks/#hooks-in-a-form-pipeline)) |
| `end` | Stop |

A form without a designed pipeline gets a default one: a notify step to the form's recipients (or the environment's
default), and an auto-reply when it is turned on in **Settings**. **Test** runs the pipeline against sample answers
without sending anything.

With Valkey available the pipeline runs on the job worker's `forms` queue; without it, inside the API. A failed step
is recorded on the response's timeline, fires `form.pipeline.step_failed`, and is retried up to three times by the
queue; the pipeline goes on unless the step is marked **required**. From a response you can **re-run** the pipeline
(from a chosen step) or **resend** its notifications.

### Variables

Anywhere a step takes text, it can take a variable. The designer's **Tags** button lists what is valid at that step;
`GET /v2/admin/forms/{id}/pipeline/variables/` returns the same list for every step, for API clients and agents.

| Variable | Value |
|---|---|
| `{answers.<field>}` or `{<field>}` | An answer, as it is shown (choice labels, one-line names and addresses) |
| `{<field>:label}`, `{all_fields}`, `{score}`, `{form_name}`, `{hidden.<key>}` | The field's label, every answer, the score, the form's name, a hidden value |
| `{submission.id}`, `{submission.created_at}`, `{submission.status}` | The response |
| `{form.name}`, `{form.key}`, `{form.id}` | The form |
| `{steps.<step id>.output.<name>}` | A value an earlier webhook step captured from its response |
| `{review.<step id>.decision}`, `.comment`, `.by` | What an earlier review step decided, and who |

There are no variables for settings, keys or the server's environment.

| Step | Fields that take variables |
|---|---|
| `notify` | `to`, `cc`, `subject`, `body` |
| `review` | `reviewers`, `instructions` |
| `assign` | `to` |
| `update` | `status`, `disposition`, `tags_add`, `tags_remove` |
| `webhook` | `url` (after the host), `headers`, `body` |
| `hook` | `body` |
| `branch`, `when` | Conditions can test `$steps.<id>.output.<name>`, `$review.<id>.decision` and `$submission.status` |

**You never choose an escape.** A value is made safe for the place it lands in:

- **Text** (subjects, bodies, tags): control characters are removed. A variable with no value leaves no gap.
- **Addresses**: each variable gives one address at most. Anything that is not an address (a name, a list, text
  with a line break) is dropped and named on the response's timeline (`recipients_dropped`), and a notify step
  left with nobody fails. A variable that simply has no value (an optional field left empty) is not a failure:
  the notification goes to the form's default recipients. A review step left with no reviewer waits, marked as
  unassigned, until someone decides it in the inbox; it is never skipped.
- **Webhook URL**: values are percent-encoded, and variables are allowed only after the host. A value that is `.`
  or `..` in the path fails the step. Nothing a respondent types can change the host or the path of a request.
- **Webhook headers**: a value with a line break, or with characters a header cannot carry (outside Latin-1), is
  refused and the step fails. Up to 20 headers; names that
  Loomwork sets (`Content-Type`, `X-Loomwork-*`, `Host` and the like) cannot be used.
- **Webhook body**: JSON, filled value by value, never by joining text. A string that is only a variable keeps the
  variable's type: `"{guests}"` is sent as the number `40`, and as `null` when there is no answer.

Saving a form checks every variable: a field that does not exist, a step that cannot have run before this one, a
variable in a webhook's host or a body that is not JSON are errors, and the save is refused with the step and the
reason. In a subject, a body or instructions, a bare `{word}` that is no field is left as written, so text such as
`{SAVE10}` stays text.

### Step outputs

A webhook step can keep values from the receiver's JSON answer for later steps:

```json
{
  "id": "crm", "type": "webhook",
  "config": {
    "url": "https://crm.example.com/leads",
    "headers": { "Authorization": "Bearer …" },
    "body": { "name": "{name}", "email": "{email}", "guests": "{guests}" },
    "capture": { "lead_id": "data.id", "owner": "data.owner.email" }
  }
}
```

A later step then uses `{steps.crm.output.lead_id}`, sends mail to `{steps.crm.output.owner}`, or branches on
`$steps.crm.output.lead_id`.

- A path is names separated by dots, with `[0]` for a list item: `data.items[0].id`. It is a lookup, not code.
- Up to 10 values per step. A value must be text, a number or yes/no, and is kept to 2 KB.
- At most 64 KB of the response is read. A larger or non-JSON response captures nothing; the step still succeeds
  and the timeline says why (`capture_failed`).
- What a receiver answers is untrusted. A captured value is escaped exactly like an answer wherever it is used,
  and is never read again for variables.

**Test** shows what every field of every step resolves to with your sample answers, and lets you type sample
captured values so later steps can be tried. Nothing is sent.

**Credentials in a step** (a webhook's signing secret, an `Authorization` header, a key in the address or the
body) are shown only to Admins, and are never on the timeline or in a test run. Other people see that one is set;
when they save, it is kept as it is. A credential stays with its address: to change where a step calls, an Admin
enters its credentials again.

## Reviews

A `review` step pauses the pipeline until people decide.

```json
{ "id": "legal", "type": "review", "name": "Legal sign-off",
  "config": {
    "reviewers": ["{manager}", "legal@example.com"],
    "mode": "all",
    "outcomes": [{ "id": "escalate", "label": "Escalate to the board", "goto": "board", "comment": "required" }],
    "request_changes": { "max_rounds": 3, "after_limit": "declined" },
    "on_approve": "contract", "on_reject": "declined" } }
```

**Outcomes.** Approve and Reject always exist and go to `on_approve` and `on_reject`. `outcomes` adds up to six of your own: an `id`, a `label`, where it leads (`goto`), whether it takes a `comment` (`none`, `optional`, `required`) and a `style`. Later steps read what was decided as `{review.<step>.decision}` (`approve`, `reject` or your own id), and a `branch` can route on `$review.<step>.decision`.

**More than one approval.** `mode` is `any` (the default: the first decision ends the step), `all` (everyone must approve; one rejection ends it) or `{ "quorum": n }` (`n` approvals end it; it ends as rejected once `n` can no longer be reached). Each reviewer decides once, and every decision is on the response's timeline. An outcome of your own, or a request for changes, ends the step at once in every mode. For reviews one after another, use consecutive review steps.

**Request changes.** With `request_changes`, a reviewer can send the response back: the respondent is emailed the reviewer's comment and a link that reopens the form with their answers. When they send the form again, the answers of the **same response** are replaced, and it goes back to the same review step for a new round. After `max_rounds` (3 by default), asking again takes the response to `after_limit` (the reject path unless you name one). It needs the respondent's email address and a form on a page of the environment's site address.

### Who can decide

A person can decide a review when they are **one of the step's reviewers** and hold the **Editor role or above in that environment**. Both are checked on the server.

- Admins and Owners who were not asked cannot decide. They can change the pipeline.
- A review that nobody was asked to do (every reviewer came from a field that was left empty) can be decided by any Editor.
- A super admin can decide, and the decision says so.
- A write key on its own can decide through the API, and the decision is recorded as the key.
- A decision by someone who was not asked (a super admin, the write key) is an **override**, not a vote: it ends the step with that outcome whatever the `mode`, and is recorded as an override.

An Editor who was not asked has no other way to the same end. Two things that take a response past a review without a decision need the **Admin role or above** (`403 ADMIN_REQUIRED` otherwise):

- running the pipeline again while a review waits, or from part way through a pipeline that has a review step;
- changing the steps of a pipeline that has, or had, a review step.

An Editor can still change everything else about such a form, and run a decided response again from the top, where it meets the review again.

A round is decided by the settings the step had when the round started. Changing the `mode`, the outcomes or where they lead while a response waits applies from the next round.

A reviewer taken from an answer (`{manager}`) is chosen by the respondent. A respondent who is an Editor in the environment could name themselves: use fixed addresses where that matters.

When a pipeline is saved in the Admin UI, the designer warns about reviewers who are not members with the Editor role. When a review starts and **nobody who was asked can decide**, the step is held, the timeline says so, and the environment's Admins and Owners are emailed.

### Email action links

Each reviewer gets their own email with one link per outcome. **Opening a link decides nothing**: mail scanners open links. It opens the response with that outcome preselected and asks for a confirmation (and a comment, where the outcome takes one).

- Signed out: sign in, then the same confirmation.
- Signed in as someone the link was not for: a notice that says who it was for (masked) and offers to switch account. Nothing is decided.
- The review is already decided: the response is shown with who decided what, and nothing to confirm.
- The link has expired (`link_expires_days`, 7 by default) or is not valid: the page says so and confirms nothing from it. A reviewer who may decide can still choose an outcome on the page.

A link carries what the reviewer meant to choose. It gives nobody the right to decide: the same rules above apply to whoever confirms.

### Through the API

```bash
# What a response offers now: the outcomes, who was asked, who has decided
curl "$LOOMWORK_API_URL/v2/admin/forms/submissions/$ID/" -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN"   # → data.review

# Decide
curl -X POST "$LOOMWORK_API_URL/v2/admin/forms/submissions/$ID/review/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "decision": "escalate", "comment": "Above my limit" }'
```

`409 ALREADY_DECIDED` means someone else got there first (the answer says who). `403 NOT_A_REVIEWER` means the person is not one of the step's reviewers. `409 CHANGES_NOT_SENT` means a request for changes could not be emailed: nothing was decided, and the review still waits. `409 BUSY` means the response is being processed (another decision, a reminder); send the request again. `POST …/review/link/` with `{ decision, token }` checks an email link without deciding.

### The respondent's link for changes

The link in a request for changes is only ever the answer to that request.

- It replaces the answers of the response that waits for it, once. The form sent twice is one resubmission.
- When the response no longer waits for changes (decided, run again, marked as spam), the form answers `409 CHANGES_NOT_WAITING` and nothing changes. An expired link answers `410 LINK_EXPIRED`.
- Saving along the way (save and continue) keeps the answers in the draft. The response changes when the form is sent, and the link does not last longer for being used.
- A form that has closed since still takes the answer it asked for.
- If the respondent never sends it, the response goes back to the reviewers when the link runs out (a new round), so it does not wait for ever.

## The inbox

The **Entries** tab lists responses, newest first.

- **Status:** each form has its own statuses (default `new`, `in_review`, `in_progress`, `waiting`, `done`; up to 20).
- **Disposition:** the outcome (default `qualified`, `not_qualified`, `resolved`, `duplicate`, `spam`; up to 30).
- **Assignee, tags, due date, starred and read.** A default assignee can be set per form.
- **Notes:** internal notes on a response; `@email` mentions send that person an email.
- **Timeline:** every pipeline step, email, webhook, change and note, with who did it.
- **Filters and search:** status, disposition, assignee, tag, spam, partial, starred, read, dates, and a text search
  over answers, email and name. Sort by created, updated, score or due date.
- **Bulk changes:** select up to 500 responses and set the status, disposition, assignee, tags or spam flag.
- **Spam:** responses caught by the spam rules are kept out of the list (filter on spam to see them) and can be
  marked not spam.
- **Print:** a print view of one response.

Changes fire `form.submission.updated` and the more specific events (`status_changed`, `disposition_set`,
`assigned`, `note_added`, `approved`, `rejected`).

## Reports and exports

The **Reports** tab shows views, starts, submissions and the completion rate for the last 7, 30, 90 or 365 days or
all time, a daily chart, the funnel, totals by status and disposition, and a summary for each field (choice counts,
averages, NPS). Views and starts come from the site calling the events endpoint (the starters do).

**Export** downloads CSV or JSON of the current filters, up to 10,000 responses. CSV columns: `id`, `created_at`,
`status`, `disposition`, `assignee`, `tags`, `score`, `spam`, one column per input field (headed by its label), the
hidden values and `page_url`. Cells a spreadsheet would run as a formula are prefixed with a single quote.

## Render a form on your site

Every starter renders published forms with the shared engine, [`@loomwork-cms/forms`](https://github.com/sirforce/loomwork/tree/main/packages/forms)
(MIT, no dependencies): the definition types, validation, conditions, steps, calculations, scoring, endings and merge
tags. The engine is the same code the API validates with, so the browser and the server always agree. Each starter
has its own markup on top, a server route that forwards submissions with the server-held key, and a fallback that
works without JavaScript.

| Starter | Component | Server route |
|---|---|---|
| Next.js | `src/components/CmsForm.tsx`: `<CmsForm form={await loadForm(formsClient(), 'quote')} />` | `src/app/api/forms/[key]/route.ts` (`/api/forms/<key>`) |
| Astro | `src/components/CmsForm.astro` and `FormPanel.astro` | `src/pages/api/forms/[key].ts` (`/api/forms/<key>`) |
| Nuxt | `app/components/LoomworkForm.vue` | `server/api/forms/[key]/submit.post.ts` (`/api/forms/<key>/submit`) |
| SvelteKit | `src/lib/components/LoomworkForm.svelte` | `src/routes/api/forms/[key]/submit/+server.ts` (`/api/forms/<key>/submit`) |
| ASP.NET Core | `Pages/Form.cshtml` (`/forms/{key}`), rendered on the server one step at a time | The page itself, through `client.Forms` |

The ASP.NET Core starter carries a C# port of the engine in `Loomwork.Starter.Forms` (`FormEngine`, `FormRenderer`,
`FormSubmitter`). Next.js and Astro also serve any published form at `/forms/<key>/`. Pages that use the `form_embed`
section (field `form_key`) show a form inside a page.

The server routes refuse posts from other sites (`403 CROSS_SITE`), forward the visitor's IP address and browser, and
send the Turnstile token along.

### File fields on a site

A `file` field takes one file: PNG, JPEG, GIF, WebP or PDF, up to 10 MB, narrowed by the field's `accept`. The
starters upload it through a route of the site, so the browser never talks to the CMS API and never sees the read
key. One setting on the site says what a file field does:

| `LOOMWORK_FORM_FILES` | A file field shows | Sent to the API |
|---|---|---|
| `upload` (the default) | A file input; the chosen file is uploaded | The upload as the field's answer |
| `demo` | A file input and "Demonstration only: the file you choose is not uploaded or kept." | Nothing for the field |
| `off` | The note "File uploads are not available on this site." | Nothing for the field |

- `LOOMWORK_DEMO_FILES=true` still means `demo`, whatever `LOOMWORK_FORM_FILES` says.
- A demo site (`LOOMWORK_DEMO=true`) defaults to `off`: a public demonstration takes no files unless its owner sets
  `LOOMWORK_FORM_FILES=upload`.
- In `demo` and `off`, a required `file` field cannot be sent. Keep file fields optional on forms such a site shows.

With `upload`, choosing a file uploads it at once: the field shows the file's name and size, progress, and "Remove",
and Send waits while a file travels. A file over 10 MB or of a type the field does not accept is refused in the
browser first; the API's own check is the one that counts. Without JavaScript the form posts as multipart: the site
uploads the file, then submits, and a step that fails validation keeps the file. Multi-step forms, saved drafts and a
response a reviewer sent back keep an uploaded file as they keep other answers. The file's address is an answer, not
a link on the page.

#### The upload, from your own code

`POST /v2/forms/{key}/files/?field={field key}` takes one file as `multipart/form-data` (part name `file`), with a
read key, so call it from your site's server. The content is checked, not the name or the declared type. A visitor
can upload 20 files in 10 minutes (the visitor is the address your server forwards, as for submissions), and a form
takes 80 in 10 minutes from one key. It answers `201` with `{ id, name, size, type, url }`; submit that object as the
field's answer.

```ts
const upload = await loomwork.forms.uploadFile('job-application', 'resume', file, { visitorIp, visitorUserAgent });
await loomwork.forms.submit('job-application', { answers: { ...answers, resume: upload }, started_token }, { visitorIp, visitorUserAgent });
```

```csharp
var upload = await loomwork.Forms.UploadFileAsync("job-application", "resume", stream, fileName, new FormVisitor(visitorIp, userAgent));
```

`uploadFile` takes a `Blob` or `File` (and `{ filename }` to name it) and runs wherever `fetch`, `FormData` and
`Blob` are: Node 18 or later, edge runtimes. Errors are `LoomworkError` as for the other calls: `422` with
`details.errors.file` (too large, wrong type, empty) or `details.errors.field` (not a file field of the form), `429`
when the limit is reached, `413` from a proxy that refuses the size.

A submission accepts a file answer only when it is an upload of that form and the file is in storage; anything else,
plain text included, answers `422` "Please upload the file again" at the field. When storage cannot be reached the
answer is `503 STORAGE_UNAVAILABLE` and nothing is stored: send the same answers again.

Files are stored in the environment's storage under an unguessable address, outside the media library. Files that
come from the public deserve a virus scan before anyone opens them.

#### What happens to a file

Every upload is recorded when it is stored. From then on:

- **In the Admin UI** a response's file is downloaded through the API, never from the storage address:
  `GET /v2/admin/forms/{form id}/submissions/{submission id}/files/{field key}/` with a write key (any role of the
  environment; refused for the read-only demo visitor, whose personal data is masked). It is always a download
  (`Content-Disposition: attachment`), with `X-Content-Type-Options: nosniff`, a sandbox policy,
  `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-site`.
  Notification emails, merge tags and exports name the file and do not give its address. The answer in the API still
  holds `url`: sites submit it back, and the API checks it.
- **A file nothing uses is removed.** A file is in use while a response or a saved draft of its form has it as an
  answer. One that is not (never sent, replaced before sending, left by a draft that expired) is removed
  `FORM_UPLOAD_GRACE_HOURS` after it was uploaded (24 by default, at least 1).
- **Deleting removes files at once.** Deleting a form removes its files; so does retention when it deletes responses
  and drafts.
- **Files can expire before their response.** With `form_uploads_days` in the environment's
  [retention](#retention), the files of older responses are removed and the responses stay. The answer keeps the
  file's name, type and size and gains `expired: true`; it has no `url` any more, and the download answers
  `404 FILE_EXPIRED`.
- **A file that is gone is said to be gone.** When storage no longer has a response's file (a restored backup holds
  the answers, not the files), the answer gains `missing: true`, and the download answers `404 FILE_MISSING`.

A daily job in the worker, `form-upload-sweep` (04:40 UTC; `FORM_UPLOAD_SWEEP_SCHEDULE` takes another cron pattern),
does the removing. It also compares the records with what storage holds under the environment's `form-uploads/`
folder: a file with no record that a response or draft uses gets a record, one that nothing uses is removed after the
grace time (this is how files from before uploads were recorded are cleaned up), and a record whose file is gone is
removed. It removes at most 500 things per environment in a run, the file first and its record second, so a run
that is interrupted is finished by the next one. Removed files cannot be recovered.

To run it for one environment when you choose, and to see first what it would do:

```bash
curl -X POST "https://cms.example.com/v2/admin/forms/uploads/reconcile/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" \
  -d '{ "dry_run": true }'
```

`dry_run` is true unless you send `false`. The answer is counts and bytes: `unused_deleted`, `expired`,
`objects_without_record_deleted`, `objects_without_record_adopted`, `records_without_object_removed` (each
`{ count, bytes }`), `answers_marked_missing`, `failed`, and `stopped_early` when the run reached its limit (`limit`,
500 by default, at most 5000). It needs the Owner role, or the write key on its own, and is recorded in the audit log
with the counts. `GET /v2/admin/forms/uploads/policy/` answers what is in force (`grace_hours`,
`form_uploads_days`, `form_submissions_days`, `sweep_schedule`); a form's settings in the Admin UI show the same.

The storage address of a form upload is still a public address of your media host, unguessable but not private.
Storage keeps the file as a download and tells caches not to keep it; it cannot send `nosniff` or a sandbox policy
by itself. Add those where your media host is served: see
[Security](/docs/security/#files-from-forms-on-the-media-host).

### Handling files yourself

The alternative, for a site that does not want files stored in Loomwork: set `LOOMWORK_FORM_FILES=off` and take the
file in a route of your own.

**Handle the file in your site and pass it on.** Your site's server receives the file, checks it, sends it where it
should go (an email, your own storage) and never stores it in Loomwork. The other answers still go to the Loomwork
form. Because a `file` field only takes a real upload, leave the form's `file` field optional and unanswered, and
record the file's name in a short text field.

The example below is a route for the Next.js starter. It receives the post as `multipart/form-data`, checks the size
and the first bytes of the file, submits the other answers through the starter's own `handleSubmit`, and then sends
the file as an email attachment through [Resend](https://resend.com). It expects a page of your own that posts to
it: a form with `enctype="multipart/form-data"`, a file input named `resume`, and inputs named after the form's field
keys. With `LOOMWORK_FORM_FILES=off` the starter's form component does not post files, so this route reads plain text
answers only; a choice list with several values needs the same reading as `form-native.ts`. The Loomwork form needs a short text field with the key
`resume_name`.

```ts
// src/app/api/forms/[key]/with-file/route.ts
import { formsClient } from '@/lib/cms';
import { forwardHeaders, handleSubmit } from '@/lib/loomwork/forms';
import { isSameOrigin } from '@/lib/loomwork/form-native';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 5 * 1024 * 1024;
/** The name of the file input in your markup. */
const FILE_INPUT = 'resume';
/** A short text field of the Loomwork form that records the file's name. */
const NAME_FIELD = 'resume_name';
/** Parts of the post that are not answers. */
const NOT_ANSWERS = new Set([FILE_INPUT, 'website', 'cf-turnstile-response']);

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** The type a file really is, from its first bytes. The name and the browser's type are not trusted. */
function sniff(b: Uint8Array): { type: string; ext: string } | null {
  const starts = (sig: number[]) => sig.every((v, i) => b[i] === v);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return { type: 'application/pdf', ext: 'pdf' };
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: 'image/png', ext: 'png' };
  if (starts([0xff, 0xd8, 0xff])) return { type: 'image/jpeg', ext: 'jpg' };
  return null;
}

/** A file name that is safe in an email and as text: letters, digits, dot, dash and underscore, and our own extension. */
function safeName(name: string, ext: string): string {
  const stem = name.replace(/\.[^.]*$/, '').replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(0, 80);
  return `${stem || 'file'}.${ext}`;
}

export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const get = (k: string) => req.headers.get(k);
  if (!isSameOrigin(get)) return json(403, { ok: false, message: 'Cross-site form posts are not accepted.' });
  const { RESEND_API_KEY, FORM_FILES_FROM, FORM_FILES_TO } = process.env;
  if (!RESEND_API_KEY || !FORM_FILES_FROM || !FORM_FILES_TO) return json(503, { ok: false, message: 'This form is not set up to take files.' });

  // A declared size is only a first check: also limit the body size in front of the site (proxy or host).
  if (Number(get('content-length') ?? 0) > MAX_BYTES + 100_000) return json(413, { ok: false, message: 'Files can be up to 5 MB.' });
  const form = await req.formData().catch(() => null);
  if (!form) return json(400, { ok: false, message: 'The form could not be read.' });

  // 1. The file: size, then what it really is.
  const file = form.get(FILE_INPUT);
  if (!(file instanceof File) || file.size === 0) return json(422, { ok: false, errors: { [FILE_INPUT]: 'Please choose a file.' } });
  if (file.size > MAX_BYTES) return json(413, { ok: false, errors: { [FILE_INPUT]: 'Files can be up to 5 MB.' } });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) return json(422, { ok: false, errors: { [FILE_INPUT]: 'Please send a PDF, PNG or JPEG file.' } });
  const filename = safeName(file.name, kind.ext);

  // 2. The other answers go to Loomwork through the site's usual submit path, so validation, the honeypot,
  //    Turnstile and the rate limit all apply before any email is sent. The file's name goes in a text field.
  const answers: Record<string, unknown> = { [NAME_FIELD]: filename };
  for (const [k, v] of form) if (typeof v === 'string' && !NOT_ANSWERS.has(k) && k !== NAME_FIELD) answers[k] = v.slice(0, 20_000);
  const website = String(form.get('website') ?? '');
  const key = (await params).key;
  const result = await handleSubmit(formsClient(forwardHeaders(get)), key, {
    answers,
    page_url: get('referer') ?? undefined,
    turnstile_token: String(form.get('cf-turnstile-response') ?? ''),
    website,
  });
  // A filled honeypot is accepted and dropped by the API: answer the same, and send nothing.
  if (result.status !== 200 || website) return json(result.status, result.body);

  // 3. The file goes out by email and is kept nowhere on this server.
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FORM_FILES_FROM,
      to: [FORM_FILES_TO],
      subject: `A file from the "${key}" form`,
      text: `A visitor sent ${filename} (${kind.type}, ${bytes.length} bytes) with the "${key}" form. Their answers are in the Loomwork inbox.`,
      attachments: [{ filename, content: Buffer.from(bytes).toString('base64') }],
    }),
  }).catch(() => null);
  if (!sent?.ok) {
    // The status only: never the file, the answers or the key.
    console.error(`Form file email failed: ${sent?.status ?? 'no response'}`);
    return json(502, { ok: false, message: 'Your answers were received, but the file could not be passed on. Please send it by email.' });
  }
  return json(200, result.body);
}
```

Set `RESEND_API_KEY`, `FORM_FILES_FROM` (a sender on a domain verified in Resend) and `FORM_FILES_TO` on the site's
server. The Resend request follows their
[send email reference](https://resend.com/docs/api-reference/emails/send-email) and
[attachments guide](https://resend.com/docs/dashboard/emails/attachments) as read on 23 December 2026 (the pages carry
no API version): `POST https://api.resend.com/emails`, a bearer key, and `attachments` as a list of
`{ filename, content }` with the content Base64 encoded. An email can be up to 40 MB after encoding.

In the other starters the same steps go in the form's submit route: `src/pages/api/forms/[key].ts` in Astro and
`src/routes/api/forms/[key]/submit/+server.ts` in SvelteKit (both read `request.formData()`),
`server/api/forms/[key]/submit.post.ts` in Nuxt (`readMultipartFormData(event)`, then `submitForm`), and
`OnPostAsync` in `Pages/Form.cshtml.cs` in ASP.NET Core (`Request.Form.Files`, then `FormSubmitter.SubmitAsync`).

This is an example to copy, not shipped code. No starter contains or runs it, and neither do the loomwork.link
sites. On a site with `LOOMWORK_DEMO_FILES=true` a chosen file is discarded in the browser.

## Submit through the API

All public form routes take a **read key**. Call them from your site's server, never from the browser with a key in
it.

| Method and path | Purpose |
|---|---|
| `GET /v2/forms/{key}/` | The published form: `{ key, name, definition, settings, started_token }`. Admin-only fields are left out. A closed form returns `settings.closed: true`. |
| `POST /v2/forms/{key}/submissions/` | Submit answers |
| `POST /v2/forms/{key}/events/` | Count a `view` or `start` for the funnel; returns `202` |
| `POST /v2/forms/{key}/drafts/`, `GET /v2/forms/{key}/drafts/{token}/` | Save and continue later, when the form allows it |
| `POST /v2/forms/{key}/files/?field={key}` | Upload one file (PNG, JPEG, GIF, WebP or PDF up to 10 MB) for a `file` field |

```bash
curl -X POST "$LOOMWORK_API_URL/v2/forms/contact/submissions/" \
  -H "Authorization: Bearer $LOOMWORK_READ_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Forwarded-For: 203.0.113.5" \
  -d '{ "answers": { "name": "Ada", "email": "ada@example.com", "message": "Hello" },
        "page_url": "https://www.example.com/contact/", "started_token": "…" }'
```

The body has `answers` (by field key), and optionally `hidden`, `page_url`, `started_token` (from the GET, used to
spot bots that submit instantly), `turnstile_token`, `website` (the honeypot: leave it empty) and `resume_token`. A
success is `202`:

```json
{ "data": { "received": true, "ending": {
  "id": "end-general", "title": "Thanks, Ada", "message": "We will reply within two working days.",
  "redirect_url": null,
  "body_html": "<p>We will reply to <strong>ada@example.com</strong> within two working days.</p>",
  "button": { "label": "See our work", "url": "/work" },
  "page": { "path": "/thank-you", "title": "Thank you" }
} } }
```

`body_html` is the ending's content with the merge tags filled in (values HTML-escaped) and the allowlist applied
once more; it is `null` when the ending has no content. `button` is `null` when the ending has none. Show the title,
then `body_html` when there is one (otherwise `message`), then the button, unless `redirect_url` is set. Pass
`body_html` through your site's own HTML sanitizer before putting it on the page, like any rich text from the CMS;
`title`, `message` and the button's `label` are plain text. `page` is set when the ending goes to a page of the site: `path` is the page's address as the site's SEO settings
give it (the page type's URL pattern, in the site's default language), always a path that starts with one `/`, and
`title` is the page's title (empty for a members-only page). Go to `path` and show the ending there once; follow it
only when it starts with one `/` and not with `//` or `/\` (`isEndingPagePath` in `@loomwork-cms/forms`). `page` is
`null` when the ending names none, when the page is not there or not published, when its address cannot be worked
out, or when `redirect_url` is set: show the ending in place then. A slug that was renamed is followed through the
site's redirects. An ending answered for a submission that was not stored
(the honeypot was filled in, or the email had already answered) has the same properties.

| Status | Code | Meaning |
|---|---|---|
| `422` | `VALIDATION_ERROR` | `details.errors` maps field keys to messages |
| `403` | `TURNSTILE_FAILED` | The Turnstile check failed |
| `409` | `FORM_CLOSED` | Closed, not open yet, full, or this email has already answered (`one_per_email`) |
| `404` | | No published form with that key |
| `429` | `RATE_LIMITED` | Too many submissions from this visitor |

With the clients:

```ts
const form = await loomwork.forms.getOrNull('contact');
const receipt = await loomwork.forms.submit(
  'contact',
  { answers, page_url: pageUrl, started_token: form?.started_token },
  { visitorIp, visitorUserAgent },
);
await loomwork.forms.event('contact', 'view');
```

```csharp
var form = await loomwork.Forms.GetOrNullAsync("contact");
var receipt = await loomwork.Forms.SubmitAsync("contact", submission, new FormVisitor(visitorIp, userAgent));
```

`forms.submit()` returns the `ending` to show. Validate in the browser with `@loomwork-cms/forms` for instant feedback,
but treat the API's `422` as the final word.

## Spam protection and limits

- **Turnstile.** Set `TURNSTILE_SECRET_KEY` on the API and `TURNSTILE_SITE_KEY` on your site. Every form then needs a
  valid token, unless its **Settings** turn Turnstile off. The API passes the visitor's IP address to the check.
- **Honeypot.** A filled-in `website` field gets a normal `202` and is thrown away.
- **Spam rules** (per form): blocked email addresses or `@domains`, blocked words, and a minimum time to fill the form
  (default 3 seconds, from the signed `started_token`). A response caught by a rule is stored as spam: no pipeline, no
  webhooks, and the respondent sees the normal ending.
- **Rate limits** per visitor over 10 minutes: 5 submissions, 120 events, 30 drafts and 20 uploads.
- **Visitor address.** For requests with an API key the API takes the left-most valid address in `X-Forwarded-For`
  as the visitor, and `X-Loomwork-Visitor-User-Agent` as the browser. Forward both from your server route, or every
  visitor shares your server's limit. The IP address is used for the checks and never stored.
- **Body size.** Up to 200 answers and 200,000 characters of JSON.

## Email notifications

Form email goes through [Resend](https://resend.com) from the API. Set on the API and worker:

| Variable | Purpose |
|---|---|
| `RESEND_API_KEY` | Resend API key |
| `FORMS_FROM` | Sender address, on a domain verified in Resend |
| `FORMS_NOTIFY_TO` | Optional: who gets notifications when neither the form nor the environment names anyone |
| `ADMIN_PUBLIC_URL` | The Admin UI's public URL, for links in review and mention emails. They open the response at `/open/<environment id>/content/forms/<form id>/entries/<response id>`, which selects the environment for the signed-in member first |
| `ADMIN_INTERNAL_URL` | Optional: where the API reaches the Admin UI to ask which reviewers can decide (default `ADMIN_PUBLIC_URL`). The question is signed with `PROVISIONING_SECRET` |
| `FORMS_TOKEN_SECRET` | Signs form tokens and review links (default `JWT_SECRET`) |
| `RESEND_API_URL` | Optional: another service that speaks the Resend API (a relay, or a mail catcher in a test stack) |

Notify steps email your team; auto-reply steps email the respondent; review steps email reviewers and send reminders;
note mentions email the person mentioned; save-and-continue emails a resume link when the respondent asks for one.
Without `RESEND_API_KEY` and `FORMS_FROM`, responses are still stored and the email steps fail with
`form.pipeline.step_failed`.

## Webhook events

Subscribe a webhook under **Settings → Webhooks** to any of:

| Event | When |
|---|---|
| `form.submission.created` | A response was received (never for spam) |
| `form.submission.updated` | An editor changed a response, or a review was decided |
| `form.submission.status_changed`, `form.submission.disposition_set`, `form.submission.assigned` | That field changed, by an editor or a pipeline step |
| `form.submission.review_requested`, `form.submission.approved`, `form.submission.rejected` | A review step started, or ended approved or rejected |
| `form.submission.decided` | A review step ended, with any outcome; `change` is `{ field: "decision", to: "<outcome id>" }` |
| `form.submission.changes_requested` | A reviewer sent the response back to its respondent |
| `form.submission.note_added` | Someone added a note |
| `form.pipeline.step_failed` | A pipeline step failed |
| `form.published`, `form.closed` | A form was published or closed |
| `form.all` | All of the above |

Answers are personal data and are left out unless the webhook has `include_answers: true`. The envelope, examples and
signature checks are in [Webhooks: form events](/docs/webhooks/#form-events).

## Admin API

The admin routes are under `/v2/admin/forms/` and need a **write key**, even to read, because responses are personal
data. The main ones:

| Method and path | Purpose |
|---|---|
| `GET /`, `POST /` | List (`status`, `q`) and create forms |
| `GET /templates/`, `POST /from-template/`, `POST /import/` | Templates and imports |
| `GET`, `PATCH`, `DELETE /{id}/` | One form (deleting also deletes its responses) |
| `POST /{id}/publish/`, `POST /{id}/close/` | Publish or close |
| `GET /{id}/versions/`, `POST /{id}/duplicate/`, `GET /{id}/export-form/` | Versions, copies and a portable export |
| `POST /{id}/pipeline/test/` | Dry-run the pipeline (saved, or `steps`): the path, what every field resolved to, problems, and the variables each step may use |
| `GET /{id}/pipeline/variables/` | The variables each step of the saved pipeline may use |
| `GET /{id}/submissions/`, `PATCH /{id}/submissions/` | List responses; bulk changes (`{ ids, set }`) |
| `GET /{id}/report/`, `GET /{id}/export.csv`, `GET /{id}/export.json` | Reports and exports |
| `GET`, `PATCH /submissions/{sid}/` | One response |
| `POST /submissions/{sid}/notes/`, `GET /submissions/{sid}/events/` | Notes and the timeline |
| `POST /submissions/{sid}/review/`, `/review/link/`, `/rerun/`, `/resend/` | Review decisions (see [Reviews](#reviews)), checking an email link, re-runs and resends |

The [API reference](/docs/api-reference/) has every route and field.

## Who can do what

In the Admin UI, **Viewers** can read forms, responses and reports and export them; **Editors** can build, publish
and close forms and work responses; **Admins and Owners** can also delete forms. A review is decided by its named reviewers only (who must be Editors or above), not by role alone: see [Who can decide](#who-can-decide). Responses are personal data: give
Viewer access in an environment with real responses only to people who should see them. See
[Team and roles](/docs/team-roles/).

## Backups and retention

Form definitions and settings (draft and published versions) are part of exports, backups and restores. **Responses
are not in a package export or an ordinary backup**: they stay in the environment that received them. A backup made
at the `personal` level holds them, encrypted, without their uploaded files; see [Backups](/docs/backups/). Restoring
with replace removes only forms that have no responses.

### Retention

Responses are kept until someone deletes them. An installation can prune them per environment: the API's daily
`retention-prune` job deletes responses older than the environment's `form_submissions_days` (1 to 3650; unset keeps
everything), with their timelines, drafts and uploaded files. The setting is managed by the installation through the
internal `PUT /v2/internal/organizations/{id}/retention` route; there is no Admin UI screen for it yet. Pruned
responses cannot be recovered.

The same setting has `form_uploads_days`: the files of responses older than that are removed, while the responses
stay and say that the file expired (see [What happens to a file](#what-happens-to-a-file)). Set both to keep
responses for a long time and their files for a short one. A restore never shortens either.
