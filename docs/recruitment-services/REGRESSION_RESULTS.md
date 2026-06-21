# ACME RMM Recruitment Services - Regression Results

Date: 2026-06-17

## Gate 0 Baseline

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-0-20260617-220846`

| Command | Result | Notes |
| --- | --- | --- |
| `npm run build` | Passed | Vite build completed. Bundle-size warning only. |
| `npm test` | Passed | Service checks, API smoke/regression, security access, and React tests passed. |
| `npm run test:e2e` | Failed | 27 passed, 10 skipped, 8 failed. Failures are from two repeated tests across four desktop/tablet projects. |
| `npm run test:e2e` after harness repair | Passed | 35 passed, 10 skipped. Evidence file: `npm-run-test-e2e-after-harness-fix.log`. |

## E2E Failures To Repair

1. `integrations route renders provider readiness instead of a blank page`
   - Cause: strict Playwright heading lookup for `OpenAI` matches two elements.
   - Required fix: make the assertion unambiguous or improve accessible labels without changing the user-facing Integrations workflow.

2. `recruitment planner creates tasks and schedules local meetings`
   - Cause: the product label is now `Planning Module`, while the test still expects `Recruitment Planner`.
   - Required fix: update the regression test to the current protected label and keep task/meeting creation assertions intact.

## Harness Repair

Two regression-harness adjustments were made:

- Integrations e2e now scopes `OpenAI` and `Email SMTP` checks to runtime provider cards to avoid strict locator ambiguity.
- Planning e2e now verifies the current protected label `Planning Module` and current panel headings.

## Status

Protected baseline is documented and reproducible. Gate 4 delivery bridge evidence is recorded behind feature flags while the protected Internal Recruitment workflow remains unchanged.

## Gate 1 Targeted Checks

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-1-20260617-225222`

| Command | Result | Notes |
| --- | --- | --- |
| `node --no-warnings server/tests/recruitment-services-shell.test.js` | Passed | Verifies disabled status, gated dashboard 403, enabled dashboard payload, and preserved internal boundary metadata. |
| `npx vitest run --environment jsdom tests/react/RecruitmentServicesFlags.test.jsx` | Passed | Verifies the UI route remains hidden unless `VITE_RECRUITMENT_SERVICES_ENABLED=true`. |
| `npm run build` | Passed | Vite build completed. Existing bundle-size warning only. Evidence file: `npm-run-build.log`. |
| `npm test` | Passed | Service, API, security, Recruitment Services shell, and React tests passed. Evidence file: `npm-test.log`. |
| `npm run test:e2e` | Passed | 35 passed and 10 expected skips. Evidence file: `npm-run-test-e2e.log`. |

## Gate 2 Targeted Checks

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-2-20260617-232200`

| Command | Result | Notes |
| --- | --- | --- |
| `node --no-warnings server/tests/recruitment-services-shell.test.js` | Passed | Confirms the status/dashboard gate still behaves after release gate changed to Gate 2. |
| `node --no-warnings server/tests/recruitment-services-foundation.test.js` | Passed | Creates a service client, service contract, and service requirement in an in-memory SQLite schema; verifies tenant scope plus audit/outbox hooks. |
| `npx vitest run --environment jsdom tests/react/RecruitmentServicesFlags.test.jsx` | Passed | Confirms the frontend module remains hidden unless explicitly enabled. |
| `npm run migrate:sqlite` against copied database | Passed | Evidence files: `sqlite-copy.log`, `npm-run-migrate-sqlite.log`, and `sqlite-verification.log`. Verification confirms `service_clients`, `service_contracts`, and `service_requirements` exist. |
| `npm run migrate:mysql` | Passed | Dry-run only by project policy. Evidence file: `npm-run-migrate-mysql-dry-run.log`. |
| `npm test` | Passed | Service checks, API smoke/regression, security access, Recruitment Services tests, and 11 React test files passed. Evidence file: `npm-test.log`. |
| `npm run build` | Passed | Vite production build completed. Existing bundle-size warning only. Evidence file: `npm-run-build.log`. |
| `npm run test:e2e` | Passed | 35 passed and 10 expected skips. Evidence file: `npm-run-test-e2e.log`. |

## Gate 2 Warnings

- Vite reported the existing large JavaScript chunk warning after production build. This is non-blocking and existed outside the Recruitment Services gate.
- Node emitted experimental SQLite warnings during e2e server startup. This is non-blocking because the project currently uses `node:sqlite`.

## Gate 3 Targeted Checks

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-3-20260618-001129`

| Command | Result | Notes |
| --- | --- | --- |
| `node --no-warnings server/tests/recruitment-services-shell.test.js` | Passed | Confirms status/dashboard gating still reports the Recruitment Services boundary after release gate moved to Gate 3. |
| `node --no-warnings server/tests/recruitment-services-foundation.test.js` | Passed | Confirms Gate 2 client, contract, and requirement creation still works after assignment schema additions. |
| `node --no-warnings server/tests/recruitment-services-assignment.test.js` | Passed | Verifies linked-requisition requirement assignment, active assignment persistence, requirement event history, planner task/event creation, audit logs, outbox events, and queue removal after assignment. |
| `npm run test:ui` | Passed | 11 React test files and 15 tests passed. |
| `npm run migrate:sqlite` against copied database | Passed | Evidence files: `sqlite-copy.log`, `npm-run-migrate-sqlite.log`, and `sqlite-verification.log`. Verification confirms `service_recruiter_assignments` and `service_requirement_events` exist with expected indexes and foreign keys. |
| `npm run migrate:mysql` | Passed | Dry-run only by project policy. Evidence file: `npm-run-migrate-mysql-dry-run.log`. |
| `npm run test:api` | Passed | Existing API smoke, requisition creation, planner regression, and all Recruitment Services backend tests passed. |
| `node --no-warnings tests/unit/services.test.js` | Passed | Existing service unit checks passed. |
| `node --no-warnings server/tests/security-access.test.js` | Passed | Security access, webhook, and tenant isolation checks passed. |
| `npm run build` | Passed | Vite production build completed. Existing bundle-size warning only. |
| `npm run test:e2e` | Passed | 35 passed and 10 expected skips. Existing Node SQLite experimental warning only. |

