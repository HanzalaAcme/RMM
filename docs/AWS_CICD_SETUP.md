# AWS CI/CD setup

The repository includes two GitHub Actions workflows:

- `RMM CI` runs the complete test suite against an ephemeral PostgreSQL 16 service, audits production dependencies, generates an SBOM, and builds the frontend on Node.js 22.
- `Deploy RMM to AWS` is a manually approved deployment that builds an immutable container image, pushes it to ECR, runs the PostgreSQL migration as a one-off ECS task, and updates the ECS service only after the migration succeeds.

## GitHub environments

Create `staging` and `production` GitHub environments. Protect `production` with required reviewers. Configure these variables in each environment:

| Name | Example | Purpose |
| --- | --- | --- |
| `AWS_REGION` | `me-central-1` | AWS region containing the workload |
| `ECR_REPOSITORY` | `acme-rmm` | Existing private ECR repository name |
| `ECS_CLUSTER` | `acme-rmm-production` | Existing ECS cluster name |
| `ECS_SERVICE` | `acme-rmm-api` | Existing ECS service name |
| `ECS_CONTAINER_NAME` | `acme-rmm` | Application container name in the task definition |
| `ECS_SUBNETS` | `subnet-aaa,subnet-bbb` | Private subnets used by the migration task |
| `ECS_SECURITY_GROUPS` | `sg-aaa` | ECS security group allowed to reach RDS |
| `APP_HEALTHCHECK_URL` | `https://rmm.example.com/api/health` | Optional public ALB health URL verified after ECS becomes stable |

Add `AWS_DEPLOY_ROLE_ARN` as an environment secret. This must be an IAM role trusted by the GitHub OIDC provider and scoped to the required ECR repository, ECS cluster/service, task roles, and CloudWatch logs. Do not store AWS access keys in GitHub.

## ECS task configuration

The existing task definition remains the source of runtime sizing, roles, logging, health checks, and secret injection. Configure at least:

- `DATABASE_URL` from AWS Secrets Manager, pointing to the private RDS/Aurora PostgreSQL endpoint.
- `PGSSL=true` and `RMM_DB_DRIVER=postgres`.
- `RMM_ALLOWED_ORIGINS` with the exact HTTPS frontend origins.
- `RMM_SETUP_TOKEN`, `RMM_CSRF_SECRET`, `RMM_LINK_SIGNING_SECRET`, webhook secrets, and provider credentials through Secrets Manager.
- `HOST=0.0.0.0`, `PORT=4141`, `RMM_SEED_DEMO=false`, and `RMM_RUNTIME_MIGRATIONS=false` as ordinary environment values. The deployment workflow runs migrations once before the service update.
- `S3_DOCUMENT_BUCKET` and `S3_REGION` when AWS document storage is enabled.

The container health endpoint is `/api/health` on port `4141`. The ALB target group must use the same port and health path. ECS tasks and RDS must remain in private subnets; only the ALB accepts public HTTPS traffic.

## First deployment

1. Apply the reviewed security baseline in `infra/aws/security`.
2. Confirm the ECR repository, ECS service, ALB/target group, RDS database, task roles, log group, and Secrets Manager entries exist.
3. Run `RMM CI` on the intended commit.
4. In GitHub Actions, run `Deploy RMM to AWS`, select `staging`, and complete application and rollback testing.
5. After approval, run the same immutable commit for `production`.

Each release is built once, pushed to ECR with the commit SHA, and deployed by immutable image digest. The workflow runs additive PostgreSQL migrations before changing the service, waits for ECS stability, optionally checks the public health URL, and restores the previous task definition if service or health verification fails. Database migrations are intentionally not reversed automatically; production migrations must remain backward-compatible with the previous application task definition.

The workflow never copies local or Neon data into RDS. Production data migration requires a separate approved, backed-up migration plan.
