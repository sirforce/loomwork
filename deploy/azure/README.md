# Loomwork on Azure (Container Apps, Bicep, Azure Developer CLI)

```
Internet ─▶ loomwork-gateway (Container App, external; Caddy) ─▶ loomwork-api (internal ingress, :3800)
            404 for /v2/internal/* and /metrics                       ▲ http://loomwork-api
Internet ─▶ loomwork-admin (Container App, external, :3801) ───────────┘ (incl. /v2/internal)
loomwork-api, loomwork-worker (no ingress) ─▶ PostgreSQL Flexible Server (VNet, private; 2 databases)
                                          ─▶ loomwork-valkey (Container App, internal TCP)
                                          ─▶ Storage account, container `media` (public blob read)
secrets: Key Vault (managed identity)   images: Azure Container Registry   logs: Log Analytics
jobs: loomwork-migrate-content, loomwork-migrate-admin, loomwork-bootstrap (Container Apps Jobs)
```

**Why a gateway?** Container Apps ingress cannot block paths, and
`/v2/internal/*` must never be public. The API therefore has internal ingress
only, and the public delivery endpoint is the Caddy image from
[`../gateway`](../gateway) (0.25 vCPU). The Admin UI, the gateway and the jobs
reach the API by app name (`http://loomwork-api`) inside the environment.
Alternative: Azure Front Door with a rules engine (more cost, adds a CDN/WAF).

| Path | Contents |
|------|----------|
| `azure.yaml` | azd project: services `api`, `admin`, `gateway` (built remotely in ACR), hooks |
| `infra/main.bicep` | Subscription scope: resource group + `resources.bicep`, outputs for azd |
| `infra/resources.bicep` | Everything else (VNet, PostgreSQL, Storage, ACR, Key Vault, identity, Container Apps environment, apps, jobs) |
| `infra/main.parameters.json` | Maps azd environment values to Bicep parameters |
| `scripts/preprovision.sh` | Generates the secrets once into the azd environment |
| `scripts/predeploy.sh` | Builds the migration images (`az acr build`), runs both migration jobs |
| `scripts/postdeploy.sh` | Puts the worker on the new API image, runs the bootstrap job once |

## Requirements

