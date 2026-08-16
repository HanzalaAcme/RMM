# ACME RMM AWS Security Control Handoff

Prepared: 26 July 2026  
Scope: ACME Global Recruitment Management Module

## Executive status

The repository now contains an installable AWS perimeter and data-protection baseline in `infra/aws/security`. It is intentionally parameterized and has not been applied to an AWS account by Codex. Applying it requires the AWS team's account access, approved VPC and ALB identifiers, change window, and environment-specific review.

The application already contains security controls for authentication, role/permission checks, tenant isolation, CSRF protection, CORS allowlisting, security headers, rate limiting, audit logging, webhook verification, idempotency, and protected file download flows. The container runtime has also been hardened to run as the unprivileged `node` user.

## Repository controls ready for AWS-team deployment

| Control | Repository implementation | Activation owner |
| --- | --- | --- |
| Network firewall tiers | Separate ALB, ECS, and RDS security groups; only ALB-to-app and app-to-database paths are allowed | AWS team |
| Edge application firewall | Regional AWS WAF with AWS IP reputation, known-bad-input, common exploit, SQL injection, and IP rate-limit rules | AWS team |
| Security telemetry | WAF logging with authorization/cookie redaction and VPC Flow Logs | AWS team |
| Threat detection | Optional GuardDuty and Security Hub activation | AWS/security team |
| Document storage | Private S3 bucket, blocked public access, bucket-owner enforcement, versioning, TLS-only access, KMS encryption and rotation | AWS team |
| Container least privilege | Runtime files owned by `node`; process runs as non-root | Application/DevOps |
| Container build context | `.dockerignore` excludes secrets, local databases, logs, reports, state files, and developer metadata from image builds | Application/DevOps |
| Dependency evidence | CI performs a high-severity production dependency audit and publishes a CycloneDX SBOM artifact | Application/DevOps |
| Upload type enforcement | PDF, DOC, and DOCX uploads are checked against file signatures; mismatches are rejected and removed from temporary storage | Application/DevOps |
| Workload vulnerability scanning | Optional Amazon Inspector activation for EC2, ECR, Lambda, and Lambda code is defined in Terraform | AWS/security team |
| Upload compatibility | WAF body size rule starts in count mode so controlled CV uploads are observed before enforcement | AWS/security team |

## Controls the AWS team must install or complete

### P0 — required before production

1. **Account and organization guardrails**
   - Use separate production and non-production AWS accounts.
   - Enable AWS Organizations SCPs that deny disabling CloudTrail, GuardDuty, Security Hub, AWS Config, and public S3 protections.
   - Require MFA and SSO federation; do not issue routine IAM user access keys.

2. **Private network deployment**
   - Run ECS tasks and RDS/Aurora in private subnets.
   - Keep RDS `PubliclyAccessible=false`.
   - Use NAT or approved VPC endpoints for controlled outbound traffic.
   - Route all public traffic through an HTTPS ALB protected by WAF.
   - Validate that ECS and RDS have no public IP or direct internet route.

3. **TLS, DNS, and DDoS**
   - Provision ACM certificates and enforce TLS 1.2 or newer.
   - Redirect HTTP to HTTPS at the ALB.
   - Use Route 53 alias records.
   - Use AWS Shield Standard; assess Shield Advanced based on business impact and attack exposure.

4. **Secrets and identity**
   - Store database, SMTP, AI-provider, webhook, and signing secrets in Secrets Manager.
   - Grant ECS task roles least-privilege access to only their required secrets, S3 paths, KMS key, queues, and logs.
   - Enable automatic secret rotation where supported.
   - Configure Cognito or the approved enterprise identity provider with MFA and short-lived sessions.

5. **Database protection**
   - Enable RDS/Aurora encryption with a customer-managed KMS key.
   - Enable automated backups, point-in-time recovery, deletion protection, and an approved retention period.
   - Use SSL/TLS database connections with certificate verification.
   - Create separate migration and runtime database roles; the runtime role must not own schema objects.
   - Test restore into an isolated environment before launch.

