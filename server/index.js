import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import morgan from "morgan";
import multer from "multer";
import dotenv from "dotenv";
import { z } from "zod";
import { getDb, insert, json, nowIso, parseJson, update, databasePath } from "./db.js";
import { generateAssistantJson, generateMatchExplanation, integrationRuntimeStatus, sendEmail, sendOfferForSignature, testNeonConnection } from "./integrations.js";
import { createDocumentStorageProvider } from "./services/document.service.js";
import { canSeeCandidatePii, maskAuditPayload, maskCandidateRecord, maskEmail, maskOfferRecord, maskPhone } from "./services/pii-masking.service.js";
import { providerReadiness } from "./services/provider-readiness.service.js";
import { createTwilioNotificationProvider } from "./services/notification.service.js";
import { ensureAiUsageTables, recordAiUsage } from "./ai/ai-usage.service.js";
import { localVectorMatch } from "./ai/local-vector.service.js";
import { createCandidatesRouter } from "./routes/candidates.routes.js";
import { createIntegrationsRouter } from "./routes/integrations.routes.js";
import { createReportsRouter } from "./routes/reports.routes.js";
import { createPipelineRouter } from "./routes/pipeline.routes.js";
import { createInterviewsRouter } from "./routes/interviews.routes.js";
import { createOffersRouter } from "./routes/offers.routes.js";
import { createPreboardingRouter } from "./routes/preboarding.routes.js";
import { createAgenciesRouter } from "./routes/agencies.routes.js";
import { createApplicationsRouter } from "./routes/applications.routes.js";
import { createAiRouter } from "./routes/ai.routes.js";
import { createRequisitionsRouter } from "./routes/requisitions.routes.js";
import { createWorkspaceRouter } from "./routes/workspace.routes.js";
import { createInterviewPriorityRouter } from "./routes/interview-priority.routes.js";
import { createTasksRouter } from "./routes/tasks.routes.js";
import { createCalendarRouter } from "./routes/calendar.routes.js";
import { createMeetingsRouter } from "./routes/meetings.routes.js";
import { createPlannerRouter } from "./routes/planner.routes.js";
import { createRecruitmentServicesRouter } from "./modules/recruitment-services/index.js";
import { DEFAULT_INTERVIEW_PRIORITY_WEIGHTS, INTERVIEW_PRIORITY_FORMULA_VERSION } from "./services/ai/interview-priority.service.js";
import { allowedTransitionsFor } from "./services/pipeline-workflow.service.js";
import { createTaskService } from "./services/task.service.js";
import { createCalendarService } from "./services/calendar.service.js";
import { createMeetingService } from "./services/meeting.service.js";
import { createPlannerTimelineService } from "./services/planner-timeline.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "..", ".env.local"), override: false, quiet: true });
dotenv.config({ path: path.resolve(__dirname, "..", ".env"), override: false, quiet: true });

const app = express();
const db = getDb();
const port = Number(process.env.PORT || 4141);
const applicantDocumentDir = path.resolve(__dirname, "..", "data", "applicant-documents");
const documentStorage = createDocumentStorageProvider({ ...process.env, RMM_DOCUMENT_ROOT: applicantDocumentDir });
ensureAiUsageTables(db);

const STAGES = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];
const sessionCookie = "rmm_session";
const refreshCookie = "rmm_refresh";
const rateBuckets = new Map();
const devAuthEnabled = process.env.RMM_ENABLE_DEV_AUTH === "true";
const resumeExtensions = new Set([".pdf", ".doc", ".docx"]);
const requestContext = new AsyncLocalStorage();
const allowedOrigins = (process.env.RMM_ALLOWED_ORIGINS || "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173,http://localhost:4173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const cspConnectOrigins = Array.from(new Set([
  ...allowedOrigins,
  `http://127.0.0.1:${port}`,
  `http://localhost:${port}`
]));
const csrfCookie = "rmm_csrf";
const headerSessionEnabled = process.env.RMM_ENABLE_HEADER_SESSION === "true" || process.env.NODE_ENV === "test";

mkdirSync(applicantDocumentDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, applicantDocumentDir),
    filename: (_req, file, cb) => {
      const extension = path.extname(file.originalname || "").toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomUUID()}${extension}`);
    }
  }),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    cb(resumeExtensions.has(extension) ? null : new Error("Resume must be a PDF, DOC, or DOCX file"), resumeExtensions.has(extension));
  }
});

app.use(correlationMiddleware);
app.use(securityHeadersMiddleware);
app.use(noStoreApiMiddleware);
app.use(corsAllowlistMiddleware);
app.use(rateLimitMiddleware);
app.use(express.json({
  limit: "2mb",
  verify: (req, _res, buffer) => {
    req.rawBody = Buffer.from(buffer);
  }
}));
app.use(morgan("dev"));

function one(sql, ...params) {
  return db.prepare(sql).get(...params);
}

function all(sql, ...params) {
  return db.prepare(sql).all(...params).map((row) => ({ ...row }));
}

function tenantId(req) {
  if (req?.tenantId) return req.tenantId;
  const scoped = requestContext.getStore()?.tenantId;
  if (scoped) return scoped;
  throw new Error("Tenant context is required");
}

function firstInstalledTenant() {
  const tenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (!tenant) throw new Error("No tenant is installed");
  return tenant;
}

function actorId(req) {
  if (req.auth?.user_id) return req.auth.user_id;
  return null;
}

function roleFromReq(req) {
  return req.auth?.role || "Recruiter";
}

function maskAuditValue(value) {
  return maskAuditPayload(value);
}

function candidateDto(row, role) {
  return maskCandidateRecord({
    id: row.id,
    full_name: row.full_name,
    email: row.email_normalized,
    phone: row.phone_normalized,
    nationality: row.nationality,
    location: row.location,
    work_auth: row.work_auth,
    notice_period_days: row.notice_period_days,
    current_ctc: row.current_ctc,
    expected_ctc: row.expected_ctc,
    currency: row.currency,
    skills: parseJson(row.skills_json, []),
    languages: parseJson(row.languages_json, []),
    consent_flag: Boolean(row.consent_flag),
    source: row.source,
    source_ref: row.source_ref,
    profile: parseJson(row.profile_json, {})
  }, role);
}

function audit(req, entity, entityId, action, beforeValue, afterValue) {
  insert(db, "audit_logs", {
    tenant_id: tenantId(req),
    entity,
    entity_id: entityId,
    action,
    actor_user_id: actorId(req),
    before_json: beforeValue ? json(maskAuditValue(beforeValue)) : null,
    after_json: afterValue ? json(maskAuditValue(afterValue)) : null,
    ip_address: req.ip,
    created_at: nowIso()
  });
}

function parseCookies(req) {
  return Object.fromEntries((req.header("cookie") || "").split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const index = part.indexOf("=");
      return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
    }));
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function token() {
  return crypto.randomBytes(32).toString("base64url");
}

function hashRequestIdentity(req) {
  return {
    ipHash: sha256(req.ip || "local"),
    userAgentHash: sha256(req.header("user-agent") || "unknown"),
    deviceHash: sha256(`${req.header("user-agent") || "unknown"}|${req.header("accept-language") || "unknown"}`)
  };
}

function cookieOptions(maxAgeMs) {
  const secureSetting = process.env.RMM_COOKIE_SECURE || "auto";
  const secure = secureSetting === "true" || (secureSetting === "auto" && process.env.NODE_ENV === "production");
  return {
    httpOnly: true,
    sameSite: process.env.RMM_COOKIE_SAME_SITE || "lax",
    secure,
    maxAge: maxAgeMs,
    path: "/"
  };
}

function issueSession({ req, tenant_id, actor_type, user_id = null, candidate_id = null, provider, role = null }) {
  const sessionToken = token();
  const refreshToken = token();
  const family = crypto.randomUUID();
  const { ipHash, userAgentHash, deviceHash } = hashRequestIdentity(req);
  const issuedAt = nowIso();
  const sessionId = insert(db, "user_sessions", {
    tenant_id,
    actor_type,
    user_id,
    candidate_id,
    session_token_hash: sha256(sessionToken),
    device_hash: deviceHash,
    ip_hash: ipHash,
    user_agent_hash: userAgentHash,
    status: "active",
    issued_at: issuedAt,
    expires_at: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
    revoked_at: null,
    last_seen_at: issuedAt
  });
  insert(db, "refresh_tokens", {
    session_id: sessionId,
    token_hash: sha256(refreshToken),
    token_family: family,
    status: "active",
    issued_at: issuedAt,
    expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    rotated_at: null,
    revoked_at: null,
    replaced_by_hash: null
  });
  authEvent(req, {
    tenant_id,
    actor_type,
    user_id,
    candidate_id,
    session_id: sessionId,
    event_type: "login.success",
    auth_result: "success",
    provider,
    details: { role }
  });
  return { sessionToken, refreshToken, sessionId };
}

function setAuthCookies(res, issued) {
  const sessionHours = Number(process.env.RMM_SESSION_HOURS || 12);
  const refreshDays = Number(process.env.RMM_REFRESH_DAYS || 30);
  res.cookie(sessionCookie, issued.sessionToken, cookieOptions(sessionHours * 60 * 60 * 1000));
  res.cookie(refreshCookie, issued.refreshToken, cookieOptions(refreshDays * 24 * 60 * 60 * 1000));
}

function clearAuthCookies(res) {
  res.clearCookie(sessionCookie, { path: "/" });
  res.clearCookie(refreshCookie, { path: "/" });
}

function authEvent(req, { tenant_id, actor_type, user_id = null, candidate_id = null, session_id = null, event_type, auth_result, provider, details = {} }) {
  const { ipHash, deviceHash } = hashRequestIdentity(req);
  insert(db, "auth_events", {
    tenant_id,
    actor_type,
    user_id,
    candidate_id,
    session_id,
    event_type,
    auth_result,
    provider,
    route: req.originalUrl || req.url,
    ip_hash: ipHash,
    device_hash: deviceHash,
    correlation_id: req.correlationId,
    details_json: json(details),
    created_at: nowIso()
  });
}

function userContext(userId) {
  return one(`
    SELECT u.id, u.full_name, u.email, u.avatar_initials, tu.tenant_id,
           COALESCE(r.name, 'Recruiter') AS role
    FROM users u
    JOIN tenant_users tu ON tu.user_id = u.id
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id
    WHERE u.id = ? AND tu.status = 'active'
    ORDER BY CASE r.name
      WHEN 'Admin' THEN 0
      WHEN 'TA Lead' THEN 1
      WHEN 'Recruiter' THEN 2
      WHEN 'Hiring Manager' THEN 3
      WHEN 'Finance' THEN 4
      WHEN 'Interviewer' THEN 5
      ELSE 6
    END
    LIMIT 1
  `, userId);
}

function candidateContext(candidateId) {
  return one(`
    SELECT c.id, c.full_name, c.email_normalized AS email, c.tenant_id
    FROM candidates c
    JOIN candidate_identities ci ON ci.candidate_id = c.id
    WHERE c.id = ? AND ci.status = 'active'
    LIMIT 1
  `, candidateId);
}

function sessionFromRequest(req) {
  const cookies = parseCookies(req);
  const sessionToken = cookies[sessionCookie] || (headerSessionEnabled ? req.header("x-rmm-session") : null);
  if (!sessionToken) return null;
  const session = one(`
    SELECT * FROM user_sessions
    WHERE session_token_hash = ? AND status = 'active' AND expires_at > ?
  `, sha256(sessionToken), nowIso());
  if (!session) return null;
  update(db, "user_sessions", { last_seen_at: nowIso() }, "id = ?", [session.id]);
  if (session.actor_type === "staff") {
    const user = userContext(session.user_id);
    if (!user) return null;
    return {
      session_id: session.id,
      actor_type: "staff",
      tenant_id: session.tenant_id,
      user_id: user.id,
      role: user.role,
      actor: user
    };
  }
  const candidate = candidateContext(session.candidate_id);
  if (!candidate) return null;
  return {
    session_id: session.id,
    actor_type: "candidate",
    tenant_id: session.tenant_id,
    candidate_id: candidate.id,
    role: "Candidate",
    actor: candidate
  };
}

function correlationMiddleware(req, res, next) {
  req.correlationId = req.header("x-correlation-id") || crypto.randomUUID();
  res.setHeader("x-correlation-id", req.correlationId);
  next();
}

function securityHeadersMiddleware(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    `connect-src 'self' ${cspConnectOrigins.join(" ")}`
  ].join("; "));
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  next();
}

function noStoreApiMiddleware(req, res, next) {
  if (req.path.startsWith("/api/")) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
  }
  next();
}

function corsAllowlistMiddleware(req, res, next) {
  const origin = req.header("origin");
  if (!origin) return next();
  const allowed = allowedOrigins.includes(origin);
  if (!allowed) {
    if (req.method === "OPTIONS") return res.status(403).json(apiError(req, "CORS_ORIGIN_DENIED", "Origin is not allowed"));
    return res.status(403).json(apiError(req, "CORS_ORIGIN_DENIED", "Origin is not allowed"));
  }
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token, Idempotency-Key, X-Correlation-Id");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
}

function csrfSecret() {
  return process.env.RMM_CSRF_SECRET || process.env.RMM_SETUP_TOKEN || "local-csrf-development-secret";
}

function signCsrfToken(value) {
  return crypto.createHmac("sha256", csrfSecret()).update(value).digest("base64url");
}

function createCsrfToken() {
  const value = crypto.randomBytes(24).toString("base64url");
  return `${value}.${signCsrfToken(value)}`;
}

function validCsrfToken(tokenValue) {
  const [value, signature] = String(tokenValue || "").split(".");
  if (!value || !signature) return false;
  const expected = signCsrfToken(value);
  if (Buffer.byteLength(signature) !== Buffer.byteLength(expected)) return false;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

function csrfCookieOptions() {
  return {
    ...cookieOptions(2 * 60 * 60 * 1000),
    httpOnly: true
  };
}

function csrfProtectionMiddleware(req, res, next) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  if (req.path.startsWith("/api/webhooks/")) return next();
  if (req.path === "/api/auth/csrf") return next();
  if (!req.auth) return next();
  const origin = req.header("origin");
  if (!origin) return next();
  const header = req.header("x-csrf-token");
  const cookies = parseCookies(req);
  if (!header || !cookies[csrfCookie] || header !== cookies[csrfCookie] || !validCsrfToken(header)) {
    return res.status(403).json(apiError(req, "CSRF_TOKEN_INVALID", "CSRF token is missing or invalid"));
  }
  next();
}

function rateLimitMiddleware(req, res, next) {
  if (process.env.NODE_ENV === "test" || process.env.RMM_DISABLE_RATE_LIMITS === "true") return next();
  const routeClass = req.path.startsWith("/api/auth/candidate")
    ? "candidate-auth"
    : ["/api/auth/me", "/api/auth/csrf", "/api/auth/refresh"].includes(req.path)
      ? "standard"
      : req.path.startsWith("/api/auth")
        ? "auth"
        : "standard";
  const limit = routeClass === "candidate-auth" ? 12 : routeClass === "auth" ? 40 : 240;
  const windowMs = 60 * 1000;
  const key = `${routeClass}:${req.ip}`;
  const now = Date.now();
  const bucket = rateBuckets.get(key) || { count: 0, resetAt: now + windowMs };
  if (bucket.resetAt <= now) {
    bucket.count = 0;
    bucket.resetAt = now + windowMs;
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);
  res.setHeader("x-ratelimit-limit", String(limit));
  res.setHeader("x-ratelimit-remaining", String(Math.max(0, limit - bucket.count)));
  if (bucket.count > limit) {
    const installedTenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
    if (installedTenant) {
      authEvent(req, {
        tenant_id: installedTenant.id,
        actor_type: "anonymous",
        event_type: "rate_limit.blocked",
        auth_result: "blocked",
        provider: "middleware",
        details: { routeClass }
      });
    }
    return res.status(429).json({ error: "Rate limit exceeded", correlation_id: req.correlationId });
  }
  next();
}

function requireAuth(req, res, next) {
  const publicPaths = [
    "/api/health",
    "/api/ready",
    "/api/openapi.yaml",
    "/api/auth/me",
    "/api/auth/csrf",
    "/api/auth/staff/dev-login",
    "/api/auth/staff/setup-bootstrap",
    "/api/auth/candidate/start",
    "/api/auth/candidate/verify",
    "/api/auth/refresh",
    "/api/setup/status",
    "/api/setup/tenant"
  ];
  if (publicPaths.includes(req.path) || req.path.startsWith("/api/webhooks/")) return next();
  const session = sessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: "Authentication required", correlation_id: req.correlationId });
  }
  req.auth = session;
  req.tenantId = session.tenant_id;
  next();
}

function requireTenantContext(req, res, next) {
  if (req.path.startsWith("/api/webhooks/")) return next();
  if (!req.tenantId) {
    return res.status(403).json(apiError(req, "TENANT_CONTEXT_REQUIRED", "Valid tenant context is required"));
  }
  requestContext.run({ tenantId: req.tenantId }, next);
}

function requireStaff(req, res, next) {
  if (req.auth?.actor_type !== "staff") return res.status(403).json(apiError(req, "STAFF_ACCESS_REQUIRED", "Staff access required"));
  next();
}

function requireCandidate(req, res, next) {
  if (req.auth?.actor_type !== "candidate") return res.status(403).json(apiError(req, "CANDIDATE_ACCESS_REQUIRED", "Candidate access required"));
  next();
}

function requireAdmin(req, res, next) {
  if (roleFromReq(req) !== "Admin") return res.status(403).json(apiError(req, "ADMIN_ACCESS_REQUIRED", "Admin access required"));
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(roleFromReq(req))) return res.status(403).json(apiError(req, "INSUFFICIENT_ROLE_SCOPE", "Insufficient role scope"));
    next();
  };
}

function apiSuccess(req, data) {
  return { success: true, data, correlation_id: req.correlationId };
}

function apiError(req, code, message, extra = {}) {
  return { success: false, error: { code, message, ...extra }, correlation_id: req.correlationId };
}

function idempotencyMiddleware(req, res, next) {
  if (!["POST", "PUT", "PATCH"].includes(req.method) || req.path.startsWith("/api/auth/")) return next();
  const key = req.header("idempotency-key");
  if (!key) return next();
  const payloadHash = sha256(JSON.stringify(req.body || {}));
  const existing = one("SELECT * FROM idempotency_keys WHERE key = ?", key);
  if (existing) {
    if (existing.payload_hash !== payloadHash) return res.status(409).json(apiError(req, "IDEMPOTENCY_PAYLOAD_MISMATCH", "Idempotency key payload mismatch"));
    const stored = parseJson(existing.response_ref, null);
    return res.status(200).json(stored ? { ...stored, idempotent_replay: true } : { idempotent_replay: true, response_ref: existing.response_ref });
  }
  insert(db, "idempotency_keys", {
    key,
    payload_hash: payloadHash,
    status: "in_progress",
    response_ref: null,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    created_at: nowIso()
  });
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      update(db, "idempotency_keys", {
        status: "succeeded",
        response_ref: json(body)
      }, "key = ?", [key]);
    }
    return originalJson(body);
  };
  res.on("finish", () => {
    update(db, "idempotency_keys", {
      status: res.statusCode >= 200 && res.statusCode < 300 ? "succeeded" : "failed",
      response_ref: one("SELECT response_ref FROM idempotency_keys WHERE key = ?", key)?.response_ref || `${req.method} ${req.originalUrl} ${res.statusCode}`
    }, "key = ?", [key]);
  });
  next();
}

function enqueue(aggregateType, aggregateId, eventType, payload) {
  const dispatchKey = `${eventType}.${aggregateType}.${aggregateId}.${crypto.randomUUID().slice(0, 8)}`;
  insert(db, "outbox_events", {
    aggregate_type: aggregateType,
    aggregate_id: aggregateId,
    event_type: eventType,
    dispatch_key: dispatchKey,
    payload_json: json(payload),
    status: "pending",
    attempts: 0,
    available_at: nowIso(),
    last_error: null,
    created_at: nowIso()
  });
}

function providerCallLog(req, { provider_key, direction = "outbound", operation, status, latency_ms = null, idempotency_key = null, error_code = null }) {
  try {
    insert(db, "provider_call_logs", {
      tenant_id: tenantId(req),
      provider_key,
      direction,
      operation,
      idempotency_key,
      status,
      latency_ms,
      correlation_id: req?.correlationId || null,
      error_code,
      created_at: nowIso()
    });
  } catch {
    // Provider diagnostics must not break the user workflow.
  }
}

function resolveWebhookTenant(req) {
  const tenantIdHeader = req.header("x-rmm-tenant-id");
  if (tenantIdHeader) {
    const tenant = one("SELECT id FROM tenants WHERE id = ?", tenantIdHeader);
    if (tenant) return tenant.id;
  }
  const tenantCodeHeader = req.header("x-rmm-tenant-code");
  if (tenantCodeHeader) {
    const tenant = one("SELECT id FROM tenants WHERE code = ?", tenantCodeHeader);
    if (tenant) return tenant.id;
  }
  const tenantCount = one("SELECT COUNT(*) AS count FROM tenants")?.count || 0;
  if (tenantCount === 1) return firstInstalledTenant().id;
  return null;
}

function stageCounts(requisitionId) {
  const counts = Object.fromEntries(STAGES.map((stage) => [stage, 0]));
  all("SELECT stage, COUNT(*) AS count FROM applications WHERE requisition_id = ? AND tenant_id = ? GROUP BY stage", requisitionId, tenantId())
    .forEach((row) => {
      counts[row.stage] = row.count;
    });
  return counts;
}

function requisitionRows() {
  return all(`
    SELECT r.*, p.title, p.grade, p.band, p.headcount,
           d.name AS department, d.cost_center,
           l.city, l.country, l.timezone,
           hm.full_name AS hiring_manager,
           rec.full_name AS recruiter
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users hm ON hm.id = r.hiring_manager_id
    JOIN users rec ON rec.id = r.recruiter_id
    WHERE r.tenant_id = ?
    ORDER BY CASE r.status WHEN 'Open' THEN 1 WHEN 'Pending Approval' THEN 2 ELSE 3 END, r.target_start_date
  `, tenantId());
}

function requisitionDto(row) {
  const submitted = one("SELECT COUNT(*) AS count FROM applications WHERE requisition_id = ? AND tenant_id = ?", row.id, tenantId()).count;
  const pendingApprovals = one(
    "SELECT COUNT(*) AS count FROM requisition_approvals WHERE requisition_id = ? AND status = 'Pending'",
    row.id
  ).count;
  const daysOpen = Math.max(1, Math.ceil((Date.now() - new Date(row.created_at).getTime()) / 86400000));
  const slaRisk = row.status === "Open" && daysOpen >= row.sla_days * 0.75;
  return {
    ...row,
    approval_route: parseJson(row.approval_route, []),
    required_skills: parseJson(row.required_skills_json, []),
    nice_to_have: parseJson(row.nice_to_have_json, []),
    stage_counts: stageCounts(row.id),
    submitted_candidates: submitted,
    pending_approvals: pendingApprovals,
    days_open: daysOpen,
    sla_health: slaRisk ? "At Risk" : row.status === "Pending Approval" ? "Approval Hold" : "Healthy"
  };
}

function recentRequisitionRows(limit = 8) {
  const safeLimit = Math.max(1, Math.min(25, Number(limit) || 8));
  return all(`
    SELECT r.*, p.title, p.grade, p.band, p.headcount,
           d.name AS department, d.cost_center,
           l.city, l.country, l.timezone,
           hm.full_name AS hiring_manager,
           rec.full_name AS recruiter
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users hm ON hm.id = r.hiring_manager_id
    JOIN users rec ON rec.id = r.recruiter_id
    WHERE r.tenant_id = ?
    ORDER BY datetime(r.created_at) DESC, r.id DESC
    LIMIT ?
  `, tenantId(), safeLimit).map(requisitionDto);
}

function pendingApprovalRequisitionSummary() {
  const rows = recentRequisitionRows(25).filter((req) => req.status === "Pending Approval" || Number(req.pending_approvals || 0) > 0);
  const oldest = [...rows].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())[0] || null;
  return {
    count: rows.length,
    oldest: oldest ? {
      id: oldest.id,
      req_code: oldest.req_code,
      title: oldest.title,
      created_at: oldest.created_at,
      hiring_manager: oldest.hiring_manager,
      pending_approvals: oldest.pending_approvals
    } : null
  };
}

function applicationDto(row, role) {
  return {
    id: row.id,
    stage: row.stage,
    score: row.score,
    status: row.status,
    source: row.source,
    submitted_at: row.submitted_at,
    updated_at: row.updated_at,
    knockout_flags: parseJson(row.knockout_flags_json, []),
    matched_skills: parseJson(row.matched_skills_json, []),
    missing_skills: parseJson(row.missing_skills_json, []),
    allowed_transitions: allowedTransitionsFor(row),
    candidate: candidateDto(row, role)
  };
}

function requisitionDetail(id, role) {
  const row = one(`
    SELECT r.*, p.title, p.grade, p.band, p.headcount,
           d.name AS department, d.cost_center,
           l.city, l.country, l.timezone,
           hm.full_name AS hiring_manager,
           rec.full_name AS recruiter
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users hm ON hm.id = r.hiring_manager_id
    JOIN users rec ON rec.id = r.recruiter_id
    WHERE r.id = ? AND r.tenant_id = ?
  `, id, tenantId());
  if (!row) return null;
  const applications = all(`
    SELECT a.*, c.*
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.requisition_id = ? AND a.tenant_id = ?
    ORDER BY a.score DESC
  `, row.id, tenantId()).map((appRow) => applicationDto(appRow, role));

  return {
    ...requisitionDto(row),
    approvals: all(`
      SELECT ra.*, u.full_name AS approver_name, u.avatar_initials
      FROM requisition_approvals ra
      LEFT JOIN users u ON u.id = ra.approver_user_id
      WHERE ra.requisition_id = ?
      ORDER BY ra.step_order
    `, row.id),
    postings: all("SELECT jp.* FROM job_postings jp JOIN requisitions r ON r.id = jp.requisition_id WHERE jp.requisition_id = ? AND r.tenant_id = ? ORDER BY channel", row.id, tenantId()),
    applications,
    interviews: all(`
      SELECT i.*, a.requisition_id, c.full_name AS candidate_name
      FROM interviews i
      JOIN applications a ON a.id = i.application_id
      JOIN candidates c ON c.id = a.candidate_id
      WHERE a.requisition_id = ? AND a.tenant_id = ?
      ORDER BY i.scheduled_start
    `, row.id, tenantId()),
    offers: all(`
      SELECT o.*, c.full_name AS candidate_name
      FROM offers o
      JOIN applications a ON a.id = o.application_id
      JOIN candidates c ON c.id = a.candidate_id
      WHERE a.requisition_id = ? AND a.tenant_id = ?
      ORDER BY o.created_at DESC
    `, row.id, tenantId()).map((offer) => ({
      ...offer,
      allowances: parseJson(offer.allowances_json, {}),
      benefits: parseJson(offer.benefits_json, {}),
      approvals: all(`
        SELECT oa.*, u.full_name AS approver_name
        FROM offer_approvals oa
        LEFT JOIN users u ON u.id = oa.approver_user_id
        WHERE oa.offer_id = ?
      `, offer.id)
    })),
    preboarding: all(`
      SELECT pt.*, c.full_name AS candidate_name
      FROM preboarding_tasks pt
      JOIN candidates c ON c.id = pt.candidate_id
      WHERE pt.application_id IN (SELECT id FROM applications WHERE requisition_id = ? AND tenant_id = ?)
      ORDER BY pt.due_date
    `, row.id, tenantId()).map((task) => ({
      ...task,
      attachments: parseJson(task.attachments_json, [])
    })),
    events: all(`
      SELECT ae.*, u.full_name AS actor_name, c.full_name AS candidate_name
      FROM application_events ae
      JOIN applications a ON a.id = ae.application_id
      JOIN candidates c ON c.id = a.candidate_id
      LEFT JOIN users u ON u.id = ae.actor_user_id
      WHERE a.requisition_id = ? AND a.tenant_id = ?
      ORDER BY ae.created_at DESC
      LIMIT 12
    `, row.id, tenantId())
  };
}

function candidateRows(role) {
  return all("SELECT * FROM candidates WHERE tenant_id = ? ORDER BY last_activity_at DESC, full_name", tenantId()).map((candidate) => ({
    ...candidateDto(candidate, role),
    source: candidate.source,
    source_ref: candidate.source_ref,
    last_activity_at: candidate.last_activity_at,
    applications: all(`
      SELECT a.id, a.stage, a.score, a.status, a.submitted_at,
             r.req_code, p.title AS requisition_title
      FROM applications a
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE a.candidate_id = ? AND a.tenant_id = ?
      ORDER BY a.updated_at DESC
    `, candidate.id, tenantId())
  }));
}

function interviewRows(role = "Recruiter") {
  return all(`
    SELECT i.*, c.full_name AS candidate_name, c.email_normalized AS candidate_email,
           a.stage, a.score, r.req_code, p.title AS requisition_title,
           hm.full_name AS hiring_manager
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    LEFT JOIN users hm ON hm.id = r.hiring_manager_id
    WHERE r.tenant_id = ?
    ORDER BY i.scheduled_start
  `, tenantId()).map((interview) => ({
    ...interview,
    candidate_email: canSeeCandidatePii(role) ? interview.candidate_email : maskEmail(interview.candidate_email)
  }));
}

function offerRows(role = "Recruiter") {
  return all(`
    SELECT o.*, c.full_name AS candidate_name, c.email_normalized AS candidate_email,
           c.phone_normalized AS candidate_phone,
           a.stage, r.req_code, p.title AS requisition_title
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE r.tenant_id = ?
    ORDER BY o.created_at DESC
  `, tenantId()).map((offer) => maskOfferRecord({
    ...offer,
    allowances: parseJson(offer.allowances_json, {}),
    benefits: parseJson(offer.benefits_json, {}),
    approvals: all(`
      SELECT oa.*, u.full_name AS approver_name
      FROM offer_approvals oa
      LEFT JOIN users u ON u.id = oa.approver_user_id
      WHERE oa.offer_id = ?
      ORDER BY oa.id
    `, offer.id)
  }, role));
}

function preboardingRows(role = "Recruiter") {
  return all(`
    SELECT pt.*, c.full_name AS candidate_name, c.email_normalized AS candidate_email,
           a.stage, r.req_code, p.title AS requisition_title
    FROM preboarding_tasks pt
    JOIN candidates c ON c.id = pt.candidate_id
    LEFT JOIN applications a ON a.id = pt.application_id
    LEFT JOIN requisitions r ON r.id = a.requisition_id
    LEFT JOIN positions p ON p.id = r.position_id
    WHERE pt.candidate_id IN (SELECT id FROM candidates WHERE tenant_id = ?)
    ORDER BY pt.due_date, pt.category
  `, tenantId()).map((task) => ({
    ...task,
    candidate_email: canSeeCandidatePii(role) ? task.candidate_email : maskEmail(task.candidate_email),
    attachments: parseJson(task.attachments_json, [])
  }));
}

function jobPostingRows() {
  return all(`
    SELECT jp.*, r.req_code, r.status AS requisition_status, r.target_start_date,
           p.title AS requisition_title, d.name AS department, l.city, l.country,
           rec.full_name AS recruiter
    FROM job_postings jp
    JOIN requisitions r ON r.id = jp.requisition_id
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users rec ON rec.id = r.recruiter_id
    WHERE r.tenant_id = ?
    ORDER BY CASE jp.status WHEN 'Published' THEN 1 WHEN 'Draft' THEN 2 ELSE 3 END, jp.posted_at DESC
  `, tenantId());
}

function careerJobRows() {
  const installedTenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (!installedTenant) return [];
  return all(`
    SELECT jp.id AS posting_id, jp.requisition_id, jp.locale, jp.url, jp.source_tag, jp.posted_at,
           r.req_code, r.target_start_date, r.employment_type, r.work_mode, r.sla_days,
           r.required_skills_json, r.nice_to_have_json, r.jd_summary, r.budget_min, r.budget_max, r.currency,
           p.title, p.grade, p.band,
           d.name AS department,
           l.city, l.country,
           rec.full_name AS recruiter
    FROM job_postings jp
    JOIN requisitions r ON r.id = jp.requisition_id
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users rec ON rec.id = r.recruiter_id
    WHERE r.tenant_id = ?
      AND jp.channel = 'Career Site'
      AND jp.status = 'Published'
      AND r.status NOT IN ('Cancelled', 'Closed')
    ORDER BY jp.posted_at DESC, r.target_start_date
  `, installedTenant.id).map((job) => ({
    ...job,
    required_skills: parseJson(job.required_skills_json, []),
    nice_to_have: parseJson(job.nice_to_have_json, []),
    apply_url: job.url || `/#careers/${job.posting_id}`
  }));
}

