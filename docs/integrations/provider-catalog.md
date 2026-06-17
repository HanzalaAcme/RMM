# Enterprise Integration Provider Catalog

RMM now has an admin-only readiness contract at `GET /api/admin/integrations/readiness`.

The endpoint is designed for enterprise installation checks:

- It returns provider name, enabled flag, mode, configured true/false status, last health timestamp, last provider-call timestamp, and last error summary.
- It never returns credential values, tokens, private keys, passwords, connection strings, or API keys.
- It distinguishes real local capability from production cloud connectivity.

## Modes

| Mode | Meaning |
|---|---|
| `production` | The required credential group is configured and the related feature flag is enabled. |
| `local` | The app can run the workflow with a real local implementation or deterministic fallback. |
| `mock` | The provider is interface-only or vendor behavior cannot run without credentials. |

## Providers

| Provider | Local behavior available now | Production credentials required |
|---|---|---|
| Microsoft Entra ID | Setup-token bootstrap and SQL staff sessions | `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` |
| Microsoft Entra External ID | Candidate OTP sessions | `ENTRA_EXTERNAL_ID_TENANT_ID`, `ENTRA_EXTERNAL_ID_CLIENT_ID`, `ENTRA_EXTERNAL_ID_CLIENT_SECRET` |
| Microsoft Graph Calendar | SQL interview slots | `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` |
| Microsoft Graph Teams | Meeting URL stored on interview records | `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` |
| Azure Blob Storage | Local filesystem document storage under `data/applicant-documents` | `AZURE_STORAGE_CONNECTION_STRING` or `AZURE_BLOB_ACCOUNT`, `AZURE_BLOB_CONTAINER` |
| Azure Service Bus | SQL `outbox_events` table | `AZURE_SERVICE_BUS_CONNECTION_STRING` or `AZURE_SERVICE_BUS_NAMESPACE`, `AZURE_SERVICE_BUS_QUEUE` |
| SMTP / SendGrid | Disabled-send safety and notification outbox | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` or `SENDGRID_API_KEY`, `EMAIL_FROM` |
| DocuSign | Offer approval workflow without envelope send | `DOCUSIGN_INTEGRATION_KEY`, `DOCUSIGN_USER_ID`, `DOCUSIGN_ACCOUNT_ID`, `DOCUSIGN_BASE_URI`, `DOCUSIGN_PRIVATE_KEY` |
| Adobe Sign | Stub adapter only | `ADOBE_SIGN_CLIENT_ID`, `ADOBE_SIGN_CLIENT_SECRET`, `ADOBE_SIGN_REFRESH_TOKEN` |
| Twilio SMS | Communication draft plus Admin account validation when `TWILIO_ENABLED=true` and SID/token exist | `TWILIO_ENABLED`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, plus sender number for actual SMS sends |
| Twilio WhatsApp | Communication draft plus sandbox/live sender support when `TWILIO_ENABLED=true` and SID/token exist | `TWILIO_ENABLED`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, plus WhatsApp sender for actual WhatsApp sends |
| LinkedIn | SQL job-posting state | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_ORGANIZATION_ID` |
| Bayt | SQL job-posting state | `BAYT_API_KEY`, `BAYT_EMPLOYER_ID` |
| GulfTalent | SQL job-posting state | `GULFTALENT_API_KEY`, `GULFTALENT_EMPLOYER_ID` |
| NaukriGulf | SQL job-posting state | `NAUKRIGULF_API_KEY`, `NAUKRIGULF_EMPLOYER_ID` |
| Assessment Provider | Normalized imported results | `ASSESSMENT_API_BASE_URL`, `ASSESSMENT_API_KEY` |
| Background Check Provider | Normalized imported results | `BACKGROUND_CHECK_API_BASE_URL`, `BACKGROUND_CHECK_API_KEY` |
| Azure OpenAI | Deterministic rules ranker; OpenAI-compatible fallback if configured | `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_DEPLOYMENT` or `OPENAI_API_KEY` |
| Azure AI Search | SQL lexical search fallback | `AZURE_AI_SEARCH_ENDPOINT`, `AZURE_AI_SEARCH_API_KEY`, `AZURE_AI_SEARCH_INDEX` |
| Power BI | SQL reports and CSV-ready export data | `POWERBI_TENANT_ID`, `POWERBI_CLIENT_ID`, `POWERBI_CLIENT_SECRET`, `POWERBI_WORKSPACE_ID` |

## Activation Rules

1. Store credentials only in `.env.local` for local development or the deployment platform secret store for staging/production.
2. Enable feature flags only after the provider sandbox succeeds:
   - `recommendations.semantic_match`
   - `jobboards.linkedin`
   - `jobboards.bayt`
   - `jobboards.gulftalent`
   - `jobboards.naukrigulf`
   - `messaging.sms`
   - `messaging.whatsapp`
   - `esign.adobe`
   - `screening.assessments`
   - `screening.background_checks`
   - `analytics.powerbi`
3. Validate `GET /api/admin/integrations/readiness` as an Admin after every credential change.
4. Confirm provider call logs are written before marking an integration complete.

## Current Credential-Free Demo Coverage

Without company cloud credentials, RMM can still demonstrate:

- Public career intake and resume upload to local storage.
- Candidate self-service login with local OTP sessions.
- Staff login with setup/dev bootstrap controls.
- SQL-backed requisitions, candidates, interviews, offers, pre-boarding, reports, audit logs, feature flags, and provider call logs.
- AI-style deterministic ranking, explanations, duplicate detection, SLA risk, offer risk, job-description optimization fallback, communication drafts, analytics copilot fallback, and semantic-search fallback.
- Twilio account validation through `POST /api/integrations/twilio/test` when `TWILIO_ENABLED=true`; this validates the account API and does not send a candidate message.

Production provider behavior remains blocked until the company supplies sandbox or production credentials.
