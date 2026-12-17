variable "region" {
  description = "AWS region, e.g. eu-west-1"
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

variable "tags" {
  description = "Extra tags for every resource"
  type        = map(string)
  default     = {}
}

# -----------------------------------------------------------------------------
# Domains and TLS
# -----------------------------------------------------------------------------
variable "admin_domain" {
  description = "Host name for the Admin UI, e.g. cms.example.com"
  type        = string
}

variable "api_domain" {
  description = "Host name for the content delivery API, e.g. api.example.com"
  type        = string
}

variable "certificate_arn" {
  description = "ACM certificate ARN (same region) covering admin_domain and api_domain"
  type        = string
}

variable "media_public_url" {
  description = "Public base URL for media (e.g. a CloudFront distribution in front of the bucket). Defaults to the bucket's virtual-hosted URL."
  type        = string
  default     = ""
}

# -----------------------------------------------------------------------------
# Network
# -----------------------------------------------------------------------------
variable "create_vpc" {
  description = "Create a VPC with public and private subnets. Set false to use existing subnets."
  type        = bool
  default     = true
}

variable "vpc_cidr" {
  description = "CIDR for the new VPC (create_vpc = true)"
  type        = string
  default     = "10.60.0.0/16"
}

variable "az_count" {
  description = "Availability zones to spread subnets over (2 minimum for the ALB and RDS)"
  type        = number
  default     = 2
}

variable "nat_gateway" {
  description = "Create one NAT gateway so tasks in private subnets can reach ECR, S3, Secrets Manager and CloudWatch. Without it, tasks run in public subnets with public IPs (inbound still limited to the ALB)."
  type        = bool
  default     = true
}

variable "vpc_id" {
  description = "Existing VPC (create_vpc = false)"
  type        = string
  default     = ""
}

variable "public_subnet_ids" {
  description = "Existing public subnets for the ALB (create_vpc = false)"
  type        = list(string)
  default     = []
}

variable "private_subnet_ids" {
  description = "Existing private subnets for tasks, RDS and ElastiCache (create_vpc = false). They need outbound internet (NAT) or VPC endpoints."
  type        = list(string)
  default     = []
}

# -----------------------------------------------------------------------------
# Images
# -----------------------------------------------------------------------------
variable "image_tag" {
  description = "Tag of the images pushed to the ECR repositories (see README)"
  type        = string
  default     = "latest"
}

variable "cpu_architecture" {
  description = "X86_64 or ARM64; must match the platform the images were built for"
  type        = string
  default     = "X86_64"

  validation {
    condition     = contains(["X86_64", "ARM64"], var.cpu_architecture)
    error_message = "Use X86_64 or ARM64."
  }
}

# -----------------------------------------------------------------------------
# Sizing
# -----------------------------------------------------------------------------
variable "app_desired_count" {
  description = "Tasks per service (api, admin). Use 0 on the first apply, before images and migrations exist."
  type        = number
  default     = 1
}

variable "worker_desired_count" {
  description = "Worker tasks (defaults to app_desired_count when null)"
  type        = number
  default     = null
}

variable "api_cpu" {
  type    = number
  default = 512
}

variable "api_memory" {
  type    = number
  default = 1024
}

variable "admin_cpu" {
  type    = number
  default = 512
}

variable "admin_memory" {
  type    = number
  default = 1024
}

variable "worker_cpu" {
  type    = number
  default = 256
}

variable "worker_memory" {
  type    = number
  default = 512
}

variable "db_instance_class" {
  description = "RDS instance class"
  type        = string
  default     = "db.t4g.micro"
}

variable "db_allocated_storage" {
  description = "RDS storage in GiB (grows automatically up to 5x)"
  type        = number
  default     = 20
}

variable "db_engine_version" {
  description = "PostgreSQL major version"
  type        = string
  default     = "16"
}

variable "db_multi_az" {
  type    = bool
  default = false
}

variable "db_backup_retention_days" {
  type    = number
  default = 7
}

variable "deletion_protection" {
  description = "Protect the database and the ALB from deletion (and take a final snapshot)"
  type        = bool
  default     = true
}

variable "cache_node_type" {
  description = "ElastiCache node type"
  type        = string
  default     = "cache.t4g.micro"
}

variable "log_retention_days" {
  type    = number
  default = 30
}

# -----------------------------------------------------------------------------
# Application settings
# -----------------------------------------------------------------------------
variable "admin_email" {
  description = "Email of the first super admin (bootstrap task)"
  type        = string
}

variable "log_level" {
  type    = string
  default = "info"
}

variable "commerce_test_only" {
  description = "true refuses live payment modes and keys (demos, shared test installs)."
  type        = bool
  default     = false
}

variable "mcp_enabled" {
  description = "true serves the MCP server for AI agents at /mcp (spec 054)."
  type        = bool
  default     = false
}

variable "rate_limit_max" {
  description = "API requests per window per client IP (the API trusts one proxy hop, the ALB, for client IPs)."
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
