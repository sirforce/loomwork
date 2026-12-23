---
paths:
  - "api/src/modules/forms/upload*.ts"
  - "api/src/modules/retention/**"
  - "api/src/jobs/form-upload-sweep/**"
  - "api/src/shared/storage/**"
  - "admin/src/components/forms/inbox/**"
---

# Form uploads (specs 081, 082)

A file field's answer is the upload's object `{ id, name, size, type, url }`. Files are under
`<environment>/form-uploads/<form>/<upload id>/<name>` in the media bucket; every one has a `FormUpload` row.

- **Use is derived, never counted.** A file is in use while a response or a draft of its form has it as an answer
  (`uploadsInUse`, `fileAnswers` in `upload-sweep.ts`). **Any new place that can hold a file answer must be read
  there**, or the sweep deletes files that are in use.
- **Object first, record second**, everywhere a file is removed (`removeUploadsNow`, the sweep). Removing files
  never fails what called it: what is left is the sweep's.
- **The sweep** (`sweepFormUploads`): unused after `FORM_UPLOAD_GRACE_HOURS`, expiry
  (`retention.form_uploads_days`), objects against records. Bounded per run, one per environment at a time
  (advisory lock), a dry run for people. It concludes nothing from a listing that failed.
- **A file answer is accepted only when its object is in storage** (`checkFileAnswers`). Storage that cannot be
  asked is `503 STORAGE_UNAVAILABLE`, never the respondent's mistake.
- **People are not given the storage address.** Downloads go through
  `GET /v2/admin/forms/:id/submissions/:submissionId/files/:field/` (refused with masked personal data). Text for
  people (`displayValue`, exports, the Admin UI) names the file. The API's answer keeps `url`: sites send it back.
- **Logs and audit entries carry counts and ids**, never a file's name.
- A new storage driver implements `list` and `getStream`, and keeps `Cache-Control` and `Content-Disposition`.
