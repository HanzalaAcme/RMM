# MySQL Production Schema

`server/mysql-schema.sql` is the production-direction DDL for Azure Database for MySQL Flexible Server.

Coverage includes:

- tenant-scoped candidates, requisitions, applications, interviews, offers, and audit logs
- outbox events, webhook receipts, idempotency, provider call logging
- recommendation runs/scores, AI governance, fairness audit, document metadata
- offer risk, SLA predictions, signature envelopes, notifications, external job postings
- analytics projection tables for dashboard/reporting workloads

Production notes:

- Store secrets only in environment variables or Azure Key Vault.
- Run migrations through a controlled release process, not by editing production manually.
- Keep `tenant_id` filters in every business query and back them with indexes.
- Use provider IDs and webhook receipts to keep external integrations idempotent.