function applicationFit(requisition, skills, languages, noticePeriodDays, expectedCtc) {
  const required = parseJson(requisition.required_skills_json, []);
  const niceToHave = parseJson(requisition.nice_to_have_json, []);
  const matched = matchedSkillsFor(required, skills);
  const matchedNice = matchedSkillsFor(niceToHave, skills);
  const missing = required.filter((skill) => !matched.includes(skill));
  const skillsMatch = overlapScore(required, skills);
  const niceMatch = overlapScore(niceToHave, skills);
  const languageBonus = languages.length ? 4 : 0;
  const noticePenalty = Number(noticePeriodDays) > 60 ? 15 : Number(noticePeriodDays) > 30 ? 6 : 0;
  const budgetPenalty = expectedCtc && requisition.budget_max && Number(expectedCtc) > Number(requisition.budget_max) ? 8 : 0;
  const score = Math.max(0, Math.min(100, Math.round(
    38 + skillsMatch * 0.42 + niceMatch * 0.10 + languageBonus - noticePenalty - budgetPenalty
  )));
  const knockoutFlags = [];
  if (noticePenalty >= 15) knockoutFlags.push("Notice period exceeds configured policy");
  if (budgetPenalty) knockoutFlags.push("Expected compensation above current requisition budget");
  return {
    score,
    matched_skills: [...new Set([...matched, ...matchedNice])],
    missing_skills: missing,
    knockout_flags: knockoutFlags
  };
}

function pipelineRows(role) {
  const cards = all(`
    SELECT a.id, a.stage, a.score, a.status, a.source, a.submitted_at, a.updated_at,
           a.matched_skills_json, a.missing_skills_json, a.knockout_flags_json,
           c.id AS candidate_id, c.full_name, c.email_normalized, c.phone_normalized,
           c.location, c.work_auth, c.notice_period_days, c.current_ctc, c.expected_ctc,
           c.currency, c.skills_json, c.languages_json, c.consent_flag, c.source AS candidate_source,
           c.source_ref, c.profile_json,
           r.id AS requisition_id, r.req_code, r.target_start_date, r.status AS requisition_status,
           p.title AS requisition_title, p.grade, d.name AS department
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    WHERE a.tenant_id = ?
    ORDER BY a.updated_at DESC
  `, tenantId()).map((row) => {
    const card = {
      id: row.id,
      stage: row.stage,
      score: row.score,
      status: row.status,
      source: row.source,
      submitted_at: row.submitted_at,
      updated_at: row.updated_at,
      matched_skills: parseJson(row.matched_skills_json, []),
      missing_skills: parseJson(row.missing_skills_json, []),
      knockout_flags: parseJson(row.knockout_flags_json, []),
      requisition: {
        id: row.requisition_id,
        req_code: row.req_code,
        title: row.requisition_title,
        grade: row.grade,
        department: row.department,
        target_start_date: row.target_start_date,
        status: row.requisition_status
      },
      candidate: candidateDto({
        id: row.candidate_id,
        full_name: row.full_name,
        email_normalized: row.email_normalized,
        phone_normalized: row.phone_normalized,
        location: row.location,
        work_auth: row.work_auth,
        notice_period_days: row.notice_period_days,
        current_ctc: row.current_ctc,
        expected_ctc: row.expected_ctc,
        currency: row.currency,
        skills_json: row.skills_json,
        languages_json: row.languages_json,
        consent_flag: row.consent_flag,
        source: row.candidate_source,
        source_ref: row.source_ref,
        profile_json: row.profile_json
      }, role)
    };
    return {
      ...card,
      days_in_stage: Math.max(0, Math.round((Date.now() - new Date(card.updated_at || card.submitted_at).getTime()) / 86400000)),
      allowed_transitions: allowedTransitionsFor(card)
    };
  });
  return STAGES.map((stage, index) => {
    const stageCards = cards.filter((card) => card.stage === stage);
    return {
      stage_id: stage.toLowerCase().replaceAll(" ", "_"),
      stage,
      stage_label: stage,
      stage_order: index + 1,
      application_count: stageCards.length,
      average_days_in_stage: stageCards.length
        ? Math.round(stageCards.reduce((sum, card) => sum + Number(card.days_in_stage || 0), 0) / stageCards.length)
        : 0,
      overdue_count: stageCards.filter((card) => Number(card.days_in_stage || 0) > 14).length,
      cards: stageCards
    };
  });
}

function agencyRows() {
  return all("SELECT * FROM agencies WHERE tenant_id = ? ORDER BY active DESC, name", tenantId()).map((agency) => {
    const submissions = all(`
      SELECT s.*, c.full_name AS candidate_name, r.req_code, p.title AS requisition_title
      FROM agency_submissions s
      JOIN candidates c ON c.id = s.candidate_id
      JOIN requisitions r ON r.id = s.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE s.agency_id = ?
      ORDER BY s.submitted_at DESC
    `, agency.id);
    const assignments = all(`
      SELECT ara.*, r.req_code, p.title AS requisition_title, r.status AS requisition_status
      FROM agency_requisition_assignments ara
      JOIN requisitions r ON r.id = ara.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE ara.agency_id = ? AND ara.tenant_id = ?
      ORDER BY ara.assigned_at DESC
    `, agency.id, tenantId());
    const invoices = all("SELECT * FROM invoices WHERE agency_id = ? ORDER BY id DESC", agency.id);
    const shortlisted = submissions.filter((submission) => ["Shortlisted", "Interview", "Hired"].includes(submission.status)).length;
    return {
      ...agency,
      active: Boolean(agency.active),
      contacts: parseJson(agency.contacts_json, []),
      assignments,
      submissions,
      invoices,
      metrics: {
        submissions_30d: submissions.length,
        active_assignments: assignments.filter((assignment) => assignment.status === "Active").length,
        shortlist_rate: submissions.length ? Math.round((shortlisted / submissions.length) * 100) : 0,
        pending_invoice_amount: invoices.filter((invoice) => invoice.status !== "Paid").reduce((sum, invoice) => sum + invoice.amount, 0)
      }
    };
  });
}

function talentPoolRows() {
  const pools = all("SELECT * FROM talent_pools WHERE tenant_id = ? ORDER BY updated_at DESC", tenantId()).map((pool) => ({
    ...pool,
    tags: parseJson(pool.tags_json, []),
    member_count: one("SELECT COUNT(*) AS count FROM talent_pool_members WHERE pool_id = ?", pool.id).count,
    campaigns: all("SELECT * FROM talent_campaigns WHERE pool_id = ? ORDER BY created_at DESC LIMIT 5", pool.id)
  }));
  const campaigns = all(`
    SELECT tc.*, tp.name AS pool_name
    FROM talent_campaigns tc
    LEFT JOIN talent_pools tp ON tp.id = tc.pool_id
    WHERE tc.tenant_id = ?
    ORDER BY tc.created_at DESC
  `, tenantId());
  const suggested_segments = all("SELECT skills_json FROM candidates WHERE tenant_id = ?", tenantId())
    .flatMap((candidate) => parseJson(candidate.skills_json, []))
    .reduce((acc, skill) => {
      if (!skill) return acc;
      acc[skill] = (acc[skill] || 0) + 1;
      return acc;
    }, {});
  return {
    pools,
    campaigns,
    suggested_segments: Object.entries(suggested_segments)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([skill, count]) => ({ skill, count }))
  };
}

function adminSettingsRows() {
  return {
    master_data: masterData(),
    workflow_steps: ["Hiring Manager", "Finance Review", "HR Admin", "Leadership exception"],
    scoring_weights: {
      semantic_match_score: 30,
      skill_match_score: 18,
      relevant_experience_score: 14,
      certification_score: 8,
      education_university_score: 8,
      academic_marks_score: 5,
      assessment_score: 8,
      location_workauth_notice_score: 6,
      profile_quality_score: 3
    },
    interview_priority: {
      formula_version: INTERVIEW_PRIORITY_FORMULA_VERSION,
      permissions: ["ai.interview_priority.read", "ai.interview_priority.run", "ai.interview_priority.override"],
      weights: DEFAULT_INTERVIEW_PRIORITY_WEIGHTS,
      categories: [
        "Critical: 85-100",
        "High: 70-84",
        "Standard: 50-69",
        "Low: 30-49",
        "Review required: 0-29"
      ]
    },
    flags: all("SELECT flag_name, enabled, targeting_json FROM feature_flags WHERE tenant_id = ? ORDER BY flag_name", tenantId()).map((flag) => ({
      ...flag,
      enabled: Boolean(flag.enabled),
      targeting: parseJson(flag.targeting_json, {})
    }))
  };
}

function aiEnhancementReadiness() {
  const runtime = integrationRuntimeStatus();
  const flags = Object.fromEntries(all("SELECT flag_name, enabled FROM feature_flags WHERE tenant_id = ?", tenantId()).map((flag) => [flag.flag_name, Boolean(flag.enabled)]));
  const docs = all(`
    SELECT cd.status, COUNT(*) AS count
    FROM candidate_documents cd
    JOIN candidates c ON c.id = cd.candidate_id
    WHERE c.tenant_id = ?
    GROUP BY cd.status
  `, tenantId());
  const totalDocs = docs.reduce((sum, row) => sum + Number(row.count || 0), 0);
  return {
    resume_parsing: {
      status: flags["ai.resume_parsing"] && runtime.openai.configured ? "Ready" : flags["ai.resume_parsing"] ? "Provider setup required" : "Feature gated",
      provider: "Azure AI Document Intelligence / OpenAI extraction adapter",
      queued_documents: totalDocs,
      parsed_documents: docs.find((row) => row.status === "Parsed")?.count || 0
    },
    semantic_search: {
      status: flags["recommendations.semantic_match"] ? "Ready with local vector similarity" : "Local vector fallback active",
      provider: runtime.openai.configured ? "OpenAI-ready architecture with local vector scoring" : "Local deterministic vector similarity",
      fallback: "Structured profile filters, skill overlap, and explainable deterministic ranking"
    },
    governance: {
      pii_redaction: "Enabled before AI prompts",
      human_review: "Required before rejection or advancement",
      auditability: "Recommendation, assistant, and override events are written to SQL"
    }
  };
}

function complianceRiskRows() {
  const tenant = one("SELECT retention_months FROM tenants WHERE id = ?", tenantId());
  const retentionMonths = tenant?.retention_months || 24;
  const risks = [];
  const missingConsent = one("SELECT COUNT(*) AS count FROM candidates WHERE tenant_id = ? AND consent_flag = 0", tenantId())?.count || 0;
  if (missingConsent) {
    risks.push({
      key: "missing-consent",
      severity: "High",
      title: "Missing candidate consent",
      count: missingConsent,
      action: "Block outbound communication until consent is captured."
    });
  }
  const expiredConsent = one(`
    SELECT COUNT(*) AS count
    FROM candidate_consents cc
    JOIN candidates c ON c.id = cc.candidate_id
    WHERE c.tenant_id = ? AND cc.expires_at < ?
  `, tenantId(), nowIso())?.count || 0;
  if (expiredConsent) {
    risks.push({
      key: "expired-consent",
      severity: "High",
      title: "Expired consent records",
      count: expiredConsent,
      action: "Trigger re-consent workflow before processing."
    });
  }
  const retentionCutoff = new Date();
  retentionCutoff.setMonth(retentionCutoff.getMonth() - retentionMonths);
  const retentionRisk = one("SELECT COUNT(*) AS count FROM candidates WHERE tenant_id = ? AND last_activity_at < ?", tenantId(), retentionCutoff.toISOString())?.count || 0;
  if (retentionRisk) {
    risks.push({
      key: "retention-window",
      severity: "Medium",
      title: "Retention review due",
      count: retentionRisk,
      action: "Review archival, anonymization, or deletion policy."
    });
  }
  const unparsedDocs = one(`
    SELECT COUNT(*) AS count
    FROM candidate_documents cd
    JOIN candidates c ON c.id = cd.candidate_id
    WHERE c.tenant_id = ? AND cd.status NOT IN ('Parsed', 'Verified')
  `, tenantId())?.count || 0;
  if (unparsedDocs) {
    risks.push({
      key: "document-processing",
      severity: "Medium",
      title: "Resume parsing pending",
      count: unparsedDocs,
      action: "Queue parsing before semantic recommendations."
    });
  }
  return risks;
}

