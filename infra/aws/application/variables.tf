variable "aws_region" {
  type    = string
  default = "eu-west-1"
  validation {
    condition     = var.aws_region == "eu-west-1"
    error_message = "The approved production region is eu-west-1 (Ireland)."
  }
}

variable "environment" {
  type    = string
  default = "production"
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "Environment must be staging or production."
  }
}

variable "vpc_cidr" {
  type    = string
  default = "10.42.0.0/16"
}

variable "public_zone_name" {
  type        = string
  description = "Delegated public DNS zone, for example acmeglobal.tech."
}

variable "public_host" {
  type        = string
  description = "Public client portal FQDN within public_zone_name."
}

variable "origin_host" {
  type        = string
  description = "Separate public ALB origin FQDN within public_zone_name; must not point to CloudFront."
}

variable "private_host" {
  type        = string
  description = "Staff workspace FQDN within public_zone_name, resolved to the internal ALB in a private hosted zone."
}

variable "document_bucket_name" {
  type        = string
  description = "Globally unique private document bucket name."
}

variable "transcript_bucket_name" {
  type        = string
  description = "Globally unique private interview transcript bucket name."
}

variable "ses_sender_email" {
  type        = string
  description = "Verified SES sender address in eu-west-1."
}

variable "bedrock_model_id" {
  type        = string
  description = "Approved Bedrock Claude model or inference profile ID."
}

variable "textract_resume_bucket_name" {
  type        = string
  default     = ""
  description = "Optional private, same-region S3 bucket for temporary Textract CV uploads."
}

variable "sagemaker_scoring_endpoint_name" {
  type        = string
  default     = ""
  description = "Optional tested ranking endpoint. Empty keeps deterministic ranking."
}

variable "vpn_customer_gateway_ip" {
  type        = string
  default     = ""
  description = "Office VPN peer public IPv4. Empty leaves the VPN uncreated pending network approval."
}

variable "vpn_bgp_asn" {
  type    = number
  default = 65000
}

variable "office_cidr" {
  type        = string
  default     = ""
  description = "Office private IPv4 CIDR permitted to reach the internal staff ALB over VPN."
}
