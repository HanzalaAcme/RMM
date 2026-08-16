# AWS DevOps Handover

This handover covers the full RaaS360 system: the internal RMM portal and the client registration/client dashboard portal. Both portals share one backend, one relational database, one document store, one notification/outbox path, and one provider-readiness surface.

## Current State

- Local development database remains SQLite through `server/schema.sql`.
- AWS production database target is Amazon RDS or Aurora PostgreSQL through `server/postgres-schema.sql`.
- No production data migration has been run.
- AWS integrations are prepared at code/config level, pending company AWS access and real secrets.
- Microsoft plugins retained from the deployment PDF remain optional external connectors: Entra ID, Entra External ID, Graph Mail, Graph Calendar, Graph Teams, and SharePoint.

## Files DevOps Should Start With

- AWS env template: `.env.aws.example`
- AWS deployment runbook: `docs/aws-bedrock-deployment-runbook.md`
- Database strategy: `docs/database/migration-strategy.md`
- RDS/Postgres schema: `server/postgres-schema.sql`
- Postgres migration marker: `server/migrations/postgres/0001_baseline.sql`
- Docker image definition: `Dockerfile`

## Build And Runtime

Backend:

```bash
npm ci
npm run build
npm run start
```

Container:

- Runtime port: `4141`
- Health check: `GET /api/health`
- Dockerfile exposes: `4141`
- ECS/ALB health check path: `/api/health`

Frontend:

```bash
npm run build
```

The build output is `dist/`. In AWS, serve the frontend through S3 + CloudFront or an equivalent static hosting path. Backend API traffic should route to ECS/Fargate behind ALB.

## AWS Services Needed

- ECS Fargate for the Node backend.
- ECR for backend container images.
- ALB for backend routing and health checks.
- CloudFront for both portals.
- S3 static bucket for frontend assets.
- Private S3 document bucket for resumes, offer letters, invoices, onboarding files, and client documents.
- RDS PostgreSQL or Aurora PostgreSQL for application data.
- Secrets Manager for runtime secrets.
- SQS for workflow/email/reminder/AI job outbox.
- EventBridge for scheduled reminders and workflow checks. Trigger `GET /api/cron/dispatch` every 15 minutes with `Authorization: Bearer ${CRON_SECRET}` to process due email outbox events and planner reminder emails.
- CloudWatch for logs, metrics, alarms, and deployment visibility.
- KMS for RDS, S3, logs, and secrets encryption.
- WAF on CloudFront/ALB if required by company security policy.
- Amazon Bedrock for production AI parsing, screening, insights, and summaries.
- Cognito for staff and client identities unless ACME elects Microsoft federation.

## Required Environment Groups

Use `.env.aws.example` as the source list. Do not commit real values.

Core:

- `NODE_ENV=production`
- `PORT=4141`
- `RMM_ALLOWED_ORIGINS`
- `FRONTEND_ORIGIN`
- `CLIENT_PORTAL_ORIGIN`
- `RMM_CSRF_SECRET`
- `SESSION_SECRET`

Database:

- `RMM_DB_DRIVER=postgres`
- `DATABASE_URL`
- `PGSSL=true`
- `RDS_DATABASE`

Documents:

- `DOCUMENT_STORAGE_PROVIDER=s3`
- `S3_DOCUMENT_BUCKET`
- `AWS_REGION` or `S3_REGION`

AI:

- `AI_PROVIDER=bedrock`
- `BEDROCK_ENABLED=true`
- `BEDROCK_MODEL_ID`
- `BEDROCK_REGION` or `AWS_REGION`

Identity:

- `COGNITO_USER_POOL_ID`
- `COGNITO_CLIENT_ID`
- `CLIENT_COGNITO_USER_POOL_ID`
- `CLIENT_COGNITO_CLIENT_ID`

Workflow:

- `SQS_OUTBOX_QUEUE_URL`
- `EVENTBRIDGE_BUS_NAME`

The application keeps the SQL outbox as the authoritative local audit trail. When `SQS_OUTBOX_QUEUE_URL` and `AWS_REGION` are configured, each new outbox event is also published to Amazon SQS as an `acme.rmm.outbox.v1` envelope containing the event id, dispatch key, aggregate, event type, timestamp, and payload. SQS publish failures are logged in provider diagnostics and do not block the user workflow.

