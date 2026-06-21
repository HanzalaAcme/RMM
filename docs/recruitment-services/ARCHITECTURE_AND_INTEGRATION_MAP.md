# ACME RMM Recruitment Services - Architecture And Integration Map

## Target Shape

Recruitment Services will be added as a bounded module in the existing ACME RMM shell. Internal Recruitment remains the protected core.

New frontend root:

`src/modules/recruitment-services/`

New backend root:

`server/modules/recruitment-services/`

New API root:

`/api/recruitment-services`

## Integration Rule

Recruitment Services must reuse existing records:

- Requisitions
- Candidates
- Applications
- Interviews
- Offers
- Pre-boarding tasks

The services module may add client, commercial, submission, placement, billing, invoice, payment, and collection context, but it must not create a second recruitment engine.

## Supporting Context

The supporting ACME portal PDFs confirm the same bounded architecture: Recruitment Services adds client-facing, commercial, delivery, finance, and reporting layers around the existing recruitment lifecycle. They do not authorize replacing Internal Recruitment or exposing the internal candidate database directly to clients.

## Feature-Flag Boundary

When `RECRUITMENT_SERVICES_ENABLED=false`, the new section must be hidden and the existing Internal Recruitment behavior must remain unchanged.

## Gate 3 Assignment Bridge

Gate 3 adds a Recruitment Services assignment bridge rather than a second recruitment engine. A service requirement may be assigned to a recruiter only after it references an existing internal `requisitions.id`. The assignment action writes service-domain evidence to `service_recruiter_assignments` and `service_requirement_events`, then creates ordinary planner/task records through existing tables:

- `recruitment_tasks` for recruiter follow-up.
- `planner_events` for the target closure bookmark.
- `audit_logs` for service requirement transition, assignment, and planner evidence.
- `outbox_events` for retryable workflow notifications.

This preserves the protected Internal Recruitment lifecycle. The linked requisition remains the operational hiring record; Recruitment Services adds client/commercial ownership and assignment context around it.

## Gate 4 Delivery Bridge

Gate 4 adds controlled client submissions and client decisions without creating a second recruitment engine. A service submission batch must reference a service requirement that is linked to an existing internal requisition. Submitted candidates are represented by `service_submission_candidates` rows that point to the existing `applications.id` and `candidates.id`, plus a masked profile snapshot for client-safe review.

Client decisions write service-domain evidence to `service_client_decisions`, then update protected workflow records through existing contracts:

- `applications` remains the operational application record.
- `application_events` records stage/status history.
- `recruitment_tasks` receives recruiter follow-up actions when a client decision needs work.
- `audit_logs` records submission and decision activity.
- `outbox_events` emits retryable downstream workflow/provider events.

This satisfies the delivery-bridge requirement while preserving the existing interview, offer, and pre-boarding engines for later service-context views.

## Gate 5 Placement Finance Bridge

Gate 5 adds the commercial finance bridge after an existing application reaches a joinable/hired context. A service placement references the service requirement, service client, service contract, linked internal requisition, existing application, existing candidate, and existing offer. It does not create a duplicate candidate, application, offer, interview, or onboarding record.

The placement-to-payment workflow adds service-domain finance records while preserving the protected recruitment lifecycle:

- `service_placements` records joining confirmation and the placement state.
- `service_fee_calculations` stores fee inputs, formula version, tax, adjustments, and explainable totals.
- `service_billing_instructions` separates placement confirmation from finance approval.
- `service_invoices` and `service_invoice_lines` store issued invoice state and immutable line evidence.
- `service_payments` and `service_payment_allocations` support partial and full payment allocation.
- `service_collection_actions` records invoice issue, reminder, payment, and collections history.

The bridge also updates existing workflow records through stable contracts:

- `applications` is moved into hired context for the selected application.
- `application_events` records the placement transition.
- `audit_logs` records placement, billing, invoice, payment, and collection mutations.
- `outbox_events` emits retryable events for downstream provider adapters.

This completes the local Gate 5 trace from recruitment delivery to finance while leaving ERP, accounting, payment gateway, and client portal delivery behind provider adapters until those integrations are configured and verified.
