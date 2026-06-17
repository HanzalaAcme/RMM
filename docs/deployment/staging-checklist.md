# Staging Checklist

- Run `npm test`.
- Run `npm run build`.
- Run `npm run migrate:sqlite` locally or approved MySQL migrations in staging.
- Confirm `/api/health` returns `ok: true`.
- Confirm `/api/ready` returns HTTP 200 after tenant setup.
- Confirm `RMM_ENABLE_DEV_AUTH` is disabled for production-like environments.
- Confirm `.env.local`, `data/`, logs, and SQLite files are not included in deployment artifacts.
- Verify setup token, webhook secret, SMTP, OpenAI/Azure, DocuSign, and storage secrets are provided from environment variables or Key Vault.
- Run candidate/staff/admin access checks against staging.