function semanticCandidateSearch(query, role) {
  const candidates = candidateRows(role);
  return candidates.map((candidate) => {
    const bestApplication = [...(candidate.applications || [])]
      .sort((a, b) => Number(b.score || 0) - Number(a.score || 0))[0] || {};
    const vector = localVectorMatch({
      queryText: query,
      candidate,
      application: bestApplication
    });
    const directSkillHits = (candidate.skills || []).filter((skill) => normalizeText(query).includes(normalizeText(skill)));
    const applicationBoost = (candidate.applications || []).some((appRow) => appRow.status === "Active") ? 10 : 0;
    const score = Math.min(100, Math.round(vector.score + directSkillHits.length * 4 + applicationBoost));
    return {
      candidate,
      score,
      similarity: vector,
      matched_terms: [...new Set([...vector.matched_concepts, ...directSkillHits])].slice(0, 8),
      missing_terms: vector.missing_concepts,
      reason: score
        ? "Matched search intent with local vector similarity, skills, requisition history, location, and profile metadata."
        : "No semantic overlap found in stored candidate profile.",
      provider: "local-vector"
    };
  }).filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

function filteredSemanticCandidateSearch({ query, role, skills = [], location = "", work_authorization = "", max_notice_days = null, limit = 8 }) {
  const skillTerms = splitList(skills).map(normalizeText);
  const locationTerm = normalizeText(location);
  const workAuthTerm = normalizeText(work_authorization);
  return semanticCandidateSearch(query, role)
    .filter(({ candidate }) => {
      const candidateSkills = normalizeText((candidate.skills || []).join(" "));
      if (skillTerms.length && !skillTerms.some((skill) => candidateSkills.includes(skill))) return false;
      if (locationTerm && !normalizeText(candidate.location).includes(locationTerm)) return false;
      if (workAuthTerm && !normalizeText(candidate.work_auth).includes(workAuthTerm)) return false;
      if (max_notice_days !== null && Number(candidate.notice_period_days || 0) > Number(max_notice_days)) return false;
      return true;
    })
    .slice(0, limit);
}

function interviewSlotRecommendations() {
  const pending = all(`
    SELECT a.id AS application_id, a.stage, a.score, r.req_code, r.sla_days, r.created_at, p.title,
           c.full_name AS candidate_name, c.location, c.notice_period_days
    FROM applications a
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.tenant_id = ? AND a.stage IN ('Screening', 'HM Review', 'Interview') AND a.status = 'Active'
    ORDER BY a.score DESC, a.updated_at ASC
    LIMIT 8
  `, tenantId());
  const base = new Date();
  base.setHours(10, 0, 0, 0);
  return pending.map((row, index) => {
    const start = new Date(base.getTime() + (index + 1) * 24 * 60 * 60 * 1000 + (index % 3) * 90 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const daysOpen = Math.max(0, Math.round((Date.now() - new Date(row.created_at).getTime()) / 86400000));
    return {
      application_id: row.application_id,
      req_code: row.req_code,
      title: row.title,
      candidate_name: row.candidate_name,
      proposed_start: start.toISOString(),
      proposed_end: end.toISOString(),
      priority: daysOpen > row.sla_days * 0.65 || row.score >= 80 ? "High" : "Normal",
      reason: `Balances candidate score ${row.score}, ${daysOpen}/${row.sla_days} SLA days consumed, and next business-day panel availability.`
    };
  });
}

function assistantWorkItems() {
  const outboxPending = one("SELECT COUNT(*) AS count FROM outbox_events WHERE status = 'pending'")?.count || 0;
  const providerFailures = one("SELECT COUNT(*) AS count FROM provider_call_logs WHERE tenant_id = ? AND status IN ('failed', 'error')", tenantId())?.count || 0;
  return [
    {
      title: "AI resume parsing",
      priority: "High",
      status: aiEnhancementReadiness().resume_parsing.status,
      detail: "Extract skills, education, certifications, employment history, languages, and profile quality signals from uploaded CVs."
    },
    {
      title: "Semantic candidate search",
      priority: "High",
      status: aiEnhancementReadiness().semantic_search.status,
      detail: "Find candidates by meaning and adjacent terminology, with SQL fallback until vector search is connected."
    },
    {
      title: "Communication assistant",
      priority: "Medium",
      status: "Template guarded",
      detail: "Draft compliant email/SMS/WhatsApp messages, with consent checks and no automatic sending."
    },
    {
      title: "Observability",
      priority: providerFailures ? "High" : "Medium",
      status: `${outboxPending} queued events, ${providerFailures} provider failures`,
      detail: "Track queue pressure, provider health, webhook receipts, and tenant-level operational telemetry."
    }
  ];
}

function aiInsights() {
  const reqs = requisitionRows().map(requisitionDto);
  const offers = offerRows("Admin");
  const agencies = agencyRows();
  const pendingFeedback = interviewRows("Admin").filter((interview) => ["Feedback due", "Scheduled"].includes(interview.outcome));
  return {
    model_governance: {
      active_model: one("SELECT model_name, model_version, mode, thresholds_json FROM model_registry WHERE tenant_id = ? AND is_active = 1", tenantId()),
      fairness_controls: ["Protected attributes excluded", "Recruiter override required", "No automatic rejection", "Feedback captured for audit"],
      semantic_provider_status: Boolean(one("SELECT enabled FROM feature_flags WHERE tenant_id = ? AND flag_name = ?", tenantId(), "recommendations.semantic_match")?.enabled)
        ? "Semantic matching enabled"
        : "Rules ranker active; Azure OpenAI/Azure AI Search gated"
    },
    sla_predictions: reqs.map((req) => ({
      id: req.id,
      req_code: req.req_code,
      title: req.title,
      risk: req.sla_health === "At Risk" || req.days_open > req.sla_days * 0.65 ? "High" : req.status === "Pending Approval" ? "Medium" : "Low",
      reason: req.status === "Pending Approval" ? "Approval route is holding publish/start actions" : `${req.days_open}/${req.sla_days} SLA days consumed`,
      recommended_action: req.sla_health === "At Risk" ? "Escalate recruiter capacity and refresh source channels" : "Continue monitoring"
    })),
    offer_predictions: offers.map((offer) => ({
      id: offer.id,
      candidate_name: offer.candidate_name,
      req_code: offer.req_code,
      acceptance_risk: offer.variance_percent > 5 ? "Medium" : offer.status === "Pending Approval" ? "Medium" : "Low",
      reason: offer.variance_percent > 5 ? "Compensation variance requires extra approval and may slow issue" : "Within configured compensation guardrails"
    })),
    agency_predictions: agencies.map((agency) => ({
      id: agency.id,
      name: agency.name,
      performance: agency.metrics.shortlist_rate >= 40 ? "Strong" : agency.metrics.submissions_30d ? "Needs review" : "No recent submissions",
      reason: `${agency.metrics.shortlist_rate}% shortlist rate across ${agency.metrics.submissions_30d} submissions`
    })),
    screening_queue: {
      pending_interview_feedback: pendingFeedback.length,
      fraud_bot_controls: ["Duplicate email/phone review", "Consent ledger", "Webhook HMAC verification", "Rate-limited auth routes"],
      communication_intelligence: ["Interview nudges", "Candidate reminders", "Offer expiry alerts", "Agency SLA follow-up"]
    },
    readiness: aiEnhancementReadiness(),
    compliance_risks: complianceRiskRows(),
    interview_slot_recommendations: interviewSlotRecommendations(),
    assistant_workstreams: assistantWorkItems(),
    analytics_copilot: {
      supported_questions: [
        "Which requisitions are at SLA risk?",
        "Which source channels produce the best candidates?",
        "Where are offers likely to slow down?",
        "Which agencies need performance review?"
      ],
      mode: integrationRuntimeStatus().openai.configured ? "OpenAI assisted with SQL context" : "Deterministic SQL answer mode"
    }
  };
}

function reports() {
  const apps = all(`
    SELECT a.*, c.source AS candidate_source
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.tenant_id = ?
  `, tenantId());
  const byStage = STAGES.map((stage) => ({
    stage,
    count: apps.filter((appRow) => appRow.stage === stage).length
  }));
  const sources = [...new Set(apps.map((appRow) => appRow.candidate_source))].map((source) => {
    const scoped = apps.filter((appRow) => appRow.candidate_source === source);
    const interviewPlus = scoped.filter((appRow) => STAGES.indexOf(appRow.stage) >= STAGES.indexOf("Interview")).length;
    return {
      source,
      candidates: scoped.length,
      interview_rate: Math.round((interviewPlus / scoped.length) * 100),
      avg_score: Math.round(scoped.reduce((sum, item) => sum + item.score, 0) / scoped.length)
    };
  });
  const agency = all(`
    SELECT ag.name, ag.sla_hours, COUNT(s.id) AS submissions,
           SUM(CASE WHEN s.status IN ('Shortlisted', 'Interview') THEN 1 ELSE 0 END) AS shortlisted
    FROM agencies ag
    LEFT JOIN agency_submissions s ON s.agency_id = ag.id
    WHERE ag.tenant_id = ?
    GROUP BY ag.id
  `, tenantId()).map((row) => ({
    ...row,
    shortlist_ratio: row.submissions ? Math.round((row.shortlisted / row.submissions) * 100) : 0,
    avg_submit_hours: 46
  }));
  return { byStage, sources, agency };
}

function metrics() {
  const reqs = requisitionRows().map(requisitionDto);
  const offers = all(`
    SELECT o.status
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    WHERE a.tenant_id = ?
  `, tenantId());
  const accepted = offers.filter((offer) => offer.status === "Accepted").length;
  const decided = offers.filter((offer) => ["Accepted", "Declined"].includes(offer.status)).length || 1;
  return {
    open_requisitions: reqs.filter((req) => req.status === "Open").length,
    pending_approvals: all(`
      SELECT ra.id
      FROM requisition_approvals ra
      JOIN requisitions r ON r.id = ra.requisition_id
      WHERE ra.status = 'Pending' AND r.tenant_id = ?
    `, tenantId()).length
      + all(`
        SELECT oa.id
        FROM offer_approvals oa
        JOIN offers o ON o.id = oa.offer_id
        JOIN applications a ON a.id = o.application_id
        WHERE oa.status = 'Pending' AND a.tenant_id = ?
      `, tenantId()).length,
    sla_risk: reqs.filter((req) => req.sla_health === "At Risk").length,
    avg_time_to_fill: 33,
    offer_acceptance: Math.round((accepted / decided) * 100),
    active_candidates: one("SELECT COUNT(*) AS count FROM applications WHERE status = 'Active' AND tenant_id = ?", tenantId()).count
  };
}

function auditRowDto(row) {
  return {
    ...row,
    before: parseJson(row.before_json, null),
    after: parseJson(row.after_json, null),
    details: parseJson(row.details_json, null),
    actor: row.actor_name ? {
      id: row.actor_user_id,
      full_name: row.actor_name,
      email: row.actor_email
    } : null
  };
}

function auditRows(req, { limit = 100, entity, action, search, from, to } = {}) {
  const clauses = ["al.tenant_id = ?"];
  const params = [tenantId(req)];
  if (entity) {
    clauses.push("al.entity = ?");
    params.push(entity);
  }
  if (action) {
    clauses.push("al.action = ?");
    params.push(action);
  }
  if (from) {
    clauses.push("datetime(al.created_at) >= datetime(?)");
    params.push(from);
  }
  if (to) {
    clauses.push("datetime(al.created_at) <= datetime(?)");
    params.push(to);
  }
  if (search) {
    clauses.push("(al.entity LIKE ? OR al.action LIKE ? OR al.after_json LIKE ? OR al.before_json LIKE ?)");
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const cappedLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
  return all(`
    SELECT al.*, u.full_name AS actor_name, u.email AS actor_email
    FROM audit_logs al
    LEFT JOIN users u ON u.id = al.actor_user_id
    WHERE ${clauses.join(" AND ")}
    ORDER BY datetime(al.created_at) DESC, al.id DESC
    LIMIT ?
  `, ...params, cappedLimit).map(auditRowDto);
}

function auditSummary(req) {
  const rows = all(`
    SELECT entity, action, COUNT(*) AS count, MAX(created_at) AS last_event_at
    FROM audit_logs
    WHERE tenant_id = ?
    GROUP BY entity, action
    ORDER BY count DESC, datetime(last_event_at) DESC
  `, tenantId(req));
  const totals = all(`
    SELECT entity, COUNT(*) AS count
    FROM audit_logs
    WHERE tenant_id = ?
    GROUP BY entity
    ORDER BY count DESC
  `, tenantId(req));
  const today = all(`
    SELECT COUNT(*) AS count
    FROM audit_logs
    WHERE tenant_id = ? AND date(created_at) = date('now')
  `, tenantId(req))[0]?.count || 0;
  return {
    total_events: totals.reduce((sum, row) => sum + Number(row.count || 0), 0),
    events_today: today,
    by_entity: totals,
    by_action: rows
  };
}

function masterData() {
  return {
    companies: all("SELECT * FROM companies WHERE tenant_id = ? ORDER BY name", tenantId()),
    departments: all(`
      SELECT d.*
      FROM departments d
      JOIN companies c ON c.id = d.company_id
      WHERE c.tenant_id = ?
      ORDER BY d.name
    `, tenantId()),
    locations: all(`
      SELECT l.*
      FROM locations l
      JOIN companies c ON c.id = l.company_id
      WHERE c.tenant_id = ?
      ORDER BY l.country, l.city
    `, tenantId()),
    users: all("SELECT id, full_name, email, avatar_initials FROM users WHERE tenant_id = ? ORDER BY full_name", tenantId()),
    roles: all("SELECT name FROM roles ORDER BY name").map((role) => role.name),
    stages: STAGES
  };
}

function integrationRows(req = {}) {
  return {
    providers: all("SELECT * FROM integration_providers WHERE tenant_id = ? ORDER BY priority, category, provider_name", tenantId()),
    readiness: req.auth?.role === "Admin" ? providerReadiness({ db, tenantId: tenantId() }) : [],
    flags: all("SELECT flag_name, enabled, targeting_json FROM feature_flags WHERE tenant_id = ? ORDER BY flag_name", tenantId()).map((flag) => ({
      ...flag,
      targeting: parseJson(flag.targeting_json, {})
    })),
    call_logs: all("SELECT * FROM provider_call_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 25", tenantId()),
    runtime: integrationRuntimeStatus()
  };
}

function installFeatureAndIntegrationDefaults(installedTenantId) {
  [
    ["recommendations.rules_ranker", 1, { rollout: "all recruiters", source: "enterprise install default" }],
    ["recommendations.semantic_match", 0, { rollout: "provider setup required", provider: "Azure OpenAI + Azure AI Search" }],
    ["ai.resume_parsing", 0, { rollout: "document AI setup required", provider: "Azure AI Document Intelligence" }],
    ["ai.analytics_copilot", 0, { rollout: "leadership workspace pilot", provider: "Azure OpenAI" }],
    ["ai.communication_assistant", 1, { rollout: "approved templates only", channels: ["email", "sms", "whatsapp"] }],
    ["jobboards.linkedin", 0, { rollout: "commercial contract required" }],
    ["messaging.whatsapp", 0, { rollout: "country consent gate" }],
    ["screening.background_checks", 0, { rollout: "vendor contract required" }],
    ["assessments.provider", 0, { rollout: "provider contract required" }]
  ].forEach(([flag_name, enabled, targeting]) => {
    if (!one("SELECT id FROM feature_flags WHERE tenant_id = ? AND flag_name = ?", installedTenantId, flag_name)) {
      insert(db, "feature_flags", {
        tenant_id: installedTenantId,
        flag_name,
        enabled,
        targeting_json: json(targeting),
        created_at: nowIso()
      });
    }
  });

  [
    ["entra", "Microsoft Entra ID", "Identity", "P0", "Configuration required", null, "IWorkforceIdentityProvider"],
    ["external-id", "Microsoft Entra External ID", "Identity", "P0", "Configuration required", null, "IExternalIdentityProvider"],
    ["graph-calendar", "Microsoft Graph Calendar", "Scheduling", "P0", "Configuration required", null, "ICalendarProvider"],
    ["graph-teams", "Microsoft Graph Teams", "Scheduling", "P0", "Configuration required", null, "IMeetingProvider"],
    ["azure-blob", "Azure Blob Storage", "Documents", "P0", "Configuration required", null, "IDocumentStorageProvider"],
    ["service-bus", "Azure Service Bus", "Queue", "P0", "Configuration required", null, "IMessageBus"],
    ["d365", "Dynamics 365 FO/HR", "ERP", "P1", "Configuration required", null, "IHrisProvider"],
    ["business-central", "Business Central", "ERP", "P1", "Configuration required", null, "IFinanceReferenceProvider"],
    ["document-intelligence", "Azure AI Document Intelligence", "AI", "P1", "Feature gated", "ai.resume_parsing", "IResumeParsingProvider"],
    ["azure-openai", "Azure OpenAI", "AI", "P1", "Feature gated", "recommendations.semantic_match", "IEmbeddingProvider"],
    ["azure-ai-search", "Azure AI Search", "AI", "P1", "Feature gated", "recommendations.semantic_match", "IVectorSearchProvider"],
    ["linkedin", "LinkedIn Job Posting", "Job Board", "P1", "Feature gated", "jobboards.linkedin", "IJobBoardProvider"],
    ["bayt", "Bayt Job Posting", "Job Board", "P1", "Configuration required", null, "IJobBoardProvider"],
    ["assessment-provider", "Assessment Provider", "Assessment", "P1", "Feature gated", "assessments.provider", "IAssessmentProvider"],
    ["background-check", "Background Check Provider", "Screening", "P1", "Feature gated", "screening.background_checks", "IBackgroundCheckProvider"],
    ["docusign", "DocuSign", "E-signature", "P1", "Configuration required", null, "IESignProvider"],
    ["smtp", "SMTP/SendGrid", "Messaging", "P0", "Configuration required", null, "IEmailProvider"],
    ["twilio", "Twilio SMS/WhatsApp", "Messaging", "P1", "Feature gated", "messaging.whatsapp", "ISmsProvider"],
    ["application-insights", "Application Insights", "Observability", "P1", "Configuration required", null, "ITelemetryProvider"]
  ].forEach(([provider_key, provider_name, category, priority, status, feature_flag, adapter_contract]) => {
    if (!one("SELECT id FROM integration_providers WHERE tenant_id = ? AND provider_key = ?", installedTenantId, provider_key)) {
      insert(db, "integration_providers", {
        tenant_id: installedTenantId,
        provider_key,
        provider_name,
        category,
        priority,
        status,
        feature_flag,
        adapter_contract,
        last_checked_at: null
      });
    }
  });

  if (!one("SELECT id FROM model_registry WHERE tenant_id = ? AND model_name = ? AND model_version = ?", installedTenantId, "rules-ranker", "2026.05-rules-v1")) {
    insert(db, "model_registry", {
      tenant_id: installedTenantId,
      model_name: "rules-ranker",
      model_version: "2026.05-rules-v1",
      is_active: 1,
      mode: "deterministic",
      thresholds_json: json({ minimum_score: 55, hard_filter: true, semantic_match_enabled: false }),
      created_at: nowIso()
    });
  }

  if (!one("SELECT id FROM model_registry WHERE tenant_id = ? AND model_name = ? AND model_version = ?", installedTenantId, "ai-enhancement-workbench", "2026.06-proposal-v1")) {
    insert(db, "model_registry", {
      tenant_id: installedTenantId,
      model_name: "ai-enhancement-workbench",
      model_version: "2026.06-proposal-v1",
      is_active: 0,
      mode: "assistive",
      thresholds_json: json({ human_review_required: true, pii_redaction_required: true, automatic_rejection: false }),
      created_at: nowIso()
    });
  }
}

function authMe(req) {
  const session = sessionFromRequest(req);
  if (!session) return { authenticated: false };
  return {
    authenticated: true,
    actor_type: session.actor_type,
    role: session.role,
    tenant_id: session.tenant_id,
    session_id: session.session_id,
    actor: session.actor
  };
}

function normalizeText(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ");
}

try {
  const installedTenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (installedTenant) installFeatureAndIntegrationDefaults(installedTenant.id);
} catch (error) {
  console.warn("AI enhancement defaults skipped:", error.message);
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || "").replace(/\D/g, "");
}

function splitList(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value || "")
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function matchedSkillsFor(required, candidateSkills) {
  const actualText = normalizeText(candidateSkills.join(" "));
  return required.filter((skill) => {
    const normalized = normalizeText(skill).trim();
    return normalized && (actualText.includes(normalized) || normalized.split(/\s+/).some((part) => part.length > 2 && actualText.includes(part)));
  });
}

function overlapScore(required, actual) {
  if (!required.length) return 100;
  const actualText = normalizeText(actual.join(" "));
  const hits = required.filter((skill) => actualText.includes(normalizeText(skill).trim()) || normalizeText(skill).split(/\s+/).some((part) => part.length > 2 && actualText.includes(part)));
  return Math.round((hits.length / required.length) * 100);
}

function semanticTextScore(req, candidate, app) {
  return localVectorMatch({ requisition: req, candidate, application: app }).score;
}

function semanticMatchSnapshot(req, candidate, app) {
  return localVectorMatch({ requisition: req, candidate, application: app });
}

function latestAssessmentScore(applicationId) {
  const row = one("SELECT score FROM assessments WHERE application_id = ? ORDER BY completed_at DESC LIMIT 1", applicationId);
  return row?.score ?? 70;
}

function candidateFeatureSnapshot(candidate, application) {
  const profile = candidate.profile || {};
  return {
    skills: candidate.skills,
    languages: candidate.languages,
    experience_years: profile.experience_years || 0,
    profile_quality: Math.min(100, 45 + candidate.skills.length * 6 + candidate.languages.length * 4 + (candidate.consent_flag ? 10 : 0)),
    resume_freshness_days: Math.max(1, Math.ceil((Date.now() - new Date(application.updated_at).getTime()) / 86400000)),
    notice_period_days: candidate.notice_period_days,
    expected_ctc: candidate.expected_ctc,
    work_auth: candidate.work_auth,
    location: candidate.location
  };
}

function optimizerSettingsFromBody(body = {}) {
  const weights = body.weights || {};
  const numeric = {
    skills_match: Number(weights.skills_match ?? 30),
    experience_fit: Number(weights.experience_fit ?? 20),
    assessment_score: Number(weights.assessment_score ?? 15),
    profile_quality: Number(weights.profile_quality ?? 10),
    semantic_resume_match: Number(weights.semantic_resume_match ?? 10),
    resume_recency: Number(weights.resume_recency ?? 5)
  };
  const total = Object.values(numeric).reduce((sum, value) => sum + Math.max(0, value), 0) || 1;
  return {
    weights_percent: numeric,
    weights: Object.fromEntries(Object.entries(numeric).map(([key, value]) => [key, Math.max(0, value) / total])),
    max_notice_days: Number(body.max_notice_days ?? 60),
    budget_strictness: body.budget_strictness || "standard",
    minimum_shortlist_score: Number(body.minimum_shortlist_score ?? 70)
  };
}

function sigmoid(value) {
  return 1 / (1 + Math.exp(-value));
}

function calibratedRecommendationConfidence({ score, skillsMatch, semanticMatch, profileQuality, assessmentScore, hardFailures = [] }) {
  const evidenceAgreement = (
    Number(skillsMatch || 0) * 0.28
    + Number(semanticMatch || 0) * 0.28
    + Number(profileQuality || 0) * 0.18
    + Number(assessmentScore || 0) * 0.16
    + Number(score || 0) * 0.10
  ) / 100;
  const penalty = Math.min(0.35, hardFailures.length * 0.18);
  const calibrated = sigmoid((evidenceAgreement - 0.52 - penalty) * 5.5);
  return Math.max(35, Math.min(98, Math.round(calibrated * 100)));
}

function applyRankProbabilities(results) {
  if (!results.length) return results;
  const temperature = 12;
  const maxScore = Math.max(...results.map((item) => Number(item.score || 0)));
  const exps = results.map((item) => Math.exp((Number(item.score || 0) - maxScore) / temperature));
  const total = exps.reduce((sum, value) => sum + value, 0) || 1;
  results.forEach((item, index) => {
    const rankProbability = Math.round((exps[index] / total) * 1000) / 10;
    item.rank_probability = rankProbability;
    item.uncertainty = Math.max(2, Math.min(65, Math.round(100 - Number(item.confidence || 50))));
    item.explanation.advanced_scoring = {
      ...(item.explanation.advanced_scoring || {}),
      ensemble: "semantic-vector + weighted-feature-rank-fusion",
      calibration: "sigmoid confidence with softmax rank probability",
      rank_probability: rankProbability,
      confidence: item.confidence,
      uncertainty: item.uncertainty,
      human_review_required: true
    };
  });
  return results;
}

async function rankRequisition(requisitionId, req, optimizerSettings = optimizerSettingsFromBody()) {
  const detail = requisitionDetail(requisitionId, roleFromReq(req));
  if (!detail) return null;
  const activeModel = one("SELECT * FROM model_registry WHERE tenant_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1", tenantId());
  const policy = {
    protected_features_excluded: ["age", "gender", "religion", "nationality", "marital_status", "photo", "name"],
    university_marks_policy: "disabled_until_requisition_approval",
    semantic_match_enabled: true,
    semantic_match_mode: Boolean(one("SELECT enabled FROM feature_flags WHERE tenant_id = ? AND flag_name = ?", tenantId(), "recommendations.semantic_match")?.enabled)
      ? "provider_or_local_vector"
      : "local_vector_fallback"
  };
  const runId = insert(db, "recommendation_runs", {
    tenant_id: tenantId(),
    requisition_id: Number(requisitionId),
    model_name: activeModel?.model_name || "rules-ranker",
    model_version: activeModel?.model_version || "2026.05-rules-v1",
    mode: activeModel?.mode || "deterministic",
    created_by_user_id: req.auth?.user_id || actorId(req),
    created_at: nowIso()
  });
  const existingProfile = one("SELECT id FROM requisition_feature_profiles WHERE tenant_id = ? AND requisition_id = ?", tenantId(), requisitionId);
  if (!existingProfile) {
    insert(db, "requisition_feature_profiles", {
      tenant_id: tenantId(),
      requisition_id: Number(requisitionId),
      policy_json: json(policy),
      created_at: nowIso()
    });
  }
  const results = [];
  for (const application of detail.applications) {
    const features = candidateFeatureSnapshot(application.candidate, application);
    const snapshotVersion = `v1-${application.candidate.id}`;
    if (!one("SELECT id FROM candidate_feature_snapshots WHERE tenant_id = ? AND candidate_id = ? AND version = ?", tenantId(), application.candidate.id, snapshotVersion)) {
      insert(db, "candidate_feature_snapshots", {
        tenant_id: tenantId(),
        candidate_id: application.candidate.id,
        version: snapshotVersion,
        features_json: json(features),
        created_at: nowIso()
      });
    }
    const skillsMatch = overlapScore(detail.required_skills, application.candidate.skills);
    const experienceFit = Math.min(100, Math.round((features.experience_years / (detail.grade === "G9" ? 12 : detail.grade === "G8" ? 9 : 6)) * 100));
    const assessmentScore = latestAssessmentScore(application.id);
    const profileQuality = features.profile_quality;
    const semanticSnapshot = semanticMatchSnapshot(detail, application.candidate, application);
    const semanticMatch = semanticSnapshot.score;
    const recencyScore = Math.max(35, 100 - features.resume_freshness_days * 3);
    const operationalPenalty = application.candidate.expected_ctc && application.candidate.expected_ctc > detail.budget_max ? 12 : 0;
    const hardFailures = [];
    const requiredSkillsText = detail.required_skills.map(normalizeText).join(" ");
    const candidateSkillsText = normalizeText(application.candidate.skills.join(" "));
    if (requiredSkillsText.includes("arabic") && !candidateSkillsText.includes("arabic") && !application.candidate.languages.map((l) => l.toLowerCase()).includes("arabic")) {
      hardFailures.push("Arabic requirement not evidenced");
    }
    if (application.candidate.notice_period_days > optimizerSettings.max_notice_days) hardFailures.push("Notice period exceeds policy");
    const budgetMultiplier = optimizerSettings.budget_strictness === "strict" ? 1.5 : optimizerSettings.budget_strictness === "flexible" ? 0.5 : 1;
    const budgetPenalty = operationalPenalty * budgetMultiplier;
    const raw = optimizerSettings.weights.skills_match * skillsMatch
      + optimizerSettings.weights.experience_fit * experienceFit
      + optimizerSettings.weights.assessment_score * assessmentScore
      + optimizerSettings.weights.profile_quality * profileQuality
      + optimizerSettings.weights.semantic_resume_match * semanticMatch
      + optimizerSettings.weights.resume_recency * recencyScore
      - budgetPenalty;
    const score = hardFailures.length ? Math.min(49, Math.round(raw)) : Math.max(0, Math.min(100, Math.round(raw)));
    const topFactors = [
        { factor: "skills_match", value: skillsMatch, weight: optimizerSettings.weights.skills_match },
        { factor: "experience_fit", value: experienceFit, weight: optimizerSettings.weights.experience_fit },
        { factor: "assessment_score", value: assessmentScore, weight: optimizerSettings.weights.assessment_score },
        { factor: "profile_quality", value: profileQuality, weight: optimizerSettings.weights.profile_quality },
        {
          factor: "semantic_resume_match",
          value: semanticMatch,
          weight: optimizerSettings.weights.semantic_resume_match,
          status: policy.semantic_match_mode,
          vector_score: semanticSnapshot.vector_score,
          lexical_score: semanticSnapshot.lexical_score,
          matched_concepts: semanticSnapshot.matched_concepts,
          missing_concepts: semanticSnapshot.missing_concepts
        },
        { factor: "resume_recency", value: recencyScore, weight: optimizerSettings.weights.resume_recency },
        { factor: "budget_penalty", value: Math.round(budgetPenalty), weight: 0 }
      ];
    const explanation = {
      top_factors: topFactors,
      hard_filters: hardFailures,
      guardrails: policy.protected_features_excluded,
      recruiter_override_allowed: true,
      advanced_scoring: {
        ensemble: "semantic-vector + weighted-feature-rank-fusion",
        semantic_mode: policy.semantic_match_mode,
        protected_feature_policy: "excluded_before_scoring"
      }
    };
    const confidence = calibratedRecommendationConfidence({
      score,
      skillsMatch,
      semanticMatch,
      profileQuality,
      assessmentScore,
      hardFailures
    });
    explanation.advanced_scoring.confidence = confidence;
    explanation.advanced_scoring.uncertainty = Math.max(2, 100 - confidence);
    const aiStarted = Date.now();
    try {
      const ai = await generateMatchExplanation({
        requisition: detail,
        application,
        score,
        factors: topFactors,
        hard_filters: hardFailures,
        guardrails: policy.protected_features_excluded
      });
      explanation.ai = ai.used ? {
        provider: "openai",
        model: ai.model,
        summary: ai.explanation.summary,
        strengths: ai.explanation.strengths || [],
        risks: ai.explanation.risks || [],
        recruiter_next_step: ai.explanation.recruiter_next_step
      } : { provider: "openai", status: ai.reason };
      providerCallLog(req, {
        provider_key: "openai",
        operation: "recommendation.explain",
        status: ai.used ? "completed" : "skipped",
        latency_ms: Date.now() - aiStarted
      });
      recordAiUsage(db, {
        tenantId: tenantId(),
        feature: "recommendation.explanation",
        entityType: "application",
        entityId: application.id,
        model: ai.model || "deterministic-fallback",
        requestId: ai.requestId || null,
        promptVersion: ai.promptVersion || "deterministic-fallback-v1",
        usage: ai.usage || {},
        latencyMs: Date.now() - aiStarted,
        status: ai.used ? "completed" : "fallback",
        errorCode: ai.used ? null : ai.reason,
        metadata: { run_id: runId, requisition_id: Number(requisitionId), score, eligibility_status: hardFailures.length ? "Needs Review" : "Eligible" }
      });
    } catch (error) {
      explanation.ai = { provider: "openai", status: "failed", fallback: true };
      providerCallLog(req, {
        provider_key: "openai",
        operation: "recommendation.explain",
        status: "failed",
        latency_ms: Date.now() - aiStarted,
        error_code: error.code || error.message?.slice(0, 80) || "openai_failed"
      });
      recordAiUsage(db, {
        tenantId: tenantId(),
        feature: "recommendation.explanation",
        entityType: "application",
        entityId: application.id,
        model: "openai",
        promptVersion: "rmm-recommendation-explanation-v1",
        latencyMs: Date.now() - aiStarted,
        status: "failed",
        errorCode: error.code || error.message?.slice(0, 80) || "openai_failed",
        metadata: { run_id: runId, requisition_id: Number(requisitionId) }
      });
    }
    insert(db, "recommendation_scores", {
      run_id: runId,
      application_id: application.id,
      candidate_id: application.candidate.id,
      score,
      eligibility_status: hardFailures.length ? "Needs Review" : "Eligible",
      explanation_json: json(explanation),
      created_at: nowIso()
    });
    results.push({ application, candidate: application.candidate, score, confidence, uncertainty: Math.max(2, 100 - confidence), eligibility_status: hardFailures.length ? "Needs Review" : "Eligible", explanation });
  }
  results.sort((a, b) => b.score - a.score);
  applyRankProbabilities(results);
  audit(req, "RecommendationRun", runId, "ranked", null, { requisition_id: Number(requisitionId), result_count: results.length });
  return {
    run_id: runId,
    model: activeModel ? { name: activeModel.model_name, version: activeModel.model_version, mode: activeModel.mode } : { name: "rules-ranker", version: "2026.05-rules-v1", mode: "deterministic" },
    policy,
    results
  };
}

app.get("/api/health", (_req, res) => {
  const tenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  res.json({
    ok: true,
    service: "acme-rmm-api",
    installation: tenant ? "configured" : "setup_required",
    demo_seed_enabled: process.env.RMM_SEED_DEMO === "true",
    dev_auth_enabled: devAuthEnabled,
    timestamp: nowIso()
  });
});

app.get("/api/ready", (_req, res) => {
  const tenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  const checks = {
    database: true,
    tenant_configured: Boolean(tenant),
    setup_token_configured: Boolean(process.env.RMM_SETUP_TOKEN),
    dev_auth_disabled_for_prod: process.env.NODE_ENV === "production" ? !devAuthEnabled : true
  };
  const ready = checks.database && checks.tenant_configured;
  res.status(ready ? 200 : 503).json({
    ok: ready,
    service: "acme-rmm-api",
    checks,
    timestamp: nowIso()
  });
});

app.get("/api/openapi.yaml", (_req, res) => {
  res.type("text/yaml").send(readFileSync(path.resolve(__dirname, "..", "docs", "api", "openapi.yaml"), "utf8"));
});

app.get("/api/auth/csrf", (_req, res) => {
  const csrfToken = createCsrfToken();
  res.cookie(csrfCookie, csrfToken, csrfCookieOptions());
  res.json({ csrfToken });
});

app.get("/api/setup/status", (_req, res) => {
  const tenant = one("SELECT id, name, region FROM tenants ORDER BY id LIMIT 1");
  res.json({
    configured: Boolean(tenant),
    tenant,
    setup_token_required: !tenant,
    setup_token_configured: Boolean(process.env.RMM_SETUP_TOKEN),
    demo_seed_enabled: process.env.RMM_SEED_DEMO === "true",
    dev_auth_enabled: devAuthEnabled
  });
});

app.post("/api/setup/tenant", (req, res) => {
  if (one("SELECT id FROM tenants ORDER BY id LIMIT 1")) {
    return res.status(409).json({ error: "Tenant is already installed" });
  }
  if (!process.env.RMM_SETUP_TOKEN) {
    return res.status(503).json({ error: "RMM_SETUP_TOKEN must be configured before enterprise setup" });
  }
  const body = z.object({
    setup_token: z.string().min(12),
    tenant_code: z.string().min(2).regex(/^[a-z0-9-]+$/),
    tenant_name: z.string().min(2),
    region: z.string().min(2),
    company_name: z.string().min(2),
    country: z.string().min(2),
    currency: z.string().length(3),
    admin_name: z.string().min(2),
    admin_email: z.string().email()
  }).parse(req.body);
  if (body.setup_token !== process.env.RMM_SETUP_TOKEN) {
    return res.status(401).json({ error: "Invalid setup token" });
  }

  db.exec("BEGIN");
  try {
    const installedTenantId = insert(db, "tenants", {
      code: body.tenant_code,
      name: body.tenant_name,
      region: body.region,
      retention_months: 24,
      created_at: nowIso()
    });
    const companyId = insert(db, "companies", {
      tenant_id: installedTenantId,
      name: body.company_name,
      country: body.country,
      default_currency: body.currency.toUpperCase()
    });
    const adminUserId = insert(db, "users", {
      tenant_id: installedTenantId,
      full_name: body.admin_name,
      email: body.admin_email.toLowerCase(),
      external_subject: `setup|${body.admin_email.toLowerCase()}`,
      status: "active",
      avatar_initials: body.admin_name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()
    });
    const adminRole = one("SELECT id FROM roles WHERE code = ?", "admin");
    insert(db, "user_roles", { user_id: adminUserId, role_id: adminRole.id });
    insert(db, "tenant_users", {
      tenant_id: installedTenantId,
      user_id: adminUserId,
      company_id: companyId,
      country_scope: json([body.country]),
      status: "active",
      created_at: nowIso()
    });
    installFeatureAndIntegrationDefaults(installedTenantId);
    db.exec("COMMIT");

    const issued = issueSession({ req, tenant_id: installedTenantId, actor_type: "staff", user_id: adminUserId, provider: "setup-token", role: "Admin" });
    setAuthCookies(res, issued);
    res.status(201).json({
      configured: true,
      tenant: { id: installedTenantId, code: body.tenant_code, name: body.tenant_name, region: body.region },
      actor_type: "staff",
      role: "Admin",
      actor: userContext(adminUserId)
    });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.get("/api/careers/jobs", (_req, res) => {
  const tenant = one("SELECT id, name, region FROM tenants ORDER BY id LIMIT 1");
  res.json({
    configured: Boolean(tenant),
    tenant,
    jobs: careerJobRows(),
    intake_policy: {
      consent_required: true,
      duplicate_checks: ["email", "phone", "name_date_of_birth"],
      protected_fields_excluded_from_scoring: ["age", "gender", "religion", "marital_status", "photo", "nationality"]
    }
  });
});

app.post("/api/careers/applications", upload.single("resume"), async (req, res) => {
  const tenant = one("SELECT * FROM tenants ORDER BY id LIMIT 1");
  if (!tenant) return res.status(409).json({ error: "Enterprise tenant is not installed" });
  req.tenantId = tenant.id;
  if (!req.file) return res.status(400).json({ error: "Resume file is required" });
  const body = z.object({
    requisition_id: z.coerce.number(),
    posting_id: z.coerce.number().optional(),
    full_name: z.string().min(2).max(160),
    email: z.string().email(),
    phone: z.string().min(6).max(40),
    nationality: z.string().min(2).max(80),
    location: z.string().min(2).max(120),
    work_auth: z.string().min(2).max(120),
    notice_period_days: z.coerce.number().min(0).max(365),
    current_ctc: z.coerce.number().min(0).optional().or(z.literal("")),
    expected_ctc: z.coerce.number().min(0).optional().or(z.literal("")),
    currency: z.string().min(3).max(3).default("AED"),
    skills: z.string().min(2),
    languages: z.string().min(2),
    experience_years: z.coerce.number().min(0).max(60).default(0),
    linkedin_url: z.string().url().optional().or(z.literal("")),
    portfolio_url: z.string().url().optional().or(z.literal("")),
    date_of_birth: z.string().optional().or(z.literal("")),
    cover_note: z.string().max(1600).optional().or(z.literal("")),
    consent: z.enum(["true", "on", "1"])
  }).parse(req.body);
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  const skills = splitList(body.skills);
  const languages = splitList(body.languages);
  const requisition = one(`
    SELECT r.*, jp.id AS posting_id, jp.source_tag, jp.status AS posting_status, jp.channel
    FROM requisitions r
    JOIN job_postings jp ON jp.requisition_id = r.id
    WHERE r.id = ?
      AND jp.channel = 'Career Site'
      AND jp.status = 'Published'
      AND r.tenant_id = ?
    LIMIT 1
  `, body.requisition_id, tenant.id);
  if (!requisition) return res.status(404).json({ error: "Published job was not found" });

  const phoneDuplicate = phone
    ? one("SELECT id, full_name, email_normalized FROM candidates WHERE tenant_id = ? AND phone_normalized = ? AND email_normalized <> ? LIMIT 1", tenant.id, phone, email)
    : null;
  if (phoneDuplicate) {
    return res.status(409).json({
      error: "Possible duplicate candidate requires recruiter review",
      duplicate_policy: "Exact phone match is blocked for manual review",
      candidate_hint: { id: phoneDuplicate.id, full_name: phoneDuplicate.full_name }
    });
  }

  const existingCandidate = one("SELECT * FROM candidates WHERE tenant_id = ? AND email_normalized = ? LIMIT 1", tenant.id, email);
  if (existingCandidate) {
    const existingApplication = one("SELECT id FROM applications WHERE candidate_id = ? AND requisition_id = ? LIMIT 1", existingCandidate.id, requisition.id);
    if (existingApplication) {
      return res.status(409).json({ error: "This candidate has already applied for this requisition", application_id: existingApplication.id });
    }
  }

  const nameDobDuplicate = body.date_of_birth
    ? one("SELECT id FROM candidates WHERE tenant_id = ? AND full_name = ? AND date_of_birth = ? AND email_normalized <> ? LIMIT 1", tenant.id, body.full_name.trim(), body.date_of_birth, email)
    : null;
  const fit = applicationFit(requisition, skills, languages, body.notice_period_days, body.expected_ctc || null);
  const profile = {
    experience_years: Number(body.experience_years || 0),
    linkedin_url: body.linkedin_url || null,
    portfolio_url: body.portfolio_url || null,
    cover_note: body.cover_note || null,
    intake_channel: "Career Site",
    source_tag: requisition.source_tag,
    duplicate_review: Boolean(nameDobDuplicate),
    protected_fields_excluded_from_scoring: true,
    resume_original_name: req.file.originalname
  };
  const storedDocument = await documentStorage.putObject({
    localPath: req.file.path,
    tenantId: tenant.id,
    category: "Resume",
    fileName: req.file.originalname
  });
  const documentBlobId = `${storedDocument.provider}://${storedDocument.storagePath}`;
  const consentExpiry = new Date();
  consentExpiry.setMonth(consentExpiry.getMonth() + Number(tenant.retention_months || 24));

  db.exec("BEGIN");
  try {
    let candidateId = existingCandidate?.id;
    if (existingCandidate) {
      const mergedProfile = { ...parseJson(existingCandidate.profile_json, {}), ...profile };
      update(db, "candidates", {
        phone_normalized: phone || existingCandidate.phone_normalized,
        nationality: body.nationality,
        location: body.location,
        work_auth: body.work_auth,
        notice_period_days: body.notice_period_days,
        current_ctc: body.current_ctc || existingCandidate.current_ctc,
        expected_ctc: body.expected_ctc || existingCandidate.expected_ctc,
        currency: body.currency.toUpperCase(),
        skills_json: json(skills),
        languages_json: json(languages),
        resume_blob_id: documentBlobId,
        consent_flag: 1,
        source: "Career Site",
        source_ref: requisition.source_tag,
        date_of_birth: body.date_of_birth || existingCandidate.date_of_birth,
        profile_json: json(mergedProfile),
        last_activity_at: nowIso()
      }, "id = ?", [existingCandidate.id]);
    } else {
      candidateId = insert(db, "candidates", {
        tenant_id: tenant.id,
        full_name: body.full_name.trim(),
        email_normalized: email,
        phone_normalized: phone,
        nationality: body.nationality,
        location: body.location,
        work_auth: body.work_auth,
        notice_period_days: body.notice_period_days,
        current_ctc: body.current_ctc || null,
        expected_ctc: body.expected_ctc || null,
        currency: body.currency.toUpperCase(),
        skills_json: json(skills),
        languages_json: json(languages),
        resume_blob_id: documentBlobId,
        consent_flag: 1,
        source: "Career Site",
        source_ref: requisition.source_tag,
        date_of_birth: body.date_of_birth || null,
        profile_json: json(profile),
        created_at: nowIso(),
        last_activity_at: nowIso()
      });
    }

    if (!one("SELECT id FROM candidate_identities WHERE tenant_id = ? AND email_normalized = ? LIMIT 1", tenant.id, email)) {
      insert(db, "candidate_identities", {
        tenant_id: tenant.id,
        candidate_id: candidateId,
        provider: "external-id-dev",
        subject: `external|${email}`,
        email_normalized: email,
        status: "active",
        otp_hash: null,
        otp_expires_at: null,
        failed_attempts: 0,
        locked_until: null,
        last_login_at: null,
        consent_required: 0,
        created_at: nowIso()
      });
    }

    const legacyDocumentId = insert(db, "candidate_documents", {
      candidate_id: candidateId,
      category: "Resume",
      blob_id: documentBlobId,
      file_name: req.file.originalname,
      status: "Received",
      created_at: nowIso()
    });
    const documentId = insert(db, "document_metadata", {
      tenant_id: tenant.id,
      candidate_id: candidateId,
      entity_type: "Candidate",
      entity_id: candidateId,
      category: "Resume",
      file_name: req.file.originalname,
      file_type: req.file.mimetype || "application/octet-stream",
      storage_provider: storedDocument.provider,
      storage_path: storedDocument.storagePath,
      checksum: storedDocument.checksum,
      uploaded_by_user_id: null,
      uploaded_by_candidate_id: candidateId,
      retention_policy: `${tenant.retention_months || 24}_months`,
      created_at: nowIso()
    });
    insert(db, "embedding_refresh_jobs", {
      tenant_id: tenant.id,
      entity_type: "Candidate",
      entity_id: candidateId,
      status: "pending",
      attempts: 0,
      last_error: null,
      available_at: nowIso(),
      created_at: nowIso()
    });
    insert(db, "parsed_resume_profiles", {
      tenant_id: tenant.id,
      candidate_id: candidateId,
      document_id: documentId,
      parser_provider: "mock",
      parser_version: "dev-structured-v1",
      confidence: 0.65,
      review_status: "queued",
      parsed_json: json({ source_document_id: legacyDocumentId, queued: true }),
      created_at: nowIso()
    });
    insert(db, "candidate_consents", {
      candidate_id: candidateId,
      consent_type: "Recruitment Processing",
      version: "career-site-v1",
      status: "Granted",
      captured_at: nowIso(),
      expires_at: consentExpiry.toISOString()
    });
    const applicationId = insert(db, "applications", {
      tenant_id: tenant.id,
      candidate_id: candidateId,
      requisition_id: requisition.id,
      stage: "Applied",
      score: fit.score,
      status: "Active",
      knockout_flags_json: json(nameDobDuplicate ? [...fit.knockout_flags, "Name/date-of-birth duplicate requires review"] : fit.knockout_flags),
      matched_skills_json: json(fit.matched_skills),
      missing_skills_json: json(fit.missing_skills),
      source: "Career Site",
      referred_by_user_id: null,
      submitted_at: nowIso(),
      updated_at: nowIso()
    });
    insert(db, "application_events", {
      application_id: applicationId,
      event_type: "application.submitted",
      from_stage: null,
      to_stage: "Applied",
      actor_user_id: null,
      notes: "Candidate submitted through the public career site with consent.",
      created_at: nowIso()
    });
    insert(db, "audit_logs", {
      tenant_id: tenant.id,
      entity: "Application",
      entity_id: applicationId,
      action: "career_site.submitted",
      actor_user_id: null,
      before_json: null,
      after_json: json({
        candidate_id: candidateId,
        requisition_id: requisition.id,
        source: "Career Site",
        source_tag: requisition.source_tag,
        duplicate_review: Boolean(nameDobDuplicate)
      }),
      ip_address: req.ip,
      created_at: nowIso()
    });
    enqueue("application", applicationId, "application.submitted", {
      applicationId,
      candidateId,
      requisitionId: requisition.id,
      source: "Career Site",
      correlation_id: req.correlationId
    });
    db.exec("COMMIT");
    let emailDelivery = { sent: false, skipped: true };
    const emailStarted = Date.now();
    try {
      emailDelivery = await sendEmail({
        to: email,
        subject: `Application received for ${requisition.req_code}`,
        text: `Hi ${body.full_name.trim()},\n\nWe received your application for ${requisition.req_code}. Your application reference is APP-${String(applicationId).padStart(6, "0")}.\n\nACME Recruitment`,
        html: `<p>Hi ${body.full_name.trim()},</p><p>We received your application for <strong>${requisition.req_code}</strong>.</p><p>Application reference: <strong>APP-${String(applicationId).padStart(6, "0")}</strong></p><p>ACME Recruitment</p>`
      });
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation: "application.confirmation",
        status: emailDelivery.sent ? "sent" : "skipped",
        latency_ms: Date.now() - emailStarted
      });
    } catch (error) {
      emailDelivery = { sent: false, error: "email_delivery_failed" };
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation: "application.confirmation",
        status: "failed",
        latency_ms: Date.now() - emailStarted,
        error_code: error.code || error.message?.slice(0, 80) || "smtp_failed"
      });
    }
    res.status(201).json({
      submitted: true,
      application_id: applicationId,
      candidate_id: candidateId,
      application_ref: `APP-${String(applicationId).padStart(6, "0")}`,
      stage: "Applied",
      score: fit.score,
      duplicate_review: Boolean(nameDobDuplicate),
      email_delivery: Boolean(emailDelivery.sent)
    });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.get("/api/auth/me", (req, res) => {
  res.json(authMe(req));
});

app.post("/api/auth/staff/dev-login", (req, res) => {
  if (!devAuthEnabled) {
    return res.status(403).json({ error: "Development login is disabled. Configure Entra ID or use setup bootstrap for first admin." });
  }
  const body = z.object({
    email: z.string().email().default("omar.siddiqui@acme.example")
  }).parse(req.body || {});
  const user = one("SELECT id, tenant_id FROM users WHERE email = ? AND status = 'active'", body.email.toLowerCase());
  if (!user) {
    const installedTenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
    if (!installedTenant) return res.status(409).json({ error: "Install the first tenant before staff login" });
    authEvent(req, {
      tenant_id: installedTenant.id,
      actor_type: "staff",
      event_type: "login.failure",
      auth_result: "disabled_or_unknown_user",
      provider: "entra-dev",
      details: { email: body.email.toLowerCase() }
    });
    return res.status(401).json({ error: "Unknown or disabled staff user" });
  }
  const context = userContext(user.id);
  const issued = issueSession({ req, tenant_id: user.tenant_id, actor_type: "staff", user_id: user.id, provider: "entra-dev", role: context.role });
  setAuthCookies(res, issued);
  res.json({ authenticated: true, actor_type: "staff", role: context.role, actor: context });
});

app.post("/api/auth/staff/setup-bootstrap", (req, res) => {
  if (!process.env.RMM_SETUP_TOKEN) {
    return res.status(503).json({ error: "RMM_SETUP_TOKEN must be configured for setup bootstrap access" });
  }
  const tenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (!tenant) {
    return res.status(409).json({ error: "Install the first tenant before using admin bootstrap login" });
  }
  const body = z.object({
    email: z.string().email(),
    setup_token: z.string().min(6)
  }).parse(req.body);
  const localAdminPassword = process.env.RMM_ADMIN_PASSWORD;
  const credentialMatchesSetupToken = body.setup_token === process.env.RMM_SETUP_TOKEN;
  const credentialMatchesAdminPassword = Boolean(localAdminPassword && body.setup_token === localAdminPassword);
  if (!credentialMatchesSetupToken && !credentialMatchesAdminPassword) {
    return res.status(401).json({ error: "Invalid admin password" });
  }
  const user = one(`
    SELECT u.id, u.tenant_id
    FROM users u
    JOIN tenant_users tu ON tu.user_id = u.id AND tu.status = 'active'
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ? AND LOWER(u.email) = ? AND r.name = 'Admin'
    LIMIT 1
  `, tenant.id, body.email.toLowerCase());
  if (!user) {
    authEvent(req, {
      tenant_id: tenant.id,
      actor_type: "staff",
      event_type: "login.failed",
      auth_result: "failure",
      provider: "setup-bootstrap",
      details: { reason: "unknown_admin_email" }
    });
    return res.status(401).json({ error: "Unknown admin email for setup bootstrap" });
  }
  const context = userContext(user.id);
  const issued = issueSession({ req, tenant_id: user.tenant_id, actor_type: "staff", user_id: user.id, provider: "setup-bootstrap", role: context.role });
  setAuthCookies(res, issued);
  res.json({ authenticated: true, actor_type: "staff", role: context.role, actor: context });
});

app.post("/api/auth/candidate/start", async (req, res) => {
  const body = z.object({ email: z.string().email() }).parse(req.body);
  const identity = one("SELECT * FROM candidate_identities WHERE email_normalized = ? AND status = 'active'", body.email.toLowerCase());
  if (!identity) return res.status(404).json({ error: "Candidate identity not found" });
  req.tenantId = identity.tenant_id;
  if (identity.locked_until && new Date(identity.locked_until) > new Date()) return res.status(423).json({ error: "Identity temporarily locked" });
  const otp = String(crypto.randomInt(100000, 1000000));
  update(db, "candidate_identities", {
    otp_hash: sha256(otp),
    otp_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    failed_attempts: 0
  }, "id = ?", [identity.id]);
  authEvent(req, {
    tenant_id: identity.tenant_id,
    actor_type: "candidate",
    candidate_id: identity.candidate_id,
    event_type: "otp.started",
    auth_result: "challenge_sent",
    provider: "external-id-dev",
    details: { email: body.email.toLowerCase() }
  });
  enqueue("candidate_identity", identity.id, "candidate.otp.requested", {
    candidate_identity_id: identity.id,
    channel: "email",
    provider: "external-id"
  });
  const started = Date.now();
  let delivery = "queued";
  try {
    const emailResult = await sendEmail({
      to: body.email.toLowerCase(),
      subject: "Your ACME RMM sign-in code",
      text: `Your ACME RMM one-time code is ${otp}. It expires in 10 minutes.`,
      html: `<p>Your ACME RMM one-time code is <strong>${otp}</strong>.</p><p>It expires in 10 minutes.</p>`
    });
    delivery = emailResult.sent ? "sent" : "queued";
    providerCallLog(req, {
      provider_key: "smtp-email",
      operation: "candidate.otp",
      status: emailResult.sent ? "sent" : "skipped",
      latency_ms: Date.now() - started
    });
  } catch (error) {
    providerCallLog(req, {
      provider_key: "smtp-email",
      operation: "candidate.otp",
      status: "failed",
      latency_ms: Date.now() - started,
      error_code: error.code || error.message?.slice(0, 80) || "smtp_failed"
    });
    return res.status(502).json({ error: "OTP email could not be sent. Check SMTP settings." });
  }
  res.json({
    challenge: "email_otp",
    expires_in_seconds: 600,
    delivery,
    ...(devAuthEnabled ? { dev_otp: otp } : {})
  });
});

app.post("/api/auth/candidate/verify", (req, res) => {
  const body = z.object({ email: z.string().email(), otp: z.string().min(6).max(6) }).parse(req.body);
  const identity = one("SELECT * FROM candidate_identities WHERE email_normalized = ? AND status = 'active'", body.email.toLowerCase());
  if (!identity) return res.status(404).json({ error: "Candidate identity not found" });
  if (!identity.otp_expires_at || new Date(identity.otp_expires_at) < new Date() || identity.otp_hash !== sha256(body.otp)) {
    const failed = identity.failed_attempts + 1;
    update(db, "candidate_identities", {
      failed_attempts: failed,
      locked_until: failed >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : identity.locked_until
    }, "id = ?", [identity.id]);
    authEvent(req, {
      tenant_id: identity.tenant_id,
      actor_type: "candidate",
      candidate_id: identity.candidate_id,
      event_type: "login.failure",
      auth_result: "invalid_otp",
      provider: "external-id-dev",
      details: { failed_attempts: failed }
    });
    return res.status(401).json({ error: "Invalid or expired OTP" });
  }
  update(db, "candidate_identities", {
    otp_hash: null,
    otp_expires_at: null,
    failed_attempts: 0,
    locked_until: null,
    last_login_at: nowIso()
  }, "id = ?", [identity.id]);
  const issued = issueSession({ req, tenant_id: identity.tenant_id, actor_type: "candidate", candidate_id: identity.candidate_id, provider: "external-id-dev", role: "Candidate" });
  setAuthCookies(res, issued);
  res.json({ authenticated: true, actor_type: "candidate", role: "Candidate", actor: candidateContext(identity.candidate_id) });
});

app.post("/api/auth/refresh", (req, res) => {
  const refreshToken = parseCookies(req)[refreshCookie];
  if (!refreshToken) return res.status(401).json({ error: "Refresh token required" });
  const current = one(`
    SELECT rt.*, us.tenant_id, us.actor_type, us.user_id, us.candidate_id
    FROM refresh_tokens rt
    JOIN user_sessions us ON us.id = rt.session_id
    WHERE rt.token_hash = ?
  `, sha256(refreshToken));
  if (!current || current.expires_at < nowIso() || current.status !== "active") {
    if (current?.token_family) {
      db.prepare("UPDATE refresh_tokens SET status = 'revoked', revoked_at = ? WHERE token_family = ?").run(nowIso(), current.token_family);
      insert(db, "token_revocations", {
        tenant_id: current.tenant_id,
        actor_type: current.actor_type,
        user_id: current.user_id,
        candidate_id: current.candidate_id,
        token_family: current.token_family,
        reason: "refresh_replay_or_invalid",
        created_at: nowIso()
      });
    }
    return res.status(401).json({ error: "Refresh token invalid or replayed" });
  }
  const newSessionToken = token();
  const newRefreshToken = token();
  update(db, "user_sessions", {
    session_token_hash: sha256(newSessionToken),
    last_seen_at: nowIso(),
    expires_at: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString()
  }, "id = ?", [current.session_id]);
  update(db, "refresh_tokens", {
    status: "rotated",
    rotated_at: nowIso(),
    replaced_by_hash: sha256(newRefreshToken)
  }, "id = ?", [current.id]);
  insert(db, "refresh_tokens", {
    session_id: current.session_id,
    token_hash: sha256(newRefreshToken),
    token_family: current.token_family,
    status: "active",
    issued_at: nowIso(),
    expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    rotated_at: null,
    revoked_at: null,
    replaced_by_hash: null
  });
  setAuthCookies(res, { sessionToken: newSessionToken, refreshToken: newRefreshToken });
  res.json({ refreshed: true });
});

app.post("/api/auth/logout", (req, res) => {
  const session = sessionFromRequest(req);
  if (session) {
    update(db, "user_sessions", { status: "revoked", revoked_at: nowIso() }, "id = ?", [session.session_id]);
    authEvent(req, {
      tenant_id: session.tenant_id,
      actor_type: session.actor_type,
      user_id: session.user_id,
      candidate_id: session.candidate_id,
      session_id: session.session_id,
      event_type: "logout",
      auth_result: "success",
      provider: "session"
    });
  }
  clearAuthCookies(res);
  res.json({ logged_out: true });
});

app.use(requireAuth);
app.use(requireTenantContext);
app.use(csrfProtectionMiddleware);
app.use(idempotencyMiddleware);
const boundInsert = (table, values) => insert(db, table, values);
const boundUpdate = (table, values, where, params) => update(db, table, values, where, params);
const taskService = createTaskService({
  all,
  one,
  insert: boundInsert,
  update: boundUpdate,
  json,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue
});
const calendarService = createCalendarService({
  all,
  one,
  insert: boundInsert,
  update: boundUpdate,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue
});
const meetingService = createMeetingService({
  all,
  one,
  insert: boundInsert,
  update: boundUpdate,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue
});
const plannerTimelineService = createPlannerTimelineService({
  all,
  one,
  tenantId,
  taskService,
  calendarService,
  meetingService
});
app.use("/api", createWorkspaceRouter({
  all,
  one,
  insert: (table, values) => insert(db, table, values),
  update: (table, values, where, params) => update(db, table, values, where, params),
  nowIso,
  tenantId,
  actorId,
  requireStaff,
  roleFromReq,
  candidateRows,
  requisitionRows,
  requisitionDto,
  requisitionDetail,
  pipelineRows,
  interviewRows,
  offerRows,
  agencyRows,
  talentPoolRows,
  jobPostingRows,
  integrationRows,
  preboardingRows,
  reports
}));
app.use("/api", createRequisitionsRouter({
  db,
  all,
  one,
  insert,
  json,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue,
  requireStaff,
  requireRole,
  roleFromReq,
  requisitionRows,
  requisitionDto,
  requisitionDetail,
  rankRequisition,
  optimizerSettingsFromBody
}));
app.use("/api", createInterviewPriorityRouter({
  all,
  one,
  insert: (table, values) => insert(db, table, values),
  update: (table, values, whereSql, whereParams) => update(db, table, values, whereSql, whereParams),
  json,
  nowIso,
  tenantId,
  actorId,
  requireStaff,
  requireRole,
  audit,
  enqueue,
  recordAiUsage: (payload) => recordAiUsage(db, payload)
}));
app.use("/api", createAiRouter({
  requireStaff,
  requireRole,
  tenantId,
  roleFromReq,
  requisitionRows,
  requisitionDto,
  candidateRows,
  reports,
  aiInsights,
  pipelineRows,
  interviewRows,
  offerRows,
  preboardingRows,
  agencyRows,
  talentPoolRows,
  jobPostingRows,
  adminSettingsRows,
  integrationRows,
  auditRows,
  auditSummary,
  metrics,
  recordAiUsage: (payload) => recordAiUsage(db, payload),
  audit
}));
app.use("/api", createTasksRouter({
  requireStaff,
  roleFromReq,
  taskService
}));
app.use("/api", createCalendarRouter({
  requireStaff,
  roleFromReq,
  calendarService
}));
app.use("/api", createMeetingsRouter({
  requireStaff,
  roleFromReq,
  meetingService
}));
app.use("/api", createPlannerRouter({
  requireStaff,
  roleFromReq,
  plannerTimelineService
}));
app.use("/api/recruitment-services", createRecruitmentServicesRouter({
  requireStaff,
  requireRole,
  apiSuccess,
  apiError,
  all,
  one,
  insert: (table, values) => insert(db, table, values),
  update: (table, values, where, params) => update(db, table, values, where, params),
  json,
  parseJson,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue
}));
app.use("/api", createCandidatesRouter({
  all,
  audit,
  candidateRows,
  roleFromReq,
  tenantId,
  requireStaff,
  requireRole,
  normalizeText,
  candidateDto
}));
app.use("/api", createIntegrationsRouter({
  all,
  parseJson,
  tenantId,
  requireStaff,
  requireAdmin,
  integrationRuntimeStatus,
  providerReadiness: ({ tenantId: scopedTenantId }) => providerReadiness({ db, tenantId: scopedTenantId }),
  testNeonConnection,
  testTwilioConnection: () => createTwilioNotificationProvider().testConnection(),
  providerCallLog,
  nowIso
}));
app.use("/api", createReportsRouter({ requireStaff, reports }));
app.use("/api", createPipelineRouter({ requireStaff, requireRole, pipelineRows, roleFromReq, STAGES }));
app.use("/api", createInterviewsRouter({ requireStaff, interviewRows, roleFromReq }));
app.use("/api", createOffersRouter({ requireStaff, offerRows, roleFromReq }));
app.use("/api", createPreboardingRouter({ requireStaff, preboardingRows, roleFromReq }));
app.use("/api", createAgenciesRouter({
  all,
  one,
  insert: (table, values) => insert(db, table, values),
  update: (table, values, where, params) => update(db, table, values, where, params),
  json,
  nowIso,
  tenantId,
  actorId,
  requireStaff,
  requireRole,
  agencyRows,
  audit,
  enqueue
}));
app.use("/api", createApplicationsRouter({
  STAGES,
  all,
  one,
  insert: (table, values) => insert(db, table, values),
  update: (table, values, where, params) => update(db, table, values, where, params),
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue,
  requireStaff,
  requisitionDetail,
  roleFromReq,
  incrementFilledOpenings: (requisitionId) => db.prepare("UPDATE requisitions SET filled_openings = filled_openings + 1 WHERE id = ?").run(requisitionId),
  decrementFilledOpenings: (requisitionId) => db.prepare("UPDATE requisitions SET filled_openings = MAX(0, filled_openings - 1) WHERE id = ?").run(requisitionId)
}));

app.get("/api/bootstrap", requireStaff, (req, res) => {
  const role = roleFromReq(req);
  const isAdmin = role === "Admin";
  const tenant = one("SELECT * FROM tenants WHERE id = ?", tenantId(req));
  res.json({
    tenant,
    current_role: role,
    metrics: metrics(),
    requisitions: requisitionRows().map(requisitionDto),
    recentRequisitions: recentRequisitionRows(8),
    pendingApprovalRequisitions: pendingApprovalRequisitionSummary(),
    plannerSummary: plannerTimelineService.summary(req),
    reports: reports(),
    aiInsights: aiInsights(),
    audit: isAdmin ? all(`
      SELECT al.*, u.full_name AS actor_name
      FROM audit_logs al
      LEFT JOIN users u ON u.id = al.actor_user_id
      WHERE al.tenant_id = ?
      ORDER BY al.created_at DESC
      LIMIT 20
    `, tenantId(req)) : [],
    masterData: isAdmin ? masterData() : {
      roles: all("SELECT name FROM roles ORDER BY name").map((roleRow) => roleRow.name),
      admin_only: true
    },
    auth: authMe(req),
    integrationHealth: Object.fromEntries(all("SELECT provider_key, status FROM integration_providers WHERE tenant_id = ? ORDER BY priority, provider_key", tenant.id).map((provider) => [provider.provider_key, provider.status])),
    recommendations: {
      active_model: one("SELECT model_name, model_version, mode FROM model_registry WHERE tenant_id = ? AND is_active = 1", tenant.id),
      rules_enabled: Boolean(one("SELECT enabled FROM feature_flags WHERE tenant_id = ? AND flag_name = ?", tenant.id, "recommendations.rules_ranker")?.enabled)
    }
  });
});

app.get("/api/dashboard/recent-requisitions", requireStaff, (req, res) => {
  res.json({
    recentRequisitions: recentRequisitionRows(req.query.limit),
    pendingApprovalRequisitions: pendingApprovalRequisitionSummary()
  });
});

app.get("/api/audit", requireStaff, (req, res) => {
  const { entity, action, search, from, to } = req.query;
  res.json(apiSuccess(req, {
    audit: auditRows(req, {
      limit: req.query.limit,
      entity: entity || undefined,
      action: action || undefined,
      search: search || undefined,
      from: from || undefined,
      to: to || undefined
    }),
    summary: auditSummary(req)
  }));
});

app.get("/api/audit/summary", requireStaff, (req, res) => {
  res.json(apiSuccess(req, auditSummary(req)));
});

app.get("/api/audit/export", requireStaff, (req, res) => {
  const exportRows = auditRows(req, {
    limit: req.query.limit || 500,
    entity: req.query.entity || undefined,
    action: req.query.action || undefined,
    search: req.query.search || undefined,
    from: req.query.from || undefined,
    to: req.query.to || undefined
  });
  res.setHeader("Content-Disposition", `attachment; filename="rmm-audit-export-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(apiSuccess(req, {
    exported_at: nowIso(),
    row_count: exportRows.length,
    audit: exportRows
  }));
});

app.get("/api/audit/:id", requireStaff, (req, res) => {
  const row = all(`
    SELECT al.*, u.full_name AS actor_name, u.email AS actor_email
    FROM audit_logs al
    LEFT JOIN users u ON u.id = al.actor_user_id
    WHERE al.tenant_id = ? AND al.id = ?
  `, tenantId(req), req.params.id)[0];
  if (!row) return res.status(404).json(apiError(req, "AUDIT_RECORD_NOT_FOUND", "Audit record not found"));
  res.json(apiSuccess(req, auditRowDto(row)));
});

app.get("/api/candidate/me", requireCandidate, (req, res) => {
  const candidate = one("SELECT * FROM candidates WHERE id = ? AND tenant_id = ?", req.auth.candidate_id, tenantId());
  if (!candidate) return res.status(404).json(apiError(req, "CANDIDATE_NOT_FOUND", "Candidate profile not found"));
  const applications = all(`
    SELECT a.id, a.stage, a.score, a.status, a.source, a.submitted_at, a.updated_at,
           r.req_code, p.title AS requisition_title, p.grade, d.name AS department,
           l.city, l.country
    FROM applications a
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    WHERE a.candidate_id = ? AND a.tenant_id = ?
    ORDER BY a.updated_at DESC
  `, candidate.id, tenantId());
  const interviews = all(`
    SELECT i.id, i.application_id, i.type, i.scheduled_start, i.scheduled_end,
           i.mode, i.location, i.timezone, i.outcome, i.meeting_link,
           r.req_code, p.title AS requisition_title
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE a.candidate_id = ? AND a.tenant_id = ?
    ORDER BY i.scheduled_start
  `, candidate.id, tenantId());
  const offers = all(`
    SELECT o.id, o.application_id, o.grade, o.base_amount, o.variable_pay,
           o.currency, o.status, o.expiry_date, r.req_code, p.title AS requisition_title
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE a.candidate_id = ? AND a.tenant_id = ?
    ORDER BY o.created_at DESC
  `, candidate.id, tenantId());
  const documents = all(`
    SELECT id, category, file_name, status, created_at
    FROM candidate_documents
    WHERE candidate_id = ?
    ORDER BY created_at DESC
  `, candidate.id);
  audit(req, "Candidate", candidate.id, "self_profile.accessed", null, { sections: ["profile", "applications", "interviews", "offers", "documents"] });
  res.json(apiSuccess(req, {
    profile: candidateDto(candidate, "Candidate"),
    applications,
    interviews,
    offers,
    documents
  }));
});

app.get("/api/requisitions", requireStaff, (_req, res) => {
  res.json(requisitionRows().map(requisitionDto));
});

app.get("/api/job-postings", requireStaff, (_req, res) => {
  res.json({
    postings: jobPostingRows(),
    channels: ["Career Site", "Internal Jobs", "LinkedIn", "Bayt", "Agencies"],
    publishing_policy: {
      requires_approved_requisition: true,
      locale_review_required: true,
      webhook_outbox: "job.posting.requested"
    }
  });
});

app.post("/api/job-postings/:id/publish", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const posting = one(`
    SELECT jp.*, r.status AS requisition_status, r.id AS requisition_id
    FROM job_postings jp
    JOIN requisitions r ON r.id = jp.requisition_id
    WHERE jp.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId());
  if (!posting) return res.status(404).json({ error: "Job posting not found" });
  const before = { ...posting };
  const postedAt = nowIso();
  const url = posting.url || `/#careers/${posting.id}`;
  update(db, "job_postings", {
    status: "Published",
    url,
    posted_at: postedAt
  }, "id = ?", [posting.id]);
  if (posting.requisition_status === "Pending Approval") {
    update(db, "requisitions", { status: "Open", updated_at: postedAt }, "id = ?", [posting.requisition_id]);
  }
  audit(req, "JobPosting", posting.id, "published", before, { status: "Published", url });
  enqueue("job_posting", posting.id, "job.posting.published", {
    postingId: posting.id,
    requisitionId: posting.requisition_id,
    channel: posting.channel,
    url
  });
  res.json({
    postings: jobPostingRows(),
    channels: ["Career Site", "Internal Jobs", "LinkedIn", "Bayt", "Agencies"],
    publishing_policy: {
      requires_approved_requisition: true,
      locale_review_required: true,
      webhook_outbox: "job.posting.requested"
    }
  });
});

app.post("/api/job-postings/:id/withdraw", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const posting = one(`
    SELECT jp.*, r.id AS requisition_id
    FROM job_postings jp
    JOIN requisitions r ON r.id = jp.requisition_id
    WHERE jp.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId());
  if (!posting) return res.status(404).json({ error: "Job posting not found" });
  const before = { ...posting };
  update(db, "job_postings", { status: "Draft", posted_at: null }, "id = ?", [posting.id]);
  audit(req, "JobPosting", posting.id, "withdrawn", before, { status: "Draft" });
  enqueue("job_posting", posting.id, "job.posting.withdrawn", {
    postingId: posting.id,
    requisitionId: posting.requisition_id,
    channel: posting.channel
  });
  res.json({
    postings: jobPostingRows(),
    channels: ["Career Site", "Internal Jobs", "LinkedIn", "Bayt", "Agencies"],
    publishing_policy: {
      requires_approved_requisition: true,
      locale_review_required: true,
      webhook_outbox: "job.posting.requested"
    }
  });
});

app.post("/api/job-postings/:id/sync", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const posting = one(`
    SELECT jp.*, r.id AS requisition_id
    FROM job_postings jp
    JOIN requisitions r ON r.id = jp.requisition_id
    WHERE jp.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId());
  if (!posting) return res.status(404).json({ error: "Job posting not found" });
  audit(req, "JobPosting", posting.id, "provider_sync_requested", posting, { status: posting.status });
  enqueue("job_posting", posting.id, "job.posting.sync.requested", {
    postingId: posting.id,
    requisitionId: posting.requisition_id,
    channel: posting.channel,
    status: posting.status
  });
  const checkedAt = nowIso();
  res.json({
    postings: jobPostingRows(),
    channels: ["Career Site", "Internal Jobs", "LinkedIn", "Bayt", "Agencies"],
    publishing_policy: {
      requires_approved_requisition: true,
      locale_review_required: true,
      webhook_outbox: "job.posting.requested"
    },
    last_action: {
      posting_id: posting.id,
      action: "sync_requested",
      provider_mode: "local outbox / provider adapter",
      checked_at: checkedAt,
      channel: posting.channel,
      status: posting.status,
      summary: `Queued provider status refresh for ${posting.channel}. The backend audit log and outbox now contain job.posting.sync.requested.`
    }
  });
});

app.post("/api/interviews/:id/outcome", requireStaff, (req, res) => {
  const body = z.object({
    outcome: z.enum(["Scheduled", "Feedback due", "Passed", "Rejected", "No Show"]),
    score: z.coerce.number().min(0).max(100).optional()
  }).parse(req.body);
  const interview = one(`
    SELECT i.*, a.requisition_id
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    WHERE i.id = ? AND a.tenant_id = ?
  `, req.params.id, tenantId());
  if (!interview) return res.status(404).json({ error: "Interview not found" });
  const before = { ...interview };
  update(db, "interviews", { outcome: body.outcome }, "id = ?", [interview.id]);
  if (body.score !== undefined) {
    const existing = one("SELECT id FROM scorecards WHERE interview_id = ? AND submitted_by_user_id = ?", interview.id, actorId(req));
    if (existing) {
      update(db, "scorecards", {
        overall: body.score,
        comments: `Outcome updated to ${body.outcome}.`,
        submitted_at: nowIso()
      }, "id = ?", [existing.id]);
    } else {
      insert(db, "scorecards", {
        interview_id: interview.id,
        submitted_by_user_id: actorId(req),
        criteria_json: json({ communication: body.score, technical: body.score, role_fit: body.score }),
        overall: body.score,
        comments: `Outcome updated to ${body.outcome}.`,
        submitted_at: nowIso()
      });
    }
  }
  audit(req, "Interview", interview.id, "outcome.updated", before, body);
  enqueue("interview", interview.id, "interview.outcome.updated", { interviewId: interview.id, outcome: body.outcome });
  res.json({
    interviews: interviewRows(roleFromReq(req)),
    scheduling_policy: {
      provider: "Microsoft Graph",
      meeting_mode: "Teams",
      feedback_due_hours: 24
    }
  });
});

app.post("/api/agencies/:id/sla-follow-up", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const agency = one("SELECT * FROM agencies WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
  if (!agency) return res.status(404).json({ error: "Agency not found" });
  const contacts = parseJson(agency.contacts_json, []);
  const primaryContact = contacts[0] || {};
  const followUp = {
    agency_id: agency.id,
    agency_name: agency.name,
    contact: primaryContact.email || primaryContact.phone || "No contact configured",
    channel: primaryContact.email ? "email" : primaryContact.phone ? "phone" : "manual",
    subject: `SLA follow-up: ${agency.name}`,
    message: `Please share qualified candidate submissions or a status update within the agreed ${agency.sla_hours}-hour SLA so HR can protect open requisition timelines.`,
    requested_at: nowIso()
  };
  audit(req, "Agency", agency.id, "sla_follow_up_requested", agency, { requested_at: nowIso() });
  enqueue("agency", agency.id, "agency.sla.follow_up.requested", {
    agencyId: agency.id,
    agencyName: agency.name,
    contacts,
    sla_hours: agency.sla_hours,
    follow_up: followUp
  });
  res.json({
    agencies: agencyRows(),
    vendor_policy: {
      sla_metric: "submit qualified candidate within configured hours",
      invoice_guardrail: "fee and guarantee tracked against hired candidate",
      portal_access: "agency role only"
    },
    last_action: { agency_id: agency.id, action: "sla_follow_up_requested", follow_up: followUp }
  });
});

app.get("/api/talent-pools", requireStaff, (_req, res) => {
  res.json({
    ...talentPoolRows(),
    campaign_policy: {
      consent_required: true,
      unsubscribe_respected: true,
      protected_attributes_excluded: true
    }
  });
});

app.post("/api/talent-pools/generate", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const body = z.object({
    skill: z.string().min(2).max(80).optional()
  }).parse(req.body || {});
  const skills = body.skill ? [{ skill: body.skill, count: 0 }] : talentPoolRows().suggested_segments;
  const selected = skills[0];
  if (!selected?.skill) return res.status(409).json({ error: "No skill segment is available to generate a pool" });
  const poolName = `${selected.skill} Talent Pool`;
  let pool = one("SELECT * FROM talent_pools WHERE tenant_id = ? AND name = ?", tenantId(), poolName);
  if (!pool) {
    const poolId = insert(db, "talent_pools", {
      tenant_id: tenantId(),
      name: poolName,
      description: `AI-generated warm talent segment for ${selected.skill} capability.`,
      tags_json: json([selected.skill, "AI generated", "Recruitment CRM"]),
      status: "Active",
      created_at: nowIso(),
      updated_at: nowIso()
    });
    pool = one("SELECT * FROM talent_pools WHERE id = ?", poolId);
  }
  const candidates = all("SELECT id, skills_json FROM candidates WHERE tenant_id = ?", tenantId())
    .filter((candidate) => parseJson(candidate.skills_json, []).some((skill) => normalizeText(skill).includes(normalizeText(selected.skill))));
  candidates.forEach((candidate) => {
    if (!one("SELECT id FROM talent_pool_members WHERE pool_id = ? AND candidate_id = ?", pool.id, candidate.id)) {
      insert(db, "talent_pool_members", {
        pool_id: pool.id,
        candidate_id: candidate.id,
        status: "Active",
        added_at: nowIso()
      });
    }
  });
  update(db, "talent_pools", { updated_at: nowIso() }, "id = ?", [pool.id]);
  audit(req, "TalentPool", pool.id, "generated_from_skill_segment", null, { skill: selected.skill, members_added: candidates.length });
  enqueue("talent_pool", pool.id, "talent_pool.generated", { poolId: pool.id, skill: selected.skill, members: candidates.length });
  res.status(201).json({
    ...talentPoolRows(),
    campaign_policy: {
      consent_required: true,
      unsubscribe_respected: true,
      protected_attributes_excluded: true
    },
    last_action: { pool_id: pool.id, skill: selected.skill, members: candidates.length }
  });
});

app.get("/api/admin/master-data", requireStaff, requireAdmin, (_req, res) => {
  res.json(adminSettingsRows());
});

app.get("/api/admin/ai/readiness", requireStaff, requireAdmin, (_req, res) => {
  const runtime = integrationRuntimeStatus().openai;
  const latest = one("SELECT * FROM ai_request_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1", tenantId());
  res.json({
    configured: runtime.configured,
    enabled: Boolean(process.env.OPENAI_ENABLED === "true" || runtime.configured),
    model: runtime.model,
    features: {
      recommendation_explanation: true,
      deterministic_fallback: true,
      raw_prompt_storage: false,
      pii_redaction: true,
      human_review_required: true
    },
    last_request: latest ? {
      feature: latest.feature,
      model: latest.model,
      status: latest.status,
      created_at: latest.created_at
    } : null
  });
});

app.get("/api/admin/ai/usage", requireStaff, requireAdmin, (_req, res) => {
  const rows = all(`
    SELECT feature, model, status, COUNT(*) AS requests, SUM(total_tokens) AS total_tokens, MAX(created_at) AS last_used_at
    FROM ai_request_logs
    WHERE tenant_id = ?
    GROUP BY feature, model, status
    ORDER BY last_used_at DESC
  `, tenantId());
  res.json({ usage: rows });
});

app.get("/api/admin/ai/cost-summary", requireStaff, requireAdmin, (_req, res) => {
  const row = one(`
    SELECT COUNT(*) AS requests, SUM(total_tokens) AS total_tokens, SUM(estimated_cost) AS estimated_cost
    FROM ai_request_logs
    WHERE tenant_id = ?
  `, tenantId());
  res.json({
    requests: row?.requests || 0,
    total_tokens: row?.total_tokens || 0,
    estimated_cost: row?.estimated_cost || 0,
    currency: "USD",
    note: "Cost is estimated only when pricing is configured; current local default is zero."
  });
});

app.get("/api/ai-insights", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (_req, res) => {
  res.json(aiInsights());
});

app.post("/api/ai-insights/semantic-search", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const body = z.object({
    query: z.string().min(2).max(300),
    limit: z.number().int().min(1).max(25).optional().default(8)
  }).parse(req.body);
  const results = filteredSemanticCandidateSearch({ query: body.query, role: roleFromReq(req), limit: body.limit });
  providerCallLog(req, {
    provider_key: "local-vector",
    operation: "semantic-search.local-vector",
    status: "completed",
    latency_ms: 0
  });
  audit(req, "AIWorkbench", 0, "semantic_search", null, { query: body.query, result_count: results.length });
  res.json({
    query: body.query,
    mode: aiEnhancementReadiness().semantic_search.status,
    results
  });
});

app.post("/api/staff/ai/candidate-search", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const body = z.object({
    query: z.string().min(2).max(300),
    skills: z.union([z.string(), z.array(z.string())]).optional().default([]),
    location: z.string().max(120).optional().default(""),
    work_authorization: z.string().max(120).optional().default(""),
    max_notice_days: z.number().int().min(0).max(365).nullable().optional().default(null),
    limit: z.number().int().min(1).max(25).optional().default(10)
  }).parse(req.body);
  const results = filteredSemanticCandidateSearch({
    query: body.query,
    role: roleFromReq(req),
    skills: body.skills,
    location: body.location,
    work_authorization: body.work_authorization,
    max_notice_days: body.max_notice_days,
    limit: body.limit
  }).map(({ candidate, score, similarity, matched_terms, missing_terms, reason, provider }) => ({
    candidate_id: candidate.id,
    display_name: candidate.full_name,
    source: candidate.source,
    location: candidate.location,
    work_auth: candidate.work_auth,
    similarity_score: score,
    similarity,
    matched_terms,
    missing_terms,
    reason,
    provider,
    applications: (candidate.applications || []).slice(0, 3).map((application) => ({
      id: application.id,
      requisition_id: application.requisition_id,
      requisition_title: application.requisition_title,
      stage: application.stage,
      score: application.score
    }))
  }));
  providerCallLog(req, {
    provider_key: "local-vector",
    operation: "staff-candidate-search.local-vector",
    status: "completed",
    latency_ms: 0
  });
  audit(req, "AIWorkbench", 0, "staff_candidate_search", null, { query: body.query, result_count: results.length });
  res.json({
    query: body.query,
    mode: "local-vector",
    configured_for_openai_upgrade: integrationRuntimeStatus().openai.configured,
    results
  });
});

