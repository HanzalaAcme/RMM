# API Route Access Map

This map reflects the Express routes in `server/index.js` after the authorization hardening pass.

| Method | Route | Current middleware | Expected access | Security risk | Required change |
|---|---|---|---|---|---|
| GET | `/api/health` | public allowlist | Public | Low; exposes install state | Keep minimal; no secrets |
| GET | `/api/ready` | public allowlist | Public readiness | Low; exposes readiness booleans | Keep minimal; no secrets |
| GET | `/api/openapi.yaml` | public allowlist | Public docs | Low | Keep docs free of secrets |
| GET | `/api/setup/status` | public allowlist | Setup/install | Medium; reveals setup state | Keep response non-sensitive |
| POST | `/api/setup/tenant` | public allowlist + setup token | Setup/install | High if token weak | Use strong setup token, rotate after install |
| GET | `/api/careers/jobs` | public allowlist | Public | Low | Only published jobs |
| POST | `/api/careers/applications` | public allowlist + upload validation | Public candidate intake | Medium; duplicate/upload abuse | Rate limit, idempotency, storage provider |
| GET | `/api/auth/me` | public allowlist/session lookup | Public auth state | Low | No PII beyond current actor |
| GET | `/api/auth/csrf` | public allowlist | Browser CSRF token issue | Low | Required for browser-origin authenticated mutations |
| POST | `/api/auth/staff/dev-login` | public allowlist + dev flag | Setup/dev only | High if enabled in production | Keep disabled unless local |
| POST | `/api/auth/staff/setup-bootstrap` | public allowlist + setup token/admin password | Setup/install | High | Disable or rotate after first admin |
| POST | `/api/auth/candidate/start` | public allowlist | Candidate self-service | Medium; OTP enumeration | Generic responses and rate limits recommended |
| POST | `/api/auth/candidate/verify` | public allowlist | Candidate self-service | Medium | Lockout already present; monitor |
| POST | `/api/auth/refresh` | public allowlist | Authenticated session refresh | Medium | Replay detection already present |
| POST | `/api/auth/logout` | public allowlist/session lookup | Authenticated logout | Low | Keep audit event |
| GET | `/api/bootstrap` | `requireAuth`, `requireTenantContext`, `requireStaff` | Staff-only with Admin-only audit/master-data payloads | High if candidate can access or staff receives admin data | Guarded; audit/master data withheld unless Admin |
| GET | `/api/candidate/me` | `requireAuth`, `requireTenantContext`, `requireCandidate` | Candidate self-service | Medium | Own records only |
| GET | `/api/requisitions` | `requireStaff` | Staff-only | Medium | Guarded |
| POST | `/api/requisitions` | `requireStaff`, `requireRole(Admin, TA Lead, Recruiter, Hiring Manager)` | Staff role-specific | Medium | Guarded |
| GET | `/api/requisitions/:id` | `requireStaff` | Staff-only | High | Guarded |
| POST | `/api/requisitions/:id/recommendations/rank` | `requireStaff` | Staff-only AI | High | Guarded; audit AI actions |
| POST | `/api/requisitions/:id/cv-optimizer` | `requireStaff` | Staff-only AI | High | Guarded; exclude protected features |
| GET | `/api/requisitions/:id/recommendations` | `requireStaff` | Staff-only AI | High | Guarded |
| GET | `/api/job-postings` | `requireStaff` | Staff-only | Medium | Guarded |
| POST | `/api/job-postings/:id/publish` | `requireStaff`, `requireRole(Admin, TA Lead, Recruiter)` | Staff role-specific | Medium | Guarded |
| POST | `/api/job-postings/:id/withdraw` | `requireStaff`, `requireRole(Admin, TA Lead, Recruiter)` | Staff role-specific | Medium | Guarded |
| POST | `/api/job-postings/:id/sync` | `requireStaff`, `requireRole(Admin, TA Lead, Recruiter)` | Staff role-specific | Medium | Guarded |
| GET | `/api/candidates` | `requireStaff` | Staff-only | High PII/list exposure | Guarded |
| POST | `/api/candidates/detect-duplicates` | `requireStaff` | Staff-only | Medium PII matching | Guarded |
| GET | `/api/pipeline` | `requireStaff` | Staff-only | High internal workflow | Guarded |
| POST | `/api/applications/:id/stage` | `requireStaff` | Staff-only | High workflow mutation | Add role granularity later |
| GET | `/api/interviews` | `requireStaff` | Staff-only | Medium | Guarded |
| POST | `/api/interviews` | `requireStaff` | Staff-only | Medium | Add interviewer/HM policy later |
| POST | `/api/interviews/:id/outcome` | `requireStaff` | Staff-only | Medium | Add panelist check later |
| GET | `/api/offers` | `requireStaff` | Staff-only | High compensation exposure | Guarded |
| POST | `/api/offers` | `requireStaff` | Staff-only | High compensation mutation | Add role granularity later |
| POST | `/api/offers/:id/approve` | `requireStaff`, `requireRole(Admin, TA Lead, Finance)` | Staff role-specific | High | Guarded |
| POST | `/api/offers/:id/send-signature` | `requireStaff`, `requireRole(Admin, TA Lead, Recruiter)` | Staff role-specific | High | Guarded |
| GET | `/api/preboarding` | `requireStaff` | Staff-only | Medium document/process exposure | Guarded |
| POST | `/api/preboarding/:id/toggle` | `requireStaff` | Staff-only | Medium | Add owner role policy later |
| GET | `/api/agencies` | `requireStaff` | Staff-only | Medium vendor info | Guarded |
| POST | `/api/agencies/:id/sla-follow-up` | `requireStaff`, `requireRole(Admin, TA Lead, Recruiter)` | Staff role-specific | Medium | Guarded |
| GET | `/api/talent-pools` | `requireStaff` | Staff-only | High candidate sourcing | Guarded |
| POST | `/api/talent-pools/generate` | `requireStaff`, `requireRole(Admin, TA Lead, Recruiter)` | Staff role-specific | Medium | Guarded |
| GET | `/api/admin/master-data` | `requireStaff`, `requireAdmin` | Admin-only | High admin data | Guarded |
| GET | `/api/admin/integrations/readiness` | `requireStaff`, `requireAdmin` | Admin-only | Medium integration metadata | Returns configured true/false only; no credential names or values |
| GET | `/api/admin/ai/readiness` | `requireStaff`, `requireAdmin` | Admin-only | Medium AI metadata | No secrets or raw prompts |
| GET | `/api/admin/ai/usage` | `requireStaff`, `requireAdmin` | Admin-only | Medium AI usage metadata | No raw prompts |
| GET | `/api/admin/ai/cost-summary` | `requireStaff`, `requireAdmin` | Admin-only | Medium AI cost metadata | No raw prompts |
| GET | `/api/ai-insights` | `requireStaff` | Staff-only AI | High | Guarded |
| POST | `/api/ai-insights/semantic-search` | `requireStaff` | Staff-only AI | High | Guarded |
| POST | `/api/ai-insights/resume-parsing/queue` | `requireStaff` | Staff-only AI | Medium | Guarded |
| POST | `/api/ai-insights/jd-optimize` | `requireStaff` | Staff-only AI | Medium | Guarded |
| POST | `/api/ai-insights/communication-draft` | `requireStaff` | Staff-only AI | Medium | Guarded |
| POST | `/api/ai-insights/analytics-copilot` | `requireStaff` | Staff-only AI | Medium | Guarded |
| POST | `/api/recommendations/feedback` | `requireStaff` | Staff-only AI governance | Medium | Guarded |
| GET | `/api/integrations` | `requireStaff` | Staff-only | Medium secrets health metadata | Avoid secret values |
| POST | `/api/integrations/neon/test` | `requireStaff`, `requireAdmin` | Admin-only integration test | Medium | Guarded |
| POST | `/api/integrations/twilio/test` | `requireStaff`, `requireAdmin` | Admin-only integration test | Medium | Validates account only; does not send candidate messages |
| GET | `/api/reports` | `requireStaff` | Staff-only | Medium | Guarded |
| POST | `/api/webhooks/:provider` | public allowlist + HMAC signature | Webhook | High | Signature and receipt idempotency present |

Risk note: candidate sessions must use `/api/candidate/me` and public careers endpoints. Internal list, reporting, AI, offer, agency, and admin routes are staff-only. Admin-only configuration and audit payloads are not sent to non-admin staff.
