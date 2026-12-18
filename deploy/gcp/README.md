# Loomwork on Google Cloud (OpenTofu / Terraform)

Cloud Run runs the API, the Admin UI, a small edge gateway and the worker
(worker pool); Cloud SQL, Memorystore and Cloud Storage hold the data.

```
Internet ─▶ gateway (Cloud Run, public; Caddy)  ─▶ api (Cloud Run, INTERNAL ingress, :3800)
            404 for /v2/internal/* and /metrics      ▲  via Direct VPC egress
Internet ─▶ admin (Cloud Run, public, :3801) ────────┘  (incl. /v2/internal)
api, worker (worker pool) ─▶ Cloud SQL PostgreSQL (unix socket connector; 2 databases)
                          ─▶ Memorystore Redis (private IP)
                          ─▶ Cloud Storage via S3 API (HMAC key; objects public)
secrets: Secret Manager    logs: Cloud Logging    images: Artifact Registry
```

**Why a gateway?** Cloud Run cannot block paths, and `/v2/internal/*` must not
be public. The API therefore accepts only internal traffic, and the public
entry point is the gateway image from [`../gateway`](../gateway) (Caddy,
~10 MB, scales to zero). The alternative is a global external Application Load
Balancer with a serverless NEG and a URL map that rejects those paths (~$18/month
more, but it also gives you Cloud CDN, Cloud Armor and custom domains in every region).

| File | Contents |
|------|----------|
| `main.tf` | APIs, VPC + subnet (Private Google Access), Cloud NAT, Artifact Registry, runtime service account |
| `data.tf` | Cloud SQL PostgreSQL 16 (Enterprise edition, PITR backups), Memorystore Redis 7.2 (AUTH on) |
| `storage.tf` | Media bucket (uniform access, `allUsers` object viewer, versioning), HMAC key |
| `secrets.tf` | Generated secrets and connection URLs in Secret Manager |
| `run.tf` | Cloud Run services (api, admin, gateway), worker pool, jobs (migrate-content, migrate-admin, bootstrap) |

## Before you start

- OpenTofu ≥ 1.6 (or Terraform ≥ 1.5), `gcloud`, Docker with buildx.
- A project with billing, and `gcloud auth application-default login` as
  someone who can create the resources above (Owner, or Editor + Security Admin).
- **State**: no backend is configured; add e.g. `backend "gcs" { bucket = "...", prefix = "loomwork" }`.
  The state contains generated secrets (DB password, HMAC secret, app secrets).
- Organization policies that can block this template: *Domain restricted
  sharing* (blocks `allUsers` on Cloud Run and the bucket) and *Enforce public
  access prevention* (bucket). Ask for exceptions, or front Cloud Run and the
  bucket with a load balancer.

## First deploy (three applies)

Cloud Run refuses to create a service or job whose image does not exist, and
the apps should only start on migrated databases.

```bash
cd deploy/gcp
cp terraform.tfvars.example terraform.tfvars && $EDITOR terraform.tfvars
tofu init

# 1. Infrastructure + registry (deploy_jobs = false, deploy_services = false)
tofu apply
```

Build and push the five images. The admin image needs its public URL at build
time: `tofu output -raw admin_url` (the run.app URL is predictable), or your
custom domain.

```bash
REG=$(tofu output -raw registry); TAG=2026-12-16; ADMIN_URL=$(tofu output -raw admin_url)
gcloud auth configure-docker "${REG%%/*}"
cd ../..   # repository root
docker buildx build --platform linux/amd64 -f api/Dockerfile --target runtime -t $REG/api:$TAG --push .
docker buildx build --platform linux/amd64 -f api/Dockerfile --target migrate -t $REG/api-migrate:$TAG --push .
docker buildx build --platform linux/amd64 -f admin/Dockerfile --target runtime \
  --build-arg NEXT_PUBLIC_APP_URL=$ADMIN_URL -t $REG/admin:$TAG --push .
docker buildx build --platform linux/amd64 -f admin/Dockerfile --target tools -t $REG/admin-tools:$TAG --push .
docker buildx build --platform linux/amd64 -t $REG/gateway:$TAG --push deploy/gateway
cd deploy/gcp
```

(Or build remotely with Cloud Build: `gcloud builds submit --tag ...` per image.)

