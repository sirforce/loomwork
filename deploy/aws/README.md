# Loomwork on AWS (OpenTofu / Terraform)

ECS Fargate runs the API, the worker and the Admin UI behind an Application
Load Balancer; RDS PostgreSQL, ElastiCache (Valkey) and S3 hold the data.
Plain HCL that works with OpenTofu (MPL-2.0) and Terraform.

```
Internet ─443─▶ ALB ─┬─ host cms.example.com ─────────────────▶ admin (Fargate, :3801)
                     ├─ host api.example.com /v2/internal/*,/metrics ▶ 404
                     └─ host api.example.com ─────────────────▶ api (Fargate, :3800)
admin ──▶ http://api.loomwork.internal:3800 (Cloud Map, private; incl. /v2/internal)
api, worker ──▶ RDS PostgreSQL (loomwork_content, loomwork_admin)
            ──▶ ElastiCache Valkey      ──▶ S3 media bucket (public read)
secrets: Secrets Manager ─▶ ECS task env   logs: CloudWatch /ecs/loomwork/*
```

| File | Contents |
|------|----------|
| `network.tf` | VPC (2 AZs, public + private subnets, 1 NAT gateway, S3 gateway endpoint) or your existing subnets; security groups; Cloud Map namespace |
| `alb.tf` | ALB, HTTP→HTTPS redirect, host/path rules (blocks `/v2/internal/*` and `/metrics`) |
| `ecs.tf` | Cluster, IAM roles, log groups, task definitions (api, worker, admin, migrate-content, migrate-admin, bootstrap), services |
| `data.tf` | RDS PostgreSQL 16 (encrypted, TLS enforced, automated backups), ElastiCache Valkey 8 |
| `storage.tf` | S3 media bucket (public read of objects, versioning), IAM user + access key for the app |
| `secrets.tf` | Generated secrets and connection URLs in Secrets Manager |
| `ecr.tf` | ECR repositories `loomwork/{api,api-migrate,admin,admin-tools}` |

## Before you start

- OpenTofu ≥ 1.6 (or Terraform ≥ 1.5), AWS CLI v2, Docker with buildx.
- An **ACM certificate** in the same region covering both host names
  (`cms.example.com`, `api.example.com`), already validated.
- **State**: no backend is configured. Add one before the first apply, e.g. an
  S3 backend in `backend.tf`. The state contains every generated secret (DB
  password, app secrets, the media access key): keep it encrypted and private.

```hcl
# backend.tf (example)
terraform {
  backend "s3" {
    bucket = "my-tofu-state"
    key    = "loomwork/terraform.tfstate"
    region = "eu-west-1"
    # OpenTofu >= 1.10 / Terraform >= 1.10: use_lockfile = true
  }
}
```

## First deploy

```bash
cd deploy/aws
cp terraform.tfvars.example terraform.tfvars && $EDITOR terraform.tfvars   # app_desired_count = 0
tofu init
tofu apply                    # infrastructure, ECR, secrets; no tasks yet
```

### Build and push the images

The Admin UI bakes its public URL into the browser bundle, so build it with
your `admin_domain`. Build for the architecture you set in `cpu_architecture`
(`linux/amd64` for `X86_64`, `linux/arm64` for `ARM64`; Graviton is ~20% cheaper).

```bash
REGISTRY=$(tofu output -raw ecr_registry); TAG=2026-12-16; PLATFORM=linux/amd64
aws ecr get-login-password | docker login --username AWS --password-stdin "$REGISTRY"
cd ../..   # repository root
docker buildx build --platform $PLATFORM -f api/Dockerfile --target runtime -t $REGISTRY/loomwork/api:$TAG --push .
docker buildx build --platform $PLATFORM -f api/Dockerfile --target migrate -t $REGISTRY/loomwork/api-migrate:$TAG --push .
docker buildx build --platform $PLATFORM -f admin/Dockerfile --target runtime \
  --build-arg NEXT_PUBLIC_APP_URL=https://cms.example.com -t $REGISTRY/loomwork/admin:$TAG --push .
docker buildx build --platform $PLATFORM -f admin/Dockerfile --target tools -t $REGISTRY/loomwork/admin-tools:$TAG --push .
cd deploy/aws
```

### Migrate, start, bootstrap

