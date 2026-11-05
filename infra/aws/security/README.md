# ACME RMM AWS Security Baseline

This Terraform package installs the repository-owned AWS security baseline around an existing VPC and ALB in the approved Ireland region. It does not create the application VPC, subnets, ECS services, ALBs, or the Single-AZ RDS PostgreSQL instance.

## Installed controls

- ALB security group with public HTTPS ingress only.
- ECS security group accepting port 4141 only from the ALB security group.
- RDS security group accepting PostgreSQL only from the ECS security group.
- Restricted ECS egress for PostgreSQL, DNS, and TLS provider traffic.
- Regional AWS WAF on the ALB with:
  - Amazon IP reputation rules
  - known-bad-input rules
  - common web exploit rules
  - SQL injection rules
  - per-IP rate limiting
- WAF logs with Authorization and Cookie headers redacted.
- Private S3 document bucket with public access blocked, versioning, TLS enforcement, and KMS encryption.
- VPC Flow Logs.
- Optional GuardDuty and Security Hub activation.
- Optional Amazon Inspector v2 activation for EC2, ECR, Lambda, and Lambda code scanning. Keep this disabled when Inspector is centrally managed by AWS Organizations.

Repository controls complementing this stack:

- Docker build-context exclusions prevent local databases, environment files, test output, and Terraform state from entering container builds.
- CI rejects high/critical production dependency advisories and produces a retained CycloneDX SBOM.
- Uploaded PDF, DOC, and DOCX files are checked against their binary signatures before parsing or storage workflows continue.

The WAF body-size rule is initially in count mode because this application supports controlled CV/document uploads. Review sampled requests before changing that rule to block.

## Apply

```powershell
cd infra/aws/security
Copy-Item terraform.tfvars.example terraform.tfvars
# Replace all REPLACE values.
terraform init
terraform fmt -check
terraform validate
terraform plan -out security.tfplan
terraform apply security.tfplan
```

Apply to staging first. The AWS team must confirm that the supplied ALB and VPC belong to the intended account and environment before approval.

## Required attachment checks

After apply:

1. Attach `alb_security_group_id` only to the internet-facing ALB.
2. Attach `ecs_security_group_id` to the ECS service in private subnets.
3. Attach `rds_security_group_id` to RDS PostgreSQL with `PubliclyAccessible=false`.
4. Set `S3_DOCUMENT_BUCKET` to `document_bucket_name`.
5. Grant the ECS task role only the required object paths and KMS operations.
6. Confirm there is no direct route from the internet to ECS or RDS.
7. Review WAF sampled requests and CloudWatch/VPC flow logs before production.
8. If `enable_inspector=true`, confirm Inspector coverage and suppression ownership with the central security team.

## Rollback

Do not destroy security groups while workloads use them. Reattach the prior reviewed security groups and WAF Web ACL first, then remove this stack only through an approved change window.
