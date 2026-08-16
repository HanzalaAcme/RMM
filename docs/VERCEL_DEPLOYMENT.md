# Vercel Deployment

This project is configured for a Vercel deployment with a Vite frontend and an Express API exposed through `api/index.js`.

## What Is Configured

- `vercel.json` builds the Vite app to `dist`.
- `/api/*` is rewritten to the Express app exported from `api/index.js`.
- `vercel.json` sets the API to use the Postgres runtime adapter with `RMM_DB_DRIVER=postgres`.
- The production database is Neon Postgres through `DATABASE_URL`.
- Uploaded documents, resumes, offer letters, and clarification attachments are stored in Vercel Blob with SQL metadata retained in Neon.

## Local Verification

Run this before deploying:

```bash
npm run vercel:check:prod
```

That command builds the frontend and starts the API the same way Vercel imports it, then checks health, demo login, integrations, and recruitment services against the configured Neon database.

## Important Production Notes

The Vercel production path now uses Neon Postgres for persistent relational data and Vercel Blob for persistent uploaded files. SQL remains the source of truth for records, statuses, audit trails, and document metadata; Blob stores the file bytes.

Do not deploy local secrets from `.env.local`. Put provider credentials in Vercel Environment Variables instead, including email, DocuSign, Twilio, OpenAI, webhook, setup, and CSRF secrets as needed.

## Neon Postgres

A Neon project has been created for this backend. See `docs/NEON_POSTGRES.md` for the project ID, migration commands, and data-copy command.

Prepare the Neon schema locally before switching production traffic:

```bash
npm run migrate:neon
npm run neon:check
```

To copy the current local SQLite dataset into Neon:

```bash
npm run neon:copy-sqlite -- --reset
```

To upload existing local document files into Vercel Blob and update the SQL references:

```bash
npm run blob:upload-documents
```

Production Vercel traffic should use:

```bash
vercel env add DATABASE_URL production
vercel env add BLOB_READ_WRITE_TOKEN production
vercel env add DOCUMENT_STORAGE_PROVIDER production
vercel env add RMM_DB_DRIVER production
vercel env add RMM_CSRF_SECRET production
vercel env add RMM_WEBHOOK_SECRET production
```

Use `RMM_DB_DRIVER=postgres`, `DOCUMENT_STORAGE_PROVIDER=vercel-blob`, `BLOB_ACCESS=private`, `RMM_VERCEL_DEMO=false`, `RMM_SEED_DEMO=false`, and `RMM_ENABLE_DEV_AUTH=false` for public production.
