# Loomwork on AWS: ECS Fargate + ALB + RDS PostgreSQL + ElastiCache (Valkey) + S3.
# Works with OpenTofu >= 1.6 and Terraform >= 1.5. No state backend is
# configured: add a backend block (S3, HTTP, ...) that suits you, see README.md.

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.80, < 7.0"
    }
    random = {
      source  = "hashicorp/random"
      version = ">= 3.6"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = merge({ Application = "loomwork", ManagedBy = "opentofu" }, var.tags)
  }
}
