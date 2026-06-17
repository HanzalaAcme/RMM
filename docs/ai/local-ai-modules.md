# Local AI Modules

The RMM app now runs its AI-assisted workflows without requiring cloud AI at install time.

## Default mode

When `OPENAI_ENABLED` is not `true`, the app uses local deterministic services:

- Resume/job text normalization.
- Local vector similarity for candidate search and requisition ranking.
- Deterministic scoring with recruiter-adjustable weights.
- Template-based recommendation explanations.
- PII redaction before any optional external model call.

## Candidate search

`POST /api/staff/ai/candidate-search` uses local vector similarity plus structured filters:

- `query`
- `skills`
- `location`
- `work_authorization`
- `max_notice_days`
- `limit`

The response includes matched and missing concepts so HR can understand why candidates appear.

## Job optimizer scoring

The requisition optimizer now always calculates `semantic_resume_match` locally. If external AI is configured later, OpenAI can enhance explanations, but the core ranking remains available offline.

## OpenAI upgrade path

To activate OpenAI-backed explanations later:

```env
OPENAI_ENABLED=true
OPENAI_API_KEY=your_project_key
```

Optional:

```env
OPENAI_PRIMARY_MODEL=gpt-4.1
OPENAI_FAST_MODEL=gpt-4.1-mini
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
```

The code path is already prepared for OpenAI usage logging, `store: false`, JSON schema validation, and prompt version tracking.
