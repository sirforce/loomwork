# -----------------------------------------------------------------------------
# RDS PostgreSQL: one instance, two databases (content created here, admin
# created by the migrate-admin task's first run, see README "first deploy")
# -----------------------------------------------------------------------------
resource "random_password" "db" {
  length  = 40
  special = false # used inside postgresql:// URLs
}

resource "aws_db_subnet_group" "this" {
  name       = var.name
  subnet_ids = local.private_subnet_ids
}

resource "aws_db_parameter_group" "this" {
  name   = "${var.name}-pg${var.db_engine_version}"
  family = "postgres${var.db_engine_version}"

  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
}

resource "aws_db_instance" "this" {
  identifier     = var.name
  engine         = "postgres"
  engine_version = var.db_engine_version
  instance_class = var.db_instance_class

  allocated_storage     = var.db_allocated_storage
  max_allocated_storage = var.db_allocated_storage * 5
  storage_type          = "gp3"
  storage_encrypted     = true

  db_name  = "loomwork_content"
  username = "loomwork"
  password = random_password.db.result

  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.data.id]
  parameter_group_name   = aws_db_parameter_group.this.name
  publicly_accessible    = false
  multi_az               = var.db_multi_az

  backup_retention_period    = var.db_backup_retention_days
  backup_window              = "03:00-03:30"
  maintenance_window         = "sun:04:00-sun:04:30"
  auto_minor_version_upgrade = true
  copy_tags_to_snapshot      = true

  deletion_protection       = var.deletion_protection
  skip_final_snapshot       = !var.deletion_protection
  final_snapshot_identifier = var.deletion_protection ? "${var.name}-final" : null

  performance_insights_enabled = false
}

locals {
  db_host = aws_db_instance.this.address
  db_auth = "loomwork:${random_password.db.result}"

  # Prisma (API, migrations): sslmode=require encrypts without verifying the CA
  content_db_url      = "postgresql://${local.db_auth}@${local.db_host}:5432/loomwork_content?sslmode=require"
  admin_db_url_prisma = "postgresql://${local.db_auth}@${local.db_host}:5432/loomwork_admin?sslmode=require"
  # node-postgres (Admin UI runtime, bootstrap): `require` would also verify the
  # certificate against Node's CA bundle, which lacks the RDS CA. `no-verify`
  # keeps TLS on. See deploy/README.md ("App changes that would help").
  admin_db_url_pg = "postgresql://${local.db_auth}@${local.db_host}:5432/loomwork_admin?sslmode=no-verify"
}

# -----------------------------------------------------------------------------
# ElastiCache (Valkey). TLS and AUTH on; private subnets only. The API speaks
# rediss:// (see api/src/shared/redis/options.ts).
# -----------------------------------------------------------------------------
resource "random_password" "redis" {
  length  = 40
  special = false # used inside redis:// URLs
}

resource "aws_elasticache_subnet_group" "this" {
  name       = var.name
  subnet_ids = local.private_subnet_ids
}

resource "aws_elasticache_replication_group" "this" {
  replication_group_id = var.name
  description          = "Loomwork job queues and cache"
  engine               = "valkey"
  engine_version       = "8.0"
  node_type            = var.cache_node_type
  num_cache_clusters   = 1
  port                 = 6379

  subnet_group_name  = aws_elasticache_subnet_group.this.name
  security_group_ids = [aws_security_group.data.id]

  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = random_password.redis.result
  automatic_failover_enabled = false
  apply_immediately          = true
}

locals {
  redis_url = "rediss://:${random_password.redis.result}@${aws_elasticache_replication_group.this.primary_endpoint_address}:6379"
}
