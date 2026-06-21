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

## Gate 3 Provider Status

Gate 3 recruiter assignment creates local audit and outbox records only. It does not claim that an external calendar, messaging, DocuSign, LinkedIn, Bayt, or email provider has been called. Downstream delivery remains the responsibility of provider adapters and background processing once the corresponding provider is configured and enabled.

## Gate 4 Provider Status

Gate 4 client submissions and decisions are local protected bridge records. They update existing applications, create client-decision tasks, and emit audit plus outbox evidence, but they do not claim that a live client portal, job board, email, SMS, WhatsApp, Teams, DocuSign, or ERP provider has received the event. External delivery remains adapter-controlled and must be labelled Sandbox, Mock Mode, Not Configured, Degraded, or Disabled until credentials and provider-side evidence are verified.

## Gate 5 Provider Status

Gate 5 placement finance is implemented as local application, database, audit, and outbox workflow. Placement confirmation, fee calculation, billing instruction generation, invoice issue, payment allocation, and collection status are persisted in ACME RMM service tables and do not claim live ERP, accounting, tax, payment gateway, banking, email, WhatsApp, DocuSign, or client portal delivery.

Current provider interpretation:

- Finance/ERP export: Not Configured. Service invoice records and outbox events are ready for an adapter, but no live accounting system mutation is claimed.
- Payment processor/bank reconciliation: Not Configured. Payment allocation is recorded locally by authorized staff.
- Email/SMS/WhatsApp reminders: Adapter-controlled. Gate 5 creates collection action records and outbox events only.
- Document generation/storage: Local service records only unless a configured document provider is verified separately.

This gate is therefore ready for a local placement-to-payment demonstration and provider adapter integration, while external finance delivery remains explicitly outside the verified evidence until credentials and provider-side logs are supplied.
