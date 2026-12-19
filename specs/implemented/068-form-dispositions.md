# 068: Form dispositions: email action links, outcomes and approval chains

Status: in progress. Item 3 of [065](065-handoff-workflow-security-content.md).

## Problem

A form pipeline's `review` step has two exits, approve and reject. It emails every reviewer one shared link to
the entry, and **anyone with Editor access can decide**, whether or not they were asked. There is no way to send
a response back to the person who wrote it, no way to ask for more than one approval, and deciding means opening
the Admin UI and finding the entry.

## What a review step can now say

```json
{ "id": "legal", "type": "review", "name": "Legal sign-off",
  "config": {
    "reviewers": ["{manager}", "legal@example.com"],
    "mode": "all",
    "outcomes": [{ "id": "escalate", "label": "Escalate to the board", "goto": "board", "comment": "required", "style": "neutral" }],
    "request_changes": { "max_rounds": 3, "after_limit": "declined" },
    "link_expires_days": 7,
    "on_approve": "contract", "on_reject": "declined" } }
```

Everything new is optional. A step saved before this spec behaves as it did, except for who may decide (below).

### Outcomes

- **Approve** and **Reject** always exist, with ids `approve` and `reject`, and go to `on_approve` and
  `on_reject` (default: the following step).
- **Custom outcomes** (`outcomes`, at most 6): `id` (a letter, then letters, digits or `_`, at most 40; not
  `approve`, `reject` or `request_changes`), `label` (at most 60 characters), `goto` (a step id; default the
  following step), `comment` (`none`, `optional` or `required`; default `optional`) and `style` (`primary`,
  `neutral` or `danger`; default `neutral`).
- **Request changes** (`request_changes`, an object, present to switch it on): sends the response back to the
  respondent. A comment is always required, because it is what the respondent is told.
- Approve takes an optional comment; Reject takes an optional comment unless `reject_comment` is `required`.
- A decision is recorded with its outcome id: `{review.<step>.decision}` (spec 066) is `approve`, `reject` or
  the custom id, and `$review.<step>.decision` routes on it.

### Approval chains: `mode`

- `any` (default): the first decision ends the step.
- `all`: every reviewer must approve. One rejection ends the step at its reject path.
- `{ "quorum": n }`: `n` approvals end the step at its approve path. It ends at its reject path as soon as `n`
  approvals can no longer be reached.
- A reviewer decides once per round. **Every individual decision is recorded** on the timeline and in the state.
- A custom outcome or Request changes ends the step at once in every mode. **Decision (agent):** they are exits
  ("escalate", "send back"), not votes, and one person choosing one is enough.
- A sequential chain is consecutive review steps, as today.
- Only the reviewers of the round count, each once. A decision by someone who was not asked (a super admin, the
  write key) is an **override**: it ends the step with that outcome in every mode and is recorded as one
  (`override: true`). **Decision (agent):** a vote that nobody asked for would let one key fill a quorum.
- `quorum` larger than the number of reviewers who can decide: when the Admin UI can be asked, the step is held
  and the environment's Admins are told (see "Reviewers who cannot decide"). When it cannot, the quorum is at
  most the number of reviewers who were asked.
- **A round is decided by the settings it started with** (kept in the round): changing the step's mode,
  outcomes or targets while a response waits does not change that round.

### Request changes

1. A reviewer chooses Request changes and writes what is needed.
2. The respondent is emailed the comment and a link that reopens the form with their answers
   (`<the page the form was sent from>?resume=<token>`): the save-and-continue resume mechanism, with a draft
   that belongs to the response. The link works for `link_expires_days`.
3. The pipeline waits (`waiting: "changes"`). The reviewers' action links for that round stop working.
4. When the respondent sends the form again, the answers of the **same response** are replaced (validated like
   any response, hooks included), the timeline says so, and the pipeline goes back to the same review step: a
   new round, new emails, new links.
5. `max_rounds` (default 3, at most 10) is how many times a step may send a response back. After that, Request
   changes takes the response to `after_limit` (default: the reject path) instead of emailing anyone.

It needs the respondent's email (an `email` field answered) and the page the response came from, inside the
environment's site address. Without either, Request changes is not offered for that response and the API says
why. When the email cannot be sent, the decision is refused (409 `CHANGES_NOT_SENT`) and nothing is recorded as
decided.

