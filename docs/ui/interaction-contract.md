# ACME RMM UI Interaction Contract

This contract documents the current functional interaction surface for the ACME Recruitment Management Module. Controls that remain provider-dependent must be disabled or return a readiness explanation instead of silently failing.

## Global Shell

| Element | Action | Route / endpoint | Permission | Feedback |
| --- | --- | --- | --- | --- |
| Sidebar module item | Navigate to active module | `/app/:module` | Server auth + role-filtered nav | Active item highlight, module data reload |
| ACME logo / Command Center | Navigate to command center | `/app/command` | Staff | Command Center screen |
| Global search | Debounced tenant search | `GET /api/search?q=` | Staff, server tenant scope | Result popover; selected result navigates |
| Search result | Open backend-loaded record | `/app/...` and `GET /api/records/:type/:id` | Staff, server tenant scope | Route detail panel |
| Notification bell | Open notification drawer | `GET /api/notifications` | Staff | Drawer with unread count |
| Notification row | Mark read and open related record | `PATCH /api/notifications/:id/read` then route | Staff | Drawer closes, route detail opens |
| Mark all read | Mark all visible notifications read | `POST /api/notifications/read-all` | Staff | Notification count refreshes |
| User icon | Open profile/session menu | Client menu | Authenticated actor | Profile details and explicit Sign out |
| Sign out | End session | `POST /api/auth/logout` | Authenticated actor | Login/setup screen |
| Language icon | RTL layout preview | Client state | Any authenticated user | Direction toggles; not full localization |

## Requisitions

| Element | Action | Route / endpoint | Permission | Feedback |
| --- | --- | --- | --- | --- |
| New requisition | Open modal | Client dialog | Admin, TA Lead, Recruiter, Hiring Manager | Modal with fixed footer |
| Create and route for approval | Create requisition transactionally | `POST /api/requisitions` | Admin, TA Lead, Recruiter, Hiring Manager | Success closes modal and opens `/app/requisitions/:id`; validation stays in modal |
| Requisition list row | Select row | Client state + `GET /api/requisitions/:id` | Staff | Detail panel refreshes |
| Requisition code/title | Open route detail | `/app/requisitions/:id` | Staff | Backend-loaded detail |
| Pipeline summary | Open filtered pipeline | `/app/pipeline?requisitionId=:id` | Staff | Pipeline module with route context |
| Rank / CV optimizer | Explainable ranking | `POST /api/requisitions/:id/recommendations/rank`, `POST /api/requisitions/:id/cv-optimizer` | Staff | Ranked results; no automatic rejection |

## Candidates And Applications

| Element | Action | Route / endpoint | Permission | Feedback |
| --- | --- | --- | --- | --- |
| Candidate row | Select candidate in workspace | Client state | Staff | Candidate profile panel updates |
| Candidate name | Open backend-loaded candidate detail | `/app/candidates/:candidateId`, `GET /api/records/candidate/:id` | Staff, PII masked by role | Route detail panel |
| Duplicate check | Run duplicate detection | `POST /api/candidates/detect-duplicates` | Admin, TA Lead, Recruiter | Match list and policy |
| Pipeline card | Select application | Client state | Staff | Application detail panel updates |
| Pipeline card name | Open application detail | `/app/pipeline/applications/:applicationId`, `GET /api/records/application/:id` | Staff | Route detail panel |
| Stage action | Server-owned transition | `POST /api/applications/:id/stage` | Staff; backend validates tenant | Stage history and audit update |

## Interviews, Offers, Preboarding

| Element | Action | Route / endpoint | Permission | Feedback |
| --- | --- | --- | --- | --- |
| Interview candidate name | Open interview detail | `/app/interviews/:id`, `GET /api/records/interview/:id` | Staff | Route detail panel |
| Interview outcome buttons | Update outcome | `POST /api/interviews/:id/outcome` | Staff | Interview list refreshes |
| Offer candidate name | Open offer detail | `/app/offers/:id`, `GET /api/records/offer/:id` | Staff, PII masked by role | Route detail panel |
| Send signature | Send through configured provider or local readiness path | `POST /api/offers/:id/send-signature` | Admin, TA Lead, Recruiter | Provider result or visible failure |
| Preboarding status filter | Filter requirements | Client state | Staff | Pending/completed table changes |
| Preboarding toggle | Mark task complete/open | `POST /api/preboarding/:id/toggle` | Staff | Detail and list refresh |

## Sourcing, Admin, Audit

| Element | Action | Route / endpoint | Permission | Feedback |
| --- | --- | --- | --- | --- |
| Agency name | Open agency detail | `/app/agencies/:id`, `GET /api/records/agency/:id` | Staff | Route detail panel |
| SLA follow-up | Queue follow-up | `POST /api/agencies/:id/sla-follow-up` | Admin, TA Lead, Recruiter | Follow-up status card |
| Talent pool name | Open pool detail | `/app/talent-pools/:id`, `GET /api/records/talent_pool/:id` | Staff | Route detail panel |
| Generate pool | Create suggested pool | `POST /api/talent-pools/generate` | Admin, TA Lead, Recruiter | Pool list refreshes |
| Provider row | Open provider detail | `/app/integrations/:id`, `GET /api/records/provider/:id` | Staff | Route detail panel |
| Provider test | Run readiness check | Provider-specific `/api/integrations/.../test` | Admin | Status or readiness error |
| Audit entry | Open audit detail | `/app/audit/:id`, `GET /api/records/audit/:id` | Staff | Route detail panel |

## Contextual AI

| Element | Action | Endpoint | Permission | Feedback |
| --- | --- | --- | --- | --- |
| AI sidecar action | Run module-specific local AI | `POST /api/ai/:moduleKey/:actionKey` | Staff roles allowed by server | Structured result with provider mode, evidence, metrics, formula version and recommendations |
| AI recommendation | Navigate to record/module when route is supplied | Route from AI response | Staff | Opens relevant route |
| Resume queue in AI Insights | Queue local parsing workflow | `POST /api/ai-insights/resume-parsing/queue` | Admin, TA Lead, Recruiter | Queue count and provider status |

## Safety Rules

- AI results are assistive only and always require human review.
- AI must never automatically reject, hire, approve, merge or disqualify candidates.
- Server-side tenant and permission checks remain authoritative; demo role preview never changes backend authorization.
- PII masking is applied by backend DTOs according to role scope.
- Provider-dependent actions must show readiness/configuration state when credentials are missing.
