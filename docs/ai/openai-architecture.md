# OpenAI Architecture

RMM now uses a central AI provider boundary for recommendation explanations.

Implemented:

- `server/providers/ai/openai.provider.js` selects OpenAI only when configured.
- `server/providers/ai/mock-openai.provider.js` provides deterministic fallback when OpenAI is disabled or missing.
- `server/ai/local-vector.service.js` provides local vector-style candidate search and requisition matching.
- `server/ai/pii-redaction.service.js` redacts direct identifiers before AI requests.
- `server/ai/prompt-registry.service.js` versions prompt text.
- `server/ai/openai-schemas.js` validates structured recommendation explanations with Zod.
- `server/ai/ai-usage.service.js` records model, prompt version, token counts, latency and status.

Current live AI feature:

- Recommendation explanations for requisition ranking and CV optimizer.
- Local semantic candidate search and job-specific CV ranking.

Safety rules:

- AI is advisory only.
- Human review is always required.
- AI cannot reject, hire, approve, merge or disqualify.
- Raw prompts and API keys are not returned to the frontend.
- Normal tests use mocks and do not call OpenAI.

Pending:

- Resume parsing worker.
- External managed embeddings and vector search.
- Interview kit generation.
- Feedback intelligence.
- Communication classification.
- Full AI evaluation suite.
