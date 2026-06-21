# ACME RMM Recruitment Services - Database Migration Map

## Rule

All Recruitment Services schema changes must be additive and reversible. New tables use the `service_` prefix unless an existing convention requires otherwise.

## Planned Table Families

- `service_clients`
- `service_client_contacts`
- `service_client_users`
- `service_client_verifications`
- `service_client_approval_events`
- `service_contracts`
- `service_contract_versions`
- `service_rate_cards`
- `service_rate_card_items`
- `service_slas`
- `service_requirements`
- `service_sales_reviews`
- `service_recruiter_assignments`
- `service_requirement_events`
- `service_requirement_analysis_runs`
- `service_client_submissions`
- `service_submission_candidates`
- `service_client_decisions`
- `service_placements`
- `service_fee_calculations`
- `service_billing_instructions`
- `service_invoices`
- `service_invoice_lines`
- `service_payments`
- `service_payment_allocations`
- `service_collection_actions`

## Gate 2 Implemented Tables

### `service_clients`

Purpose: stores external client organizations for the Recruitment Services module without modifying internal company, department, or tenant tables.

Key fields:

- `tenant_id`
- `client_code`
- `name`
- `industry`
- `region`
- `primary_contact_*`
- `status`
- `metadata_json`

Verification query:

```sql
SELECT tenant_id, client_code, name, status
FROM service_clients
ORDER BY id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_clients;
```

Only use this rollback after dropping dependent service tables first.

### `service_contracts`

Purpose: stores commercial terms for service clients, including fee model, replacement period, payment terms, rate-card JSON, and contract status.

Key fields:

- `tenant_id`
- `service_client_id`
- `contract_code`
- `fee_model`
- `fee_percentage`
- `replacement_days`
- `payment_terms_days`
- `rate_card_json`
- `terms_json`

Verification query:

```sql
SELECT service_contracts.contract_code, service_clients.name, service_contracts.status
FROM service_contracts
JOIN service_clients ON service_clients.id = service_contracts.service_client_id
ORDER BY service_contracts.id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_contracts;
```

### `service_requirements`

Purpose: stores external client hiring requirements and optionally links them to existing internal requisitions. This table does not replace the protected `requisitions` workflow.

Key fields:

- `tenant_id`
- `service_client_id`
- `service_contract_id`
- `requisition_id`
- `requirement_code`
- `title`
- `priority`
- `status`
- `required_skills_json`
- `fulfillment_strategy_json`
- `risk_summary_json`

Verification query:

```sql
SELECT requirement_code, title, priority, status, requisition_id
FROM service_requirements
ORDER BY id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_requirements;
```

Gate 2 rollback order:

```sql
DROP TABLE IF EXISTS service_requirements;
DROP TABLE IF EXISTS service_contracts;
DROP TABLE IF EXISTS service_clients;
```

## Gate 3 Implemented Tables

### `service_recruiter_assignments`

Purpose: records the Recruitment Services assignment decision for an approved client requirement after that requirement has been linked to an existing protected internal requisition. It stores recruiter ownership, priority, target closure date, workload snapshot, and recommendation evidence without replacing the internal `requisitions` table.

Key fields:

- `tenant_id`
- `service_requirement_id`
- `requisition_id`
- `primary_recruiter_id`
- `sourcer_id`
- `secondary_recruiter_id`
- `priority`
- `target_closure_date`
- `status`
- `workload_snapshot_json`
- `recommendation_json`
- `assigned_by`

Verification query:

```sql
SELECT service_recruiter_assignments.id,
       service_requirements.requirement_code,
       requisitions.req_code AS linked_requisition,
       service_recruiter_assignments.status,
       service_recruiter_assignments.priority
FROM service_recruiter_assignments
JOIN service_requirements ON service_requirements.id = service_recruiter_assignments.service_requirement_id
JOIN requisitions ON requisitions.id = service_recruiter_assignments.requisition_id
ORDER BY service_recruiter_assignments.id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_recruiter_assignments;
```

### `service_requirement_events`

Purpose: stores state-transition evidence for service requirements, including recruiter assignment and reassignment events. This gives Recruitment Services its own service-domain history while the internal requisition workflow remains unchanged.

Key fields:

- `tenant_id`
- `service_requirement_id`
- `previous_status`
- `new_status`
- `event_type`
- `reason`
- `actor_user_id`
- `correlation_id`
- `metadata_json`

Verification query:

```sql
SELECT service_requirements.requirement_code,
       service_requirement_events.event_type,
       service_requirement_events.previous_status,
       service_requirement_events.new_status,
       service_requirement_events.created_at
FROM service_requirement_events
JOIN service_requirements ON service_requirements.id = service_requirement_events.service_requirement_id
ORDER BY service_requirement_events.id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_requirement_events;
```

Gate 3 rollback order:

```sql
DROP TABLE IF EXISTS service_requirement_events;
DROP TABLE IF EXISTS service_recruiter_assignments;
```

Gate 3 also writes to existing protected tables through existing table contracts only:

- `recruitment_tasks` receives a service assignment follow-up task.
- `planner_events` receives a service assignment target date bookmark.
- `audit_logs` receives service assignment, requirement transition, and planner task evidence.
- `outbox_events` receives retryable notification/workflow events.