The link is only ever the answer to that request:

- It never creates a response and never replaces one that is not waiting for it: after the review has moved on
  (decided, run again, marked as spam) it answers 409 `CHANGES_NOT_WAITING`; expired, 410 `LINK_EXPIRED`.
- Saving along the way (save and continue, partial entries) keeps the answers in the draft; the response
  changes when the form is sent, and the link does not last longer for being used.
- It is used once: the form sent twice at once is one resubmission.
- A form that has closed or reached its limit since still takes the answer it asked for, and "one response per
  email" does not apply to it. The response takes the version of the form it was checked against.
- If it never comes back, the response returns to the review step when the link runs out (`changes_expired` on
  the timeline, a new round for the reviewers). Until then an Admin can run the pipeline again.
- After the link has run out and been cleared away, a form sent with it is an ordinary new response.

## Who may decide

**Decision (per the handoff): a named reviewer, with the role.** To decide, a person must be:

1. one of the step's reviewers for this round, by email (case-insensitive, otherwise exact), **and**
2. Editor or above in that environment.

Both are checked on the server, twice: the Admin UI's proxy checks the role before it calls, and the API checks
the signed identity (spec 051: email, role and environment) against the reviewers stored with the round.

- **Super admins** may decide and are recorded as such (`super_admin: true` on the decision).
- **Admins and Owners who are not reviewers may not decide.** They can change the pipeline or cancel the review;
  deciding in someone's name is not theirs.
- **Editors have no other way to the same end.** Two things that take a response past a review without a
  decision need the Admin role or above (or the write key on its own), 403 `ADMIN_REQUIRED` otherwise:
  running the pipeline again while a review waits or from part way through a pipeline that has a review step,
  and changing the steps of a pipeline that has (or had) a review step. An Editor can still change everything
  else about such a form, and run a decided response again from the top. **Decision (agent):** without this an
  Editor could name themselves reviewer or start the pipeline after the review; the handoff's rule is "named
  reviewer and role".
- **A review with no reviewer** (every address came from a variable that had no value; spec 066) can be decided
  by any Editor or above, as before. Otherwise it would wait for ever.
- **A write key on its own** (no person named) may decide, and is recorded as the key. **Decision (agent):** a
  write key is the environment's Admin by spec 051 and the API-first rule needs deciding to be possible with a
  key. It is the one way round the reviewer list, it needs the environment's write key, and the decision says
  it was a key. Listed under the open questions.
- A person named with a signature that does not verify is refused (spec 051), never downgraded to "the key".

## Email action links

Each reviewer gets **their own email**, with one button per outcome:

```
<Admin UI>/open/<environment id>/content/forms/<form id>/entries/<submission id>?decide=<outcome id>&t=<token>
```

- The token is `v1.<expiry>.<HMAC-SHA256>` over the purpose (`review-link`), the submission id, the step, the
  round's run id, the reviewer's email (lower case), the outcome and the expiry, with the forms token secret
  (`FORMS_TOKEN_SECRET`, else `JWT_SECRET`). **It carries intent, never authority**: with a perfect token and no
  right to decide, nothing can be decided; with the right to decide and no token, the entry page still works.
- **GET never changes anything.** Mail scanners and link previews open links. The link opens the entry with the
  outcome preselected and a confirmation, with a comment box when the outcome takes one. Only the confirming
  POST decides, through the Admin UI's proxy (same-origin, signed in).
- Signed out: sign in, then back to the same confirmation.
- Signed in as someone the link was not for: a page that says who it was for (masked: `m•••@example.com`) and
  offers **Switch account**. Nothing is decided.
- Another environment active: `/open/` selects the link's environment after checking access, as today. It keeps
  `decide` and `t` and nothing else from the query string.
- The step is already decided or the round is over: the entry is shown with who decided what and when, and no
  action. The token is expired or does not verify: the page says so and confirms nothing from the link; a
  person who may decide can still choose an outcome on the page itself.
- The page removes `decide` and `t` from the address bar once it has read them.

## Reviewers who cannot decide

The API does not know who is a member (people live in the Admin UI). Two places close the gap:

- **When a pipeline is saved in the Admin UI**, the designer asks the Admin UI which of a step's fixed
  addresses are members with Editor or above in the environment, and warns about the others. It is a warning:
  the person may be invited later.