app.post("/api/ai-insights/resume-parsing/queue", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const documents = all(`
    SELECT cd.id, cd.candidate_id, cd.file_name, cd.status, c.full_name AS candidate_name
    FROM candidate_documents cd
    JOIN candidates c ON c.id = cd.candidate_id
    WHERE c.tenant_id = ? AND cd.status NOT IN ('Parsed', 'Verified')
    ORDER BY cd.created_at ASC
    LIMIT 25
  `, tenantId());
  const reviewDocuments = documents.length ? documents : all(`
    SELECT cd.id, cd.candidate_id, cd.file_name, cd.status, c.full_name AS candidate_name
    FROM candidate_documents cd
    JOIN candidates c ON c.id = cd.candidate_id
    WHERE c.tenant_id = ?
    ORDER BY cd.created_at DESC
    LIMIT 10
  `, tenantId());
  documents.forEach((document) => {
    enqueue("candidate_document", document.id, "resume.parsing.requested", {
      document_id: document.id,
      candidate_id: document.candidate_id,
      file_name: document.file_name
    });
  });
  providerCallLog(req, {
    provider_key: "document-intelligence",
    operation: "resume-parsing.queue",
    status: documents.length ? "queued" : "no_work",
    latency_ms: 0
  });
  audit(req, "AIWorkbench", 0, "resume_parsing_queued", null, { queued: documents.length });
  res.status(202).json({
    queued: documents.length,
    queue_mode: documents.length ? "queued" : "review",
    provider_status: aiEnhancementReadiness().resume_parsing.status,
    documents: reviewDocuments.map((document) => ({
      id: document.id,
      candidate_id: document.candidate_id,
      candidate_name: document.candidate_name,
      file_name: document.file_name,
      status: document.status
    }))
  });
});

