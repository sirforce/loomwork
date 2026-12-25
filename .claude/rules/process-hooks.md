---
paths:
  - "api/src/shared/hooks/**"
  - "api/src/modules/hooks/**"
  - "api/src/modules/content/hooks.ts"
  - "api/src/modules/forms/hooks.ts"
  - "packages/client/src/hooks.ts"
  - "samples/hooks/**"
---

# Process hooks (spec 067)

Hooks run around an action: `announce` (after), `transform` (before, changes the input), `gate` (before, can
refuse; nothing is written). Contract version 1; `website/src/content/docs/hooks.md` is the public description.

- **Events** `<area>:<resource>:<stage>_<action>`: `api/src/shared/hooks/events.ts` (`HOOK_EVENTS`) and the
  same list in `packages/client/src/hooks.ts`; a test keeps them equal. **Adding or renaming an event is a
  contract change.**
- **Runner** `api/src/shared/hooks/runner.ts`: `runBefore` (transforms by priority then name, then gates;
  throws `HookRefusedError`, 422 `HOOK_REFUSED`), `runAfter` (never throws). Every gate decision is audited
  (`hooks.gate.allowed|refused|failed`), never with the payload.
- **Where they fire**: the three content services' `create`/`update`/`delete` wrap `createNow`/`updateNow`/
  `deleteNow` (`api/src/modules/content/hooks.ts`), so routes, bulk operations, workflow approval and duplicates
  are covered; scheduled publishing goes through them too (`publishById`, spec 083). Forms: `api/src/modules/forms/hooks.ts`. **A new way
  of writing content must go through the service methods, not Prisma, or it skips the hooks.** Imports and
  restores deliberately do.
- **A changed input** is parsed strictly by the route's own schema (`*.schemas.ts`) and may not change `slug`,
  `page_type`, `key`, `locale`, `status`, `author` (`checkedInput`). A bad result is dropped, not fatal.
- **Code modules** (`HOOKS_DIR`, `HOOKS_ENABLED`, `HOOKS_TIMEOUT_MS`): each file runs in its own worker thread
  with an empty environment (`module-host.ts`); a timeout ends the thread. A listed module that cannot load
  stops the API and the worker. Not a sandbox against hostile code.
- **HTTP gates** (`HookGate`, `api/src/modules/hooks/`): per environment, Admin role, `/v2/admin/hooks/…`; secret
  shown once; `fail_mode` `closed` by default; no retry, no redirects, no cache of gates.
- **Forms** have a `hook` pipeline step (calls a gate by id or a code hook by name; gives `allow`, `message`
  and captures).
- Admin UI: Settings → Hooks. Examples: `samples/hooks/`.
