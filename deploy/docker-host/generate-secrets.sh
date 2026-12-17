#!/bin/sh
# Create deploy/docker-host/.env from .env.example and fill every empty secret
# (BETTER_AUTH_SECRET, PROVISIONING_SECRET, KEY_ENCRYPTION_SECRET, JWT_SECRET,
# COMMERCE_SECRET_KEY, POSTGRES_PASSWORD, VALKEY_PASSWORD) with 32 random bytes
# in hex. A secret missing from an older .env is appended.
#
# Safe to re-run: values that are already set are never changed, because
# changing KEY_ENCRYPTION_SECRET or POSTGRES_PASSWORD later breaks a running
# install (the same goes for COMMERCE_SECRET_KEY: stored payment credentials).
#
#   ./generate-secrets.sh            # writes ./.env
#   ./generate-secrets.sh other.env  # writes another file
set -eu

cd "$(dirname "$0")"
target="${1:-.env}"

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required (apt-get install -y openssl)" >&2
  exit 1
fi

if [ ! -f "$target" ]; then
  cp .env.example "$target"
  echo "Created $target from .env.example"
fi

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
filled=""

while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    BETTER_AUTH_SECRET= | PROVISIONING_SECRET= | KEY_ENCRYPTION_SECRET= | JWT_SECRET= | COMMERCE_SECRET_KEY= | POSTGRES_PASSWORD= | VALKEY_PASSWORD=)
      key="${line%=}"
      # hex: safe inside URLs (postgresql://, redis://) without escaping
      printf '%s=%s\n' "$key" "$(openssl rand -hex 32)" >>"$tmp"
      filled="$filled $key"
      ;;
    *)
      printf '%s\n' "$line" >>"$tmp"
      ;;
  esac
done <"$target"

# Secrets added in later releases: append the ones an older .env does not have
for key in BETTER_AUTH_SECRET PROVISIONING_SECRET KEY_ENCRYPTION_SECRET JWT_SECRET COMMERCE_SECRET_KEY POSTGRES_PASSWORD VALKEY_PASSWORD; do
  if ! grep -q "^$key=" "$tmp"; then
    printf '%s=%s\n' "$key" "$(openssl rand -hex 32)" >>"$tmp"
    filled="$filled $key"
  fi
done

cat "$tmp" >"$target"
chmod 600 "$target"

if [ -n "$filled" ]; then
  echo "Generated:$filled"
else
  echo "All secrets were already set; nothing changed."
fi
echo "Now edit $target: ADMIN_DOMAIN, API_DOMAIN, ACME_EMAIL, storage, LOOMWORK_ADMIN_EMAIL."