function splitSkillInput(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value || "").split(",").map((item) => item.trim()).filter(Boolean);
}

function normalizeJdOptimization({ title, skills, preferredSkills = [], summary, ai }) {
  const mustHave = splitSkillInput(skills);
  const preferred = splitSkillInput(preferredSkills);
  const result = ai?.result || {};
  const optimizedTitle = result.optimized_title || result.optimizedTitle || title.trim();
  const optimizedSummary = result.optimized_summary || result.english_summary || result.summary || `${summary.trim()}\n\nKey requirements: ${mustHave.join(", ") || "Role-specific skills to be finalized by HR."}`;
  const biasRisks = result.bias_risks || result.potentially_biased_terms || [];
  return {
    provider_mode: ai?.used ? "OpenAI" : "Local AI",
    model: ai?.model || null,
    prompt_version: "rmm-jd-optimizer-v1",
    generated_at: nowIso(),
    original: {
      title: title.trim(),
      summary: summary.trim(),
      must_have_skills: mustHave,
      preferred_skills: preferred
    },
    optimized: {
      title: optimizedTitle,
      summary: optimizedSummary,
      must_have_skills: result.must_have_skills || result.required_skills || mustHave,
      preferred_skills: result.preferred_skills || preferred,
      clarity_issues: result.clarity_issues || ["Use measurable responsibilities and remove vague ownership language."],
      bias_risks: biasRisks.length ? biasRisks : ["No high-risk wording detected by local rules."],
      missing_information: result.missing_information || ["Confirm reporting line, travel expectations, and compensation disclosure policy before publishing."],
      formatting_recommendations: result.board_format_notes || result.job_board_formatting_recommendations || ["Separate must-have and preferred skills.", "Use concise bullets for responsibilities.", "Add work mode and location near the top of the posting."],
      localization_note: result.localization_note || result.arabic_summary || "Arabic-readiness requires approved translation review before publishing."
    },
    human_review_required: true
  };
}

