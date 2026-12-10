data "aws_caller_identity" "current" {}

locals {
  task_sizes = {
    public  = { cpu = 512, memory = 1024 }
    private = { cpu = 1024, memory = 2048 }
    worker  = { cpu = 512, memory = 1024 }
  }
}

resource "aws_ecr_repository" "app" {
  name                 = local.name
  image_tag_mutability = "MUTABLE"
  image_scanning_configuration { scan_on_push = true }
}
resource "aws_ecr_lifecycle_policy" "app" {
  repository = aws_ecr_repository.app.name
  policy = jsonencode({ rules = [{
    rulePriority = 1, description = "Retain 30 most recent images", selection = {
      tagStatus = "any", countType = "imageCountMoreThan", countNumber = 30
    }, action   = { type = "expire" }
  }] })
}
resource "aws_ecs_cluster" "rmm" { name = local.name }

resource "aws_cloudwatch_log_group" "task" {
  for_each          = local.task_sizes
  name              = "/ecs/${local.name}/${each.key}"
  retention_in_days = 30
}

data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}
resource "aws_iam_role" "execution" {
  name               = "${local.name}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}
resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "execution_secrets" {
  name = "${local.name}-execution-secrets"
  role = aws_iam_role.execution.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [for secret in aws_secretsmanager_secret.runtime : secret.arn] },
    { Effect = "Allow", Action = ["kms:Decrypt"], Resource = [aws_kms_key.additional["secrets"].arn] }
  ] })
}

