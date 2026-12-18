#!/bin/sh
# Back up a single-host Loomwork install.
#
#   ./backup.sh                 # writes ./backups/<timestamp>/
#   BACKUP_DIR=/mnt/backups KEEP_DAYS=14 ./backup.sh
#
# What it saves:
#   - both PostgreSQL databases (pg_dump custom format; includes the CMS's own
#     backups, which are stored in the database)
#   - the Caddy data volume (TLS certificates and ACME account)
#   - a copy of .env (the secrets; KEY_ENCRYPTION_SECRET is needed to read
#     stored API keys after a restore). The copy is plaintext next to the dumps:
#     protect BACKUP_DIR the same way you protect .env (mode 700; encrypt at rest
#     if the disk is shared). Loomwork does not encrypt these files itself.
# Media lives in your object storage; back that up with the provider's tools
# (versioning / replication / rclone sync). Valkey only holds queued jobs.
# CMS on-demand / nightly packages are content-only and separate from this script.
#
# Copy the result off the machine (rclone, restic, borg, provider snapshots).
# Cron example (daily at 03:15):
#   15 3 * * * cd /opt/loomwork/deploy/docker-host && ./backup.sh >>backup.log 2>&1
set -eu

cd "$(dirname "$0")"
compose="docker compose -f docker-compose.prod.yml"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
root="${BACKUP_DIR:-./backups}"
out="$root/$stamp"
mkdir -p "$out"
chmod 700 "$root" "$out"

# Read only the keys we need (sourcing .env could run arbitrary text)
env_get() { sed -n "s/^$1=//p" .env | tail -n 1; }
user="$(env_get POSTGRES_USER)"; user="${user:-loomwork}"
content_db="$(env_get CONTENT_DB_NAME)"; content_db="${content_db:-loomwork_content}"
admin_db="$(env_get ADMIN_DB_NAME)"; admin_db="${admin_db:-loomwork_admin}"

for db in "$content_db" "$admin_db"; do
  echo "[backup] pg_dump $db"
  $compose exec -T postgres pg_dump -U "$user" -d "$db" --format=custom --no-owner >"$out/$db.dump"
done

echo "[backup] caddy data volume"
docker run --rm -v "${COMPOSE_PROJECT_NAME:-loomwork}_caddy-data":/data:ro -v "$(cd "$out" && pwd):/backup" alpine \
  tar czf /backup/caddy-data.tgz -C /data .

cp .env "$out/env.backup"
chmod 600 "$out"/*

if [ -n "${KEEP_DAYS:-}" ]; then
  find "$root" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP_DAYS" -exec rm -rf {} +
fi

echo "[backup] done: $out"
ls -lh "$out"
