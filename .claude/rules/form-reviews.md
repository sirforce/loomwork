---
paths:
  - "api/src/modules/forms/**"
  - "packages/forms/src/review.ts"
  - "admin/src/app/api/**/reviewers/**"
  - "admin/src/components/forms/**"
  - "e2e/mail-catcher/**"
---

# Form reviews (spec 068)

A pipeline's `review` step has outcomes (approve, reject, the step's own, request changes), a `mode` (`any`,
`all`, `{ quorum }`) and per-reviewer email links.

- **Rules** (what a step offers, how decisions add up): `packages/forms/src/review.ts`, shared by the API and
  the designer. Tokens and round ids: `api/src/modules/forms/review.ts`.
- **Who may decide**: `api/src/modules/forms/review.service.ts` (`authorize`). A named reviewer of the round
  **and** Editor or above in that environment, from the signed identity (`requestActor`), never from the body.
  Super admins yes (recorded). A bare write key yes (recorded as the key). The forms proxy sends
  `identityHeaders` for this. **A link token carries intent, never authority.**
- **No way round for Editors**: `assertEnvironmentAdmin` (403 `ADMIN_REQUIRED`) guards a rerun while a review
  waits or from part way past one (`rerunSubmission`), and changing the steps of a pipeline that has or had a
  review step (`updateForm`). A round keeps the step's settings it started with (`review.config`). Someone who
  was not asked (super admin, key) does not vote: their decision is an override that ends the step.
- **One writer at a time** for `FormSubmission.pipeline`: `api/src/modules/forms/lock.ts` (`withPipelineLock`,
  `tryPipelineLock`), a ten-minute lease in the row, not a database lock. Decisions, reminders, step retries,
  reruns, resumed delays and resubmissions take it and re-read the state. **Take it in any new code that reads
  the pipeline state, does something slow and writes it back.** `runPipelineNow` itself does not take it.
- **Request changes** reuses save-and-continue drafts (`changes.ts`, `public.service.ts` `waitingForChanges`): the
  same response gets the new answers and returns to the same step. State: `waiting: 'changes'`, `rounds`.
  A draft whose `submissionId` is a response that is **not** `partial` is such a link: it never creates or
  overwrites anything else (409 `CHANGES_NOT_WAITING`), and saving it never touches the response.
- **Members**: the API does not know who is a member. It asks the Admin UI (`POST /api/internal/reviewers`,
  signed with `PROVISIONING_SECRET`, `ADMIN_INTERNAL_URL`; the answer is signed too, bound to the question);
  the designer asks `POST /api/reviewers`.
- `/open/<environment>/…` and the middleware keep `decide` and `t` of an action link, and nothing else. **GET
  decides nothing**; the response page asks for a confirmation.
- Test stacks catch mail with `e2e/mail-catcher` (`RESEND_API_URL`).