```bash
# 2. Jobs, then migrate (set image_tag, deploy_jobs = true)
tofu apply
gcloud run jobs execute loomwork-migrate-content --region <region> --wait
gcloud run jobs execute loomwork-migrate-admin   --region <region> --wait

# 3. Services (deploy_services = true)
tofu apply

# First super admin; the password is printed once in the job's logs
gcloud run jobs execute loomwork-bootstrap --region <region> --wait
gcloud logging read 'resource.type="cloud_run_job" AND resource.labels.job_name="loomwork-bootstrap"' \
  --limit 50 --format 'value(textPayload)' --freshness 30m
```

Admin UI: `tofu output admin_url`. Delivery API: `tofu output api_url`.

## Custom domains

Set `admin_public_url` / `api_public_url`, rebuild the admin image with the new
admin URL, and map the domains: Cloud Run domain mappings (`gcloud beta run
domain-mappings create --service loomwork-admin --domain cms.example.com`; not
available in every region), or a global external Application Load Balancer with
serverless NEGs for `loomwork-admin` and `loomwork-gateway` (recommended for
production; add Cloud CDN for media by putting a backend bucket on the same LB).

## Upgrades

```bash
# push images with a new TAG, then
tofu apply -var image_tag=$TAG -target=google_cloud_run_v2_job.migrate_content -target=google_cloud_run_v2_job.migrate_admin
gcloud run jobs execute loomwork-migrate-content --region <region> --wait
gcloud run jobs execute loomwork-migrate-admin   --region <region> --wait
tofu apply -var image_tag=$TAG     # new revisions; traffic moves once they are healthy
```

## Operations

- **Logs**: Cloud Logging (`gcloud run services logs read loomwork-api --region <region>`).
- **Health**: startup/liveness probes on `/health` (api), `/login` (admin),
  `/_gateway/health` (gateway). `/health/ready` checks the database and Redis.
- **Metrics**: `/metrics` is not reachable from the internet (gateway returns
  404, API ingress is internal). Scrape it from inside the VPC, e.g. Google
  Cloud Managed Service for Prometheus with a sidecar.
- **Scaling**: `api_min_instances` / `api_max_instances`, `worker_instances`.
  The API keeps one warm instance by default; the Admin UI and gateway scale to zero.
- **Backups**: Cloud SQL daily backups (14 kept) + point-in-time recovery (7
  days). Media: bucket versioning (noncurrent versions deleted after 30 days).

## Costs (rough, verify with the Google Cloud pricing calculator)

Low traffic, one region: Cloud SQL db-g1-small ~$25-30, Memorystore Basic 1 GB
~$35, Cloud NAT ~$1-5, Cloud Run (API min 1 instance, worker pool 1 always-on
instance, admin/gateway scale to zero) ~$30-70, plus Storage, Secret Manager and
Artifact Registry (a few dollars) → roughly **$100-150/month**. `db-f1-micro`
saves ~$15 (shared core, no SLA). For an always-on worker on a budget, an
e2-small VM running the api image with `node dist/jobs/worker.js` is an option.

## Notes and limits

- **Cloud SQL connection**: `postgresql://loomwork:…@localhost/<db>?host=/cloudsql/<connection name>`;
  the built-in connector handles TLS and IAM. No authorized networks are opened.
- **Memorystore** has AUTH and in-transit TLS on (`SERVER_AUTHENTICATION`);
  `REDIS_URL` is a `rediss://` URL. Memorystore for Valkey needs Private Service
  Connect setup and is not used here.
- **Cloud Storage S3 API**: `AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED` and
  `AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED` stop the AWS SDK from sending
  checksum headers that Cloud Storage's S3 API does not accept.
- **Client IPs / rate limiting**: the API runs with `TRUST_PROXY=2` (Google's
  front end, then the gateway). Requests the Admin UI makes on a user's behalf
  count against the Admin UI's address; keep `rate_limit_max` generous or add
  Cloud Armor via a load balancer. Not validated against a live project.
- **Commerce and MCP**: `COMMERCE_SECRET_KEY` is generated into Secret Manager
  with the other secrets (never change it: it seals stored payment provider
  credentials); `commerce_test_only = true` refuses live payment keys (demos);
  `mcp_enabled = true` serves the MCP server at `/mcp`.
- **Worker pool** (`google_cloud_run_v2_worker_pool`): if your organization or
  region does not offer worker pools yet, replace it with a Cloud Run service
  (`min_instance_count = 1`, `cpu_idle = false`) that also answers on `$PORT`,
  or run the worker on a small VM.

Validated with `tofu init -backend=false && tofu validate` and `tofu fmt -check`
(OpenTofu 1.13, hashicorp/google 7.x); not applied against a real project by the
template authors.
