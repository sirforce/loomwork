# Marketing video scripts

Scripted recordings of the **local** loomwork.link showcase (`pnpm showcase:local`), turned into the videos in
`marketing/videos/`. Re-run them after UI changes; every flow is deterministic and paced for viewing.

```bash
pnpm showcase:local                  # the stack, once, elsewhere (these scripts never start, stop or rebuild it)
pnpm install                         # @playwright/test and the two @fontsource fonts for this package
pnpm marketing:videos                # record and compose all of them (about 30 minutes)

# Or from this folder
node run.mjs 02 05                   # just these videos
node run.mjs 08                      # rebuild the overview reel from the last recordings of 01–07
node run.mjs --record-only 03        # record, don't compose
node run.mjs --compose-only          # recompose everything from .work/ (after changing captions or cards)
```

Needs `ffmpeg`/`ffprobe` on the PATH (libx264, AAC; no drawtext or subtitle filters needed) and Playwright's
Chromium (`pnpm exec playwright install chromium` if missing).

## How it works

| File | What |
|---|---|
| `run.mjs` | Runs each flow: sign in, record, restore, then compose. Writes `.work/last-run.json` with durations and sizes. |
| `flows/NN-*.mjs` | One video each: `video` (titles) and `record()` (the scripted flow, its captions and highlights, and its clean-up). `08` has `reel()` instead: it cuts highlights out of 01–07. |
| `lib/session.mjs` | Signs in **over HTTP before recording**, so no login form or password is ever on screen. The session cookie is kept in `.work/` (gitignored, mode 600) because sign-ins are rate limited. Remembers the super admin's active tenant and switches back at the end (a tenant switch applies to every session of that user). |
| `lib/secrets.mjs` | Reads `LOOMWORK_ADMIN_PASSWORD` / `SHOWCASE_VISITOR_PASSWORD` from `.showcase/local-stack.env` (or `E2E_ADMIN_PASSWORD` / `E2E_VISITOR_PASSWORD`). Never printed; `rec.type()` refuses to type a secret. |
| `lib/browser.mjs` | 1280×720 CSS px at 1.5× (1920×1080 frames). Blocks every host outside the stack. When the showcase runs in remote-preview mode, requests to the tunnel hosts (read from `.showcase/ngrok.yml`, or `SHOWCASE_PUBLIC_MAP`) are answered from the matching localhost port, so nothing goes through the tunnels; on-screen text shows the production host names (`coffee.loomwork.link`, …) instead of tunnel addresses. |
| `lib/recorder.mjs` | Chrome DevTools screencast (sharper than Playwright's `recordVideo`), a drawn cursor with click ripples, eased mouse moves, human-speed typing, captions (held long enough to read), highlights for the reel, `offCamera()` to cut out page loads. |
| `lib/still.mjs` | A still from inside a recording (cursor hidden, the pause cut out), saved under `marketing/screenshots/`. Used by 09 to 13. |
| `lib/content.mjs` | For 11 to 13: saves to a page through the Admin's content proxy before recording (as the editor saves), and `publishVersion(n)`, which puts the version that was on the site before the recording on it again. |
| `lib/view.mjs` | For 11 to 13: folds the Admin's menu to icons (the editors' header needs the width at 1280 px), scrolls only the content column, and keeps the Admin's shell from scrolling (see the known gaps). |
| `lib/cards.mjs` | Title cards, end card, lower-third captions and the square/vertical frames as HTML in the brand (`brand/tokens.json`, Space Grotesk + Inter from `@fontsource`, OFL), screenshot to PNG. |
| `lib/compose.mjs` | ffmpeg: frames → 30 fps master; title card + recording + captions + end card → 16:9, 1:1 (recording centred, captions below) and 9:16 (a 1280×1080 window that pans with the cursor); H.264 High, CRF 23 with a bitrate cap, silent AAC, `+faststart`; `poster.jpg` and `captions.srt`. |

## What the flows change, and how they put it back

