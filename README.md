# ACME Global Recruitment Management Module

Enterprise recruitment workspace built from the supplied ACME RMM requirements and backend implementation plans.

## What Is Included

- HR-friendly recruiter command center with requisition workbench, job postings, applicant portal, CV bank, pipeline Kanban, interviews, offers, pre-boarding, agencies, talent pools, analytics, AI insights, integrations hub, admin settings, audit trail, and EN/AR layout toggle.
- SQL-backed API for requisitions, candidates, applications, approvals, interviews, offers, pre-boarding, agencies, audit logs, auth events, session/refresh token ledgers, outbox events, webhook receipts, integration adapters, recommendation runs, and idempotency keys.
- Applicant-side career-site intake writes directly to SQL-backed candidate, document, consent, application, application event, audit, and outbox records. Excel is not the operational database; spreadsheet import/export can be added later as an integration path.
- Active provider adapters for OpenAI match explanations, SMTP email delivery, Neon Postgres connectivity checks, and DocuSign sandbox offer envelopes.
- Opt-in demo seeding for local walkthroughs only. Enterprise installation starts with schema, role catalog, and the first-tenant setup flow, not sample business records.
- Staff demo login, candidate email OTP demo login, refresh rotation, logout/revocation, correlation IDs, rate limiting, tenant resolution, RBAC-style PII masking, and webhook HMAC verification.
- Explainable rules-based candidate recommendations with hard filters, weighted factors, model metadata, feature snapshots, and recruiter feedback capture.
- MySQL production DDL direction in `server/mysql-schema.sql`; local runnable development uses SQLite via Node because .NET SDK and MySQL are not installed on this machine.

## Enterprise Installation Mode

By default, the app now starts with schema only. It does not create sample tenants, users, requisitions, candidates, offers, or audit data.

Set a setup token before the first run:

```powershell
$env:RMM_SETUP_TOKEN="use-a-long-random-install-token"
npm run dev:enterprise
```

Open `http://127.0.0.1:5173/` and complete the first-tenant setup form with that token.

After the tenant exists, local staff bootstrap login can use `RMM_ADMIN_PASSWORD` with the admin email. This is for local development while Entra ID is not connected; production staff login should use the enterprise identity provider.

If you previously ran the demo database and want a clean enterprise install, stop the server and remove the local generated database:

```powershell
Remove-Item ".\data\rmm.sqlite"
```

Then start again with `RMM_SETUP_TOKEN` set.

## Optional Demo Mode

Demo data is opt-in only:

```powershell
$env:RMM_SEED_DEMO="true"
$env:RMM_ENABLE_DEV_AUTH="true"
npm run dev
```

Use this only for local demos, never for an enterprise install.

## Run Locally

```bash
npm install
npm run dev
```

Open:

```text
http://127.0.0.1:5173/
```

Applicant portal:

```text
http://127.0.0.1:5173/#careers
```

The public `/#careers` route renders the ACME Global Hub-style careers website shell and stays public even when a staff session exists, so the company website can link to it directly or embed it as the applicant intake surface. Role-specific links use `/#careers/{posting_id}` after HR publishes a Career Site posting.

Publish a Career Site posting from the Job Postings module before applicant forms are available.

API health:

```text
http://127.0.0.1:4141/api/health
```

## Verification

```bash
npm test
npm run build
```

The local SQL database is created at `data/rmm.sqlite`. It is not automatically seeded unless `RMM_SEED_DEMO=true`.

## Production Alignment

The final backend decision document selects C#, ASP.NET Core Web API, modular monolith plus workers, Azure Database for MySQL Flexible Server, Azure Service Bus, Microsoft Entra ID / External ID, Microsoft Graph, Azure Blob, DocuSign adapter, OpenTelemetry, Key Vault, App Configuration, and blue/green deployment with expand/contract migrations.

This runnable local build keeps the same core boundaries:

- Domain modules: requisitions, candidates, applications, interviews, offers, agencies, analytics, audit.
- Integration substrate: outbox events, webhook receipt ledger, idempotency keys.
- Compliance substrate: RBAC-style role scope, PII masking, candidate consent history, auth events, session revocations, immutable audit logs.
- Recommendation substrate: rules ranker first, semantic/ML provider interfaces feature-gated for Azure OpenAI and Azure AI Search later.
- Provider-safe posture: no invented provider endpoints or hardcoded secrets.

## Active Local Integrations

Secrets are loaded from ignored `.env.local`.

- OpenAI: used by recommendation ranking to add recruiter-readable AI explanation metadata.
- SMTP email: sends applicant confirmation emails and candidate OTP messages when configured.
- Neon Postgres: connection is saved and testable from the Integrations Hub; the app still uses local SQLite until the schema migration is intentionally performed.
- DocuSign: sandbox credentials are wired for offer signature envelopes. If JWT token checks fail, grant DocuSign JWT consent for the configured integration/user.
