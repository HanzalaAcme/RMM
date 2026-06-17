# Session And CSRF Security

Implemented security controls:

- Strict configurable CORS allowlist with `RMM_ALLOWED_ORIGINS`.
- Security response headers including CSP, nosniff, referrer policy, frame denial and cross-origin policies.
- Cookie security controls through:
  - `RMM_COOKIE_SECURE`
  - `RMM_COOKIE_SAME_SITE`
  - `RMM_SESSION_HOURS`
  - `RMM_REFRESH_DAYS`
- Header session support is disabled unless `RMM_ENABLE_HEADER_SESSION=true` or tests explicitly run with `NODE_ENV=test`.
- `x-rmm-actor` is no longer trusted for audit actor resolution.
- Browser-origin authenticated mutations require a CSRF token.
- Frontend API client automatically obtains `GET /api/auth/csrf` and sends `X-CSRF-Token`.
- Webhooks are exempt from browser CSRF and still require provider signatures.
- Candidate OTP generation now uses `crypto.randomInt`.

Pending hardening:

- Server-side CSRF token store or token binding to session.
- Distributed rate-limit provider.
- Permission-based authorization for every mutation.
- Tenant-scoped idempotency table migration.
- Provider-specific webhook verifiers beyond current HMAC path.
- File quarantine and malware scanning provider.
