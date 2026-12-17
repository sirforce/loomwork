data "google_project" "this" {}

locals {
  services = [
    "artifactregistry.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "redis.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "sqladmin.googleapis.com",
    "storage.googleapis.com",
  ]

  # Cloud Run URLs are deterministic: https://<service>-<project number>.<region>.run.app
  run_url          = { for s in ["api", "admin", "gateway"] : s => "https://${var.name}-${s}-${data.google_project.this.number}.${var.region}.run.app" }
  admin_public_url = var.admin_public_url != "" ? trimsuffix(var.admin_public_url, "/") : local.run_url["admin"]
  api_public_url   = var.api_public_url != "" ? trimsuffix(var.api_public_url, "/") : local.run_url["gateway"]

  registry = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.this.repository_id}"
  image = {
    for k in ["api", "api-migrate", "admin", "admin-tools", "gateway"] :
    k => "${local.registry}/${k}:${var.image_tag}"
  }
}

resource "google_project_service" "this" {
  for_each           = toset(local.services)
  service            = each.value
  disable_on_destroy = false
}

# -----------------------------------------------------------------------------
# Network: Cloud Run uses Direct VPC egress to reach Memorystore and the
# internal-only API. Private Google Access lets run.app calls stay internal;
# Cloud NAT gives the Admin UI and gateway internet access.
# -----------------------------------------------------------------------------
resource "google_compute_network" "this" {
  name                    = var.name
  auto_create_subnetworks = false
  depends_on              = [google_project_service.this]
}

resource "google_compute_subnetwork" "run" {
  name                     = "${var.name}-run"
  network                  = google_compute_network.this.id
  region                   = var.region
  ip_cidr_range            = var.subnet_cidr
  private_ip_google_access = true
}

resource "google_compute_router" "this" {
  name    = var.name
  network = google_compute_network.this.id
  region  = var.region
}

resource "google_compute_router_nat" "this" {
  name                               = var.name
  router                             = google_compute_router.this.name
  region                             = var.region
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "ALL_SUBNETWORKS_ALL_IP_RANGES"

  log_config {
    enable = true
    filter = "ERRORS_ONLY"
  }
}

# -----------------------------------------------------------------------------
# Artifact Registry
# -----------------------------------------------------------------------------
resource "google_artifact_registry_repository" "this" {
  repository_id = var.name
  location      = var.region
  format        = "DOCKER"
  description   = "Loomwork images: api, api-migrate, admin, admin-tools, gateway"

  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"

    most_recent_versions {
      keep_count = 20
    }
  }

  depends_on = [google_project_service.this]
}

# -----------------------------------------------------------------------------
# Service accounts
# -----------------------------------------------------------------------------
resource "google_service_account" "run" {
  account_id   = "${var.name}-run"
  display_name = "Loomwork Cloud Run services and jobs"
}

resource "google_project_iam_member" "run_sql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.run.email}"
}
