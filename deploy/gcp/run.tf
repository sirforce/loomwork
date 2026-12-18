# -----------------------------------------------------------------------------
# Cloud Run
#
#   gateway  public   Caddy (deploy/gateway): forwards to the API, 404s
#                     /v2/internal/* and /metrics
#   api      internal ingress only; reached by the gateway, Admin UI and
#                     bootstrap job through the VPC
#   admin    public   Admin UI
#   worker   worker pool (no ingress), BullMQ worker
#   jobs     migrate-content, migrate-admin, bootstrap
# -----------------------------------------------------------------------------
locals {
  api_env = {
    NODE_ENV       = "production"
    LOG_LEVEL      = var.log_level
    API_HOST       = "0.0.0.0"
    CORS_ORIGINS   = local.admin_public_url
    RATE_LIMIT_MAX = tostring(var.rate_limit_max)
    # Google's front end + the gateway: two hops before the API (client IPs)
    TRUST_PROXY        = "2"
    LEGACY_ADMIN_AUTH  = "false"
    API_PUBLIC_URL     = local.api_public_url
    ADMIN_PUBLIC_URL   = local.admin_public_url
    COMMERCE_TEST_ONLY = tostring(var.commerce_test_only)
    MCP_ENABLED        = tostring(var.mcp_enabled)
    # PREVIEW_BASE_URL is the public API (gateway) URL
    PREVIEW_BASE_URL    = "${local.api_public_url}/preview"
    STORAGE_DRIVER      = "s3"
    S3_ENDPOINT         = "https://storage.googleapis.com"
    S3_REGION           = "auto"
    S3_BUCKET           = google_storage_bucket.media.name
    S3_ACCESS_KEY_ID    = google_storage_hmac_key.media.access_id
    S3_PUBLIC_URL       = local.media_public_url
    S3_FORCE_PATH_STYLE = "true"
    # Cloud Storage's S3 API rejects the AWS SDK's default CRC checksums
    AWS_REQUEST_CHECKSUM_CALCULATION = "WHEN_REQUIRED"
    AWS_RESPONSE_CHECKSUM_VALIDATION = "WHEN_REQUIRED"
  }

  api_secret_env = {
    DATABASE_URL         = "content-db-url"
    REDIS_URL            = "redis-url"
    JWT_SECRET           = "jwt-secret"
    PROVISIONING_SECRET  = "provisioning-secret"
    COMMERCE_SECRET_KEY  = "commerce-secret-key"
    S3_SECRET_ACCESS_KEY = "s3-secret-access-key"
  }

  admin_env = merge({
    NODE_ENV            = "production"
    CMS_API_URL         = local.run_url["api"]
    NEXT_PUBLIC_APP_URL = local.admin_public_url
    BETTER_AUTH_URL     = local.admin_public_url
    ADMIN_SIGNUP        = "invite"
    EMAIL_PROVIDER      = "console"
    ENABLE_GOOGLE_AUTH  = var.google_client_id != "" ? "true" : "false"
  }, var.google_client_id != "" ? { GOOGLE_CLIENT_ID = var.google_client_id } : {})

  admin_secret_env = merge({
    DATABASE_URL          = "admin-db-url"
    BETTER_AUTH_SECRET    = "better-auth-secret"
    PROVISIONING_SECRET   = "provisioning-secret"
    KEY_ENCRYPTION_SECRET = "key-encryption-secret"
  }, var.google_client_secret != "" ? { GOOGLE_CLIENT_SECRET = "google-client-secret" } : {})

  vpc_network    = google_compute_network.this.id
  vpc_subnetwork = google_compute_subnetwork.run.id
  sql_instance   = google_sql_database_instance.this.connection_name
}

