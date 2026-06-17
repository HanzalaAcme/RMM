# Database Migration Strategy

RMM keeps local SQLite development separate from production MySQL direction.

## Folders

- `server/migrations/sqlite`: versioned SQLite migrations.
- `server/migrations/mysql`: versioned MySQL migrations for Azure Database for MySQL Flexible Server.
- `server/schema.sql`: current local SQLite baseline.
- `server/mysql-schema.sql`: current production MySQL baseline.
- Seed/demo/trial data stays in `server/seed.js` and `scripts/trial-data.js`, not in migrations.

## Running Migrations

Local SQLite:

```bash
npm run migrate:sqlite
```

MySQL dry-run review:

```bash
npm run migrate:mysql -- --dry-run
```

## Rules

- Migrations are append-only after production use.
- Every business table must include tenant filtering either directly with `tenant_id` or through a tenant-scoped parent.
- Large data backfills should run in batches.
- External side effects must use outbox events, not direct calls inside schema migration transactions.
- Production secrets come from environment variables or Azure Key Vault.
