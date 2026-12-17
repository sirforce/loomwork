# -----------------------------------------------------------------------------
# Secret Manager: generated once and mounted as environment variables.
# KEY_ENCRYPTION_SECRET must never change (stored API keys become unreadable),
# nor COMMERCE_SECRET_KEY (stored payment provider credentials).
# -----------------------------------------------------------------------------
resource "random_password" "app" {
  for_each = toset(["better-auth-secret", "provisioning-secret", "key-encryption-secret", "jwt-secret", "commerce-secret-key"])
  length   = 64
  special  = false
}

locals {
  secret_values = merge(
    { for k, v in random_password.app : k => v.result },
    {
      "content-db-url"       = local.content_db_url
      "admin-db-url"         = local.admin_db_url
      "redis-url"            = local.redis_url
      "s3-secret-access-key" = google_storage_hmac_key.media.secret
    },
    var.google_client_secret != "" ? { "google-client-secret" = var.google_client_secret } : {}
  )
}

resource "google_secret_manager_secret" "this" {
  for_each  = nonsensitive(toset(keys(local.secret_values)))
  secret_id = "${var.name}-${each.key}"

  replication {
    auto {}
  }

  depends_on = [google_project_service.this]
}

resource "google_secret_manager_secret_version" "this" {
  for_each    = google_secret_manager_secret.this
  secret      = each.value.id
  secret_data = local.secret_values[each.key]
}

resource "google_secret_manager_secret_iam_member" "run" {
  for_each  = google_secret_manager_secret.this
  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.run.email}"
}