6. **Audit and immutable logging**
   - Enable organization-wide, multi-region CloudTrail including management and selected data events.
   - Deliver logs to a dedicated, access-logged, versioned, Object-Lock protected security account bucket.
   - Enable AWS Config with conformance packs and remediation for public resources, encryption, and security-group drift.
   - Route critical alerts to the SOC/on-call channel.

7. **Build and workload security**
   - Use private ECR with immutable tags, enhanced scanning, and deployment gates for critical/high vulnerabilities.
   - Enable Inspector for supported compute and images.
   - Pin release images by digest and generate an SBOM.
   - Sign release images and verify signatures in the deployment pipeline.

8. **File-upload security**
   - The application rejects extension/content-signature mismatches, but this is not malware scanning.
   - Add malware scanning/quarantine for uploaded CVs and documents before they become downloadable.
   - Keep original uploads in a quarantine prefix and promote only clean files.
   - Alert and audit on malicious or unsupported content.

9. **Distributed runtime controls**
   - Move rate-limit and replay state from process memory to an approved shared store such as ElastiCache Redis.
   - Configure provider-specific webhook timestamp tolerance and nonce validation after each production provider is selected.
   - Preserve the existing event-id idempotency controls as a second replay-defense layer.

### P1 — complete during production hardening

- Tune WAF using sampled requests, then change safe rules from count to block.
- Evaluate AWS WAF Bot Control and Fraud Control if public applicant traffic justifies the cost.
- Add CloudWatch alarms for 4xx/5xx spikes, WAF blocks, authentication failures, ECS health, RDS capacity, backup failure, and queue backlog.
- Configure GuardDuty findings export and Security Hub standards (AWS Foundational Security Best Practices and CIS).
- Enable Macie discovery for document buckets if required by the privacy program.
- Deploy cross-region backup or disaster recovery according to agreed RTO/RPO.
- Conduct penetration testing, load testing, tenant-isolation testing, and incident-response exercises.
- Define retention/deletion schedules for candidate PII, audit evidence, backups, and WAF/flow logs.

## Required deployment sequence

1. Review and approve the Terraform plan in a staging AWS account.
2. Supply `vpc_id`, `vpc_cidr`, `alb_arn`, unique document bucket name, and environment.
3. Run `terraform init`, `terraform fmt -check`, `terraform validate`, and `terraform plan`.
4. Apply during an approved change window.
5. Attach the generated security groups to the intended ALB, ECS service, and RDS cluster.
6. Grant the ECS task role minimum S3/KMS access and configure the document bucket environment variable.
7. Verify WAF association and inspect sampled requests, especially CV uploads.
8. Run application security, API, role, tenant, and end-to-end smoke tests.
9. Capture evidence: plan/apply output, resource identifiers, screenshots, alarm tests, backup restore result, and sign-off.

## Acceptance tests

- The public internet reaches only TCP 443 on the ALB.
- ECS port 4141 is reachable only from the ALB security group.
- PostgreSQL port 5432 is reachable only from the ECS security group.
- RDS and ECS have no public address.
- WAF blocks a controlled SQL injection test and excessive request rate without blocking valid CV uploads.
- S3 rejects public access and plaintext HTTP while stored objects report KMS encryption.
- A GuardDuty/Security Hub sample finding reaches the approved alert destination.
- CloudTrail, WAF, VPC Flow Logs, application audit logs, and alarms contain no credentials or raw authorization headers.
- A backup restore succeeds and the restored application passes tenant-isolation smoke tests.

## Honest readiness statement

The repository controls are ready for AWS review and deployment, but they are not proof that the AWS environment is secured. Production readiness is achieved only after the AWS team applies the stack, completes the P0 items, validates the acceptance tests, and records accountable sign-off.