- [Azure Developer CLI](https://aka.ms/azd) (`azd`) and the Azure CLI (`az`); the hooks use both.
  Sign in to both: `azd auth login` and `az login`. Hooks are POSIX `sh` (macOS,
  Linux, WSL, Git Bash), and need `openssl`.
- A subscription where you can create role assignments (Owner, or Contributor +
  User Access Administrator): the template grants its managed identity AcrPull
  and Key Vault Secrets User.
- No local Docker: images are built in Azure Container Registry.

## First deploy

```bash
cd deploy/azure
azd env new loomwork-prod                       # any name; becomes rg-loomwork-prod
azd env set LOOMWORK_ADMIN_EMAIL you@example.com
azd provision      # asks for subscription + region; generates secrets; creates the infrastructure
azd deploy         # builds images in ACR, migrates, deploys api/admin/gateway, worker, bootstrap
azd provision      # once more: adds the health probes now that the real images run
```

Use `azd provision` then `azd deploy` the first time (not `azd up`): the Admin
UI image needs its public URL (`ADMIN_PUBLIC_URL`, a provision output) at build
time. Later, `azd up` or `azd deploy` alone is fine.

The first super admin's password is printed once by the bootstrap job:

```bash
az containerapp job logs show -n loomwork-bootstrap -g rg-loomwork-prod --container bootstrap
```

`azd env get-values | grep PUBLIC_URL` shows the Admin UI and delivery API URLs.

### What the secrets are

`scripts/preprovision.sh` generates `LOOMWORK_BETTER_AUTH_SECRET`,
`LOOMWORK_PROVISIONING_SECRET`, `LOOMWORK_KEY_ENCRYPTION_SECRET`,
`LOOMWORK_JWT_SECRET`, `LOOMWORK_COMMERCE_SECRET_KEY` (seals payment provider
credentials; never change it), `LOOMWORK_POSTGRES_PASSWORD` and
`LOOMWORK_VALKEY_PASSWORD` (`openssl rand -hex 32`) once, into
`.azure/<env>/.env` (git-ignored). Bicep stores them, plus the database URLs,
the Redis URL and the storage connection string, in Key Vault; the apps read
them through their user-assigned managed identity. **Back up the azd
environment** (or the Key Vault): losing `KEY_ENCRYPTION_SECRET` makes stored
API keys unreadable. Never change it or the PostgreSQL password by editing
the azd environment after the first deploy.

## Upgrades

```bash
git pull   # or check out a release tag
cd deploy/azure && azd deploy
```

`predeploy` builds new migration images and migrates both databases **before**
azd rolls out the new API, Admin UI and gateway revisions; `postdeploy` moves
the worker to the new API image. A failed migration stops the deploy.

## Custom domains

1. `azd env set LOOMWORK_ADMIN_PUBLIC_URL https://cms.example.com` and
   `azd env set LOOMWORK_API_PUBLIC_URL https://api.example.com`, then
   `azd provision && azd deploy` (the admin image is rebuilt with the new URL;
   CORS and auth URLs follow).
2. Add the host names with free managed certificates:

```bash
az containerapp hostname add  -n loomwork-admin   -g rg-loomwork-prod --hostname cms.example.com
az containerapp hostname bind -n loomwork-admin   -g rg-loomwork-prod --hostname cms.example.com \
  --environment cae-<token> --validation-method CNAME
az containerapp hostname add  -n loomwork-gateway -g rg-loomwork-prod --hostname api.example.com
az containerapp hostname bind -n loomwork-gateway -g rg-loomwork-prod --hostname api.example.com \
  --environment cae-<token> --validation-method CNAME
```

(Create the CNAME and `asuid` TXT records the commands print first.) For a CDN
in front of media, put Azure Front Door on the storage account and set
`AZURE_STORAGE_PUBLIC_URL` accordingly.

## Operations

- **Logs**: Log Analytics workspace `log-<token>` (`ContainerAppConsoleLogs_CL`),
  or live: `az containerapp logs show -n loomwork-api -g rg-... --follow`.
- **Health**: startup/liveness probes on `/health` (api) and `/login` (admin),
  readiness on `/health/ready` (database + Valkey).
- **Metrics**: `/metrics` is not exposed (gateway returns 404; API ingress is
  internal). Scrape it from inside the environment, e.g. an OpenTelemetry
  collector container app, or Azure Monitor managed Prometheus.
- **Scaling**: API 1-5 replicas, Admin UI 1-3, gateway 1-5 (HTTP scale rule
  default); the worker runs 1 replica: raise `maxReplicas`/`minReplicas` on
  `loomwork-worker` in `resources.bicep` for more throughput.
- **Backups**: PostgreSQL automated backups (7 days by default,
  `postgresBackupRetentionDays` up to 35, point-in-time restore). Blob soft
  delete keeps deleted media for 14 days; enable versioning / object
  replication for more. See [../README.md#backups](../README.md#backups).

## Costs (rough, verify with the Azure pricing calculator)

Low traffic, one region, pay-as-you-go: PostgreSQL B1ms + 32 GB ~$15-20,
Container Apps (api 0.5 vCPU, admin 0.5, worker 0.5, gateway 0.25, valkey 0.25,
all always on) ~$60-100, Container Registry Basic ~$5, Log Analytics ~$2-10
depending on log volume, Storage/Key Vault ~$1-5 → roughly **$85-140/month**.
Setting the Admin UI and gateway `minReplicas` to 0 saves some at the cost of
cold starts.

## Valkey vs a managed Redis

The template runs Valkey as a container app (~$10/month, ephemeral: jobs still
queued when its replica restarts are lost; content and media are not affected).
The managed alternative is **Azure Managed Redis** (from ~$30-50/month; Azure
Cache for Redis is being retired). The app's Redis client does not speak TLS
yet, so a managed cache needs its non-TLS (plaintext) protocol enabled and a
private endpoint in the VNet; once `rediss://` is supported, use TLS.

## Notes and limits

- **TLS to PostgreSQL**: both URLs use `sslmode=require`. Azure's server
  certificates chain to a public root, so node-postgres (Admin UI), which also
  verifies the certificate under `require`, accepts them. If your server uses a
  different chain, use `sslmode=no-verify` in the `admin-db-url` secret.
- **Client IPs / rate limiting**: the API does not trust `X-Forwarded-For` yet,
  so its per-IP rate limit sees the gateway's address for every client. Keep
  `RATE_LIMIT_MAX` generous (default 1000/min) until that is supported.
- **Placeholders**: the first `azd provision` creates the apps with a
  placeholder image and no custom probes; the next `azd provision` after a
  deploy keeps the deployed images (`SERVICE_*_RESOURCE_EXISTS`) and adds the
  probes.
- `azd down --purge` deletes everything, including the databases and media.

Validated with `az bicep build` (Bicep 0.50, no errors or warnings); not
deployed to a real subscription by the template authors.