These writes are runtime workflow records, not schema replacements.

## Gate 4 Implemented Tables

### `application_events`

Purpose: adds protected application history evidence used by the delivery bridge. It is additive to the existing application model and does not replace application status or stage fields.

Key fields:

- `application_id`
- `event_type`
- `from_stage`
- `to_stage`
- `actor_user_id`
- `notes`
- `created_at`

Verification query:

```sql
SELECT application_id, event_type, from_stage, to_stage, created_at
FROM application_events
ORDER BY id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS application_events;
```

### `service_client_submissions`

Purpose: stores a deliberate submission batch for a service client and service requirement. This table controls which existing internal applications are visible to client review.

Key fields:

- `tenant_id`
- `service_requirement_id`
- `service_client_id`
- `submission_code`
- `status`
- `recruiter_comments`
- `masking_policy_json`
- `submitted_by`
- `submitted_at`

Verification query:

```sql
SELECT service_client_submissions.submission_code,
       service_requirements.requirement_code,
       service_clients.name AS client_name,
       service_client_submissions.status
FROM service_client_submissions
JOIN service_requirements ON service_requirements.id = service_client_submissions.service_requirement_id
JOIN service_clients ON service_clients.id = service_client_submissions.service_client_id
ORDER BY service_client_submissions.id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_client_submissions;
```

### `service_submission_candidates`

Purpose: links submitted client candidates to existing `applications` and `candidates`, storing only a client-safe profile snapshot and submission-specific suitability context.

Key fields:

- `tenant_id`
- `service_client_submission_id`
- `application_id`
- `candidate_id`
- `suitability_score`
- `status`
- `profile_snapshot_json`
- `recruiter_comments`
- `submitted_at`
- `decision_at`

Verification query:

```sql
SELECT service_submission_candidates.id,
       service_client_submissions.submission_code,
       service_submission_candidates.application_id,
       service_submission_candidates.candidate_id,
       service_submission_candidates.status
FROM service_submission_candidates
JOIN service_client_submissions ON service_client_submissions.id = service_submission_candidates.service_client_submission_id
ORDER BY service_submission_candidates.id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_submission_candidates;
```

### `service_client_decisions`

Purpose: stores structured client decisions without granting access to the full internal candidate database. Decisions drive existing application history, recruiter tasks, audit logs, and outbox events.

Key fields:

- `tenant_id`
- `service_client_submission_id`
- `service_submission_candidate_id`
- `application_id`
- `candidate_id`
- `decision`
- `reason`
- `comments`
- `decided_by`
- `decided_at`
- `metadata_json`

Verification query:

```sql
SELECT service_client_decisions.decision,
       service_client_decisions.reason,
       service_client_decisions.application_id,
       service_client_decisions.decided_at
FROM service_client_decisions
ORDER BY service_client_decisions.id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_client_decisions;
```

Gate 4 rollback order:

```sql
DROP TABLE IF EXISTS service_client_decisions;
DROP TABLE IF EXISTS service_submission_candidates;
DROP TABLE IF EXISTS service_client_submissions;
DROP TABLE IF EXISTS application_events;
```

Gate 4 also writes to existing protected tables through existing table contracts only:

- `applications` receives stage/status updates for the intentionally submitted application.
- `application_events` records the application-level delivery history.
- `recruitment_tasks` receives client-decision follow-up tasks.
- `audit_logs` receives submission and decision evidence.
- `outbox_events` receives retryable downstream provider/workflow events.

These writes preserve existing candidate, application, interview, offer, and onboarding engines.

## Gate 5 Implemented Tables

### `service_placements`

Purpose: records a confirmed service placement for an existing application and candidate. It references the service requirement, service client, service contract, internal requisition, existing application, existing candidate, and accepted offer.

Key fields:

- `tenant_id`
- `service_requirement_id`
- `service_client_id`
- `service_contract_id`
- `requisition_id`
- `application_id`
- `candidate_id`
- `offer_id`
- `placement_code`
- `status`
- `joined_on`
- `billable_amount`
- `currency`

Verification query:

```sql
SELECT placement_code, status, application_id, candidate_id, joined_on, billable_amount
FROM service_placements
ORDER BY id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_placements;
```

### `service_fee_calculations`

Purpose: stores the auditable commercial calculation for a service placement, including fee model, percentage, billable base, calculated fee, and calculation JSON.

Verification query:

```sql
SELECT service_placement_id, fee_model, fee_percentage, billable_amount, fee_amount, status
FROM service_fee_calculations
ORDER BY id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_fee_calculations;
```

### `service_billing_instructions`

Purpose: records finance approval to invoice a service placement. It links one placement and one fee calculation to billing contact, purchase order, notes, and approval metadata.

Verification query:

```sql
SELECT instruction_code, service_placement_id, billing_amount, currency, status, approved_at
FROM service_billing_instructions
ORDER BY id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_billing_instructions;
```

### `service_invoices` and `service_invoice_lines`

Purpose: stores service invoice headers and invoice line items for placement fees. Invoice rows track issue date, due date, total, amount paid, balance due, and status.

