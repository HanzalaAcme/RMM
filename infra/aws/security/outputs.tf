output "alb_security_group_id" {
  value       = aws_security_group.alb.id
  description = "Attach to the public ALB."
}

output "ecs_security_group_id" {
  value       = aws_security_group.ecs.id
  description = "Attach to ECS tasks in private subnets."
}

output "rds_security_group_id" {
  value       = aws_security_group.rds.id
  description = "Attach to private RDS/Aurora PostgreSQL."
}

output "waf_web_acl_arn" {
  value       = aws_wafv2_web_acl.rmm.arn
  description = "Regional WAF Web ACL associated with the ALB."
}

output "document_bucket_name" {
  value       = aws_s3_bucket.documents.id
  description = "Private encrypted recruitment-document bucket."
}

output "document_kms_key_arn" {
  value       = aws_kms_key.documents.arn
  description = "KMS key used for recruitment-document encryption."
}
