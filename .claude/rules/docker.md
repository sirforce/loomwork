---
paths:
  - "docker-compose.yml"
  - "docker/**"
  - "**/Dockerfile"
  - ".dockerignore"
  - "deploy/**"
  - "admin/scripts/bootstrap.ts"
  - "admin/src/lib/bootstrap.ts"
---

# Docker Configuration

Two ways to use Docker:

| File | What it runs | Use for |
|------|--------------|---------|
| `docker-compose.yml` (root) | Postgres x2, Valkey, Azurite, migrations, API, worker, Admin UI, first-run bootstrap | `docker compose up`: the whole product, no cloud accounts |
| `docker/docker-compose.yml` | Postgres x2, Valkey, Azurite only (containers named `cms-*`) | Infra for local development with `pnpm dev` |

Root compose details:
- Images: `api/Dockerfile` (targets `runtime` for API + worker, `migrate`) and `admin/Dockerfile` (targets `runtime`, `tools` for migrations + bootstrap). Build context is the repo root; `.dockerignore` keeps it small.
- Startup order: databases healthy → `migrate-content` / `migrate-admin` → `api` healthy → `worker`, `admin`, `bootstrap`.
- `bootstrap` (`admin/scripts/bootstrap.ts`, logic in `admin/src/lib/bootstrap.ts`) is idempotent: creates the super admin (generated password printed once, or `LOOMWORK_ADMIN_PASSWORD`) and, on a fresh install, the "Demo" tenant with provisioned Development/Staging/Production environments. See the output again with `docker compose logs bootstrap`.
- Media goes to Azurite: `AZURE_STORAGE_CONNECTION_STRING` points at `http://azurite:10000`, `AZURE_STORAGE_PUBLIC_URL` at the published host port so browsers can load files.
- `NEXT_PUBLIC_APP_URL` is compiled into the Admin UI image; it follows `ADMIN_PORT` (or `ADMIN_PUBLIC_URL`). Change the port → rebuild (`docker compose up --build`).
- Secrets (`BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`, `JWT_SECRET`, `COMMERCE_SECRET_KEY`)
  have insecure local defaults. The compose file sets `ALLOW_INSECURE_DEFAULT_SECRETS=true` so the API and Admin UI
  will start with them in production mode (they log a warning). Published ports bind to `BIND_ADDRESS` (default
  `127.0.0.1`). For anything others can reach, set real secrets, set `ALLOW_INSECURE_DEFAULT_SECRETS=false`, and only
  then consider opening `BIND_ADDRESS`. Prefer a template under `deploy/` for real deployments.
- No fixed `container_name`s, so `-p <project>` runs isolated copies side by side.
