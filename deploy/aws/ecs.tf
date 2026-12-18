# -----------------------------------------------------------------------------
# ECS Fargate: services api, worker, admin; one-off tasks migrate-content,
# migrate-admin, bootstrap (run them with `aws ecs run-task`, see README).
# -----------------------------------------------------------------------------
resource "aws_ecs_cluster" "this" {
  name = var.name

  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "this" {
  for_each          = toset(["api", "worker", "admin", "migrate-content", "migrate-admin", "bootstrap"])
  name              = "/ecs/${var.name}/${each.key}"
  retention_in_days = var.log_retention_days
}

# Execution role: pull images, write logs, read the secrets
data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" {
  name               = "${var.name}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution_managed" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "execution_secrets" {
  name = "read-loomwork-secrets"
  role = aws_iam_role.execution.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = values(local.secret_arn)
    }]
  })
}

# Task role: the app itself needs no AWS permissions today (S3 uses an access
# key). Kept separate so ECS Exec or future IAM-based storage can be added.
resource "aws_iam_role" "task" {
  name               = "${var.name}-ecs-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

locals {
  admin_url = "https://${var.admin_domain}"
  api_url   = "https://${var.api_domain}"

  # Admin UI -> API over the private network (Cloud Map DNS)
  private_api_url = "http://api.${local.private_dns_domain}:3800"

  api_environment = [
    { name = "NODE_ENV", value = "production" },
    { name = "LOG_LEVEL", value = var.log_level },
    { name = "API_HOST", value = "0.0.0.0" },
    { name = "API_PORT", value = "3800" },
    { name = "REDIS_URL", value = local.redis_url },
    { name = "CORS_ORIGINS", value = local.admin_url },
    { name = "PREVIEW_BASE_URL", value = "${local.api_url}/preview" },
    { name = "API_PUBLIC_URL", value = local.api_url },
    { name = "ADMIN_PUBLIC_URL", value = local.admin_url },
    # The ALB is one proxy hop: real client IPs for rate limits and audit logs
    { name = "TRUST_PROXY", value = "1" },
    # Legacy /v2/admin/auth login routes stay off; /metrics is 404 unless METRICS_TOKEN is set
    { name = "LEGACY_ADMIN_AUTH", value = "false" },
    { name = "COMMERCE_TEST_ONLY", value = tostring(var.commerce_test_only) },
    { name = "MCP_ENABLED", value = tostring(var.mcp_enabled) },
    { name = "RATE_LIMIT_MAX", value = tostring(var.rate_limit_max) },
    { name = "STORAGE_DRIVER", value = "s3" },
    { name = "S3_REGION", value = var.region },
    { name = "S3_BUCKET", value = aws_s3_bucket.media.bucket },
    { name = "S3_ACCESS_KEY_ID", value = aws_iam_access_key.media.id },
    { name = "S3_PUBLIC_URL", value = local.media_public_url },
  ]

  api_secrets = [
    { name = "DATABASE_URL", valueFrom = local.secret_arn["content-db-url"] },
    { name = "JWT_SECRET", valueFrom = local.secret_arn["jwt-secret"] },
    { name = "PROVISIONING_SECRET", valueFrom = local.secret_arn["provisioning-secret"] },
    { name = "COMMERCE_SECRET_KEY", valueFrom = local.secret_arn["commerce-secret-key"] },
    { name = "S3_SECRET_ACCESS_KEY", valueFrom = local.secret_arn["s3-secret-access-key"] },
  ]

  admin_environment = concat([
    { name = "NODE_ENV", value = "production" },
    { name = "PORT", value = "3801" },
    { name = "CMS_API_URL", value = local.private_api_url },
    { name = "NEXT_PUBLIC_APP_URL", value = local.admin_url },
    { name = "BETTER_AUTH_URL", value = local.admin_url },
    # Invitation-only by default; set ADMIN_SIGNUP=open only when anyone may register
    { name = "ADMIN_SIGNUP", value = "invite" },
    { name = "EMAIL_PROVIDER", value = "console" },
    { name = "ENABLE_GOOGLE_AUTH", value = var.google_client_id != "" ? "true" : "false" },
    ], var.google_client_id != "" ? [
    { name = "GOOGLE_CLIENT_ID", value = var.google_client_id },
  ] : [])

  admin_secrets = concat([
    { name = "DATABASE_URL", valueFrom = local.secret_arn["admin-db-url-pg"] },
    { name = "BETTER_AUTH_SECRET", valueFrom = local.secret_arn["better-auth-secret"] },
    { name = "PROVISIONING_SECRET", valueFrom = local.secret_arn["provisioning-secret"] },
    { name = "KEY_ENCRYPTION_SECRET", valueFrom = local.secret_arn["key-encryption-secret"] },
    ], var.google_client_secret != "" ? [
    { name = "GOOGLE_CLIENT_SECRET", valueFrom = local.secret_arn["google-client-secret"] },
  ] : [])

  log_config = {
    for k, g in aws_cloudwatch_log_group.this : k => {
      logDriver = "awslogs"
      options = {
        awslogs-group         = g.name
        awslogs-region        = var.region
        awslogs-stream-prefix = k
      }
    }
  }

  runtime_platform = {
    operating_system_family = "LINUX"
    cpu_architecture        = var.cpu_architecture
  }
}

# -----------------------------------------------------------------------------
# Task definitions
# -----------------------------------------------------------------------------
resource "aws_ecs_task_definition" "api" {
  family                   = "${var.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = local.runtime_platform.operating_system_family
    cpu_architecture        = local.runtime_platform.cpu_architecture
  }

  container_definitions = jsonencode([{
    name             = "api"
    image            = local.image["api"]
    essential        = true
    portMappings     = [{ containerPort = 3800, protocol = "tcp" }]
    environment      = local.api_environment
    secrets          = local.api_secrets
    logConfiguration = local.log_config["api"]
    healthCheck = {
      command     = ["CMD-SHELL", "wget -qO- http://127.0.0.1:3800/health >/dev/null || exit 1"]
      interval    = 15
      timeout     = 5
      retries     = 3
      startPeriod = 30
    }
  }])
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${var.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.worker_cpu
  memory                   = var.worker_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = local.runtime_platform.operating_system_family
    cpu_architecture        = local.runtime_platform.cpu_architecture
  }

  container_definitions = jsonencode([{
    name             = "worker"
    image            = local.image["api"]
    essential        = true
    command          = ["node", "dist/jobs/worker.js"]
    environment      = local.api_environment
    secrets          = local.api_secrets
    logConfiguration = local.log_config["worker"]
  }])
}

