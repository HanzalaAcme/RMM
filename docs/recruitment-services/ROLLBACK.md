# ACME RMM Recruitment Services - Rollback Plan

## Feature Flag Rollback

Set:

```text
RECRUITMENT_SERVICES_ENABLED=false
SERVICES_CLIENT_PORTAL_ENABLED=false
SERVICES_COMMERCIAL_ENABLED=false
SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED=false
SERVICES_SOURCING_ENABLED=false
SERVICES_ENGAGEMENT_ENABLED=false
SERVICES_AI_SCREENING_ENABLED=false
SERVICES_FINANCE_ENABLED=false
SERVICES_COLLECTIONS_ENABLED=false
```

This must hide the Recruitment Services UI, prevent new services workers/actions, and return controlled disabled responses from services APIs.

## Database Rollback

All services tables must be additive. Rollback should disable the feature first, then drop only `service_` tables created by the module if a clean rollback is required in a copied environment. Protected internal recruitment tables must not be dropped, renamed, or reset.

Current additive Recruitment Services rollback order through Gate 5:

```sql
DROP TABLE IF EXISTS service_collection_actions;
DROP TABLE IF EXISTS service_payment_allocations;
DROP TABLE IF EXISTS service_payments;
DROP TABLE IF EXISTS service_invoice_lines;
DROP TABLE IF EXISTS service_invoices;
DROP TABLE IF EXISTS service_billing_instructions;
DROP TABLE IF EXISTS service_fee_calculations;
DROP TABLE IF EXISTS service_placements;
DROP TABLE IF EXISTS service_client_decisions;
DROP TABLE IF EXISTS service_submission_candidates;
DROP TABLE IF EXISTS service_client_submissions;
DROP TABLE IF EXISTS service_requirement_events;
DROP TABLE IF EXISTS service_recruiter_assignments;
DROP TABLE IF EXISTS service_requirements;
DROP TABLE IF EXISTS service_contracts;
DROP TABLE IF EXISTS service_clients;
```

`application_events` is an additive protected-history table used by the delivery bridge. Drop it only in a copied rollback rehearsal after confirming no other current workflow depends on it:

```sql
DROP TABLE IF EXISTS application_events;
```

Do not roll back by deleting candidates, applications, requisitions, interviews, offers, onboarding tasks, audit logs, or outbox events.

Gate 5 rollback must be rehearsed only against a copied database. Because placements, invoices, payments, and collection actions are financial evidence, production rollback should normally disable the feature flags and retain records unless ACME explicitly authorizes a destructive copied-environment rollback.

## Runtime Backup

Gate 0 backup location:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\data\backups\pre-recruitment-services-20260617-220846`