Candidate-facing AI agent sends follow the same rule: RMM records the run, message, audit trail, and outbox event first, then attempts live delivery. WhatsApp screening and WhatsApp AI interview invites use Twilio when `TWILIO_ENABLED=true`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_WHATSAPP_FROM` are configured. Web-link AI interview invites use the configured email adapter. If credentials or recipient details are missing, the response shows a local queued/skipped delivery receipt instead of silently pretending the message was sent.

The Integrations Hub can save AWS, email, Postgres/Neon, and Twilio values into `.env.local` for local validation. Production deployments should copy the same keys into the host secret manager instead of relying on local files.
- `CLOUDWATCH_LOG_GROUP`

Email:

- SMTP, SendGrid, or SES-backed SMTP values from `.env.aws.example`.

Optional Microsoft connectors:

- `MICROSOFT_TENANT_ID`
- `MICROSOFT_CLIENT_ID`
- `MICROSOFT_CLIENT_SECRET`
- `GRAPH_*`
- `SHAREPOINT_*`

## Database Preparation

SQLite stays local until cutover.

Refresh committed Postgres schema:

```bash
npm run schema:postgres
```

Review RDS schema without applying:

```bash
npm run migrate:postgres:dry-run
```

Check SQLite-to-Postgres runtime compatibility before handover:

```bash
npm run postgres:compat
```

Apply schema to an empty staging RDS database after AWS access is ready:

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<rds-url> PGSSL=true npm run migrate:postgres
```

Check database connectivity:

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<rds-url> PGSSL=true npm run postgres:check
```

## Data Migration Checklist

Do not run this until business approval.

1. Back up the current SQLite database.
2. Freeze writes during export.
3. Apply `server/postgres-schema.sql` to empty staging RDS.
4. Copy approved data only.
5. Validate row counts for:
   - tenants, users, roles
   - candidates, applications, requisitions
   - service clients, contracts, requirements
   - assignments, submissions, client decisions
   - interviews, offers, preboarding
   - placements, invoices, payments, collections
   - notifications, notification deliveries, outbox events
   - audit logs, provider call logs
6. Validate no orphaned records in service tables.
7. Run workflow UAT across both portals.
8. Take an RDS snapshot before production cutover.

## Workflow UAT

Run these before production:

1. Client registers in the client portal.
2. Client account waits for DM approval.
3. DM approves client.
4. Client creates a requirement.
5. Requirement appears in RMM with client-side marker.
6. DM approves requirement.
7. Sales receives requirement.
8. Sales assigns recruiter or moves eligible package forward.
9. Recruiter accepts assignment, attaches/reviews CVs, schedules interview, and hands off to Sales.
10. Sales sends selected submissions to client.
11. Client shortlists, rejects, holds, or requests interview.
12. Placement finance creates placement, billing instruction, invoice, payment, and collection records.
13. Dashboards update from backend data.
14. Email notifications and reminders are delivered.

## Deployment Validation

After ECS deploy:

- `GET /api/health` returns 200.
- RMM portal loads.
- Client portal loads.
- Admin Integrations screen shows AWS adapters:
  - Amazon Bedrock
  - Amazon Cognito
  - Amazon S3
  - Amazon SQS
  - Amazon EventBridge
  - Amazon RDS PostgreSQL
  - Amazon CloudWatch
- Removed Azure hosting/provider adapters do not show.
- Microsoft optional plugins show only if retained.
- CV upload stores files in S3.
- Bedrock parsing works for PDF/DOCX.
- RDS tables exist and app writes to Postgres.
- `npm run postgres:compat` passes before cutover.
- SQS/EventBridge/CloudWatch are reachable.

## Rollback

- Keep the previous ECS task definition active for rollback.
- Keep the previous container image tag in ECR.
- Take an RDS snapshot before schema/data cutover.
- Keep CloudFront invalidation and DNS rollback owner assigned.
- Do not delete local SQLite backups until production signoff is complete.

## Handover Notes

- Real AWS credentials, network access, and Microsoft tenant approvals are not included in the repo.
- This handover prepares schema, configuration, commands, and integration wiring.
- Final production readiness still requires DevOps to provision AWS resources, inject secrets, apply the schema to staging RDS, and complete UAT.
