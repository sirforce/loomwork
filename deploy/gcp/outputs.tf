output "admin_url" {
  description = "Admin UI URL (also the NEXT_PUBLIC_APP_URL build argument for the admin image)"
  value       = local.admin_public_url
}

output "api_url" {
  description = "Public content delivery API URL (the gateway)"
  value       = local.api_public_url
}

output "api_internal_url" {
  description = "Internal-ingress API URL (reachable only from the VPC)"
  value       = local.run_url["api"]
}

output "registry" {
  description = "Artifact Registry path; push api, api-migrate, admin, admin-tools and gateway here"
  value       = local.registry
}

output "media_bucket" {
  value = google_storage_bucket.media.name
}

output "media_public_url" {
  value = local.media_public_url
}

output "sql_instance_connection_name" {
  value = google_sql_database_instance.this.connection_name
}

output "jobs" {
  value = {
    migrate_content = "${var.name}-migrate-content"
    migrate_admin   = "${var.name}-migrate-admin"
    bootstrap       = "${var.name}-bootstrap"
  }
}
