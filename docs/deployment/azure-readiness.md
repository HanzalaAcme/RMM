# Azure Deployment Readiness

## Runtime

- Build frontend with `npm run build`.
- Start API with `npm run start`.
- Health check: `GET /api/health`.
- Use Azure Container Apps or App Service for the Node process.

## Required Environment

Use Azure Key Vault or platform environment variables. Do not bake secrets into images.

- `RMM_SETUP_TOKEN`
- `RMM_LOCAL_ADMIN_PASSWORD`
- `RMM_WEBHOOK_SECRET`
- `OPENAI_API_KEY` or Azure OpenAI equivalents
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`
- `DOCUMENT_STORAGE_PROVIDER`
- `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_CONTAINER`
- `DOCUSIGN_*`
- Production database connection variables

## Readiness Checks

- `/api/health` returns `ok: true`.
- Setup status is configured after first tenant install.
- `RMM_ENABLE_DEV_AUTH` is not enabled in production.
- Secrets are resolved from Key Vault or environment variables.
- Webhook providers use HMAC or provider-native signature verification.

## Container Notes

The included Dockerfile builds the Vite frontend and runs the Express API. For production, route static frontend hosting through a CDN/App Service or serve `dist/` from the API only after an explicit static hosting decision.
