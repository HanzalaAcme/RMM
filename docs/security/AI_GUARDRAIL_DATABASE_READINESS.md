# AI Guardrail Database Readiness

## Scope

The recruitment module records Bedrock Guardrails evidence without storing raw prompts, model traces, CV text, or other unnecessary personal data. The design is tenant-scoped and is implemented for:

- SQLite local development
- Neon/PostgreSQL
- Amazon RDS for PostgreSQL
- Amazon Aurora PostgreSQL-Compatible Edition
- MySQL production-direction DDL

## Production records

`ai_request_logs` now stores the provider, guardrail identifier and version, policy version, allow/block/failure outcome, intervention flag, bounded reason codes, human-review state, retention deadline, and a non-reversible payload fingerprint.

`ai_guardrail_policies` stores versioned policy approvals and configuration fingerprints. It supports draft, approved, and retired policy states without embedding AWS credentials or policy bodies.

`ai_guardrail_reviews` stores a tenant-scoped human decision against an AI request. Review decisions are approved, rejected, overridden, or escalated.

## RDS and Aurora deployment

For a fresh RDS/Aurora PostgreSQL database, run:

```powershell
$env:DATABASE_URL="<RDS PostgreSQL connection string>"
$env:PGSSL="true"
npm run migrate:postgres
```

The generated baseline includes the governance tables. The migration runner also applies additive PostgreSQL migrations after the baseline.

For an existing RDS/Aurora PostgreSQL database, apply:

```text
server/migrations/postgres/0009_ai_guardrail_governance.sql
```

Apply it with the application migration role in a maintenance window. The migration uses `ADD COLUMN IF NOT EXISTS` and `CREATE TABLE/INDEX IF NOT EXISTS`, so it is additive and does not delete recruitment records.

## Required operational controls

- Enable encryption at rest with an AWS KMS customer-managed key.
- Require TLS for all database connections and use certificate verification in production.
- Keep RDS/Aurora in private subnets with no public endpoint.
- Store credentials in AWS Secrets Manager and rotate them.
- Use separate migration and application roles; the application role must not own the schema.
- Enable automated backups, point-in-time recovery, deletion protection, and Multi-AZ.
- Export PostgreSQL logs to CloudWatch and alarm on authentication, storage, replication, and connection anomalies.
- Apply tenant predicates and role checks before reading or writing guardrail evidence.
- Run a scheduled retention job using `retention_until`; archive or delete only under the approved records policy.
- Never store raw Bedrock Guardrail traces. Store only normalized outcome codes and fingerprints.

## Verification

Run before release:

```powershell
npm run schema:postgres
npm run postgres:compat
npm run migrate:postgres:dry-run
node --no-warnings tests/unit/aws-ai-providers.test.js
node --no-warnings server/tests/ai-guardrail-governance.test.js
```

Provider status must remain truthful. A configured database does not mean Bedrock model access, Guardrails, IAM, KMS, or private networking are configured.
