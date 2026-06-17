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

## Feature-Flag Boundary

When `RECRUITMENT_SERVICES_ENABLED=false`, the new section must be hidden and the existing Internal Recruitment behavior must remain unchanged.
