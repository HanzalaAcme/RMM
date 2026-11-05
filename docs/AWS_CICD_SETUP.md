# AWS CI/CD setup

The repository includes two GitHub Actions workflows:

- `RMM CI` runs the complete test suite against an ephemeral PostgreSQL 16 service, audits production dependencies, generates an SBOM, and builds the frontend on Node.js 22.
- `Deploy RMM to AWS` is a manually approved deployment that builds one immutable container image, pushes it to ECR, runs the PostgreSQL migration as a one-off private ECS task, then rolls out worker, private API, and public portal services in that order.

## GitHub environments

Create `staging` and `production` GitHub environments. Protect `production` with required reviewers. Configure these variables in each environment:

| Name | Example | Purpose |
| --- | --- | --- |
| `AWS_REGION` | `eu-west-1` | Approved Ireland region; other values fail validation |
| `ECR_REPOSITORY` | `acme-rmm-production` | Terraform-created private ECR repository name |
| `ECS_CLUSTER` | `acme-rmm-production` | Existing ECS cluster name |
| `ECS_PUBLIC_SERVICE` | `acme-rmm-production-public` | Public portal ECS service |
| `ECS_PRIVATE_SERVICE` | `acme-rmm-production-private` | Private staff API ECS service |
| `ECS_WORKER_SERVICE` | `acme-rmm-production-worker` | Background worker ECS service |
| `ECS_CONTAINER_NAME` | `acme-rmm` | Application container name in the task definition |
| `ECS_SUBNETS` | `subnet-aaa,subnet-bbb` | Private subnets used by the migration task |
| `ECS_SECURITY_GROUPS` | `sg-aaa` | ECS security group allowed to reach RDS |
| `APP_HEALTHCHECK_URL` | `https://clients.example.com/api/health` | Public ALB health URL, required for production |
| `STAFF_WORKSPACE_URL` | `https://staff.example.com/` | Private staff workspace URL embedded into the public portal build |

Add `AWS_DEPLOY_ROLE_ARN` as an environment secret. This must be an IAM role trusted by the GitHub OIDC provider and scoped to the required ECR repository, ECS cluster/service, task roles, and CloudWatch logs. Do not store AWS access keys in GitHub.

## ECS task configuration

Each of the three pre-provisioned ECS task definitions remains the source of task roles, networking, logging, health checks, and secret injection. The deploy script updates the application image, runtime role, native-AWS flag, outbox-worker flag, task CPU, and task memory. It chooses 0.5 vCPU/1 GiB for the public and worker tasks and 1 vCPU/2 GiB for the private task. The approved estimate specified the three memory sizes but no CPU sizes; these selected CPU values must be reflected in a revised pricing estimate before procurement. Configure at least:

- `DATABASE_URL` from AWS Secrets Manager, pointing to the approved Single-AZ RDS PostgreSQL endpoint with a dedicated application user; Aurora is not part of this configuration. The container loads the Ireland RDS CA bundle and verifies the database certificate. Keep TLS options out of the URL so the driver's verified `PGSSL=true` setting remains authoritative.
- `PGSSL=true` and `RMM_DB_DRIVER=postgres`.
- `RMM_ALLOWED_ORIGINS` with the exact HTTPS frontend origins.
- `RMM_SETUP_TOKEN`, `RMM_CSRF_SECRET`, `RMM_LINK_SIGNING_SECRET`, webhook secrets, and provider credentials through Secrets Manager. The provided application stack creates secret shells for the first three; their versions must be entered before deploying. Add any optional webhook/provider secrets only when those integrations are approved.
- `HOST=0.0.0.0`, `PORT=4141`, `RMM_SEED_DEMO=false`, and `RMM_RUNTIME_MIGRATIONS=false` as ordinary environment values. The deployment workflow runs migrations once before the service update.
- `S3_DOCUMENT_BUCKET` and `S3_REGION` when AWS document storage is enabled.
- `EMAIL_PROVIDER=ses` and a verified `EMAIL_FROM`; the worker sends through the SES API using its task role, including attachments fetched from private S3. SMTP credentials are not needed for the approved AWS runtime.
- `RMM_RUNTIME_ROLE` is set by the deployment script to `public`, `private`, or `worker`. The public task blocks staff-only API paths. The worker serves health endpoints only and runs the SQL outbox dispatcher. Configure the public ALB to target only the public service and the private ALB to target only the private service. Never expose the private ALB through public DNS.

The worker task role needs `sqs:ReceiveMessage`, `sqs:DeleteMessage`, and `events:PutEvents` on the approved queue and bus, plus `ses:SendEmail` on the verified identity. Application task roles need scoped `s3:GetObject`/`s3:PutObject`, required KMS use, and only the model-specific Bedrock and AI-service calls they actually execute. The SQS queue requires a dead-letter queue with a redrive threshold; failures must be observed through queue age and DLQ alarms. Task execution roles need ECR pull, log delivery, and the exact Secrets Manager reads used by task definitions. These IAM grants must be tested against the deployed resources, not inferred from the BoQ.

