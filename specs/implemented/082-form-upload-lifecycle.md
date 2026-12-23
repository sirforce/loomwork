# Spec 082: The life of a form upload: purge, reconcile, expire, and safer downloads

Status: **built and deployed** (23 December 2026). Left to whoever runs the media host: the edge rule of 2.5. Asked for by Brent the same day, after spec 081 made uploads work on
sites: "a reconcile purge and expire old files for long term management. Add hardening headers."

## 1. What is wrong today

Found while building spec 081 (its section 5):

- A file that is uploaded and never sent with a form stays in storage for ever. So do the files of a deleted form, of
  a draft that retention deleted, and a file that was replaced before sending.
- The only thing that ever deletes a form upload is the retention job, when it deletes a whole response, and only
  where `form_submissions_days` is set.
- Nothing knows which files exist: the storage drivers cannot list, and no table records an upload.
- A stored file is served as a download, but storage does not send `X-Content-Type-Options: nosniff` or the
  locked-down policy the code asks for. The file's address is the storage's public address, and that address is what
  people are given.

## 2. What is built

### 2.1 A record of every upload

A table `FormUpload`: the upload's id, the environment, the form, the field, the storage key, name, type, size, when
it was made. Written when the file is stored, in the same request. One migration; uploads made before it are found by
the reconcile (2.3).

### 2.2 The sweep (daily, in the worker)

For each environment:

1. **Unused uploads.** An upload is *in use* when a response or a draft of its form has it as an answer. One that is
   not in use and is older than the grace time (`FORM_UPLOAD_GRACE_HOURS`, default 24) is deleted: the object, then
   its record. Use is worked out by reading the answers, not by pointers kept up to date, so every way a file can stop
   being used is covered: never sent, replaced, the draft expired, the response or the form deleted.
2. **Expired files.** With `retention.form_uploads_days` set for the environment, the file of a response older than
   that is deleted while the response stays. The answer keeps the name, type and size and gains `expired: true`; it
   no longer has an address. `form_submissions_days` keeps working as it does (the response goes, with its files).
3. **Records without an object, objects without a record** (2.3).

Deleting is always the object first, then the record; a failure leaves the record for the next run. The job logs
counts and ids, never names of files or of people. It never deletes more than a bounded number per run and
environment, and says so when it stopped early.

### 2.3 Reconcile

- The storage drivers gain `list(prefix)` (S3 and Azure, paged).
- Under each environment's `form-uploads/` prefix: an object with no record that is older than the grace time is
  deleted (this is what removes files from before this spec, once nothing uses them; one that a response or draft
  still uses gets a record instead). A record with no object is removed, and a response that pointed at it gets
  `missing: true` on that answer.
- `POST /v2/admin/forms/uploads/reconcile/` runs the sweep for one environment on request: `{ "dry_run": true }`
  (the default) answers what it would do, in counts and bytes; `false` does it. Owner role. Audited, with counts.

### 2.4 Deleting promptly

Deleting a form, and retention deleting a response or a draft, remove their files then and there where they can; the
sweep is the net under them.

### 2.5 Safer downloads

- **People are no longer given the storage address.** The Admin UI downloads a response's file through the API:
  `GET /v2/admin/forms/:id/submissions/:submissionId/files/:field/` (write key, Viewer role, masked for the demo
  visitor like other personal data), which streams the object with `Content-Disposition: attachment`,
  `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`,
  `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer` and
  `Cross-Origin-Resource-Policy: same-site`. Notification emails name the file and link to the response in the Admin
  UI, not to the file.
- **In storage**, the drivers set what the storage can keep per object (content type and attachment disposition, as
  now), and uploads get `Cache-Control: private, no-store`.
- **At the edge**, the headers storage cannot send have to be added by whatever serves the media host. The guide
  gives the rule (for paths that contain `/form-uploads/`: `nosniff` and the sandbox policy) and says that a separate,
  private bucket for form uploads is the stronger choice where the storage offers one.
- The answer still holds `url` in the API (clients and the storage check rely on it); it is not shown as a link.

### 2.6 Settings

- `FORM_UPLOAD_GRACE_HOURS` (API and worker; default 24, at least 1).
- `retention.form_uploads_days` beside the two retention settings that exist, set the same way they are.
- The Admin UI's form settings say what is in force for the environment (grace time, expiry, retention), read-only
  where the installation sets it.

## 3. Decisions

1. Use is derived from answers at sweep time; no reference counting.
2. Object first, record second; bounded work per run; a dry run for people.
3. No public download route: files of responses are personal data, and are read with a key.

