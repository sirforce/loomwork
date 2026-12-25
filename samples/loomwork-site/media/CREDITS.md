# Media credits: loomwork-site

Every file in this folder was made for the Loomwork project (credit: "Loomwork (loomwork.link)") and, like the
generated media of the other sample sets, is released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). There are no photos, recordings or footage from
anyone else, so there is no `credits.json`. Each file is listed in `generated.json` with its kind, alt text and, for
videos, title, length and frame size; `pnpm media:metadata loomwork-site` stamps that into the files.

| Files | How they are made |
|-------|-------------------|
| `hero-*.webp`, `feature-*.webp`, `diagram-*.webp`, `how-step-*.webp`, `framework-*.webp` | Generated graphics (`pnpm website:graphics`) |
| `admin-*.jpg`, `demo-*.jpg`, `demo-*.png` | Screenshots of the Admin UI and the demo sites (`pnpm website:screenshots`) |
| `admin-content-model.jpg`, `admin-model-*.jpg`, `admin-form-ending.jpg`, `admin-entry-file.jpg`, `admin-history-*.jpg`, `admin-schedule-dialog.jpg`, `admin-scheduled-list.jpg`, `admin-preview-*.jpg` | Screenshots taken while recording the videos (`marketing/videos/scripts`), on the local showcase with made-up data |
| `logo.png`, `mark.svg`, `og-default.png` | The Loomwork brand (`brand/`) |
| `video-*.mp4`, `video-*-poster.jpg` | The thirteen product videos (`marketing/videos`, recorded with `pnpm marketing:videos` on the local showcase): the 16:9 cut re-encoded for the web (1280×720 H.264, no audio track, `+faststart`) and its poster, by `pnpm marketing:web-cuts`. The square and vertical cuts are not used on the website |
