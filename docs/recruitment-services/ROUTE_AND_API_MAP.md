# ACME RMM Recruitment Services - Route And API Map

## Existing Protected Routes

Existing `/app/:module` routes remain protected and must not be renamed.

## Planned Frontend Routes

- `/app/recruitment-services` - Gate 1 shell route, hidden unless `VITE_RECRUITMENT_SERVICES_ENABLED=true`.
- `/app/recruitment-services/dashboard`
- `/app/recruitment-services/clients`
- `/app/recruitment-services/contracts`
- `/app/recruitment-services/requirements`
- `/app/recruitment-services/sales-review`
- `/app/recruitment-services/assignments`
- `/app/recruitment-services/intelligence`
- `/app/recruitment-services/sourcing`
- `/app/recruitment-services/engagement`
- `/app/recruitment-services/submissions`
- `/app/recruitment-services/placements`
- `/app/recruitment-services/billing`
- `/app/recruitment-services/invoices`
- `/app/recruitment-services/collections`
- `/app/recruitment-services/analytics`

## Planned API Root

All services endpoints will be mounted under:

`/api/recruitment-services`

Every mutation must use tenant context, permission checks, validation, audit logging, and outbox/domain events.

## Gate 1 Implemented API

- `GET /api/recruitment-services/status`
  - Requires staff authentication.
  - Returns module state, release gate, API root, and all Recruitment Services feature flags.
  - Remains available when the module is disabled so operators can verify controlled release state.

- `GET /api/recruitment-services/dashboard`
  - Requires staff authentication.
  - Requires `RECRUITMENT_SERVICES_ENABLED=true`.
  - Returns an empty shell dashboard with protected boundary metadata, bridge targets, workstream flags, and honest provider states.

## Gate 1 Route Guard

The frontend navigation entry and route permission are hidden unless `VITE_RECRUITMENT_SERVICES_ENABLED=true`. Direct navigation to `/app/recruitment-services` falls back to the user's default module when the flag is not enabled.

## Gate 2 Implemented API

- `GET /api/recruitment-services/clients`
  - Requires staff authentication, `RECRUITMENT_SERVICES_ENABLED=true`, and `SERVICES_CLIENT_PORTAL_ENABLED=true`.
  - Returns tenant-scoped service clients only.

- `GET /api/recruitment-services/clients/:id`
  - Requires the same client portal flags.
  - Returns one tenant-scoped service client or `SERVICE_CLIENT_NOT_FOUND`.

- `POST /api/recruitment-services/clients`
  - Requires Admin or TA Lead.
  - Creates a `service_client` record and emits `audit_logs` plus `service.client.created` outbox event.

- `GET /api/recruitment-services/contracts`
  - Requires staff authentication, `RECRUITMENT_SERVICES_ENABLED=true`, and `SERVICES_COMMERCIAL_ENABLED=true`.
  - Returns tenant-scoped service contracts with client display names.

- `GET /api/recruitment-services/contracts/:id`
  - Requires the same commercial flags.
  - Returns one tenant-scoped service contract or `SERVICE_CONTRACT_NOT_FOUND`.

- `POST /api/recruitment-services/contracts`
  - Requires Admin, TA Lead, or Finance.
  - Validates the service client exists in the tenant, creates a `service_contract`, and emits `service.contract.created`.

- `GET /api/recruitment-services/requirements`
  - Requires staff authentication, `RECRUITMENT_SERVICES_ENABLED=true`, and `SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED=true`.
  - Returns tenant-scoped external service requirements with optional linked requisition code.

- `GET /api/recruitment-services/requirements/:id`
  - Requires the same requirement intelligence flags.
  - Returns one tenant-scoped service requirement or `SERVICE_REQUIREMENT_NOT_FOUND`.

- `POST /api/recruitment-services/requirements`
  - Requires Admin, TA Lead, or Recruiter.
  - Validates client, optional contract, and optional linked requisition tenant ownership before creating `service_requirement` and `service.requirement.created`.

## Gate 3 Implemented API

- `GET /api/recruitment-services/assignments/queue`
  - Requires staff authentication, `RECRUITMENT_SERVICES_ENABLED=true`, and `SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED=true`.
  - Requires Admin, TA Lead, or Recruiter.
  - Returns approved or open tenant-scoped service requirements that do not have an active service recruiter assignment.
  - Excludes service requirements already in assigned, delivery, fulfilled, closed, or cancelled states.

- `GET /api/recruitment-services/assignments`
  - Requires the same requirement-intelligence feature flags.
  - Requires Admin, TA Lead, or Recruiter.
  - Returns tenant-scoped service recruiter assignments with linked requirement, internal requisition, recruiter, sourcer, and assignee display context.
  - Accepts optional `status`; default is `Active`, and `All` returns all assignment states.

- `GET /api/recruitment-services/requirements/:id/assignment`
  - Requires the same requirement-intelligence feature flags.
  - Requires Admin, TA Lead, or Recruiter.
  - Returns the service requirement, the current active assignment when present, and service requirement event history.

