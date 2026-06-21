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

## Gate 1 Access

- The Recruitment Services shell is staff-only.
- Candidate accounts do not receive this route.
- The route is hidden for all roles unless `VITE_RECRUITMENT_SERVICES_ENABLED=true`.
- The backend dashboard endpoint is unavailable unless `RECRUITMENT_SERVICES_ENABLED=true`.
- Future gates must map each planned permission above to role-scoped middleware and object-level service organization checks.

## Gate 2 Access

| Surface | Feature flag | Read roles | Mutation roles | Object scope |
| --- | --- | --- | --- | --- |
| Service clients | `SERVICES_CLIENT_PORTAL_ENABLED` | Staff | Admin, TA Lead | `tenant_id` on `service_clients` |
| Service contracts | `SERVICES_COMMERCIAL_ENABLED` | Staff | Admin, TA Lead, Finance | `tenant_id` plus owning `service_client_id` |
| Service requirements | `SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED` | Staff | Admin, TA Lead, Recruiter | `tenant_id`, owning client, optional contract, optional requisition |

Every Gate 2 mutation records an audit event and an outbox event. Candidate actors remain excluded from all Recruitment Services endpoints.

## Gate 3 Access

| Surface | Feature flag | Read roles | Mutation roles | Object scope |
| --- | --- | --- | --- | --- |
| Assignment queue | `SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED` | Admin, TA Lead, Recruiter | None | `tenant_id` on `service_requirements`; excludes active assignment rows |
| Active assignments | `SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED` | Admin, TA Lead, Recruiter | None | `tenant_id` on `service_recruiter_assignments` plus linked requirement/requisition |
| Requirement assignment detail | `SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED` | Admin, TA Lead, Recruiter | None | `tenant_id` on `service_requirements` and `service_requirement_events` |
| Assign or reassign recruiter | `SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED` | Admin, TA Lead, Recruiter | Admin, TA Lead | `tenant_id`, linked internal requisition, active tenant recruiter users |

Gate 3 does not grant candidates, client users, agencies, or anonymous portal visitors access to internal recruiter assignment endpoints. Assignment mutation is blocked unless the service requirement is linked to an existing internal requisition.

## Gate 4 Access

| Surface | Feature flag | Read roles | Mutation roles | Object scope |
| --- | --- | --- | --- | --- |
| Client submission batches | `SERVICES_SOURCING_ENABLED` | Admin, TA Lead, Recruiter | Admin, TA Lead, Recruiter | `tenant_id` on submission, service requirement, client, selected application, and candidate |
| Submission detail | `SERVICES_SOURCING_ENABLED` | Admin, TA Lead, Recruiter | None | `tenant_id`; returns only deliberately submitted application/candidate references |
| Create client submission | `SERVICES_SOURCING_ENABLED` | Admin, TA Lead, Recruiter | Admin, TA Lead, Recruiter | Linked internal requisition and selected applications must belong to the same tenant |
| Record client decision | `SERVICES_SOURCING_ENABLED` | Admin, TA Lead, Recruiter | Admin, TA Lead, Recruiter | Submission candidate must belong to the submission and current tenant |

Gate 4 keeps client visibility controlled by batch membership. A client submission can reveal only the selected applications for the relevant service requirement, with a masked profile snapshot. It does not grant candidates, client users, agencies, or anonymous portal visitors direct access to the internal candidate directory.

## Gate 5 Access

| Surface | Feature flag | Read roles | Mutation roles | Object scope |
| --- | --- | --- | --- | --- |
| Service placements | `SERVICES_FINANCE_ENABLED` | Admin, TA Lead, Recruiter, Finance | Admin, TA Lead, Recruiter | `tenant_id` on placement, service requirement, service client, linked requisition, selected application, candidate, and offer |
| Placement detail and fee calculation | `SERVICES_FINANCE_ENABLED` | Admin, TA Lead, Recruiter, Finance | None | Tenant-scoped placement plus linked service finance records |
| Billing instructions | `SERVICES_FINANCE_ENABLED` | Admin, TA Lead, Finance | Admin, TA Lead, Finance | Tenant-scoped placement and approved fee calculation |
| Service invoices | `SERVICES_FINANCE_ENABLED` | Admin, TA Lead, Finance | Admin, TA Lead, Finance | Tenant-scoped billing instruction, placement, client, and invoice |
| Payments and allocations | `SERVICES_COLLECTIONS_ENABLED` | Admin, TA Lead, Finance | Admin, TA Lead, Finance | Tenant-scoped invoice, payment, allocation, placement, and collection action |

Gate 5 financial mutations are staff-only. Candidate, client, agency, anonymous, and cross-tenant actors cannot confirm placements, generate billing instructions, issue invoices, or allocate payments through these internal endpoints. Every placement, billing, invoice, and payment mutation writes audit and outbox evidence, and every list/detail route remains filtered by the authenticated tenant.
