# ACME RMM Recruitment Services - Regression Results

Date: 2026-06-17

## Gate 0 Baseline

Evidence folder:

`C:\Users\Zain Abdul Hai\Documents\Recruitment model\docs\recruitment-services\evidence\gate-0-20260617-220846`

| Command | Result | Notes |
| --- | --- | --- |
| `npm run build` | Passed | Vite build completed. Bundle-size warning only. |
| `npm test` | Passed | Service checks, API smoke/regression, security access, and React tests passed. |
| `npm run test:e2e` | Failed | 27 passed, 10 skipped, 8 failed. Failures are from two repeated tests across four desktop/tablet projects. |
| `npm run test:e2e` after harness repair | Passed | 35 passed, 10 skipped. Evidence file: `npm-run-test-e2e-after-harness-fix.log`. |

## E2E Failures To Repair

1. `integrations route renders provider readiness instead of a blank page`
   - Cause: strict Playwright heading lookup for `OpenAI` matches two elements.
   - Required fix: make the assertion unambiguous or improve accessible labels without changing the user-facing Integrations workflow.

2. `recruitment planner creates tasks and schedules local meetings`
   - Cause: the product label is now `Planning Module`, while the test still expects `Recruitment Planner`.
   - Required fix: update the regression test to the current protected label and keep task/meeting creation assertions intact.

## Harness Repair

Two regression-harness adjustments were made:

- Integrations e2e now scopes `OpenAI` and `Email SMTP` checks to runtime provider cards to avoid strict locator ambiguity.
- Planning e2e now verifies the current protected label `Planning Module` and current panel headings.

## Status

Protected baseline is documented and reproducible. Gate 1 implementation may proceed behind feature flags.
