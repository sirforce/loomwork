# -----------------------------------------------------------------------------
# Cloud Storage media bucket, used through the S3 interoperability API
# (STORAGE_DRIVER=s3, S3_ENDPOINT=https://storage.googleapis.com) with an HMAC
# key. Objects are publicly readable by design (see SECURITY.md).
# If an organization policy enforces public access prevention, allUsers access
# fails: put Cloud CDN / a load balancer in front, or ask for an exception.
# -----------------------------------------------------------------------------
resource "google_storage_bucket" "media" {
  name                        = "${var.project_id}-${var.name}-media"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "inherited"
  force_destroy               = false

  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      days_since_noncurrent_time = 30
    }
    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.this]
}

resource "google_storage_bucket_iam_member" "media_public_read" {
  bucket = google_storage_bucket.media.name
  role   = "roles/storage.objectViewer"
  member = "allUsers"
}

resource "google_service_account" "media" {
  account_id   = "${var.name}-media"
  display_name = "Loomwork media writer (HMAC key for S3 interoperability)"
}

resource "google_storage_bucket_iam_member" "media_writer" {
  bucket = google_storage_bucket.media.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.media.email}"
}

resource "google_storage_bucket_iam_member" "media_bucket_reader" {
  bucket = google_storage_bucket.media.name
  role   = "roles/storage.legacyBucketReader" # HeadBucket on startup
  member = "serviceAccount:${google_service_account.media.email}"
}

# Note: the HMAC secret is stored in the state file; keep state private.
resource "google_storage_hmac_key" "media" {
  service_account_email = google_service_account.media.email
}

locals {
  media_public_url = "https://storage.googleapis.com/${google_storage_bucket.media.name}"
}
