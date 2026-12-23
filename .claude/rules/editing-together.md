---
paths:
  - "api/src/modules/{versions,presence,pages,posts,collections}/**"
  - "admin/src/hooks/use-editor-guard.ts"
  - "admin/src/app/**/content/**"
  - "admin/src/components/content/**"
---

# Editing together (spec 076)

- **Stale-draft protection** is `api/src/modules/versions/stale.ts`. Every update site in `PagesService`,
  `PostsService` and `CollectionsService` calls `assertFresh(kind, id, locale, input.base_version, newest)` right
  after it reads the newest version, and takes the next version number **from that same row**
  (`(existing?.versionNumber ?? 0) + 1`, never a second query). The unique index on (item, locale, version
  number) then makes compare-and-write atomic: a racing save collides, `guarded()` runs it again, and it finds
  the newer version and answers `409 STALE_DRAFT`. Keep both halves when you add a writer of versions.
- `base_version` is optional (requiring it would break existing callers). The Admin UI always sends it.
  A hook cannot change it: `update()` puts the caller's value back after `beforeContentWrite`.
- Versions carry `savedBy` (`savedByNow()` from the request's actor). The 409 and the stream hold names of
  fields and people, never field values.
- **Presence** is `api/src/modules/presence/`: `presence.store.ts` (Valkey and in-memory, one contract;
  `PRESENCE_STORE`), `presence.service.ts`, `presence.routes.ts` (the SSE stream hijacks the reply only after
  every refusal has been answered as JSON). Keys are `presence:<organizationId>:<TYPE>:<itemId>`; the item is
  looked up in the caller's organization first, on every route. `TYPE` is a content type, or `PAGE_TYPE`,
  `COLLECTION`, `COMPONENT` (spec 079: `modelPresenceRoutes`; there only Admins hold the lock). The demo visitor's
  answers and stream events go through `maskPresence`.
- The lock is **soft**: no save is refused for not holding it. Do not turn it into an authorization check.
- In `updateNow` of the three content services the item's own row is changed by `applyRow()`, **after** the
  versions are written (and "supersede the previous version" comes after the insert). A refused save must leave
  nothing behind: do not move a write above the version insert.
- `pnpm --filter api test:db` needs the development Valkey too (`docker/docker-compose.yml`, port 6380): the
  Valkey presence store is tested on its database 15 (`TEST_REDIS_URL` to point elsewhere).
- Heartbeats and leaves are mapped in `AUDIT_ROUTES` with `skip`; only the take-over is recorded.
- Admin UI: `useEditorGuard` (`admin/src/hooks/use-editor-guard.ts`) is what an editor uses: `guard.loaded(version)`
  after a read, `guard.save((base_version) => cmsApi.update…({ …, base_version }))` for every save,
  `enabled: !guard.blocked` on autosave, `<EditorGuards guard={guard} />` and a `<fieldset disabled={guard.readOnly}>`
  around the fields. A handler that shows an error for a failed save must return first when `staleFrom(err)`.
- The content proxy relays `text/event-stream` responses with `relayEventStream` and re-checks membership.
