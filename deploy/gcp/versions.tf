# Loomwork on Google Cloud: Cloud Run + Cloud SQL (PostgreSQL) + Memorystore
# (Redis) + Cloud Storage (S3 interoperability) + Secret Manager.
# Works with OpenTofu >= 1.6 and Terraform >= 1.5. No state backend is
# configured: add one (e.g. a "gcs" backend) that suits you, see README.md.

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 6.10, < 8.0"
    }
    random = {
      source  = "hashicorp/random"
      version = ">= 3.6"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}
