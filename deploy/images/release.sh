#!/bin/sh
# Loomwork release tasks, run inside deploy/images/release.Dockerfile.
#
#   loomwork-release migrate     apply content + admin migrations (prisma migrate deploy)
#   loomwork-release bootstrap   create the first super admin (idempotent; needs the API up)
#   loomwork-release all         both, in that order
#
# DATABASE_URL is the content database; ADMIN_DATABASE_URL the admin database.
set -eu

: "${DATABASE_URL:?DATABASE_URL (content database) is required}"
: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL (admin database) is required}"

migrate() {
  echo "[release] migrating the content database"
  (cd /repo/api && node_modules/.bin/prisma migrate deploy)
  echo "[release] migrating the admin database"
  (cd /repo/admin && DATABASE_URL="$ADMIN_DATABASE_URL" \
    node_modules/.bin/prisma migrate deploy --config prisma/prisma.config.ts)
}

bootstrap() {
  echo "[release] running the first-run bootstrap"
  (cd /repo/admin && DATABASE_URL="$ADMIN_DATABASE_URL" \
    LOOMWORK_DEMO_TENANT="${LOOMWORK_DEMO_TENANT:-false}" \
    node_modules/.bin/tsx scripts/bootstrap.ts)
}

case "${1:-migrate}" in
  migrate) migrate ;;
  bootstrap) bootstrap ;;
  all) migrate; bootstrap ;;
  *) echo "usage: loomwork-release [migrate|bootstrap|all]" >&2; exit 64 ;;
esac
