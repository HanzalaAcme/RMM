variable "aws_region" {
  description = "AWS region for the RMM deployment."
  type        = string
  default     = "eu-west-1"
}

variable "environment" {
  description = "Deployment environment name."
  type        = string
  default     = "staging"
}

variable "vpc_id" {
  description = "Existing VPC where ALB, ECS, and RDS will run."
  type        = string
}

variable "vpc_cidr_block" {
  description = "CIDR of the existing VPC, used for DNS egress."
  type        = string
}

variable "alb_arn" {
  description = "ARN of the public ALB, or empty when the application stack associates the Web ACL."
  type        = string
  default     = ""
}

variable "app_port" {
  description = "Backend container port."
  type        = number
  default     = 4141
}

variable "database_port" {
  description = "RDS PostgreSQL port."
  type        = number
  default     = 5432
}

variable "rate_limit_per_five_minutes" {
  description = "Maximum requests per source IP in a rolling five-minute WAF window."
  type        = number
  default     = 2000
}

variable "document_bucket_name" {
  description = "Globally unique private bucket name for CVs and recruitment documents."
  type        = string
}

variable "enable_guardduty" {
  description = "Enable a regional GuardDuty detector."
  type        = bool
  default     = true
}

variable "enable_security_hub" {
  description = "Enable AWS Security Hub in the deployment region."
  type        = bool
  default     = true
}

variable "enable_inspector" {
  description = "Enable Amazon Inspector v2 for supported EC2, ECR, and Lambda workloads. Leave false when centrally managed by AWS Organizations."
  type        = bool
  default     = false
}

variable "enable_vpc_flow_logs" {
  description = "Send rejected and accepted VPC flow logs to CloudWatch."
  type        = bool
  default     = true
}

variable "flow_log_retention_days" {
  description = "CloudWatch retention for VPC flow logs."
  type        = number
  default     = 90
}

variable "additional_tags" {
  description = "Additional tags applied to all supported resources."
  type        = map(string)
  default     = {}
}