- `POST /api/recruitment-services/requirements/:id/assign`
  - Requires Admin or TA Lead.
  - Requires the target service requirement to belong to the current tenant and be linked to an existing internal requisition.
  - Validates selected recruiter, sourcer, and secondary recruiter as active tenant users.
  - Reassigns any previous active service assignment before creating the new one.
  - Updates service requirement status to `Recruiter Assigned`.
  - Writes assignment evidence to `service_recruiter_assignments` and transition evidence to `service_requirement_events`.
  - Creates an existing `recruitment_tasks` follow-up and an existing `planner_events` calendar bookmark.
  - Emits audit records and outbox events for the service assignment, planner task, and planner event.

## Gate 4 Implemented API

- `GET /api/recruitment-services/submissions`
  - Requires staff authentication, `RECRUITMENT_SERVICES_ENABLED=true`, and `SERVICES_SOURCING_ENABLED=true`.
  - Requires Admin, TA Lead, or Recruiter.
  - Returns tenant-scoped client submission batches with service requirement, client, recruiter, and candidate counts.

- `GET /api/recruitment-services/submissions/:id`
  - Requires the same sourcing feature flags.
  - Requires Admin, TA Lead, or Recruiter.
  - Returns one tenant-scoped submission batch, its linked service requirement and client, and intentionally submitted candidate rows only.
  - Candidate profile snapshots are masked for client-safe review and do not expose the full internal candidate directory.

- `POST /api/recruitment-services/submissions`
  - Requires Admin, TA Lead, or Recruiter.
  - Requires the target service requirement to belong to the tenant, be active in delivery, and be linked to an existing internal requisition.
  - Requires every selected `application_id` to belong to that linked internal requisition and current tenant.
  - Creates `service_client_submissions` and `service_submission_candidates` rows referencing existing `applications` and `candidates`.
  - Updates selected applications to client-review context, writes `application_events`, and emits audit plus outbox evidence.
  - Does not create duplicate candidate, application, requisition, interview, offer, or onboarding records.

- `POST /api/recruitment-services/submissions/:id/decisions`
  - Requires Admin, TA Lead, or Recruiter.
  - Accepts `Shortlist`, `Reject`, `Hold`, `Request More Profiles`, `Request Clarification`, or `Request Interview`.
  - Validates that the submission candidate belongs to the submission and current tenant.
  - Persists the structured client decision in `service_client_decisions`.
  - Updates the existing application history and current application stage/status when the decision changes delivery state.
  - Creates recruiter follow-up tasks for actionable client decisions and emits audit plus outbox evidence.

## Gate 5 Implemented API

- `GET /api/recruitment-services/placements`
  - Requires staff authentication, `RECRUITMENT_SERVICES_ENABLED=true`, and `SERVICES_FINANCE_ENABLED=true`.
  - Requires Admin, TA Lead, Recruiter, or Finance.
  - Returns tenant-scoped service placements with linked service requirement, client, internal requisition, candidate, and application context.

- `GET /api/recruitment-services/placements/:id`
  - Requires the same finance feature flags and roles.
  - Returns one tenant-scoped service placement plus its fee calculation, billing instruction, invoice, invoice lines, collection actions, and payment allocations when present.

- `POST /api/recruitment-services/placements`
  - Requires Admin, TA Lead, or Recruiter.
  - Requires the service requirement to belong to the tenant and be linked to an existing internal requisition.
  - Requires the selected application to belong to the linked requisition and current tenant.
  - Requires the candidate to have an accepted, signed, or signature-requested offer before placement can be confirmed.
  - Creates `service_placements` and `service_fee_calculations`, updates the service requirement to billing pending, updates the existing application to hired context, and emits audit plus outbox evidence.
  - Does not create duplicate candidate, application, offer, interview, or pre-boarding records.

- `POST /api/recruitment-services/placements/:id/billing-instructions`
  - Requires Admin, TA Lead, or Finance.
  - Requires an approved service fee calculation for the tenant-scoped placement.
  - Creates one `service_billing_instructions` row, updates the placement to billing initiated, and emits audit plus outbox evidence.

- `POST /api/recruitment-services/billing-instructions/:id/invoices`
  - Requires Admin, TA Lead, or Finance.
  - Requires a tenant-scoped billing instruction without an existing service invoice.
  - Creates `service_invoices`, `service_invoice_lines`, and an initial `service_collection_actions` row for invoice issue.
  - Updates the billing instruction to converted-to-invoice and the placement to invoiced.

- `GET /api/recruitment-services/invoices`
  - Requires Admin, TA Lead, or Finance.
  - Returns tenant-scoped service invoices and issue metadata.

- `POST /api/recruitment-services/invoices/:id/payments`
  - Requires `SERVICES_COLLECTIONS_ENABLED=true`.
  - Requires Admin, TA Lead, or Finance.
  - Rejects over-allocation and already-paid invoices.
  - Creates `service_payments`, `service_payment_allocations`, and a payment collection action.
  - Updates invoice status to partially paid or paid and updates the linked placement payment state.
