# Functional Action Audit

This audit tracks visible cards and buttons that previously looked interactive but needed explicit routes or backend actions.

| Area | Control | Destination or backend action | Permission | Test status |
| --- | --- | --- | --- | --- |
| Command/Admin | Review admin configuration | `/app/admin` | `admin.manage` | Verified by registry and build |
| Command/Admin | Check integration readiness | `/app/integrations`, backed by `GET /api/admin/integrations/readiness` | `integration.read` | Verified by registry and security API test |
| Command/Admin | Review audit evidence | `/app/audit`; audit rows open `/app/audit/:auditId` via `GET /api/records/audit/:id` | `audit.read` | Verified by registry and build |
| Role workspaces | Role task cards | Route target from `src/config/navigation.js` through `ActionCardLink` | Role-scoped navigation | Verified by semantic anchor rendering |
| Requisitions | New requisition | Opens `CreateRequisitionDialog`; submits `POST /api/requisitions` with idempotency key | Admin, TA Lead, Recruiter, Hiring Manager | Covered by API route and build |
| Requisitions | AI rank | `POST /api/requisitions/:id/recommendations/rank` | Staff role | Existing backend action |
| Candidates | Candidate directory row/name | `/app/candidates/:candidateId` and rich record panel | Role-scoped candidate access | Existing security test covers record detail |
| Pipeline | Candidate/application card actions | `/app/pipeline/applications/:applicationId` plus backend transition dialog | Staff role and workflow guards | Existing security test covers application detail |
| Interviews | AI Interview Priority Planner refresh | `POST /api/ai/interviews/prioritize` | Admin, TA Lead, Recruiter | Covered by security API test |
| Interviews | Priority queue list/detail | `GET /api/ai/interviews/priorities` and `GET /api/ai/interviews/priorities/:applicationId` | Admin, TA Lead, Recruiter, Hiring Manager, Interviewer | Covered by security API test |
| Interviews | Schedule interview | Opens scheduling dialog; submits `POST /api/interviews` | Staff interview access | Build verified |
| Interviews | Override priority | `POST /api/ai/interviews/priorities/:applicationId/override` | Admin, TA Lead, Recruiter | Covered by security API test |
| Offers | Send signature | `POST /api/offers/:id/send-signature` | Staff offer access | Existing backend action |
| Pre-boarding | Checklist status/task toggle | `POST /api/preboarding/:id/toggle` | Staff preboarding access | Existing backend action |
| Agencies | SLA follow-up | `POST /api/agencies/:id/sla-follow-up` | Staff agency access | Existing backend action |
| Talent pools | Refresh pool | `POST /api/talent-pools/generate` | Staff access | Existing backend action |
| Integrations | Neon test | `POST /api/integrations/neon/test` | Admin/integration access | Existing backend action |
| Integrations | Twilio test | `POST /api/integrations/twilio/test` | Admin/integration access | Existing security test covers CSRF path |
| AI sidecar | Module AI buttons | `POST /api/ai/:moduleKey/:actionKey` or explicit navigation action | Role-scoped AI access | Existing service unit test covers local AI result |

Controls that do not have a real destination or backend action should be rendered as informational content, without hover or button styling.