# -----------------------------------------------------------------------------
# API (internal ingress)
# -----------------------------------------------------------------------------
resource "google_cloud_run_v2_service" "api" {
  count               = var.deploy_services ? 1 : 0
  name                = "${var.name}-api"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  deletion_protection = var.deletion_protection

  template {
    service_account = google_service_account.run.email

    scaling {
      min_instance_count = var.api_min_instances
      max_instance_count = var.api_max_instances
    }

    vpc_access {
      egress = "PRIVATE_RANGES_ONLY"
      network_interfaces {
        network    = local.vpc_network
        subnetwork = local.vpc_subnetwork
      }
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [local.sql_instance]
      }
    }

    containers {
      image = local.image["api"]

      ports {
        container_port = 3800
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "1Gi"
        }
        cpu_idle = true
      }

      dynamic "env" {
        for_each = local.api_env
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = local.api_secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.this[env.value].secret_id
              version = "latest"
            }
          }
        }
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }

      startup_probe {
        http_get {
          path = "/health"
        }
        initial_delay_seconds = 5
        period_seconds        = 5
        failure_threshold     = 12
      }

      liveness_probe {
        http_get {
          path = "/health"
        }
        period_seconds = 30
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.run, google_secret_manager_secret_version.this]
}

# Ingress is internal-only, so allUsers can only reach it from inside the VPC
# (gateway, Admin UI, bootstrap job). The app authenticates requests itself.
resource "google_cloud_run_v2_service_iam_member" "api_invoker" {
  count    = var.deploy_services ? 1 : 0
  name     = google_cloud_run_v2_service.api[0].name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# -----------------------------------------------------------------------------
# Worker: a Cloud Run worker pool (no ingress, no port, always-on instances),
# made for pull-based workloads such as BullMQ.
# -----------------------------------------------------------------------------
resource "google_cloud_run_v2_worker_pool" "worker" {
  count               = var.deploy_services ? 1 : 0
  name                = "${var.name}-worker"
  location            = var.region
  deletion_protection = var.deletion_protection

  scaling {
    scaling_mode          = "MANUAL"
    manual_instance_count = var.worker_instances
  }

  template {
    service_account = google_service_account.run.email

    vpc_access {
      egress = "PRIVATE_RANGES_ONLY"
      network_interfaces {
        network    = local.vpc_network
        subnetwork = local.vpc_subnetwork
      }
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [local.sql_instance]
      }
    }

    containers {
      image   = local.image["api"]
      command = ["node", "dist/jobs/worker.js"]

      resources {
        limits = {
          cpu    = "1"
          memory = "1Gi"
        }
      }

      dynamic "env" {
        for_each = local.api_env
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = local.api_secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.this[env.value].secret_id
              version = "latest"
            }
          }
        }
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.run, google_secret_manager_secret_version.this]
}

# -----------------------------------------------------------------------------
# Admin UI (public)
# -----------------------------------------------------------------------------
resource "google_cloud_run_v2_service" "admin" {
  count               = var.deploy_services ? 1 : 0
  name                = "${var.name}-admin"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = var.deletion_protection

  template {
    service_account = google_service_account.run.email

    scaling {
      min_instance_count = var.admin_min_instances
      max_instance_count = 5
    }

    # All egress through the VPC: calls to the internal API count as internal
    vpc_access {
      egress = "ALL_TRAFFIC"
      network_interfaces {
        network    = local.vpc_network
        subnetwork = local.vpc_subnetwork
      }
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [local.sql_instance]
      }
    }

    containers {
      image = local.image["admin"]

      ports {
        container_port = 3801
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "1Gi"
        }
        cpu_idle = true
      }

      dynamic "env" {
        for_each = local.admin_env
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = local.admin_secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.this[env.value].secret_id
              version = "latest"
            }
          }
        }
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }

      startup_probe {
        http_get {
          path = "/login"
        }
        initial_delay_seconds = 5
        period_seconds        = 5
        failure_threshold     = 24
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.run, google_secret_manager_secret_version.this]
}

