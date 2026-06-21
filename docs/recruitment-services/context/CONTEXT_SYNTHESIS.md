# ACME RMM Recruitment Services - Context Synthesis

Date: 2026-06-17

## Authority Order

The protected execution TXT is the implementation authority. The three PDF files are supporting context and must not override protected-core rules, feature-flag gating, additive migration requirements, or regression evidence requirements.

## PDF Context Used

- `ACME Global Recruitment Services Portal.pdf` describes the intended services lifecycle: client registration, contract validation, requirements, sourcing, submissions, interviews, offers, onboarding visibility, placement, billing, collections, and dashboards.
- `ACME_RMM_Existing_Software_Integration_and_Implementation_Report.pdf` confirms the current ACME RMM already contains a working recruitment core, provider-readiness concepts, audit/outbox patterns, local AI fallbacks, and SQLite-backed workflows that must be reused instead of replaced.
- `ACME_Global_Recruitment_Services_Portal_Approval_Integration_and_Delivery_Plan.pdf` reinforces the delivery model: one secured platform with separate ACME, client/affiliate, candidate, sales/finance, and management workspaces, with backend-enforced organization boundaries.

## Implementation Consequences

- Recruitment Services must be a bounded module, not a rewrite of Internal Recruitment.
- The first demonstrable workflow should prioritize client, commercial, requirement, submission, placement, billing, invoice, and payment records that persist locally and connect to existing recruitment entities.
- Provider integrations must expose truthful states: connected, sandbox, mock mode, not configured, degraded, or disabled.
- External job-board, messaging, signature, meeting, SharePoint, AI, and accounting providers should use stable adapter contracts first, with live provider mutations only when credentials and sandbox evidence exist.
- Dashboards and cards must be backend-derived, route to filtered records, and avoid static decorative placeholders.

## Gate Priority

Gate 1 remains narrow: feature flags, isolated frontend/backend module roots, shell routing, permission registration, and disabled-state behavior. The wider PDF feature set starts after the shell is proven not to regress Internal Recruitment.
