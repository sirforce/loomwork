#!/usr/bin/env bash
# Run the Admin UI end-to-end tests against an isolated Docker stack.
#
# Uses its own compose project and ports, so it never touches a running dev
# stack or its data. Tears everything down afterwards (unless KEEP_STACK=1).
#
#   scripts/e2e-stack.sh            # build, start, test, tear down
#   KEEP_STACK=1 scripts/e2e-stack.sh
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=loomwork-e2e
export LOOMWORK_TAG=e2e
export API_PORT=${E2E_API_PORT:-3950}
export ADMIN_PORT=${E2E_ADMIN_PORT:-3951}
export CONTENT_DB_PORT=5590 ADMIN_DB_PORT=5591 REDIS_PORT=6490 AZURITE_BLOB_PORT=10150
export LOOMWORK_ADMIN_EMAIL=e2e-admin@loomwork.local
export LOOMWORK_ADMIN_PASSWORD=${E2E_ADMIN_PASSWORD:-e2e-password-not-secret-123}

cleanup() {
  if [ "${KEEP_STACK:-0}" != "1" ]; then
    docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

docker compose up -d --build --wait

export E2E_BASE_URL="http://localhost:${ADMIN_PORT}"
export E2E_ADMIN_EMAIL="$LOOMWORK_ADMIN_EMAIL"
export E2E_ADMIN_PASSWORD="$LOOMWORK_ADMIN_PASSWORD"
pnpm --filter admin exec playwright test "$@"
