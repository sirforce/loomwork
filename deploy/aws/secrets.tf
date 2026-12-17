# -----------------------------------------------------------------------------
# Secrets Manager: generated once, injected into tasks as environment variables.
# Changing KEY_ENCRYPTION_SECRET later makes stored API keys unreadable (and
# COMMERCE_SECRET_KEY stored payment provider credentials), so the
# random values are never regenerated (ignore_changes on the secret versions).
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
      "admin-db-url"         = local.admin_db_url_prisma
      "admin-db-url-pg"      = local.admin_db_url_pg
      "s3-secret-access-key" = aws_iam_access_key.media.secret
    },
    var.google_client_secret != "" ? { "google-client-secret" = var.google_client_secret } : {}
  )
}

resource "aws_secretsmanager_secret" "this" {
  for_each                = nonsensitive(toset(keys(local.secret_values)))
  name                    = "${var.name}/${each.key}"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "this" {
  for_each      = aws_secretsmanager_secret.this
  secret_id     = each.value.id
  secret_string = local.secret_values[each.key]
}

locals {
  secret_arn = { for k, s in aws_secretsmanager_secret.this : k => s.arn }
}
