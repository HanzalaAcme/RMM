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

## Verification Requirement

Every migration must include:

- Forward path.
- Rollback instructions.
- Verification query.
- Test against a copy of `data/rmm.sqlite` before touching the active demo database.