Verification query:

```sql
SELECT service_invoices.invoice_number,
       service_invoices.status,
       service_invoices.total_amount,
       service_invoices.amount_paid,
       service_invoices.balance_due,
       service_invoice_lines.description
FROM service_invoices
LEFT JOIN service_invoice_lines ON service_invoice_lines.service_invoice_id = service_invoices.id
ORDER BY service_invoices.id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_invoice_lines;
DROP TABLE IF EXISTS service_invoices;
```

### `service_payments` and `service_payment_allocations`

Purpose: stores received payments and their allocation to service invoices. This allows partial payment and final payment without mutating the original candidate or offer records.

Verification query:

```sql
SELECT service_payments.payment_reference,
       service_payments.amount,
       service_payment_allocations.service_invoice_id,
       service_payment_allocations.allocated_amount
FROM service_payments
JOIN service_payment_allocations ON service_payment_allocations.service_payment_id = service_payments.id
ORDER BY service_payments.id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_payment_allocations;
DROP TABLE IF EXISTS service_payments;
```

### `service_collection_actions`

Purpose: records invoice issue and payment allocation collection actions, including due date, status, notes, and metadata for finance follow-up.

Verification query:

```sql
SELECT service_invoice_id, action_type, status, due_date, notes
FROM service_collection_actions
ORDER BY id DESC
LIMIT 10;
```

Rollback:

```sql
DROP TABLE IF EXISTS service_collection_actions;
```

Gate 5 rollback order:

```sql
DROP TABLE IF EXISTS service_collection_actions;
DROP TABLE IF EXISTS service_payment_allocations;
DROP TABLE IF EXISTS service_payments;
DROP TABLE IF EXISTS service_invoice_lines;
DROP TABLE IF EXISTS service_invoices;
DROP TABLE IF EXISTS service_billing_instructions;
DROP TABLE IF EXISTS service_fee_calculations;
DROP TABLE IF EXISTS service_placements;
```

Gate 5 also writes to existing protected tables through existing table contracts only:

- `applications` receives hired-context status/stage updates for the same existing application.
- `application_events` records the placement confirmation history.
- `audit_logs` receives placement, fee calculation, billing instruction, invoice, payment, and collection action evidence.
- `outbox_events` receives retryable service finance events for downstream adapters.

These writes preserve existing candidate, application, interview, offer, and pre-boarding engines.

## Verification Requirement

Every migration must include:

- Forward path.
- Rollback instructions.
- Verification query.
- Test against a copy of `data/rmm.sqlite` before touching the active demo database.

## Gate 2 Migration Evidence

Gate 2 was verified against a copied SQLite database, not the active runtime database.

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-2-20260617-232200`

Evidence files:

- `sqlite-copy.log` - copied the current SQLite database using `VACUUM INTO`.
- `npm-run-migrate-sqlite.log` - applied the SQLite schema to the copied database.
- `sqlite-verification.log` - confirmed `service_clients`, `service_contracts`, and `service_requirements` exist and `service_requirements` has five foreign-key relationships.
- `npm-run-migrate-mysql-dry-run.log` - captured the production-direction MySQL DDL dry run.

## Gate 3 Migration Evidence

Gate 3 was verified against a copied SQLite database, not the active runtime database.

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-3-20260618-001129`

Evidence files:

- `sqlite-copy.log` - copied the current SQLite database using `VACUUM INTO`.
- `npm-run-migrate-sqlite.log` - applied the SQLite schema to the copied database.
- `sqlite-verification.log` - confirmed `service_recruiter_assignments` and `service_requirement_events` exist, their expected indexes exist, and foreign keys are present.
- `npm-run-migrate-mysql-dry-run.log` - captured the production-direction MySQL DDL dry run and includes both Gate 3 tables.

## Gate 4 Migration Evidence

Gate 4 was verified against a copied SQLite database, not the active runtime database.

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-4-20260618-010134`

Evidence files:

- `sqlite-copy.log` - copied the current SQLite database using `VACUUM INTO`.
- `sqlite-migration.log` - applied the SQLite schema to the copied database.
- `sqlite-verification.log` - confirmed `service_client_submissions`, `service_submission_candidates`, `service_client_decisions`, and `application_events` exist with the expected columns.
- `mysql-migration-dry-run.log` - captured the production-direction MySQL DDL dry run and includes the Gate 4 delivery bridge tables.

## Gate 5 Migration Evidence

Gate 5 was verified against a copied SQLite database, not the active runtime database.

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-5-20260618-014128`

Evidence files:

- `rmm-gate5-migration-copy.sqlite` - copied active SQLite database used for migration verification.
- `sqlite-migration.log` - applied the SQLite schema to the copied database.
- `sqlite-table-verification.log` - confirmed `service_placements`, `service_fee_calculations`, `service_billing_instructions`, `service_invoices`, `service_invoice_lines`, `service_payments`, `service_payment_allocations`, and `service_collection_actions` exist with expected columns.
- `mysql-migration-dry-run.log` - captured the production-direction MySQL DDL dry run and includes the Gate 5 finance tables.
