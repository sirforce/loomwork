variable "project_id" {
  description = "Google Cloud project ID"
  type        = string
}

variable "region" {
  description = "Region for every regional resource, e.g. europe-west1"
  type        = string
}

variable "name" {
  description = "Name prefix for every resource"
  type        = string
  default     = "loomwork"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,20}$", var.name))
    error_message = "Use 2-21 lowercase letters, digits or hyphens, starting with a letter."
  }
}

# -----------------------------------------------------------------------------
# Rollout stages (see README "First deploy")
# -----------------------------------------------------------------------------
variable "deploy_jobs" {
  description = "Create the Cloud Run jobs (migrations, bootstrap). Needs the images in Artifact Registry."
  type        = bool
  default     = true
}

variable "deploy_services" {
  description = "Create the Cloud Run services (api, worker, admin, gateway). Needs the images and migrated databases."
  type        = bool
  default     = true
}

variable "image_tag" {
  description = "Tag of the images pushed to Artifact Registry"
  type        = string
  default     = "latest"
}

# -----------------------------------------------------------------------------
# URLs
# -----------------------------------------------------------------------------
variable "admin_public_url" {
  description = "URL people open the Admin UI at (custom domain). Defaults to the admin service's run.app URL. Compiled into the admin image: build with the same value."
  type        = string
  default     = ""
}

variable "api_public_url" {
  description = "Public URL of the content delivery API (custom domain). Defaults to the gateway service's run.app URL."
  type        = string
  default     = ""
}

# -----------------------------------------------------------------------------
# Network
# -----------------------------------------------------------------------------
variable "subnet_cidr" {
  description = "Subnet for Cloud Run Direct VPC egress"
  type        = string
  default     = "10.70.0.0/24"
}

# -----------------------------------------------------------------------------
# Sizing
# -----------------------------------------------------------------------------
variable "db_tier" {
  description = "Cloud SQL machine tier (Enterprise edition). db-f1-micro / db-g1-small are shared-core and have no SLA."
  type        = string
  default     = "db-g1-small"
}

variable "db_version" {
  type    = string
  default = "POSTGRES_16"
}

variable "db_disk_size_gb" {
  type    = number
  default = 10
}

variable "db_high_availability" {
  type    = bool
  default = false
}

variable "redis_memory_gb" {
  type    = number
  default = 1
}

variable "api_min_instances" {
  type    = number
  default = 1
}

variable "api_max_instances" {
  type    = number
  default = 5
}

variable "admin_min_instances" {
  description = "0 lets the Admin UI scale to zero (slower first load)"
  type        = number
  default     = 0
}

variable "worker_instances" {
  type    = number
  default = 1
}

variable "deletion_protection" {
  description = "Protect Cloud SQL and the Cloud Run services from deletion"
  type        = bool
  default     = true
}

# -----------------------------------------------------------------------------
# Application settings
# -----------------------------------------------------------------------------
variable "admin_email" {
  description = "Email of the first super admin (bootstrap job)"
  type        = string
}

variable "log_level" {
  type    = string
  default = "info"
}

variable "commerce_test_only" {
  description = "true refuses live payment modes and keys (demos, shared test installs)"
  type        = bool
  default     = false
}

variable "mcp_enabled" {
  description = "true serves the MCP server for AI agents at /mcp (spec 054)"
  type        = bool
  default     = false
}

variable "rate_limit_max" {
  description = "API requests per window per client IP (see deploy/README.md about proxies)"
  type        = number
  default     = 1000
}

variable "google_client_id" {
  description = "Optional Google sign-in for the Admin UI"
  type        = string
  default     = ""
}

variable "google_client_secret" {
  type      = string
  default   = ""
  sensitive = true
}
