# ACME RMM Recruitment Services - Provider Readiness

## Provider Honesty Rule

External provider integrations must be labelled truthfully as Connected, Sandbox, Mock Mode, Not Configured, Degraded, or Disabled. No local/mock action may be reported as live external delivery.

## Current Known Provider Families

- OpenAI / Azure OpenAI: optional AI provider; local deterministic fallback exists.
- Email SMTP: configured through environment variables when present.
- Twilio SMS / WhatsApp: sandbox/local mode available when configured.
- DocuSign: signature workflow adapter exists; live envelope delivery requires verified credentials.
- Microsoft Graph Calendar / Teams: provider readiness exists; local meeting fallback is used when not configured.
- Azure Blob / SharePoint / Azure AI Search: readiness is tracked, but live operation depends on credentials and provider setup.

## Recruitment Services Provider Rule

Recruitment Services must use provider adapters and outbox records. Provider-disabled actions must return factual configuration messages and must not claim success against an external system.