- **When a review starts**, the API asks the Admin UI the same question for the resolved reviewers
  (`POST <Admin UI>/api/internal/reviewers/`, signed with `PROVISIONING_SECRET` and a timestamp; the address is
  `ADMIN_INTERNAL_URL`, else `ADMIN_PUBLIC_URL` or `ADMIN_URL`). If **nobody** who was asked can decide (or a
  quorum cannot be met), the step is held, the timeline says so (`review_held`), and the environment's Admins
  and Owners are emailed (at most one such email per form and hour; every hold is on the timeline). The Admin
  UI signs its answer, bound to the question; an answer without that signature counts as no answer. If the
  Admin UI cannot be asked, the review goes ahead and the timeline records that the reviewers were not checked.
- A reviewer address taken from an answer (`{manager}`) is chosen by the respondent. A respondent who is an
  Editor in the environment can name themselves; use fixed addresses where that matters.
- **Decision (agent):** this is the first call from the API to the Admin UI. It is one signed, read-only
  question, it fails open (a review that proceeds unchecked is today's behaviour), and it is what makes "hold
  the step and tell the Admins" possible without giving the API a copy of the member list.

## Concurrency

There is one writer at a time for a response's pipeline state. A decision, a reminder, a retried step, a rerun,
a resumed delay and a resubmission each take a lease on the response first (two columns of the row, taken with
one conditional update; `api/src/modules/forms/lock.ts`) and read the state again once they hold it. It is not
a database lock: nothing holds a connection while a pipeline runs, it works across the API and the worker, and
a process that dies leaves a lease that runs out after ten minutes.

Two reviewers deciding at once in `any` mode give exactly one outcome; the second is told who decided and when
(409 `ALREADY_DECIDED`). A double submit of the same decision is the same case. A request that finds the
response busy for more than fifteen seconds gets 409 `BUSY` and can be sent again; reminders and the sweep
simply come back later. A delayed job continues a response only where it still waits at that delay.

## Hooks, events, variables

- `forms:review:before_decide` (gate, and a transform that may change the comment) and
  `forms:review:after_decide` run for every individual decision. `input.decision` is the outcome id. Hook
  contract version 1 is unchanged: `decision` was already a string.
- Webhook event `form.submission.decided`, when a step ends (the limit of Request changes included), with the
  outcome as the change (`change: { field: "decision", to }`) and who decided as the actor. `form.submission.approved` and `form.submission.rejected` are still sent for those two
  outcomes. New: `form.submission.changes_requested`.
- `{review.<step>.decision|comment|by}` as in spec 066: the outcome id, the comment and the address of the
  decision that ended the step.

## API coverage

Everything here is done through the API with a write key; the Admin UI adds the email-link page and the
membership answers, which only it can give.

| Capability | Route |
|---|---|
| Save a review step with a mode, custom outcomes and request changes; get each problem with its step | `POST`, `PATCH /v2/admin/forms/…` (`settings.pipeline.steps`) |
| See what can be decided on a response now: the outcomes, who was asked, who has decided, the round | `GET /v2/admin/forms/submissions/{id}/` (`review`) |
| Decide | `POST /v2/admin/forms/submissions/{id}/review/` `{ decision, comment?, token? }` |
| Check an email link without deciding: valid, expired, for someone else, already decided | `POST /v2/admin/forms/submissions/{id}/review/link/` `{ decision, token }` |
| Send a response back, and receive it again | Deciding `request_changes`; the respondent's resubmission through `POST /v2/forms/{key}/submissions/` with the resume token |
| Try a pipeline with outcomes | `POST /v2/admin/forms/{id}/pipeline/test/` (`decisions` by step) |
| Read every decision | The response's timeline; `GET /v2/admin/audit/?action=forms` |

Not through the API, on purpose: whether an address belongs to a member who can decide. The API asks the Admin
UI.

## Independent review

A separate agent that did not write the code read the whole change (19 December). Its verdict was "not ready":
direct deciding, the token and the signed identity were sound, and two high findings sat around them. All
findings and what was done:

| # | Severity | Finding | Outcome |
|---|---|---|---|
| 1 | High | The respondent's link for changes could overwrite a submitted response outside the resubmission path (after a rerun, after a spam mark, through a draft save on a form with partial entries), and a draft save extended it | Fixed: such a link never creates or replaces anything but the response that waits for it, is used once, and saving it touches only the draft. Tests for each case; the test whose title promised three cases and ran one was replaced |
| 2 | High | An Editor who was not a reviewer could get a response past a review: rerun from a later step, name themselves in the step, change the mode mid-round | Fixed: Admin (or the key) for those reruns and for changing a pipeline with a review step; a round keeps the settings it started with |
| 3 | Medium | Reminders, step retries, reruns and resubmissions wrote the pipeline state without the decision's lock; a stale delayed job could carry a rerun response on | Fixed: one lease for all of them (`lock.ts`); delayed jobs check where the response waits |
| 4 | Medium | The decision's lock held one database connection and worked on others; its transaction could time out mid-pipeline | Fixed: the lease holds no connection |
| 5 | Medium | A super admin's or the key's decision counted as a vote in `all` and a quorum; the key could vote repeatedly | Fixed: only the round's reviewers count, each once; anyone else's decision is an override that ends the step |
| 6 | Medium-low | A request for changes that could not be sent answered 200 and looked recorded | Fixed: 409 `CHANGES_NOT_SENT`, no `review_decided`, no after-decide hook |
| 7 | Low-medium | A response waiting for changes could wait for ever (link expired, form closed, one response per email) | Fixed: returns to the reviewers when the link runs out; a resubmission is exempt from the closed and one-per-email checks |
| 8 | Low | A resubmission kept the old form version | Fixed: takes the version it was checked against; a changed email is noted on the timeline. `hidden` and `meta` stay as first sent (they describe the first visit) |
| 9 | Low | Spec and docs said things the code did not do (the `decided` payload, the expired-link page, quorum larger than the reviewers, "locks the row") | Fixed in the text; a step that ends at the limit of rounds now fires `decided` |
| 10 | Low | A reviewer address from an answer is the respondent's choice; a visitor naming strangers made the Admins get a "held" email per response | Documented; the email is sent at most once per form and hour |
| 11 | Low | The token is in the Admin UI's access log and browser history on the way to the page | Accepted: it grants nothing, and the page removes it from the address bar. Recorded as an open question |
| 12 | Low | `authorize` treated a missing actor as the key; the Admin UI's answer was unsigned; renaming a saved outcome changed its id; hooks see a person where they saw the key | Fixed (the first three); the last is intended and in the changelog |

Not reproduced, recorded: during a screenshot run one confirming POST was answered 422 ("give a decision") by
the API. The same flow succeeded in the browser test and in six further runs with the request body captured.
The route now says which part of a body is wrong.

## Not in this spec

- A reviewer cancelling or re-sending their own request for changes (an Admin can run the pipeline again; the
  request ends by itself when its link runs out).
- Delegation ("decide for me while I am away") and reassigning a review to someone else.
- Reminders per reviewer in a chain (the step's reminder goes to those who have not decided yet).
- Deciding from the email itself without opening the Admin UI.

## Acceptance

- [x] Custom outcomes, request changes and modes are validated on save, in the API and in the designer
- [x] Authorization matrix for deciding: every person of the shared fixture, a reviewer who is a Viewer, another tenant's Owner with a forged link, the demo visitor, a read key, a bare write key, a super admin
- [x] Only a named reviewer with Editor or above decides; an unassigned review by any Editor
- [x] Token: each field tampered with, expired, for another round, for another person; none of them decides anything
- [x] Link prefetch: GET twice, nothing changes
- [x] Double submit and two reviewers at once: one outcome, the other told
- [x] Chains: `any`, `all` (with a rejection) and a quorum (met, and no longer reachable), every decision recorded
- [x] Request changes: the respondent's link, resubmission into the same response, back to the same step, rounds to the limit, the path after the limit
- [x] Reviewers who cannot decide: warned on save, held at run time with the Admins told, and unchecked when the Admin UI cannot be asked
- [x] Hooks and webhook events from real decisions
- [x] `/open/` keeps only `decide` and `t`
- [x] Every capability is reachable through the API alone (the table under "API coverage")
- [x] Admin UI: outcomes on the entry, the confirmation from a link, the wrong-person page, the designer
- [x] Playwright: email link, sign in, confirm
- [x] Docs, API reference, MCP guide, CHANGELOG
- [x] Fresh-install proof
- [x] Independent review