resource "aws_iam_role" "task" {
  for_each           = local.task_sizes
  name               = "${local.name}-${each.key}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}
resource "aws_iam_role_policy" "task" {
  for_each = local.task_sizes
  role     = aws_iam_role.task[each.key].id
  name     = "${local.name}-${each.key}-access"
  policy = jsonencode({ Version = "2012-10-17", Statement = concat([
    {
      Effect   = "Allow", Action = ["s3:GetObject", "s3:PutObject"],
      Resource = ["arn:aws:s3:::${var.document_bucket_name}/tenant/*", "${aws_s3_bucket.transcripts.arn}/*"]
    },
    {
      Effect   = "Allow", Action = ["kms:Decrypt", "kms:GenerateDataKey"],
      Resource = [module.security.document_kms_key_arn]
    },
    {
      Effect   = "Allow", Action = ["ses:SendEmail"],
      Resource = [aws_sesv2_email_identity.sender.arn]
    }
    ], each.key == "worker" ? [
    { Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = [aws_sqs_queue.outbox.arn] },
    { Effect = "Allow", Action = ["events:PutEvents"], Resource = [aws_cloudwatch_event_bus.rmm.arn] }
    ] : [
    { Effect = "Allow", Action = ["sqs:SendMessage"], Resource = [aws_sqs_queue.outbox.arn] },
    { Effect = "Allow", Action = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"], Resource = [
      "arn:aws:bedrock:${var.aws_region}::foundation-model/*",
      "arn:aws:bedrock:${var.aws_region}:${data.aws_caller_identity.current.account_id}:inference-profile/*"
    ] },
    { Effect = "Allow", Action = ["textract:DetectDocumentText", "comprehend:DetectPiiEntities", "comprehend:DetectKeyPhrases", "comprehend:DetectDominantLanguage", "transcribe:StartTranscriptionJob", "transcribe:GetTranscriptionJob", "sagemaker:InvokeEndpoint"], Resource = ["*"] }
  ], each.key != "worker" && var.textract_resume_bucket_name != "" ? [
    { Effect = "Allow", Action = ["textract:StartDocumentTextDetection", "textract:GetDocumentTextDetection"], Resource = ["*"] },
    { Effect = "Allow", Action = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"], Resource = ["arn:aws:s3:::${var.textract_resume_bucket_name}/textract-resume-temp/*"] }
  ] : []) })
}

resource "aws_ecs_task_definition" "app" {
  for_each                 = local.task_sizes
  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = each.value.cpu
  memory                   = each.value.memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task[each.key].arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }
  container_definitions = jsonencode([{
    name         = "acme-rmm"
    image        = "${aws_ecr_repository.app.repository_url}:bootstrap"
    essential    = true
    portMappings = [{ containerPort = 4141, protocol = "tcp" }]
    environment = [
      { name = "NODE_ENV", value = "production" },
      { name = "HOST", value = "0.0.0.0" },
      { name = "PORT", value = "4141" },
      { name = "RMM_AWS_NATIVE_ONLY", value = "true" },
      { name = "RMM_RUNTIME_ROLE", value = each.key },
      { name = "RMM_RUNTIME_MIGRATIONS", value = "false" },
      { name = "RMM_OUTBOX_WORKER", value = each.key == "worker" ? "true" : "false" },
      { name = "RMM_DB_DRIVER", value = "postgres" },
      { name = "PGSSL", value = "true" },
      { name = "RMM_SEED_DEMO", value = "false" },
      { name = "RMM_ENABLE_DEV_AUTH", value = "false" },
      { name = "RMM_ENABLE_HEADER_SESSION", value = "false" },
      { name = "RMM_COOKIE_SECURE", value = "true" },
      { name = "AWS_REGION", value = var.aws_region },
      { name = "DOCUMENT_STORAGE_PROVIDER", value = "s3" },
      { name = "S3_DOCUMENT_BUCKET", value = var.document_bucket_name },
      { name = "S3_REGION", value = var.aws_region },
      { name = "AI_PROVIDER", value = "bedrock" },
      { name = "BEDROCK_ENABLED", value = "true" },
      { name = "BEDROCK_MODEL_ID", value = var.bedrock_model_id },
      { name = "TEXTRACT_ENABLED", value = tostring(var.textract_resume_bucket_name != "") },
      { name = "TEXTRACT_RESUME_BUCKET", value = var.textract_resume_bucket_name },
      { name = "SAGEMAKER_ENABLED", value = var.sagemaker_scoring_endpoint_name == "" ? "false" : "true" },
      { name = "SAGEMAKER_ENDPOINT_NAME", value = var.sagemaker_scoring_endpoint_name },
      { name = "SAGEMAKER_TIMEOUT_MS", value = "5000" },
      { name = "EMAIL_PROVIDER", value = "ses" },
      { name = "EMAIL_FROM", value = var.ses_sender_email },
      { name = "SQS_OUTBOX_QUEUE_URL", value = aws_sqs_queue.outbox.url },
      { name = "EVENTBRIDGE_BUS_NAME", value = aws_cloudwatch_event_bus.rmm.name },
      { name = "FRONTEND_ORIGIN", value = "https://${var.private_host}" },
      { name = "CLIENT_PORTAL_ORIGIN", value = "https://${var.public_host}" },
      { name = "RMM_ALLOWED_ORIGINS", value = "https://${var.private_host},https://${var.public_host}" }
    ]
    secrets = [
      { name = "DATABASE_URL", valueFrom = aws_secretsmanager_secret.runtime["database-url"].arn },
      { name = "RMM_CSRF_SECRET", valueFrom = aws_secretsmanager_secret.runtime["csrf-secret"].arn },
      { name = "RMM_LINK_SIGNING_SECRET", valueFrom = aws_secretsmanager_secret.runtime["link-signing-secret"].arn },
      { name = "RMM_WEBHOOK_SECRET", valueFrom = aws_secretsmanager_secret.runtime["webhook-secret"].arn },
      { name = "SESSION_SECRET", valueFrom = aws_secretsmanager_secret.runtime["session-secret"].arn },
      { name = "RMM_SETUP_TOKEN", valueFrom = aws_secretsmanager_secret.runtime["setup-token"].arn },
      { name = "RMM_ADMIN_PASSWORD", valueFrom = aws_secretsmanager_secret.runtime["admin-password"].arn }
    ]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.task[each.key].name
        awslogs-region        = var.aws_region
        awslogs-stream-prefix = "rmm"
      }
    }
    healthCheck = {
      command     = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:4141/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 30
    }
  }])
}

resource "aws_ecs_service" "app" {
  for_each        = local.task_sizes
  name            = "${local.name}-${each.key}"
  cluster         = aws_ecs_cluster.rmm.id
  task_definition = aws_ecs_task_definition.app[each.key].arn
  desired_count   = 0
  launch_type     = "FARGATE"
  network_configuration {
    subnets          = [for az in local.azs : aws_subnet.private[az].id]
    security_groups  = [module.security.ecs_security_group_id]
    assign_public_ip = false
  }
  dynamic "load_balancer" {
    for_each = each.key == "worker" ? [] : [each.key]
    content {
      target_group_arn = each.key == "public" ? aws_lb_target_group.public.arn : aws_lb_target_group.private.arn
      container_name   = "acme-rmm"
      container_port   = 4141
    }
  }
  lifecycle { ignore_changes = [task_definition, desired_count] }
  depends_on = [aws_lb_listener.public, aws_lb_listener.private, aws_iam_role_policy.execution_secrets]
}
