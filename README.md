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
- PostgreSQL is the only application runtime database for local development, automated integration tests, Neon, and AWS RDS/Aurora deployments. `server/postgres-schema.sql` is the generated PostgreSQL baseline; `server/mysql-schema.sql` is retained only as historical production-direction documentation.

## Local CV auto-fill

Candidate Intake reads PDFs with selectable text and Word documents locally. RMM maps extracted details into the editable profile form. Review the fields before saving. Legacy DOC extraction is best effort. Image-only scans can still be attached with manual entry.

CV auto-fill requires no AWS settings. The portal continues to use its configured document storage for attachments.

## Enterprise Installation Mode

By default, the app now starts with schema only. It does not create sample tenants, users, requisitions, candidates, offers, or audit data.

Set a setup token before the first run:

```powershell
$env:RMM_SETUP_TOKEN="use-a-long-random-install-token"
npm run dev:enterprise
```

Open `http://127.0.0.1:5173/` and complete the first-tenant setup form with that token.

The first-tenant form now requires an initial Admin password and stores only its PBKDF2 hash. Existing tenants can provision or rotate real staff credentials with the `staff:provision` command below. Production staff login should ultimately use the enterprise identity provider.

Before the first run, configure a PostgreSQL database in the ignored `.env.local` file:

```powershell
RMM_DB_DRIVER=postgres
DATABASE_URL=postgresql://...
PGSSL=true
```

Apply the additive baseline with `npm run migrate:postgres`, then start with `RMM_SETUP_TOKEN` set. PostgreSQL credentials must never be committed.

### Provision real office users

Keep passwords out of source files and command arguments. Set the password only for the current PowerShell process, provision the user, then clear it:

```powershell
$env:RMM_STAFF_PASSWORD="Use-Your-Custom-Password"
npm run staff:provision -- "person@acmeglobal.com" "Person Name" "Recruiter"
Remove-Item Env:RMM_STAFF_PASSWORD
```

Supported roles are `Admin`, `Divisional Manager`, `Sales - Business Development Manager`, and `Recruiter`. Multiple roles can be comma-separated. Re-running the command for an email rotates its password and replaces its role assignments.

For real-user mode, keep:

```env
RMM_SEED_DEMO=false
RMM_ENABLE_DEV_AUTH=false
```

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

Local development connects to the PostgreSQL database identified by `DATABASE_URL`. It is not automatically seeded unless `RMM_SEED_DEMO=true`. Integration and Playwright tests use isolated `rmm_test_*` PostgreSQL schemas and do not write to the application schema.

## Production Deployment

The repository is packaged for an AWS container deployment using Node.js 22, Docker, Amazon ECR, Amazon ECS Fargate, an Application Load Balancer, and PostgreSQL on Amazon RDS. GitHub Actions runs the complete test suite against an isolated PostgreSQL service, audits production dependencies, creates a CycloneDX SBOM, builds the web application, and verifies the same production container artifact used by the deployment workflow.

AWS deployments use GitHub OIDC rather than stored access keys. The release workflow pushes an immutable image digest, runs additive PostgreSQL migrations as a one-off ECS task, updates the service only after migration success, verifies ECS and the optional public health endpoint, and restores the previous task definition when deployment verification fails. Configuration instructions are in [docs/AWS_CICD_SETUP.md](docs/AWS_CICD_SETUP.md).

The runtime retains these application boundaries:

- Domain modules: requisitions, candidates, applications, interviews, offers, agencies, analytics, audit.
- Integration substrate: outbox events, webhook receipt ledger, idempotency keys.
- Compliance substrate: RBAC-style role scope, PII masking, candidate consent history, auth events, session revocations, immutable audit logs.
- Recommendation substrate: rules ranker first, semantic/ML provider interfaces feature-gated for Azure OpenAI and Azure AI Search later.
- Provider-safe posture: no invented provider endpoints or hardcoded secrets; runtime credentials come from the deployment secret store.

## Active Local Integrations

Secrets are loaded from ignored `.env.local`.

- OpenAI: used by recommendation ranking to add recruiter-readable AI explanation metadata.
- SMTP email: sends applicant confirmation emails and candidate OTP messages when configured.
- Neon/PostgreSQL: the same PostgreSQL adapter is used by local development and deployed environments. The provider status remains configuration-derived and does not claim connectivity without a successful check.
- DocuSign: sandbox credentials are wired for offer signature envelopes. If JWT token checks fail, grant DocuSign JWT consent for the configured integration/user.
