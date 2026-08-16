# Neon Postgres Readiness

This document keeps the existing Neon Postgres database ready as a deployable option for the full RaaS360 system. It covers both the internal RMM portal and the client registration/client dashboard portal because both portals share one backend and one relational schema.

## Existing Neon Target

- Organization: `Humblecobra`
- Project name: `Recruitment model backend`
- Project ID: `shiny-credit-61174595`
- Main branch ID: `br-twilight-fire-af7bzxm5`
- Database: `neondb`

Do not create a second Neon database for this system unless DevOps explicitly asks for a separate staging or preview branch. Use the existing project and branch for the current Neon option.

## What Neon Stores

Neon stores the same application data as AWS RDS/Aurora PostgreSQL would:

- tenants, users, roles, staff sessions, and access state
- client registration accounts and approval state
- client requisitions, service clients, contracts, and assignments
- candidates, applications, interviews, submissions, decisions, offers, and preboarding
- placement finance records, invoices, payments, collections, notifications, audit logs, and integration/provider state

Documents and binary files should not be stored in Neon. Use Vercel Blob for the Vercel+Neon path, or S3 for the AWS path. SQL rows keep provider, path, checksum, owner, and category metadata.

## Required Files

- Neon env template: `.env.neon.example`
- Neon setup note: `docs/NEON_POSTGRES.md`
- Shared Postgres schema: `server/postgres-schema.sql`
- Shared Postgres migration marker: `server/migrations/postgres/0001_baseline.sql`
- Schema generator: `scripts/postgres-schema.js`
- Neon connectivity check: `scripts/neon-smoke.js`
- Legacy SQLite data import: completed before PostgreSQL cutover; the one-time importer has been retired to prevent stale snapshots from being replayed into the live database.
- SQLite/Postgres compatibility guard: `scripts/postgres-compat-check.js`

## Required Environment

Use `.env.neon.example` as the operator checklist. Minimum required production values:

```text
RMM_DB_DRIVER=postgres
DATABASE_URL=<Neon pooled connection string>
PGSSL=true
RMM_SEED_DEMO=false
RMM_VERCEL_DEMO=false
RMM_ENABLE_DEV_AUTH=false
RMM_COOKIE_SECURE=true
RMM_COOKIE_SAME_SITE=lax
FRONTEND_ORIGIN=<RMM portal origin>
CLIENT_PORTAL_ORIGIN=<client portal origin>
RMM_ALLOWED_ORIGINS=<both portal origins>
```

For Vercel/serverless traffic, use the pooled Neon connection string. The pooled host contains `-pooler`, and Neon connection strings should include `sslmode=require`.

## Schema Preparation

Refresh the shared Postgres schema from the current local SQLite baseline:

```bash
npm run schema:postgres
```

Review the generated schema without applying it:

```bash
npm run migrate:postgres:dry-run
```

Apply the schema to the existing Neon database:

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<neon-pooled-url> PGSSL=true npm run migrate:neon
```

The `migrate:neon` command uses the same `server/postgres-schema.sql` baseline as AWS RDS/Aurora PostgreSQL. That keeps Neon and AWS on the same database contract.

## Connectivity Check

After environment variables are set, verify that the app can reach Neon:

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<neon-pooled-url> PGSSL=true npm run neon:check
```

Expected result:

```text
Neon connection OK: database=neondb, schema=public, role=<role>, tables=<count>
```

## Copy Current SQLite Data Into Neon

Only run this after business approval, a local SQLite backup, and a write freeze.

```bash
RMM_DB_DRIVER=postgres DATABASE_URL=<neon-pooled-url> PGSSL=true npm run neon:copy-sqlite -- --reset
```

Use `--reset` only when Neon must mirror the current local SQLite database from scratch. Without `--reset`, rows are inserted with `ON CONFLICT DO NOTHING`, which is safer but may not fully mirror changed local records.

## Compatibility And UAT

Before switching either portal to Neon:

```bash
npm run postgres:compat
npm run build
```

Then run UAT against both portals:

1. Client registers and waits for approval.
2. DM approves client.
3. Client creates a requisition.
4. DM approves requisition.
5. Sales receives and assigns recruiter.
6. Recruiter accepts, reviews CVs, schedules interview, and hands off to Sales.
7. Sales sends selected candidates to client.
8. Client decisions update RMM.
9. Placement finance creates placement, billing, invoice, payment, and collection records.
10. Notifications and email reminders are delivered to the correct client.

## Neon Operational Notes

- Keep the production branch protected through Neon Console policy.
- Use Neon branches for staging, QA, and risky migration tests.
- Use pooled connections for Vercel/serverless deployments.
- Avoid adding another client-side pool on top of Neon pooling unless DevOps has measured and approved it.
- Keep direct, unpooled connection strings only for migrations or maintenance tasks if needed.
- Store real `DATABASE_URL` only in the approved secret store or deployment environment variables.

## Rollback

- Keep the previous SQLite backup until Neon UAT is signed off.
- Before a risky migration, create a Neon branch from the current production state.
- If a deployment fails, point the runtime back to the previous known-good `DATABASE_URL` or restore from the approved Neon branch.

## Current Status

Neon is ready as an option at code/config level. The repo now has the schema, migration command, smoke check, SQLite copy tool, environment template, and compatibility guard. Final cutover still requires the real Neon pooled connection string to be injected and UAT to be run on the existing Neon project.
