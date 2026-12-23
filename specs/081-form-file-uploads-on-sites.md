# Spec 081: File uploads in forms on sites

Status: **built and deployed** (23 December 2026). Open: files that are uploaded and never sent are never
removed (section 5), and the hardening headers on stored files are not sent by storage itself. Written the same day, after Brent found that a form with a required file
field could not be sent from www: the API takes form uploads, the site starters never did.

## 1. What is asked

A form with a file field works on a site built from a starter: a respondent chooses a file, it is uploaded, and the
entry in the Admin UI has it. Today the five starters and www show a note in place of the field ("File uploads are not
available on this site"), and a required file field cannot be sent.

## 2. What is there

- **The API** takes one file per file field: `POST /v2/forms/:key/files/?field=<field key>`, multipart, part `file`,
  with a read key. PNG, JPEG, GIF, WebP and PDF up to 10 MB, narrowed by the field's `accept`; the content is checked,
  not the declared type; 20 uploads per visitor per 10 minutes, and 80 per form and key whoever the visitors are. The
  visitor is the address a site forwards in `X-Loomwork-Visitor-IP` (honoured on a request with a key; when
  `VISITOR_IP_TRUSTED_PROXIES` is set, only from the callers listed there), otherwise the caller's own. It answers `201` with
  `{ data: { id, name, size, type, url } }`, and that object is the field's answer in the submission. Files are stored
  under an unguessable path and are not in the media library. (`api/src/modules/forms/uploads.ts`)
- **Sites** render a note for a file field. With `LOOMWORK_DEMO_FILES=true` they show a file picker whose file never
  leaves the browser (a demonstration; spec 079's second review).
- **The clients** (`@loomwork-cms/client`, `Loomwork.Client`) have no call for the upload.

## 3. What is built

### 3.1 Clients

- TypeScript: `forms.uploadFile(key, field, file, { filename?, visitorIp?, visitorUserAgent? })` →
  `{ id, name, size, type, url }`. `file` is a `Blob` (or `File`); the call sends multipart with the read key, the
  headers the client was created with (`requestInit.headers`) and the visitor given in the options, as `forms.submit`
  takes one (so a site's forwarded visitor address reaches the API's per-visitor limit).
- .NET: `Forms.UploadFileAsync(key, field, stream, fileName, ct)`, and the same with a `FormVisitor` before `ct`.
- Type `FormUpload`.

### 3.2 Sites: one switch, three states

| `LOOMWORK_FORM_FILES` | A file field shows | Sent to the API |
|---|---|---|
| `upload` (the default) | A file input; the chosen file is uploaded | The upload's object as the field's answer |
| `demo` | A file input and "Demonstration only: the file you choose is not uploaded or kept." | Nothing for the field |
| `off` | The note "File uploads are not available on this site." | Nothing for the field |

- `LOOMWORK_DEMO_FILES=true` keeps working and means `demo`, whatever `LOOMWORK_FORM_FILES` says: nothing that is set
  today changes meaning.
- A demo site (`LOOMWORK_DEMO=true`) defaults to `off`, not `upload`: a public demonstration should not take files
  from anyone unless its owner says so with `LOOMWORK_FORM_FILES=upload`.
- In `demo` and `off`, a required file field cannot be sent, with the messages that exist.

### 3.3 Sites: uploading

- **The browser never talks to the API and never sees the read key.** Each starter gets a route of its own next to
  its form submit route (`POST` with the form key and `?field=`), same-origin only, that passes the one file on with
  `forms.uploadFile` and the visitor's forwarded address, and answers the API's answer or its error. It reads at most
  10 MB plus the multipart overhead and refuses more before buffering it where the framework allows.
- **With JavaScript:** choosing a file uploads it at once. The field shows the file's name and size, progress while it
  travels, and "Remove". The answer kept in the form's state is the upload's object; a required file field is
  satisfied by it. A refusal (too large, wrong type, too many uploads, storage unavailable) is shown at the field in
  the site's words, with the API's message where it is one for people. Send is held while an upload is in flight.
- **Before uploading, in the browser:** size over 10 MB and a type outside the field's `accept` are refused at once,
  as a courtesy. The API's check is the one that counts.
- **Without JavaScript:** a form with a file field posts as multipart. The site's handler uploads the file first,
  then carries the upload's object with the other answers (in the signed flash, across steps, as answers are carried
  today), then submits. A step that fails validation keeps the uploaded file: the page says which file is attached and
  offers to replace it.
- **The uploaded file's address is not shown** to the respondent and is not a link on the page: it is an answer.
- Multi-step forms, save-and-continue drafts and a response a reviewer sent back keep an uploaded file as they keep
  other answers.

### 3.4 API hardening

- A file answer is accepted only when the object is in storage (`head` of its key), not on the shape of its address
  alone. A missing object answers "Please upload the file again", like the other refusals.
- The size kept with the answer is the stored object's, not the one the visitor sent.
- When storage cannot be asked (a timeout, a refusal that is not "no such object"), the response is not taken and
  nothing is stored: `503 STORAGE_UNAVAILABLE`, "Files cannot be checked right now. Please try again in a moment."
  It is not reported as a problem with the field, and the storage's own message is never passed on. Saving a draft
  that holds a file answers the same. The try is given back to the form's shared limit, as a refused body is; the
  visitor's own count stands.
- A file answer that a hook put in or changed is checked the same way, after the hooks have run.
- Nothing else changes in the upload route.

### 3.5 Not in this spec

Several files in one field; other file types; drag and drop; resuming an interrupted upload; virus scanning (the
guide says to run one where files come from the public); showing or downloading files from the site.

## 4. Decisions

1. Uploads go through a route of the site, never from the browser to the API.
2. Real sites take files by default; demo sites do not unless told to.
3. `LOOMWORK_DEMO_FILES` keeps its meaning. www keeps it set, so www keeps demonstrating until Brent changes it.

## 5. Risks

- **A public upload endpoint on every site.** Same-origin check, the API's per-visitor limit (the site forwards the
  visitor's address as it does for submissions), the size cap before buffering, content sniffing in the API, and
  files that are stored to be served as a download (`Content-Disposition: attachment`, with both storage drivers).
  `X-Content-Type-Options: nosniff` and the `default-src 'none'; sandbox` policy are asked for too, but storage does
  not send them on its own: the S3 driver keeps them as object metadata, which only a CDN or proxy in front can turn
  into response headers, and Azure Blob keeps neither. (Corrected 23 December 2026: this line said all three were
  served.)
- **Memory.** A route that buffers 10 MB per request can be pushed: cap the body, one file per request, and no
  parallel parts.
- **Orphans.** A file uploaded and never submitted stays in storage, and nothing removes it. (Corrected 23 December
  2026: this line said the API's existing retention applies. It does not reach these files.) What the API does today:
  - Retention (`settings.retention.form_submissions_days`, off unless set; the daily prune job) deletes responses
    older than the limit together with the files in their answers. It is the only place a form upload is deleted.
  - It also deletes old drafts that were never submitted, but not the files those drafts hold.
  - Deleting a form deletes its responses and drafts in the database and leaves every file of the form in storage.
    There is no route that deletes one response.
  - A file that was replaced before sending, or by a response that a reviewer sent back, stays.
  - The storage drivers cannot list objects, so a sweep of `form-uploads/` cannot be written against them as they are.
  This spec adds no cleanup. A later one needs a record of each upload (or `list` in the drivers).

## 6. Order of work

1. Clients and the API hardening, with tests.
2. The Next.js/Astro/www core, then Nuxt/SvelteKit, then ASP.NET Core.
3. A real-browser run on www and one starter per family.
4. Docs (`forms.md`: replace "the starters don't support file uploads yet"), READMEs, CHANGELOG.
