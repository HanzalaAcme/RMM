module "security" {
  source               = "../security"
  aws_region           = var.aws_region
  environment          = var.environment
  vpc_id               = aws_vpc.rmm.id
  vpc_cidr_block       = var.vpc_cidr
  alb_arn              = ""
  document_bucket_name = var.document_bucket_name
  enable_security_hub  = false
  enable_inspector     = false
}

resource "aws_db_subnet_group" "rmm" {
  name       = local.name
  subnet_ids = [for az in local.azs : aws_subnet.database[az].id]
}

resource "aws_db_instance" "rmm" {
  identifier                   = local.name
  engine                       = "postgres"
  engine_version               = "16"
  instance_class               = "db.t4g.medium"
  allocated_storage            = 75
  storage_type                 = "gp3"
  db_name                      = "rmm"
  username                     = "rmm_admin"
  manage_master_user_password  = true
  db_subnet_group_name         = aws_db_subnet_group.rmm.name
  vpc_security_group_ids       = [module.security.rds_security_group_id]
  publicly_accessible          = false
  multi_az                     = false
  backup_retention_period      = 7
  storage_encrypted            = true
  deletion_protection          = true
  skip_final_snapshot          = false
  final_snapshot_identifier    = "${local.name}-final"
  auto_minor_version_upgrade   = true
  performance_insights_enabled = false
}

resource "aws_s3_bucket" "transcripts" {
  bucket = var.transcript_bucket_name
}
resource "aws_s3_bucket_public_access_block" "transcripts" {
  bucket                  = aws_s3_bucket.transcripts.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_server_side_encryption_configuration" "transcripts" {
  bucket = aws_s3_bucket.transcripts.id
  rule {
    apply_server_side_encryption_by_default {
      kms_master_key_id = module.security.document_kms_key_arn
      sse_algorithm     = "aws:kms"
    }
  }
}
resource "aws_s3_bucket_versioning" "transcripts" {
  bucket = aws_s3_bucket.transcripts.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_kms_key" "additional" {
  for_each                = toset(["queue", "secrets", "logs"])
  description             = "${local.name} ${each.key} encryption"
  enable_key_rotation     = true
  deletion_window_in_days = 30
}
resource "aws_kms_alias" "additional" {
  for_each      = aws_kms_key.additional
  name          = "alias/${local.name}-${each.key}"
  target_key_id = each.value.key_id
}

resource "aws_sqs_queue" "outbox_dlq" {
  name                      = "${local.name}-outbox-dlq"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
}
resource "aws_sqs_queue" "outbox" {
  name                       = "${local.name}-outbox"
  visibility_timeout_seconds = 120
  message_retention_seconds  = 345600
  sqs_managed_sse_enabled    = true
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.outbox_dlq.arn, maxReceiveCount = 5 })
}
resource "aws_cloudwatch_metric_alarm" "outbox_dlq" {
  alarm_name          = "${local.name}-outbox-dlq-visible"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { QueueName = aws_sqs_queue.outbox_dlq.name }
}

resource "aws_cloudwatch_event_bus" "rmm" {
  name = "${local.name}-events"
}

resource "aws_sesv2_email_identity" "sender" {
  email_identity = var.ses_sender_email
}

resource "aws_secretsmanager_secret" "runtime" {
  for_each                = toset(["database-url", "csrf-secret", "link-signing-secret", "session-secret", "setup-token", "admin-password", "webhook-secret"])
  name                    = "${local.name}/${each.key}"
  recovery_window_in_days = 30
  kms_key_id              = aws_kms_key.additional["secrets"].arn
  # Values are populated after RDS creation; never put secret values in Terraform state.
}
