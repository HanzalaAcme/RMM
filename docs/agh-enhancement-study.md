# AGH Recruit Pro Enhancement Study

Date: 2026-05-21

## Source Material Reviewed

- `AGH-recruit_pro (1).zip`
- `RMM_vs_AGH_AI_Enhancement_Report.pdf`
- `RMM_vs_AGH_AI_Enhancement_Exact_Document1.pdf`

## Key Finding

AGH Recruit Pro is a polished static product prototype, not a production backend. The useful value is its workflow coverage and screen inventory: CV bank, job postings, pipeline Kanban, interviews, offers, pre-boarding, agencies, talent pools, analytics, integrations, admin settings, and careers portal. RMM should keep the stronger backend architecture and use AGH as a UX/workflow reference.

## Useful AGH Features Brought Into RMM

- Job postings module with channel publishing queue and provider policy.
- Pipeline module with stage-based Kanban board and AI fit score visibility.
- Candidate module upgraded toward CV-bank behavior with duplicate policy and candidate directory.
- Agency module for partner SLA, submissions, shortlist rate, and invoice exposure.
- Talent pools module for candidate CRM, campaigns, consent-aware segmentation, and skill-derived suggestions.
- Integrations hub showing provider contracts, status, feature gates, and adapter readiness.
- Admin settings module for master data, workflow steps, scoring weights, and feature flags.
- AI Insights module aligned to the PDFs: explainability, fairness controls, SLA prediction, offer acceptance risk, agency performance scoring, screening controls, fraud/bot controls, and communication intelligence.

## Guardrails

- No AGH static code was copied into the product.
- No demo data is installed by default.
- New screens are backed by RMM API endpoints and SQL tables.
- AI features remain explainable and recruiter-controlled; no automatic rejection.
- Semantic matching remains feature-gated until Azure OpenAI and Azure AI Search are configured.
