# 066 - Form Variables and Step Outputs

Item 1 of the [065 handoff](../065-handoff-workflow-security-content.md).

## Problem

`{field}` merge tags work in notification and auto-reply emails, endings and redirect URLs
(`packages/forms` `renderTemplate`, `api/src/modules/forms/merge.ts`). Everywhere else a pipeline step takes text,
the text is fixed: who a notification goes to (beyond a single `{field}` tag), who reviews, what a webhook sends
and where, what an update sets, who a response is assigned to. A step cannot use what an earlier step learned,
and a branch can only look at answers.

## What is built

One resolver, in `packages/forms` (MIT, so sites, the Admin UI's preview and the API share it), used everywhere a
pipeline step takes text. Items 7 (SEO variables) and 12 (dictionaries) reuse it.

### Variables

| Variable | Value |
|---|---|
| `{answers.<field>}` | The answer, as it is shown (choice labels, one-line names and addresses) |
| `{<field>}`, `{<field>:label}`, `{all_fields}`, `{score}`, `{form_name}`, `{hidden.<key>}` | As today. `{<field>}` is an alias of `{answers.<field>}` |
| `{submission.id}`, `{submission.created_at}`, `{submission.status}`, `{submission.score}` | The response |
| `{form.name}`, `{form.key}`, `{form.id}` | The form |
| `{steps.<step id>.output.<name>}` | A value an earlier step captured |
| `{review.<step id>.decision}`, `.comment`, `.by` | What an earlier review step decided |

There are no environment variables, settings or secrets in any namespace, and no way to reach one: a variable
name is matched against this table, never evaluated.

A bare `{word}` that is no field is left as written in prose (a subject, a body, instructions), as it always was:
`{SAVE10}` in an email is text. Everything else that does not exist is an **error at save time**: a name with a
namespace (`{answers.nope}`, `{steps.x.output.y}`), an unknown modifier, and any unknown name in a place that is
not prose (a recipient, a status, a tag, an address, a header, a JSON body).

### Escaping is chosen by where the value goes

The author never picks an escape. Each place a template can appear has a target, and the resolver's entry point
for that target is the only way to fill it:

| Target | Rule |
|---|---|
| `text` | As-is, with control characters removed (tab, CR and LF kept in multi-line text; collapsed to a space in single-line text) |
| `url` | Each value percent-encoded; the result must still be `http(s)`, else the template is used without its variables (existing rule) |
| `urlPath` | Webhook URLs: variables are allowed **after the host only**. The scheme, host and port are fixed text, checked at save time. In the path, a value that is `.` or `..`, or that changes the number of path segments, fails the step. Nothing a respondent types can change the host or the path a request goes to |
| `json` | The template is JSON whose string values may hold variables. It is parsed first and filled second, so a value is inserted as a JSON string, number or boolean, never spliced into text. A string that is exactly one variable takes the variable's own type (`"{score}"` becomes a number). A template that is not valid JSON is refused at save time |
| `header` | A value with a line break is refused (the step fails), as is a character a header cannot carry (outside Latin-1); at most 1,000 characters; control characters removed |
| `emails` | Each resolved value is split on commas and must be a valid address; invalid ones are dropped and named in a timeline event |

Captured values and review comments are untrusted data and go through the same rules as answers.

### Where variables are allowed

| Step | Fields |
|---|---|
| `notify` | `to`, `cc` (emails); `subject`, `body` (text, existing) |
| `review` | `reviewers` (emails); `instructions` (text, existing) |
| `autoreply` | `subject`, `body` (existing, unchanged) |
| `webhook` | `url` (path and query only), `headers` (header), `body` (json; when absent the standard envelope is sent, as today) |
| `update` | `status`, `disposition` (single-line text, then checked against the allowed values), `tags_add`, `tags_remove` (single-line text, 50 characters) |
| `assign` | `to` (emails, first valid address) |
| `branch`, `when` | Conditions may test `$steps.<id>.output.<name>`, `$review.<id>.decision`, `$submission.status` beside `$score`, `$hidden.*`, `$meta.*` |

**Decision (agent): webhook headers.** A step may set up to 20 headers. Names must be a token of letters, digits
and hyphens, and may not be `Host`, `Content-Length`, `Content-Type`, `Transfer-Encoding`, `Connection`, `Cookie`,
`Authorization`-adjacent hop headers, or start with `X-Loomwork-` (those are the signature and delivery headers).
`Authorization` itself is allowed, as fixed text or with variables, since that is how most receivers authenticate
a call; its value is stored with the step like the existing webhook `secret`.

### Credentials in a step

A step's signing secret, header and body values under a credential name, and credential-looking query parameters
of its address are credentials. One list of names decides (`isSecretName` in `@loomwork-cms/forms`).

- **Shown only to Admins.** The Admin UI's forms proxy replaces them with `[redacted]` in every response to people
  below Admin (reads, and the replies to saves, publishes and dry runs), and is the only proxy that serves forms.
- **Never written down.** Timeline events and dry runs hold the address with credential parameters hidden, header
  and body values under a credential name hidden, and never the signing secret.
- **Kept on save.** A placeholder that comes back from someone who could not see the value means "keep what is
  stored", so an Editor can edit and save a form. A placeholder with nothing behind it is refused.
- **A credential stays with its address.** Placeholders are honoured only while the step's address is what is
  stored (apart from the hidden values). To change where a step calls, an Admin enters its credentials again.
  Otherwise a person who cannot read a secret could have it sent to a server of their own.
- Not covered: a receiver that echoes the request's headers back in its answer could have them captured by the
  step. That needs a receiver that leaks its own credentials.

### Step outputs

A `webhook` step (and item 2's `hook` step) may declare `capture: { <name>: "<path>" }`, at most 10 names.

- The response is read up to **64 KB**; more is cut off and the capture fails with a timeline event (the step
  itself succeeded if the status was 2xx).
- The body must be JSON. **Decision (agent): paths are dotted names with optional array indexes**
  (`data.items[0].id`), at most 10 segments, each segment a plain key. No wildcards, filters or expressions: a
  path is data lookup, never evaluated. `__proto__`, `constructor` and `prototype` are refused, and only own
  properties are read.
- A captured value must be a string, number or boolean (objects and arrays are not captured), is kept to **2 KB**,
  and is stored in pipeline state under `outputs.<step id>.<name>`.
- A path that finds nothing captures nothing; the variable is then missing (below).

Review decisions are stored the same way under `reviews.<step id>`: `decision`, `comment` (2 KB), `by`.

### Missing values

- In text, a known variable with no value renders as empty, and the whitespace around it collapses (no double
  spaces, no blank line where a line held only that variable).
- In `emails`: when a `notify` step has no `to`, or its `to` holds only variables with no value (an optional field
  left empty), it goes to the form's default recipients, as before. When something was there and was not an
  address, the step fails and the timeline says what was dropped. **Decision (agent), changed after review:** the
  first version failed in both cases, which would have silenced live forms whose `to` is an optional field.
- A `review` step with no valid reviewer **waits, unassigned**: the response is `in_review` with a
  `review_unassigned` event, and anyone who may decide reviews decides it in the inbox. It never moves on by
  itself, or leaving a field empty would be a way past the review. **Decision (agent), changed after review.**
- In `json`, a missing variable is `null` when it is the whole string, and empty inside a longer string.
- In a condition, a missing variable equals nothing and is not greater or less than anything.

### Save-time validation

Saving a pipeline checks every template against what can be known at that step:

- unknown variables, and fields that are not on the form;
- `steps.<id>.output.<name>` where `<id>` is not a step, does not declare `<name>`, or **cannot have run before**
  this step. That is worked out from the existing `exits` graph: `<id>` must lie on at least one path from the
  start to this step. A step that only sometimes runs first is allowed; its variable is missing when it did not;
- `review.<id>.*` where `<id>` is not a review step that can come before this one;
- a webhook URL whose host part contains a variable; a JSON body that is not valid JSON; a header name that is not
  allowed; a capture path that is not a valid path;
- conditions that compare a number operator (`gt`, `gte`, `lt`, `lte`) with a value that is not a number.

### Dry run

The dry run's result gains `resolved`: for each step that ran, every template field with what it resolved to
(recipients kept and dropped, the URL, headers with `Authorization` masked, the JSON body). Nothing is sent.
A webhook step with `capture` takes its outputs from `sample_outputs` in the dry run request, so later steps can
be tried.

### Builder UI

Every field that accepts variables gets a variable picker listing only what is valid at that step: form fields,
the submission and form values, outputs of steps that can come before it, and decisions of reviews that can come
before it. Webhook steps gain headers, a JSON body editor (validated as you type) and captures.

## API coverage

Everything here is done through the API with a write key; the Admin UI adds nothing of its own.

| Capability | Route |
|---|---|
| Save a pipeline whose steps use variables, headers, a JSON body and captures; get each problem with its step | `POST /v2/admin/forms/`, `PATCH /v2/admin/forms/{id}/` (`settings.pipeline.steps`); `422` with `details.errors.pipeline` |
| List the variables each step may use (what the designer's picker shows) | `GET /v2/admin/forms/{id}/pipeline/variables/` |
| The same for steps that are not saved yet, and check them | `POST /v2/admin/forms/{id}/pipeline/test/` with `steps` → `errors`, `variables` |
| Try a pipeline: every resolved value per step, with sample captured values | `POST /v2/admin/forms/{id}/pipeline/test/` with `answers`, `sample_outputs`, `decision` → `resolved` |
| Run it: submit a response | `POST /v2/forms/{key}/submissions/` |
| Read what steps captured and what reviews decided | `GET /v2/admin/forms/submissions/{sid}/` (`pipeline.outputs`, `pipeline.reviews`) and its timeline (`…/events/`) |
| Decide a review whose decision later steps read | `POST /v2/admin/forms/submissions/{sid}/review/` |

The graph rules and the list of variables live in `@loomwork-cms/forms` (`variablesAt`, `variableScopeAt`), so the
API, the designer and any other client compute the same answer. `api/tests/db/forms-variables.db.test.ts` drives
each row through the API alone.

## Data model

No migration. `PipelineState` (JSON on the submission) gains `outputs` and `reviews`. Both are included wherever
pipeline state already is (exports with answers, complete backups' encrypted personal section) and nowhere else.

## Roles

Unchanged: Editors build and publish forms (so they may write templates); deleting a form is Admin. Webhook
`secret` and `Authorization` header values are write-only for people below Admin (they see that one is set).

## Events and audit

- Timeline events: `recipients_dropped` (which addresses were invalid, masked for the demo visitor),
  `capture_failed`, and `step_failed` with the reason when recipients resolve to nothing.
- No new webhook event types. The audit log already records pipeline saves; templates are configuration and are
  not copied into audit metadata.

## Out of scope

- Arithmetic or functions inside variables (the form's formula fields do that).
- Variables in a webhook's host, in `autoreply.email_field`, or in step ids and targets.
- Captures from anything but JSON.

## Independent review

A separate agent that did not write the code reviewed the diff. One critical and two high findings, all fixed
before the commit:

| Finding | Fix |
|---|---|
| **Critical.** With kept placeholders, an Editor could change a step's address and have its hidden credentials sent to their own server | A credential stays with its address (above); tested for host, port, scheme, path and query changes |
| **High.** A `review` with a variable reviewer and an empty or invalid value was recorded as failed and the pipeline went on down the approved path | An unassigned review waits |
| **High.** Credentials were readable below Admin: in the reply to a save or dry run (existing, fixed as its own commit and recorded in the handoff), in a dry run's address and body, and under header names the list did not know | Masked in everything written down; one wider list of names |
| An Editor's open-and-save damaged a webhook step: variables in the address were percent-encoded, credential-named body values and capture names were overwritten | Redaction changes only credential values, as text; body values are kept by path; captures are left alone; a save → read → save test runs the Admin UI's redaction against the API's keeping code |
| `..` as an answer removed a segment of a webhook path | Refused in the path |
| Captured outputs were lost on a queued retry and on a rerun from a later step | Carried over |
| A receiver could send characters the database refuses, failing the save after emails had gone | Captured text and review comments are cleaned before storing |
| Closing gaps was quadratic in a respondent's text | One pass by index; a timing test |
| A notify whose `to` was an empty optional field failed instead of using the form's recipients; a bare `{word}` in prose stopped a form from saving | Both restored (see "Missing values" and "Variables") |
| A header value outside Latin-1 passed the resolver and failed every delivery attempt | Refused once, with the reason |
| Smaller: unsafe integers captured as different numbers; stale outputs after a loop; a designed body with no size limit; the step name treated as a template in the review subject; lone surrogates throwing in URL encoding | All fixed |

Left as they are, knowingly:

- **Auto-replies, endings, redirects and review reminders keep the earlier renderer.** They take the form's own
  tags (`{field}`, `{all_fields}`, `{score}`), as before; pipeline variables are for pipeline steps.
- **The designer's test run is computed in the browser** with the shared resolver, and the API's dry run is the
  server's. Both use the same package; a test compares the Admin UI's variable list with the API's rules.
- **A condition that compares a number operator with text is refused on save.** It was always false at run time.
- A missing value closes the gap around it, so text with an unanswered field can differ by a space from before.

## Acceptance

- [x] Every capability is reachable through the API alone (the table under "API coverage")
- [x] One resolver in `packages/forms`, used by every pipeline step field above, with a function per target
- [x] Existing forms behave exactly as before (regression tests on the sample form packs)
- [x] Injection attempts fail in every target: JSON breaking, CRLF in headers, `javascript:` and host changes in
      URLs, header-looking values in email fields
- [x] Oversized, malformed and deeply nested webhook responses are handled within the limits
- [x] Save-time validation refuses unknown variables, steps that cannot come first, and type mismatches
- [x] Dry run shows every resolved value
- [x] The builder's picker lists only what is valid at each step
- [x] Outputs and review decisions survive pause and resume (review, delay) and a retried step
