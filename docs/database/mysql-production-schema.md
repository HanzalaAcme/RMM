# Legacy MySQL Schema

`server/mysql-schema.sql` is retained only as a legacy reference from the older Azure/MySQL deployment direction.

The current AWS deployment path uses:

- local development: `server/schema.sql` with SQLite
- AWS production database: `server/postgres-schema.sql` with Amazon RDS/Aurora PostgreSQL
- AWS production migration review: `npm run migrate:postgres:dry-run`

Historical MySQL coverage included:

- tenant-scoped candidates, requisitions, applications, interviews, offers, and audit logs
- outbox events, webhook receipts, idempotency, provider call logging
- recommendation runs/scores, AI governance, fairness audit, document metadata
- offer risk, SLA predictions, signature envelopes, notifications, external job postings
- analytics projection tables for dashboard/reporting workloads

Legacy notes:

- Do not use this file for the AWS deployment path.
- Store production secrets in AWS Secrets Manager, ECS task secrets, or approved deployment environment variables.
- Run migrations through a controlled release process, not by editing production manually.
- Keep `tenant_id` filters in every business query and back them with indexes.
- Use provider IDs and webhook receipts to keep external integrations idempotent.
