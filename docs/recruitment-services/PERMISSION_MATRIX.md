# ACME RMM Recruitment Services - Permission Matrix

## Planned Permissions

- `recruitment_services.clients.read`
- `recruitment_services.clients.manage`
- `recruitment_services.contracts.manage`
- `recruitment_services.requirements.create`
- `recruitment_services.sales.approve`
- `recruitment_services.assignments.manage`
- `recruitment_services.submissions.create`
- `recruitment_services.submissions.review`
- `recruitment_services.placements.confirm`
- `recruitment_services.billing.submit`
- `recruitment_services.invoices.manage`
- `recruitment_services.payments.allocate`
- `recruitment_services.collections.manage`
- `recruitment_services.analytics.read`

## Enforcement Rule

Backend object-level authorization is mandatory. A user with route permission must still be denied when the target service record belongs to another unauthorized organization.
