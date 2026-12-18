# -----------------------------------------------------------------------------
# Cloud SQL for PostgreSQL: one instance, two databases. Cloud Run connects
# through the built-in Cloud SQL connector (unix socket under /cloudsql), so
# no authorized networks are opened.
# -----------------------------------------------------------------------------
resource "random_password" "db" {
  length  = 40
  special = false # used inside postgresql:// URLs
}

resource "google_sql_database_instance" "this" {
  name                = var.name
  database_version    = var.db_version
  region              = var.region
  deletion_protection = var.deletion_protection

  settings {
    edition           = "ENTERPRISE"
    tier              = var.db_tier
    availability_type = var.db_high_availability ? "REGIONAL" : "ZONAL"
    disk_type         = "PD_SSD"
    disk_size         = var.db_disk_size_gb
    disk_autoresize   = true

    ip_configuration {
      ipv4_enabled = true # reached only through the connector (IAM + mTLS)
      ssl_mode     = "ENCRYPTED_ONLY"
    }

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
      start_time                     = "03:00"
      transaction_log_retention_days = 7

      backup_retention_settings {
        retained_backups = 14
      }
    }

    maintenance_window {
      day  = 7
      hour = 4
    }

    insights_config {
      query_insights_enabled = false
    }
  }

  depends_on = [google_project_service.this]
}

resource "google_sql_database" "content" {
  name     = "loomwork_content"
  instance = google_sql_database_instance.this.name
}

resource "google_sql_database" "admin" {
  name     = "loomwork_admin"
  instance = google_sql_database_instance.this.name
}

resource "google_sql_user" "app" {
  name     = "loomwork"
  instance = google_sql_database_instance.this.name
  password = random_password.db.result
}

locals {
  sql_socket     = "/cloudsql/${google_sql_database_instance.this.connection_name}"
  db_auth        = "loomwork:${random_password.db.result}"
  content_db_url = "postgresql://${local.db_auth}@localhost/loomwork_content?host=${local.sql_socket}"
  admin_db_url   = "postgresql://${local.db_auth}@localhost/loomwork_admin?host=${local.sql_socket}"
}

# -----------------------------------------------------------------------------
# Memorystore for Redis (BullMQ queues). AUTH and in-transit TLS on; private IP,
# VPC only. The API speaks rediss:// (see api/src/shared/redis/options.ts).
# -----------------------------------------------------------------------------
resource "google_redis_instance" "this" {
  name                    = var.name
  tier                    = "BASIC"
  memory_size_gb          = var.redis_memory_gb
  region                  = var.region
  redis_version           = "REDIS_7_2"
  authorized_network      = google_compute_network.this.id
  connect_mode            = "DIRECT_PEERING"
  auth_enabled            = true
  transit_encryption_mode = "SERVER_AUTHENTICATION"

  redis_configs = {
    maxmemory-policy = "noeviction" # required by BullMQ
  }

  depends_on = [google_project_service.this]
}

locals {
  redis_url = "rediss://:${google_redis_instance.this.auth_string}@${google_redis_instance.this.host}:${google_redis_instance.this.port}"
}
