output "alb_dns_name" {
  description = "Point admin_domain and api_domain at this (CNAME, or Route 53 alias)"
  value       = aws_lb.this.dns_name
}

output "admin_url" {
  value = local.admin_url
}

output "api_url" {
  value = local.api_url
}

output "media_bucket" {
  value = aws_s3_bucket.media.bucket
}

output "media_public_url" {
  value = local.media_public_url
}

output "ecr_repositories" {
  description = "Push the images here (see README)"
  value       = { for k, r in aws_ecr_repository.this : k => r.repository_url }
}

output "ecr_registry" {
  value = split("/", aws_ecr_repository.this["api"].repository_url)[0]
}

output "cluster" {
  value = aws_ecs_cluster.this.name
}

output "run_task_network_configuration" {
  description = "Pass to `aws ecs run-task --network-configuration` for the one-off tasks"
  value = jsonencode({
    awsvpcConfiguration = {
      subnets        = local.task_subnet_ids
      securityGroups = [aws_security_group.tasks.id]
      assignPublicIp = local.task_public_ip ? "ENABLED" : "DISABLED"
    }
  })
}

output "one_off_task_definitions" {
  value = {
    migrate_content = aws_ecs_task_definition.migrate_content.family
    migrate_admin   = aws_ecs_task_definition.migrate_admin.family
    bootstrap       = aws_ecs_task_definition.bootstrap.family
  }
}

output "log_groups" {
  value = { for k, g in aws_cloudwatch_log_group.this : k => g.name }
}
