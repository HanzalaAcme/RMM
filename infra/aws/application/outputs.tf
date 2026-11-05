output "aws_region" {
  value = var.aws_region
}

output "public_portal_url" {
  value = "https://${var.public_host}"
}

output "private_workspace_url" {
  value = "https://${var.private_host}"
}

output "public_zone_name_servers" {
  value       = aws_route53_zone.public.name_servers
  description = "Delegate the approved domain to these name servers before certificate validation."
}

output "rds_endpoint" {
  value = aws_db_instance.rmm.endpoint
}

output "rds_master_secret_arn" {
  value       = aws_db_instance.rmm.master_user_secret[0].secret_arn
  description = "Administrative RDS secret; create a separate least-privilege application user."
}

output "runtime_secret_arns" {
  value       = { for name, secret in aws_secretsmanager_secret.runtime : name => secret.arn }
  description = "Populate every secret version outside Terraform before the first ECS deployment."
}

output "ecr_repository" {
  value = aws_ecr_repository.app.name
}

output "ecs_cluster" {
  value = aws_ecs_cluster.rmm.name
}

output "ecs_services" {
  value = { for role, service in aws_ecs_service.app : role => service.name }
}

output "ecs_private_subnet_ids" {
  value = [for az in local.azs : aws_subnet.private[az].id]
}

output "ecs_security_group_id" {
  value = module.security.ecs_security_group_id
}

output "outbox_queue_url" {
  value = aws_sqs_queue.outbox.url
}

output "eventbridge_bus_name" {
  value = aws_cloudwatch_event_bus.rmm.name
}
