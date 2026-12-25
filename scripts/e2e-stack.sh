#!/usr/bin/env bash
# Run the Admin UI end-to-end tests against an isolated Docker stack.
#
# Uses its own compose project and ports, so it never touches a running dev
# stack or its data. Tears everything down afterwards (unless KEEP_STACK=1).
# Local use only: ports bind to 127.0.0.1; the stack uses the compose file's
# built-in default secrets (ALLOW_INSECURE_DEFAULT_SECRETS=true).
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
# Local-only stack: the root compose file's built-in secrets, and the opt-in that lets
# the API and Admin UI start with them. Bind ports to this machine only (compose default).
export ALLOW_INSECURE_DEFAULT_SECRETS=${ALLOW_INSECURE_DEFAULT_SECRETS:-true}
export BIND_ADDRESS=${BIND_ADDRESS:-127.0.0.1}
# Bootstrap creates the admin through the BetterAuth server API, not the public sign-up
# endpoint, so the Admin UI can stay invite-only.
export ADMIN_SIGNUP=${ADMIN_SIGNUP:-invite}
# The tests sign in many times from one address within minutes: no sign-in rate limits on this stack
# (the switch counts only with ALLOW_INSECURE_DEFAULT_SECRETS=true, which a real deployment never sets).
export AUTH_RATE_LIMITS=${AUTH_RATE_LIMITS:-off}
# The preview page reads a reviewer's address as one proxy would have given it: the browser tests give each of
# their reviewers an address of their own (X-Forwarded-For), so that each has their own rate limit and lock
export ADMIN_TRUSTED_PROXY_HOPS=${ADMIN_TRUSTED_PROXY_HOPS:-1}

# A mail catcher beside the stack: the API hands its email to it instead of to a mail service, and the tests read
# what a person would have received (review requests and their action links). Nothing leaves this machine.
export COMPOSE_FILE=docker-compose.yml:e2e/mail.compose.yml
export MAIL_PORT=${E2E_MAIL_PORT:-3952}
export RESEND_API_URL=http://mail:8025
export RESEND_API_KEY=e2e-not-a-real-key
export FORMS_FROM="Loomwork e2e <forms@loomwork.local>"
# The Admin UI's own email (invitations, address checks, sign-in links) goes to the same catcher
export EMAIL_FROM="Loomwork e2e <admin@loomwork.local>"
export FORMS_TOKEN_SECRET=${FORMS_TOKEN_SECRET:-e2e-forms-token-secret-not-secret}
# The site the demo forms are "on", so a response can be sent back to its respondent
export E2E_SITE_URL=${E2E_SITE_URL:-https://site.e2e.test}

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
export E2E_MAIL_URL="http://localhost:${MAIL_PORT}"
export E2E_API_URL="http://localhost:${API_PORT}"
pnpm --filter admin exec playwright test "$@"
