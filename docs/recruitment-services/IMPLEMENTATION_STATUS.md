# ACME RMM Recruitment Services - Implementation Status

Date: 2026-06-18

## Current Database Runtime (updated 2026-07-26)

- The application runtime is PostgreSQL-only for local development, Neon/Vercel, and future Amazon RDS or Aurora deployments.
- `DATABASE_URL` is mandatory and `RMM_DB_DRIVER` must resolve to `postgres`, `postgresql`, or `neon`; the server no longer falls back to SQLite.
- Automated API and browser tests use isolated PostgreSQL schemas so test resets cannot mutate the shared application schema.
- The one-time SQLite import has been completed and its executable importer retired. Historical Gate evidence below that mentions SQLite records how those gates were originally validated; it does not describe or feed the current PostgreSQL runtime.
- PostgreSQL migrations are additive and the same generated PostgreSQL schema is used for Neon, standard PostgreSQL, Amazon RDS for PostgreSQL, and Aurora PostgreSQL.

## Current Gate

Gate 5 - Placement finance.

## Completed

- Read the protected execution plan and treated it as the authoritative implementation instruction.
- Extracted and reviewed the three supporting PDF context files; summarized their implementation impact in `docs/recruitment-services/context/CONTEXT_SYNTHESIS.md`.
- Confirmed project root, package scripts, backend/frontend structure, runtime database path, and environment configuration categories.
- Backed up the active SQLite database files before implementation.
- Captured baseline build, unit/API/security, React, and e2e command logs.
- Created the pre-implementation audit document.
- Repaired the protected e2e harness for current Planning Module labels and provider-card selector ambiguity.
- Reran `npm run test:e2e`; 35 passed and 10 expected skips.
- Added disabled-by-default Recruitment Services environment flags to `.env.example`.
- Added the isolated frontend module root at `src/modules/recruitment-services/`.
- Added the isolated backend module root at `server/modules/recruitment-services/`.
- Mounted the new API root at `/api/recruitment-services` behind existing auth, tenant, CSRF, and idempotency middleware.
- Added a controlled `/api/recruitment-services/status` endpoint and a gated `/api/recruitment-services/dashboard` shell endpoint.
- Added targeted backend and React flag tests for the Gate 1 shell.
- Added additive `service_clients`, `service_contracts`, and `service_requirements` tables to the SQLite schema and production-direction MySQL DDL.
- Added audited and outboxed Gate 2 APIs for service clients, commercial contracts, and external service requirements.
- Added a Gate 2 frontend foundation readout for client service records when service sub-flags are enabled.
- Added targeted backend coverage for service client, contract, and requirement creation plus sub-feature gating.
- Verified Gate 2 migrations against a copied SQLite database and generated the production-direction MySQL dry-run output.
- Reran protected regression after Gate 2: `npm test`, `npm run build`, and `npm run test:e2e` passed.
- Added additive Gate 3 schema for `service_recruiter_assignments` and `service_requirement_events`.
- Added a protected assignment queue, assignment list, assignment detail, and assign/reassign API under `/api/recruitment-services`.
- Enforced the Gate 3 bridge rule that a service requirement must be linked to an existing internal requisition before recruiter assignment.
- Added assignment side effects through existing tables only: `recruitment_tasks`, `planner_events`, `audit_logs`, and `outbox_events`.
- Added a Recruitment Services dashboard panel for unassigned service requirements and active service assignments.
- Added targeted backend coverage for linked-requisition assignment, planner task/event creation, audit evidence, outbox evidence, and queue removal after assignment.
- Verified Gate 3 migrations against a copied SQLite database and generated the production-direction MySQL dry-run output.
- Reran protected Gate 3 regression evidence: targeted backend checks, React tests, API regression, unit checks, security checks, production build, and Playwright e2e all passed.
- Added additive Gate 4 schema for `service_client_submissions`, `service_submission_candidates`, `service_client_decisions`, and the protected `application_events` history table.
- Added controlled client submission APIs that intentionally expose selected existing applications to a service client without creating duplicate candidate records.
- Added client decision APIs for Shortlist, Reject, Hold, Request More Profiles, Request Clarification, and Request Interview.
- Reused existing `applications` and `candidates` as the source of truth; service submission rows store references plus a masked client-facing profile snapshot.
- Added decision side effects through existing workflow tables: `application_events`, `recruitment_tasks`, `audit_logs`, and `outbox_events`.
- Added a Recruitment Services dashboard panel for client submission batches and Gate 4 delivery metrics.
- Added targeted backend coverage proving selected applications can be submitted, shortlisted, audited, outboxed, and advanced without duplicating candidate records.
- Verified Gate 4 migrations against a copied SQLite database and generated the production-direction MySQL dry-run output.
- Reran Gate 4 regression evidence: API regression, React tests, full `npm test`, production build, and Playwright e2e passed.
- Added additive Gate 5 schema for `service_placements`, `service_fee_calculations`, `service_billing_instructions`, `service_invoices`, `service_invoice_lines`, `service_payments`, `service_payment_allocations`, and `service_collection_actions`.
- Added protected placement confirmation, fee calculation, billing instruction, invoice issue, payment allocation, and collections action APIs.
- Reused existing `applications`, `candidates`, `offers`, and `preboarding_tasks` as the source of truth. Gate 5 does not create duplicate candidate, application, interview, offer, or onboarding engines.
- Added placement side effects through existing workflow contracts: application status moves to hired context, application history is recorded, audit rows are written, and outbox events are emitted.
- Added a Recruitment Services dashboard panel for placement-to-payment control, billing-ready placements, open service invoices, collection risk, and collected revenue.
- Added targeted backend coverage proving a joined candidate can complete a placement-to-payment workflow with fee calculation, invoice, partial payment, final payment, audit rows, outbox events, and no duplicate candidate creation.
- Added React coverage proving the Gate 5 finance panel renders placement and invoice records when the module receives finance data.
- Verified Gate 5 migrations against a copied SQLite database and generated the production-direction MySQL dry-run output.
- Reran Gate 5 regression evidence: security regression, API regression, React tests, full `npm test`, production build, and Playwright e2e all passed.

## Blockers Before Feature Expansion

No active Gate 5 blocker is known. Gate 2 evidence is captured at:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-2-20260617-232200`

Gate 3 evidence is captured at:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-3-20260618-001129`

Gate 4 evidence is captured at:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-4-20260618-010134`

Gate 5 evidence is captured at:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-5-20260618-014128`

## Next Action

Proceed to Gate 6 only after reviewing the Gate 5 evidence and confirming the next work continues to reuse protected Internal Recruitment records. Gate 6 should focus on broader services dashboards, loading/error/empty state coverage, cross-organization security coverage for expanded services surfaces, and end-to-end UI acceptance around the full local services workflow.

## Completion Rule

Do not mark Recruitment Services complete until:

- Existing protected Internal Recruitment build and regression tests pass.
- New Recruitment Services tests pass.
- Additive migrations are verified against a copied database.
- Security and organization-isolation evidence is recorded.
- Provider readiness is honest.
- End-to-end services workflow evidence is recorded.
