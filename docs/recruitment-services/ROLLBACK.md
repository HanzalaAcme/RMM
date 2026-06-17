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

## Runtime Backup

Gate 0 backup location:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\data\backups\pre-recruitment-services-20260617-220846`
