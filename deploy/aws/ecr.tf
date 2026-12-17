# One repository per image (see README "Build and push the images")
locals {
  repositories = {
    api         = "api/Dockerfile, target runtime (API and worker)"
    api-migrate = "api/Dockerfile, target migrate"
    admin       = "admin/Dockerfile, target runtime"
    admin-tools = "admin/Dockerfile, target tools (migrations, bootstrap)"
  }

  image = { for k, _ in local.repositories : k => "${aws_ecr_repository.this[k].repository_url}:${var.image_tag}" }
}

resource "aws_ecr_repository" "this" {
  for_each             = local.repositories
  name                 = "${var.name}/${each.key}"
  image_tag_mutability = "MUTABLE"
  force_delete         = false

  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "this" {
  for_each   = aws_ecr_repository.this
  repository = each.value.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the 20 most recent images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 20
      }
      action = { type = "expire" }
    }]
  })
}