## Gate 3 Warnings

- Vite reported the existing large JavaScript chunk warning after production build. This is non-blocking and is not introduced by the Gate 3 Recruitment Services assignment work.
- Node emitted experimental SQLite warnings during e2e server startup. This is non-blocking because the project currently uses `node:sqlite`.
- No live external provider-side mutation was triggered in Gate 3. Assignment writes local service records, planner records, audit rows, and outbox events; downstream external delivery remains provider-adapter controlled.

## Gate 4 Targeted Checks

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-4-20260618-010134`

| Command | Result | Notes |
| --- | --- | --- |
| `npm run migrate:sqlite` against copied database | Passed | Evidence files: `sqlite-copy.log`, `sqlite-migration.log`, and `sqlite-verification.log`. Verification confirms `service_client_submissions`, `service_submission_candidates`, `service_client_decisions`, and `application_events` exist. |
| `npm run migrate:mysql` | Passed | Dry-run only by project policy. Evidence file: `mysql-migration-dry-run.log`. |
| `npm run test:api` | Passed | Existing API smoke, requisition creation, planner regression, and all Recruitment Services backend tests passed, including the Gate 4 delivery bridge test. |
| `npm run test:ui` | Passed | 11 React test files and 15 tests passed. |
| `npm test` | Passed | Service unit checks, API smoke/regression, security access, all Recruitment Services backend tests, and React tests passed. Evidence file: `npm-test.log`. |
| `npm run build` | Passed | Vite production build completed. Existing bundle-size warning only. Evidence file: `npm-run-build.log`. |
| `npm run test:e2e` | Passed | 35 passed and 10 expected skips. Existing Node SQLite experimental warning only. Evidence file: `npm-run-test-e2e.log`. |

## Gate 4 Warnings

- No live external provider-side mutation was triggered in Gate 4. Client submissions and decisions write local service records, application history, recruiter tasks, audit rows, and outbox events; downstream client portal or messaging delivery remains provider-adapter controlled.
- Vite reported the existing large JavaScript chunk warning after production build. This is non-blocking and is not introduced by the Gate 4 Recruitment Services delivery bridge work.
- Node emitted experimental SQLite warnings during e2e server startup. This is non-blocking because the project currently uses `node:sqlite`.

## Gate 5 Targeted Checks

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-5-20260618-014128`

| Command | Result | Notes |
| --- | --- | --- |
| `npm run migrate:sqlite` against copied database | Passed | Evidence files: `rmm-gate5-migration-copy.sqlite`, `sqlite-migration.log`, and `sqlite-table-verification.log`. Verification confirms `service_placements`, `service_fee_calculations`, `service_billing_instructions`, `service_invoices`, `service_invoice_lines`, `service_payments`, `service_payment_allocations`, and `service_collection_actions` exist with expected columns. |
| `npm run migrate:mysql` | Passed | Dry-run only by project policy. Evidence file: `mysql-migration-dry-run.log`. |
| `node --no-warnings server/tests/recruitment-services-finance.test.js` | Passed | Verifies placement confirmation, fee calculation, billing instruction, invoice issue, partial payment, final payment, collection actions, audit rows, outbox events, and no duplicate candidate creation. |
| `npm run test:api` | Passed | Existing API smoke, requisition creation, planner regression, and all Recruitment Services backend tests passed through Gate 5. Evidence file: `api-regression.log`. |
| `npm run test:ui` | Passed | 12 React test files and 16 tests passed, including Gate 5 finance dashboard rendering. Evidence file: `react-regression.log`. |
| `npm run test:security` | Passed | Security access, webhook, and tenant isolation checks passed. Evidence file: `security-regression.log`. |
| `npm test` | Passed | Service unit checks, API smoke/regression, security access, all Recruitment Services backend tests through Gate 5, and 12 React test files passed. Evidence file: `npm-test.log`. |
| `npm run build` | Passed | Vite production build completed. Existing bundle-size warning only. Evidence file: `npm-run-build.log`. |
| `npm run test:e2e` | Passed | 35 passed and 10 expected skips. Existing Node SQLite experimental warning only. Evidence file: `npm-run-test-e2e.log`. |

## Gate 5 Warnings

- No live external provider-side mutation was triggered in Gate 5. Placement finance writes local service records, updates existing application state, records application history, creates audit rows, and emits outbox events. ERP/accounting export, payment gateway reconciliation, live client portal notifications, and provider-side document delivery remain adapter-controlled and not configured unless separately verified.
- Vite may continue to report the existing large JavaScript chunk warning after production build. This is non-blocking unless a new build failure appears during final Gate 5 evidence capture.
- Node may emit experimental SQLite warnings during e2e server startup because the project currently uses `node:sqlite`.
