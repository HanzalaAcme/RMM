# Neon Postgres Backend

This project has a Neon-ready database path alongside local SQLite and the AWS RDS/Aurora PostgreSQL target. Neon is still a supported deployment option for the complete RaaS360 system, covering both the internal RMM portal and the client registration/client dashboard portal through the same shared backend schema.

## Created Neon Project

- Organization: `Humblecobra`
- Project name: `Recruitment model backend`
- Project ID: `shiny-credit-61174595`
- Main branch ID: `br-twilight-fire-af7bzxm5`
- Database: `neondb`

Do not commit the Neon connection string. Store it in `.env.local` for local scripts and in Vercel Environment Variables for deployment.

## Readiness Files

- Environment template: `.env.neon.example`
- Full Neon handover: `docs/neon-deployment-readiness.md`
- Shared Postgres schema: `server/postgres-schema.sql`
- Migration marker: `server/migrations/postgres/0001_baseline.sql`

## Local Commands

Create or update the full Postgres schema:

```bash
npm run migrate:neon
```

Verify the Neon database is reachable:

```bash
npm run neon:check
```

Copy the current local SQLite data into Neon:

```bash
npm run neon:copy-sqlite -- --reset
```

Use `--reset` only when you want Neon to mirror the local SQLite demo database from scratch.

Check that the current SQLite-style runtime queries remain compatible with the Postgres adapter:

```bash
npm run postgres:compat
```

## Vercel Environment

Add these variables in Vercel Project Settings, or with the Vercel CLI:

```bash
vercel env add DATABASE_URL production
vercel env add RMM_DB_DRIVER production
vercel env add RMM_CSRF_SECRET production
vercel env add RMM_WEBHOOK_SECRET production
```

Recommended production values:

```text
DATABASE_URL=<Neon pooled connection string with -pooler and sslmode=require>
RMM_DB_DRIVER=postgres
RMM_VERCEL_DEMO=false
RMM_SEED_DEMO=false
RMM_ENABLE_DEV_AUTH=false
RMM_COOKIE_SECURE=true
RMM_COOKIE_SAME_SITE=lax
```

## Important Runtime Note

The Express backend keeps the same `db.prepare(...).get/all/run` calling style for local SQLite, but production can run through the Postgres compatibility adapter in `server/postgres-sync.js` and `server/postgres-worker.js`.

Set `RMM_DB_DRIVER=postgres` and `DATABASE_URL=<Neon pooled connection string>` in Vercel to make `/api` traffic read and write against Neon.

Neon stores the relational side of the app. Uploaded files should be stored in Vercel Blob by setting `DOCUMENT_STORAGE_PROVIDER=vercel-blob` and `BLOB_READ_WRITE_TOKEN` in Vercel; SQL rows keep the document provider, path, checksum, owner, and category. If the app is later hosted on AWS, keep the same Neon database only if that deployment choice is approved; otherwise use the prepared RDS/Aurora path.

Verify the production path locally with:

```bash
npm run vercel:check:prod
```

Neon-specific operator detail is in `docs/neon-deployment-readiness.md`.