async function optimizeJobDescription(req, { title, skills, preferredSkills = [], summary }) {
  const bannedTerms = ["rockstar", "ninja", "young", "male", "female", "native only"];
  const foundRiskTerms = bannedTerms.filter((term) => normalizeText(summary).includes(normalizeText(term)));
  const fallback = {
    optimized_title: title.trim(),
    optimized_summary: `${summary.trim()}\n\nResponsibilities should be written as measurable outcomes. Required skills: ${splitSkillInput(skills).join(", ") || "Role-specific skills to be finalized by HR."}`,
    must_have_skills: splitSkillInput(skills),
    preferred_skills: splitSkillInput(preferredSkills),
    clarity_issues: ["Clarify ownership, success measures, and reporting cadence."],
    bias_risks: foundRiskTerms.map((term) => `Review potentially biased term: ${term}`),
    missing_information: ["Confirm salary disclosure policy.", "Confirm interview format and required assessments."],
    job_board_formatting_recommendations: ["Keep title searchable.", "Use short paragraphs.", "Group must-have and preferred skills separately."],
    localization_note: "Ready for Arabic translation workflow after HR review."
  };
  const ai = await generateAssistantJson({
    operation: "job-description-optimizer",
    system: "You are an enterprise HR job-description optimizer for GCC/MEA recruitment. Return structured fields for optimized title, summary, required skills, preferred skills, clarity issues, bias risks, missing information, formatting recommendations, and localization note.",
    payload: { title, skills, preferredSkills, summary },
    fallback
  });
  providerCallLog(req, {
    provider_key: integrationRuntimeStatus().openai.configured ? "openai" : "local-ai",
    operation: "jd.optimize",
    status: ai.used ? "completed" : "fallback",
    latency_ms: 0,
    error_code: ai.used ? null : ai.reason
  });
  return normalizeJdOptimization({ title, skills, preferredSkills, summary, ai });
}