```bash
CLUSTER=$(tofu output -raw cluster)
NET=$(tofu output -raw run_task_network_configuration)
run() {  # run a one-off task and wait for it
  arn=$(aws ecs run-task --cluster "$CLUSTER" --launch-type FARGATE --task-definition "$1" \
        --network-configuration "$NET" --query 'tasks[0].taskArn' --output text)
  aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$arn"
  aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$arn" --query 'tasks[0].containers[0].exitCode'
}

run loomwork-migrate-content     # exit code 0 expected
run loomwork-migrate-admin       # creates loomwork_admin on the first run

# set app_desired_count = 1 in terraform.tfvars
tofu apply                       # starts api, worker, admin

run loomwork-bootstrap           # first super admin; password printed once:
aws logs tail /ecs/loomwork/bootstrap --since 15m
```

Point both DNS names at `tofu output alb_dns_name` (CNAME, or a Route 53 alias).

## Upgrades

```bash
# build and push images with a new TAG (as above), then:
tofu apply -var image_tag=$TAG \
  -target=aws_ecs_task_definition.migrate_content -target=aws_ecs_task_definition.migrate_admin
run loomwork-migrate-content && run loomwork-migrate-admin
tofu apply -var image_tag=$TAG   # rolling update of api, worker, admin (circuit breaker rolls back on failure)
```

Set `image_tag` in `terraform.tfvars` afterwards so later applies keep it.

## Operations

- **Logs**: CloudWatch log groups `/ecs/loomwork/{api,worker,admin,migrate-*,bootstrap}`
  (`aws logs tail /ecs/loomwork/api --follow`). Container Insights is on.
- **Health**: the ALB checks `/health` (api) and `/login` (admin); ECS restarts
  unhealthy tasks. `/health/ready` also checks the database and Valkey.
- **Metrics**: `/metrics` (Prometheus) is blocked at the ALB; scrape it from
  inside the VPC (e.g. an ADOT collector sidecar or Amazon Managed Prometheus).
- **Scaling**: raise `app_desired_count` / `worker_desired_count` or add
  `aws_appautoscaling_target` policies on CPU.
- **Backups**: RDS automated backups (`db_backup_retention_days`, point-in-time
  restore) plus a final snapshot on delete when `deletion_protection = true`.
  Media: the bucket has versioning (old versions expire after 30 days); add
  replication if you need another region. See [../README.md#backups](../README.md#backups).

## Costs (rough, verify with the AWS Pricing Calculator)

Defaults in a typical region, on-demand, low traffic: ALB ~$18-25, NAT gateway
~$33 + data, Fargate (api 0.5 vCPU/1 GB, admin 0.5/1, worker 0.25/0.5) ~$40,
RDS db.t4g.micro + 20 GB ~$15-20, ElastiCache cache.t4g.micro ~$12, plus S3,
CloudWatch and Secrets Manager (~$0.40/secret) → roughly **$120-150/month**.
`nat_gateway = false` (tasks in public subnets with public IPs; inbound still
only from the ALB) saves the NAT cost; ARM64 saves ~20% on Fargate.

## Notes and limits

- **TLS to RDS**: the API and migrations use `sslmode=require` (encrypted, CA not
  verified, Prisma's default behaviour). The Admin UI uses node-postgres, where
  `require` also verifies the CA, and Node does not trust the RDS CA, so its URL
  uses `sslmode=no-verify` (still encrypted).
- **Valkey with TLS and AUTH**: ElastiCache uses in-transit encryption and an
  auth token; `REDIS_URL` is a `rediss://` URL. The cache stays in private
  subnets, reachable only from the tasks' security group.
- **S3 access key**: the storage driver needs `S3_ACCESS_KEY_ID` /
  `S3_SECRET_ACCESS_KEY`, so an IAM user with a bucket-scoped policy is created
  (rotate with `tofu apply -replace=aws_iam_access_key.media`, then redeploy).
- **Client IPs / rate limiting**: the API runs with `TRUST_PROXY=1` (the ALB
  is one hop), so per-IP rate limits and audit logs see real client IPs. Add a
  hop if you put CloudFront or another proxy in front of the ALB.
- **Commerce and MCP**: `COMMERCE_SECRET_KEY` is generated into Secrets Manager
  with the other secrets (never change it: it seals stored payment provider
  credentials); `commerce_test_only = true` refuses live payment keys (demos);
  `mcp_enabled = true` serves the MCP server at `/mcp`.
- The ECS services ignore nothing: if you change desired counts by hand or with
  autoscaling, add `lifecycle { ignore_changes = [desired_count] }`.

Validated with `tofu init -backend=false && tofu validate` and `tofu fmt -check`
(OpenTofu 1.13, hashicorp/aws 6.x); not applied against a real account by the
template authors.
