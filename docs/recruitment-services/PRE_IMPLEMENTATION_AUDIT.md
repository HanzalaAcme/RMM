# ACME RMM Recruitment Services - Pre-Implementation Audit

Date: 2026-06-17
Workspace: `C:\Users\Zain Abdul Hai\Documents\Recruitment model`
Authoritative instruction: `C:\Users\Zain Abdul Hai\Downloads\ACME_RMM_Codex_Recruitment_Services_Protected_Execution_Plan - Copy.txt`

## Protected Baseline Rule

The current Internal Recruitment product is the protected core. Recruitment Services must be added as a separate bounded module, with additive schema changes, feature flags, backend authorization, audit/outbox evidence, and regression evidence. No broad rewrite of the existing app shell, navigation, global layout, existing routes, or existing recruitment engine is permitted.

## Repository State

- Git branch: `functional-recovery-dashboard-pass`
- Git history: no initial commit exists in this working tree, so a baseline tag cannot be created until a checkpoint commit exists.
- Git status at audit time: repository contains untracked project files and ignored runtime files. Runtime secrets and local data are ignored by `.gitignore`.
- Node version: `v22.14.0`
- npm version: `10.9.2`
- Frontend: Vite + React.
- Backend: Express 5 with SQLite through `node:sqlite`.
- Default API port: `4141`
- Default Vite port: `5173`
- Runtime database: `data/rmm.sqlite`

## Package Scripts

- `npm run dev`: starts API and web together through `concurrently`.
- `npm run dev:api`: starts `server/index.js`.
- `npm run dev:web`: starts Vite on `127.0.0.1`.
- `npm run build`: Vite production build.
- `npm test`: service checks, API regression checks, security checks, and React tests.
- `npm run test:e2e`: Playwright browser regression suite.
- `npm run migrate:sqlite`: SQLite migrations.
- `npm run trial:seed`, `npm run trial:seed:1000`, `npm run trial:cleanup`, and related trial commands exist for local dynamic/demo runs.

## Existing Frontend Map

Primary app host:

- `src/App.jsx`
- `src/config/navigation.js`
- `src/services/api.js`
- `src/styles/modules.css`
- `src/styles/final-polish.css`

Existing modules include:

- Command Center
- Planning Module
- Requisitions
- Job Postings
- Applicant Portal
- Candidates
- Pipeline
- Interviews
- Pre-boarding
- Offers
- Agencies
- Talent Pools
- Analytics
- AI Insights
- Integrations
- Admin
- Audit

The current module route style is `/app/:module`, with API access through `src/services/api.js`.

## Existing Backend Map

Server entry:

- `server/index.js`

Shared middleware:

- `server/middleware/correlation-id.js`
- `server/middleware/require-auth.js`
- `server/middleware/tenant-context.js`
- `server/middleware/idempotency.js`
- `server/middleware/require-role.js`
- `server/middleware/error-handler.js`

Existing API route modules:

- `server/routes/workspace.routes.js`
- `server/routes/requisitions.routes.js`
- `server/routes/interview-priority.routes.js`
- `server/routes/ai.routes.js`
- `server/routes/tasks.routes.js`
- `server/routes/calendar.routes.js`
- `server/routes/meetings.routes.js`
- `server/routes/planner.routes.js`
- `server/routes/candidates.routes.js`
- `server/routes/integrations.routes.js`
- `server/routes/reports.routes.js`
- `server/routes/pipeline.routes.js`
- `server/routes/interviews.routes.js`
- `server/routes/offers.routes.js`
- `server/routes/preboarding.routes.js`
- `server/routes/agencies.routes.js`
- `server/routes/applications.routes.js`

Existing service utilities relevant to the new module:

- `server/services/audit.service.js`
- `server/services/outbox.service.js`
- `server/services/rbac.service.js`
- `server/services/tenant.service.js`
- `server/services/provider-readiness.service.js`
- `server/services/notification.service.js`
- `server/services/job-board.service.js`
- `server/services/meeting.service.js`
- `server/services/offer-signature.service.js`

## Existing Database Baseline

Schema source:

- `server/schema.sql`
- `server/migrations/sqlite/*`
- `server/migrations/mysql/*`

Observed current SQLite row counts:

| Table | Count |
| --- | ---: |
| tenants | 1 |
| users | 5 |
| requisitions | 26 |
| candidates | 100 |
| applications | 100 |
| interviews | 107 |
| offers | 98 |
| preboarding_tasks | 97 |
| recruitment_tasks | 0 |
| planner_events | 332 |
| planner_meetings | 1 |
| job_postings | 108 |
| audit_logs | 3935 |
| outbox_events | 704 |
| integration_providers | 19 |

## Runtime Data Backup

Backup created before Recruitment Services implementation:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\data\backups\pre-recruitment-services-20260617-220846`

Backed up files when present:

- `data/rmm.sqlite`
- `data/rmm.sqlite-wal`
- `data/rmm.sqlite-shm`

Runtime data manifest:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-0-20260617-220846\data-file-manifest.csv`

## Baseline Commands And Results

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-0-20260617-220846`

| Command | Result | Evidence |
| --- | --- | --- |
| `npm run build` | Passed | `npm-run-build.log` |
| `npm test` | Passed | `npm-test.log` |
| `npm run test:e2e` | Failed before new module edits | `npm-run-test-e2e.log` |
| `npm run test:e2e` after regression harness repair | Passed | `npm-run-test-e2e-after-harness-fix.log` |

## Known Baseline Defects

The Playwright suite currently fails in two areas across desktop/tablet projects:

1. Integrations route strict locator conflict:
   - Test expects a single heading named `OpenAI`.
   - UI renders more than one heading with the exact accessible name `OpenAI`.
   - This is a test/UI accessibility ambiguity that must be resolved before using e2e as release evidence.

2. Planning route heading mismatch:
   - Test expects `Recruitment Planner`.
   - Current UI has been renamed to `Planning Module`.
   - The regression harness must be updated to match the current protected product label or the UI must expose a backward-compatible accessible landmark.

No Recruitment Services source implementation should be reported complete until these protected baseline defects are repaired and the e2e suite is rerun.

## Gate 0 Decision

The app builds, unit/API/security tests pass, runtime data is backed up, and the protected e2e suite passes after the smallest regression harness repair for current UI labels and accessible selector scoping.

Gate 1 may begin with feature flags plus an isolated Recruitment Services frontend/API shell. The original e2e baseline failure remains documented above for traceability.