app.post("/api/ai-insights/jd-optimize", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), async (req, res) => {
  const body = z.object({
    title: z.string().min(3).max(120),
    skills: z.string().max(500).optional().default(""),
    preferredSkills: z.union([z.string(), z.array(z.string())]).optional().default([]),
    summary: z.string().min(10).max(2500)
  }).parse(req.body);
  const result = await optimizeJobDescription(req, body);
  audit(req, "AIWorkbench", 0, "jd_optimized", null, { title: body.title, provider_mode: result.provider_mode });
  res.json(result);
});

app.post("/api/ai/requisitions/:id/jd-optimize", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), async (req, res) => {
  const detail = requisitionDetail(req.params.id, roleFromReq(req));
  if (!detail) return res.status(404).json(apiError(req, "REQUISITION_NOT_FOUND", "Requisition not found"));
  const result = await optimizeJobDescription(req, {
    title: detail.title,
    skills: detail.required_skills,
    preferredSkills: detail.nice_to_have,
    summary: detail.jd_summary
  });
  audit(req, "Requisition", detail.id, "jd_optimized", null, { provider_mode: result.provider_mode, prompt_version: result.prompt_version });
  res.json(result);
});

app.get("/api/requisitions/:id/job-description/versions", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager"), (req, res) => {
  const detail = requisitionDetail(req.params.id, roleFromReq(req));
  if (!detail) return res.status(404).json(apiError(req, "REQUISITION_NOT_FOUND", "Requisition not found"));
  res.json({
    versions: all(`
      SELECT v.*, u.full_name AS created_by_name
      FROM requisition_jd_versions v
      LEFT JOIN users u ON u.id = v.created_by
      WHERE v.tenant_id = ? AND v.requisition_id = ?
      ORDER BY datetime(v.created_at) DESC, v.id DESC
    `, tenantId(req), detail.id).map((version) => ({
      ...version,
      required_skills: parseJson(version.required_skills_json, []),
      nice_to_have: parseJson(version.nice_to_have_json, []),
      optimizer_result: parseJson(version.optimizer_result_json, null)
    }))
  });
});

app.post("/api/requisitions/:id/job-description/versions", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const detail = requisitionDetail(req.params.id, roleFromReq(req));
  if (!detail) return res.status(404).json(apiError(req, "REQUISITION_NOT_FOUND", "Requisition not found"));
  const body = z.object({
    title: z.string().min(3).max(120),
    required_skills: z.array(z.string().trim().min(1)).min(1),
    nice_to_have: z.array(z.string().trim().min(1)).default([]),
    jd_summary: z.string().min(40).max(5000),
    provider_mode: z.string().min(2).max(80).default("Manual"),
    optimizer_result: z.any().optional().nullable()
  }).parse(req.body);
  const versionId = insert(db, "requisition_jd_versions", {
    tenant_id: tenantId(req),
    requisition_id: detail.id,
    title: body.title.trim(),
    required_skills_json: json(body.required_skills),
    nice_to_have_json: json(body.nice_to_have),
    jd_summary: body.jd_summary.trim(),
    provider_mode: body.provider_mode,
    optimizer_result_json: body.optimizer_result ? json(body.optimizer_result) : null,
    created_by: actorId(req),
    created_at: nowIso()
  });
  audit(req, "Requisition", detail.id, "jd_version_saved", null, { version_id: versionId, provider_mode: body.provider_mode });
  res.status(201).json({ id: versionId, requisition_id: detail.id });
});

app.patch("/api/requisitions/:id/job-description", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const detail = requisitionDetail(req.params.id, roleFromReq(req));
  if (!detail) return res.status(404).json(apiError(req, "REQUISITION_NOT_FOUND", "Requisition not found"));
  const body = z.object({
    confirmed: z.literal(true),
    title: z.string().min(3).max(120),
    required_skills: z.array(z.string().trim().min(1)).min(1),
    nice_to_have: z.array(z.string().trim().min(1)).default([]),
    jd_summary: z.string().min(40).max(5000),
    optimizer_result: z.any().optional().nullable()
  }).parse(req.body);
  const updatedAt = nowIso();
  db.exec("BEGIN");
  try {
    insert(db, "requisition_jd_versions", {
      tenant_id: tenantId(req),
      requisition_id: detail.id,
      title: detail.title,
      required_skills_json: json(detail.required_skills || []),
      nice_to_have_json: json(detail.nice_to_have || []),
      jd_summary: detail.jd_summary,
      provider_mode: "Before apply",
      optimizer_result_json: body.optimizer_result ? json(body.optimizer_result) : null,
      created_by: actorId(req),
      created_at: updatedAt
    });
    update(db, "positions", { title: body.title.trim() }, "id = ?", [detail.position_id]);
    update(db, "requisitions", {
      required_skills_json: json(body.required_skills),
      nice_to_have_json: json(body.nice_to_have),
      jd_summary: body.jd_summary.trim(),
      updated_at: updatedAt
    }, "id = ? AND tenant_id = ?", [detail.id, tenantId(req)]);
    audit(req, "Requisition", detail.id, "jd_updated", {
      title: detail.title,
      required_skills: detail.required_skills,
      nice_to_have: detail.nice_to_have,
      jd_summary: detail.jd_summary
    }, {
      title: body.title,
      required_skills: body.required_skills,
      nice_to_have: body.nice_to_have,
      jd_summary: body.jd_summary
    });
    enqueue("requisition", detail.id, "requisition.jd.updated", { requisition_id: detail.id, actor_user_id: actorId(req) });
    db.exec("COMMIT");
    res.json(requisitionDetail(detail.id, roleFromReq(req)));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.post("/api/ai-insights/communication-draft", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), async (req, res) => {
  const body = z.object({
    channel: z.enum(["email", "sms", "whatsapp"]).default("email"),
    purpose: z.enum(["interview_reminder", "rejection", "offer_follow_up", "agency_sla_follow_up"]).default("interview_reminder"),
    context: z.string().max(1500).optional().default("")
  }).parse(req.body);
  const templates = {
    interview_reminder: "Thank you for your interest. Your interview is scheduled soon. Please confirm your availability and join on time using the provided meeting details.",
    rejection: "Thank you for applying. After review, we will not move forward for this role. We appreciate your time and may contact you for future suitable opportunities where consent allows.",
    offer_follow_up: "We are following up on your offer documents. Please review the offer details and reply if you need clarification before the expiry date.",
    agency_sla_follow_up: "Please share the qualified candidate submissions or update the open requisition status so we can protect the agreed SLA."
  };
  const fallback = {
    subject: body.purpose.replaceAll("_", " "),
    message: templates[body.purpose],
    compliance_checks: ["Consent must be valid before sending", "Recruiter must review and approve", "No sensitive personal data included"],
    send_allowed: false
  };
  const ai = await generateAssistantJson({
    operation: "candidate-communication-draft",
    system: "Draft compliant recruitment communication using approved HR tone. Do not send the message. Include consent and human-review checks.",
    payload: body,
    fallback
  });
  providerCallLog(req, {
    provider_key: body.channel === "email" ? "smtp" : "twilio",
    operation: `communication.${body.channel}.draft`,
    status: ai.used ? "drafted" : "fallback",
    latency_ms: 0,
    error_code: ai.used ? null : ai.reason
  });
  audit(req, "AIWorkbench", 0, "communication_drafted", null, { channel: body.channel, purpose: body.purpose, ai_used: ai.used });
  res.json({ ai_used: ai.used, model: ai.model || null, ...ai.result });
});

app.post("/api/ai-insights/analytics-copilot", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Finance"), async (req, res) => {
  const body = z.object({
    question: z.string().min(3).max(500)
  }).parse(req.body);
  const insight = aiInsights();
  const report = reports();
  const fallback = {
    answer: "I can answer SLA, source quality, offer risk, agency quality, and compliance questions from the current SQL snapshot.",
    highlights: [
      `${insight.sla_predictions.filter((item) => item.risk === "High").length} high SLA risks`,
      `${insight.offer_predictions.filter((item) => item.acceptance_risk !== "Low").length} offer risks`,
      `${insight.compliance_risks.length} compliance risk classes`
    ],
    recommended_actions: [
      "Review high SLA requisitions first",
      "Confirm consent before communication",
      "Run recommendations after real candidate applications are present"
    ],
    data_scope: "Current tenant SQL snapshot"
  };
  const ai = await generateAssistantJson({
    operation: "recruitment-analytics-copilot",
    system: "Answer recruitment analytics questions using only supplied SQL-derived data. Be concise and operational.",
    payload: { question: body.question, insight, report },
    fallback
  });
  providerCallLog(req, {
    provider_key: "azure-openai",
    operation: "analytics-copilot.answer",
    status: ai.used ? "completed" : "fallback",
    latency_ms: 0,
    error_code: ai.used ? null : ai.reason
  });
  audit(req, "AIWorkbench", 0, "analytics_copilot_answered", null, { question: body.question, ai_used: ai.used });
  res.json({ ai_used: ai.used, model: ai.model || null, ...ai.result });
});

app.get("/api/requisitions/:id", requireStaff, (req, res) => {
  const detail = requisitionDetail(req.params.id, roleFromReq(req));
  if (!detail) return res.status(404).json({ error: "Requisition not found" });
  res.json(detail);
});

app.post("/api/requisitions/:id/recommendations/rank", requireStaff, async (req, res) => {
  const ranked = await rankRequisition(req.params.id, req);
  if (!ranked) return res.status(404).json({ error: "Requisition not found" });
  enqueue("recommendation", ranked.run_id, "recommendations.ranked", {
    requisition_id: Number(req.params.id),
    model: ranked.model,
    result_count: ranked.results.length
  });
  res.status(201).json(ranked);
});

app.post("/api/requisitions/:id/cv-optimizer", requireStaff, async (req, res) => {
  const body = z.object({
    weights: z.object({
      skills_match: z.coerce.number().min(0).max(100).default(30),
      experience_fit: z.coerce.number().min(0).max(100).default(20),
      assessment_score: z.coerce.number().min(0).max(100).default(15),
      profile_quality: z.coerce.number().min(0).max(100).default(10),
      semantic_resume_match: z.coerce.number().min(0).max(100).default(10),
      resume_recency: z.coerce.number().min(0).max(100).default(5)
    }).default({}),
    max_notice_days: z.coerce.number().min(0).max(365).default(60),
    budget_strictness: z.enum(["flexible", "standard", "strict"]).default("standard"),
    minimum_shortlist_score: z.coerce.number().min(0).max(100).default(70)
  }).parse(req.body || {});
  const optimizerSettings = optimizerSettingsFromBody(body);
  const ranked = await rankRequisition(req.params.id, req, optimizerSettings);
  if (!ranked) return res.status(404).json({ error: "Requisition not found" });
  const detail = requisitionDetail(req.params.id, roleFromReq(req));
  const sourceMix = [...new Set(detail.applications.map((application) => application.source))].map((source) => {
    const scoped = detail.applications.filter((application) => application.source === source);
    return {
      source,
      applications: scoped.length,
      average_score: Math.round(scoped.reduce((sum, application) => sum + Number(application.score || 0), 0) / Math.max(1, scoped.length))
    };
  }).sort((a, b) => b.applications - a.applications);
  const stageMix = STAGES.map((stage) => ({
    stage,
    count: detail.applications.filter((application) => application.stage === stage).length
  })).filter((stage) => stage.count > 0);
  const topCandidates = ranked.results.slice(0, 10).map((item, index) => ({
    rank: index + 1,
    application_id: item.application.id,
    candidate_id: item.candidate.id,
    candidate: {
      full_name: item.candidate.full_name,
      email: item.candidate.email,
      location: item.candidate.location,
      work_auth: item.candidate.work_auth,
      notice_period_days: item.candidate.notice_period_days,
      expected_ctc: item.candidate.expected_ctc,
      skills: item.candidate.skills,
      languages: item.candidate.languages
    },
    source: item.application.source,
    stage: item.application.stage,
    score: item.score,
    eligibility_status: item.eligibility_status,
    matched_skills: item.application.matched_skills,
    missing_skills: item.application.missing_skills,
    top_factors: item.explanation.top_factors,
    hard_filters: item.explanation.hard_filters,
    ai_summary: item.explanation.ai?.summary || null,
    ai_strengths: item.explanation.ai?.strengths || [],
    ai_risks: item.explanation.ai?.risks || [],
    recruiter_next_step: item.explanation.ai?.recruiter_next_step || (item.eligibility_status === "Eligible" ? "Shortlist for recruiter review" : "Review hard filters before progressing")
  }));
  const strongMatches = topCandidates.filter((candidate) => candidate.score >= optimizerSettings.minimum_shortlist_score && candidate.eligibility_status === "Eligible").length;
  const needsReview = topCandidates.filter((candidate) => candidate.eligibility_status !== "Eligible").length;
  enqueue("recommendation", ranked.run_id, "cv_optimizer.completed", {
    requisition_id: Number(req.params.id),
    top_candidates: topCandidates.length,
    strong_matches: strongMatches
  });
  res.status(201).json({
    run_id: ranked.run_id,
    model: ranked.model,
    policy: ranked.policy,
    role: {
      id: detail.id,
      req_code: detail.req_code,
      title: detail.title,
      department: detail.department,
      location: `${detail.city}, ${detail.country}`,
      openings: detail.openings,
      submitted_candidates: detail.submitted_candidates,
      required_skills: detail.required_skills,
      nice_to_have: detail.nice_to_have,
      budget_max: detail.budget_max,
      currency: detail.currency,
      sla_health: detail.sla_health
    },
    parameters: {
      ...optimizerSettings.weights_percent,
      semantic_resume_match: ranked.policy.semantic_match_enabled ? optimizerSettings.weights_percent.semantic_resume_match : "off",
      max_notice_days: optimizerSettings.max_notice_days,
      budget_strictness: optimizerSettings.budget_strictness,
      minimum_shortlist_score: optimizerSettings.minimum_shortlist_score,
      protected_features_excluded: ranked.policy.protected_features_excluded
    },
    summary: {
      applications_analyzed: ranked.results.length,
      strong_matches: strongMatches,
      needs_review: needsReview,
      top_score: topCandidates[0]?.score || 0,
      recommended_shortlist_size: Math.min(5, Math.max(1, strongMatches || topCandidates.length))
    },
    source_mix: sourceMix,
    stage_mix: stageMix,
    top_candidates: topCandidates
  });
});

app.get("/api/requisitions/:id/recommendations", requireStaff, (req, res) => {
  const latest = one("SELECT * FROM recommendation_runs WHERE requisition_id = ? AND tenant_id = ? ORDER BY created_at DESC LIMIT 1", req.params.id, tenantId());
  if (!latest) {
    return res.json({ run_id: null, model: null, results: [] });
  }
  const scores = all(`
    SELECT rs.*, a.stage, a.source, c.full_name, c.location, c.work_auth, c.skills_json, c.languages_json
    FROM recommendation_scores rs
    JOIN applications a ON a.id = rs.application_id
    JOIN candidates c ON c.id = rs.candidate_id
    WHERE rs.run_id = ? AND a.tenant_id = ?
    ORDER BY rs.score DESC
  `, latest.id, tenantId()).map((row) => ({
    id: row.id,
    application_id: row.application_id,
    candidate_id: row.candidate_id,
    score: row.score,
    eligibility_status: row.eligibility_status,
    stage: row.stage,
    source: row.source,
    candidate: {
      full_name: row.full_name,
      location: row.location,
      work_auth: row.work_auth,
      skills: parseJson(row.skills_json, []),
      languages: parseJson(row.languages_json, [])
    },
    explanation: parseJson(row.explanation_json, {})
  }));
  res.json({
    run_id: latest.id,
    model: { name: latest.model_name, version: latest.model_version, mode: latest.mode },
    results: scores
  });
});

app.post("/api/recommendations/feedback", requireStaff, (req, res) => {
  const body = z.object({
    requisition_id: z.coerce.number(),
    candidate_id: z.coerce.number(),
    application_id: z.coerce.number().optional(),
    action: z.enum(["shortlist", "reject", "hire", "override"]),
    reason: z.string().min(3)
  }).parse(req.body);
  const id = insert(db, "recommendation_feedback", {
    tenant_id: tenantId(),
    requisition_id: body.requisition_id,
    candidate_id: body.candidate_id,
    application_id: body.application_id || null,
    action: body.action,
    reason: body.reason,
    actor_user_id: actorId(req),
    created_at: nowIso()
  });
  audit(req, "RecommendationFeedback", id, "created", null, body);
  res.status(201).json({ id, captured: true });
});

const createRequisitionSchema = z.object({
  title: z.string().min(3),
  department_id: z.coerce.number(),
  location_id: z.coerce.number(),
  hiring_manager_id: z.coerce.number(),
  recruiter_id: z.coerce.number(),
  grade: z.string().min(2),
  band: z.string().min(3),
  openings: z.coerce.number().min(1).max(50),
  target_start_date: z.string().min(8),
  budget_min: z.coerce.number().min(1),
  budget_max: z.coerce.number().min(1),
  currency: z.string().min(3).max(3),
  employment_type: z.string().default("Permanent"),
  work_mode: z.string().default("Hybrid"),
  sla_days: z.coerce.number().min(7).max(120),
  required_skills: z.array(z.string()).default([]),
  nice_to_have: z.array(z.string()).default([]),
  jd_summary: z.string().min(10)
});

