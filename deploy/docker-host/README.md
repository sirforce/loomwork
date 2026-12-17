# Loomwork on a single Docker host

One VM runs everything: Caddy (automatic HTTPS), the CMS API, the job worker,
the Admin UI, PostgreSQL and Valkey. Media goes to object storage you already
have (Azure Blob or any S3-compatible service). Good for small teams, agencies
and evaluation installs; see [../README.md](../README.md) for other targets.

```
Internet ──443──▶ Caddy ──▶ admin:3801   (cms.example.com)
                       └──▶ api:3800     (api.example.com, except /v2/internal/* and /metrics)
                 admin ──▶ api:3800      (compose network, incl. /v2/internal/*)
                 api, worker ──▶ postgres (2 databases), valkey ──▶ object storage
```

| File | Purpose |
|------|---------|
| `docker-compose.prod.yml` | The stack. No published database ports, restart policies, healthchecks, resource limits, log rotation, named volumes |
| `Caddyfile` | TLS + routing; blocks `/v2/internal/*` and `/metrics` on the public API host |
| `.env.example` | Every setting; copied to `.env` by `generate-secrets.sh` |
| `generate-secrets.sh` | Fills empty secrets with `openssl rand -hex 32` and appends any an older `.env` lacks (such as `COMMERCE_SECRET_KEY`); never overwrites existing values |
| `backup.sh` | `pg_dump` of both databases + Caddy data + a copy of `.env` |
| `postgres-init/` | Creates the admin database on first start |

## Requirements

- A VM with **2 vCPU / 4 GB RAM** or more (the images are built on the VM; 2 GB
  works for running but building the Admin UI needs more, add swap or build elsewhere)
  and ~20 GB disk. Ubuntu 24.04 LTS is assumed below.
- Two DNS names pointing at the VM (A/AAAA records), e.g. `cms.example.com` and
  `api.example.com`.
- Inbound TCP 80 and 443 (and UDP 443 for HTTP/3) open; nothing else.
- An object storage bucket/container for media that is **publicly readable**
  (see [Media storage](../README.md#media-storage)). Without one, set
  `STORAGE_DRIVER=none` (media uploads disabled).

## Step by step (fresh Ubuntu VM)

```bash
# 1. Docker Engine + Compose plugin (official convenience script; review it first if you prefer)
sudo apt-get update && sudo apt-get install -y ca-certificates curl git openssl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" && newgrp docker

# 2. Firewall: SSH + web only
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp
sudo ufw --force enable
# Note: ports published by Docker bypass ufw rules. This stack publishes only
# Caddy's 80/443, so that is fine; do not add `ports:` to other services.

# 3. Get the code (pin a release tag in production)
sudo mkdir -p /opt/loomwork && sudo chown "$USER" /opt/loomwork
git clone https://github.com/<org>/loomwork.git /opt/loomwork
cd /opt/loomwork/deploy/docker-host

# 4. Settings and secrets
./generate-secrets.sh          # creates .env (mode 600) with generated secrets
nano .env                      # ADMIN_DOMAIN, API_DOMAIN, ACME_EMAIL, storage, LOOMWORK_ADMIN_EMAIL

# 5. Build and start (first build takes several minutes)
docker compose -f docker-compose.prod.yml up -d --build

# 6. First super admin: the generated password is printed once
docker compose -f docker-compose.prod.yml logs bootstrap
```

Open `https://cms.example.com`, sign in, change the password. The content
delivery API is `https://api.example.com/v2/...` (API reference at `/docs`).

> `docker compose up --wait` reports an error because the one-shot
> `migrate-*` and `bootstrap` containers exit (successfully) by design. Check
> `docker compose -f docker-compose.prod.yml ps -a` instead: they should show
> `Exited (0)`, everything else `Up (healthy)`.

## Day-2 operations

```bash
alias lw='docker compose -f /opt/loomwork/deploy/docker-host/docker-compose.prod.yml'

lw ps -a                       # status and health
lw logs -f api worker admin    # logs (json-file, rotated at 5 x 10 MB per container)
lw logs --since 1h caddy       # TLS / certificate issues
lw restart worker
lw exec postgres psql -U loomwork -d loomwork_content
```

### Upgrades

```bash
cd /opt/loomwork
git fetch --tags && git checkout <new-release-tag>
cd deploy/docker-host
./backup.sh                                        # always back up first
docker compose -f docker-compose.prod.yml build    # new images
docker compose -f docker-compose.prod.yml up -d    # runs migrate-* before api/admin start
```

Migrations run on every `up` (they are no-ops when nothing changed). The API
and Admin UI only start after both migration containers exit successfully.
Expect a short interruption while the containers are replaced; for zero
downtime use one of the orchestrated targets.

Changing `ADMIN_DOMAIN` requires rebuilding the admin image (the URL is
compiled into the browser bundle): `... build admin && ... up -d`.

### Backups

`./backup.sh` writes `backups/<UTC timestamp>/` with:

- `loomwork_content.dump`, `loomwork_admin.dump` (`pg_dump --format=custom`;
  the CMS's own backups feature stores its backups in these databases too)
- `caddy-data.tgz` (certificates; re-issued automatically if lost)
- `env.backup` (**the secrets**; without `KEY_ENCRYPTION_SECRET` stored API keys cannot be decrypted)

Schedule it and ship the folder off the machine (restic, rclone, borg, or your
provider's volume snapshots), e.g. `15 3 * * * cd /opt/loomwork/deploy/docker-host && KEEP_DAYS=14 ./backup.sh >>backup.log 2>&1`.
Media is in your bucket: enable versioning there and/or replicate it.

Restore (into a stack started with the same `.env`):

```bash
lw stop api worker admin
lw exec -T postgres pg_restore -U loomwork -d loomwork_content --clean --if-exists --no-owner < backups/<ts>/loomwork_content.dump
lw exec -T postgres pg_restore -U loomwork -d loomwork_admin   --clean --if-exists --no-owner < backups/<ts>/loomwork_admin.dump
lw start api worker admin
```

### Resource limits

Defaults (`deploy.resources.limits`): API, worker and Admin UI 1 CPU / 768 MB
each, PostgreSQL 1 CPU / 1 GB, Valkey and Caddy 0.5 CPU / 256 MB. Adjust in
`docker-compose.prod.yml` for your VM size. Valkey runs with
`maxmemory-policy noeviction` (required by the job queue) and append-only
persistence.

### Scaling the worker

`docker compose -f docker-compose.prod.yml up -d --scale worker=2`. For more
than that, move to one of the orchestrated targets.

## Security notes

- Only Caddy publishes ports. PostgreSQL and Valkey are reachable only on the
  compose network; Valkey also requires a password.
- `/v2/internal/*` (provisioning, spec 049) and `/metrics` return 404 on the
  public API host. The Admin UI reaches the API directly at `http://api:3800`.
- Every secret comes from `.env`; compose refuses to start when one is missing.
- See [../README.md#security-checklist](../README.md#security-checklist).
