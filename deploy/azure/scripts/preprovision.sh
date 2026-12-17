#!/bin/sh
# shellcheck source-path=SCRIPTDIR
# azd preprovision hook: generate Loomwork's secrets once and store them in the
# azd environment (.azure/<env>/.env, git-ignored). Existing values are never
# replaced: changing KEY_ENCRYPTION_SECRET or the PostgreSQL password later
# breaks a running install. Bicep writes them to Key Vault.
set -eu
cd "$(dirname "$0")"
# shellcheck source=lib.sh
. ./lib.sh

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate secrets" >&2
  exit 1
fi

for key in LOOMWORK_BETTER_AUTH_SECRET LOOMWORK_PROVISIONING_SECRET LOOMWORK_KEY_ENCRYPTION_SECRET \
  LOOMWORK_JWT_SECRET LOOMWORK_COMMERCE_SECRET_KEY LOOMWORK_POSTGRES_PASSWORD LOOMWORK_VALKEY_PASSWORD; do
  if [ -z "$(azd_get "$key")" ]; then
    # hex is safe inside postgresql:// and redis:// URLs. Azure PostgreSQL
    # passwords need 3 of 4 character classes, so that one gets an uppercase prefix.
    value="$(openssl rand -hex 32)"
    [ "$key" = LOOMWORK_POSTGRES_PASSWORD ] && value="Lw${value}"
    azd env set "$key" "$value" >/dev/null
    echo "[loomwork] generated $key"
  fi
done

if [ -z "$(azd_get LOOMWORK_ADMIN_EMAIL)" ]; then
  printf 'Email for the first Loomwork super admin: '
  read -r email
  if [ -z "$email" ]; then
    echo "An email is required (or: azd env set LOOMWORK_ADMIN_EMAIL you@example.com)" >&2
    exit 1
  fi
  azd env set LOOMWORK_ADMIN_EMAIL "$email" >/dev/null
fi
