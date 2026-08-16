# ACME RMM AWS + Bedrock Deployment Runbook

This runbook implements the AWS-first direction: AWS hosts runtime/data/storage/queueing/scheduling, Amazon Bedrock becomes the production AI provider, and the PDF-required Microsoft integrations remain available as external provider adapters for Entra ID, Outlook/Graph mail, Outlook calendar, Teams meetings, and SharePoint repositories.

## Gate 0 - Baseline

- Run `npm run build`.
- Run targeted API/security tests before migration.
- Back up the current local SQLite database before any approved data-copy step.
- Inventory current environment variables and remove any production secrets from local files.

## Gate 1 - Backend Container

- Build the backend image from `Dockerfile`.
- The container exposes `PORT=4141`.
- ECS/ALB health check path: `/api/health`.
- Required runtime secrets must come from AWS Secrets Manager, not committed `.env` files.

## Gate 2 - AWS Foundation

Provision staging first:

- VPC with public ALB subnets and private ECS/RDS subnets.
- ECR repository for backend images.
- ECS Fargate service behind an Application Load Balancer.
- RDS PostgreSQL or Aurora PostgreSQL in private subnets.
- S3 static frontend bucket and CloudFront distribution.
- Private S3 document bucket for CVs, offers, invoices and onboarding files.
- AWS WAF on CloudFront/ALB.
- CloudWatch logs, metrics and alarms.
- SQS queues for outbox/notifications/AI jobs.
- EventBridge schedules for reminders.
- KMS keys for RDS, S3, Secrets Manager and logs.

## Gate 3 - Required Runtime Configuration

Set these through ECS task env/secrets:

```env
NODE_ENV=production
PORT=4141
RMM_DB_DRIVER=postgres
DATABASE_URL=<Secrets Manager RDS URL>
PGSSL=true
SESSION_SECRET=<Secrets Manager>
RMM_CSRF_SECRET=<Secrets Manager>
RMM_COOKIE_SECURE=true
RMM_COOKIE_SAME_SITE=lax
RMM_ALLOWED_ORIGINS=https://staging-rmm.acmeglobal.tech,https://staging-clients.acmeglobal.tech
FRONTEND_ORIGIN=https://staging-rmm.acmeglobal.tech
DOCUMENT_STORAGE_PROVIDER=s3
AWS_REGION=me-central-1
S3_DOCUMENT_BUCKET=<private document bucket>
AI_PROVIDER=bedrock
BEDROCK_ENABLED=true
BEDROCK_MODEL_ID=<approved Bedrock model>
BEDROCK_GUARDRAIL_ID=<optional approved guardrail>
SQS_OUTBOX_QUEUE_URL=<staging outbox queue>
CLOUDWATCH_LOG_GROUP=<backend log group>
COGNITO_USER_POOL_ID=<staff Cognito pool>
COGNITO_CLIENT_ID=<staff app client>
CLIENT_COGNITO_USER_POOL_ID=<client Cognito pool>
CLIENT_COGNITO_CLIENT_ID=<client app client>
EVENTBRIDGE_BUS_NAME=<staging event bus>
MICROSOFT_TENANT_ID=<Microsoft tenant if Graph/Entra is used>
MICROSOFT_CLIENT_ID=<Microsoft app registration>
MICROSOFT_CLIENT_SECRET=<Secrets Manager or certificate reference>
MICROSOFT_REDIRECT_URI=https://staging-rmm.acmeglobal.tech/auth/callback/microsoft
GRAPH_WEBHOOK_SECRET=<Secrets Manager>
SHAREPOINT_SITE_ID=<optional SharePoint site id>
SHAREPOINT_LIBRARY_ID=<optional SharePoint library id>
```

## Gate 4 - Database Migration

- Keep SQLite as the local database.
- Refresh the committed RDS schema with `npm run schema:postgres`.
- Review the AWS RDS/Aurora PostgreSQL schema with `npm run migrate:postgres:dry-run`.
- Run schema migrations against staging RDS only after credentials and network access are approved.
- Copy only approved data.
- Validate record counts for requisitions, candidates, applications, interviews, offers, planner records and all `service_` tables.
- Validate no orphaned `service_requirements`, `service_assignments`, `service_client_submissions`, placement, invoice, payment or collection rows.

## Gate 5 - Frontend Deployment

- Run `npm run build`.
- Upload `dist/` to the S3 frontend bucket.
- Invalidate CloudFront.
- Confirm both portals load:
  - RMM: `https://staging-rmm.acmeglobal.tech`
  - Client portal: `https://staging-clients.acmeglobal.tech`

## Gate 6 - Provider Validation

- Bedrock:
  - Validate CV parsing on clean PDF/DOCX.
  - Validate JD analysis, candidate summary and client submission summary.
  - Confirm provider/audit logs show model ID and prompt path.
- AWS workflow providers:
  - Validate staff/client authentication through Cognito or the approved AWS identity path.
  - Validate email send through SMTP/SendGrid/SES fallback.
  - Validate reminders and scheduled workflow events through EventBridge by invoking `GET /api/cron/dispatch` every 15 minutes with `Authorization: Bearer ${CRON_SECRET}`.
  - Validate outbox processing through SQS.
- Microsoft provider adapters retained from the PDF:
  - Validate Entra staff login only if ACME chooses Microsoft identity federation.
  - Validate Graph Mail from the approved mailbox.
  - Validate Outlook calendar availability and interview event creation.
  - Validate Teams meeting link creation.
  - Validate SharePoint repository read access if resume repositories remain in Microsoft 365.
- S3:
  - Upload CV and confirm it is private.
  - Download only through backend-authorized signed URL.

## Gate 7 - Workflow UAT

Run end to end:

1. Client registers and submits requisition.
2. DM approves.
3. Sales receives and either assigns recruiter or submits eligible package to client.
4. Recruiter accepts assignment, adds/reviews CVs, schedules interview and sends handoff to Sales.
5. Sales moves selected submissions to client.
6. Client shortlists/rejects/holds/requests interview.
7. Placement finance creates placement, billing instruction, invoice, payment and collections records.
8. Dashboards update from backend data.

## Gate 8 - Production Cutover

- Production RDS backup and rollback snapshot are ready.
- Previous ECS image is retained.
- DNS rollback owner is assigned.
- CloudWatch alarms are green.
- Security/access scan has no critical blockers.
- Management, IT, recruitment, sales, finance and client portal owners sign off.
