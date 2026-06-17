# Rollback Checklist

- Preserve database backup or point-in-time restore before migration.
- Keep previous container image tag available.
- Roll back application image first if schema is backward compatible.
- If schema rollback is required, use reviewed reverse migrations only.
- Pause outbound workers before rollback when provider calls may duplicate.
- Verify `/api/health`, `/api/ready`, login, public careers, and staff dashboard after rollback.
