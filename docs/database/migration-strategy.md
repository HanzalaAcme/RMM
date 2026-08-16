# Database Strategy

RMM keeps local SQLite development separate from production Postgres targets. The RMM portal and the client portal are one backend system, so one relational schema covers staff workflows, client portal accounts, requisitions, submissions, interviews, finance, notifications, documents, audit logs, and provider readiness.

## Active Database Paths

- `server/migrations/sqlite`: versioned SQLite migrations.
- `server/migrations/postgres`: shared Postgres migration markers for AWS RDS/Aurora PostgreSQL and Neon Postgres.
- `server/schema.sql`: current local SQLite baseline.
- `server/postgres-schema.sql`: current production Postgres baseline for both AWS RDS/Aurora PostgreSQL and Neon Postgres.
- `.env.aws.example`: AWS RDS/Aurora deployment template.
- `.env.neon.example`: existing Neon Postgres deployment template.
- `docs/neon-deployment-readiness.md`: Neon-specific readiness and cutover notes.
- Seed/demo/trial data stays in `server/seed.js` and `scripts/trial-data.js`, not in migrations.

## Running Migrations

Local SQLite:

```bash
npm run migrate:sqlite
```

Refresh committed Postgres schema from the current SQLite baseline:

```bash
npm run schema:postgres
```

Review Postgres schema without applying:

```bash
npm run migrate:postgres:dry-run
```

Apply to an empty AWS RDS/Aurora PostgreSQL database only after credentials and network access are approved:

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<rds-postgres-url> PGSSL=true npm run migrate:postgres
```

Apply to the existing Neon database when Neon remains the deployment target:

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<neon-pooled-url> PGSSL=true npm run migrate:neon
```

Check the existing Neon database connection:

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<neon-pooled-url> PGSSL=true npm run neon:check
```

Copy approved local SQLite data into Neon only after backup and write freeze:

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<neon-pooled-url> PGSSL=true npm run neon:copy-sqlite -- --reset
```

## Rules

- SQLite remains the default local database until production cutover.
- Preparing the Postgres schema does not migrate/copy data.
- Neon and AWS RDS/Aurora must stay on the same `server/postgres-schema.sql` contract unless DevOps creates a deliberate fork.
- Migrations are append-only after production use.
- Every business table must include tenant filtering either directly with `tenant_id` or through a tenant-scoped parent.
- Large data backfills should run in batches.
- External side effects must use outbox events, not direct calls inside schema migration transactions.
- Production secrets come from AWS Secrets Manager, ECS task secrets, or approved deployment environment variables.
