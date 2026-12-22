---
paths:
  - "api/src/modules/blog-import/**"
  - "api/src/jobs/content-import/**"
  - "api/tests/fixtures/blog-export/**"
  - "admin/src/app/**/settings/import/**"
---

# Import from a blog export file (spec 074)

An Admin uploads the XML export of a blog (RSS 2.0 with export namespaces), reads a report, then starts a job
that brings in posts, pages, authors, categories, tags, media and redirects. `api/src/modules/blog-import/`.

- **Never name the platform.** UI and docs say "blog export file". The namespace URIs in `parse.ts` (and in the
  fixtures under `api/tests/fixtures/blog-export/`) are the format's own and are the only place it appears.
- `parse.ts`: streaming (`saxes`), **no DTD**: a `<!DOCTYPE>` ends the read, so no entity expansion and no
  external entities. Do not swap in a parser that reads DTDs, and do not add entities.
- `guard.ts` sees every piece of the file **before** the parser: it bounds one tag (attributes included),
  comments, runs of text and depth. The parser builds a whole tag before it reports anything, so limits applied
  to what it hands over come too late (a tag with megabytes of attributes costs gigabytes).
- `html.ts` must stay linear in its input: no pattern of the form "anything up to a closing marker" over
  imported text (the caption conversion walks with `indexOf`). `html-plan.test.ts` has time budgets.
- `html.ts`: imported HTML goes through `sanitizeImportedHtml` (allow-list); titles and names through
  `plainText`. Nothing from an export is stored without one of the two.
- `imports.service.ts`: upload turns the stream into `ContentImportItem` rows and a report (**the file is never
  stored**: media storage is public). `run()` writes content through `PostsService` / `PagesService` inside
  `runWithHookActor`, so validation and hooks apply. One run at a time per import (`runnerId`, `heartbeatAt`).
  Cancel is the conditional update after each item. Payloads are cleared when an import completes.
- Re-runs: `importRef` (`blog:<host>:<id>`) on `Post`, `Page`, `Media` (carried in packages as `import_ref`).
  An update to something published goes in as a draft over it and leaves author and terms; unchanged items are
  not written. Rows are claimed (`working`) before they are worked; a row a dead run left is a `retry` and
  takes up what that run made.
- Redirects: created only where nothing is (`addressesInUse`), never with `recordMove`.
- Media: `fetchSourceFile` only from the source host, redirects re-checked, through `outboundRequest`.
- Routes `/v2/admin/imports/` (Admin). The upload is the raw request body (`application/xml`), not multipart.
- Job `content-import` (`api/src/jobs/content-import/`), with a daily purge of old imports.
- Admin UI: `settings/import/page.tsx`. The upload path is the one path left out of the Admin middleware's
  matcher (a body that passes the middleware is held in memory and cut at 10 MB); the content proxy runs the
  middleware's checks for it (`isImportUpload`) and streams the body on. Keep the two in step.
- Docs: `website/src/content/docs/import-from-a-blog.md`.
