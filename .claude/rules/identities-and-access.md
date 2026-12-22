---
paths:
  - "api/src/shared/actor/**"
  - "api/src/shared/http/**"
  - "api/src/shared/audit/actor-signature.ts"
  - "api/src/modules/content/**"
  - "api/src/modules/**/*.routes.ts"
  - "admin/src/lib/actor-headers.ts"
  - "admin/src/lib/permissions.ts"
  - "admin/src/app/api/**"
---

# Identities and access (spec 051)

- **One `Actor`** for anything that records or checks who did something: `api/src/shared/actor/`
  (`{ type: 'admin_user' | 'api_key' | 'system' | 'visitor', id, email?, role? }`). Store it with `storedActor()`
  (never the role). Don't add foreign keys to the API's `User` table: people live in the Admin database.
- **A person reaches the API only through the Admin UI's proxy**, which signs their email, user id, effective role
  in that environment and the environment id (`identityHeaders()` in `admin/src/lib/actor-headers.ts`;
  `namedIdentity()` in `api/src/shared/audit/actor-signature.ts`). `requireActor()` refuses (403) a request that
  names a person it cannot verify; a write key with no person is an `api_key` actor with Admin rights in its
  environment. Use `actorWith(request, 'EDITOR', …)` for a minimum role.
- **Route inventory**: `api/tests/db/route-inventory.db.test.ts` fails when a route has no marked authentication
  hook (`markAuth`) and is not in `api/src/shared/http/public-routes.ts` with a reason. Guard a whole plugin with
  `guardRoutes()`, not `addHook('preHandler', …)`, so the inventory sees it.
- **Authorization matrix**: `createAccessFixture()` (`api/tests/db/access-fixture.ts`) and
  `admin/tests/fixtures/access.ts` hold tenants A and B, three environments, keys and eight people. New routes get
  a table-driven test like `api/tests/db/access-051.db.test.ts` and `admin/tests/unit/api/cms-proxy-051.test.ts`.
- Content named by id is found with `requireContent(organizationId, …)` and changed through
  `api/src/modules/content/by-id.ts`, which uses the same services and events as the single-item routes.
- Does a person hold a role? `holdsRole(userId, tenantId, environmentId, role)` in `admin/src/lib/permissions.ts`.
