# Secret Management

This project must treat credentials, candidate documents, local databases, and runtime logs as sensitive operational data.

## Local Development

- Store local secrets only in `.env.local` or another untracked `.env.*` file.
- Use `.env.example` as the safe template for required variables.
- Never place real API keys, SMTP passwords, DocuSign private keys, database URLs, tenant IDs tied to production, or webhook secrets in tracked files.
- Local SQLite databases, uploaded documents, trial resumes, runtime logs, and Codex browser profiles are intentionally ignored by Git.

## Production

Production secrets must be supplied by the deployment environment, preferably through Azure Key Vault or platform-managed environment variables.

Recommended production sources:

- Azure Key Vault for long-lived secrets and private keys.
- Deployment environment variables for non-secret configuration.
- Managed identity where available instead of static credentials.
- Provider-specific secret stores for DocuSign, email, database, and AI provider credentials.

## Exports And Handover

- Do not include `.env.local` in exports unless the recipient is an authorized operator and the transfer channel is approved.
- Do not share exports containing `data/` publicly because they can include candidate records, uploaded documents, resumes, SQLite databases, and audit evidence.
- Use `.env.example` plus deployment instructions for handover instead of sharing real secrets.

## Rotation

Rotate any credential that has been pasted into chat, screenshots, documents, source files, or shared folders.

At minimum, rotate:

- OpenAI API keys.
- SMTP app passwords.
- DocuSign integration secrets and private keys.
- Database connection strings.
- Webhook secrets.
- Entra ID client secrets.

## Commit Safety Checklist

Before committing or sharing the project:

- Confirm `.env.local` and `.env.*` are untracked.
- Confirm `data/`, uploaded documents, logs, `.codex/`, `node_modules/`, `dist/`, `build/`, and `exports/` are not included.
- Check `.env.example` contains placeholders only.
- Review diffs for accidental keys, tokens, private keys, passwords, or candidate PII.