app.post("/api/requisitions", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager"), (req, res) => {
  const body = createRequisitionSchema.parse(req.body);
  const tenant = tenantId();
  const company = one("SELECT company_id FROM departments WHERE id = ?", body.department_id);
  const reqNumber = one("SELECT COUNT(*) + 70 AS n FROM requisitions").n;

  db.exec("BEGIN");
  try {
    const positionId = insert(db, "positions", {
      tenant_id: tenant,
      company_id: company.company_id,
      department_id: body.department_id,
      location_id: body.location_id,
      title: body.title,
      grade: body.grade,
      band: body.band,
      reports_to_user_id: body.hiring_manager_id,
      budget_min: body.budget_min,
      budget_max: body.budget_max,
      currency: body.currency,
      headcount: body.openings,
      status: "Approved",
      created_at: nowIso()
    });
    const requisitionId = insert(db, "requisitions", {
      tenant_id: tenant,
      position_id: positionId,
      hiring_manager_id: body.hiring_manager_id,
      recruiter_id: body.recruiter_id,
      req_code: `REQ-2026-${reqNumber}`,
      openings: body.openings,
      filled_openings: 0,
      target_start_date: body.target_start_date,
      budget_min: body.budget_min,
      budget_max: body.budget_max,
      currency: body.currency,
      employment_type: body.employment_type,
      work_mode: body.work_mode,
      sla_days: body.sla_days,
      status: "Pending Approval",
      approval_route: json(["HM", "Finance", "HR"]),
      required_skills_json: json(body.required_skills),
      nice_to_have_json: json(body.nice_to_have),
      jd_summary: body.jd_summary,
      created_at: nowIso(),
      updated_at: nowIso()
    });
    ["HM", "Finance", "HR"].forEach((role, index) => {
      insert(db, "requisition_approvals", {
        requisition_id: requisitionId,
        step_order: index + 1,
        approver_role: role,
        approver_user_id: role === "HM" ? body.hiring_manager_id : null,
        status: index === 0 ? "Pending" : "Waiting",
        decision_at: null,
        comments: "Auto-routed by approval matrix."
      });
    });
    ["Career Site", "Internal Jobs", "Agencies"].forEach((channel) => {
      insert(db, "job_postings", {
        requisition_id: requisitionId,
        channel,
        locale: channel === "Internal Jobs" ? "ar-AE" : "en",
        url: null,
        status: "Draft",
        source_tag: `REQ-2026-${reqNumber}:${channel.toLowerCase().replaceAll(" ", "_")}`,
        posted_at: null
      });
    });
    audit(req, "Requisition", requisitionId, "created", null, body);
    enqueue("requisition", requisitionId, "requisition.approval.requested", { requisitionId });
    db.exec("COMMIT");
    res.status(201).json(requisitionDetail(requisitionId, roleFromReq(req)));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.patch("/api/requisitions/:id", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager"), (req, res) => {
  const body = createRequisitionSchema.parse(req.body);
  const requisition = one(`
    SELECT r.*, p.id AS position_id
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    WHERE r.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId());
  if (!requisition) return res.status(404).json({ error: "Requisition not found" });

  db.exec("BEGIN");
  try {
    update(db, "positions", {
      department_id: body.department_id,
      location_id: body.location_id,
      title: body.title,
      grade: body.grade,
      band: body.band,
      reports_to_user_id: body.hiring_manager_id,
      budget_min: body.budget_min,
      budget_max: body.budget_max,
      currency: body.currency,
      headcount: body.openings,
      updated_at: nowIso()
    }, "id = ?", [requisition.position_id]);

    update(db, "requisitions", {
      hiring_manager_id: body.hiring_manager_id,
      recruiter_id: body.recruiter_id,
      openings: body.openings,
      target_start_date: body.target_start_date,
      budget_min: body.budget_min,
      budget_max: body.budget_max,
      currency: body.currency,
      employment_type: body.employment_type,
      work_mode: body.work_mode,
      sla_days: body.sla_days,
      required_skills_json: json(body.required_skills),
      nice_to_have_json: json(body.nice_to_have),
      jd_summary: body.jd_summary,
      updated_at: nowIso()
    }, "id = ?", [requisition.id]);

    audit(req, "Requisition", requisition.id, "updated", requisition, {
      title: body.title,
      department_id: body.department_id,
      location_id: body.location_id,
      hiring_manager_id: body.hiring_manager_id,
      recruiter_id: body.recruiter_id,
      openings: body.openings,
      target_start_date: body.target_start_date,
      budget_min: body.budget_min,
      budget_max: body.budget_max,
      currency: body.currency,
      employment_type: body.employment_type,
      work_mode: body.work_mode,
      sla_days: body.sla_days,
      required_skills: body.required_skills,
      nice_to_have: body.nice_to_have,
      jd_summary: body.jd_summary
    });

    db.exec("COMMIT");
    res.json(requisitionDetail(requisition.id, roleFromReq(req)));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.post("/api/requisitions/:id/repost", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager"), (req, res) => {
  const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
  if (!requisition) return res.status(404).json({ error: "Requisition not found" });
  const approvals = all("SELECT * FROM requisition_approvals WHERE requisition_id = ? ORDER BY step_order", requisition.id);
  if (!approvals.length) return res.status(409).json({ error: "Approval route is not configured for this requisition" });

  db.exec("BEGIN");
  try {
    approvals.forEach((approval, index) => {
      update(db, "requisition_approvals", {
        status: index === 0 ? "Pending" : "Waiting",
        decision_at: null,
        comments: "Re-routed through the approval workflow after requisition update."
      }, "id = ?", [approval.id]);
    });

    update(db, "requisitions", {
      status: "Pending Approval",
      updated_at: nowIso()
    }, "id = ?", [requisition.id]);

    audit(req, "Requisition", requisition.id, "approval.rerouted", requisition, {
      status: "Pending Approval",
      reason: "Repost for approval requested from the HR workspace."
    });
    enqueue("requisition", requisition.id, "requisition.approval.requested", {
      requisitionId: requisition.id,
      rerouted: true
    });

    db.exec("COMMIT");
    res.json(requisitionDetail(requisition.id, roleFromReq(req)));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.post("/api/requisitions/:id/approve", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager", "Finance"), (req, res) => {
  const body = z.object({
    decision: z.enum(["Approved", "Rejected"]),
    comments: z.string().trim().max(1000).optional().or(z.literal(""))
  }).parse(req.body || {});
  const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
  if (!requisition) return res.status(404).json({ error: "Requisition not found" });
  const pending = one(`
    SELECT *
    FROM requisition_approvals
    WHERE requisition_id = ? AND status = 'Pending'
    ORDER BY step_order
    LIMIT 1
  `, requisition.id);
  if (!pending) return res.status(409).json({ error: "No pending approval step is available for this requisition" });

  db.exec("BEGIN");
  try {
    update(db, "requisition_approvals", {
      status: body.decision,
      decision_at: nowIso(),
      approver_user_id: actorId(req),
      comments: body.comments || (body.decision === "Approved" ? "Approved from requisition approval queue." : "Sent back from requisition approval queue.")
    }, "id = ?", [pending.id]);

    let nextStatus = requisition.status;
    if (body.decision === "Approved") {
      const nextWaiting = one(`
        SELECT *
        FROM requisition_approvals
        WHERE requisition_id = ? AND status = 'Waiting' AND step_order > ?
        ORDER BY step_order
        LIMIT 1
      `, requisition.id, pending.step_order);
      if (nextWaiting) {
        update(db, "requisition_approvals", { status: "Pending" }, "id = ?", [nextWaiting.id]);
        nextStatus = "Pending Approval";
      } else {
        nextStatus = "Open";
      }
    } else {
      nextStatus = "Changes Requested";
    }

    update(db, "requisitions", { status: nextStatus, updated_at: nowIso() }, "id = ?", [requisition.id]);
    audit(req, "Requisition", requisition.id, "approval.decided", requisition, {
      approval_id: pending.id,
      decision: body.decision,
      status: nextStatus,
      comments: body.comments || null
    });
    enqueue("requisition", requisition.id, "requisition.approval.decided", {
      requisitionId: requisition.id,
      approvalId: pending.id,
      decision: body.decision,
      status: nextStatus
    });
    db.exec("COMMIT");
    res.json(requisitionDetail(requisition.id, roleFromReq(req)));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.post("/api/interviews", requireStaff, (req, res) => {
  const body = z.object({
    application_id: z.coerce.number(),
    type: z.string().min(3),
    scheduled_start: z.string().min(8),
    duration_minutes: z.coerce.number().min(15).max(240).default(60),
    mode: z.string().default("Teams"),
    timezone: z.string().default("Asia/Dubai"),
    panelist_user_ids: z.array(z.coerce.number()).default([])
  }).parse(req.body);
  const application = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", body.application_id, tenantId());
  if (!application) return res.status(404).json({ error: "Application not found" });
  const start = new Date(body.scheduled_start);
  const end = new Date(start.getTime() + body.duration_minutes * 60000);
  const interviewId = insert(db, "interviews", {
    application_id: body.application_id,
    type: body.type,
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: body.mode,
    location: body.mode === "Teams" ? "Microsoft Teams" : "Office",
    timezone: body.timezone,
    outcome: "Scheduled",
    meeting_link: body.mode === "Teams" ? `https://teams.microsoft.example/rmm/${crypto.randomUUID()}` : null,
    created_at: nowIso()
  });
  body.panelist_user_ids.forEach((userId) => {
    insert(db, "interview_panelists", { interview_id: interviewId, user_id: userId, role_label: "Panelist" });
  });
  if (application.stage !== "Interview") {
    update(db, "applications", { stage: "Interview", updated_at: nowIso() }, "id = ?", [application.id]);
  }
  audit(req, "Interview", interviewId, "scheduled", null, body);
  enqueue("interview", interviewId, "interview.invite.requested", { interviewId, provider: "Graph" });
  res.status(201).json({
    ...requisitionDetail(application.requisition_id, roleFromReq(req)),
    created_interview_id: interviewId
  });
});

app.post("/api/offers", requireStaff, (req, res) => {
  const body = z.object({
    application_id: z.coerce.number(),
    grade: z.string(),
    base_amount: z.coerce.number(),
    currency: z.string().length(3),
    variable_pay: z.coerce.number().default(0),
    allowances: z.record(z.string(), z.any()).default({}),
    benefits: z.record(z.string(), z.any()).default({})
  }).parse(req.body);
  const application = one(`
    SELECT a.*, r.budget_max, r.id AS requisition_id
    FROM applications a
    JOIN requisitions r ON r.id = a.requisition_id
    WHERE a.id = ? AND a.tenant_id = ?
  `, body.application_id, tenantId());
  if (!application) return res.status(404).json({ error: "Application not found" });
  const variance = Number((((body.base_amount - application.budget_max) / application.budget_max) * 100).toFixed(1));
  const offerId = insert(db, "offers", {
    application_id: body.application_id,
    grade: body.grade,
    base_amount: body.base_amount,
    allowances_json: json(body.allowances),
    benefits_json: json(body.benefits),
    variable_pay: body.variable_pay,
    currency: body.currency,
    variance_percent: variance,
    status: "Pending Approval",
    letter_blob_id: `blob/offers/${body.application_id}-${Date.now()}.docx`,
    expiry_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    created_at: nowIso()
  });
  ["HR", "Finance", variance > 5 ? "Leadership" : null].filter(Boolean).forEach((role) => {
    insert(db, "offer_approvals", {
      offer_id: offerId,
      approver_role: role,
      approver_user_id: null,
      status: "Pending",
      decision_at: null,
      comments: "Approval required by compensation matrix."
    });
  });
  update(db, "applications", { stage: "Offer", updated_at: nowIso() }, "id = ?", [body.application_id]);
  audit(req, "Offer", offerId, "submitted_for_approval", null, { ...body, variance_percent: variance });
  enqueue("offer", offerId, "offer.approval.requested", { offerId, variance });
  res.status(201).json(requisitionDetail(application.requisition_id, roleFromReq(req)));
});

app.post("/api/offers/:id/approve", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager", "Finance"), (req, res) => {
  const body = z.object({
    approval_id: z.coerce.number(),
    decision: z.enum(["Approved", "Rejected"]),
    comments: z.string().optional()
  }).parse(req.body);
  const offer = one(`
    SELECT o.*, a.requisition_id
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    WHERE o.id = ? AND a.tenant_id = ?
  `, req.params.id, tenantId());
  if (!offer) return res.status(404).json({ error: "Offer not found" });
  update(db, "offer_approvals", {
    status: body.decision,
    decision_at: nowIso(),
    comments: body.comments || body.decision
  }, "id = ?", [body.approval_id]);
  const pending = one("SELECT COUNT(*) AS count FROM offer_approvals WHERE offer_id = ? AND status = 'Pending'", offer.id).count;
  const rejected = one("SELECT COUNT(*) AS count FROM offer_approvals WHERE offer_id = ? AND status = 'Rejected'", offer.id).count;
  const nextStatus = rejected ? "Rejected" : pending ? "Pending Approval" : "Issued";
  update(db, "offers", { status: nextStatus }, "id = ?", [offer.id]);
  audit(req, "Offer", offer.id, "approval.decided", offer, { decision: body.decision, status: nextStatus });
  enqueue("offer", offer.id, "offer.approval.decided", { offerId: offer.id, status: nextStatus });
  res.json(requisitionDetail(offer.requisition_id, roleFromReq(req)));
});

app.patch("/api/offers/:id", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Finance"), (req, res) => {
  const body = z.object({
    base_amount: z.coerce.number().int().min(0).optional(),
    variable_pay: z.coerce.number().int().min(0).optional(),
    expiry_date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    candidate_email: z.string().trim().email().optional(),
    candidate_phone: z.string().trim().min(3).max(40).optional().or(z.literal(""))
  }).parse(req.body || {});
  const offer = one(`
    SELECT o.*, a.requisition_id, c.id AS candidate_id, c.email_normalized AS candidate_email,
           c.phone_normalized AS candidate_phone, r.budget_min, r.budget_max
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    WHERE o.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId(req));
  if (!offer) return res.status(404).json({ error: "Offer not found" });

  const offerPatch = {};
  if (body.base_amount !== undefined) offerPatch.base_amount = body.base_amount;
  if (body.variable_pay !== undefined) offerPatch.variable_pay = body.variable_pay;
  if (body.expiry_date !== undefined) offerPatch.expiry_date = body.expiry_date;
  if (offerPatch.base_amount !== undefined) {
    const base = Number(offerPatch.base_amount);
    const min = Number(offer.budget_min || 0);
    const max = Number(offer.budget_max || 0);
    if (max && base > max) offerPatch.variance_percent = Math.round(((base - max) / max) * 1000) / 10;
    else if (min && base < min) offerPatch.variance_percent = Math.round(((base - min) / min) * 1000) / 10;
    else offerPatch.variance_percent = 0;
  }

  const candidatePatch = {};
  if (body.candidate_email !== undefined) candidatePatch.email_normalized = body.candidate_email.toLowerCase();
  if (body.candidate_phone !== undefined) candidatePatch.phone_normalized = body.candidate_phone;

  if (Object.keys(offerPatch).length) update(db, "offers", offerPatch, "id = ?", [offer.id]);
  if (Object.keys(candidatePatch).length) update(db, "candidates", candidatePatch, "id = ?", [offer.candidate_id]);

  const changedFields = [...Object.keys(offerPatch), ...Object.keys(candidatePatch)];
  audit(req, "Offer", offer.id, "offer.updated", offer, { fields: changedFields });
  enqueue("offer", offer.id, "offer.updated", { offerId: offer.id, fields: changedFields });

  const updated = one(`
    SELECT o.*, c.full_name AS candidate_name, c.email_normalized AS candidate_email,
           c.phone_normalized AS candidate_phone,
           a.stage, r.req_code, p.title AS requisition_title
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE o.id = ? AND r.tenant_id = ?
  `, offer.id, tenantId(req));
  res.json({
    offer: maskOfferRecord({
      ...updated,
      allowances: parseJson(updated.allowances_json, {}),
      benefits: parseJson(updated.benefits_json, {}),
      approvals: all(`
        SELECT oa.*, u.full_name AS approver_name
        FROM offer_approvals oa
        LEFT JOIN users u ON u.id = oa.approver_user_id
        WHERE oa.offer_id = ?
        ORDER BY oa.id
      `, updated.id)
    }, roleFromReq(req))
  });
});

app.post("/api/offers/:id/send-signature", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), upload.single("offer_letter"), (req, res) => {
  requestContext.run({ tenantId: tenantId(req) }, async () => {
    const body = z.object({
      candidate_email: z.string().trim().email().optional(),
      candidate_phone: z.string().trim().max(40).optional().or(z.literal("")),
      signer_name: z.string().trim().min(2).max(120).optional(),
      message: z.string().trim().max(1000).optional().or(z.literal(""))
    }).parse(req.body || {});
    const offer = one(`
      SELECT o.*, a.requisition_id, c.id AS candidate_id, c.full_name AS candidate_name,
             c.email_normalized AS candidate_email, c.phone_normalized AS candidate_phone,
             p.title AS requisition_title
      FROM offers o
      JOIN applications a ON a.id = o.application_id
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE o.id = ? AND a.tenant_id = ?
    `, req.params.id, tenantId(req));
    if (!offer) return res.status(404).json({ error: "Offer not found" });
    const currentSignatureRequests = Number(offer.signature_request_count || 0);
    const maxSignatureRequests = 2;
    if (currentSignatureRequests >= maxSignatureRequests) {
      return res.status(409).json({
        error: `Signature request already sent ${maxSignatureRequests} times for ${offer.candidate_name}. Review the existing request or wait for candidate response before sending again.`,
        code: "signature_request_limit_reached",
        signature: {
          limit_reached: true,
          request_count: currentSignatureRequests,
          max_requests: maxSignatureRequests
        }
      });
    }
    const candidateEmail = body.candidate_email || offer.candidate_email;
    const candidatePhone = body.candidate_phone || offer.candidate_phone;
    const signerName = body.signer_name || offer.candidate_name;
    if (!candidateEmail) return res.status(409).json({ error: "Candidate email is required before sending an e-signature envelope" });
    let uploadedLetterBlob = offer.letter_blob_id;
    if (req.file) {
      const documentId = insert(db, "candidate_documents", {
        candidate_id: offer.candidate_id,
        category: "Offer Letter",
        blob_id: req.file.filename,
        file_name: req.file.originalname || "offer-letter",
        status: "Uploaded",
        created_at: nowIso()
      });
      uploadedLetterBlob = `candidate-document:${documentId}`;
    }
    const started = Date.now();
    let providerFailure = null;
    let envelope;
    try {
      envelope = await sendOfferForSignature({
        candidateEmail,
        candidateName: signerName,
        requisitionTitle: offer.requisition_title,
        offer,
        offerLetterFile: req.file
      });
    } catch (error) {
      providerFailure = error;
      envelope = {
        sent: false,
        skipped: true,
        reason: error.code || error.response?.body?.error || error.message?.slice(0, 80) || "docusign_failed"
      };
    }
    let fallbackEmail = null;
    if (!envelope.sent) {
      try {
        fallbackEmail = await sendEmail({
          to: candidateEmail,
          subject: `Offer signature request for ${offer.requisition_title}`,
          text: [
            `Hello ${signerName},`,
            "",
            `Your offer for ${offer.requisition_title} has been prepared for signature.`,
            body.message || "The recruitment team will share the signing link once the e-signature provider is fully configured.",
            "",
            `Contact phone on file: ${candidatePhone || "not provided"}`
          ].join("\n"),
          attachments: req.file ? [{
            filename: req.file.originalname || "offer-letter",
            path: req.file.path
          }] : []
        });
      } catch (mailError) {
        fallbackEmail = { sent: false, skipped: true, reason: mailError.message?.slice(0, 80) || "email_failed" };
      }
    }
    update(db, "offers", {
      status: "Signature Requested",
      letter_blob_id: envelope.envelope_id ? `docusign:${envelope.envelope_id}` : uploadedLetterBlob,
      signature_request_count: currentSignatureRequests + 1
    }, "id = ?", [offer.id]);
    audit(req, "Offer", offer.id, "signature.requested", offer, {
      provider: "DocuSign",
      envelope_id: envelope.envelope_id,
      signer_email: candidateEmail,
      signer_phone_configured: Boolean(candidatePhone),
      attached_letter: Boolean(req.file),
      provider_failure: providerFailure?.message || null
    });
    enqueue("offer", offer.id, "offer.signature.requested", {
      offerId: offer.id,
      provider: "DocuSign",
      envelopeId: envelope.envelope_id,
      signerEmail: candidateEmail,
      signerPhoneConfigured: Boolean(candidatePhone),
      attachedLetter: Boolean(req.file),
      providerFailure: providerFailure?.message || null
    });
    providerCallLog(req, {
      provider_key: "docusign",
      operation: "offer.signature",
      status: providerFailure ? "failed" : envelope.sent ? "sent" : "skipped",
      latency_ms: Date.now() - started,
      error_code: providerFailure ? (providerFailure.code || providerFailure.response?.body?.error || providerFailure.message?.slice(0, 80) || "docusign_failed") : null
    });
    res.json({
      ...requisitionDetail(offer.requisition_id, roleFromReq(req)),
      signature: {
        ...envelope,
        signer_email: candidateEmail,
        signer_phone_configured: Boolean(candidatePhone),
        attached_letter: req.file?.originalname || null,
        fallback_email: fallbackEmail,
        request_count: currentSignatureRequests + 1,
        max_requests: maxSignatureRequests,
        provider_error: providerFailure ? "DocuSign request failed; local fallback was used." : null
      }
    });
  });
});

app.post("/api/preboarding/:id/toggle", requireStaff, (req, res) => {
  const task = one(`
    SELECT pt.*, a.requisition_id
    FROM preboarding_tasks pt
    LEFT JOIN applications a ON a.id = pt.application_id
    JOIN candidates c ON c.id = pt.candidate_id
    WHERE pt.id = ? AND c.tenant_id = ?
  `, req.params.id, tenantId());
  if (!task) return res.status(404).json({ error: "Pre-boarding task not found" });
  const nextStatus = task.status === "Completed" ? "Pending" : "Completed";
  update(db, "preboarding_tasks", { status: nextStatus }, "id = ?", [task.id]);
  audit(req, "PreboardingTask", task.id, "status.changed", task, { status: nextStatus });
  res.json(requisitionDetail(task.requisition_id, roleFromReq(req)));
});

app.post("/api/webhooks/:provider", (req, res) => {
  const signature = req.header("x-rmm-signature");
  const secret = process.env.RMM_WEBHOOK_SECRET;
  if (!signature) return res.status(401).json({ error: "Webhook signature required" });
  if (!secret) return res.status(503).json({ error: "Webhook secret is not configured" });
  const webhookTenantId = resolveWebhookTenant(req);
  if (!webhookTenantId) return res.status(400).json({ error: "Webhook tenant could not be resolved" });
  req.tenantId = webhookTenantId;
  const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}`;
  const valid = signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!valid) {
    insert(db, "provider_call_logs", {
      tenant_id: webhookTenantId,
      provider_key: req.params.provider,
      direction: "inbound",
      operation: "webhook.verify",
      idempotency_key: req.body?.event_id || req.body?.id || null,
      status: "signature_failed",
      latency_ms: null,
      correlation_id: req.correlationId,
      error_code: "bad_signature",
      created_at: nowIso()
    });
    return res.status(401).json({ error: "Invalid webhook signature" });
  }
  const eventId = req.body.event_id || req.body.id || crypto.randomUUID();
  const payloadHash = crypto.createHash("sha256").update(raw).digest("hex");
  const duplicate = one("SELECT id FROM webhook_receipts WHERE provider = ? AND event_id = ?", req.params.provider, eventId);
  if (duplicate) return res.status(202).json({ accepted: true, duplicate: true });
  const receiptId = insert(db, "webhook_receipts", {
    provider: req.params.provider,
    event_id: eventId,
    payload_hash: payloadHash,
    received_at: nowIso()
  });
  requestContext.run({ tenantId: webhookTenantId }, () => {
    enqueue("webhook", receiptId, "webhook.received", { provider: req.params.provider, eventId, tenantId: webhookTenantId });
  });
  res.status(202).json({ accepted: true, duplicate: false, receipt_id: receiptId });
});

const distDir = path.resolve(__dirname, "..", "dist");
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

app.use((error, req, res, _next) => {
  if (error instanceof z.ZodError) {
    return res.status(400).json(apiError(req, "VALIDATION_FAILED", "Validation failed", { issues: error.issues }));
  }
  if (error instanceof multer.MulterError || error.message === "Resume must be a PDF, DOC, or DOCX file") {
    return res.status(400).json(apiError(req, "UPLOAD_REJECTED", error.message));
  }
  if (error.statusCode) {
    return res.status(error.statusCode).json(apiError(req, "REQUEST_FAILED", error.message));
  }
  console.error({
    correlation_id: req?.correlationId || null,
    operation: `${req?.method || "UNKNOWN"} ${req?.originalUrl || req?.url || "unknown"}`,
    tenant_id: req?.tenantId || req?.auth?.tenant_id || null,
    actor_type: req?.auth?.actor_type || "anonymous",
    route: req?.route?.path || req?.path || null,
    message: error?.message || "Unexpected server error",
    stack: error?.stack || String(error)
  });
  res.status(500).json(apiError(req, "UNEXPECTED_SERVER_ERROR", "Unexpected server error"));
});

app.listen(port, "127.0.0.1", () => {
  console.log(`ACME RMM API running on http://127.0.0.1:${port}`);
  console.log(`SQL database: ${databasePath}`);
});
