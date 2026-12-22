---
paths:
  - "api/src/modules/share-cards/**"
  - "api/src/jobs/share-cards/**"
  - "e2e/fresh-install/070-share-cards.mjs"
---

# Generated share cards (spec 070)

- `api/src/modules/share-cards/`: `plan.ts` (what a card shows and its hash; pure), `scripts.ts` (which characters
  the bundled fonts cover, read from their character maps, never from a table of Unicode blocks), `colors.ts` (theme colours with a 4.5:1 floor), `fonts.ts` + `woff.ts` (unpack the
  `@fontsource` WOFF files to a private temp folder and point `FONTCONFIG_FILE` at it **before** `sharp` loads),
  `draw.ts` (the 1200×630 PNG), `reconcile.ts` (draw missing and changed cards, remove unwanted ones),
  `request.ts` (ask for a reconcile; never throws), `lookup.ts` (`withCards` for the read path), routes under
  `/v2/admin/seo/share-cards/`.
- **Nothing is drawn during a read.** `resolveSeo` takes the card URL as a parameter; `withCards` loads ready rows.
- A trigger only calls `requestShareCards(organizationId)`. It is already called from `emitContentEvent`, the
  content worker, scheduled publishing, site settings, page type and collection changes, and imports. **A new way
  to change published content must call it** (or emit a content event).
- `sharp` is imported only inside `draw.ts`, lazily. Importing it anywhere else in the API before the fonts are
  prepared makes Linux draw empty boxes.
- Fonts cover Latin, Greek, Cyrillic, Arabic, Hebrew and emoji. No CJK (Brent, 19 December 2026): such titles get
  a `skipped` row. Adding a font package is a new licence exception: ask first.
- `SHARE_CARDS` = `queue` | `inline` | `off`; off in tests unless set. macOS draws with system fonts as fallback,
  so it hides a missing glyph: after changing fonts or drawing, run the fresh-install proof
  (`e2e/fresh-install/070-share-cards.mjs` with `SAVE_CARDS=<folder>`) and look at the cards it saves.
- One card that fails to draw is recorded (`skipped`, `draw_failed`) and the run goes on; only storage errors
  fail a job. A file is deleted only when no row points at it.