resource "aws_ecs_task_definition" "admin" {
  family                   = "${var.name}-admin"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.admin_cpu
  memory                   = var.admin_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = local.runtime_platform.operating_system_family
    cpu_architecture        = local.runtime_platform.cpu_architecture
  }

  container_definitions = jsonencode([{
    name             = "admin"
    image            = local.image["admin"]
    essential        = true
    portMappings     = [{ containerPort = 3801, protocol = "tcp" }]
    environment      = local.admin_environment
    secrets          = local.admin_secrets
    logConfiguration = local.log_config["admin"]
    healthCheck = {
      command     = ["CMD-SHELL", "wget -qO- http://127.0.0.1:3801/login >/dev/null || exit 1"]
      interval    = 15
      timeout     = 5
      retries     = 3
      startPeriod = 40
    }
  }])
}

resource "aws_ecs_task_definition" "migrate_content" {
  family                   = "${var.name}-migrate-content"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = local.runtime_platform.operating_system_family
    cpu_architecture        = local.runtime_platform.cpu_architecture
  }

  container_definitions = jsonencode([{
    name             = "migrate-content"
    image            = local.image["api-migrate"]
    essential        = true
    secrets          = [{ name = "DATABASE_URL", valueFrom = local.secret_arn["content-db-url"] }]
    logConfiguration = local.log_config["migrate-content"]
  }])
}

resource "aws_ecs_task_definition" "migrate_admin" {
  family                   = "${var.name}-migrate-admin"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = local.runtime_platform.operating_system_family
    cpu_architecture        = local.runtime_platform.cpu_architecture
  }

  container_definitions = jsonencode([{
    name      = "migrate-admin"
    image     = local.image["admin-tools"]
    essential = true
    command   = ["node_modules/.bin/prisma", "migrate", "deploy", "--config", "prisma/prisma.config.ts"]
    # Prisma creates loomwork_admin on the first run if it does not exist
    secrets          = [{ name = "DATABASE_URL", valueFrom = local.secret_arn["admin-db-url"] }]
    logConfiguration = local.log_config["migrate-admin"]
  }])
}

resource "aws_ecs_task_definition" "bootstrap" {
  family                   = "${var.name}-bootstrap"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = local.runtime_platform.operating_system_family
    cpu_architecture        = local.runtime_platform.cpu_architecture
  }

  container_definitions = jsonencode([{
    name      = "bootstrap"
    image     = local.image["admin-tools"]
    essential = true
    # Default CMD of the tools target: tsx scripts/bootstrap.ts (idempotent)
    environment = concat(local.admin_environment, [
      { name = "ADMIN_PUBLIC_URL", value = local.admin_url },
      { name = "LOOMWORK_ADMIN_EMAIL", value = var.admin_email },
      { name = "LOOMWORK_DEMO_TENANT", value = "false" },
    ])
    secrets          = local.admin_secrets
    logConfiguration = local.log_config["bootstrap"]
  }])
}

# -----------------------------------------------------------------------------
# Services
# -----------------------------------------------------------------------------
resource "aws_ecs_service" "api" {
  name                   = "api"
  cluster                = aws_ecs_cluster.this.id
  task_definition        = aws_ecs_task_definition.api.arn
  desired_count          = var.app_desired_count
  launch_type            = "FARGATE"
  propagate_tags         = "SERVICE"
  enable_execute_command = false

  network_configuration {
    subnets          = local.task_subnet_ids
    security_groups  = [aws_security_group.tasks.id]
    assign_public_ip = local.task_public_ip
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3800
  }

  service_registries {
    registry_arn = aws_service_discovery_service.api.arn
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  health_check_grace_period_seconds = 60
  depends_on                        = [aws_lb_listener_rule.api]
}

resource "aws_ecs_service" "worker" {
  name            = "worker"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.worker.arn
  desired_count   = coalesce(var.worker_desired_count, var.app_desired_count)
  launch_type     = "FARGATE"
  propagate_tags  = "SERVICE"

  network_configuration {
    subnets          = local.task_subnet_ids
    security_groups  = [aws_security_group.tasks.id]
    assign_public_ip = local.task_public_ip
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
}

resource "aws_ecs_service" "admin" {
  name            = "admin"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.admin.arn
  desired_count   = var.app_desired_count
  launch_type     = "FARGATE"
  propagate_tags  = "SERVICE"

  network_configuration {
    subnets          = local.task_subnet_ids
    security_groups  = [aws_security_group.tasks.id]
    assign_public_ip = local.task_public_ip
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.admin.arn
    container_name   = "admin"
    container_port   = 3801
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  health_check_grace_period_seconds = 90
  depends_on                        = [aws_lb_listener_rule.admin]
}