The container health endpoint is `/api/health` on port `4141`. ALB target groups use the same port and health path. ECS tasks and RDS remain in private subnets. Only the public ALB accepts public HTTPS traffic. Private staff access needs an approved private network path, such as the planned site-to-site VPN. The worker has no ALB target group.

CloudFront must not cache `/api/*` or `/runtime-config.js`; the latter identifies the serving task's runtime role to the shared web bundle. The public task rejects `/login`, `/setup`, `/app/*`, and staff API paths, and its browser entry point redirects to client registration. Because the present build uses one web bundle for both portals, the JavaScript asset files still contain staff UI code on the public origin. No staff data is authorized by that code, but a fully private frontend asset boundary requires a separate public-only build in a later release.

## First deployment

1. Review `infra/aws/application`, set the approved Ireland DNS and account inputs, configure an encrypted remote Terraform state backend, and apply the application stack only after account/network approval. The application stack calls `infra/aws/security`; do not apply the security root separately against the same VPC, or duplicate resources may be created.
2. Delegate the public Route 53 zone, complete ACM and SES validation, create a least-privilege PostgreSQL application user, and populate the runtime secret versions. The Terraform-created ECS services have zero desired tasks until the first release.
3. Run `RMM CI` on the intended commit.
4. In GitHub Actions, run `Deploy RMM to AWS`, select `staging`, and complete application and rollback testing.
5. After approval, run the same immutable commit for `production`.

Each release is built once, pushed to ECR with the commit SHA, and deployed by immutable image digest. The workflow runs additive PostgreSQL migrations before changing the services, waits for each service to stabilize, optionally checks the public health URL, and restores the previous task definitions if service or health verification fails. Database migrations are not reversed automatically; production migrations must remain backward-compatible with the previous application task definitions.

## Scope of the approved AI estimate

The estimate includes Bedrock Anthropic and Nova models, Titan embeddings, Textract, Comprehend PII, Transcribe, SageMaker training and inference, and Bedrock AgentCore. A priced line is not proof that the corresponding application workflow is implemented or provisioned. The current code has adapters for Textract, Comprehend, Transcribe, SageMaker, and Bedrock, but the model endpoints, IAM grants, model access, and agent workflows require separate integration and acceptance testing. Do not enable an adapter simply because its BoQ line exists. The placeholder Haiku line in the estimate is not an application requirement.

## Installation boundary

`infra/aws/application` defines the VPC, two AZs of public/private/database subnets, a single NAT gateway, seven interface endpoints, public and internal ALBs, ECS/ECR, Single-AZ RDS PostgreSQL, Route 53, ACM, CloudFront, S3, SQS/DLQ, an EventBridge bus, SES identity, KMS keys, Secrets Manager secret shells, CloudWatch task logs, CloudTrail, and an AWS Config recorder. `infra/aws/security` supplies regional WAF, GuardDuty, VPC flow logs, encrypted document storage, and security groups. The code has passed offline Terraform validation, but it has not been planned or applied against an AWS account. The account, DNS delegation, private network/VPN peer, SES verification, model entitlements, actual SageMaker artifacts, and AgentCore definitions are still required. EventBridge rules, application X-Ray instrumentation, and a complete alarm/backup-restoration runbook are not presently provisioned by this stack. AWS Config allows one customer-managed recorder per account/region; staging and production should use separate AWS accounts or share account-level logging through an explicitly owned baseline.

CV text extraction and Bedrock-assisted field normalization are wired into `server/routes/candidates.routes.js`; Textract is used when local extraction fails the quality gate. Recommendation ranking can call an approved SageMaker endpoint when `SAGEMAKER_ENABLED=true` and `SAGEMAKER_ENDPOINT_NAME` are configured. Its `acme.rmm.candidate-ranking.v1` request contains numeric job-fit features only; the endpoint must return a finite score from 0 to 100. Invalid output, timeout, or provider failure falls back to the deterministic score, while hard policy failures still cap the score and a recruiter retains the decision. This code has unit tests with simulated endpoint responses, not a live model acceptance test. Comprehend PII and Transcribe remain adapters, not complete document-governance or interview-call workflows.

The worker drains SQS outbox messages to EventBridge and deletes each message only after EventBridge acknowledges it; the queue has a dead-letter queue but its redrive process still needs a runbook. This bridge carries event identifiers, not candidate payloads. SQS publication from application requests is currently best-effort and must not be treated as a guaranteed business-event delivery contract. There is no production AgentCore recruiter/scheduling agent, Titan/pgvector candidate index, SageMaker training pipeline, or Clarify/Model Monitor pipeline in the present application. Those capabilities require domain contracts, model artifacts, failure/retry policy, human approval points, and integration tests. Production acceptance must verify each against provisioned Ireland resources, rather than relying on the pricing estimate or adapter readiness checks.

The workflow never copies local or Neon data into RDS. Production data migration requires a separate approved, backed-up migration plan.
