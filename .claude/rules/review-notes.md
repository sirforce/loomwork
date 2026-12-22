---
paths:
  - "api/src/modules/notes/**"
  - "api/src/modules/transfer/**"
  - "admin/src/app/api/internal/members/**"
  - "admin/src/lib/{cms-proxy-rules,proxy-path}.ts"
---

# Review notes on content (spec 071)

- `api/src/modules/notes/`: routes under `/v2/content/:contentType/:contentId/notes/` and
  `/v2/admin/content-notes/`. Write key only; **no delivery route may ever return notes**.
- Roles are checked in the API from the signed identity: Viewer reads, adds, replies; the author edits; Editor
  resolves and reopens; Admin deletes. The Admin proxy lets Viewers through for these paths
  (`cms-proxy-rules.ts`) and reads them with the write key (`proxy-path.ts`).
- Mentions are an explicit list of addresses, each checked against the environment's members, which the API gets
  from the Admin UI over a signed question (`modules/notes/members.ts` → `admin/src/app/api/internal/members`).
  No answer, no mentions (`503`). Never parse addresses out of note text.
- Webhooks carry who acted, never note text or mentions; hooks and mention mail carry the text.
- An anchor that no longer exists is worked out on read (`lostAnchors`) and never stored. Reads write nothing.
- Notes name their item by type and id without a foreign key: `hardDeleteById` deletes them, and complete backups
  carry their text by natural key in their own `notes` section (`transfer/complete.ts`). **People are never in
  that section**: authors and mentions go in the encrypted `personal` section (`sensitive.ts`, `note_people`).
  A Replace import deletes the notes of the kinds it replaces (`import.service.ts`, `deleteKinds`).
- `/open/<environment>/…` keeps `?note=<id>`, and accepts `*` as a whole path segment.