| Video | Changes during recording | Afterwards |
|---|---|---|
| 01 | Ember & Oak `wholesale` headline (autosaved, published) | Original fields and SEO values re-saved |
| 02 | Ember & Oak post `decaf-done-properly`: a note at the top, the featured image and alt text | Original title, summary, body, image, alt and SEO re-saved |
| 03 | Harbor Table catering form: a Rating field added and undone in the builder (the builder saves its working draft) | Original definition re-saved. One **"Marketing demo"** entry (`marketing-demo@example.com`) stays, as a marked test entry, with status Quoted and disposition Booked |
| 04 | None (the cart lives in the recording browser) | – |
| 05 | Theme, banner and social editors changed but **never saved** | – |
| 06 | One upload to Wayfarer Journal's media library | Deleted |
| 07 | A sample-content **dry run** (writes nothing) | – |
| 09 | Ember & Oak page type `brew-guide`: a field added, one removed and put back (saved in Production, on camera) | Version 1 restored on camera. The added field stays as a removed field and keeps its key: use another `MODEL_LABEL` next time, or reimport |
| 10 | The Loomwork site's tenant: a form `join-the-team` is made (or reset) and published; a small PDF is uploaded | The form and one **"Marketing demo"** entry with its file stay |
| 11 | Ember & Oak page `brew-guide/espresso-at-home`: a change published and a draft saved on top, before recording; a version restored as a draft, on camera | The version that was on the site before is restored and published. The page's history keeps the versions of every run (four more each time) |
| 12 | Ember & Oak page `brew-guide/batch-brewer`: a draft saved before recording; scheduled on camera for one to two minutes ahead, and **published by the job worker** | The version that was on the site before is restored and published; a schedule that is still waiting is cancelled. The history keeps three more versions per run, and the audit log the schedule |
| 13 | Ember & Oak page `brew-guide/inverted-press`: a draft saved before recording; two preview links made on camera (one with a made-up password), each opened once, one response sent | Both links are deleted, with their views and the response; the version that was on the site before is restored and published |

Every run adds audit entries (sign-in if the saved session expired, tenant switches, the saves above).
The site's own analytics and every third-party host are blocked in the recording browser.

## Known gaps in the build the showcase runs (Dec 2026)

- **Super admins must use two-factor sign-in** (since spec 066): the sign-in over HTTP is refused until the local
  Admin is started with the local-install switch. See `marketing/feature-packages/2026-12-24-content-model-and-forms.md`.
- 09 to 13 are not in the overview reel (08).
- **11 to 13 need the job worker and the current build**: `pnpm showcase:local` rebuilds the images and runs the
  migrations of spec 083. 12 waits (off camera, up to five minutes) for the worker to run the schedule, and fails
  if it does not.
- **A later take of 11 to 13 shows a longer history**: each run adds versions to its page. For a history that starts
  at version 1, point the flow at a brew guide that has not been used (`SLUG`, and the fields it changes), or
  reimport the tenant.
- **A preview link's address is blurred** in the dialog that shows it (13), and is kept in memory only: it is in no
  caption, file name, log or error.
- **The Admin's shell scrolls** by the height of its top bar when a control is brought into view at the end of the
  content column, which hides the bar and leaves an empty strip at the bottom. `lib/view.mjs` holds it in place
  during 11 to 13. The other flows do not, and can show it after a re-recording.
- **The editors' header does not fit at 1280 px with the menu open** (the title wraps and the last button is cut
  off), so 11 to 13 fold the menu to icons before recording.

- **Creating a post in the Admin fails**: the "Create Post" dialog sends `author_slug`/`category_slugs`; the API
  wants `author`/`categories` and answers 400. The post editor also can't open a draft (it reads without
  `preview=1`), and deleting a post is a soft delete that keeps the slug. 02 therefore edits a published post.
- **No credit/licence form in the media library yet** (spec 063 landed after the showcase was built): 06 shows the
  upload and details only. Rebuild the showcase and add the credits step back to `flows/06-media.mjs`.
- **No payment provider enabled locally**: the cart ends at "Checkout is not available right now"; 04 stops there
  and never reaches a provider page.
- Page sections whose components have no field schema show "No fields defined for this component"; 01 stays on
  the hero fields.