resource "google_cloud_run_v2_service_iam_member" "admin_public" {
  count    = var.deploy_services ? 1 : 0
  name     = google_cloud_run_v2_service.admin[0].name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# -----------------------------------------------------------------------------
# Gateway (public content delivery entry point)
# -----------------------------------------------------------------------------
resource "google_cloud_run_v2_service" "gateway" {
  count               = var.deploy_services ? 1 : 0
  name                = "${var.name}-gateway"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = var.deletion_protection

  template {
    service_account = google_service_account.run.email

    scaling {
      min_instance_count = 0
      max_instance_count = 10
    }

    vpc_access {
      egress = "ALL_TRAFFIC"
      network_interfaces {
        network    = local.vpc_network
        subnetwork = local.vpc_subnetwork
      }
    }

    containers {
      image = local.image["gateway"]

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "256Mi"
        }
        cpu_idle = true
      }

      env {
        name  = "API_UPSTREAM"
        value = google_cloud_run_v2_service.api[0].uri
      }

      startup_probe {
        http_get {
          path = "/_gateway/health"
        }
      }
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "gateway_public" {
  count    = var.deploy_services ? 1 : 0
  name     = google_cloud_run_v2_service.gateway[0].name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# -----------------------------------------------------------------------------
# Jobs: gcloud run jobs execute <name> --region <region> --wait
# -----------------------------------------------------------------------------
resource "google_cloud_run_v2_job" "migrate_content" {
  count               = var.deploy_jobs ? 1 : 0
  name                = "${var.name}-migrate-content"
  location            = var.region
  deletion_protection = false

  template {
    task_count = 1

    template {
      service_account = google_service_account.run.email
      max_retries     = 0
      timeout         = "600s"

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [local.sql_instance]
        }
      }

      containers {
        image = local.image["api-migrate"]

        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.this["content-db-url"].secret_id
              version = "latest"
            }
          }
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.run, google_secret_manager_secret_version.this]
}

resource "google_cloud_run_v2_job" "migrate_admin" {
  count               = var.deploy_jobs ? 1 : 0
  name                = "${var.name}-migrate-admin"
  location            = var.region
  deletion_protection = false

  template {
    task_count = 1

    template {
      service_account = google_service_account.run.email
      max_retries     = 0
      timeout         = "600s"

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [local.sql_instance]
        }
      }

      containers {
        image   = local.image["admin-tools"]
        command = ["node_modules/.bin/prisma"]
        args    = ["migrate", "deploy", "--config", "prisma/prisma.config.ts"]

        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.this["admin-db-url"].secret_id
              version = "latest"
            }
          }
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.run, google_secret_manager_secret_version.this]
}

resource "google_cloud_run_v2_job" "bootstrap" {
  count               = var.deploy_jobs ? 1 : 0
  name                = "${var.name}-bootstrap"
  location            = var.region
  deletion_protection = false

  template {
    task_count = 1

    template {
      service_account = google_service_account.run.email
      max_retries     = 0
      timeout         = "600s"

      # Reaches the internal API through the VPC
      vpc_access {
        egress = "ALL_TRAFFIC"
        network_interfaces {
          network    = local.vpc_network
          subnetwork = local.vpc_subnetwork
        }
      }

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [local.sql_instance]
        }
      }

      containers {
        # Default CMD of the tools target: tsx scripts/bootstrap.ts (idempotent)
        image = local.image["admin-tools"]

        dynamic "env" {
          for_each = merge(local.admin_env, {
            ADMIN_PUBLIC_URL     = local.admin_public_url
            LOOMWORK_ADMIN_EMAIL = var.admin_email
            LOOMWORK_DEMO_TENANT = "false"
          })
          content {
            name  = env.key
            value = env.value
          }
        }

        dynamic "env" {
          for_each = local.admin_secret_env
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = google_secret_manager_secret.this[env.value].secret_id
                version = "latest"
              }
            }
          }
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.run, google_secret_manager_secret_version.this]
}
