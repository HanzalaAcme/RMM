# ACME RMM Recruitment Services - End-To-End Acceptance

## Required Acceptance Flow

The final local demonstration must prove:

1. Client or affiliate is created and approved.
2. Contract and rate card are active.
3. Client requirement is submitted and sales approved.
4. Requirement links to an existing requisition.
5. Recruiter assignment is saved.
6. Existing candidate/application is intentionally submitted to the client.
7. Client decision is saved.
8. Existing interview, offer, and pre-boarding context is reused.
9. Placement is confirmed.
10. Fee calculation, billing instruction, invoice, payment allocation, and collections status persist.
11. Dashboards refresh from backend data.
12. Audit and outbox records exist for major mutations.
13. Cross-organization access is denied.

## Status

In progress by protected gate. Gate 5 now covers items 1 through 10 at the local backend/runtime level: service client, contract, requirement, linked internal requisition, recruiter assignment, controlled client submission, client decision, application history, recruiter task, placement confirmation, fee calculation, billing instruction, invoice issue, partial payment, full payment, collection action history, audit rows, outbox events, and cross-tenant/security regression evidence from the protected suite.

Gate 5 deliberately reuses the existing `requisitions`, `candidates`, `applications`, `offers`, and pre-boarding context instead of creating a second recruitment engine. The finance path is locally demonstrable and traceable from a joined application into placement, billing, invoice, payment allocation, and paid placement status.

Remaining acceptance work before the entire Recruitment Services module can be marked fully complete:

- Gate 6 dashboard-quality coverage across every planned services route.
- Explicit service-context UI views for interview, offer, and onboarding drill-downs beyond the local backend links.
- Provider-side proof for any live client portal, ERP/accounting, payment gateway, messaging, or document-delivery integration that ACME chooses to enable.
- Final full protected regression evidence for Gate 5 and the later controlled-release gate.