## 4. Risks

- **Deleting a file that is in use.** The grace time, deriving use from both responses and drafts (including a
  response sent back to its respondent, spec 068), a dry run that reports before anything is deleted, and tests for
  each way a file is held.
- **A large environment.** Paged reads, bounded deletes per run, and no scan of every answer for every upload: the
  ids in use are collected per form once.
- **Backups.** A complete backup holds responses; say in the guide whether it holds their files, and make a restore
  not resurrect records for objects that are gone (the reconcile marks them missing).

## 5. Not in this spec

A private bucket for form uploads; virus scanning; resumable uploads.

## 6. As built (23 December 2026)

- **The record.** `FormUpload` (migration `20270111000000_form_uploads`): `id` (the upload's id), `organizationId`,
  `formId`, `field`, `storageKey` (unique), `name`, `type`, `size`, `createdAt`; indexes on
  `(organizationId, createdAt)` and `(organizationId, formId)`. It has no foreign key to `Form`: the rows of a deleted
  form are how its files are found. An upload whose record cannot be written is removed from storage and answers
  `503 UPLOAD_NOT_RECORDED`.
- **What a driver keeps and lists.** Both keep `Content-Type`, `Content-Disposition` and now `Cache-Control` with the
  object and send them back. `X-Content-Type-Options` and the policy: object metadata on S3 (not a response header),
  nothing on Azure. Both list by prefix in pages (`list(prefix, cursor, limit)`, key, size and last-modified; an
  empty prefix is refused) and stream (`getStream`).
- **The sweep** (`api/src/modules/forms/upload-sweep.ts`, `sweepFormUploads(environment, { dryRun, now, limit,
  graceHours })`), in this order: unused recorded uploads older than the grace time; expiry; the listing (adopt or
  remove objects without a record); records without an object; answers that point at a file that is not there. Use
  is read once per run from `FormSubmission.answers` and `FormDraft.answers` of the environment (a response sent back
  for changes has both). The limit (500 by default, 5000 at most) counts removals of every kind together. One sweep
  per environment at a time: a transaction-scoped advisory lock; a second one answers `skipped: "busy"`.
- **Cautions beyond 2.2 and 2.3.** An object without a record whose age storage does not tell is left alone. A record
  is only called "without an object" when it is older than the grace time, was not in a complete listing, and a
  `head` confirms it; when the listing fails, nothing is concluded. An answer is only marked `missing` when its
  response was not changed within the grace time. Keys under the prefix that are not of the upload shape are not
  touched.
- **Marks.** `expired` and `missing` answers are `{ id, name, type, size, expired | missing: true }`, written with one
  `jsonb_set` that only applies while the answer still holds that upload. A respondent who is sent back a response
  with such an answer is asked to upload the file again.
- **Schedule.** The other jobs' schedules are constants; this one reads `FORM_UPLOAD_SWEEP_SCHEDULE` (default
  `40 4 * * *`, after the retention prune at 04:00), validated in the config schema with `FORM_UPLOAD_GRACE_HOURS`.
- **Roles.** Reconcile: the Owner role, a super admin, or the write key on its own (`403 OWNER_REQUIRED`); a dry run
  is audited too. Download: any verified person of the environment or the write key; `403` with masked personal data
  (the route is in the masking plugin's refused list, and the Admin UI's proxy refuses it for the demo visitor).
- **The download** finds the file from the answer itself (this environment, this form, this response, a field key of
  the right shape) and answers one `404 NOT_FOUND` for everything else. The API streams from storage; the Admin UI's
  proxy reads the whole file (at most 10 MB) before passing it on, as it does for exports.
- **What people are given.** Merge tags, emails and the CSV export print the file's name (`displayValue`); the JSON
  export leaves `url` out of file answers; the Admin UI shows the name, the size and a Download button. Webhooks are
  unchanged: subscriptions with `include_answers`, webhook steps that include answers and hook steps send the answer
  as it is, `url` included, to addresses the form's owner chose.
- **Settings in the Admin UI** come from `GET /v2/admin/forms/uploads/policy/` and are shown read-only on a form's
  General settings. There is still no screen that sets retention.
- **Backups.** A complete backup holds responses (encrypted), not their files and not the upload records. After a
  restore, the sweep marks answers whose file is not in the environment's storage `missing` and makes no record for
  them. `form_uploads_days` is carried with the other retention settings and never shortened by a restore.
