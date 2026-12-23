#!/usr/bin/env bash
# Start a local Loomwork with a sample content set loaded, for trying the
# starter kits. Uses its own compose project and ports (no clash with a dev
# stack) and writes the starter settings to .env.demo.
#
# Local use only: published ports bind to 127.0.0.1, the stack runs with the
# compose file's built-in default secrets (ALLOW_INSECURE_DEFAULT_SECRETS=true)
# and a fixed admin password (LOOMWORK_ADMIN_PASSWORD, default below).
#
#   scripts/demo-stack.sh [sample-set]      # default: ember-and-oak
#   scripts/demo-stack.sh down              # stop and delete the demo stack
#
# Sample sets (the folders of samples/): ember-and-oak, wayfarer-journal, harbor-table, relay,
# northlight-studio, halcyon-hart, volta (fictional businesses) and loomwork-site (the content of
# www.loomwork.link).
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=loomwork-demo
export LOOMWORK_TAG=demo
export API_PORT=${DEMO_API_PORT:-3960}
export ADMIN_PORT=${DEMO_ADMIN_PORT:-3961}
export CONTENT_DB_PORT=5595 ADMIN_DB_PORT=5596 REDIS_PORT=6495 AZURITE_BLOB_PORT=${DEMO_AZURITE_PORT:-10160}
export LOOMWORK_ADMIN_EMAIL=${LOOMWORK_ADMIN_EMAIL:-admin@loomwork.local}
export LOOMWORK_ADMIN_PASSWORD=${LOOMWORK_ADMIN_PASSWORD:-demo-password-change-me}
# Local-only stack: the root compose file's built-in secrets, and the opt-in that lets
# the API and Admin UI start with them. Bind ports to this machine only (compose default).
export ALLOW_INSECURE_DEFAULT_SECRETS=${ALLOW_INSECURE_DEFAULT_SECRETS:-true}
export BIND_ADDRESS=${BIND_ADDRESS:-127.0.0.1}
# Bootstrap creates the admin through the BetterAuth server API, not the public sign-up
# endpoint, so the Admin UI can stay invite-only.
export ADMIN_SIGNUP=${ADMIN_SIGNUP:-invite}

if [ "${1:-}" = "down" ]; then
  docker compose down -v --remove-orphans
  rm -f .env.demo
  exit 0
fi

SET=${1:-ember-and-oak}
if [ ! -f "samples/$SET/content/pack.json" ]; then
  echo "Unknown sample set \"$SET\". Choose one of:" >&2
  for pack in samples/*/content/pack.json; do echo "  $(basename "$(dirname "$(dirname "$pack")")")" >&2; done
  exit 2
fi

echo "Starting the demo stack (API :$API_PORT, Admin :$ADMIN_PORT)…"
docker compose up -d --build --wait --wait-timeout 300 2>/dev/null || docker compose up -d --build
for _ in $(seq 1 60); do
  curl -fsS "http://localhost:$API_PORT/health" >/dev/null 2>&1 && break
  sleep 2
done

echo "Reading the Demo / Development keys…"
KEYS=$(docker compose run --rm --no-deps -T bootstrap node_modules/.bin/tsx scripts/environment-keys.ts demo development)
READ=$(node -e "console.log(JSON.parse(process.argv[1]).read)" "$KEYS")
WRITE=$(node -e "console.log(JSON.parse(process.argv[1]).write)" "$KEYS")

echo "Building and loading the \"$SET\" sample set…"
pnpm -s samples:build >/dev/null
node samples/tools/load-pack.mjs "$SET" --api "http://localhost:$API_PORT" --key "$WRITE" --mode replace

cat > .env.demo <<ENV
# Written by scripts/demo-stack.sh: local demo only, not secrets worth protecting
LOOMWORK_API_URL=http://localhost:$API_PORT
LOOMWORK_READ_TOKEN=$READ
# Write key: server-side preview only, never expose to a browser
LOOMWORK_PREVIEW_TOKEN=$WRITE
LOOMWORK_SAMPLE_SET=$SET
LOOMWORK_ADMIN_URL=http://localhost:$ADMIN_PORT
# For a starter's .env: the Admin UI origin that may frame the site (preview), and where media is served
# (LOOMWORK_MEDIA_ORIGINS in the Next.js and Astro starters, LOOMWORK_MEDIA_ORIGIN in Nuxt and SvelteKit)
LOOMWORK_ADMIN_ORIGIN=http://localhost:$ADMIN_PORT
LOOMWORK_MEDIA_ORIGIN=http://localhost:$AZURITE_BLOB_PORT
ENV

cat <<MSG

Loomwork demo is running with the "$SET" sample content.
  Admin UI:  http://localhost:$ADMIN_PORT  ($LOOMWORK_ADMIN_EMAIL / $LOOMWORK_ADMIN_PASSWORD)
  API:       http://localhost:$API_PORT
  Starter settings written to .env.demo (copy them into a starter's .env)
Stop and delete it with: scripts/demo-stack.sh down
MSG
