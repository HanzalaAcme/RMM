# ACME RMM Recruitment Services - Route And API Map

## Existing Protected Routes

Existing `/app/:module` routes remain protected and must not be renamed.

## Planned Frontend Routes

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
