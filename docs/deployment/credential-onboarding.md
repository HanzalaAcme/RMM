# Credential Onboarding Checklist

Use this checklist when company cloud/vendor access becomes available.

## Rules

- Do not paste real credentials into chat, tickets, documents, screenshots, or source control.
- Store local development credentials in `.env.local`.
- Store staging and production credentials in the deployment secret store.
- Rotate any credential that was shared outside the approved secret channel.
- Re-run `GET /api/admin/integrations/readiness` after every credential change.

## Sequence

1. Configure identity first:
   - Microsoft Entra ID for staff.
   - Microsoft Entra External ID for candidates, if selected.
2. Configure storage and queue:
   - Azure Blob Storage for resumes and offer documents.
   - Azure Service Bus for async events, if production queueing is required.
3. Configure communication:
   - SMTP or SendGrid for email.
   - Twilio SMS/WhatsApp only after consent templates are approved.
4. Configure e-signature:
   - DocuSign first.
   - Adobe Sign only if the company wants a secondary provider.
5. Configure job boards:
   - LinkedIn.
   - Bayt.
   - GulfTalent.
   - NaukriGulf.
6. Configure screening:
   - Assessment vendor.
   - Background-check vendor.
7. Configure AI and analytics:
   - Azure OpenAI.
   - Azure AI Search.
   - Power BI.

## Acceptance Per Provider

Before marking a provider production-ready:

- Required credentials are present in the secret store.
- Feature flag is enabled only for approved roles/tenant.
- Sandbox API call succeeds.
- Provider call log is written.
- Webhook signature verification is tested where applicable.
- Failure path is tested without leaking secret values.
- HR owner signs off the workflow.
