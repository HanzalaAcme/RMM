import crypto from "node:crypto";
import { requestContext } from "./request-context.js";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import morgan from "morgan";
import multer from "multer";
import { extractRequirementDocument, parseRequirementDocument, requirementAttachmentLimits, requirementDocumentType } from "./services/requirement-document.service.js";
import dotenv from "dotenv";
import { z } from "zod";
import { databaseDescription, getDb, insert, json, nowIso, parseJson, update } from "./db.js";
import { generateAssistantJson, generateMatchExplanation, integrationRuntimeStatus, publishOutboxEventToSqs, sendEmail, sendOfferForSignature, testPostgresConnection } from "./integrations.js";
import { createDocumentStorageProvider } from "./services/document.service.js";
import { createAwsOutboxConsumer } from "./services/aws-outbox-consumer.service.js";
import { SageMakerScoringProvider } from "./providers/ai/aws-ai.providers.js";
import { scoreWithSageMaker } from "./services/ai/sagemaker-ranking.service.js";
import { resolveRuntimeRole, runtimeRoleMiddleware } from "./runtime-role.js";
import { canSeeCandidateContact, maskAuditPayload, maskCandidateRecord, maskEmail, maskOfferRecord, maskPhone } from "./services/pii-masking.service.js";
import { providerReadiness } from "./services/provider-readiness.service.js";
import { createTwilioNotificationProvider } from "./services/notification.service.js";
import { ensureAiUsageTables, recordAiUsage } from "./ai/ai-usage.service.js";
import { localVectorMatch } from "./ai/local-vector.service.js";
import { createCandidatesRouter, extractResumeText, parseResumeText } from "./routes/candidates.routes.js";
import { createIntegrationsRouter } from "./routes/integrations.routes.js";
import { createReportsRouter, excelCsv, pdfBuffer } from "./routes/reports.routes.js";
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
import { allowedTransitionsFor, STAGE_LABELS } from "./services/pipeline-workflow.service.js";
import { createTaskService } from "./services/task.service.js";
import { createCalendarService } from "./services/calendar.service.js";
import { createMeetingService } from "./services/meeting.service.js";
import { createPlannerTimelineService } from "./services/planner-timeline.service.js";
import { requisitionClientTarget, submissionMatchesClient } from "./services/client-submission-target.service.js";
import { sourcingResumeLimits, trackedApplicationSource } from "../shared/sourcing-channels.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "..", ".env.local"), override: false, quiet: true });
dotenv.config({ path: path.resolve(__dirname, "..", ".env"), override: false, quiet: true });

const app = express();
const runtimeRole = resolveRuntimeRole();
const db = getDb();
const port = Number(process.env.PORT || 4141);
const isDirectNodeEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === __filename;
const isVercelRuntime = (process.env.VERCEL === "1" || process.env.RMM_VERCEL_DEMO === "true")
  && !isDirectNodeEntrypoint
  && process.env.RMM_FORCE_NODE_SERVER !== "true";
if (!isVercelRuntime) {
  process.env.RMM_LOCAL_NODE_RUNTIME = "true";
}
const applicantDocumentDir = isVercelRuntime
  ? path.join("/tmp", "applicant-documents")
  : path.resolve(__dirname, "..", "data", "applicant-documents");
const documentStorage = createDocumentStorageProvider({ ...process.env, RMM_DOCUMENT_ROOT: applicantDocumentDir });
ensureAiUsageTables(db);
db.exec(`
  CREATE TABLE IF NOT EXISTS security_rate_limits (
    rate_key TEXT PRIMARY KEY,
    route_class TEXT NOT NULL,
    request_count INTEGER NOT NULL,
    window_started_at TEXT NOT NULL,
    reset_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )
`);

const STAGES = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];
const sessionCookie = "rmm_session";
const clientPortalSessionCookie = "rmm_client_session";
const refreshCookie = "rmm_refresh";
const adminSessionCookie = "rmm_admin_session";
const adminRefreshCookie = "rmm_admin_refresh";
const readModelCache = new Map();
const sessionContextCache = new Map();
const sessionContextCacheTtlMs = Number(process.env.RMM_SESSION_CACHE_TTL_MS || 10_000);
const devAuthEnabled = process.env.NODE_ENV === "test"
  && process.env.RMM_ENABLE_DEV_AUTH === "true";
const resumeExtensions = new Set([".pdf", ".doc", ".docx"]);
const documentMagicBytes = {
  ".pdf": [Buffer.from("%PDF-", "ascii")],
  ".doc": [Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])],
  ".docx": [
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from([0x50, 0x4b, 0x05, 0x06]),
    Buffer.from([0x50, 0x4b, 0x07, 0x08])
  ]
};
const staffRoleHierarchy = [
  "Admin",
  "Divisional Manager",
  "Sales - Business Development Manager",
  "Recruiter"
];
const requisitionApprovalRoles = staffRoleHierarchy.filter((role) => role !== "Admin");

function approvalStageRole(role) {
  if (role === "Sales") return "Sales - Business Development Manager";
  if (role === "DM (Divisional Manager)") return "Divisional Manager";
  return role;
}

function requisitionStepRole(role) {
  // Earlier requisitions stored these stage codes, which the UI already labels as DM, Sales and Recruiter.
  if (role === "HM") return "Divisional Manager";
  if (role === "Finance") return "Sales - Business Development Manager";
  if (role === "HR") return "Recruiter";
  return approvalStageRole(role);
}

function requisitionApproverUsers(tenant, role, predicate, ...params) {
  const aliases = role === "Divisional Manager" ? [role, "DM (Divisional Manager)"]
    : role === "Sales - Business Development Manager" ? [role, "Sales"] : [role, role];
  return all(`
    SELECT u.id, u.full_name FROM users u
    JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = u.tenant_id AND tu.status = 'active'
    WHERE u.tenant_id = ? AND u.status = 'active'
      AND EXISTS (
        SELECT 1 FROM user_roles ur JOIN roles ar ON ar.id = ur.role_id
        WHERE ur.user_id = u.id AND ar.name IN (?, ?)
      )
      AND (${predicate})
    ORDER BY u.id
  `, tenant, ...aliases, ...params);
}

function requisitionStageAssignees(requisition, step) {
  const role = requisitionStepRole(step?.approver_role);
  const tenant = requisition.tenant_id;
  if (role === "Divisional Manager") {
    const users = requisitionApproverUsers(tenant, role, "lower(trim(u.full_name)) = ?", "sudhir kakkat");
    return users.length === 1 ? users : [];
  }
  if (role === "Recruiter") {
    return requisitionApproverUsers(tenant, role, `
      lower(trim(u.full_name)) <> 'sudhir kakkat' AND
      u.id = COALESCE((
        SELECT sa.primary_recruiter_id
        FROM service_recruiter_assignments sa
        JOIN service_requirements sr ON sr.id = sa.service_requirement_id AND sr.tenant_id = sa.tenant_id
        WHERE sa.tenant_id = ? AND (sa.requisition_id = ? OR sr.requisition_id = ?)
        ORDER BY sa.id DESC LIMIT 1
      ), ?)
    `, tenant, requisition.id, requisition.id, requisition.recruiter_id);
  }
  if (role !== "Sales - Business Development Manager") return [];
  if (step.approver_user_id && !step.decision_at) {
    return requisitionApproverUsers(tenant, role, "u.id = ? AND lower(trim(u.full_name)) <> 'sudhir kakkat'", step.approver_user_id);
  }
  return requisitionApproverUsers(tenant, role, `
    lower(trim(u.full_name)) <> 'sudhir kakkat' AND EXISTS (
      SELECT 1 FROM service_requirements sr
      JOIN service_clients sc ON sc.id = sr.service_client_id AND sc.tenant_id = sr.tenant_id
      WHERE sr.tenant_id = ? AND sr.requisition_id = ? AND (
        CAST(u.id AS TEXT) IN (CAST(json_extract(sc.metadata_json, '$.account_owner_user_id') AS TEXT),
                              CAST(json_extract(sc.metadata_json, '$.sales_owner_user_id') AS TEXT))
        OR lower(u.email) IN (lower(json_extract(sc.metadata_json, '$.account_owner_email')),
                              lower(json_extract(sc.metadata_json, '$.sales_owner_email')))
      )
    )
  `, tenant, requisition.id);
}

function resolveSalesApprovalAssignment(req, tenant, selectedId) {
  const role = approvalStageRole(roleFromReq(req));
  if (selectedId && !["Admin", "Divisional Manager"].includes(role)) {
    throw Object.assign(new Error("Only an administrator or divisional manager can assign another Sales approver."), { statusCode: 403 });
  }
  const userId = selectedId || (role === "Sales - Business Development Manager" ? actorId(req) : null);
  if (userId && !requisitionApproverUsers(tenant, "Sales - Business Development Manager",
    "u.id = ? AND lower(trim(u.full_name)) <> 'sudhir kakkat'", userId).length) {
    throw Object.assign(new Error("Select an active Sales approver."), { statusCode: 400 });
  }
  return userId;
}

function canDecideRequisitionStep(requisition, step, role, userId, assignees) {
  return Boolean(userId && !requestContext.getStore()?.actingAsStaff && step?.status === "Pending"
    && approvalStageRole(role) === requisitionStepRole(step.approver_role)
    && (assignees || requisitionStageAssignees(requisition, step)).some((user) => String(user.id) === String(userId)));
}
function configuredRequisitionApprovalRoles() {
  const setting = one("SELECT enabled, targeting_json FROM feature_flags WHERE tenant_id = ? AND flag_name = ?", tenantId(), "workflow.requisition_approval_route");
  if (!setting?.enabled) return requisitionApprovalRoles;
  const roles = parseJson(setting.targeting_json, {})?.roles;
  return Array.isArray(roles)
    ? roles.filter((role) => staffRoleHierarchy.includes(role) && role !== "Admin")
    : requisitionApprovalRoles;
}
const roleCompatibility = {
  Admin: new Set(["Admin", "Divisional Manager", "DM (Divisional Manager)", "TA Lead", "Hiring Manager", "Finance", "Interviewer", "Sales", "Recruiter", "Sales - Business Development Manager"]),
  "Divisional Manager": new Set(["Divisional Manager", "DM (Divisional Manager)", "TA Lead", "Hiring Manager", "Finance", "Interviewer", "Sales", "Recruiter", "Sales - Business Development Manager"]),
  "Sales - Business Development Manager": new Set(["Sales - Business Development Manager", "Sales"]),
  Recruiter: new Set(["Recruiter"])
};
const configuredOrigins = (process.env.RMM_ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const vercelOrigins = process.env.VERCEL === "1"
  ? [
      process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_URL,
    ].filter(Boolean).map((host) => `https://${host}`)
  : [];
const allowedOrigins = [...new Set([...configuredOrigins, ...vercelOrigins])];
if (!allowedOrigins.length) {
  allowedOrigins.push("http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:4173", "http://localhost:4173");
}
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
const sourcingResumeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: sourcingResumeLimits.fileBytes, files: 1, fields: 1 }
});

app.use(correlationMiddleware);
app.use(securityHeadersMiddleware);
app.use(runtimeRoleMiddleware(runtimeRole));
app.use(noStoreApiMiddleware);
app.use(corsAllowlistMiddleware);
app.use(express.json({
  limit: "30mb",
  verify: (req, _res, buffer) => {
    req.rawBody = Buffer.from(buffer);
  }
}));
app.use(express.urlencoded({ extended: true, limit: "30mb" }));
app.use(rateLimitMiddleware);
app.use(morgan((tokens, req, res) => [
  tokens.method(req, res),
  req.path,
  tokens.status(req, res),
  `${tokens["response-time"](req, res)} ms`
].join(" ")));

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

function roleUserId(tenantIdValue, roleNames = []) {
  const placeholders = roleNames.map(() => "?").join(", ");
  if (!placeholders) return null;
  const row = one(`
    SELECT u.id
    FROM users u
    JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = ?
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ?
      AND u.status = 'active'
      AND r.name IN (${placeholders})
    ORDER BY CASE r.name
      WHEN 'Divisional Manager' THEN 0
      WHEN 'Sales - Business Development Manager' THEN 1
      WHEN 'Recruiter' THEN 2
      ELSE 4
    END, u.id
    LIMIT 1
  `, tenantIdValue, tenantIdValue, ...roleNames);
  return row?.id || null;
}

function activeStaffNotificationRecipients(tenantIdValue) {
  const placeholders = staffRoleHierarchy.map(() => "?").join(", ");
  return all(`
    SELECT DISTINCT u.id
    FROM users u
    JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = ?
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ?
      AND u.status = 'active'
      AND tu.status = 'active'
      AND r.name IN (${placeholders})
    ORDER BY u.id
  `, tenantIdValue, tenantIdValue, ...staffRoleHierarchy);
}

function activeNotificationRecipientsForRoles(tenantIdValue, roleNames = []) {
  const normalizedRoles = [...new Set(roleNames.filter(Boolean))];
  const placeholders = normalizedRoles.map(() => "?").join(", ");
  if (!placeholders) return [];
  return all(`
    SELECT DISTINCT u.id
    FROM users u
    JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = ?
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ?
      AND u.status = 'active'
      AND tu.status = 'active'
      AND r.name IN (${placeholders})
    ORDER BY u.id
  `, tenantIdValue, tenantIdValue, ...normalizedRoles);
}

function notifyStaffRoles(tenantIdValue, roleNames, notification) {
  const recipients = activeNotificationRecipientsForRoles(tenantIdValue, roleNames);
  recipients.forEach((recipient) => {
    insert(db, "notifications", {
      tenant_id: tenantIdValue,
      user_id: recipient.id,
      title: notification.title,
      body: notification.body,
      severity: notification.severity || "Info",
      entity_type: notification.entity_type || null,
      entity_id: notification.entity_id || null,
      route: notification.route || null,
      read_at: null,
      created_at: notification.created_at || nowIso()
    });
  });
}

function notifyStaffUsers(tenantIdValue, notification) {
  const recipients = activeStaffNotificationRecipients(tenantIdValue);
  const targetUsers = recipients.length ? recipients : [{ id: null }];
  targetUsers.forEach((recipient) => {
    insert(db, "notifications", {
      tenant_id: tenantIdValue,
      user_id: recipient.id,
      title: notification.title,
      body: notification.body,
      severity: notification.severity || "Info",
      entity_type: notification.entity_type || null,
      entity_id: notification.entity_id || null,
      route: notification.route || null,
      read_at: null,
      created_at: notification.created_at || nowIso()
    });
  });
}

function notifyAssignedRecruiterOfSubmission({ tenantIdValue, recruiterId, candidateId, requisitionCode, candidateName, source }) {
  if (!recruiterId) return null;
  const recruiter = one(`
    SELECT u.id
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.id = ? AND u.tenant_id = ? AND u.status = 'active' AND r.name = 'Recruiter'
    LIMIT 1
  `, recruiterId, tenantIdValue);
  if (!recruiter) return null;
  return insert(db, "notifications", {
    tenant_id: tenantIdValue,
    user_id: recruiter.id,
    title: "New candidate submission",
    body: `${candidateName} applied for ${requisitionCode} via ${source}. The validated profile is ready in the candidate queue.`,
    severity: "Info",
    entity_type: "candidate",
    entity_id: candidateId,
    route: `/app/candidates/${candidateId}`,
    read_at: null,
    created_at: nowIso()
  });
}

function resolveDepartmentId(tenantIdValue, departmentName) {
  const company = one("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1", tenantIdValue);
  const existing = one(`
    SELECT d.id
    FROM departments d
    JOIN companies c ON c.id = d.company_id
    WHERE c.tenant_id = ?
      AND lower(d.name) = lower(?)
    ORDER BY d.id
    LIMIT 1
  `, tenantIdValue, departmentName || "");
  if (existing) return existing.id;
  const fallback = one(`
    SELECT d.id
    FROM departments d
    JOIN companies c ON c.id = d.company_id
    WHERE c.tenant_id = ?
    ORDER BY CASE WHEN d.name = 'People Operations' THEN 0 ELSE 1 END, d.id
    LIMIT 1
  `, tenantIdValue);
  if (fallback) return fallback.id;
  return insert(db, "departments", {
    company_id: company.id,
    name: departmentName || "People Operations",
    cost_center: "CLIENT-INTAKE"
  });
}

function resolveLocationId(tenantIdValue, locationValue = "") {
  const company = one("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1", tenantIdValue);
  const [cityRaw, countryRaw] = String(locationValue || "").split(",").map((part) => part.trim());
  const city = cityRaw || "Dubai";
  const country = countryRaw || "UAE";
  const existing = one(`
    SELECT l.id
    FROM locations l
    JOIN companies c ON c.id = l.company_id
    WHERE c.tenant_id = ?
      AND lower(l.city) = lower(?)
    ORDER BY l.id
    LIMIT 1
  `, tenantIdValue, city);
  if (existing) return existing.id;
  return insert(db, "locations", {
    company_id: company.id,
    city,
    country,
    timezone: "Asia/Dubai",
    supports_arabic: 1
  });
}

function nextClientRequisitionCode(tenantIdValue) {
  const row = one("SELECT COUNT(*) + 1 AS n FROM requisitions WHERE tenant_id = ?", tenantIdValue);
  return `CLIENT-REQ-${String(Number(row?.n || 1)).padStart(4, "0")}`;
}

function createClientIntakeRequisition({ tenantIdValue, body, client, requirementCode, timestamp }) {
  const departmentId = resolveDepartmentId(tenantIdValue, body.department);
  const company = one("SELECT company_id FROM departments WHERE id = ?", departmentId);
  const locationId = resolveLocationId(tenantIdValue, body.location);
  const fallbackUser = one("SELECT id FROM users WHERE tenant_id = ? AND status = 'active' ORDER BY id LIMIT 1", tenantIdValue);
  const hiringManagerId = roleUserId(tenantIdValue, ["Divisional Manager", "Sales - Business Development Manager"]) || fallbackUser?.id;
  const recruiterId = roleUserId(tenantIdValue, ["Recruiter", "Sales - Business Development Manager", "Divisional Manager"]) || fallbackUser?.id;
  const budgetMin = Number(body.budget_min || 1);
  const budgetMax = Math.max(Number(body.budget_max || budgetMin + 1), budgetMin + 1);
  const reqCode = requirementCode || nextClientRequisitionCode(tenantIdValue);
  const positionId = insert(db, "positions", {
    tenant_id: tenantIdValue,
    company_id: company.company_id,
    department_id: departmentId,
    location_id: locationId,
    title: body.title,
    grade: body.grade || "G7",
    band: body.band || body.grade || "Client demand",
    reports_to_user_id: hiringManagerId,
    budget_min: budgetMin,
    budget_max: budgetMax,
    currency: body.currency.toUpperCase(),
    headcount: body.headcount,
    status: "Approved",
    created_at: timestamp
  });
  const requisitionId = insert(db, "requisitions", {
    tenant_id: tenantIdValue,
    position_id: positionId,
    hiring_manager_id: hiringManagerId,
    recruiter_id: recruiterId,
    req_code: reqCode,
    openings: body.headcount,
    filled_openings: 0,
    target_start_date: body.target_start_date || timestamp.slice(0, 10),
    budget_min: budgetMin,
    budget_max: budgetMax,
    currency: body.currency.toUpperCase(),
    employment_type: body.employment_type,
    work_mode: body.work_mode,
    sla_days: Math.max(7, Math.min(120, Number(body.sla_days || 35))),
    status: "Pending Approval",
    approval_route: json(requisitionApprovalRoles),
    required_skills_json: json(body.required_skills),
    nice_to_have_json: json(body.nice_to_have),
    jd_summary: body.jd_summary || `${client.name} submitted ${body.title} through the client requisition intake.`,
    created_at: timestamp,
    updated_at: timestamp
  });
  requisitionApprovalRoles.forEach((role, index) => {
    insert(db, "requisition_approvals", {
      requisition_id: requisitionId,
      step_order: index + 1,
      approver_role: role,
      approver_user_id: null,
      status: index === 0 ? "Pending" : "Waiting",
      decision_at: null,
      comments: `Auto-routed from client requisition ${requirementCode}.`
    });
  });
  ["Career Site", "Internal Jobs", "Agencies"].forEach((channel) => {
    insert(db, "job_postings", {
      requisition_id: requisitionId,
      channel,
      locale: channel === "Internal Jobs" ? "ar-AE" : "en",
      url: null,
      status: "Draft",
      source_tag: `${reqCode}:${channel.toLowerCase().replaceAll(" ", "_")}`,
      posted_at: null
    });
  });
  return { requisitionId, reqCode };
}

function actorId(req) {
  if (req.auth?.user_id) return req.auth.user_id;
  return null;
}

function roleFromReq(req) {
  return req.auth?.role || "Recruiter";
}

function requestActorId() {
  return requestContext.getStore()?.actorId || null;
}

function requestRole() {
  return requestContext.getStore()?.role || "Recruiter";
}

function isRecruiterScopedRole(role = requestRole()) {
  return role === "Recruiter";
}

function recruiterScopeClause(requisitionAlias = "r", role = requestRole()) {
  if (!isRecruiterScopedRole(role)) return { sql: "", params: [] };
  const currentActorId = requestActorId();
  if (!currentActorId) return { sql: " AND 1 = 0", params: [] };
  return {
    sql: `
      AND (
        ${requisitionAlias}.recruiter_id = ?
        OR EXISTS (
          SELECT 1
          FROM service_recruiter_assignments sra_scope
          JOIN service_requirements sr_scope
            ON sr_scope.id = sra_scope.service_requirement_id
           AND sr_scope.tenant_id = sra_scope.tenant_id
          WHERE sra_scope.tenant_id = ${requisitionAlias}.tenant_id
            AND sr_scope.requisition_id = ${requisitionAlias}.id
            AND (
              sra_scope.primary_recruiter_id = ?
              OR sra_scope.sourcer_id = ?
              OR sra_scope.secondary_recruiter_id = ?
            )
        )
      )
    `,
    params: [currentActorId, currentActorId, currentActorId, currentActorId]
  };
}

function recruiterCanAccessRequisition(requisitionId, role = requestRole()) {
  if (!isRecruiterScopedRole(role)) return true;
  const scope = recruiterScopeClause("r", role);
  return Boolean(one(`
    SELECT r.id
    FROM requisitions r
    WHERE r.id = ? AND r.tenant_id = ?
      ${scope.sql}
    LIMIT 1
  `, requisitionId, tenantId(), ...scope.params));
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
  const principal = requestContext.getStore()?.audit;
  insert(db, "audit_logs", {
    tenant_id: tenantId(req),
    entity,
    entity_id: entityId,
    action,
    actor_user_id: principal?.actor_user_id || actorId(req),
    actor_name_snapshot: principal?.actor_name || null,
    actor_role: principal?.actor_role || null,
    correlation_id: req.correlationId || null,
    details_json: principal?.acting_as_user_id ? json({
      acting_as_user_id: principal.acting_as_user_id, acting_as_name: principal.acting_as_name
    }) : null,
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
      if (index <= 0) return null;
      try {
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      } catch {
        return null;
      }
    })
    .filter(Boolean));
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

function issueSession({ req, tenant_id, actor_type, user_id = null, candidate_id = null, provider, role = null, replaceExisting = true }) {
  const sessionToken = token();
  const refreshToken = token();
  const family = crypto.randomUUID();
  const { ipHash, userAgentHash, deviceHash } = hashRequestIdentity(req);
  const issuedAt = nowIso();
  let replacedSessionCount = 0;
  if (replaceExisting && actor_type === "staff" && user_id) {
    const existingSessions = all(`
      SELECT id
      FROM user_sessions
      WHERE tenant_id = ?
        AND user_id = ?
        AND actor_type = 'staff'
        AND device_hash = ?
        AND status = 'active'
    `, tenant_id, user_id, deviceHash);
    existingSessions.forEach((session) => {
      update(db, "refresh_tokens", {
        status: "revoked",
        revoked_at: issuedAt
      }, "session_id = ? AND status = 'active'", [session.id]);
      update(db, "user_sessions", {
        status: "replaced",
        revoked_at: issuedAt
      }, "id = ? AND status = 'active'", [session.id]);
    });
    replacedSessionCount = existingSessions.length;
    if (replacedSessionCount) sessionContextCache.clear();
  }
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
    details: { role, replaced_session_count: replacedSessionCount }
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
  res.clearCookie(adminSessionCookie, { path: "/" });
  res.clearCookie(adminRefreshCookie, { path: "/" });
}

function authEvent(req, { tenant_id, actor_type, user_id = null, candidate_id = null, session_id = null, event_type, auth_result, provider, details = {} }) {
  const { ipHash, deviceHash } = hashRequestIdentity(req);
  const employee = actor_type === "staff" && user_id
    ? one("SELECT full_name FROM users WHERE id = ? AND tenant_id = ?", user_id, tenant_id)
    : null;
  insert(db, "auth_events", {
    tenant_id,
    actor_type,
    user_id,
    actor_name_snapshot: employee?.full_name || null,
    actor_role: details.role || (req.auth?.user_id === user_id ? req.auth.role : null),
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
    SELECT u.id, u.full_name, u.email, u.avatar_initials, u.job_title, tu.tenant_id,
           COALESCE(r.name, 'Recruiter') AS role
    FROM users u
    JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = u.tenant_id
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id
    WHERE u.id = ? AND u.status = 'active' AND tu.status = 'active'
    ORDER BY CASE r.name
      WHEN 'Admin' THEN 0
      WHEN 'Divisional Manager' THEN 1
      WHEN 'Sales - Business Development Manager' THEN 2
      WHEN 'Recruiter' THEN 3
      ELSE 8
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
  const sessionTokenHash = sha256(sessionToken);
  const cached = sessionContextCache.get(sessionTokenHash);
  if (cached?.context.actor_type === "candidate" && cached.expiresAt > Date.now()) return cached.context;
  if (cached) sessionContextCache.delete(sessionTokenHash);
  const session = one(`
    SELECT * FROM user_sessions
    WHERE session_token_hash = ?
      AND status = 'active'
      AND expires_at > ?
      AND (actor_type <> 'staff' OR last_seen_at >= ?)
  `, sessionTokenHash, nowIso(), new Date(Date.now() - (Number(process.env.RMM_STAFF_SESSION_IDLE_SECONDS || 1800) * 1000)).toISOString());
  if (!session) return null;
  if (session.actor_type === "staff") {
    // Staff access can change on another server instance, so never cache its authorization.
    const idleMs = Number(process.env.RMM_STAFF_SESSION_IDLE_SECONDS || 1800) * 1000;
    if (Date.now() - Date.parse(session.last_seen_at) >= Math.min(10_000, idleMs / 2)) {
      update(db, "user_sessions", { last_seen_at: nowIso() }, "id = ? AND status = 'active'", [session.id]);
    }
    const user = userContext(session.user_id);
    if (!user || user.tenant_id !== session.tenant_id) return null;
    return {
      session_id: session.id,
      actor_type: "staff",
      tenant_id: session.tenant_id,
      user_id: user.id,
      role: user.role,
      actor: user
    };
  }
  update(db, "user_sessions", { last_seen_at: nowIso() }, "id = ?", [session.id]);
  const candidate = candidateContext(session.candidate_id);
  if (!candidate) return null;
  const context = {
    session_id: session.id,
    actor_type: "candidate",
    tenant_id: session.tenant_id,
    candidate_id: candidate.id,
    role: "Candidate",
    actor: candidate
  };
  sessionContextCache.set(sessionTokenHash, { context, expiresAt: Date.now() + sessionContextCacheTtlMs });
  return context;
}

function correlationMiddleware(req, res, next) {
  req.correlationId = req.header("x-correlation-id") || crypto.randomUUID();
  res.setHeader("x-correlation-id", req.correlationId);
  const startedAt = performance.now();
  res.on("finish", () => {
    const durationMs = Math.round((performance.now() - startedAt) * 10) / 10;
    if (durationMs >= Number(process.env.RMM_SLOW_REQUEST_MS || 1500) || res.statusCode >= 500) {
      console.warn(JSON.stringify({
        level: res.statusCode >= 500 ? "error" : "warn",
        event: res.statusCode >= 500 ? "http.request_failed" : "http.slow_request",
        method: req.method,
        path: req.originalUrl?.split("?")[0],
        status: res.statusCode,
        duration_ms: durationMs,
        correlation_id: req.correlationId
      }));
    }
  });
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
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token, Idempotency-Key, X-Correlation-Id, X-Client-Portal-Token, X-RMM-Capability, X-RMM-Signature, X-Hub-Signature-256");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
}

function csrfSecret() {
  return process.env.RMM_CSRF_SECRET || process.env.RMM_SETUP_TOKEN || "local-csrf-development-secret";
}

function publicCapabilitySecret() {
  return process.env.RMM_LINK_SIGNING_SECRET
    || process.env.RMM_SETUP_TOKEN
    || (process.env.NODE_ENV === "production" ? null : "local-public-capability-development-secret");
}

function publicCapabilityToken(purpose, id, ttlSeconds = Number(process.env.RMM_PUBLIC_CAPABILITY_TTL_SECONDS || 86400)) {
  const secret = publicCapabilitySecret();
  if (!secret) return null;
  const expiresAt = Math.floor(Date.now() / 1000) + Math.max(60, Math.min(Number(ttlSeconds) || 86400, 7 * 86400));
  const signature = crypto.createHmac("sha256", secret).update(`${purpose}:${id}:${expiresAt}`).digest("base64url");
  return `${expiresAt}.${signature}`;
}

function publicCapabilityPath(pathname, purpose, id) {
  const token = publicCapabilityToken(purpose, id);
  return token ? `${pathname}${pathname.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}` : pathname;
}

function publicBrowserCapabilityPath(pathname, purpose, id) {
  const token = publicCapabilityToken(purpose, id);
  return token ? `${pathname}#token=${encodeURIComponent(token)}` : pathname;
}

function requirePublicCapability(req, res, purpose, id) {
  const secret = publicCapabilitySecret();
  if (!secret) {
    res.status(503).json({ error: "Public link signing is not configured" });
    return false;
  }
  const supplied = String(req.header("x-rmm-capability") || req.query?.token || req.body?.token || "");
  const [expiresText, suppliedSignature, ...extra] = supplied.split(".");
  const expiresAt = Number(expiresText);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expectedSignature = Number.isSafeInteger(expiresAt)
    ? crypto.createHmac("sha256", secret).update(`${purpose}:${id}:${expiresAt}`).digest("base64url")
    : "";
  if (extra.length || !Number.isSafeInteger(expiresAt) || expiresAt <= nowSeconds || expiresAt > nowSeconds + (7 * 86400) || !timingSafeStringEqual(suppliedSignature, expectedSignature)) {
    res.status(401).json({ error: "Invalid or missing link capability" });
    return false;
  }
  return true;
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

function interviewWorkflowScopeClause(requisitionAlias = "r", role = requestRole(), applicationAlias = null) {
  if (role !== "Sales - Business Development Manager") return recruiterScopeClause(requisitionAlias, role);
  const currentActorId = requestActorId();
  if (!currentActorId) return { sql: " AND 1 = 0", params: [] };
  const actor = one("SELECT email FROM users WHERE id = ? AND tenant_id = ?", currentActorId, tenantId());
  const actorEmail = String(actor?.email || "").trim().toLowerCase();
  return {
    sql: `
      AND (
        EXISTS (
        SELECT 1
        FROM service_requirements sr_sales_scope
        JOIN service_clients sc_sales_scope
          ON sc_sales_scope.id = sr_sales_scope.service_client_id
         AND sc_sales_scope.tenant_id = sr_sales_scope.tenant_id
        WHERE sr_sales_scope.tenant_id = ${requisitionAlias}.tenant_id
          AND sr_sales_scope.requisition_id = ${requisitionAlias}.id
          AND (
            CAST(json_extract(sc_sales_scope.metadata_json, '$.account_owner_user_id') AS TEXT) = CAST(? AS TEXT)
            OR CAST(json_extract(sc_sales_scope.metadata_json, '$.sales_owner_user_id') AS TEXT) = CAST(? AS TEXT)
            OR lower(COALESCE(json_extract(sc_sales_scope.metadata_json, '$.account_owner_email'), '')) = ?
            OR lower(COALESCE(json_extract(sc_sales_scope.metadata_json, '$.sales_owner_email'), '')) = ?
            OR EXISTS (
              SELECT 1
              FROM service_client_submissions scsub_sales_scope
              WHERE scsub_sales_scope.tenant_id = sr_sales_scope.tenant_id
                AND scsub_sales_scope.service_requirement_id = sr_sales_scope.id
                AND scsub_sales_scope.submitted_by = ?
            )
          )
        )
        ${applicationAlias ? `OR ${applicationAlias}.referred_by_user_id = ?` : ""}
      )
    `,
    params: [currentActorId, currentActorId, actorEmail, actorEmail, currentActorId, ...(applicationAlias ? [currentActorId] : [])]
  };
}

function timingSafeStringEqual(left, right) {
  const leftValue = String(left || "");
  const rightValue = String(right || "");
  if (!leftValue || !rightValue) return false;
  if (Buffer.byteLength(leftValue) !== Buffer.byteLength(rightValue)) return false;
  return crypto.timingSafeEqual(Buffer.from(leftValue), Buffer.from(rightValue));
}

function webhookSigningPayload(req) {
  if (req.rawBody) return req.rawBody;
  const fields = Object.entries(req.body || {}).sort(([left], [right]) => left.localeCompare(right));
  const fileDigest = req.file?.path ? sha256(readFileSync(req.file.path)) : "";
  return Buffer.from(JSON.stringify({ fields, file_sha256: fileDigest }));
}

function verifyRequiredWebhookSignature(req, { secret, provider = "webhook" } = {}) {
  if (!secret) return { required: true, verified: false, provider, reason: "secret_not_configured" };
  const rawBody = webhookSigningPayload(req);
  const digestHex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const digestBase64 = crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
  const rmmSignature = req.header("x-rmm-signature");
  const hubSignature = String(req.header("x-hub-signature-256") || "").replace(/^sha256=/, "");
  const verified = timingSafeStringEqual(rmmSignature, digestHex)
    || timingSafeStringEqual(rmmSignature, digestBase64)
    || timingSafeStringEqual(hubSignature, digestHex);
  return {
    required: true,
    verified,
    provider,
    reason: verified ? "verified" : "signature_mismatch",
    accepted_headers: ["x-rmm-signature", "x-hub-signature-256"]
  };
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
  if (!req.path.startsWith("/api/")) return next();
  const routeClass = req.path.startsWith("/api/auth/candidate")
    ? "candidate-auth"
    : ["/api/client-portal/login", "/api/client-portal/forgot-password", "/api/client-portal/reset-password"].includes(req.path)
      ? "client-auth"
    : ["/api/auth/me", "/api/auth/csrf", "/api/auth/refresh"].includes(req.path)
      ? "standard"
      : req.path.startsWith("/api/auth")
        ? "auth"
        : "standard";
  if (routeClass === "standard") return next();
  const limit = routeClass === "candidate-auth" ? 12 : routeClass === "client-auth" ? 10 : 20;
  const windowMs = 60 * 1000;
  const now = Date.now();
  const nowValue = new Date(now).toISOString();
  const resetValue = new Date(now + windowMs).toISOString();
  const accountHint = String(req.body?.email || req.body?.username || "").trim().toLowerCase();
  const key = sha256(`${routeClass}:${req.ip}:${accountHint}`);
  const bucket = one(`
    INSERT INTO security_rate_limits
      (rate_key, route_class, request_count, window_started_at, reset_at, updated_at)
    VALUES (?, ?, 1, ?, ?, ?)
    ON CONFLICT (rate_key) DO UPDATE SET
      route_class = EXCLUDED.route_class,
      request_count = CASE
        WHEN security_rate_limits.reset_at <= EXCLUDED.updated_at THEN 1
        ELSE security_rate_limits.request_count + 1
      END,
      window_started_at = CASE
        WHEN security_rate_limits.reset_at <= EXCLUDED.updated_at THEN EXCLUDED.window_started_at
        ELSE security_rate_limits.window_started_at
      END,
      reset_at = CASE
        WHEN security_rate_limits.reset_at <= EXCLUDED.updated_at THEN EXCLUDED.reset_at
        ELSE security_rate_limits.reset_at
      END,
      updated_at = EXCLUDED.updated_at
    RETURNING request_count, reset_at
  `, key, routeClass, nowValue, resetValue, nowValue);
  const requestCount = Number(bucket?.request_count || 1);
  res.setHeader("x-ratelimit-limit", String(limit));
  res.setHeader("x-ratelimit-remaining", String(Math.max(0, limit - requestCount)));
  res.setHeader("x-ratelimit-reset", String(Math.ceil(new Date(bucket?.reset_at || resetValue).getTime() / 1000)));
  if (requestCount > limit) {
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
  // The container serves the web shell as well as the API. Page assets and
  // client-side routes must load before an API session exists.
  if (!req.path.startsWith("/api/")) return next();
  const publicPaths = [
    "/api/health",
    "/api/ready",
    "/api/openapi.yaml",
    "/api/auth/me",
    "/api/auth/csrf",
    "/api/auth/staff/dev-login",
    "/api/auth/staff/password-login",
    "/api/auth/staff/setup-bootstrap",
    "/api/auth/candidate/start",
    "/api/auth/candidate/verify",
    "/api/auth/refresh",
    "/api/setup/status",
    "/api/setup/tenant"
  ];
  if (
    publicPaths.includes(req.path)
    || req.path.startsWith("/api/webhooks/")
    || req.path.startsWith("/api/candidate/ai-screening/")
  ) return next();
  const session = sessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: "Authentication required", correlation_id: req.correlationId });
  }
  req.auth = session;
  req.tenantId = session.tenant_id;
  next();
}

function requireTenantContext(req, res, next) {
  if (!req.path.startsWith("/api/")) return next();
  if (req.path.startsWith("/api/webhooks/")) return next();
  if (req.path.startsWith("/api/candidate/ai-screening/")) {
    const installedTenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
    req.tenantId = installedTenant?.id || 1;
    return requestContext.run({ tenantId: req.tenantId, actorId: null, role: "candidate" }, next);
  }
  if (!req.tenantId) {
    return res.status(403).json(apiError(req, "TENANT_CONTEXT_REQUIRED", "Valid tenant context is required"));
  }
  const staff = req.auth?.actor_type === "staff";
  const staffActor = staff ? req.auth.actor : null;
  const maintenanceSession = staffActor ? savedAdminSession(req) : null;
  const actingAsStaff = maintenanceSession?.session.tenant_id === req.tenantId && maintenanceSession.session.id !== req.auth.session_id;
  const savedAdmin = !["GET", "HEAD", "OPTIONS"].includes(req.method) ? maintenanceSession : null;
  const maintenance = savedAdmin?.session.tenant_id === req.tenantId && savedAdmin.session.id !== req.auth.session_id
    ? savedAdmin.actor : null;
  const responsible = maintenance || staffActor;
  requestContext.run({
    tenantId: req.tenantId, actorId: actorId(req), role: roleFromReq(req), actingAsStaff,
    audit: responsible ? {
      tenant_id: req.tenantId,
      actor_user_id: responsible.id || actorId(req),
      actor_name: responsible.full_name,
      actor_role: maintenance ? "Admin" : roleFromReq(req),
      acting_as_user_id: maintenance ? staffActor.id : undefined,
      acting_as_name: maintenance ? staffActor.full_name : undefined,
      correlation_id: req.correlationId,
      method: req.method
    } : null
  }, next);
}

function requireStaff(req, res, next) {
  if (req.auth?.actor_type !== "staff") return res.status(403).json(apiError(req, "STAFF_ACCESS_REQUIRED", "Staff access required"));
  next();
}

function requireCandidate(req, res, next) {
  if (req.auth?.actor_type !== "candidate") return res.status(403).json(apiError(req, "CANDIDATE_ACCESS_REQUIRED", "Candidate access required"));
  next();
}

function roleAllows(currentRole, requiredRole) {
  return Boolean(roleCompatibility[currentRole]?.has(requiredRole) || currentRole === requiredRole);
}

function requireAdmin(req, res, next) {
  if (roleFromReq(req) !== "Admin") return res.status(403).json(apiError(req, "ADMIN_ACCESS_REQUIRED", "Admin access required"));
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    const currentRole = roleFromReq(req);
    if (!roles.some((role) => roleAllows(currentRole, role))) return res.status(403).json(apiError(req, "INSUFFICIENT_ROLE_SCOPE", "Insufficient role scope"));
    next();
  };
}

const localDemoStaff = {
  "admin.aisha@acme.example": {
    full_name: "Aisha Rahman",
    external_subject: "cognito|admin.aisha",
    avatar_initials: "AR",
    roles: ["Admin"]
  },
  "dm.nadia@acme.example": {
    full_name: "Nadia Khan",
    external_subject: "cognito|dm.nadia",
    avatar_initials: "NK",
    roles: ["Divisional Manager"]
  },
  "sales.faisal@acme.example": {
    full_name: "Faisal Al-Karim",
    external_subject: "cognito|sales.faisal",
    avatar_initials: "FA",
    roles: ["Sales - Business Development Manager"]
  },
  "sales.leila@acme.example": {
    full_name: "Leila Mansour",
    external_subject: "cognito|sales.leila",
    avatar_initials: "LM",
    roles: ["Sales - Business Development Manager"]
  },
  "recruiter.omar@acme.example": {
    full_name: "Omar Siddiqui",
    external_subject: "cognito|recruiter.omar",
    avatar_initials: "OS",
    roles: ["Recruiter"]
  },
  "recruiter.priya@acme.example": {
    full_name: "Priya Menon",
    external_subject: "cognito|recruiter.priya",
    avatar_initials: "PM",
    roles: ["Recruiter"]
  },
  "recruiter.sara@acme.example": {
    full_name: "Sara Qureshi",
    external_subject: "cognito|recruiter.sara",
    avatar_initials: "SQ",
    roles: ["Recruiter"]
  }
};

const visibleDemoRoleNames = staffRoleHierarchy;

function demoRoleRows() {
  const placeholders = visibleDemoRoleNames.map(() => "?").join(", ");
  return all(
    `SELECT name FROM roles WHERE name IN (${placeholders})
     ORDER BY CASE name
       WHEN 'Admin' THEN 0
       WHEN 'Divisional Manager' THEN 1
       WHEN 'Sales - Business Development Manager' THEN 2
       WHEN 'Recruiter' THEN 3
       ELSE 4
     END`,
    ...visibleDemoRoleNames
  ).map((roleRow) => roleRow.name);
}

const employeePasswordIterations = Number(process.env.RMM_EMPLOYEE_PASSWORD_ITERATIONS || 210000);
const demoEmployeePassword = process.env.RMM_DEMO_EMPLOYEE_PASSWORD || "";

function hashEmployeePassword(password, salt = crypto.randomBytes(16).toString("hex"), iterations = employeePasswordIterations) {
  const hash = crypto.pbkdf2Sync(String(password), salt, iterations, 32, "sha256").toString("hex");
  return { hash, salt, iterations };
}

function verifyEmployeePassword(password, user) {
  if (!user?.password_hash || !user?.password_salt) return false;
  const iterations = Number(user.password_iterations || employeePasswordIterations);
  const { hash } = hashEmployeePassword(password, user.password_salt, iterations);
  const expected = Buffer.from(String(user.password_hash), "hex");
  const actual = Buffer.from(hash, "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function ensureLocalDemoStaff(email) {
  const normalizedEmail = String(email || "").toLowerCase();
  const demo = localDemoStaff[normalizedEmail];
  if (!devAuthEnabled || !demo) return null;

  const tenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (!tenant) return null;

  let user = one("SELECT id, tenant_id, status FROM users WHERE LOWER(email) = ? LIMIT 1", normalizedEmail);
  if (user) {
    update(db, "users", {
      status: "active",
      full_name: demo.full_name,
      avatar_initials: demo.avatar_initials
    }, "id = ?", [user.id]);
  } else {
    const userId = insert(db, "users", {
      tenant_id: tenant.id,
      full_name: demo.full_name,
      email: normalizedEmail,
      external_subject: demo.external_subject,
      status: "active",
      avatar_initials: demo.avatar_initials
    });
    user = { id: userId, tenant_id: tenant.id, status: "active" };
  }

  const tenantUser = one("SELECT id FROM tenant_users WHERE tenant_id = ? AND user_id = ?", tenant.id, user.id);
  if (tenantUser) {
    update(db, "tenant_users", { status: "active" }, "id = ?", [tenantUser.id]);
  } else {
    insert(db, "tenant_users", {
      tenant_id: tenant.id,
      user_id: user.id,
      company_id: null,
      country_scope: json(["UAE", "Saudi Arabia", "Qatar"]),
      status: "active",
      created_at: nowIso()
    });
  }

  demo.roles.forEach((roleName) => {
    const role = one("SELECT id FROM roles WHERE name = ?", roleName);
    if (!role) return;
    const link = one("SELECT user_id FROM user_roles WHERE user_id = ? AND role_id = ?", user.id, role.id);
    if (!link) insert(db, "user_roles", { user_id: user.id, role_id: role.id });
  });

  return one("SELECT id, tenant_id FROM users WHERE id = ? AND status = 'active'", user.id);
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
  if (key.length > 200) return res.status(400).json(apiError(req, "IDEMPOTENCY_KEY_INVALID", "Idempotency key must be 200 characters or fewer"));
  const storageKey = sha256([
    tenantId(req),
    actorId(req) || "anonymous",
    req.method,
    req.baseUrl || "",
    req.path,
    key
  ].join(":"));
  const payloadHash = sha256(JSON.stringify(req.body || {}));
  const existing = one("SELECT * FROM idempotency_keys WHERE key = ?", storageKey);
  if (existing) {
    if (existing.payload_hash !== payloadHash) return res.status(409).json(apiError(req, "IDEMPOTENCY_PAYLOAD_MISMATCH", "Idempotency key payload mismatch"));
    if (existing.status === "in_progress") return res.status(409).json(apiError(req, "IDEMPOTENCY_IN_PROGRESS", "A request with this idempotency key is still in progress"));
    const stored = parseJson(existing.response_ref, null);
    return res.status(200).json(stored ? { ...stored, idempotent_replay: true } : { idempotent_replay: true, response_ref: existing.response_ref });
  }
  insert(db, "idempotency_keys", {
    key: storageKey,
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
      }, "key = ?", [storageKey]);
    }
    return originalJson(body);
  };
  res.on("finish", () => {
    update(db, "idempotency_keys", {
      status: res.statusCode >= 200 && res.statusCode < 300 ? "succeeded" : "failed",
      response_ref: one("SELECT response_ref FROM idempotency_keys WHERE key = ?", storageKey)?.response_ref || `${req.method} ${req.originalUrl} ${res.statusCode}`
    }, "key = ?", [storageKey]);
  });
  next();
}

const dummyPasswordCredential = hashEmployeePassword(
  "invalid-account-password-placeholder",
  sha256("rmm-invalid-account-password-salt").slice(0, 32),
  employeePasswordIterations
);

function readModelCacheMiddleware(req, res, next) {
  const tenant = req.tenantId || req.auth?.tenant_id;
  const actor = req.auth?.user_id || req.auth?.candidate_id || "anonymous";
  const role = req.auth?.role || req.user?.role || "none";
  const cacheTtl = req.path === "/api/bootstrap"
    ? 30_000
    : req.path === "/api/notifications"
      ? 5_000
      : req.path === "/api/auth/me"
        ? 10_000
        : req.path === "/api/recruitment-services/dashboard"
          ? 20_000
          : 0;

  if (req.method === "GET" && cacheTtl && tenant) {
    const key = `${tenant}:${actor}:${role}:${req.originalUrl}`;
    const cached = readModelCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader("X-RMM-Cache", "HIT");
      return res.status(cached.status).json(JSON.parse(cached.body));
    }
    if (cached) readModelCache.delete(key);
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (readModelCache.size >= 500) {
          const oldestKey = readModelCache.keys().next().value;
          if (oldestKey) readModelCache.delete(oldestKey);
        }
        readModelCache.set(key, {
          status: res.statusCode,
          body: JSON.stringify(body),
          expiresAt: Date.now() + cacheTtl
        });
      }
      res.setHeader("X-RMM-Cache", "MISS");
      return originalJson(body);
    };
    return next();
  }

  if (tenant && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    res.on("finish", () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        const prefix = `${tenant}:`;
        for (const key of readModelCache.keys()) {
          if (key.startsWith(prefix)) readModelCache.delete(key);
        }
      }
    });
  }
  next();
}

function enqueue(aggregateType, aggregateId, eventType, payload) {
  const dispatchKey = `${eventType}.${aggregateType}.${aggregateId}.${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = nowIso();
  const id = insert(db, "outbox_events", {
    aggregate_type: aggregateType,
    aggregate_id: aggregateId,
    event_type: eventType,
    dispatch_key: dispatchKey,
    payload_json: json(payload),
    status: "pending",
    attempts: 0,
    available_at: createdAt,
    last_error: null,
    created_at: createdAt
  });
  publishOutboxEventToSqs({
    id,
    aggregate_type: aggregateType,
    aggregate_id: aggregateId,
    event_type: eventType,
    dispatch_key: dispatchKey,
    payload,
    created_at: createdAt
  })
    .then((result) => {
      if (!result?.published) return;
      providerCallLog(null, {
        provider_key: "aws-sqs",
        operation: "outbox.publish",
        status: "queued",
        latency_ms: 0,
        idempotency_key: dispatchKey
      });
    })
    .catch((error) => {
      providerCallLog(null, {
        provider_key: "aws-sqs",
        operation: "outbox.publish",
        status: "failed",
        latency_ms: 0,
        idempotency_key: dispatchKey,
        error_code: error.code || error.message?.slice(0, 80) || "sqs_publish_failed"
      });
    });
  return id;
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

async function sendClientRegistrationPendingEmail(req, { client, requirement = null } = {}) {
  const to = client?.primary_contact_email;
  if (!to) return { sent: false, skipped: true, reason: "missing_client_email" };
  const started = Date.now();
  const subject = "Welcome to ACME Global Hub - registration pending approval";
  const requirementLine = requirement?.requirement_code
    ? `\nInitial requisition: ${requirement.requirement_code} - ${requirement.title || "Client requirement"}`
    : "";
  const text = [
    `Welcome to ACME Global Hub, ${client.primary_contact_name || client.name}.`,
    "",
    `Your registration for ${client.name} has been received and is waiting for ACME Global Hub approval.`,
    "Our Divisional Manager will review your company profile and activate client portal access once approved.",
    requirementLine.trim(),
    "",
    "ACME Global Hub"
  ].filter(Boolean).join("\n");
  const html = `
    <p>Welcome to ACME Global Hub${client.primary_contact_name ? `, ${client.primary_contact_name}` : ""}.</p>
    <p>Your registration for <strong>${client.name}</strong> has been received and is waiting for ACME Global Hub approval.</p>
    <p>Our Divisional Manager will review your company profile and activate client portal access once approved.</p>
    ${requirement?.requirement_code ? `<p><strong>Initial requisition:</strong> ${requirement.requirement_code} - ${requirement.title || "Client requirement"}</p>` : ""}
    <p>ACME Global Hub</p>
  `;
  try {
    const delivery = await sendEmail({ to, subject, text, html });
    providerCallLog(req, {
      provider_key: "smtp-email",
      operation: "client.registration.pending_approval_email",
      status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
      latency_ms: Date.now() - started,
      error_code: delivery.reason || delivery.error || null
    });
    recordNotificationDelivery(req, {
      templateKey: "client.registration.pending_approval_email",
      providerMessageId: delivery.messageId || delivery.message_id || null,
      status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
      errorCode: delivery.reason || delivery.error || null
    });
    return delivery;
  } catch (error) {
    providerCallLog(req, {
      provider_key: "smtp-email",
      operation: "client.registration.pending_approval_email",
      status: "failed",
      latency_ms: Date.now() - started,
      error_code: error.message?.slice(0, 120) || "email_failed"
    });
    recordNotificationDelivery(req, {
      templateKey: "client.registration.pending_approval_email",
      status: "failed",
      errorCode: error.message?.slice(0, 120) || "email_failed"
    });
    return { sent: false, skipped: false, error: error.message || "email_failed" };
  }
}

async function dispatchServiceEmailOutbox({ limit = 10, req = null } = {}) {
  const rows = all(`
    SELECT *
    FROM outbox_events
    WHERE status = 'pending'
      AND available_at <= ?
      AND event_type IN (
        'service.requirement.clarification.email_queued',
        'service.client.clarification.email_queued',
        'service.client_submission.client_email_queued',
        'interview.candidate_invite.email_queued'
      )
    ORDER BY created_at ASC, id ASC
    LIMIT ?
  `, nowIso(), limit);
  const results = [];
  for (const row of rows) {
    const payload = parseJson(row.payload_json, {});
    const started = Date.now();
    try {
      if (row.event_type === "service.client_submission.client_email_queued") {
        const submission = one(`
          SELECT scs.*, sr.requisition_id, sr.service_client_id AS requirement_client_id,
                 sc.primary_contact_email, sc.status AS client_status
          FROM service_client_submissions scs
          JOIN service_requirements sr ON sr.id = scs.service_requirement_id AND sr.tenant_id = scs.tenant_id
          JOIN service_clients sc ON sc.id = scs.service_client_id AND sc.tenant_id = scs.tenant_id
          WHERE scs.id = ? AND scs.id = ?
        `, payload.submission_id, row.aggregate_id);
        if (!submission || submission.client_status !== "Active" || !submissionMatchesClient(one, submission)
          || !payload.to || normalizeEmail(payload.to) !== normalizeEmail(submission.primary_contact_email)
          || !parseJson(submission.masking_policy_json, {})?.client_portal_packet) {
          update(db, "outbox_events", { status: "failed", last_error: "Client packet recipient or access could not be verified" }, "id = ?", [row.id]);
          results.push({ id: row.id, status: "failed" });
          continue;
        }
      }
      let attachments = [];
      if (payload.attachment?.storage_path) {
        if (["vercel-blob", "s3"].includes(payload.attachment.storage_provider)) {
          const provider = documentProviderFor(payload.attachment.storage_provider);
          const object = await provider.getObject({ storagePath: payload.attachment.storage_path });
          attachments = [{
            filename: payload.attachment.name,
            content: await streamToBuffer(object.body),
            contentType: payload.attachment.type || object.contentType || "application/octet-stream"
          }];
        } else {
          attachments = [{
            filename: payload.attachment.name,
            path: payload.attachment.storage_path,
            contentType: payload.attachment.type
          }];
        }
      }
      const delivery = await sendEmail({
        to: payload.to,
        subject: payload.subject,
        text: payload.text || `${payload.note || "Please clarify the attached service requirement."}\n\nRequirement: ${payload.requirement_code || payload.requirement_id}\n\nACME Global Hub Recruitment Services`,
        html: payload.html || `<p>${String(payload.note || "Please clarify the attached service requirement.").replace(/\n/g, "<br />")}</p><p><strong>Requirement:</strong> ${payload.requirement_code || payload.requirement_id}</p><p>ACME Global Hub Recruitment Services</p>`,
        attachments
      });
      update(db, "outbox_events", {
        status: delivery.sent || delivery.skipped ? "sent" : "failed",
        attempts: Number(row.attempts || 0) + 1,
        last_error: delivery.sent || delivery.skipped ? null : JSON.stringify(delivery),
        available_at: nowIso()
      }, "id = ?", [row.id]);
      if (req) {
        providerCallLog(req, {
          provider_key: integrationRuntimeStatus().email.provider === "ses" ? "aws-ses" : "smtp-email",
          operation: row.event_type,
          status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
          latency_ms: Date.now() - started,
          idempotency_key: row.dispatch_key,
          error_code: delivery.reason || delivery.error || null
        });
      }
      recordNotificationDelivery(req, {
        templateKey: row.event_type,
        providerMessageId: delivery.messageId || delivery.message_id || null,
        status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
        errorCode: delivery.reason || delivery.error || null
      });
      results.push({ id: row.id, status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed", delivery });
    } catch (error) {
      const attempts = Number(row.attempts || 0) + 1;
      update(db, "outbox_events", {
        status: attempts >= 3 ? "failed" : "pending",
        attempts,
        last_error: error.message?.slice(0, 500) || "dispatch_failed",
        available_at: new Date(Date.now() + attempts * 60_000).toISOString()
      }, "id = ?", [row.id]);
      if (req) {
        providerCallLog(req, {
          provider_key: integrationRuntimeStatus().email.provider === "ses" ? "aws-ses" : "smtp-email",
          operation: row.event_type,
          status: "failed",
          latency_ms: Date.now() - started,
          idempotency_key: row.dispatch_key,
          error_code: error.code || error.message?.slice(0, 80) || "smtp_failed"
        });
      }
      recordNotificationDelivery(req, {
        templateKey: row.event_type,
        status: "failed",
        errorCode: error.code || error.message?.slice(0, 120) || "smtp_failed"
      });
      results.push({ id: row.id, status: "failed", error: error.message });
    }
  }
  return results;
}

async function dispatchPlannerEmailReminders({ limit = 10, req = null } = {}) {
  const rows = all(`
    SELECT *
    FROM planner_reminders
    WHERE status = 'Pending'
      AND lower(channel) = 'email'
      AND remind_at <= ?
    ORDER BY remind_at ASC, id ASC
    LIMIT ?
  `, nowIso(), limit);
  const results = [];
  for (const row of rows) {
    const payload = parseJson(row.payload_json, {});
    const to = payload.to || payload.email || payload.client_email;
    if (!to) {
      update(db, "planner_reminders", {
        status: "Skipped",
        updated_at: nowIso(),
        payload_json: json({ ...payload, skipped_reason: "missing_email_recipient" })
      }, "id = ?", [row.id]);
      results.push({ id: row.id, status: "skipped", reason: "missing_email_recipient" });
      continue;
    }
    const started = Date.now();
    try {
      const delivery = await sendEmail({
        to,
        subject: payload.subject || "ACME Global Hub reminder",
        text: [
          payload.greeting || "Hi,",
          "",
          payload.message || payload.title || "This is a reminder from ACME Global Hub.",
          payload.when ? `When: ${payload.when}` : "",
          payload.link ? `Open: ${payload.link}` : "",
          "",
          "ACME Global Hub"
        ].filter(Boolean).join("\n"),
        html: [
          `<p>${htmlEscape(payload.greeting || "Hi,")}</p>`,
          `<p>${htmlEscape(payload.message || payload.title || "This is a reminder from ACME Global Hub.")}</p>`,
          payload.when ? `<p><strong>When:</strong> ${htmlEscape(payload.when)}</p>` : "",
          payload.link ? `<p><a href="${htmlEscape(payload.link)}">Open details</a></p>` : "",
          "<p>ACME Global Hub</p>"
        ].filter(Boolean).join("")
      });
      update(db, "planner_reminders", {
        status: delivery.sent || delivery.skipped ? "Sent" : "Failed",
        updated_at: nowIso(),
        payload_json: json({ ...payload, delivery })
      }, "id = ?", [row.id]);
      if (req) {
        providerCallLog(req, {
          provider_key: "smtp-email",
          operation: "planner.reminder.email",
          status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
          latency_ms: Date.now() - started,
          error_code: delivery.reason || delivery.error || null
        });
      }
      recordNotificationDelivery(req, {
        templateKey: "planner.reminder.email",
        providerMessageId: delivery.messageId || delivery.message_id || null,
        status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
        errorCode: delivery.reason || delivery.error || null
      });
      results.push({ id: row.id, status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed", delivery });
    } catch (error) {
      update(db, "planner_reminders", {
        status: "Failed",
        updated_at: nowIso(),
        payload_json: json({ ...payload, error: error.message?.slice(0, 300) || "email_failed" })
      }, "id = ?", [row.id]);
      if (req) {
        providerCallLog(req, {
          provider_key: "smtp-email",
          operation: "planner.reminder.email",
          status: "failed",
          latency_ms: Date.now() - started,
          error_code: error.code || error.message?.slice(0, 80) || "smtp_failed"
        });
      }
      recordNotificationDelivery(req, {
        templateKey: "planner.reminder.email",
        status: "failed",
        errorCode: error.code || error.message?.slice(0, 120) || "smtp_failed"
      });
      results.push({ id: row.id, status: "failed", error: error.message });
    }
  }
  return results;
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
  all("SELECT a.stage, COUNT(*) AS count FROM applications a JOIN candidates c ON c.id = a.candidate_id AND c.tenant_id = a.tenant_id WHERE a.requisition_id = ? AND a.tenant_id = ? AND a.status != 'Removed' AND c.directory_archived_at IS NULL GROUP BY a.stage", requisitionId, tenantId())
    .forEach((row) => {
      counts[row.stage] = row.count;
    });
  return counts;
}

const requisitionOriginJoin = `
    LEFT JOIN (
      SELECT sr1.id, sr1.tenant_id, sr1.requisition_id, sr1.requirement_code, sr1.service_client_id
      FROM service_requirements sr1
      JOIN (
        SELECT tenant_id, requisition_id, MAX(id) AS id
        FROM service_requirements
        WHERE requisition_id IS NOT NULL
        GROUP BY tenant_id, requisition_id
      ) latest_sr ON latest_sr.id = sr1.id
    ) sr_origin ON sr_origin.requisition_id = r.id AND sr_origin.tenant_id = r.tenant_id
    LEFT JOIN service_clients sc_origin ON sc_origin.id = sr_origin.service_client_id
`;

const requisitionAssignmentJoin = `
    LEFT JOIN (
      SELECT sra1.*
      FROM service_recruiter_assignments sra1
      JOIN (
        SELECT tenant_id, requisition_id, MAX(id) AS id
        FROM service_recruiter_assignments
        WHERE requisition_id IS NOT NULL
        GROUP BY tenant_id, requisition_id
      ) latest_sra ON latest_sra.id = sra1.id
    ) sra_origin ON sra_origin.requisition_id = r.id AND sra_origin.tenant_id = r.tenant_id
    LEFT JOIN users sra_primary ON sra_primary.id = sra_origin.primary_recruiter_id
`;

function requisitionRows(role = requestRole()) {
  const scope = recruiterScopeClause("r", role);
  return all(`
    SELECT r.*, p.title, p.grade, p.band, p.headcount,
           d.name AS department, d.cost_center,
           l.city, l.country, l.timezone,
           hm.full_name AS hiring_manager,
           rec.full_name AS recruiter,
           sr_origin.id AS service_requirement_id,
           sr_origin.requirement_code AS service_requirement_code,
           sc_origin.name AS service_client_name,
           sc_origin.client_code AS service_client_code,
           sra_origin.id AS service_assignment_id,
           sra_origin.status AS service_assignment_status,
           sra_origin.priority AS service_assignment_priority,
           sra_origin.target_closure_date AS service_assignment_due_date,
           sra_primary.full_name AS service_assignment_recruiter,
           COALESCE(
             sra_primary.full_name,
             json_extract(sc_origin.metadata_json, '$.sales_owner_name'),
             json_extract(sc_origin.metadata_json, '$.account_owner_name'),
             rec.full_name
           ) AS operational_owner,
           CASE
             WHEN sra_origin.id IS NOT NULL
               THEN CASE
                 WHEN lower(COALESCE(
                   json_extract(sra_origin.recommendation_json, '$.owner_type'),
                   json_extract(sra_origin.recommendation_json, '$.assignment_mode'),
                   'recruiter'
                 )) IN ('sales', 'sales_owner', 'sales_self')
                   THEN 'Sales owner'
                 ELSE 'Recruiter owner'
               END
             WHEN sr_origin.id IS NOT NULL
               AND COALESCE(
                 json_extract(sc_origin.metadata_json, '$.sales_owner_name'),
                 json_extract(sc_origin.metadata_json, '$.account_owner_name')
               ) IS NOT NULL
               THEN 'Sales owner'
             ELSE 'Recruiter owner'
           END AS operational_owner_role
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users hm ON hm.id = r.hiring_manager_id
    JOIN users rec ON rec.id = r.recruiter_id
    ${requisitionOriginJoin}
    ${requisitionAssignmentJoin}
    WHERE r.tenant_id = ?
      ${scope.sql}
    ORDER BY CASE r.status WHEN 'Open' THEN 1 WHEN 'Pending Approval' THEN 2 ELSE 3 END, r.target_start_date
  `, tenantId(), ...scope.params);
}

function requisitionDto(row) {
  const submitted = one("SELECT COUNT(*) AS count FROM applications WHERE requisition_id = ? AND tenant_id = ?", row.id, tenantId()).count;
  const pending = one(`
    SELECT *, COUNT(*) OVER () AS pending_count FROM requisition_approvals
    WHERE requisition_id = ? AND status = 'Pending' ORDER BY step_order, id LIMIT 1
  `, row.id);
  const pendingAssignees = pending ? requisitionStageAssignees(row, pending) : [];
  const daysOpen = Math.max(1, Math.ceil((Date.now() - new Date(row.created_at).getTime()) / 86400000));
  const slaRisk = row.status === "Open" && daysOpen >= row.sla_days * 0.75;
  return {
    ...row,
    approval_route: parseJson(row.approval_route, []),
    required_skills: parseJson(row.required_skills_json, []),
    nice_to_have: parseJson(row.nice_to_have_json, []),
    stage_counts: stageCounts(row.id),
    submitted_candidates: submitted,
    pending_approvals: pending?.pending_count || 0,
    pending_approval_role: pending?.approver_role,
    pending_approval_step: pending?.step_order,
    pending_approval_owner: pendingAssignees.map((user) => user.full_name).join(", "),
    can_decide_approval: canDecideRequisitionStep(row, pending, requestRole(), requestActorId(), pendingAssignees),
    days_open: daysOpen,
    is_client_origin: Boolean(row.service_requirement_id),
    requisition_origin: row.service_requirement_id ? "Client side" : "Internal",
    service_assignment: row.service_assignment_id ? {
      id: row.service_assignment_id,
      status: row.service_assignment_status,
      priority: row.service_assignment_priority,
      due_date: row.service_assignment_due_date,
      recruiter: row.service_assignment_recruiter,
      owner: row.operational_owner,
      owner_role: row.operational_owner_role
    } : null,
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
           rec.full_name AS recruiter,
           sr_origin.id AS service_requirement_id,
           sr_origin.requirement_code AS service_requirement_code,
           sc_origin.name AS service_client_name,
           sc_origin.client_code AS service_client_code
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users hm ON hm.id = r.hiring_manager_id
    JOIN users rec ON rec.id = r.recruiter_id
    ${requisitionOriginJoin}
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
    id: row.application_id || row.id,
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
    candidate: candidateDto({ ...row, id: row.candidate_id }, role)
  };
}

function requisitionDetail(id, role) {
  if (!recruiterCanAccessRequisition(id, role)) return null;
  const row = one(`
    SELECT r.*, p.title, p.grade, p.band, p.headcount,
           d.name AS department, d.cost_center,
           l.city, l.country, l.timezone,
           hm.full_name AS hiring_manager,
           rec.full_name AS recruiter,
           sr_origin.id AS service_requirement_id,
           sr_origin.requirement_code AS service_requirement_code,
           sc_origin.name AS service_client_name,
           sc_origin.client_code AS service_client_code,
           sra_origin.id AS service_assignment_id,
           sra_origin.status AS service_assignment_status,
           sra_origin.priority AS service_assignment_priority,
           sra_origin.target_closure_date AS service_assignment_due_date,
           sra_primary.full_name AS service_assignment_recruiter
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users hm ON hm.id = r.hiring_manager_id
    JOIN users rec ON rec.id = r.recruiter_id
    ${requisitionOriginJoin}
    ${requisitionAssignmentJoin}
    WHERE r.id = ? AND r.tenant_id = ?
  `, id, tenantId());
  if (!row) return null;
  const submissionClient = requisitionClientTarget(one, tenantId(), row.id);
  const applications = all(`
    SELECT a.id AS application_id, a.*, c.*, a.source AS application_source, (
      SELECT doc.id FROM candidate_documents doc
      WHERE doc.candidate_id = c.id AND lower(doc.category) IN ('cv', 'resume')
      ORDER BY doc.created_at DESC, doc.id DESC LIMIT 1
    ) AS resume_document_id, EXISTS (
      SELECT 1
      FROM service_submission_candidates ssc
      JOIN service_client_submissions scs ON scs.id = ssc.service_client_submission_id AND scs.tenant_id = ssc.tenant_id
      JOIN service_requirements sr ON sr.id = scs.service_requirement_id AND sr.tenant_id = scs.tenant_id
      WHERE ssc.application_id = a.id AND ssc.tenant_id = a.tenant_id
        AND sr.requisition_id = a.requisition_id AND sr.service_client_id = scs.service_client_id
        AND scs.service_client_id = ?
        AND json_extract(scs.masking_policy_json, '$.client_portal_packet') IS NOT NULL
    ) AS has_client_packet
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id AND c.tenant_id = a.tenant_id
    WHERE a.requisition_id = ? AND a.tenant_id = ? AND a.status != 'Removed' AND c.directory_archived_at IS NULL
    ORDER BY a.score DESC
  `, submissionClient?.id || null, row.id, tenantId()).map((appRow) => ({
    ...applicationDto(appRow, role),
    source: appRow.application_source,
    resume_document_id: appRow.resume_document_id,
    client_submission_needs_retry: appRow.status === "Client Submitted" && !appRow.has_client_packet
  }));

  return {
    ...requisitionDto(row),
    submission_client: submissionClient && canReadClientRequirementPacket(
      clientRequirementPacketRow(submissionClient.requirement_id, tenantId()), role, requestActorId()
    ) ? { name: submissionClient.name, status: submissionClient.status } : null,
    client_requirement: row.service_requirement_id
      ? readClientRequirementPacket(row.service_requirement_id, role, requestActorId())
      : null,
    approvals: all(`
      SELECT ra.*, u.full_name AS approver_name, u.avatar_initials
      FROM requisition_approvals ra
      LEFT JOIN users u ON u.id = ra.approver_user_id AND u.tenant_id = ?
      WHERE ra.requisition_id = ?
      ORDER BY ra.step_order
    `, row.tenant_id, row.id).map((step) => {
      if (["Approved", "Rejected"].includes(step.status)) return step;
      return { ...step, approver_name: requisitionStageAssignees(row, step).map((user) => user.full_name).join(", ") };
    }),
    postings: all("SELECT jp.* FROM job_postings jp JOIN requisitions r ON r.id = jp.requisition_id WHERE jp.requisition_id = ? AND r.tenant_id = ? ORDER BY channel", row.id, tenantId()),
    applications,
    interviews: all(`
      SELECT i.*, a.requisition_id, c.full_name AS candidate_name
      FROM interviews i
      JOIN applications a ON a.id = i.application_id
      JOIN candidates c ON c.id = a.candidate_id
      WHERE a.requisition_id = ? AND a.tenant_id = ? AND c.directory_archived_at IS NULL
      ORDER BY i.scheduled_start
    `, row.id, tenantId()),
    offers: all(`
      SELECT o.*, c.full_name AS candidate_name
      FROM offers o
      JOIN applications a ON a.id = o.application_id
      JOIN candidates c ON c.id = a.candidate_id
      WHERE a.requisition_id = ? AND a.tenant_id = ? AND c.directory_archived_at IS NULL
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
      WHERE c.directory_archived_at IS NULL
        AND pt.application_id IN (SELECT id FROM applications WHERE requisition_id = ? AND tenant_id = ?)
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
      WHERE a.requisition_id = ? AND a.tenant_id = ? AND c.directory_archived_at IS NULL
      ORDER BY ae.created_at DESC
      LIMIT 12
    `, row.id, tenantId())
  };
}

function screeningStatusForApplication(application) {
  const stage = String(application.stage || "");
  const status = String(application.status || "");
  const aiTestStatus = String(application.ai_screening_test_status || "").toLowerCase();
  if (status.toLowerCase().includes("rejected")) return "Rejected";
  if (status.toLowerCase().includes("hold")) return "On hold";
  if (stage === "Applied") return "New CV";
  if (stage === "Screening" && aiTestStatus === "completed") return "AI test completed";
  if (stage === "Screening" && aiTestStatus) return `AI test ${aiTestStatus}`;
  if (stage === "Screening") return "AI test pending assignment";
  if (stage === "HM Review") return "HR review";
  if (stage === "Interview") return "L1 interview";
  if (stage === "Offer") return "Offer stage";
  if (stage === "Pre-boarding") return "Pre-boarding";
  if (stage === "Hired") return "Joined";
  return status || stage || "Not screened";
}

const candidateDirectoryHandoffStatuses = [
  "Submitted to Sales",
  "Submitted to Client Submissions",
  "Client Submitted",
  "Submitted to Client",
  "Client Review"
];

function candidateRows(role, { limit = 100, offset = 0, candidateId = null, includeArchived = false } = {}) {
  update(db, "applications", {
    status: "Rejected",
    updated_at: nowIso()
  }, `tenant_id = ?
    AND status NOT IN ('Rejected', 'Closed', 'Withdrawn', 'Client Rejected', 'Removed', 'Hired', 'Joined')
    AND (
      SELECT i.outcome
      FROM interviews i
      WHERE i.application_id = applications.id
      ORDER BY i.scheduled_start DESC, i.id DESC
      LIMIT 1
    ) = 'Rejected'`, [tenantId()]);
  const candidates = all(`
    SELECT c.*
    FROM candidates c
    WHERE c.tenant_id = ?
      ${includeArchived ? "" : "AND c.directory_archived_at IS NULL"}
      ${candidateId == null ? "" : "AND c.id = ?"}
    ORDER BY c.last_activity_at DESC, c.full_name
    LIMIT ? OFFSET ?
  `, tenantId(), ...(candidateId == null ? [] : [candidateId]), Math.min(Math.max(Number(limit) || 100, 1), 200), Math.max(Number(offset) || 0, 0));
  if (!candidates.length) return [];

  const applicationMap = new Map(candidates.map((candidate) => [candidate.id, []]));
  const candidateIds = candidates.map((candidate) => candidate.id);
  const chunkSize = 250;
  for (let index = 0; index < candidateIds.length; index += chunkSize) {
    const chunk = candidateIds.slice(index, index + chunkSize);
    const placeholders = chunk.map(() => "?").join(", ");
    all(`
      SELECT a.id, a.candidate_id, a.requisition_id, a.stage, a.score, a.status, a.submitted_at,
             r.req_code, r.recruiter_id, rec.full_name AS assigned_recruiter,
             p.title AS requisition_title, a.updated_at,
             (SELECT cd.reason_code FROM candidate_dispositions cd WHERE cd.application_id = a.id ORDER BY cd.created_at DESC, cd.id DESC LIMIT 1) AS disposition_code,
             (SELECT cd.reason_text FROM candidate_dispositions cd WHERE cd.application_id = a.id ORDER BY cd.created_at DESC, cd.id DESC LIMIT 1) AS disposition_reason,
             (SELECT cd.reusable FROM candidate_dispositions cd WHERE cd.application_id = a.id ORDER BY cd.created_at DESC, cd.id DESC LIMIT 1) AS reusable
      FROM applications a
      JOIN requisitions r ON r.id = a.requisition_id
      LEFT JOIN users rec ON rec.id = r.recruiter_id
      JOIN positions p ON p.id = r.position_id
      WHERE a.candidate_id IN (${placeholders}) AND a.tenant_id = ?
        AND a.status != 'Removed'
      ORDER BY a.updated_at DESC
    `, ...chunk, tenantId()).forEach((application) => {
      const rows = applicationMap.get(application.candidate_id);
      if (!rows) return;
      rows.push({
        id: application.id,
        requisition_id: application.requisition_id,
        stage: application.stage,
        score: application.score,
        status: application.status,
        submitted_at: application.submitted_at,
        req_code: application.req_code,
        recruiter_id: application.recruiter_id,
        assigned_recruiter: application.assigned_recruiter,
        requisition_title: application.requisition_title,
        screening_status: screeningStatusForApplication(application),
        disposition_code: application.disposition_code || null,
        disposition_reason: application.disposition_reason || null,
        reusable: application.reusable === null || application.reusable === undefined ? null : Boolean(application.reusable),
        can_act: role !== "Recruiter" || recruiterCanAccessRequisition(application.requisition_id, role)
      });
    });
  }

  return candidates.map((candidate) => {
    const applications = applicationMap.get(candidate.id) || [];
    const liveApplications = applications.filter((application) => !["Rejected", "Closed", "Withdrawn", "Client Rejected", "Removed"].includes(application.status));
    const primaryApplication = liveApplications[0] || null;
    const clientSubmitted = liveApplications.some((application) => ["Client Submitted", "Submitted to Client", "Client Review"].includes(application.status));
    const hired = applications.some((application) => application.stage === "Hired" || ["Hired", "Joined"].includes(application.status));
    const terminal = hired || clientSubmitted;
    const ownedByCurrentRecruiter = role !== "Recruiter" || Boolean(primaryApplication?.can_act);
    const workflowStatus = hired
      ? "Hired"
      : clientSubmitted
        ? "Submitted to Client"
        : primaryApplication?.screening_status || (liveApplications.length ? "Assigned" : "Available");
    return {
      ...candidateDto(candidate, role),
      source: candidate.source,
      directory_archived_at: candidate.directory_archived_at,
      source_ref: candidate.source_ref,
      last_activity_at: candidate.last_activity_at,
      screening_status: workflowStatus,
      applications,
      workflow_control: {
        status: workflowStatus,
        assigned: liveApplications.length > 0,
        terminal,
        can_act: !terminal && (!liveApplications.length || ownedByCurrentRecruiter),
        assigned_recruiter: primaryApplication?.assigned_recruiter || null,
        reason: terminal
          ? `${workflowStatus} is a final locked workflow state.`
          : liveApplications.length && !ownedByCurrentRecruiter
            ? `Assigned to ${primaryApplication?.assigned_recruiter || "another recruiter"} on ${primaryApplication?.req_code || "an active requisition"}.`
            : liveApplications.length
              ? `Assigned to you on ${primaryApplication?.req_code}.`
              : applications.length
                ? "Previous application closed. Available for a new requisition."
                : "Available for assignment."
      }
    };
  });
}

function interviewRows(role = "Recruiter", { limit = 100, offset = 0, interviewId = null, historyCandidateId = null } = {}) {
  const scope = interviewWorkflowScopeClause("r", role, "a");
  const rows = all(`
    SELECT i.*, c.full_name AS candidate_name, c.email_normalized AS candidate_email,
           a.candidate_id, a.requisition_id, a.stage, a.score, r.req_code, p.title AS requisition_title,
           recruiter.full_name AS recruiter_name,
           (SELECT COUNT(*) FROM interview_panelists ip WHERE ip.interview_id = i.id) AS panelist_count,
           (SELECT COUNT(*) FROM scorecards sc WHERE sc.interview_id = i.id) AS scorecard_count,
           (SELECT ROUND(AVG(sc.overall)) FROM scorecards sc WHERE sc.interview_id = i.id) AS scorecard_average,
           (SELECT MAX(sc.submitted_at) FROM scorecards sc WHERE sc.interview_id = i.id) AS last_feedback_at,
           (
             SELECT ar.score
             FROM ai_agent_runs ar
             WHERE ar.application_id = a.id
               AND ar.agent_type = 'ai_technical_interview'
               AND ar.score IS NOT NULL
             ORDER BY ar.updated_at DESC, ar.id DESC
             LIMIT 1
           ) AS ai_interview_score,
           hm.full_name AS hiring_manager
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    LEFT JOIN users hm ON hm.id = r.hiring_manager_id
    LEFT JOIN users recruiter ON recruiter.id = r.recruiter_id
    WHERE r.tenant_id = ?
      ${historyCandidateId === null ? "AND c.directory_archived_at IS NULL" : "AND c.id = ?"}
      ${scope.sql}
      ${interviewId === null ? "" : "AND i.id = ?"}
    ORDER BY i.scheduled_start, i.id
    LIMIT ? OFFSET ?
  `, tenantId(), ...(historyCandidateId === null ? [] : [historyCandidateId]), ...scope.params, ...(interviewId === null ? [] : [interviewId]), Math.min(Math.max(Number(limit) || 100, 1), 200), Math.max(Number(offset) || 0, 0));
  if (!rows.length) return rows;
  const namesByInterview = new Map();
  const placeholders = rows.map(() => "?").join(", ");
  for (const panelist of all(`
    SELECT ip.interview_id, u.full_name
    FROM interview_panelists ip
    JOIN users u ON u.id = ip.user_id AND u.tenant_id = ?
    WHERE ip.interview_id IN (${placeholders})
    ORDER BY u.full_name
  `, tenantId(), ...rows.map(({ id }) => id))) {
    const names = namesByInterview.get(panelist.interview_id) || [];
    names.push(panelist.full_name);
    namesByInterview.set(panelist.interview_id, names);
  }
  return rows.map((interview) => ({
    ...interview,
    candidate_email: canSeeCandidateContact(role) ? interview.candidate_email : maskEmail(interview.candidate_email),
    interviewers: namesByInterview.get(interview.id) || [],
    ...(interviewId === null ? {} : {
      feedback: all(`
        SELECT sc.id, sc.overall, sc.comments, sc.submitted_at, u.full_name AS interviewer
        FROM scorecards sc JOIN users u ON u.id = sc.submitted_by_user_id AND u.tenant_id = ?
        WHERE sc.interview_id = ?
        ORDER BY sc.submitted_at DESC, sc.id DESC
      `, tenantId(), interview.id)
    })
  }));
}

function interviewsNeedingScheduling(role) {
  const scope = interviewWorkflowScopeClause("r", role, "a");
  return all(`
    SELECT a.id AS application_id, c.id AS candidate_id, c.full_name AS candidate_name, r.req_code, p.title AS requisition_title
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE a.tenant_id = ? AND r.tenant_id = ? AND a.stage = 'Interview' AND c.directory_archived_at IS NULL
      AND a.status NOT IN ('Rejected', 'Closed', 'Withdrawn', 'Client Rejected', 'Removed', 'Hired', 'Joined')
      ${scope.sql}
      AND NOT EXISTS (
        SELECT 1 FROM interviews i WHERE i.application_id = a.id
          AND i.outcome NOT IN ('Cancelled', 'Draft', 'Pending', 'Needs Scheduling')
      )
    ORDER BY a.updated_at DESC, a.id DESC
  `, tenantId(), tenantId(), ...scope.params);
}

function interviewSummary(role) {
  const scope = interviewWorkflowScopeClause("r", role, "a");
  return one(`
    SELECT
      COUNT(CASE WHEN i.outcome = 'Scheduled' THEN 1 END) AS scheduled,
      COUNT(CASE WHEN i.outcome IN ('Passed', 'Rejected', 'Completed', 'AI scorecard ready', 'AI voice scorecard ready') THEN 1 END) AS completed,
      COUNT(CASE WHEN i.outcome = 'Feedback due' OR (i.outcome = 'Scheduled' AND i.scheduled_end <= ?
        AND (SELECT COUNT(*) FROM scorecards sc WHERE sc.interview_id = i.id)
          < GREATEST(1, (SELECT COUNT(*) FROM interview_panelists ip WHERE ip.interview_id = i.id))) THEN 1 END) AS pending_feedback,
      COUNT(CASE WHEN i.outcome = 'Cancelled' THEN 1 END) AS cancelled
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    WHERE r.tenant_id = ? AND c.directory_archived_at IS NULL ${scope.sql}
  `, nowIso(), tenantId(), ...scope.params);
}

function offerRows(role = "Recruiter", { historyCandidateId = null } = {}) {
  const scope = recruiterScopeClause("r", role);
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
      ${historyCandidateId === null ? "AND c.directory_archived_at IS NULL" : "AND c.id = ?"}
      ${scope.sql}
    ORDER BY o.created_at DESC
  `, tenantId(), ...(historyCandidateId === null ? [] : [historyCandidateId]), ...scope.params).map((offer) => maskOfferRecord({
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

function preboardingRows(role = "Recruiter", { historyCandidateId = null } = {}) {
  const scope = recruiterScopeClause("r", role);
  return all(`
    SELECT pt.*, c.full_name AS candidate_name, c.email_normalized AS candidate_email,
           a.stage, r.req_code, p.title AS requisition_title
    FROM preboarding_tasks pt
    JOIN candidates c ON c.id = pt.candidate_id
    LEFT JOIN applications a ON a.id = pt.application_id
    LEFT JOIN requisitions r ON r.id = a.requisition_id
    LEFT JOIN positions p ON p.id = r.position_id
    WHERE c.tenant_id = ?
      ${historyCandidateId === null ? "AND c.directory_archived_at IS NULL" : "AND c.id = ?"}
      ${scope.sql}
    ORDER BY pt.due_date, pt.category
  `, tenantId(), ...(historyCandidateId === null ? [] : [historyCandidateId]), ...scope.params).map((task) => ({
    ...task,
    candidate_email: canSeeCandidateContact(role) ? task.candidate_email : maskEmail(task.candidate_email),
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
  `, tenantId()).map((posting) => ({
    ...posting,
    content: parseJson(posting.content_json, {}),
    provider_state: jobBoardState(posting.channel)
  }));
}

const jobPostingChannels = ["Career Site", "Internal Jobs", "LinkedIn", "Bayt", "Agencies"];

function jobBoardState(channel) {
  if (channel === "Career Site") return { status: "connected", mode: "local", publishable: true, label: "Connected local career site" };
  if (channel === "Internal Jobs") return { status: "connected", mode: "local", publishable: true, label: "Connected internal workspace" };
  if (channel === "Agencies") return { status: "handoff", mode: "outbox", publishable: false, label: "Agency handoff via audited outbox" };
  const configured = channel === "LinkedIn"
    ? [process.env.LINKEDIN_CLIENT_ID, process.env.LINKEDIN_CLIENT_SECRET, process.env.LINKEDIN_ORGANIZATION_ID].every(Boolean)
    : [process.env.BAYT_API_KEY, process.env.BAYT_EMPLOYER_ID].every(Boolean);
  return configured
    ? { status: "degraded", mode: "adapter_unavailable", publishable: false, label: "Credentials configured; publishing adapter unavailable" }
    : { status: "not_configured", mode: "disabled", publishable: false, label: "Provider not configured" };
}

function postingDraftContent(requisition) {
  const required = parseJson(requisition.required_skills_json, []);
  const nice = parseJson(requisition.nice_to_have_json, []);
  return {
    title: requisition.title,
    summary: requisition.jd_summary || `${requisition.title} opportunity with ACME Global Hub in ${requisition.city}, ${requisition.country}.`,
    responsibilities: [],
    requirements: required,
    preferred_qualifications: nice,
    benefits: [],
    employment_type: requisition.employment_type,
    work_mode: requisition.work_mode,
    location: [requisition.city, requisition.country].filter(Boolean).join(", "),
    show_salary: false,
    salary: requisition.budget_min && requisition.budget_max
      ? { min: requisition.budget_min, max: requisition.budget_max, currency: requisition.currency }
      : null
  };
}

function channelRecommendations(requisition) {
  const text = `${requisition.title} ${requisition.jd_summary || ""} ${requisition.required_skills_json || ""}`.toLowerCase();
  const specialist = /(engineer|developer|architect|data|security|cloud|sap|oracle|ai|technology)/.test(text);
  const gcc = /(uae|saudi|qatar|oman|bahrain|kuwait)/i.test(requisition.country || "");
  const urgent = Number(requisition.sla_days || 30) <= 15;
  return jobPostingChannels.map((channel) => {
    let recommended = channel === "Career Site" || channel === "Internal Jobs";
    let reason = channel === "Career Site" ? "Owned public source with full attribution" : "Visible to eligible internal talent";
    if (channel === "LinkedIn") { recommended = specialist; reason = specialist ? "Professional or specialist role" : "Optional professional reach"; }
    if (channel === "Bayt") { recommended = gcc; reason = gcc ? "Role is located in the GCC/MENA market" : "Optional regional reach"; }
    if (channel === "Agencies") { recommended = urgent || specialist; reason = urgent ? "Short hiring SLA benefits from agency reach" : specialist ? "Specialist sourcing may need agency support" : "Use when direct sourcing is insufficient"; }
    return { channel, recommended, reason, provider: jobBoardState(channel) };
  });
}

function jobPostingsPayload() {
  const eligibleRequisitions = requisitionRows(requestRole())
    .filter((row) => row.status === "Open")
    .map((row) => ({ ...requisitionDto(row), channel_recommendations: channelRecommendations(row) }));
  return {
    postings: jobPostingRows(),
    channels: jobPostingChannels,
    eligible_requisitions: eligibleRequisitions,
    provider_states: Object.fromEntries(jobPostingChannels.map((channel) => [channel, jobBoardState(channel)])),
    publishing_policy: { requires_approved_requisition: true, locale_review_required: true, webhook_outbox: "job.posting.requested" }
  };
}

function careerJobRows() {
  const installedTenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (!installedTenant) return [];
  return all(`
    SELECT jp.id AS posting_id, jp.requisition_id, jp.locale, jp.url, jp.source_tag, jp.posted_at, jp.content_json, jp.expires_at,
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
      AND (jp.expires_at IS NULL OR jp.expires_at > ?)
      AND r.status NOT IN ('Cancelled', 'Closed')
    ORDER BY jp.posted_at DESC, r.target_start_date
  `, installedTenant.id, nowIso()).map((job) => {
    const content = parseJson(job.content_json, {});
    return {
      ...job,
      title: content.title || job.title,
      jd_summary: content.summary || job.jd_summary,
      employment_type: content.employment_type || job.employment_type,
      work_mode: content.work_mode || job.work_mode,
      display_location: content.location || [job.city, job.country].filter(Boolean).join(", "),
      responsibilities: content.responsibilities || [],
      benefits: content.benefits || [],
      required_skills: content.requirements || parseJson(job.required_skills_json, []),
      nice_to_have: content.preferred_qualifications || parseJson(job.nice_to_have_json, []),
      budget_min: content.show_salary ? job.budget_min : null,
      budget_max: content.show_salary ? job.budget_max : null,
      apply_url: job.url || `/#careers/${job.posting_id}`
    };
  });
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

function recordAutomaticCvCollectorSnapshot({ tenantIdValue, requisitionId, intakeSource = "Application intake" }) {
  const requisition = one(`
    SELECT r.*, p.title
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    WHERE r.id = ? AND r.tenant_id = ?
  `, requisitionId, tenantIdValue);
  if (!requisition) return null;
  const requiredSkills = parseJson(requisition.required_skills_json, []);
  const niceToHave = parseJson(requisition.nice_to_have_json, []);
  const applications = all(`
    SELECT a.*, c.full_name, c.source AS candidate_source, c.resume_blob_id,
           (SELECT COUNT(*) FROM candidate_documents cd WHERE cd.candidate_id = c.id) AS document_count,
           (SELECT rf.action FROM recommendation_feedback rf WHERE rf.application_id = a.id ORDER BY rf.created_at DESC, rf.id DESC LIMIT 1) AS collector_action,
           (SELECT rf.reason FROM recommendation_feedback rf WHERE rf.application_id = a.id ORDER BY rf.created_at DESC, rf.id DESC LIMIT 1) AS collector_reason
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.tenant_id = ? AND a.requisition_id = ? AND a.status != 'Removed' AND c.directory_archived_at IS NULL
    ORDER BY a.submitted_at DESC, a.id DESC
  `, tenantIdValue, requisitionId);
  if (!applications.length) return null;

  const candidates = applications.map((application) => {
    const score = Math.round(Number(application.score || 0));
    const cvAttached = Boolean(application.resume_blob_id) || Number(application.document_count || 0) > 0;
    const reviewFlags = parseJson(application.knockout_flags_json, []);
    const bucket = !cvAttached
      ? "Needs CV"
      : reviewFlags.length || score < 75
        ? (score >= 50 ? "Recruiter Review" : "Limited Match")
        : "Strong Match";
    const humanDecision = application.collector_action === "accepted_for_screening"
      ? "Accepted"
      : application.collector_action === "rejected_by_human"
        ? "Rejected"
        : null;
    return {
      application_id: Number(application.id),
      candidate_id: Number(application.candidate_id),
      requisition_id: Number(requisitionId),
      candidate_name: application.full_name,
      source: application.source || application.candidate_source || "Unknown",
      stage: application.stage,
      score,
      confidence: null,
      bucket,
      cv_attached: cvAttached,
      document_count: Math.max(Number(application.document_count || 0), application.resume_blob_id ? 1 : 0),
      matched_skills: parseJson(application.matched_skills_json, []),
      missing_skills: parseJson(application.missing_skills_json, []),
      review_flags: reviewFlags,
      review_summary: "Automatically collected from the attributed application source and compared with the requisition JD at intake.",
      strengths: parseJson(application.matched_skills_json, []),
      risks: reviewFlags,
      human_decision: humanDecision,
      decision_reason: application.collector_reason || null,
      recruiter_next_step: bucket === "Strong Match"
        ? "Confirm acceptance into recruiter screening"
        : "Review the CV and JD evidence, then accept or reject with a reason"
    };
  });
  const buckets = {
    strong_match: candidates.filter((candidate) => candidate.bucket === "Strong Match"),
    recruiter_review: candidates.filter((candidate) => candidate.bucket === "Recruiter Review"),
    limited_match: candidates.filter((candidate) => candidate.bucket === "Limited Match"),
    needs_cv: candidates.filter((candidate) => candidate.bucket === "Needs CV")
  };
  const sourceBreakdown = [...new Set(candidates.map((candidate) => candidate.source))].map((source) => ({
    source,
    applications: candidates.filter((candidate) => candidate.source === source).length
  }));
  const averageScore = Math.round(candidates.reduce((sum, candidate) => sum + candidate.score, 0) / Math.max(1, candidates.length));
  const externalWebhookConfigured = Boolean(process.env.RMM_JOB_BOARD_WEBHOOK_SECRET || process.env.RMM_WEBHOOK_SECRET);
  const result = {
    requisition: {
      id: Number(requisition.id),
      req_code: requisition.req_code,
      title: requisition.title,
      jd_summary: requisition.jd_summary,
      required_skills: requiredSkills,
      nice_to_have: niceToHave
    },
    summary: {
      cvs_collected: candidates.filter((candidate) => candidate.cv_attached).length,
      profiles_reviewed: candidates.length,
      strong_matches: buckets.strong_match.length,
      recruiter_review: buckets.recruiter_review.length,
      limited_matches: buckets.limited_match.length,
      missing_cv: buckets.needs_cv.length,
      average_score: averageScore
    },
    thresholds: { strong_match_score: 75, review_score: 50 },
    buckets,
    source_breakdown: sourceBreakdown,
    intake: {
      automatic: true,
      trigger_source: intakeSource,
      career_site: { status: "connected", mode: "direct_application_intake" },
      job_board_webhook: {
        status: externalWebhookConfigured ? "configured" : "configuration_required",
        mode: "signed_inbound_webhook",
        supported_attribution: ["LinkedIn", "Bayt", "Agency", "Referral", "Other provider"]
      },
      linkedin: {
        inbound_application_intake: externalWebhookConfigured ? "ready_for_provider_delivery" : "webhook_secret_required",
        publishing: jobBoardState("LinkedIn")
      }
    },
    governance: {
      advisory_only: true,
      human_review_required: true,
      no_automatic_rejection: true,
      protected_features_excluded: ["age", "gender", "religion", "nationality", "marital_status", "photo", "name"]
    },
    recommendation_run_id: null
  };
  const timestamp = nowIso();
  const runId = insert(db, "ai_agent_runs", {
    tenant_id: tenantIdValue,
    application_id: null,
    candidate_id: null,
    requisition_id: Number(requisitionId),
    agent_type: "jd_cv_collection_review",
    channel: "automatic_intake",
    status: "Awaiting Human Decision",
    current_step: "human_decision",
    consent_status: "candidate_records_checked",
    provider: "automatic-intake-ranker",
    score: averageScore,
    recommendation: `${candidates.length} application(s) collected from ${sourceBreakdown.map((item) => item.source).join(", ")} and queued for a human accept/reject decision.`,
    handoff_json: json(result),
    compliance_json: json(result.governance),
    metadata_json: json({ automatic: true, intake_source: intakeSource, source_breakdown: sourceBreakdown }),
    started_at: timestamp,
    updated_at: timestamp,
    completed_at: timestamp
  });
  insert(db, "audit_logs", {
    tenant_id: tenantIdValue,
    entity: "AIAgentRun",
    entity_id: runId,
    action: "cv_collector.automatic_intake_review",
    actor_user_id: null,
    before_json: null,
    after_json: json({ requisition_id: Number(requisitionId), profiles_reviewed: candidates.length, source_breakdown: sourceBreakdown, human_review_required: true }),
    ip_address: null,
    created_at: timestamp
  });
  enqueue("ai_agent_run", runId, "cv_collector.human_decision_required", {
    run_id: runId,
    requisition_id: Number(requisitionId),
    profiles_reviewed: candidates.length,
    sources: sourceBreakdown
  });
  return { runId, result };
}

function safeRecordAutomaticCvCollectorSnapshot(input) {
  try {
    return recordAutomaticCvCollectorSnapshot(input);
  } catch (error) {
    console.error({
      event: "cv_collector.automatic_intake_failed",
      tenant_id: input.tenantIdValue,
      requisition_id: input.requisitionId,
      source: input.intakeSource,
      message: error?.message || String(error)
    });
    return null;
  }
}

function pipelineRows(role, { historyCandidateId = null } = {}) {
  const scope = interviewWorkflowScopeClause("r", role, "a");
  const cards = all(`
    SELECT a.id, a.stage, a.score, a.status, a.source, a.submitted_at, a.updated_at,
           a.matched_skills_json, a.missing_skills_json, a.knockout_flags_json,
           (SELECT ass.status FROM assessments ass WHERE ass.application_id = a.id ORDER BY ass.id DESC LIMIT 1) AS ai_screening_test_status,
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
      ${historyCandidateId === null ? "AND c.directory_archived_at IS NULL" : "AND c.id = ?"}
      ${scope.sql}
    ORDER BY a.updated_at DESC
  `, tenantId(), ...(historyCandidateId === null ? [] : [historyCandidateId]), ...scope.params).map((row) => {
    const card = {
      id: row.id,
      stage: row.stage,
      score: row.score,
      status: row.status,
      screening_status: screeningStatusForApplication(row),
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
      stage_label: STAGE_LABELS[stage] || stage,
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
      status: flags["ai.resume_parsing"] && (runtime.bedrock.configured || runtime.openai.configured) ? "Ready" : flags["ai.resume_parsing"] ? "Provider setup required" : "Feature gated",
      provider: runtime.bedrock.configured ? "Amazon Bedrock resume extraction adapter" : "Bedrock-ready local extraction adapter",
      queued_documents: totalDocs,
      parsed_documents: docs.find((row) => row.status === "Parsed")?.count || 0
    },
    semantic_search: {
      status: flags["recommendations.semantic_match"] ? "Ready with local vector similarity" : "Local vector fallback active",
      provider: runtime.bedrock.configured ? "Amazon Bedrock-ready architecture with local vector scoring" : runtime.openai.configured ? "OpenAI fallback ready with local vector scoring" : "Local deterministic vector similarity",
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
    WHERE a.tenant_id = ? AND c.directory_archived_at IS NULL AND a.stage IN ('Screening', 'HM Review', 'Interview') AND a.status = 'Active'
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

function aiScreeningAutomationQueue() {
  const contactVisible = canSeeCandidateContact(requestRole());
  const rows = all(`
    SELECT a.id AS application_id, a.stage, a.score, a.status AS application_status, a.updated_at,
           c.id AS candidate_id, c.full_name AS candidate_name, c.email_normalized, c.phone_normalized, c.consent_flag,
           r.id AS requisition_id, r.req_code, r.status AS requisition_status, r.recruiter_id,
           p.title,
           latest_assessment.id AS assessment_id,
           latest_assessment.status AS assessment_status,
           latest_assessment.score AS assessment_score,
           latest_interview.id AS interview_id,
           latest_interview.outcome AS interview_outcome,
           latest_interview.scheduled_start AS interview_scheduled_start,
           latest_interview.created_at AS interview_created_at,
           latest_assessment.completed_at AS assessment_completed_at,
           COALESCE(latest_interview.scheduled_start, latest_interview.created_at, latest_assessment.completed_at, a.updated_at, a.submitted_at) AS queue_activity_at
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    LEFT JOIN assessments latest_assessment
      ON latest_assessment.id = (
        SELECT id FROM assessments
        WHERE assessments.application_id = a.id
        ORDER BY COALESCE(completed_at, '') DESC, id DESC
        LIMIT 1
      )
    LEFT JOIN interviews latest_interview
      ON latest_interview.id = (
        SELECT id FROM interviews
        WHERE interviews.application_id = a.id
        ORDER BY COALESCE(scheduled_start, created_at, '') DESC, id DESC
        LIMIT 1
      )
    WHERE a.tenant_id = ? AND c.directory_archived_at IS NULL
      AND a.status = 'Active'
      AND a.stage IN ('Applied','Screening','HM Review','Interview')
    ORDER BY queue_activity_at DESC, a.id DESC
    LIMIT 12
  `, tenantId());
  const screeningAssessments = all(`
    SELECT ass.id AS assessment_id, ass.provider_ref, ass.type, ass.score AS assessment_score,
           ass.status AS assessment_status, ass.completed_at,
           a.id AS application_id, a.stage, a.status AS application_status, a.updated_at,
           c.id AS candidate_id, c.full_name AS candidate_name, c.email_normalized, c.phone_normalized, c.consent_flag,
           r.id AS requisition_id, r.req_code, r.recruiter_id,
           p.title AS requisition_title,
           rt.id AS review_task_id, rt.status AS review_task_status, rt.due_at AS review_due_at
    FROM assessments ass
    JOIN applications a ON a.id = ass.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    LEFT JOIN recruitment_tasks rt
      ON rt.related_entity_type = 'assessment'
     AND rt.related_entity_id = ass.id
     AND rt.tenant_id = a.tenant_id
    WHERE a.tenant_id = ? AND c.directory_archived_at IS NULL
    ORDER BY COALESCE(ass.completed_at, rt.due_at, a.updated_at, '') DESC, ass.id DESC
    LIMIT 24
  `, tenantId());
  const interviewCalls = all(`
    SELECT i.id AS interview_id, i.type, i.scheduled_start, i.scheduled_end, i.mode, i.location,
           i.timezone, i.outcome, i.meeting_link, i.created_at,
           ar.id AS run_id, ar.status AS run_status, ar.current_step, ar.score AS run_score, ar.recommendation,
           ar.metadata_json, ar.updated_at AS run_updated_at,
           a.id AS application_id, a.stage, a.status AS application_status,
           c.id AS candidate_id, c.full_name AS candidate_name, c.email_normalized, c.phone_normalized, c.consent_flag,
           r.id AS requisition_id, r.req_code, r.recruiter_id,
           p.title AS requisition_title,
           rt.id AS review_task_id, rt.status AS review_task_status, rt.due_at AS review_due_at
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    LEFT JOIN ai_agent_runs ar
      ON ar.application_id = a.id
     AND ar.agent_type = 'ai_technical_interview'
     AND i.meeting_link = '/candidate/ai-interview/' || ar.id
    LEFT JOIN recruitment_tasks rt
      ON rt.related_entity_type = 'interview'
     AND rt.related_entity_id = i.id
     AND rt.tenant_id = a.tenant_id
    WHERE a.tenant_id = ? AND c.directory_archived_at IS NULL
      AND (
        LOWER(i.type) LIKE '%ai%'
        OR LOWER(i.mode) LIKE '%ai%'
        OR LOWER(i.outcome) LIKE '%ai%'
        OR i.meeting_link LIKE '/candidate/ai-interview/%'
      )
    ORDER BY COALESCE(i.scheduled_start, i.created_at, ar.updated_at, '') DESC, i.id DESC
    LIMIT 24
  `, tenantId());
  return {
    provider_mode: integrationRuntimeStatus().bedrock.configured ? "Amazon Bedrock orchestration" : integrationRuntimeStatus().openai.configured ? "Provider-ready orchestration" : "Local governed workflow",
    controls: [
      "Candidate consent required before AI contact",
      "Structured scoring rubric only",
      "Accommodation/manual alternative available",
      "Transcript and score require human review",
      "No automatic rejection or client submission"
    ],
    screening_assessments: screeningAssessments.map((row) => ({
      assessment_id: row.assessment_id,
      application_id: row.application_id,
      candidate_id: row.candidate_id,
      candidate_name: row.candidate_name,
      candidate_email: contactVisible ? row.email_normalized : maskEmail(row.email_normalized),
      candidate_phone: contactVisible ? row.phone_normalized : maskPhone(row.phone_normalized),
      consent_granted: Boolean(row.consent_flag),
      req_code: row.req_code,
      title: row.requisition_title,
      stage: row.stage,
      assessment_status: row.assessment_status || "Invited",
      assessment_score: Number(row.assessment_score || 0),
      type: row.type,
      provider_ref: row.provider_ref,
      completed_at: row.completed_at || null,
      candidate_link: publicBrowserCapabilityPath(`/candidate/ai-screening/${row.assessment_id}`, "candidate-ai-screening", row.assessment_id),
      review_task_id: row.review_task_id || null,
      review_task_status: row.review_task_status || "Open",
      review_due_at: row.review_due_at || null,
      queue_activity_at: row.completed_at || row.review_due_at || row.updated_at
    })),
    interview_calls: interviewCalls.map((row) => {
      const metadata = parseJson(row.metadata_json, {});
      return {
        interview_id: row.interview_id,
        run_id: row.run_id || null,
        application_id: row.application_id,
        candidate_id: row.candidate_id,
        candidate_name: row.candidate_name,
        candidate_email: contactVisible ? row.email_normalized : maskEmail(row.email_normalized),
        candidate_phone: contactVisible ? row.phone_normalized : maskPhone(row.phone_normalized),
        consent_granted: Boolean(row.consent_flag),
        req_code: row.req_code,
        title: row.requisition_title,
        stage: row.stage,
        type: row.type,
        mode: row.mode,
        outcome: row.outcome,
        run_status: row.run_status || row.outcome,
        current_step: row.current_step || null,
        score: Number(row.run_score || 0),
        recommendation: row.recommendation || "",
        scheduled_start: row.scheduled_start,
        scheduled_end: row.scheduled_end,
        timezone: row.timezone,
        meeting_link: row.meeting_link,
        transcript_endpoint: metadata.transcript_endpoint || null,
        candidate_fallback_link: metadata.candidate_fallback_link || row.meeting_link || null,
        review_task_id: row.review_task_id || null,
        review_task_status: row.review_task_status || "Open",
        review_due_at: row.review_due_at || null,
        queue_activity_at: row.scheduled_start || row.created_at || row.run_updated_at
      };
    }),
    candidates: rows.map((row) => ({
      application_id: row.application_id,
      candidate_id: row.candidate_id,
      candidate_name: row.candidate_name,
      candidate_email: contactVisible ? row.email_normalized : maskEmail(row.email_normalized),
      candidate_phone: contactVisible ? row.phone_normalized : maskPhone(row.phone_normalized),
      consent_granted: Boolean(row.consent_flag),
      req_code: row.req_code,
      title: row.title,
      stage: row.stage,
      score: Number(row.score || 0),
      updated_at: row.updated_at,
      queue_activity_at: row.queue_activity_at || row.updated_at,
      requisition_status: row.requisition_status,
      recruiter_id: row.recruiter_id,
      assessment_status: row.assessment_status || "Not assigned",
      assessment_score: row.assessment_score === null || row.assessment_score === undefined ? null : Number(row.assessment_score),
      interview_status: row.interview_outcome || "Not queued",
      interview_scheduled_start: row.interview_scheduled_start || null,
      recommended_next_step: row.assessment_id
        ? row.interview_id
          ? "Review AI call transcript and move through recruiter workflow."
          : "Queue consented AI interview call or schedule human interview."
        : "Assign structured AI screening test before shortlist handoff."
    }))
  };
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

function aiAgentApplicationContext(applicationId, tenantOverride = null) {
  return one(`
    SELECT a.*, c.id AS candidate_id, c.full_name AS candidate_name, c.email_normalized, c.phone_normalized,
           c.location AS candidate_location, c.work_auth, c.notice_period_days, c.expected_ctc, c.currency,
           c.skills_json, c.languages_json, c.profile_json, c.consent_flag, c.source AS candidate_source,
           r.id AS requisition_id, r.req_code, r.recruiter_id, r.status AS requisition_status,
           r.budget_min, r.budget_max, r.currency AS requisition_currency, r.work_mode, r.employment_type,
           p.title AS requisition_title, p.grade, r.required_skills_json, r.nice_to_have_json, r.jd_summary,
           d.name AS department, l.city AS requisition_city, l.country AS requisition_country
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    WHERE a.id = ? AND a.tenant_id = ?
  `, applicationId, tenantOverride || tenantId());
}

function agentProviderMode() {
  const runtime = integrationRuntimeStatus();
  if (runtime.bedrock?.configured) return "amazon-bedrock";
  if (runtime.openai?.configured) return "openai";
  return "local-governed-agent";
}

function agentRequiredSkills(application) {
  return parseJson(application?.required_skills_json, [])
    .concat(parseJson(application?.nice_to_have_json, []))
    .filter(Boolean)
    .slice(0, 12);
}

function buildRoleKnowledgeCard(application) {
  const skills = agentRequiredSkills(application);
  const budget = [application?.budget_min, application?.budget_max]
    .filter((value) => value !== null && value !== undefined && value !== "")
    .map((value) => Number(value).toLocaleString("en-US"))
    .join(" - ");
  return {
    role_title: application?.requisition_title || "Open role",
    req_code: application?.req_code || null,
    jd_summary: application?.jd_summary || "Role summary is pending recruiter confirmation.",
    skills,
    grade: application?.grade || "Not specified",
    budget_band: budget ? `${application?.requisition_currency || application?.currency || "AED"} ${budget}` : "Not disclosed at this stage",
    location: [application?.requisition_city, application?.requisition_country].filter(Boolean).join(", ") || application?.candidate_location || "To be confirmed",
    engagement_type: application?.work_mode || "Client delivery",
    notice_expectation: application?.notice_period_days ? `${application.notice_period_days} days` : "To be confirmed",
    visa_work_permit: application?.work_auth || "Recruiter will confirm work authorization handling",
    client_context: application?.client_name || application?.department || "ACME Global Hub client requirement",
    permitted_topics: [
      "role scope",
      "required skills",
      "grade",
      "budget band when disclosed",
      "location",
      "work authorization",
      "notice period",
      "client industry"
    ],
    escalation_topics: [
      "salary negotiation beyond disclosed band",
      "client confidential details",
      "immigration legal advice",
      "final selection decision",
      "anything outside the approved knowledge card"
    ]
  };
}

function answerAiScreeningFaq(application, message = "") {
  const card = buildRoleKnowledgeCard(application);
  const normalized = String(message || "").toLowerCase();
  const answerLines = [];
  if (normalized.includes("salary") || normalized.includes("ctc") || normalized.includes("budget") || normalized.includes("pay")) {
    answerLines.push(`Budget band: ${card.budget_band}.`);
  }
  if (normalized.includes("location") || normalized.includes("relocat") || normalized.includes("onsite") || normalized.includes("remote")) {
    answerLines.push(`Location / engagement: ${card.location}; ${card.engagement_type}.`);
  }
  if (normalized.includes("visa") || normalized.includes("permit") || normalized.includes("work auth") || normalized.includes("authorization")) {
    answerLines.push(`Work authorization: ${card.visa_work_permit}.`);
  }
  if (normalized.includes("notice") || normalized.includes("join")) {
    answerLines.push(`Notice expectation: ${card.notice_expectation}.`);
  }
  if (normalized.includes("skill") || normalized.includes("tech") || normalized.includes("jd") || normalized.includes("role") || normalized.includes("responsib")) {
    answerLines.push(`Role scope: ${card.jd_summary}`);
    if (card.skills.length) answerLines.push(`Key skills: ${card.skills.slice(0, 8).join(", ")}.`);
  }
  const sensitiveOrOutside = ["final", "reject", "selected", "client name", "confidential", "legal", "visa guarantee", "guarantee"].some((token) => normalized.includes(token));
  if (!answerLines.length || sensitiveOrOutside) {
    return {
      answered: false,
      card,
      escalation_reason: sensitiveOrOutside ? "Question asks for restricted or decision-sensitive information." : "Question is outside the approved role knowledge card.",
      answer: "I want to keep this accurate, so I am sending this question to the recruiter with the full conversation context."
    };
  }
  return {
    answered: true,
    card,
    escalation_reason: null,
    answer: `${answerLines.join(" ")} Reply Interested to continue, Not interested to close, or ask another role-specific question.`
  };
}

async function extractResumeTextFromUpload(file) {
  try {
    return await extractResumeText(file);
  } catch {
    return "";
  }
}

function simpleResumeParse(text = "", fileName = "", requiredSkills = []) {
  const parsed = parseResumeText(text, fileName, requiredSkills);
  const extractedTextLength = parsed.extracted_text_preview?.length || 0;
  const reliableIdentityFields = [parsed.full_name, parsed.email, parsed.phone].filter(Boolean).length;
  return {
    ...parsed,
    confidence: reliableIdentityFields >= 2
      ? extractedTextLength >= 400 ? 0.92 : 0.82
      : extractedTextLength >= 400 ? 0.66 : extractedTextLength >= 80 ? 0.5 : 0.25
  };
}

function nextAiScreeningSlots(application, { date, durationMinutes = 30 } = {}) {
  const base = date ? new Date(`${date}T00:00:00.000Z`) : new Date(Date.now() + 24 * 60 * 60 * 1000);
  const day = Number.isNaN(base.getTime()) ? new Date(Date.now() + 24 * 60 * 60 * 1000) : base;
  const dateKey = day.toISOString().slice(0, 10);
  const busy = all(`
    SELECT i.scheduled_start AS start_at, i.scheduled_end AS end_at
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    WHERE a.tenant_id = ?
      AND date(i.scheduled_start) = date(?)
      AND i.outcome NOT IN ('Cancelled', 'Rejected')
  `, Number(application?.tenant_id || tenantId()), dateKey);
  const hours = [9, 11, 14, 16];
  return hours.map((hour) => {
    const start = new Date(`${dateKey}T${String(hour).padStart(2, "0")}:00:00.000Z`);
    const end = new Date(start.getTime() + durationMinutes * 60000);
    const conflict = busy.some((item) => start < new Date(item.end_at) && end > new Date(item.start_at));
    return {
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      timezone: "Asia/Dubai",
      available: !conflict,
      reason: conflict ? "Existing interview on this slot" : "Available"
    };
  }).filter((slot) => slot.available).slice(0, 3);
}

function parseSlotSelection(message = "") {
  const normalized = String(message || "").toLowerCase();
  const match = normalized.match(/\b(?:slot|option)\s*([123])\b/) || normalized.match(/\b([123])\b/);
  return match ? Number(match[1]) - 1 : null;
}

function buildScreeningHandoff(application, overrides = {}) {
  const skills = agentRequiredSkills(application);
  const candidateSkills = parseJson(application.skills_json, []);
  const matched = candidateSkills.filter((skill) => skills.some((need) => String(need).toLowerCase().includes(String(skill).toLowerCase()) || String(skill).toLowerCase().includes(String(need).toLowerCase())));
  return {
    schema: "acme.ai_recruitment_handoff.v1",
    generated_at: nowIso(),
    source_system: "ACME Global Hub RMM",
    candidate_id: application.candidate_id,
    application_id: application.id,
    role_id: application.requisition_id,
    req_code: application.req_code,
    candidate: {
      name: application.candidate_name,
      email: application.email_normalized,
      phone: application.phone_normalized,
      location: application.candidate_location,
      work_authorization: application.work_auth,
      notice_days: application.notice_period_days,
      expected_ctc: application.expected_ctc,
      currency: application.currency
    },
    role: {
      title: application.requisition_title,
      department: application.department,
      grade: application.grade,
      jd_summary: application.jd_summary,
      required_skills: skills,
      knowledge_card: buildRoleKnowledgeCard(application)
    },
    parsed_resume: {
      skills: candidateSkills,
      languages: parseJson(application.languages_json, []),
      match_score: Number(application.score || 0),
      matched_skills: matched,
      mismatch_flags: skills.filter((need) => !matched.some((skill) => String(need).toLowerCase().includes(String(skill).toLowerCase()))).slice(0, 5)
    },
    qualifiers: {
      current_ctc: overrides.current_ctc || null,
      expected_ctc: overrides.expected_ctc || application.expected_ctc || null,
      notice_days: overrides.notice_days || application.notice_period_days || null,
      location: overrides.location || application.candidate_location || null,
      visa_status: overrides.visa_status || application.work_auth || null,
      relocation: overrides.relocation || "Confirm in screening"
    },
    preferred_timing_window: overrides.preferred_timing_window || "Candidate to confirm",
    conversation_log_required: true,
    compliance_contract: {
      consent_required: true,
      no_protected_attribute_scoring: true,
      no_automatic_rejection: true,
      human_review_required: true,
      candidate_opt_out_supported: true
    },
    downstream_consumers: ["ai_technical_interview", "recruiter_review", "sales_submission_review", "client_safe_profile_packet"]
  };
}

function aiInterviewLink(runId) {
  return publicBrowserCapabilityPath(`/candidate/ai-interview/${runId}`, "candidate-ai-interview", runId);
}

function composeAiInterviewInviteMessage(application, { runId, durationMinutes = 30, questionCount = 0 } = {}) {
  return `AI technical interview is ready for ${application?.candidate_name || "you"}. The session is ${durationMinutes} minutes${questionCount ? ` and contains ${questionCount} governed questions` : ""}. Open: ${aiInterviewLink(runId)}`;
}

function escapeXml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function deliverAiInterviewInvite({ req = null, application, runId, durationMinutes = 30, questionCount = 0, preferredChannel = "web_link", idempotencyKey = null } = {}) {
  const message = composeAiInterviewInviteMessage(application, { runId, durationMinutes, questionCount });
  const startedAt = Date.now();
  const preferredWhatsApp = preferredChannel === "whatsapp";
  let delivery = null;
  if (preferredWhatsApp && application?.phone_normalized) {
    delivery = await createTwilioNotificationProvider().send({
      channel: "whatsapp",
      to: application.phone_normalized,
      body: message
    }).catch((error) => ({
      sent: false,
      provider: "twilio",
      channel: "whatsapp",
      error: error.message || "twilio_delivery_failed"
    }));
  }
  if (!delivery?.sent && application?.email_normalized) {
    const emailDelivery = await sendEmail({
      to: application.email_normalized,
      subject: "Your ACME Global Hub AI technical interview is ready",
      text: message
    }).catch((error) => ({
      sent: false,
      provider: "email",
      channel: "email",
      error: error.message || "email_delivery_failed"
    }));
    delivery = delivery?.sent ? delivery : {
      ...emailDelivery,
      fallback_from: preferredWhatsApp ? (delivery?.reason || delivery?.error || "whatsapp_unavailable") : null
    };
  }
  if (!delivery) {
    delivery = {
      sent: false,
      skipped: true,
      provider: preferredWhatsApp ? "twilio" : "email",
      channel: preferredWhatsApp ? "whatsapp" : "email",
      reason: preferredWhatsApp ? "candidate_phone_and_email_missing" : "candidate_email_missing"
    };
  }
  providerCallLog(req, {
    provider_key: delivery.provider || (preferredWhatsApp ? "twilio" : "email"),
    operation: "ai-agent.technical-interview.invite",
    status: delivery.sent ? "sent" : delivery.skipped ? "queued_local" : "failed",
    latency_ms: Date.now() - startedAt,
    idempotency_key: idempotencyKey || `AI-TI-${runId}`,
    error_code: delivery.error || delivery.reason || delivery.fallback_from || null
  });
  return {
    channel: delivery.channel || (preferredWhatsApp ? "whatsapp" : "email"),
    mode: preferredWhatsApp ? "whatsapp" : "candidate_web_link",
    status: delivery.sent ? "sent" : delivery.skipped ? "queued_local" : "failed",
    provider: delivery.provider || null,
    provider_message_id: delivery.sid || delivery.message_id || null,
    fallback_reason: delivery.reason || delivery.error || delivery.fallback_from || null,
    recipient: preferredWhatsApp ? maskPhone(application?.phone_normalized) : maskEmail(application?.email_normalized),
    link: aiInterviewLink(runId),
    message
  };
}

function classifyAiScreeningReply(message = "") {
  const normalized = String(message || "").trim().toLowerCase();
  if (normalized === "stop") return "opt_out";
  if (parseSlotSelection(normalized) !== null) return "slot_selection";
  if (normalized.includes("not interested")) return "declined";
  if (normalized.includes("need more") || normalized.includes("details")) return "clarification";
  if (normalized.includes("interested") || normalized.includes("resume") || normalized.includes("cv")) return "handoff";
  return "ambiguous";
}

function priorAmbiguousAiScreeningReplies(runId) {
  const replies = all(`
    SELECT content
    FROM ai_agent_messages
    WHERE run_id = ?
      AND direction = 'inbound'
      AND message_type IN ('candidate_reply', 'whatsapp_webhook_reply')
  `, runId);
  return replies.filter((reply) => classifyAiScreeningReply(reply.content) === "ambiguous").length;
}

function aiScreeningTransitionForReply(run, message) {
  const classification = classifyAiScreeningReply(message);
  if (classification === "opt_out") {
    return {
      classification,
      status: "Closed",
      currentStep: "opted_out",
      recommendation: "Candidate opted out. Do not contact on WhatsApp."
    };
  }
  if (classification === "declined") {
    return {
      classification,
      status: "Declined",
      currentStep: "candidate_declined",
      recommendation: "Candidate declined. Human confirmation required before disposition."
    };
  }
  if (classification === "clarification") {
    return {
      classification,
      status: "Clarification",
      currentStep: "faq_or_recruiter_handoff",
      recommendation: "Candidate requested more details. Answer only from approved role knowledge card or escalate."
    };
  }
  if (classification === "handoff") {
    return {
      classification,
      status: "Handoff Ready",
      currentStep: "handoff_ready",
      recommendation: "Move to recruiter review with resume, qualifiers, and conversation trace."
    };
  }
  if (classification === "slot_selection") {
    return {
      classification,
      status: "Call Scheduled",
      currentStep: "candidate_selected_screening_slot",
      recommendation: "Candidate selected one of the offered recruiter calendar slots. Create the interview record and reminders."
    };
  }
  const priorAmbiguous = priorAmbiguousAiScreeningReplies(run.id);
  if (priorAmbiguous >= 1) {
    return {
      classification,
      status: "Escalated",
      currentStep: "human_escalation_required",
      recommendation: "Candidate reply stayed ambiguous after two attempts. Human recruiter must take over before any further automated outreach."
    };
  }
  return {
    classification,
    status: "In Progress",
    currentStep: "qualifier_collection",
    recommendation: "Collect CTC, notice, location, visa, relocation, and preferred interview timing."
  };
}

function queueAiInterviewReminders({ tenant, createdBy = null, runId, interviewId, application, startAt, meetingLink = null, source = "ai_agent" }) {
  const start = new Date(startAt);
  if (!interviewId || Number.isNaN(start.getTime())) return [];
  const createdAt = nowIso();
  const candidateEmail = application?.email_normalized || application?.candidate_email || null;
  const candidateName = application?.candidate_name || "candidate";
  const reqCode = application?.req_code || "role";
  const roleTitle = application?.requisition_title || application?.title || "your ACME Global Hub interview";
  const reminders = [
    { key: "24h", label: "24 hours", due: new Date(start.getTime() - 24 * 60 * 60 * 1000) },
    { key: "1h", label: "1 hour", due: new Date(start.getTime() - 60 * 60 * 1000) }
  ];
  const inserted = [];
  reminders.forEach((reminder) => {
    if (reminder.due.getTime() <= Date.now() + 60_000) return;
    const channels = candidateEmail ? ["email", "in_app"] : ["in_app"];
    channels.forEach((channel) => {
      const existing = one(`
        SELECT id
        FROM planner_reminders
        WHERE tenant_id = ?
          AND related_entity_type = 'interview'
          AND related_entity_id = ?
          AND reminder_type = ?
          AND channel = ?
          AND status = 'Pending'
        LIMIT 1
      `, tenant, interviewId, `AI interview ${reminder.key} reminder`, channel);
      if (existing) return;
      const payload = {
        to: candidateEmail,
        candidate_name: candidateName,
        req_code: reqCode,
        ai_agent_run_id: runId,
        interview_id: interviewId,
        reminder_key: reminder.key,
        source,
        subject: `${reqCode} interview reminder - ${reminder.label} to go`,
        title: `${reqCode} interview reminder`,
        greeting: `Hi ${candidateName},`,
        message: `Reminder: your ACME Global Hub interview for ${roleTitle} is scheduled in ${reminder.label}.`,
        when: start.toISOString(),
        link: meetingLink ? publicCapabilityPath(meetingLink, "candidate-ai-interview", runId) : aiInterviewLink(runId)
      };
      const id = insert(db, "planner_reminders", {
        tenant_id: tenant,
        created_by: createdBy,
        created_at: createdAt,
        updated_at: createdAt,
        reminder_type: `AI interview ${reminder.key} reminder`,
        related_entity_type: "interview",
        related_entity_id: interviewId,
        remind_at: reminder.due.toISOString(),
        channel,
        status: "Pending",
        payload_json: json(payload)
      });
      inserted.push({ id, channel, remind_at: reminder.due.toISOString(), type: `AI interview ${reminder.key} reminder` });
    });
  });
  return inserted;
}

function ensureAiScreeningReviewTask({ run, application, status, recommendation, actorUserId = null, source = "staff" }) {
  if (!run || !application || !["Handoff Ready", "Clarification", "Escalated"].includes(status)) return null;
  const tenant = Number(run.tenant_id || application.tenant_id || tenantId());
  const taskType = status === "Handoff Ready"
    ? "AI screening handoff review"
    : status === "Escalated"
      ? "AI screening escalation review"
      : "AI screening clarification review";
  const existing = one(`
    SELECT id
    FROM recruitment_tasks
    WHERE tenant_id = ?
      AND related_entity_type = 'ai_agent_run'
      AND related_entity_id = ?
      AND task_type = ?
      AND status <> 'Completed'
    ORDER BY id DESC
    LIMIT 1
  `, tenant, run.id, taskType);
  if (existing) return existing.id;
  const createdAt = nowIso();
  const ownerId = application.recruiter_id || roleUserId(tenant, ["Recruiter", "Admin"]) || actorUserId;
  const dueHours = status === "Handoff Ready" ? 24 : status === "Escalated" ? 2 : 4;
  const taskId = insert(db, "recruitment_tasks", {
    tenant_id: tenant,
    created_by: actorUserId,
    created_at: createdAt,
    updated_at: createdAt,
    title: status === "Handoff Ready"
      ? `Review AI screening handoff: ${application.candidate_name}`
      : status === "Escalated"
        ? `Human takeover required: ${application.candidate_name}`
      : `Answer AI screening clarification: ${application.candidate_name}`,
    description: status === "Handoff Ready"
      ? `${application.req_code} ${application.requisition_title}: candidate is interested. Review the AI handoff package, qualifier answers, resume evidence, and conversation trace before moving the profile forward.`
      : status === "Escalated"
        ? `${application.req_code} ${application.requisition_title}: candidate reply stayed ambiguous after two attempts. Stop automated outreach and take over the conversation manually.`
      : `${application.req_code} ${application.requisition_title}: candidate requested more details. Reply only from approved role knowledge, then continue or escalate the AI screening run.`,
    task_type: taskType,
    priority: status === "Handoff Ready" || status === "Escalated" ? "High" : "Medium",
    status: "Open",
    assigned_user_id: ownerId,
    due_at: new Date(Date.now() + dueHours * 60 * 60 * 1000).toISOString(),
    completed_at: null,
    related_entity_type: "ai_agent_run",
    related_entity_id: run.id,
    reminder_config_json: json({
      channel: "in_app",
      cadence: status === "Handoff Ready" ? "24h" : status === "Escalated" ? "2h" : "4h",
      human_review_required: true,
      source,
      application_id: application.id,
      requisition_id: application.requisition_id,
      candidate_id: application.candidate_id,
      ai_agent_status: status
    })
  });
  insert(db, "application_events", {
    application_id: application.id,
    event_type: status === "Handoff Ready"
      ? "ai_whatsapp_screening_handoff_ready"
      : status === "Escalated"
        ? "ai_whatsapp_screening_human_escalation_required"
        : "ai_whatsapp_screening_clarification_required",
    from_stage: application.stage,
    to_stage: application.stage === "Applied" ? "Screening" : application.stage,
    actor_user_id: actorUserId,
    notes: status === "Handoff Ready"
      ? `AI WhatsApp screening handoff is ready. Recruiter review task #${taskId} created.`
      : status === "Escalated"
        ? `AI WhatsApp screening escalated after repeated ambiguous replies. Human takeover task #${taskId} created.`
      : `AI WhatsApp clarification needs recruiter response. Task #${taskId} created.`,
    created_at: createdAt
  });
  return taskId;
}

function seedAiQuestionBankIfEmpty() {
  const existing = one("SELECT COUNT(*) AS count FROM ai_interview_question_bank WHERE tenant_id = ?", tenantId())?.count || 0;
  if (Number(existing) > 0) return;
  const createdAt = nowIso();
  const rows = [
    ["ERP Functional Consultant", "Functional depth", "medium", "Walk me through a Procure-to-Pay implementation issue you solved and how you validated the fix.", "Looks for end-to-end process understanding, diagnostics, stakeholder alignment, and measurable outcome."],
    ["ERP Functional Consultant", "Scenario", "hard", "A client says invoices are blocked after goods receipt. What data and configuration areas do you inspect first?", "Checks practical ERP troubleshooting, controls, and structured investigation."],
    ["AI Engineer", "Model delivery", "medium", "Describe how you would move a prototype LLM workflow into a governed production service.", "Covers evaluation, observability, privacy, fallback, cost, and human controls."],
    ["AI Engineer", "Scenario", "hard", "A resume parser is hallucinating fields from filenames. How do you redesign the pipeline?", "Looks for document extraction, confidence scoring, source citations, fallback, and validation."],
    ["Sales Manager", "Client handling", "medium", "How do you qualify whether a client demand is ready for recruiter assignment?", "Checks commercial readiness, requirement clarity, SLA, budget, and approval gates."],
    ["Recruiter", "Screening", "medium", "How do you validate a candidate's experience without asking protected or biased questions?", "Assesses compliant probing, evidence-based screening, and escalation awareness."]
  ];
  for (const [roleTitle, skillTheme, difficulty, question, answerKey] of rows) {
    insert(db, "ai_interview_question_bank", {
      tenant_id: tenantId(),
      role_title: roleTitle,
      skill_theme: skillTheme,
      difficulty,
      question,
      answer_key: answerKey,
      rubric_json: json({
        scale: "1-5",
        dimensions: ["accuracy", "depth", "practical_application"],
        human_review_required: true
      }),
      source_ref: "ACME AI Recruitment Agents Specification seed",
      active: 1,
      created_at: createdAt,
      updated_at: createdAt
    });
  }
}

function recordNotificationDelivery(req, {
  channel = "email",
  templateKey,
  provider = "smtp-email",
  providerMessageId = null,
  status,
  candidateId = null,
  userId = null,
  consentChecked = false,
  errorCode = null
}) {
  try {
    const scopedTenantId = req ? tenantId(req) : firstInstalledTenant().id;
    insert(db, "notification_deliveries", {
      tenant_id: scopedTenantId,
      candidate_id: candidateId,
      user_id: userId,
      channel,
      template_key: templateKey || "operational_notification",
      provider,
      provider_message_id: providerMessageId,
      status,
      consent_checked: consentChecked ? 1 : 0,
      error_code: errorCode,
      created_at: nowIso()
    });
  } catch {
    // Delivery telemetry must never interrupt the workflow it observes.
  }
}

function selectAiInterviewQuestions(tenantIdValue, roleTitle, limit = 10) {
  const allActiveQuestions = all(`
    SELECT id, role_title, skill_theme, difficulty, question, answer_key, rubric_json
    FROM ai_interview_question_bank
    WHERE tenant_id = ? AND active = 1
    ORDER BY CASE difficulty WHEN 'medium' THEN 1 WHEN 'hard' THEN 2 ELSE 3 END, id
  `, tenantIdValue);
  const roleTokens = new Set(normalizeText(roleTitle || "")
    .split(/\s+/)
    .map((token) => token.replace(/[^a-z0-9+#.]/g, ""))
    .filter((token) => token.length >= 2 && !["role", "demand", "client", "delivery", "portal", "trial", "sample"].includes(token)));
  const aliases = {
    qa: ["qa", "tester", "testing", "quality"],
    bi: ["bi", "business", "intelligence", "power"],
    ai: ["ai", "ml", "machine", "learning"],
    d365: ["d365", "dynamics", "crm", "fo"],
    fno: ["fno", "finance", "operations"],
    fo: ["fo", "finance", "operations"]
  };
  Object.entries(aliases).forEach(([key, values]) => {
    if (roleTokens.has(key)) values.forEach((value) => roleTokens.add(value));
  });
  const scored = allActiveQuestions.map((question) => {
    const roleHaystack = normalizeText(`${question.role_title} ${question.skill_theme}`);
    const questionHaystack = normalizeText(question.question);
    const haystack = `${roleHaystack} ${questionHaystack}`;
    let roleScore = 0;
    let score = 0;
    roleTokens.forEach((token) => {
      if (roleHaystack.includes(token)) roleScore += token.length >= 4 ? 3 : 2;
      if (haystack.includes(token)) score += token.length >= 4 ? 2 : 1;
    });
    return { ...question, __role_match_score: roleScore, __match_score: score + roleScore };
  });
  const strongRoleMatched = scored.filter((question) => question.__role_match_score > 0)
    .sort((a, b) => b.__role_match_score - a.__role_match_score || b.__match_score - a.__match_score || a.id - b.id);
  const roleMatched = (strongRoleMatched.length >= Math.min(5, limit) ? strongRoleMatched : scored.filter((question) => question.__match_score > 0))
    .sort((a, b) => b.__match_score - a.__match_score || a.id - b.id);
  const fallbackPool = roleMatched.length >= Math.min(5, limit)
    ? roleMatched
    : scored.filter((question) => ["general", "recruiter"].includes(String(question.role_title || "").toLowerCase()))
      .sort((a, b) => a.id - b.id);
  const sourcePool = fallbackPool.length ? fallbackPool : roleMatched;
  const used = new Set();
  const picked = [];
  const take = (predicate, count) => {
    for (const question of sourcePool) {
      if (picked.length >= limit || count <= 0) break;
      if (used.has(question.id) || !predicate(question)) continue;
      picked.push(question);
      used.add(question.id);
      count -= 1;
    }
  };
  const theme = (question) => String(question.skill_theme || question.role_title || "").toLowerCase();
  take((question) => theme(question).includes("experience"), 2);
  take((question) => theme(question).includes("scenario") || theme(question).includes("case"), 2);
  take((question) => theme(question).includes("communication") || theme(question).includes("situational"), 1);
  take((question) => !theme(question).includes("experience") && !theme(question).includes("scenario") && !theme(question).includes("communication"), 6);
  take(() => true, limit - picked.length);
  return picked.slice(0, limit);
}

function aiQuestionPurpose(question) {
  const theme = String(question?.skill_theme || question?.role_title || "").toLowerCase();
  if (theme.includes("experience")) return "experience_verification";
  if (theme.includes("scenario") || theme.includes("case")) return "scenario_problem_solving";
  if (theme.includes("communication") || theme.includes("situational")) return "communication";
  return "core_technical";
}

function aiDifficultyTier(difficulty) {
  const value = String(difficulty || "").toLowerCase();
  if (value === "hard") return 3;
  if (value === "medium") return 2;
  return 1;
}

function aiAdaptiveRule(question) {
  const tier = aiDifficultyTier(question?.difficulty);
  if (tier >= 3) return "Probe depth, trade-offs, and real implementation evidence.";
  if (tier === 2) return "Establish baseline competency; escalate follow-up when answer is strong or generic.";
  return "Warm-up or recovery question; use to confirm fundamentals before advancing.";
}

function safeAiInterviewQuestion(question, index) {
  const rubric = parseJson(question.rubric_json, {});
  return {
    id: question.id,
    role_title: question.role_title,
    theme: question.skill_theme,
    difficulty: question.difficulty,
    difficulty_tier: aiDifficultyTier(question.difficulty),
    purpose: aiQuestionPurpose(question),
    sequence: index + 1,
    question: question.question,
    adaptive_rule: aiAdaptiveRule(question),
    rubric_dimensions: Array.isArray(rubric.dimensions) && rubric.dimensions.length
      ? rubric.dimensions
      : ["accuracy", "depth", "practical_application"]
  };
}

function buildAiInterviewQuestionSet(tenantIdValue, roleTitle, limit = 10) {
  const rawQuestions = selectAiInterviewQuestions(tenantIdValue, roleTitle, limit);
  const questions = rawQuestions.map(safeAiInterviewQuestion);
  const countBy = (field) => questions.reduce((acc, question) => {
    const key = question[field] || "unspecified";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  return {
    questions,
    adaptive_plan: {
      enabled: true,
      follow_up_probing_enabled: true,
      question_count: questions.length,
      role_title: roleTitle || "General",
      difficulty_mix: countBy("difficulty"),
      purpose_mix: countBy("purpose"),
      sequencing: "baseline technical coverage with scenario, experience, and communication checks",
      escalation_rule: "Low, very fast, generic, pasted, or textbook-style answers require human follow-up before movement.",
      strong_answer_rule: "Strong concrete answers can justify harder follow-up or proceed recommendation after human review.",
      no_automatic_rejection: true
    }
  };
}

function aiInterviewQuestionBankLookup(tenantIdValue, questionIds = []) {
  const ids = [...new Set(questionIds.map((id) => Number(id)).filter(Boolean))];
  if (!ids.length) return new Map();
  const placeholders = ids.map(() => "?").join(", ");
  return new Map(all(`
    SELECT id, role_title, skill_theme, difficulty, question, answer_key, rubric_json
    FROM ai_interview_question_bank
    WHERE tenant_id = ? AND id IN (${placeholders})
  `, tenantIdValue, ...ids).map((row) => [Number(row.id), row]));
}

function isTextbookAiAnswer(answerText = "") {
  const text = String(answerText || "").trim();
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 12) return false;
  const genericSignals = [
    /\bbest practices?\b/i,
    /\bas per requirement\b/i,
    /\bteam collaboration\b/i,
    /\bstakeholders?\b/i,
    /\bproper planning\b/i,
    /\bensure quality\b/i,
    /\bfollow the process\b/i
  ].filter((pattern) => pattern.test(text)).length;
  const concreteSignals = [
    /\bI\b/i,
    /\bwe\b/i,
    /\bmy\b/i,
    /\bour\b/i,
    /\bproject\b/i,
    /\bclient\b/i,
    /\bimplemented\b/i,
    /\bconfigured\b/i,
    /\bdeployed\b/i,
    /\bresolved\b/i,
    /\bmigrated\b/i,
    /\bmeasured\b/i,
    /\b%\b/,
    /\b\d+\b/
  ].filter((pattern) => pattern.test(text)).length;
  return genericSignals >= 2 && concreteSignals <= 1;
}

function aiFollowUpPrompt(answer, questionMeta, score) {
  const purpose = questionMeta?.purpose || aiQuestionPurpose(questionMeta);
  if (score <= 2) {
    return `Ask for one concrete example that proves the ${purpose.replace(/_/g, " ")} answer, including the candidate's own action and outcome.`;
  }
  if (isTextbookAiAnswer(answer.answer || answer.answer_excerpt || "")) {
    return "Ask the candidate to replace the generic answer with a specific project example, measurable result, and trade-off they handled.";
  }
  if (Number(answer.response_time_seconds || 0) <= 2 || Number(answer.paste_count || 0) > 0) {
    return "Ask a live follow-up that requires original reasoning and validates whether the response was authored by the candidate.";
  }
  return null;
}

function enrichAiInterviewEvidence({ tenantIdValue, run, answers, integrityFlags = [] }) {
  const handoff = parseJson(run?.handoff_json, {});
  const expected = new Map((handoff.question_set || []).map((question) => [Number(question.id), question]));
  const bankLookup = aiInterviewQuestionBankLookup(tenantIdValue, answers.map((answer) => answer.question_id));
  let strongStreak = 0;
  let weakCount = 0;
  const enrichedAnswers = answers.map((answer, index) => {
    const questionId = Number(answer.question_id || 0);
    const publicQuestion = expected.get(questionId) || {};
    const bankQuestion = bankLookup.get(questionId) || {};
    const questionMeta = {
      ...publicQuestion,
      role_title: publicQuestion.role_title || bankQuestion.role_title,
      theme: publicQuestion.theme || bankQuestion.skill_theme,
      difficulty: publicQuestion.difficulty || bankQuestion.difficulty,
      purpose: publicQuestion.purpose || aiQuestionPurpose(bankQuestion),
      difficulty_tier: publicQuestion.difficulty_tier || aiDifficultyTier(bankQuestion.difficulty)
    };
    const score = Number(answer.score || 0);
    strongStreak = score >= 4 ? strongStreak + 1 : 0;
    if (score <= 2) weakCount += 1;
    const localFlags = [
      Number(answer.response_time_seconds || 0) > 0 && Number(answer.response_time_seconds || 0) <= 2 ? "very_fast_response" : null,
      Number(answer.paste_count || 0) > 0 ? "paste_detected" : null,
      Number(answer.focus_loss_count || 0) > 3 ? "repeated_focus_changes" : null,
      isTextbookAiAnswer(answer.answer || answer.answer_excerpt || "") ? "textbook_or_generic_answer" : null
    ].filter(Boolean);
    const followUp = aiFollowUpPrompt(answer, questionMeta, score);
    return {
      ...answer,
      question_id: answer.question_id || null,
      question: publicQuestion.question || bankQuestion.question || answer.question,
      theme: questionMeta.theme || null,
      purpose: questionMeta.purpose,
      difficulty: questionMeta.difficulty || "medium",
      difficulty_tier: questionMeta.difficulty_tier || 2,
      adaptive_signal: strongStreak >= 2 ? "candidate_ready_for_harder_probe" : score <= 2 ? "probe_fundamentals" : "continue_baseline",
      red_flags: localFlags,
      requires_follow_up: Boolean(followUp),
      follow_up_prompt: followUp,
      answer_key_available_for_reviewer: Boolean(bankQuestion.answer_key)
    };
  });
  const followUps = enrichedAnswers
    .filter((answer) => answer.requires_follow_up)
    .map((answer) => ({
      question_id: answer.question_id,
      sequence: answer.sequence || null,
      difficulty: answer.difficulty,
      purpose: answer.purpose,
      prompt: answer.follow_up_prompt
    }));
  const answerFlags = enrichedAnswers.flatMap((answer) => answer.red_flags.map((flag) => `Q${answer.question_id || "manual"}: ${flag}`));
  return {
    answers: enrichedAnswers,
    integrity_flags: [...new Set([...(integrityFlags || []), ...answerFlags])].slice(0, 12),
    follow_up_questions: followUps,
    adaptive_summary: {
      adaptive_enabled: true,
      follow_up_required: followUps.length > 0,
      follow_up_count: followUps.length,
      weak_answer_count: weakCount,
      strongest_evidence_count: enrichedAnswers.filter((answer) => Number(answer.score || 0) >= 4 && !answer.requires_follow_up).length,
      recommendation_gate: followUps.length ? "Human follow-up required before downstream movement." : "Human review required; no automatic rejection or acceptance."
    }
  };
}

function buildAiInterviewReportSummary({ answers = [], integrityFlags = [], recommendation = "", compositePercent = 0, communicationScore = null }) {
  const strongAnswers = answers.filter((answer) => Number(answer.score || 0) >= 4 && !answer.requires_follow_up);
  const weakAnswers = answers.filter((answer) => Number(answer.score || 0) <= 2 || answer.requires_follow_up);
  const purposeLabel = (answer) => String(answer.purpose || answer.theme || "technical evidence").replaceAll("_", " ");
  const strengths = strongAnswers.slice(0, 4).map((answer) => `${purposeLabel(answer)}: ${answer.rationale || "strong practical evidence"}`);
  const gaps = weakAnswers.slice(0, 4).map((answer) => `${purposeLabel(answer)}: ${answer.follow_up_prompt || answer.rationale || "needs human follow-up"}`);
  const redFlags = [
    ...(integrityFlags || []),
    ...answers.flatMap((answer) => (answer.red_flags || []).map((flag) => `Q${answer.question_id || "manual"} ${flag}`))
  ].filter(Boolean);
  return {
    overall_recommendation: recommendation,
    composite_percent: Number(compositePercent || 0),
    technical_score: answers.length ? Math.round(answers.reduce((sum, answer) => sum + Number(answer.score || 0), 0) / answers.length) : null,
    communication_score: communicationScore,
    strengths: strengths.length ? strengths : ["Human reviewer should validate strengths during follow-up."],
    gaps: gaps.length ? gaps : ["No major AI-screening gaps detected; human review still required."],
    red_flags: [...new Set(redFlags)].slice(0, 8),
    follow_up_required: weakAnswers.some((answer) => answer.requires_follow_up) || redFlags.length > 0,
    follow_up_count: weakAnswers.filter((answer) => answer.requires_follow_up).length,
    transcript_available: true,
    human_review_required: true,
    no_automatic_rejection: true,
    client_safe_summary: "AI screening evidence supports ACME recruiter review only; final movement remains human-controlled."
  };
}

async function queueAiTechnicalInterviewFromScreening({ req = null, application, screeningRun, handoff, actorUserId = null, source = "whatsapp_screening" }) {
  if (!application || !screeningRun || !application.consent_flag) return null;
  const tenant = Number(screeningRun.tenant_id || application.tenant_id || tenantId());
  const existing = one(`
    SELECT ar.id, i.id AS interview_id, i.meeting_link
    FROM ai_agent_runs ar
    LEFT JOIN interviews i ON i.meeting_link = '/candidate/ai-interview/' || ar.id
    WHERE ar.tenant_id = ?
      AND ar.application_id = ?
      AND ar.agent_type = 'ai_technical_interview'
      AND ar.status NOT IN ('Closed', 'Expired')
    ORDER BY ar.id DESC
    LIMIT 1
  `, tenant, application.id);
  if (existing) {
    return {
      id: existing.id,
      interview_id: existing.interview_id || null,
      meeting_link: existing.meeting_link || aiInterviewLink(existing.id),
      reused: true
    };
  }
  const createdAt = nowIso();
  const durationMinutes = 30;
  const roleTitle = application.requisition_title || "General";
  const { questions, adaptive_plan: adaptivePlan } = buildAiInterviewQuestionSet(tenant, roleTitle, 10);
  const start = new Date(Date.now() + 30 * 60 * 1000);
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const mergedHandoff = {
    ...(handoff || buildScreeningHandoff(application, {})),
    source_agent_run_id: screeningRun.id,
    conversation_log: all(`
      SELECT direction, channel, role, message_type, content, created_at
      FROM ai_agent_messages
      WHERE run_id = ?
      ORDER BY created_at ASC, id ASC
    `, screeningRun.id),
    question_set: questions,
    adaptive_plan: adaptivePlan
  };
  const aiRunId = insert(db, "ai_agent_runs", {
    tenant_id: tenant,
    application_id: application.id,
    candidate_id: application.candidate_id,
    requisition_id: application.requisition_id,
    agent_type: "ai_technical_interview",
    channel: "web_link",
    status: "AI Interview Queued",
    current_step: "queued_from_screening_handoff",
    consent_status: "Verified",
    provider: agentProviderMode(),
    score: Number(application.score || 0),
    recommendation: "Candidate completed WhatsApp screening and has been queued for the governed AI technical interview.",
    handoff_json: json(mergedHandoff),
    compliance_json: json({
      consent_disclosure_required: true,
      time_box_minutes: durationMinutes,
      no_protected_questions: true,
      no_final_rejection_without_human: true,
      integrity_checks: ["response_time", "paste_detection_web", "focus_loss", "resume_consistency"],
      queued_from_screening_handoff: true,
      source_agent_run_id: screeningRun.id
    }),
    metadata_json: json({
      delivery_mode: "web_link",
      question_count: questions.length,
      adaptive_plan: adaptivePlan,
      role_title: roleTitle,
      source_agent_run_id: screeningRun.id,
      source,
      requested_panel_type: "AI technical interview after WhatsApp screening",
      requested_panel_start: start.toISOString(),
      requested_panel_end: end.toISOString(),
      requested_mode: "AI web interview",
      requested_timezone: "Asia/Dubai"
    }),
    started_at: createdAt,
    updated_at: createdAt,
    completed_at: null
  });
  const interviewId = insert(db, "interviews", {
    application_id: application.id,
    type: "AI Technical Screening",
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: "AI web interview",
    location: aiInterviewLink(aiRunId),
    timezone: "Asia/Dubai",
    outcome: "AI Interview Queued",
    meeting_link: aiInterviewLink(aiRunId),
    created_at: createdAt
  });
  const delivery = await deliverAiInterviewInvite({
    req,
    application,
    runId: aiRunId,
    durationMinutes,
    questionCount: questions.length,
    preferredChannel: "whatsapp",
    idempotencyKey: `AI-TI-AUTO-${aiRunId}`
  });
  insert(db, "ai_agent_messages", {
    tenant_id: tenant,
    run_id: aiRunId,
    direction: "outbound",
    channel: delivery.channel || "web_link",
    role: "agent",
    message_type: "interview_invite",
    content: delivery.message,
    metadata_json: json({
      question_ids: questions.map((question) => question.id),
      interview_id: interviewId,
      source_agent_run_id: screeningRun.id,
      source,
      delivery
    }),
    created_at: createdAt
  });
  if (application.stage !== "Interview") {
    update(db, "applications", { stage: "Interview", updated_at: createdAt }, "id = ?", [application.id]);
  }
  const ownerId = application.recruiter_id || roleUserId(tenant, ["Recruiter", "Admin"]) || actorUserId;
  if (ownerId) {
    insert(db, "notifications", {
      tenant_id: tenant,
      user_id: ownerId,
      title: "AI technical interview auto-queued",
      body: `${application.req_code} moved from WhatsApp screening handoff to AI technical interview. Candidate invite delivery: ${delivery.status}.`,
      severity: "Info",
      entity_type: "ai_agent_run",
      entity_id: aiRunId,
      route: aiInterviewLink(aiRunId),
      read_at: null,
      created_at: createdAt
    });
  }
  insert(db, "application_events", {
    application_id: application.id,
    event_type: "ai_technical_interview_auto_queued",
    from_stage: application.stage,
    to_stage: "Interview",
    actor_user_id: actorUserId,
    notes: `AI technical interview #${aiRunId} auto-queued from WhatsApp screening run #${screeningRun.id}.`,
    created_at: createdAt
  });
  enqueue("ai_agent_run", aiRunId, "ai.technical_interview.auto_queued_from_screening", {
    run_id: aiRunId,
    source_agent_run_id: screeningRun.id,
    interview_id: interviewId,
    application_id: application.id,
    question_count: questions.length,
    delivery
  });
  recordAiUsage(db, {
    tenantId: tenant,
    feature: "ai.agent.technical_interview.auto_queued_from_screening",
    entityType: "application",
    entityId: application.id,
    model: agentProviderMode(),
    promptVersion: "acme-ai-technical-interview-agent-v1",
    status: "completed",
    metadata: { run_id: aiRunId, interview_id: interviewId, source_agent_run_id: screeningRun.id, question_count: questions.length }
  });
  return {
    id: aiRunId,
    interview_id: interviewId,
    meeting_link: aiInterviewLink(aiRunId),
    delivery,
    reused: false
  };
}

function closeAiScreeningRunAsUnresponsive({ run, actorUserId = null, source = "manual_unresponsive_close" }) {
  if (!run || run.agent_type !== "whatsapp_screening") return null;
  const tenant = Number(run.tenant_id);
  const finalNudge = one(`
    SELECT id, created_at
    FROM ai_agent_messages
    WHERE run_id = ?
      AND direction = 'outbound'
      AND message_type = '72h_final'
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `, run.id);
  if (!finalNudge) {
    return {
      blocked: true,
      code: "FINAL_NUDGE_REQUIRED",
      message: "Send the 72h final follow-up before marking the candidate unresponsive."
    };
  }
  const inboundAfterFinal = one(`
    SELECT id
    FROM ai_agent_messages
    WHERE run_id = ?
      AND direction = 'inbound'
      AND created_at > ?
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `, run.id, finalNudge.created_at);
  if (inboundAfterFinal) {
    return {
      blocked: true,
      code: "CANDIDATE_REPLIED_AFTER_FINAL_NUDGE",
      message: "Candidate replied after the final nudge. Review the reply instead of closing as unresponsive."
    };
  }
  const application = run.application_id ? aiAgentApplicationContext(run.application_id, tenant) : null;
  const createdAt = nowIso();
  update(db, "ai_agent_runs", {
    status: "Unresponsive",
    current_step: "unresponsive_after_72h_final",
    recommendation: "Candidate did not respond after the 24h and 72h WhatsApp follow-up cadence. Human review can reopen if needed.",
    updated_at: createdAt,
    completed_at: createdAt
  }, "id = ?", [run.id]);
  if (application) {
    update(db, "applications", { status: "Unresponsive", updated_at: createdAt }, "id = ?", [application.id]);
    insert(db, "application_events", {
      application_id: application.id,
      event_type: "ai_whatsapp_screening_unresponsive",
      from_stage: application.stage,
      to_stage: application.stage,
      actor_user_id: actorUserId,
      notes: "AI WhatsApp screening closed as Unresponsive after final 72h follow-up with no candidate reply.",
      created_at: createdAt
    });
  }
  insert(db, "ai_agent_messages", {
    tenant_id: tenant,
    run_id: run.id,
    direction: "internal",
    channel: run.channel,
    role: "system",
    message_type: "unresponsive_close",
    content: "Candidate marked Unresponsive after final 72h WhatsApp follow-up and no inbound reply.",
    metadata_json: json({ final_nudge_message_id: finalNudge.id, final_nudge_at: finalNudge.created_at, source }),
    created_at: createdAt
  });
  const ownerId = application?.recruiter_id || roleUserId(tenant, ["Recruiter", "Admin"]) || actorUserId;
  if (ownerId) {
    insert(db, "notifications", {
      tenant_id: tenant,
      user_id: ownerId,
      title: "AI screening closed as Unresponsive",
      body: `${application?.req_code || "Candidate"} had no reply after the 72h final WhatsApp follow-up. Application status is now Unresponsive.`,
      severity: "Warning",
      entity_type: "ai_agent_run",
      entity_id: run.id,
      route: "/app/ai-insights#ai-recruitment-agents",
      read_at: null,
      created_at: createdAt
    });
  }
  enqueue("ai_agent_run", run.id, "ai.whatsapp_screening.unresponsive", {
    run_id: run.id,
    application_id: application?.id || run.application_id || null,
    candidate_id: run.candidate_id,
    final_nudge_message_id: finalNudge.id,
    source
  });
  return {
    blocked: false,
    run: { id: run.id, status: "Unresponsive", current_step: "unresponsive_after_72h_final" },
    application: application ? { id: application.id, status: "Unresponsive" } : null
  };
}

function bookAiScreeningSlot({ run, application, slot, actorUserId = null, source = "candidate_slot_selection" }) {
  if (!run || !application || !slot) return null;
  const tenant = Number(run.tenant_id || application.tenant_id || tenantId());
  const createdAt = nowIso();
  const start = new Date(slot.start_at);
  const end = new Date(slot.end_at);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const existing = one(`
    SELECT id
    FROM interviews
    WHERE application_id = ?
      AND scheduled_start = ?
      AND outcome NOT IN ('Cancelled', 'Rejected')
    ORDER BY id DESC
    LIMIT 1
  `, application.id, start.toISOString());
  const interviewId = existing?.id || insert(db, "interviews", {
    application_id: application.id,
    type: "AI screening recruiter discussion",
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: "Teams",
    location: "Recruiter calendar slot selected by candidate",
    timezone: slot.timezone || "Asia/Dubai",
    outcome: "Scheduled",
    meeting_link: null,
    created_at: createdAt
  });
  const reminders = queueAiInterviewReminders({
    tenant,
    createdBy: actorUserId,
    runId: run.id,
    interviewId,
    application,
    startAt: start.toISOString(),
    meetingLink: null,
    source
  });
  update(db, "ai_agent_runs", {
    status: "Call Scheduled",
    current_step: "call_scheduled",
    recommendation: "Candidate selected an offered recruiter calendar slot. Recruiter discussion is scheduled before final human movement.",
    handoff_json: json({
      ...parseJson(run.handoff_json, {}),
      preferred_timing_window: start.toISOString(),
      scheduled_call: { interview_id: interviewId, ...slot, source, reminder_ids: reminders.map((reminder) => reminder.id) }
    }),
    updated_at: createdAt
  }, "id = ?", [run.id]);
  update(db, "applications", { stage: "Interview", updated_at: createdAt }, "id = ?", [application.id]);
  insert(db, "ai_agent_messages", {
    tenant_id: tenant,
    run_id: run.id,
    direction: "outbound",
    channel: run.channel || "whatsapp",
    role: "agent",
    message_type: "calendar_invite_confirmation",
    content: `Your ACME Global Hub discussion is scheduled for ${start.toISOString()}. A calendar invite/reminder has been queued.`,
    metadata_json: json({ interview_id: interviewId, slot, source, reminders }),
    created_at: createdAt
  });
  insert(db, "application_events", {
    application_id: application.id,
    event_type: "ai_whatsapp_screening_call_scheduled",
    from_stage: application.stage,
    to_stage: "Interview",
    actor_user_id: actorUserId,
    notes: `Candidate selected recruiter discussion slot ${start.toISOString()} from AI screening.`,
    created_at: createdAt
  });
  const ownerId = application.recruiter_id || roleUserId(tenant, ["Recruiter", "Admin"]) || actorUserId;
  if (ownerId) {
    insert(db, "notifications", {
      tenant_id: tenant,
      user_id: ownerId,
      title: "AI screening call scheduled",
      body: `${application.req_code} - ${application.candidate_name} selected ${start.toISOString()}. Moved to: Scheduled Interview queue.`,
      severity: "Info",
      entity_type: "interview",
      entity_id: interviewId,
      route: "/app/interviews",
      read_at: null,
      created_at: createdAt
    });
  }
  enqueue("ai_agent_run", run.id, "ai.whatsapp_screening.call_scheduled", { run_id: run.id, application_id: application.id, interview_id: interviewId, slot, source, reminders });
  return { interview_id: interviewId, slot };
}

function buildAiAgentDailyDigest(tenantIdValue = tenantId()) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const runs = all(`
    SELECT ar.id, ar.agent_type, ar.status, ar.current_step, ar.score, ar.recommendation, ar.updated_at,
           c.full_name AS candidate_name, r.req_code, p.title AS requisition_title
    FROM ai_agent_runs ar
    LEFT JOIN candidates c ON c.id = ar.candidate_id
    LEFT JOIN requisitions r ON r.id = ar.requisition_id
    LEFT JOIN positions p ON p.id = r.position_id
    WHERE ar.tenant_id = ?
      AND ar.updated_at >= ?
    ORDER BY ar.updated_at DESC, ar.id DESC
  `, tenantIdValue, since);
  const messages = all(`
    SELECT am.message_type, am.direction, COUNT(*) AS count
    FROM ai_agent_messages am
    JOIN ai_agent_runs ar ON ar.id = am.run_id
    WHERE ar.tenant_id = ?
      AND am.created_at >= ?
    GROUP BY am.message_type, am.direction
    ORDER BY count DESC
  `, tenantIdValue, since);
  const tasks = all(`
    SELECT task_type, status, priority, COUNT(*) AS count
    FROM recruitment_tasks
    WHERE tenant_id = ?
      AND related_entity_type = 'ai_agent_run'
      AND created_at >= ?
    GROUP BY task_type, status, priority
    ORDER BY count DESC
  `, tenantIdValue, since);
  const byStatus = runs.reduce((acc, run) => {
    const key = `${run.agent_type}:${run.status}`;
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const handoffReady = runs.filter((run) => run.status === "Handoff Ready" || run.current_step === "handoff_ready").length;
  const scorecardsReady = runs.filter((run) => run.current_step === "scorecard_ready" || (run.agent_type === "ai_technical_interview" && run.status === "Completed")).length;
  const escalations = runs.filter((run) => run.status === "Escalated" || String(run.current_step || "").includes("escalation")).length;
  return {
    generated_at: nowIso(),
    window_hours: 24,
    totals: {
      runs_updated: runs.length,
      handoff_ready: handoffReady,
      scorecards_ready: scorecardsReady,
      escalations,
      messages_logged: messages.reduce((sum, row) => sum + Number(row.count || 0), 0),
      review_tasks_created: tasks.reduce((sum, row) => sum + Number(row.count || 0), 0)
    },
    status_mix: Object.entries(byStatus).map(([key, count]) => {
      const [agent_type, status] = key.split(":");
      return { agent_type, status, count };
    }),
    message_mix: messages.map((row) => ({
      message_type: row.message_type,
      direction: row.direction,
      count: Number(row.count || 0)
    })),
    task_mix: tasks.map((row) => ({
      task_type: row.task_type,
      status: row.status,
      priority: row.priority,
      count: Number(row.count || 0)
    })),
    latest_movements: runs.slice(0, 8).map((run) => ({
      run_id: run.id,
      agent_type: run.agent_type,
      candidate_name: run.candidate_name,
      req_code: run.req_code,
      requisition_title: run.requisition_title,
      status: run.status,
      current_step: run.current_step,
      score: run.score,
      recommendation: run.recommendation,
      updated_at: run.updated_at
    }))
  };
}

function aiAgentSummary() {
  seedAiQuestionBankIfEmpty();
  const currentTenantId = tenantId();
  const runs = all(`
    SELECT ar.*, c.full_name AS candidate_name, r.req_code, p.title AS requisition_title
    FROM ai_agent_runs ar
    LEFT JOIN candidates c ON c.id = ar.candidate_id
    LEFT JOIN requisitions r ON r.id = ar.requisition_id
    LEFT JOIN positions p ON p.id = r.position_id
    WHERE ar.tenant_id = ?
    ORDER BY ar.updated_at DESC, ar.id DESC
    LIMIT 20
  `, currentTenantId).map((run) => ({
    ...run,
    handoff: parseJson(run.handoff_json, {}),
    compliance: parseJson(run.compliance_json, {}),
    metadata: parseJson(run.metadata_json, {})
  }));
  const allRuns = all(`
    SELECT id, agent_type, status, current_step, score, recommendation, handoff_json, started_at, updated_at, completed_at
    FROM ai_agent_runs
    WHERE tenant_id = ?
  `, currentTenantId).map((run) => ({
    ...run,
    handoff: parseJson(run.handoff_json, {})
  }));
  const totals = {
    screening_active: runs.filter((run) => run.agent_type === "whatsapp_screening" && !["Completed", "Closed", "Escalated"].includes(run.status)).length,
    interview_active: runs.filter((run) => run.agent_type === "ai_technical_interview" && !["Completed", "Closed", "Escalated"].includes(run.status)).length,
    handoffs_ready: runs.filter((run) => run.current_step === "handoff_ready" || run.status === "Handoff Ready").length,
    escalations: runs.filter((run) => run.status === "Escalated").length
  };
  const kpiRows = all(`
    SELECT agent_type, status, COUNT(*) AS count, AVG(score) AS avg_score
    FROM ai_agent_runs
    WHERE tenant_id = ?
    GROUP BY agent_type, status
  `, currentTenantId);
  const applications = one("SELECT COUNT(*) AS count FROM applications WHERE tenant_id = ?", currentTenantId)?.count || 0;
  const screeningRuns = allRuns.filter((run) => run.agent_type === "whatsapp_screening");
  const interviewRuns = allRuns.filter((run) => run.agent_type === "ai_technical_interview");
  const inboundScreeningReplies = Number(one(`
    SELECT COUNT(DISTINCT ar.id) AS count
    FROM ai_agent_runs ar
    JOIN ai_agent_messages am ON am.run_id = ar.id
    WHERE ar.tenant_id = ?
      AND ar.agent_type = 'whatsapp_screening'
      AND am.direction = 'inbound'
  `, currentTenantId)?.count || 0);
  const handoffReady = screeningRuns.filter((run) => run.current_step === "handoff_ready" || run.status === "Handoff Ready").length;
  const completedInterviews = interviewRuns.filter((run) => ["Completed", "Handoff Ready"].includes(run.status) || run.current_step === "scorecard_ready").length;
  const passedInterviews = interviewRuns.filter((run) => {
    if (!(["Completed", "Handoff Ready"].includes(run.status) || run.current_step === "scorecard_ready")) return false;
    const recommendation = String(run.recommendation || "").toLowerCase();
    return recommendation.includes("proceed") || Number(run.score || 0) >= 72;
  }).length;
  const reviewTasks = all(`
    SELECT id, task_type, priority, status, due_at, completed_at, related_entity_id
    FROM recruitment_tasks
    WHERE tenant_id = ?
      AND (
        related_entity_type = 'ai_agent_run'
        OR task_type LIKE 'AI screening%'
        OR task_type LIKE 'AI interview%'
      )
  `, currentTenantId);
  const now = Date.now();
  const openReviewTasks = reviewTasks.filter((task) => !["Completed", "Done", "Cancelled"].includes(task.status));
  const overdueReviewTasks = openReviewTasks.filter((task) => task.due_at && new Date(task.due_at).getTime() < now);
  const completedReviewTasks = reviewTasks.filter((task) => ["Completed", "Done"].includes(task.status) || task.completed_at);
  const targetKpis = {
    response_rate: 60,
    interest_rate: 40,
    resume_return_rate: 80,
    interview_completion: 70,
    recruiter_time_saved_hours_per_hire: 6,
    time_to_first_call_hours: 48
  };
  const percent = (numerator, denominator) => denominator ? Math.max(0, Math.min(100, Math.round((numerator / denominator) * 100))) : 0;
  const kpis = {
    response_rate: percent(inboundScreeningReplies, screeningRuns.length),
    interest_rate: percent(handoffReady, screeningRuns.length),
    resume_return_rate: percent(handoffReady, screeningRuns.length),
    interview_completion: percent(completedInterviews, interviewRuns.length),
    interview_pass_rate: percent(passedInterviews, completedInterviews),
    automation_coverage: percent(allRuns.length, applications),
    recruiter_time_saved_hours: Math.round((handoffReady + completedInterviews) * 0.75),
    open_human_review_tasks: openReviewTasks.length,
    overdue_human_review_tasks: overdueReviewTasks.length,
    completed_human_review_tasks: completedReviewTasks.length,
    human_review_task_completion: percent(completedReviewTasks.length, reviewTasks.length),
    time_to_first_call_hours: screeningRuns.length ? Math.round(screeningRuns.reduce((sum, run) => {
      const started = new Date(run.started_at).getTime();
      const completedAt = new Date(run.completed_at || run.updated_at || run.started_at).getTime();
      return sum + Math.max(0, completedAt - started) / 3600000;
    }, 0) / screeningRuns.length) : 0
  };
  const kpiScorecard = Object.entries({
    response_rate: "Response rate",
    interest_rate: "Interest rate",
    resume_return_rate: "Resume return / handoff rate",
    interview_completion: "Interview completion",
    interview_pass_rate: "Interview pass rate",
    time_to_first_call_hours: "Time to first call"
  }).map(([key, label]) => {
    const actual = kpis[key] || 0;
    const target = targetKpis[key] || 0;
    const monitoredOnly = key === "interview_pass_rate";
    const lowerIsBetter = key === "time_to_first_call_hours";
    return {
      key,
      label,
      actual,
      target,
      unit: key === "time_to_first_call_hours" ? "hours" : "%",
      target_label: monitoredOnly ? "Pilot baseline" : null,
      status: monitoredOnly ? "Monitored" : lowerIsBetter ? (actual && actual <= target ? "On target" : "Needs attention") : (actual >= target ? "On target" : "Behind target")
    };
  });
  const weekKey = (value) => {
    const date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime())) return "Unscheduled";
    const first = new Date(date.getFullYear(), 0, 1);
    const days = Math.floor((date - first) / 86400000);
    const week = Math.ceil((days + first.getDay() + 1) / 7);
    return `${date.getFullYear()}-W${String(week).padStart(2, "0")}`;
  };
  const weeklyMap = new Map();
  allRuns.forEach((run) => {
    const key = weekKey(run.started_at);
    const row = weeklyMap.get(key) || {
      week: key,
      started: 0,
      replied_or_completed: 0,
      handoff_ready: 0,
      declined_or_closed: 0,
      escalated: 0,
      dropoff: 0
    };
    row.started += 1;
    if (["Completed", "Handoff Ready"].includes(run.status) || ["handoff_ready", "scorecard_ready"].includes(run.current_step)) row.replied_or_completed += 1;
    if (run.status === "Handoff Ready" || run.current_step === "handoff_ready") row.handoff_ready += 1;
    if (["Declined", "Closed"].includes(run.status)) row.declined_or_closed += 1;
    if (run.status === "Escalated") row.escalated += 1;
    row.dropoff = Math.max(0, row.started - row.replied_or_completed);
    weeklyMap.set(key, row);
  });
  const fairnessRows = all(`
    SELECT ar.id AS run_id, ar.score AS run_score, ar.recommendation, ar.completed_at,
           c.source AS candidate_source, c.work_auth,
           p.title AS role_title,
           s.overall AS scorecard_overall, s.criteria_json
    FROM ai_agent_runs ar
    JOIN applications a ON a.id = ar.application_id
    JOIN candidates c ON c.id = ar.candidate_id
    JOIN requisitions r ON r.id = ar.requisition_id
    JOIN positions p ON p.id = r.position_id
    LEFT JOIN interviews i ON i.meeting_link = '/candidate/ai-interview/' || ar.id
    LEFT JOIN scorecards s ON s.interview_id = i.id
    WHERE ar.tenant_id = ?
      AND ar.agent_type = 'ai_technical_interview'
      AND (ar.status = 'Completed' OR ar.current_step = 'scorecard_ready')
    ORDER BY ar.completed_at DESC, ar.id DESC
    LIMIT 250
  `, currentTenantId).map((row) => ({
    ...row,
    score: Number(row.scorecard_overall ?? row.run_score ?? 0),
    criteria: parseJson(row.criteria_json, {})
  }));
  const bucketAudit = (label, getKey) => {
    const buckets = new Map();
    fairnessRows.forEach((row) => {
      const key = getKey(row) || "Not specified";
      const bucket = buckets.get(key) || { label: key, count: 0, score_total: 0, proceed: 0, hold: 0, follow_up_required: 0 };
      bucket.count += 1;
      bucket.score_total += row.score;
      const recommendation = String(row.criteria?.recommendation || row.recommendation || "").toLowerCase();
      if (recommendation.includes("proceed")) bucket.proceed += 1;
      if (recommendation.includes("hold")) bucket.hold += 1;
      if (row.criteria?.adaptive_summary?.follow_up_required) bucket.follow_up_required += 1;
      buckets.set(key, bucket);
    });
    return {
      dimension: label,
      buckets: Array.from(buckets.values())
        .map((bucket) => ({
          label: bucket.label,
          sample_size: bucket.count,
          average_score: bucket.count ? Math.round(bucket.score_total / bucket.count) : 0,
          proceed_rate: percent(bucket.proceed, bucket.count),
          hold_rate: percent(bucket.hold, bucket.count),
          follow_up_rate: percent(bucket.follow_up_required, bucket.count),
          reliability: bucket.count >= 20 ? "usable" : bucket.count >= 5 ? "directional" : "low_sample"
        }))
        .sort((a, b) => b.sample_size - a.sample_size)
        .slice(0, 8)
    };
  };
  const fairnessAudit = {
    scope: "AI technical interview scorecards only",
    sample_size: fairnessRows.length,
    protected_attributes_excluded: true,
    human_review_required: true,
    automatic_rejection_blocked: true,
    reliability_note: fairnessRows.length >= 30
      ? "Sample is large enough for directional monitoring; investigate gaps before changing thresholds."
      : "Sample is too small for statistical conclusions; use this as an operational early-warning view only.",
    dimensions: [
      bucketAudit("Role family", (row) => row.role_title),
      bucketAudit("Candidate source", (row) => row.candidate_source),
      bucketAudit("Work authorization", (row) => row.work_auth)
    ]
  };
  const calibrationRows = all(`
    SELECT ar.id AS run_id, ar.score AS ai_score, ar.recommendation,
           a.id AS application_id, c.full_name AS candidate_name, r.req_code,
           ai_scorecard.overall AS ai_scorecard_overall,
           manual_scorecard.overall AS manual_scorecard_overall,
           manual_scorecard.comments AS manual_comments
    FROM ai_agent_runs ar
    JOIN applications a ON a.id = ar.application_id
    JOIN candidates c ON c.id = ar.candidate_id
    JOIN requisitions r ON r.id = ar.requisition_id
    LEFT JOIN interviews ai_interview ON ai_interview.meeting_link = '/candidate/ai-interview/' || ar.id
    LEFT JOIN scorecards ai_scorecard ON ai_scorecard.interview_id = ai_interview.id
    LEFT JOIN interviews manual_interview
      ON manual_interview.application_id = a.id
     AND manual_interview.type NOT LIKE '%AI%'
    LEFT JOIN scorecards manual_scorecard
      ON manual_scorecard.interview_id = manual_interview.id
    WHERE ar.tenant_id = ?
      AND ar.agent_type = 'ai_technical_interview'
      AND (ar.status = 'Completed' OR ar.current_step = 'scorecard_ready')
    ORDER BY ar.completed_at DESC, ar.id DESC
    LIMIT 50
  `, currentTenantId).filter((row) => row.manual_scorecard_overall !== null && row.manual_scorecard_overall !== undefined);
  const calibrationPairs = calibrationRows.map((row) => {
    const aiScore = Number(row.ai_scorecard_overall ?? row.ai_score ?? 0);
    const manualScore = Number(row.manual_scorecard_overall || 0);
    return {
      run_id: row.run_id,
      application_id: row.application_id,
      candidate_name: row.candidate_name,
      req_code: row.req_code,
      ai_score: aiScore,
      manual_score: manualScore,
      variance: Math.abs(aiScore - manualScore),
      recommendation: row.recommendation,
      manual_comments: row.manual_comments
    };
  });
  const calibrationAudit = {
    mode: "shadow_calibration",
    target_pairs: 30,
    completed_pairs: calibrationPairs.length,
    readiness: calibrationPairs.length >= 30 ? "ready_for_threshold_tuning" : "collect_more_manual_comparisons",
    average_variance: calibrationPairs.length ? Math.round(calibrationPairs.reduce((sum, row) => sum + row.variance, 0) / calibrationPairs.length) : null,
    within_10_points_rate: percent(calibrationPairs.filter((row) => row.variance <= 10).length, calibrationPairs.length),
    next_action: calibrationPairs.length >= 30
      ? "Review variances by role family and tune rubric thresholds before go-live."
      : `Need ${Math.max(0, 30 - calibrationPairs.length)} more manual interview comparisons to satisfy the PDF calibration gate.`,
    latest_pairs: calibrationPairs.slice(0, 8)
  };
  return {
    provider_mode: agentProviderMode(),
    totals,
    runs,
    question_bank: {
      active_questions: one("SELECT COUNT(*) AS count FROM ai_interview_question_bank WHERE tenant_id = ? AND active = 1", currentTenantId)?.count || 0,
      roles_covered: one("SELECT COUNT(DISTINCT role_title) AS count FROM ai_interview_question_bank WHERE tenant_id = ? AND active = 1", currentTenantId)?.count || 0
    },
    kpis,
    operational_queue: {
      open_review_tasks: openReviewTasks.length,
      overdue_review_tasks: overdueReviewTasks.length,
      completed_review_tasks: completedReviewTasks.length,
      completion_rate: percent(completedReviewTasks.length, reviewTasks.length),
      high_priority_open: openReviewTasks.filter((task) => task.priority === "High").length,
      latest_tasks: reviewTasks
        .slice()
        .sort((a, b) => new Date(b.due_at || b.completed_at || 0).getTime() - new Date(a.due_at || a.completed_at || 0).getTime())
        .slice(0, 5)
        .map((task) => ({
          id: task.id,
          task_type: task.task_type,
          status: task.status,
          priority: task.priority,
          due_at: task.due_at,
          related_run_id: task.related_entity_id
        }))
    },
    targets: targetKpis,
    kpi_scorecard: kpiScorecard,
    daily_digest: buildAiAgentDailyDigest(currentTenantId),
    fairness_audit: fairnessAudit,
    calibration_audit: calibrationAudit,
    weekly_dropoff: Array.from(weeklyMap.values()).sort((a, b) => b.week.localeCompare(a.week)).slice(0, 8),
    status_mix: kpiRows.map((row) => ({
      agent_type: row.agent_type,
      status: row.status,
      count: Number(row.count || 0),
      avg_score: Math.round(Number(row.avg_score || 0))
    })),
    guardrails: [
      "Consent check before WhatsApp, AI test, or AI interview",
      "STOP opt-out is final and closes the agent run",
      "No protected-attribute questions",
      "No automated rejection; human confirmation required",
      "Escalate ambiguity after two failed clarification attempts",
      "Full handoff package stored with conversation trace"
    ],
    workstreams: [
      { title: "WhatsApp screening agent", status: "Backend contract ready", detail: "Runs store consent, conversation steps, handoff package, and recruiter notifications." },
      { title: "AI technical interview agent", status: "Question bank ready", detail: "Role question bank, rubric, interview session, scorecard, and human review gate are wired." },
      { title: "KPI reporting", status: "Live from agent tables", detail: "Response, completion, coverage, handoff, and escalation metrics update from backend data." }
    ]
  };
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
        : "Rules ranker active; Amazon Bedrock gated"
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
    recruitment_agents: aiAgentSummary(),
    ai_screening_automation: aiScreeningAutomationQueue(),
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
      mode: integrationRuntimeStatus().bedrock.configured ? "Amazon Bedrock assisted with SQL context" : integrationRuntimeStatus().openai.configured ? "Provider assisted with SQL context" : "Deterministic SQL answer mode"
    }
  };
}

function reports() {
  return managementReportPayload(tenantId());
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
  const { before_json, after_json, details_json, ...event } = row;
  return {
    ...event,
    before: maskAuditValue(parseJson(before_json, null)),
    after: maskAuditValue(parseJson(after_json, null)),
    details: maskAuditValue(parseJson(details_json, null)),
    actor: row.actor_name ? { id: row.actor_user_id, full_name: row.actor_name, email: row.actor_email } : null
  };
}

const auditSelect = `
  SELECT al.*, COALESCE(al.actor_name_snapshot, u.full_name) AS actor_name, u.email AS actor_email
  FROM rmm_audit_events al
  LEFT JOIN users u ON u.id = al.actor_user_id AND u.tenant_id = al.tenant_id
`;

const auditReadRoles = new Set(["Admin", "Divisional Manager"]);
function requireAuditAccess(req, res, next) {
  if (!auditReadRoles.has(roleFromReq(req))) {
    return res.status(403).json(apiError(req, "AUDIT_ACCESS_REQUIRED", "Audit access requires a Super Admin or Divisional Manager role."));
  }
  next();
}

const auditQuerySchema = z.object({
  actor: z.string().trim().max(180).optional(),
  actor_id: z.coerce.number().int().positive().optional(),
  entity: z.string().trim().max(100).optional(),
  action: z.string().trim().max(100).optional(),
  search: z.string().trim().max(180).optional(),
  source: z.enum(["authentication", "record_change", "workflow"]).optional(),
  from: z.union([z.iso.date(), z.iso.datetime({ offset: true })]).optional(),
  to: z.union([z.iso.date(), z.iso.datetime({ offset: true })]).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0)
});

function auditQuery(req, { actor, actor_id, entity, action, search, source, from, to }) {
  const clauses = ["al.tenant_id = ?"];
  const params = [tenantId(req)];
  const textFilters = [
    [actor, ["COALESCE(al.actor_name_snapshot, u.full_name, 'System')", "COALESCE(u.email, '')"]],
    [entity, ["al.entity"]],
    [action, ["al.action"]],
    [search, ["al.entity", "al.action", "COALESCE(al.actor_name_snapshot, u.full_name, 'System')", "CAST(al.entity_id AS TEXT)", "COALESCE(al.correlation_id, '')"]]
  ];
  for (const [value, columns] of textFilters) {
    if (!value) continue;
    clauses.push(`(${columns.map((column) => `strpos(lower(${column}), lower(?)) > 0`).join(" OR ")})`);
    params.push(...columns.map(() => value));
  }
  if (actor_id) {
    clauses.push("al.actor_user_id = ?");
    params.push(actor_id);
  }
  if (source) {
    clauses.push("al.source = ?");
    params.push(source);
  }
  if (from) {
    clauses.push("al.created_at >= ?");
    params.push(new Date(from).toISOString());
  }
  if (to) {
    clauses.push("al.created_at <= ?");
    params.push(to.length === 10 ? `${to}T23:59:59.999Z` : new Date(to).toISOString());
  }
  return { where: `WHERE ${clauses.join(" AND ")}`, params };
}

function auditRows(req, filters) {
  const { where, params } = auditQuery(req, filters);
  return {
    rows: all(`${auditSelect} ${where} ORDER BY al.created_at DESC, al.id DESC LIMIT ? OFFSET ?`, ...params, filters.limit, filters.offset).map(auditRowDto),
    total: one(`SELECT COUNT(*) AS count FROM rmm_audit_events al LEFT JOIN users u ON u.id = al.actor_user_id AND u.tenant_id = al.tenant_id ${where}`, ...params).count
  };
}

function auditRecord(req, id) {
  const event = one(`${auditSelect} WHERE al.tenant_id = ? AND al.id = ?`, tenantId(req), id);
  return event ? auditRowDto(event) : null;
}

function auditSummary(req) {
  const rows = all(`
    SELECT entity, action, COUNT(*) AS count, MAX(created_at) AS last_event_at
    FROM rmm_audit_events
    WHERE tenant_id = ?
    GROUP BY entity, action
    ORDER BY count DESC, MAX(created_at) DESC
  `, tenantId(req));
  const totals = all(`
    SELECT entity, COUNT(*) AS count
    FROM rmm_audit_events
    WHERE tenant_id = ?
    GROUP BY entity ORDER BY count DESC
  `, tenantId(req));
  const eventsToday = one(`
    SELECT COUNT(*) AS count FROM rmm_audit_events
    WHERE tenant_id = ? AND created_at >= ?
  `, tenantId(req), `${nowIso().slice(0, 10)}T00:00:00.000Z`).count;
  return {
    total_events: totals.reduce((sum, row) => sum + Number(row.count || 0), 0),
    events_today: eventsToday,
    by_entity: totals,
    by_action: rows
  };
}

function masterData() {
  const liveSessionCutoff = new Date(Date.now() - (Number(process.env.RMM_STAFF_SESSION_IDLE_SECONDS || 1800) * 1000)).toISOString();
  update(db, "user_sessions", {
    status: "expired",
    revoked_at: nowIso()
  }, "actor_type = 'staff' AND status = 'active' AND last_seen_at < ?", [liveSessionCutoff]);
  sessionContextCache.clear();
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
    users: all(`
      SELECT
        u.id,
        u.full_name,
        u.email,
        u.avatar_initials,
        u.job_title,
        u.status,
        u.credential_status,
        tu.status AS tenant_status,
        COALESCE((
          SELECT r.name
          FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = u.id
          ORDER BY CASE r.name
            WHEN 'Admin' THEN 0
            WHEN 'Divisional Manager' THEN 1
            WHEN 'Sales - Business Development Manager' THEN 2
            WHEN 'Recruiter' THEN 3
            ELSE 8
          END
          LIMIT 1
        ), 'Recruiter') AS role,
        (
          SELECT COUNT(*)
          FROM user_sessions us
          WHERE us.user_id = u.id
            AND us.tenant_id = u.tenant_id
            AND us.status = 'active'
            AND us.expires_at > ?
            AND us.last_seen_at >= ?
        ) AS active_sessions
      FROM users u
      LEFT JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = u.tenant_id
      WHERE u.tenant_id = ?
      ORDER BY
        CASE COALESCE((
          SELECT r.name
          FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = u.id
          ORDER BY CASE r.name
            WHEN 'Admin' THEN 0
            WHEN 'Divisional Manager' THEN 1
            WHEN 'Sales - Business Development Manager' THEN 2
            WHEN 'Recruiter' THEN 3
            ELSE 8
          END
          LIMIT 1
        ), 'Recruiter')
          WHEN 'Admin' THEN 0
          WHEN 'Divisional Manager' THEN 1
          WHEN 'Sales - Business Development Manager' THEN 2
          WHEN 'Recruiter' THEN 3
          ELSE 8
        END,
        u.full_name
    `, nowIso(), liveSessionCutoff, tenantId()),
    roles: demoRoleRows(),
    stages: STAGES
  };
}

function integrationRows(req = {}) {
  const readiness = providerReadiness({ db, tenantId: tenantId() });
  return {
    providers: readiness,
    readiness: roleAllows(req.auth?.role, "Admin") ? readiness : [],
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
    "application-insights",
    "azure-ai-search",
    "azure-blob",
    "azure-openai",
    "business-central",
    "d365",
    "document-intelligence",
    "service-bus"
  ].forEach((providerKey) => {
    db.prepare("DELETE FROM integration_providers WHERE tenant_id = ? AND provider_key = ?").run(installedTenantId, providerKey);
  });

  [
    ["recommendations.rules_ranker", 1, { rollout: "all recruiters", source: "enterprise install default" }],
    ["recommendations.semantic_match", 0, { rollout: "provider setup required", provider: "Amazon Bedrock" }],
    ["ai.resume_parsing", 0, { rollout: "document AI setup required", provider: "Amazon Bedrock" }],
    ["ai.analytics_copilot", 0, { rollout: "leadership workspace pilot", provider: "Amazon Bedrock" }],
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
    ["aws-cognito", "Amazon Cognito", "Identity", "P0", "Configuration required", null, "IWorkforceIdentityProvider"],
    ["aws-cognito-client", "Amazon Cognito Client Users", "Identity", "P0", "Configuration required", null, "IExternalIdentityProvider"],
    ["aws-s3", "Amazon S3 Documents", "Documents", "P0", "Configuration required", null, "IDocumentStorageProvider"],
    ["aws-sqs", "Amazon SQS Outbox", "Queue", "P0", "Configuration required", null, "IMessageBus"],
    ["eventbridge-scheduler", "Amazon EventBridge Scheduler", "Scheduling", "P0", "Configuration required", null, "ISchedulerProvider"],
    ["entra", "Microsoft Entra ID", "Identity", "P0", "Configuration required", null, "IWorkforceIdentityProvider"],
    ["external-id", "Microsoft Entra External ID", "Identity", "P0", "Configuration required", null, "IExternalIdentityProvider"],
    ["graph-mail", "Microsoft Graph Mail", "Messaging", "P0", "Configuration required", null, "IGraphMailProvider"],
    ["graph-calendar", "Microsoft Graph Calendar", "Scheduling", "P0", "Configuration required", null, "IGraphCalendarProvider"],
    ["graph-teams", "Microsoft Graph Teams", "Scheduling", "P0", "Configuration required", null, "IGraphTeamsProvider"],
    ["sharepoint", "Microsoft SharePoint", "Documents", "P1", "Configuration required", null, "ISharePointRepositoryProvider"],
    ["amazon-bedrock", "Amazon Bedrock", "AI", "P0", "Feature gated", "recommendations.semantic_match", "IAiGenerationProvider"],
    ["rds-postgres", "Amazon RDS PostgreSQL", "Database", "P0", "Configuration required", null, "IRelationalDatabaseProvider"],
    ["linkedin", "LinkedIn Job Posting", "Job Board", "P1", "Feature gated", "jobboards.linkedin", "IJobBoardProvider"],
    ["bayt", "Bayt Job Posting", "Job Board", "P1", "Configuration required", null, "IJobBoardProvider"],
    ["assessment-provider", "Assessment Provider", "Assessment", "P1", "Feature gated", "assessments.provider", "IAssessmentProvider"],
    ["background-check", "Background Check Provider", "Screening", "P1", "Feature gated", "screening.background_checks", "IBackgroundCheckProvider"],
    ["docusign", "DocuSign", "E-signature", "P1", "Configuration required", null, "IESignProvider"],
    ["smtp", "SMTP/SendGrid", "Messaging", "P0", "Configuration required", null, "IEmailProvider"],
    ["twilio", "Twilio SMS/WhatsApp", "Messaging", "P1", "Feature gated", "messaging.whatsapp", "ISmsProvider"],
    ["cloudwatch", "Amazon CloudWatch", "Observability", "P0", "Configuration required", null, "ITelemetryProvider"]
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

function savedAdminSession(req) {
  const rawToken = parseCookies(req)[adminSessionCookie];
  if (!rawToken) return null;
  const session = one(`
    SELECT *
    FROM user_sessions
    WHERE session_token_hash = ?
      AND actor_type = 'staff'
      AND status = 'active'
      AND expires_at > ?
    LIMIT 1
  `, sha256(rawToken), nowIso());
  if (!session) return null;
  const actor = userContext(session.user_id);
  if (!actor || actor.role !== "Admin") return null;
  update(db, "user_sessions", { last_seen_at: nowIso() }, "id = ? AND status = 'active'", [session.id]);
  return { rawToken, session, actor };
}

function authMe(req) {
  const session = sessionFromRequest(req);
  if (!session) return { authenticated: false };
  const savedAdmin = savedAdminSession(req);
  return {
    authenticated: true,
    actor_type: session.actor_type,
    role: session.role,
    tenant_id: session.tenant_id,
    session_id: session.session_id,
    actor: session.actor,
    impersonation: savedAdmin && savedAdmin.session.id !== session.session_id ? {
      active: true,
      admin: savedAdmin.actor
    } : null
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
  const scoringProvider = process.env.SAGEMAKER_ENABLED === "true" ? new SageMakerScoringProvider() : null;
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
    model_name: scoringProvider?.config.configured ? "sagemaker-scoring" : activeModel?.model_name || "rules-ranker",
    model_version: activeModel?.model_version || "2026.05-rules-v1",
    mode: scoringProvider?.config.configured ? "external-inference" : activeModel?.mode || "deterministic",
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
    const baselineScore = hardFailures.length ? Math.min(49, Math.round(raw)) : Math.max(0, Math.min(100, Math.round(raw)));
    const modelStarted = Date.now();
    const modelScore = await scoreWithSageMaker({
      provider: scoringProvider,
      baselineScore,
      hardFailures,
      features: {
        skills_match: skillsMatch,
        experience_fit: experienceFit,
        assessment_score: assessmentScore,
        profile_quality: profileQuality,
        semantic_match: semanticMatch,
        resume_recency: recencyScore,
        budget_penalty: Math.round(budgetPenalty)
      }
    });
    const score = modelScore.score;
    if (scoringProvider) {
      providerCallLog(req, {
        provider_key: "amazon-sagemaker",
        operation: "recommendation.score",
        status: modelScore.source === "sagemaker" ? "completed" : modelScore.errorCode ? "failed" : "skipped",
        latency_ms: Date.now() - modelStarted,
        error_code: modelScore.errorCode
      });
      recordAiUsage(db, {
        tenantId: tenantId(),
        feature: "recommendation.scoring",
        entityType: "application",
        entityId: application.id,
        model: modelScore.modelVersion || scoringProvider.config.endpointName || "deterministic-fallback",
        requestId: modelScore.requestId || null,
        latencyMs: Date.now() - modelStarted,
        status: modelScore.source === "sagemaker" ? "completed" : "fallback",
        errorCode: modelScore.errorCode,
        metadata: { run_id: runId, requisition_id: Number(requisitionId), human_review_required: true }
      });
    }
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
        protected_feature_policy: "excluded_before_scoring",
        score_source: modelScore.source,
        model_version: modelScore.modelVersion,
        fallback_code: modelScore.errorCode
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
      const aiProviderKey = integrationRuntimeStatus().bedrock.configured ? "amazon-bedrock" : "openai";
      explanation.ai = ai.used ? {
        provider: aiProviderKey,
        model: ai.model,
        summary: ai.explanation.summary,
        strengths: ai.explanation.strengths || [],
        risks: ai.explanation.risks || [],
        recruiter_next_step: ai.explanation.recruiter_next_step
      } : { provider: aiProviderKey, status: ai.reason };
      providerCallLog(req, {
        provider_key: aiProviderKey,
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
      const aiProviderKey = integrationRuntimeStatus().bedrock.configured ? "amazon-bedrock" : "openai";
      explanation.ai = { provider: aiProviderKey, status: "failed", fallback: true };
      providerCallLog(req, {
        provider_key: aiProviderKey,
        operation: "recommendation.explain",
        status: "failed",
        latency_ms: Date.now() - aiStarted,
        error_code: error.code || error.message?.slice(0, 80) || "ai_failed"
      });
      recordAiUsage(db, {
        tenantId: tenantId(),
        feature: "recommendation.explanation",
        entityType: "application",
        entityId: application.id,
        model: aiProviderKey,
        promptVersion: "rmm-recommendation-explanation-v1",
        latencyMs: Date.now() - aiStarted,
        status: "failed",
        errorCode: error.code || error.message?.slice(0, 80) || "ai_failed",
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
    model: scoringProvider?.config.configured
      ? { name: "sagemaker-scoring", version: "endpoint-managed", mode: "external-inference-with-deterministic-fallback" }
      : activeModel ? { name: activeModel.model_name, version: activeModel.model_version, mode: activeModel.mode } : { name: "rules-ranker", version: "2026.05-rules-v1", mode: "deterministic" },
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

app.get("/api/cron/warmup", (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return res.status(503).json({ ok: false, error: "Cron authentication is not configured" });
  }
  if (!timingSafeStringEqual(req.get("authorization"), `Bearer ${cronSecret}`)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  const tenant = one("SELECT id, name FROM tenants ORDER BY id LIMIT 1");
  const tenantValue = tenant?.id || 1;
  const checks = {
    tenant_configured: Boolean(tenant),
    users: one("SELECT COUNT(*) AS count FROM users WHERE tenant_id = ?", tenantValue)?.count || 0,
    requisitions: one("SELECT COUNT(*) AS count FROM requisitions WHERE tenant_id = ?", tenantValue)?.count || 0,
    candidates: one("SELECT COUNT(*) AS count FROM candidates WHERE tenant_id = ?", tenantValue)?.count || 0,
    service_clients: one("SELECT COUNT(*) AS count FROM service_clients WHERE tenant_id = ?", tenantValue)?.count || 0,
    service_requirements: one("SELECT COUNT(*) AS count FROM service_requirements WHERE tenant_id = ?", tenantValue)?.count || 0
  };
  res.json({
    ok: Boolean(tenant),
    service: "acme-rmm-api",
    purpose: "vercel-cron-warmup",
    checks,
    timestamp: nowIso()
  });
});

app.all("/api/cron/dispatch", async (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return res.status(503).json({ ok: false, error: "Cron authentication is not configured" });
  }
  if (!timingSafeStringEqual(req.get("authorization"), `Bearer ${cronSecret}`)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  if (process.env.RMM_SCHEDULED_DISPATCH === "false") {
    return res.json({ ok: true, purpose: "scheduled-dispatch", enabled: false });
  }
  const limit = Math.max(1, Math.min(50, Number(req.query.limit || req.body?.limit || 10)));
  const [serviceEmail, plannerReminders, managementReports] = await Promise.all([
    dispatchServiceEmailOutbox({ limit }),
    dispatchPlannerEmailReminders({ limit }),
    dispatchDueManagementReports({ limit })
  ]);
  res.json({
    ok: true,
    service: "acme-rmm-api",
    purpose: "scheduled-dispatch",
    processed: {
      service_email_outbox: serviceEmail.length,
      planner_email_reminders: plannerReminders.length,
      management_reports: managementReports.length
    },
    results: { serviceEmail, plannerReminders, managementReports },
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

function aiInterviewRunForVoice(runId) {
  return one(`
    SELECT ar.*, c.full_name AS candidate_name, c.email_normalized, c.phone_normalized,
           r.req_code, p.title AS requisition_title
    FROM ai_agent_runs ar
    JOIN candidates c ON c.id = ar.candidate_id
    JOIN requisitions r ON r.id = ar.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE ar.id = ? AND ar.agent_type = 'ai_technical_interview'
  `, runId);
}

function voiceInterviewQuestions(run) {
  return parseJson(run?.handoff_json, {}).question_set || [];
}

function voiceQuestionRecordTwiml(run, questionIndex = 0, { includeIntro = false } = {}) {
  const questions = voiceInterviewQuestions(run);
  const question = questions[questionIndex];
  if (!question) {
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">There are no interview questions available for this session. ACME Global Hub will contact you.</Say><Hangup /></Response>`;
  }
  const intro = includeIntro ? [
    "Hello. This is the ACME Global Hub AI interview assistant.",
    `This call is for ${run.requisition_title}.`,
    "I will ask one question at a time. After each question, please answer after the beep.",
    "Your answers will be transcribed and evaluated against the role question bank. A human recruiter will review the scorecard before any decision."
  ] : [];
  const lines = [
    ...intro,
    `Question ${questionIndex + 1} of ${questions.length}. ${question.question}`,
    "Please answer with specific project examples, tools used, decisions taken, and measurable outcomes."
  ];
  const sayBlocks = lines.map((line) => `<Say voice="alice">${escapeXml(line)}</Say>`).join("");
  const action = publicCapabilityPath(`/api/webhooks/ai-interview-calls/${run.id}/transcript?q=${encodeURIComponent(String(questionIndex + 1))}`, "ai-interview-call", run.id);
  const retry = publicCapabilityPath(`/api/webhooks/ai-interview-calls/${run.id}/twiml?q=${encodeURIComponent(String(questionIndex))}`, "ai-interview-call", run.id);
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech" action="${escapeXml(action)}" method="POST" speechTimeout="auto" timeout="8" language="en-US">${sayBlocks}</Gather><Say voice="alice">I did not hear an answer. Please try this question again.</Say><Redirect method="POST">${escapeXml(retry)}</Redirect></Response>`;
}

function voiceCompletionTwiml(message = "Thank you. Your AI interview is complete. ACME Global Hub will review your scorecard.") {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">${escapeXml(message)}</Say><Hangup /></Response>`;
}

app.all("/api/webhooks/ai-interview-calls/:runId/twiml", (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  if (!requirePublicCapability(req, res, "ai-interview-call", params.runId)) return;
  const run = aiInterviewRunForVoice(params.runId);
  if (!run) return res.status(404).type("text/xml").send("<Response><Say>AI interview session not found.</Say></Response>");
  const questionIndex = Math.max(0, Number(req.query.q || 0) || 0);
  res.type("text/xml").send(voiceQuestionRecordTwiml(run, questionIndex, { includeIntro: questionIndex === 0 }));
});

app.get("/api/ai-interview-calls/:runId/script", (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  if (!requirePublicCapability(req, res, "ai-interview-call", params.runId)) return;
  const run = aiInterviewRunForVoice(params.runId);
  if (!run) return res.status(404).json({ error: "AI interview call run not found." });
  const handoff = parseJson(run.handoff_json, {});
  res.json({
    run: {
      id: run.id,
      status: run.status,
      current_step: run.current_step,
      candidate_name: run.candidate_name,
      req_code: run.req_code,
      requisition_title: run.requisition_title,
      transcript_endpoint: publicCapabilityPath(`/api/webhooks/ai-interview-calls/${run.id}/transcript`, "ai-interview-call", run.id),
      twiml_endpoint: publicCapabilityPath(`/api/webhooks/ai-interview-calls/${run.id}/twiml`, "ai-interview-call", run.id),
      candidate_fallback_link: aiInterviewLink(run.id)
    },
    call_script: handoff.call_script || [],
    questions: handoff.question_set || [],
    compliance: parseJson(run.compliance_json, {})
  });
});

app.post("/api/webhooks/ai-interview-calls/:runId/transcript", async (req, res) => {
  try {
    const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
    if (!requirePublicCapability(req, res, "ai-interview-call", params.runId)) return;
    const incoming = req.body || {};
    const body = z.object({
      transcript: z.string().max(50000).optional().default(""),
      recording_url: z.string().max(2000).optional().nullable(),
      provider_call_sid: z.string().max(200).optional().nullable(),
      answers: z.array(z.object({
        question_id: z.coerce.number().int().positive(),
        answer: z.string().min(1).max(8000),
        response_time_seconds: z.coerce.number().int().min(0).max(3600).optional().default(0)
      })).optional().default([])
    }).parse({
      transcript: incoming.transcript || incoming.TranscriptionText || incoming.SpeechResult || "",
      recording_url: incoming.recording_url || incoming.RecordingUrl || null,
      provider_call_sid: incoming.provider_call_sid || incoming.CallSid || null,
      answers: incoming.answers || []
    });
    const run = aiInterviewRunForVoice(params.runId);
    if (!run) return res.status(404).json({ error: "AI interview call run not found." });
    if (run.completed_at) return res.status(409).json({ error: "This AI interview call has already been evaluated." });
    const tenant = Number(run.tenant_id);
    const handoff = parseJson(run.handoff_json, {});
    const questions = handoff.question_set || [];
    const transcriptText = body.transcript || "";
    const voiceQuestionNumber = Number(req.query.q || 0);
    if (voiceQuestionNumber > 0) {
      const currentQuestion = questions[voiceQuestionNumber - 1] || {};
      const createdAt = nowIso();
      if (transcriptText || body.recording_url || body.provider_call_sid) {
        insert(db, "ai_agent_messages", {
          tenant_id: tenant,
          run_id: run.id,
          direction: "inbound",
          channel: "voice_call",
          role: "candidate",
          message_type: "voice_question_answer",
          content: transcriptText || "No transcript text returned for this recorded answer.",
          metadata_json: json({
            question_id: Number(currentQuestion.id || voiceQuestionNumber),
            sequence: voiceQuestionNumber,
            question: currentQuestion.question || `Voice interview question ${voiceQuestionNumber}`,
            recording_url: body.recording_url || null,
            provider_call_sid: body.provider_call_sid || null
          }),
          created_at: createdAt
        });
      }
      if (voiceQuestionNumber < questions.length) {
        update(db, "ai_agent_runs", {
          current_step: `voice_question_${voiceQuestionNumber + 1}_recording`,
          updated_at: createdAt
        }, "id = ?", [run.id]);
        return res.type("text/xml").send(voiceQuestionRecordTwiml(run, voiceQuestionNumber));
      }
    }
    const recordedMessages = all(`
      SELECT content, metadata_json, created_at
      FROM ai_agent_messages
      WHERE tenant_id = ?
        AND run_id = ?
        AND channel = 'voice_call'
        AND message_type = 'voice_question_answer'
      ORDER BY id
    `, tenant, run.id);
    const recordedAnswers = recordedMessages.map((message, index) => {
      const metadata = parseJson(message.metadata_json, {});
      return {
        question_id: Number(metadata.question_id || index + 1),
        answer: message.content || "",
        response_time_seconds: 0
      };
    });
    const transcriptAnswers = body.answers.length
      ? body.answers
      : recordedAnswers.length
        ? recordedAnswers
      : questions.map((question) => ({
        question_id: Number(question.id),
        answer: transcriptText || "Voice transcript was not separated by question. Human reviewer must inspect the recording/transcript.",
        response_time_seconds: 0
      }));
    const localAnswers = transcriptAnswers.map((answer, index) => {
      const expected = questions.find((question) => Number(question.id) === Number(answer.question_id)) || questions[index] || {};
      const answerText = String(answer.answer || "").trim();
      const wordCount = answerText.split(/\s+/).filter(Boolean).length;
      const score = Math.max(1, Math.min(5, Math.round((wordCount >= 35 ? 4 : wordCount >= 16 ? 3 : 2) + (Number(answer.response_time_seconds || 0) > 8 ? 0.5 : 0))));
      return {
        question_id: Number(answer.question_id || expected.id || index + 1),
        sequence: expected.sequence || index + 1,
        question: expected.question || `Voice interview question ${index + 1}`,
        answer: answerText,
        answer_excerpt: answerText.slice(0, 700),
        score,
        response_time_seconds: Number(answer.response_time_seconds || 0),
        paste_count: 0,
        focus_loss_count: 0,
        rationale: score >= 4 ? "Voice answer contains practical detail" : score === 3 ? "Voice answer is acceptable but needs human probing" : "Voice answer is thin or transcript quality is low"
      };
    });
    const fallbackEvidence = enrichAiInterviewEvidence({ tenantIdValue: tenant, run, answers: localAnswers, integrityFlags: transcriptText ? [] : ["No full transcript text received from voice provider"] });
    const fallbackAverage = Math.round((fallbackEvidence.answers.reduce((sum, answer) => sum + answer.score, 0) / Math.max(1, fallbackEvidence.answers.length)) * 20);
    const fallbackRecommendation = fallbackAverage >= 75 && !fallbackEvidence.integrity_flags.length ? "Proceed" : fallbackAverage >= 55 ? "Hold for review" : "Not suitable - human confirmation required";
    const fallbackReport = buildAiInterviewReportSummary({ answers: fallbackEvidence.answers, integrityFlags: fallbackEvidence.integrity_flags, recommendation: fallbackRecommendation, compositePercent: fallbackAverage, communicationScore: null });
    const ai = await generateAssistantJson({
      operation: "ai_voice_interview_transcript_evaluation",
      system: "Evaluate a voice interview transcript against supplied interview questions, answer evidence, and role context. Return JSON keys: composite_percent, recommendation, summary, strengths, gaps, red_flags, evaluated_answers, human_review_required. Do not make an automatic hiring decision.",
      payload: {
        run: { id: run.id, req_code: run.req_code, requisition_title: run.requisition_title },
        questions,
        transcript: transcriptText,
        answers: localAnswers,
        guardrails: { human_review_required: true, no_automatic_rejection: true, no_protected_questions: true }
      },
      fallback: {
        composite_percent: fallbackAverage,
        recommendation: fallbackRecommendation,
        summary: `Voice transcript evaluated locally for ${run.requisition_title}. Human review required.`,
        strengths: fallbackReport.strengths,
        gaps: fallbackReport.gaps,
        red_flags: fallbackReport.red_flags,
        evaluated_answers: fallbackEvidence.answers,
        human_review_required: true
      }
    });
    const aiResult = ai.result || {};
    const average = Math.max(0, Math.min(100, Math.round(Number(aiResult.composite_percent || fallbackAverage))));
    const recommendation = aiResult.recommendation || fallbackRecommendation;
    const integrityFlags = [...new Set([...(fallbackEvidence.integrity_flags || []), ...((aiResult.red_flags || []).map(String))])].slice(0, 12);
    const reportSummary = {
      ...fallbackReport,
      overall_recommendation: recommendation,
      composite_percent: average,
      strengths: Array.isArray(aiResult.strengths) && aiResult.strengths.length ? aiResult.strengths : fallbackReport.strengths,
      gaps: Array.isArray(aiResult.gaps) && aiResult.gaps.length ? aiResult.gaps : fallbackReport.gaps,
      red_flags: integrityFlags,
      ai_summary: aiResult.summary || null
    };
    const interview = one(`
      SELECT i.*
      FROM interviews i
      JOIN applications a ON a.id = i.application_id
      WHERE a.tenant_id = ? AND i.meeting_link = ?
      ORDER BY i.created_at DESC
      LIMIT 1
    `, tenant, aiInterviewLink(run.id));
    if (!interview) return res.status(404).json({ error: "Linked AI voice interview record not found." });
    const reviewerId = roleUserId(tenant, ["Recruiter", "Admin"]) || one("SELECT id FROM users WHERE tenant_id = ? ORDER BY id LIMIT 1", tenant)?.id || null;
    if (!reviewerId) return res.status(409).json({ error: "No staff reviewer is available to own the AI voice scorecard." });
    const criteria = {
      technical_score: Math.round(average / 20),
      composite_percent: average,
      integrity_flags: integrityFlags,
      answers: Array.isArray(aiResult.evaluated_answers) && aiResult.evaluated_answers.length ? aiResult.evaluated_answers : fallbackEvidence.answers,
      report_summary: reportSummary,
      strengths: reportSummary.strengths,
      gaps: reportSummary.gaps,
      red_flags: reportSummary.red_flags,
      transcript_text: transcriptText,
      recording_url: body.recording_url || null,
      provider_call_sid: body.provider_call_sid || null,
      transcript_link: aiInterviewLink(run.id),
      recommendation,
      provider: ai.used ? ai.provider || "ai-provider" : "local-rubric",
      model: ai.model || "voice-transcript-rubric-v1",
      human_review_required: true,
      no_automatic_rejection: true,
      submitted_by: "voice_call_transcript_callback"
    };
    const createdAt = nowIso();
    const existing = one("SELECT id FROM scorecards WHERE interview_id = ? AND submitted_by_user_id = ?", interview.id, reviewerId);
    const scorecardId = existing?.id || insert(db, "scorecards", {
      interview_id: interview.id,
      submitted_by_user_id: reviewerId,
      criteria_json: json(criteria),
      overall: average,
      comments: `AI voice interview scorecard: ${recommendation}. Human review required before decision.`,
      submitted_at: createdAt
    });
    if (existing?.id) {
      update(db, "scorecards", {
        criteria_json: json(criteria),
        overall: average,
        comments: `AI voice interview scorecard: ${recommendation}. Human review required before decision.`,
        submitted_at: createdAt
      }, "id = ?", [existing.id]);
    }
    insert(db, "ai_agent_messages", {
      tenant_id: tenant,
      run_id: run.id,
      direction: "inbound",
      channel: "voice_call",
      role: "candidate",
      message_type: "voice_call_transcript",
      content: transcriptText || `Voice call transcript received with ${localAnswers.length} mapped answers.`,
      metadata_json: json(criteria),
      created_at: createdAt
    });
    update(db, "ai_agent_runs", {
      status: "Completed",
      current_step: "voice_scorecard_ready",
      score: average,
      recommendation,
      metadata_json: json({ ...parseJson(run.metadata_json, {}), scorecard_id: scorecardId, interview_id: interview.id, voice_call_evaluated: true, provider_call_sid: body.provider_call_sid || null, recording_url: body.recording_url || null }),
      updated_at: createdAt,
      completed_at: createdAt
    }, "id = ?", [run.id]);
    update(db, "interviews", { outcome: "AI voice scorecard ready" }, "id = ?", [interview.id]);
    insert(db, "application_events", {
      application_id: interview.application_id,
      event_type: "ai_voice_interview_transcript_evaluated",
      from_stage: "Interview",
      to_stage: "Interview",
      actor_user_id: null,
      notes: `AI voice interview transcript evaluated: ${average}% - ${recommendation}. Human review required.`,
      created_at: createdAt
    });
    insert(db, "notifications", {
      tenant_id: tenant,
      user_id: reviewerId,
      title: "AI voice interview scorecard ready",
      body: `${run.req_code}: voice call transcript evaluated at ${average}% - ${recommendation}. Review before movement.`,
      severity: integrityFlags.length ? "Warning" : "Info",
      entity_type: "ai_agent_run",
      entity_id: run.id,
      route: "/app/ai-interview-calls",
      read_at: null,
      created_at: createdAt
    });
    enqueue("ai_agent_run", run.id, "ai.voice_interview.transcript_evaluated", { run_id: run.id, scorecard_id: scorecardId, composite_percent: average, recommendation, provider: criteria.provider, human_review_required: true });
    if (voiceQuestionNumber > 0) {
      return res.type("text/xml").send(voiceCompletionTwiml(`Thank you. Your AI interview is complete. Your scorecard has been prepared for ACME Global Hub review.`));
    }
    res.json({ ok: true, run: { id: run.id, status: "Completed", current_step: "voice_scorecard_ready", score: average, recommendation }, scorecard: { id: scorecardId, overall: average, criteria }, ai: { used: Boolean(ai.used), provider: criteria.provider, model: criteria.model } });
  } catch (error) {
    res.status(500).json(apiError(req, "AI_VOICE_TRANSCRIPT_EVALUATION_FAILED", error.message || "Unable to evaluate AI voice transcript."));
  }
});

function removeRejectedUpload(file) {
  if (!file?.path) return;
  try {
    rmSync(file.path, { force: true });
  } catch {
    // Rejection remains authoritative even if temporary-file cleanup is delayed.
  }
}

function validateUploadedDocument(file) {
  if (!file) return { valid: false, code: "UPLOAD_REQUIRED", message: "Document file is required." };
  const extension = path.extname(file.originalname || "").toLowerCase();
  const signatures = documentMagicBytes[extension] || [];
  let buffer;
  try {
    buffer = file.buffer || readFileSync(file.path);
  } catch {
    removeRejectedUpload(file);
    return { valid: false, code: "UPLOAD_UNREADABLE", message: "The uploaded document could not be read safely." };
  }
  const matches = signatures.some((signature) => buffer.subarray(0, signature.length).equals(signature));
  if (!matches) {
    removeRejectedUpload(file);
    return {
      valid: false,
      code: "UPLOAD_CONTENT_TYPE_MISMATCH",
      message: "The uploaded file content does not match its PDF, DOC, or DOCX extension."
    };
  }
  return { valid: true };
}

function rejectInvalidUploadedDocument(req, res) {
  const validation = validateUploadedDocument(req.file);
  if (validation.valid) return false;
  res.status(validation.code === "UPLOAD_REQUIRED" ? 400 : 415).json(
    apiError(req, validation.code, validation.message)
  );
  return true;
}

app.get("/api/candidate/ai-interview/:runId", (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  if (!requirePublicCapability(req, res, "candidate-ai-interview", params.runId)) return;
  const run = one(`
    SELECT ar.*, c.full_name AS candidate_name, c.email_normalized,
           r.req_code, p.title AS requisition_title
    FROM ai_agent_runs ar
    JOIN candidates c ON c.id = ar.candidate_id
    JOIN requisitions r ON r.id = ar.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE ar.id = ? AND ar.agent_type = 'ai_technical_interview'
  `, params.runId);
  if (!run) return res.status(404).json({ error: "AI interview session not found." });
  const handoff = parseJson(run.handoff_json, {});
  const compliance = parseJson(run.compliance_json, {});
  const metadata = parseJson(run.metadata_json, {});
  const questionSet = handoff.question_set || [];
  res.json({
    run: {
      id: run.id,
      status: run.status,
      current_step: run.current_step,
      score: run.score,
      recommendation: run.recommendation,
      candidate_name: run.candidate_name,
      req_code: run.req_code,
      requisition_title: run.requisition_title,
      delivery_mode: metadata.delivery_mode || run.channel,
      duration_minutes: compliance.time_box_minutes || 30,
      completed: Boolean(run.completed_at)
    },
    questions: questionSet,
    compliance: {
      consent_disclosure_required: true,
      no_protected_questions: true,
      no_automatic_rejection: true,
      human_review_required: true,
      integrity_checks: compliance.integrity_checks || []
    }
  });
});

app.post("/api/candidate/ai-interview/:runId/submit", async (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  if (!requirePublicCapability(req, res, "candidate-ai-interview", params.runId)) return;
  const body = z.object({
    answers: z.array(z.object({
      question_id: z.coerce.number().int().positive().optional(),
      question: z.string().min(2).max(1000),
      answer: z.string().min(1).max(4000),
      response_time_seconds: z.coerce.number().int().min(0).max(3600).optional().default(0),
      paste_count: z.coerce.number().int().min(0).max(200).optional().default(0),
      focus_loss_count: z.coerce.number().int().min(0).max(200).optional().default(0)
    })).min(1).max(12),
    consent_confirmed: z.boolean().refine(Boolean, "Consent disclosure must be accepted."),
    communication_score: z.coerce.number().int().min(1).max(5).optional().default(3),
    session: z.object({
      started_at: z.string().optional(),
      submitted_at: z.string().optional(),
      elapsed_seconds: z.coerce.number().int().min(0).max(86400).optional().default(0),
      pause_count: z.coerce.number().int().min(0).max(50).optional().default(0),
      paused_seconds: z.coerce.number().int().min(0).max(86400).optional().default(0),
      expired_client_side: z.boolean().optional().default(false)
    }).optional().default({})
  }).parse(req.body || {});
  const run = one("SELECT * FROM ai_agent_runs WHERE id = ? AND agent_type = 'ai_technical_interview'", params.runId);
  if (!run) return res.status(404).json({ error: "AI interview session not found." });
  if (run.completed_at) return res.status(409).json({ error: "This AI interview session has already been submitted." });
  const tenant = Number(run.tenant_id);
  const compliance = parseJson(run.compliance_json, {});
  const allowedSeconds = Number(compliance.time_box_minutes || 30) * 60;
  if (body.session.expired_client_side || (body.session.elapsed_seconds && body.session.elapsed_seconds > allowedSeconds + 300)) {
    update(db, "ai_agent_runs", {
      status: "Expired",
      current_step: "session_expired",
      recommendation: "Interview expired before submission. Candidate should request a reschedule.",
      updated_at: nowIso(),
      completed_at: nowIso()
    }, "id = ?", [run.id]);
    return res.status(409).json({ error: "This AI interview session expired. Please ask ACME Global Hub to reschedule.", code: "AI_INTERVIEW_EXPIRED" });
  }
  const interview = one(`
    SELECT i.*
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    WHERE a.tenant_id = ? AND i.meeting_link = ?
    ORDER BY i.created_at DESC
    LIMIT 1
  `, tenant, `/candidate/ai-interview/${run.id}`);
  if (!interview) return res.status(404).json({ error: "Linked AI interview record not found." });
  const handoff = parseJson(run.handoff_json, {});
  const expectedQuestions = new Map((handoff.question_set || []).map((question) => [Number(question.id), question]));
  const scoredAnswers = body.answers.map((answer, index) => {
    const expected = answer.question_id ? expectedQuestions.get(Number(answer.question_id)) : null;
    const wordCount = answer.answer.trim().split(/\s+/).filter(Boolean).length;
    const score = Math.max(1, Math.min(5, Math.round((wordCount >= 28 ? 4 : wordCount >= 14 ? 3 : 2) + (answer.response_time_seconds > 8 ? 0.5 : 0))));
    return {
      question_id: answer.question_id || null,
      sequence: expected?.sequence || index + 1,
      question: expected?.question || answer.question,
      answer_excerpt: answer.answer.slice(0, 500),
      score,
      response_time_seconds: answer.response_time_seconds,
      paste_count: answer.paste_count,
      focus_loss_count: answer.focus_loss_count,
      rationale: score >= 4 ? "Specific answer with practical detail" : score === 3 ? "Acceptable answer; human reviewer should probe depth" : "Thin answer or insufficient evidence"
    };
  });
  const integrityFlags = [
    ...scoredAnswers.filter((answer) => answer.response_time_seconds <= 2).map((answer) => `Very fast response on question ${answer.question_id || "manual"}`),
    ...scoredAnswers.filter((answer) => answer.answer_excerpt.length > 450).map((answer) => `Long pasted-style response on question ${answer.question_id || "manual"}`),
    ...scoredAnswers.filter((answer) => answer.paste_count > 0).map((answer) => `Paste detected on question ${answer.question_id || "manual"}`),
    ...scoredAnswers.filter((answer) => answer.focus_loss_count > 3).map((answer) => `Repeated focus changes on question ${answer.question_id || "manual"}`),
    ...(body.session.pause_count > 2 ? [`Interview paused ${body.session.pause_count} times`] : [])
  ].slice(0, 8);
  const evidence = enrichAiInterviewEvidence({
    tenantIdValue: tenant,
    run,
    answers: scoredAnswers,
    integrityFlags
  });
  let average = Math.round((evidence.answers.reduce((sum, answer) => sum + answer.score, 0) / evidence.answers.length) * 20);
  let recommendation = average >= 75 && !evidence.integrity_flags.length ? "Proceed" : average >= 55 ? "Hold for review" : "Not suitable - human confirmation required";
  let reportSummary = buildAiInterviewReportSummary({
    answers: evidence.answers,
    integrityFlags: evidence.integrity_flags,
    recommendation,
    compositePercent: average,
    communicationScore: body.communication_score
  });
  const interviewAi = await generateAssistantJson({
    operation: "candidate_ai_interview_evaluation",
    system: "Evaluate candidate AI interview answers against the supplied role questions and evidence. Return JSON keys: composite_percent, recommendation, summary, strengths, gaps, red_flags, evaluated_answers, human_review_required. Do not make automatic hiring decisions.",
    payload: {
      run: { id: run.id, requisition_title: parseJson(run.handoff_json, {})?.role_context?.title || "Role", channel: run.channel },
      questions: handoff.question_set || [],
      answers: body.answers.map((answer) => ({
        question_id: answer.question_id || null,
        question: answer.question,
        answer: answer.answer,
        response_time_seconds: answer.response_time_seconds,
        paste_count: answer.paste_count,
        focus_loss_count: answer.focus_loss_count
      })),
      local_evidence: evidence,
      guardrails: { human_review_required: true, no_automatic_rejection: true, no_protected_questions: true }
    },
    fallback: {
      composite_percent: average,
      recommendation,
      summary: reportSummary.ai_summary || reportSummary.client_safe_summary || "Candidate interview evaluated with local rubric fallback.",
      strengths: reportSummary.strengths,
      gaps: reportSummary.gaps,
      red_flags: reportSummary.red_flags,
      evaluated_answers: evidence.answers,
      human_review_required: true
    }
  });
  const interviewAiResult = interviewAi.result || {};
  average = Math.max(0, Math.min(100, Math.round(Number(interviewAiResult.composite_percent || average))));
  recommendation = interviewAiResult.recommendation || recommendation;
  reportSummary = {
    ...reportSummary,
    overall_recommendation: recommendation,
    composite_percent: average,
    strengths: Array.isArray(interviewAiResult.strengths) && interviewAiResult.strengths.length ? interviewAiResult.strengths : reportSummary.strengths,
    gaps: Array.isArray(interviewAiResult.gaps) && interviewAiResult.gaps.length ? interviewAiResult.gaps : reportSummary.gaps,
    red_flags: Array.isArray(interviewAiResult.red_flags) && interviewAiResult.red_flags.length ? interviewAiResult.red_flags : reportSummary.red_flags,
    ai_summary: interviewAiResult.summary || reportSummary.ai_summary || null
  };
  const criteria = {
    technical_score: Math.round(average / 20),
    communication_score: body.communication_score,
    composite_percent: average,
    integrity_flags: [...new Set([...(evidence.integrity_flags || []), ...((interviewAiResult.red_flags || []).map(String))])].slice(0, 12),
    answers: Array.isArray(interviewAiResult.evaluated_answers) && interviewAiResult.evaluated_answers.length ? interviewAiResult.evaluated_answers : evidence.answers,
    follow_up_questions: evidence.follow_up_questions,
    adaptive_summary: evidence.adaptive_summary,
    report_summary: reportSummary,
    strengths: reportSummary.strengths,
    gaps: reportSummary.gaps,
    red_flags: reportSummary.red_flags,
    transcript_link: aiInterviewLink(run.id),
    session: body.session,
    recommendation,
    provider: interviewAi.used ? interviewAi.provider || "ai-provider" : "local-rubric",
    model: interviewAi.model || "candidate-ai-interview-rubric-v1",
    human_review_required: true,
    no_automatic_rejection: true,
    submitted_by: "candidate_ai_interview_page"
  };
  const createdAt = nowIso();
  const reviewerId = roleUserId(tenant, ["Recruiter", "Admin"]) || one("SELECT id FROM users WHERE tenant_id = ? ORDER BY id LIMIT 1", tenant)?.id || null;
  if (!reviewerId) return res.status(409).json({ error: "No staff reviewer is available to own the AI scorecard." });
  const existing = one("SELECT id FROM scorecards WHERE interview_id = ? AND submitted_by_user_id = ?", interview.id, reviewerId);
  const scorecardId = existing?.id || insert(db, "scorecards", {
    interview_id: interview.id,
    submitted_by_user_id: reviewerId,
    criteria_json: json(criteria),
    overall: average,
    comments: `Candidate-submitted AI technical interview scorecard: ${recommendation}. Human review required before decision.`,
    submitted_at: createdAt
  });
  if (existing?.id) {
    update(db, "scorecards", {
      criteria_json: json(criteria),
      overall: average,
      comments: `Candidate-submitted AI technical interview scorecard: ${recommendation}. Human review required before decision.`,
      submitted_at: createdAt
    }, "id = ?", [existing.id]);
  }
  insert(db, "ai_agent_messages", {
    tenant_id: tenant,
    run_id: run.id,
    direction: "inbound",
    channel: run.channel,
    role: "candidate",
    message_type: "technical_interview_answers",
    content: `Candidate submitted ${body.answers.length} AI interview answers. Composite score ${average}%.`,
    metadata_json: json(criteria),
    created_at: createdAt
  });
  update(db, "ai_agent_runs", {
    status: "Completed",
    current_step: "scorecard_ready",
    score: average,
    recommendation,
    metadata_json: json({ ...parseJson(run.metadata_json, {}), scorecard_id: scorecardId, interview_id: interview.id, candidate_submitted: true }),
    updated_at: createdAt,
    completed_at: createdAt
  }, "id = ?", [run.id]);
  update(db, "interviews", { outcome: "AI scorecard ready" }, "id = ?", [interview.id]);
  insert(db, "application_events", {
    application_id: interview.application_id,
    event_type: "candidate_ai_interview_submitted",
    from_stage: "Interview",
    to_stage: "Interview",
    actor_user_id: null,
    notes: `Candidate submitted AI interview scorecard: ${average}% - ${recommendation}. Human review required.`,
    created_at: createdAt
  });
  insert(db, "notifications", {
    tenant_id: tenant,
    user_id: reviewerId,
    title: "AI interview scorecard ready",
    body: `Candidate completed AI technical interview. Score ${average}% - ${recommendation}. Review before any movement.`,
    severity: integrityFlags.length ? "Warning" : "Info",
    entity_type: "ai_agent_run",
    entity_id: run.id,
    route: "/app/ai-insights#ai-recruitment-agents",
    read_at: null,
    created_at: createdAt
  });
  const clientPackets = all(`
    SELECT ssc.id AS submission_candidate_id,
      scs.id AS submission_id,
      scs.submission_code,
      scs.service_requirement_id,
      scs.service_client_id,
      sr.requirement_code,
      sr.title AS requirement_title,
      sr.status AS requirement_status,
      sc.name AS name,
      sc.name AS client_name,
      sc.primary_contact_name,
      sc.primary_contact_email
    FROM service_submission_candidates ssc
    JOIN service_client_submissions scs ON scs.id = ssc.service_client_submission_id AND scs.tenant_id = ssc.tenant_id
    JOIN service_requirements sr ON sr.id = scs.service_requirement_id AND sr.tenant_id = scs.tenant_id
    JOIN service_clients sc ON sc.id = scs.service_client_id AND sc.tenant_id = scs.tenant_id
    WHERE ssc.tenant_id = ?
      AND ssc.application_id = ?
  `, tenant, interview.application_id);
  const clientDeliveries = [];
  for (const packet of clientPackets) {
    insert(db, "service_requirement_events", {
      tenant_id: tenant,
      service_requirement_id: packet.service_requirement_id,
      previous_status: packet.requirement_status,
      new_status: packet.requirement_status,
      event_type: "ai_interview_scorecard_ready",
      reason: `${packet.submission_code}: AI technical interview scorecard is ready for client-visible review. Score ${average}% - ${recommendation}.`,
      actor_user_id: null,
      correlation_id: req.correlationId,
      metadata_json: json({
        client_visible: true,
        service_client_id: packet.service_client_id,
        service_client_submission_id: packet.submission_id,
        submission_code: packet.submission_code,
        submission_candidate_id: packet.submission_candidate_id,
        application_id: interview.application_id,
        ai_agent_run_id: run.id,
        interview_id: interview.id,
        scorecard_id: scorecardId,
        composite_percent: average,
        recommendation,
        human_review_required: true,
        portal_destination: "Client dashboard > Received candidates"
      }),
      created_at: createdAt
    });
    enqueue("service_client_submission", packet.submission_id, "service.client_portal.ai_interview_scorecard_ready", {
      submission_id: packet.submission_id,
      submission_code: packet.submission_code,
      requirement_id: packet.service_requirement_id,
      requirement_code: packet.requirement_code,
      application_id: interview.application_id,
      ai_agent_run_id: run.id,
      scorecard_id: scorecardId,
      composite_percent: average,
      human_review_required: true,
      client_visible: true
    });
    const delivery = await sendClientPortalUpdateEmail(req, {
      client: packet,
      subject: `${packet.requirement_code}: AI interview scorecard ready`,
      lines: [
        `${packet.submission_code} has an AI technical interview scorecard ready for review.`,
        `Candidate: ${handoff?.candidate?.name || "Submitted candidate"}.`,
        `Score: ${average}%. Recommendation: ${recommendation}.`,
        "The scorecard is visible in your client dashboard under the submitted candidate profile. ACME Global Hub keeps final movement human-controlled."
      ],
      htmlLines: [
        `${packet.submission_code} has an AI technical interview scorecard ready for review.`,
        `Candidate: ${handoff?.candidate?.name || "Submitted candidate"}.`,
        `Score: ${average}%. Recommendation: ${recommendation}.`,
        "The scorecard is visible in your client dashboard under the submitted candidate profile. ACME Global Hub keeps final movement human-controlled."
      ],
      operation: "client.portal.ai_interview_scorecard_ready"
    });
    clientDeliveries.push({
      submission_id: packet.submission_id,
      submission_code: packet.submission_code,
      client_email: maskEmail(packet.primary_contact_email),
      sent: Boolean(delivery?.sent),
      skipped: Boolean(delivery?.skipped),
      error: delivery?.error || delivery?.reason || null
    });
  }
  enqueue("ai_agent_run", run.id, "ai.technical_interview.candidate_submitted", { run_id: run.id, scorecard_id: scorecardId, composite_percent: average, recommendation });
  res.json({
    run: { id: run.id, status: "Completed", current_step: "scorecard_ready", score: average, recommendation },
    scorecard: { id: scorecardId, overall: average, criteria },
    client_portal_updates: clientDeliveries
  });
});

app.post("/api/candidate/ai-interview/:runId/feedback", (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  if (!requirePublicCapability(req, res, "candidate-ai-interview", params.runId)) return;
  const body = z.object({
    rating: z.coerce.number().int().min(1).max(5),
    feedback: z.string().trim().max(1200).optional().default(""),
    follow_up_ok: z.boolean().optional().default(false)
  }).parse(req.body || {});
  const run = one(`
    SELECT ar.*, r.req_code, p.title AS requisition_title, c.full_name AS candidate_name
    FROM ai_agent_runs ar
    JOIN requisitions r ON r.id = ar.requisition_id
    JOIN positions p ON p.id = r.position_id
    JOIN candidates c ON c.id = ar.candidate_id
    WHERE ar.id = ?
      AND ar.agent_type = 'ai_technical_interview'
  `, params.runId);
  if (!run) return res.status(404).json({ error: "AI interview session not found." });
  const existing = one(`
    SELECT id
    FROM recommendation_feedback
    WHERE tenant_id = ?
      AND application_id = ?
      AND candidate_id = ?
      AND action = 'candidate_ai_interview_feedback'
    ORDER BY id DESC
    LIMIT 1
  `, run.tenant_id, run.application_id, run.candidate_id);
  if (existing) return res.status(409).json({ error: "Feedback has already been recorded for this AI interview." });
  const createdAt = nowIso();
  const reason = JSON.stringify({
    rating: body.rating,
    feedback: body.feedback,
    follow_up_ok: body.follow_up_ok,
    source: "candidate_ai_interview_page"
  });
  const feedbackId = insert(db, "recommendation_feedback", {
    tenant_id: run.tenant_id,
    requisition_id: run.requisition_id,
    candidate_id: run.candidate_id,
    application_id: run.application_id,
    action: "candidate_ai_interview_feedback",
    reason,
    actor_user_id: null,
    created_at: createdAt
  });
  insert(db, "application_events", {
    application_id: run.application_id,
    event_type: "candidate_ai_interview_feedback",
    from_stage: "Interview",
    to_stage: "Interview",
    actor_user_id: null,
    notes: `${run.candidate_name} rated the AI interview experience ${body.rating}/5${body.feedback ? `: ${body.feedback.slice(0, 220)}` : "."}`,
    created_at: createdAt
  });
  const ownerId = one("SELECT recruiter_id FROM requisitions WHERE id = ?", run.requisition_id)?.recruiter_id || roleUserId(Number(run.tenant_id), ["Recruiter", "Admin"]);
  if (ownerId) {
    insert(db, "notifications", {
      tenant_id: run.tenant_id,
      user_id: ownerId,
      title: "Candidate AI interview feedback received",
      body: `${run.req_code} - ${run.candidate_name} rated the AI interview ${body.rating}/5. ${body.follow_up_ok ? "Candidate opted into follow-up." : "No follow-up consent requested."}`,
      severity: body.rating <= 2 ? "Warning" : "Info",
      entity_type: "ai_agent_run",
      entity_id: run.id,
      route: "/app/ai-insights#ai-recruitment-agents",
      read_at: null,
      created_at: createdAt
    });
  }
  res.status(201).json({
    feedback: {
      id: feedbackId,
      rating: body.rating,
      follow_up_ok: body.follow_up_ok
    },
    message: "Thank you. ACME Global Hub has received your feedback."
  });
});

app.post("/api/webhooks/whatsapp/ai-screening/resume", upload.single("resume"), async (req, res) => {
  const webhookSecret = process.env.RMM_WHATSAPP_WEBHOOK_SECRET
    || process.env.WHATSAPP_WEBHOOK_SECRET
    || process.env.META_WHATSAPP_WEBHOOK_SECRET;
  const signatureStatus = verifyRequiredWebhookSignature(req, { secret: webhookSecret, provider: "whatsapp-ai-screening-resume" });
  if (!signatureStatus.verified) {
    removeRejectedUpload(req.file);
    return res.status(signatureStatus.reason === "secret_not_configured" ? 503 : 401).json({
      ok: false,
      error: signatureStatus.reason === "secret_not_configured"
        ? "WhatsApp webhook authentication is not configured"
        : "Invalid WhatsApp webhook signature"
    });
  }
  if (rejectInvalidUploadedDocument(req, res)) return;
  const body = z.object({
    run_id: z.coerce.number().int().positive().optional(),
    from: z.string().min(3).max(80).optional(),
    provider_message_id: z.string().max(160).optional()
  }).parse(req.body || {});
  const phone = String(body.from || "").replace(/^whatsapp:/, "");
  const run = body.run_id
    ? one("SELECT * FROM ai_agent_runs WHERE id = ? AND agent_type = 'whatsapp_screening'", body.run_id)
    : one(`
      SELECT ar.*
      FROM ai_agent_runs ar
      JOIN candidates c ON c.id = ar.candidate_id
      WHERE ar.agent_type = 'whatsapp_screening'
        AND ar.status NOT IN ('Closed', 'Declined', 'Completed')
        AND (c.phone_normalized = ? OR c.phone_normalized = ?)
      ORDER BY ar.updated_at DESC, ar.id DESC
      LIMIT 1
    `, phone, `whatsapp:${phone}`);
  if (!run) return res.status(404).json({ ok: false, error: "No active WhatsApp screening run found for this resume." });
  const application = run.application_id ? aiAgentApplicationContext(run.application_id, Number(run.tenant_id)) : null;
  if (!application) return res.status(404).json({ ok: false, error: "Application context not found for this screening run." });
  const storedDocument = await documentStorage.putObject({
    localPath: req.file.path,
    tenantId: Number(run.tenant_id),
    category: "Resume",
    fileName: req.file.originalname
  });
  const documentBlobId = `${storedDocument.provider}://${storedDocument.storagePath}`;
  const extractedText = await extractResumeTextFromUpload(req.file);
  const parsed = simpleResumeParse(extractedText, req.file.originalname, agentRequiredSkills(application));
  const createdAt = nowIso();
  let documentId;
  db.exec("BEGIN");
  try {
    insert(db, "candidate_documents", {
      candidate_id: application.candidate_id,
      category: "Resume",
      blob_id: documentBlobId,
      file_name: req.file.originalname,
      status: parsed.confidence >= 0.55 ? "Parsed" : "Review Required",
      created_at: createdAt
    });
    documentId = insert(db, "document_metadata", {
      tenant_id: Number(run.tenant_id),
      candidate_id: application.candidate_id,
      entity_type: "Candidate",
      entity_id: application.candidate_id,
      category: "Resume",
      file_name: req.file.originalname,
      file_type: req.file.mimetype || "application/octet-stream",
      storage_provider: storedDocument.provider,
      storage_path: storedDocument.storagePath,
      checksum: storedDocument.checksum,
      uploaded_by_user_id: null,
      uploaded_by_candidate_id: application.candidate_id,
      retention_policy: "tenant_default",
      created_at: createdAt
    });
    insert(db, "parsed_resume_profiles", {
      tenant_id: Number(run.tenant_id),
      candidate_id: application.candidate_id,
      document_id: documentId,
      parser_provider: agentProviderMode(),
      parser_version: "whatsapp-screening-resume-v1",
      confidence: parsed.confidence,
      review_status: parsed.confidence >= 0.55 ? "parsed" : "needs_review",
      parsed_json: json(parsed),
      created_at: createdAt
    });
    const mergedSkills = [...new Set([...parseJson(application.skills_json, []), ...(parsed.skills || [])])].filter(Boolean).slice(0, 24);
    update(db, "candidates", {
      email_normalized: parsed.email || application.email_normalized,
      phone_normalized: parsed.phone ? normalizePhone(parsed.phone) : application.phone_normalized,
      notice_period_days: parsed.notice_period_days ?? application.notice_period_days,
      skills_json: json(mergedSkills),
      resume_blob_id: documentBlobId,
      profile_json: json({
        ...parseJson(application.profile_json, {}),
        whatsapp_resume_parse: parsed,
        whatsapp_resume_document_id: documentId
      }),
      last_activity_at: createdAt
    }, "id = ?", [application.candidate_id]);
    const handoff = {
      ...parseJson(run.handoff_json, {}),
      ...buildScreeningHandoff({ ...application, skills_json: json(mergedSkills) }, {}),
      parsed_resume: {
        ...buildScreeningHandoff({ ...application, skills_json: json(mergedSkills) }, {}).parsed_resume,
        latest_resume_document_id: documentId,
        latest_resume_file_name: req.file.originalname,
        latest_resume_parse: parsed
      }
    };
    update(db, "ai_agent_runs", {
      status: "Resume Received",
      current_step: "resume_received_and_parsed",
      recommendation: "Resume received over WhatsApp, parsed, and attached to the shared handoff package. Continue qualifier capture or slot scheduling.",
      handoff_json: json(handoff),
      updated_at: createdAt
    }, "id = ?", [run.id]);
    insert(db, "ai_agent_messages", {
      tenant_id: Number(run.tenant_id),
      run_id: run.id,
      direction: "inbound",
      channel: "whatsapp",
      role: "candidate",
      message_type: "resume_attachment",
      content: `${req.file.originalname} received and parsed with confidence ${Math.round(parsed.confidence * 100)}%.`,
      metadata_json: json({ provider_message_id: body.provider_message_id || null, document_id: documentId, parsed }),
      created_at: createdAt
    });
    insert(db, "application_events", {
      application_id: application.id,
      event_type: "ai_whatsapp_resume_received",
      from_stage: application.stage,
      to_stage: application.stage,
      actor_user_id: null,
      notes: `WhatsApp resume received and parsed for ${application.candidate_name}: ${req.file.originalname}.`,
      created_at: createdAt
    });
    const ownerId = application.recruiter_id || roleUserId(Number(run.tenant_id), ["Recruiter", "Admin"]);
    if (ownerId) {
      insert(db, "notifications", {
        tenant_id: Number(run.tenant_id),
        user_id: ownerId,
        title: "WhatsApp resume received",
        body: `${application.req_code} - ${application.candidate_name} sent an updated resume. Parsed confidence ${Math.round(parsed.confidence * 100)}%.`,
        severity: parsed.confidence >= 0.55 ? "Info" : "Warning",
        entity_type: "ai_agent_run",
        entity_id: run.id,
        route: "/app/ai-insights#ai-recruitment-agents",
        read_at: null,
        created_at: createdAt
      });
    }
    enqueue("ai_agent_run", run.id, "ai.whatsapp_screening.resume_received", { run_id: run.id, application_id: application.id, document_id: documentId, confidence: parsed.confidence });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  res.status(201).json({
    ok: true,
    run: { id: run.id, status: "Resume Received", current_step: "resume_received_and_parsed" },
    document: { id: documentId, file_name: req.file.originalname },
    parsed
  });
});

app.post("/api/webhooks/whatsapp/ai-screening", async (req, res) => {
  const webhookSecret = process.env.RMM_WHATSAPP_WEBHOOK_SECRET
    || process.env.WHATSAPP_WEBHOOK_SECRET
    || process.env.META_WHATSAPP_WEBHOOK_SECRET;
  const signatureStatus = verifyRequiredWebhookSignature(req, { secret: webhookSecret, provider: "whatsapp-ai-screening" });
  if (!signatureStatus.verified) {
    providerCallLog(req, {
      provider_key: "whatsapp-ai-screening",
      operation: "ai-agent.whatsapp-screening.webhook",
      status: "signature_failed",
      latency_ms: 0,
      error_code: "bad_signature"
    });
    return res.status(signatureStatus.reason === "secret_not_configured" ? 503 : 401).json({
      ok: false,
      error: signatureStatus.reason === "secret_not_configured"
        ? "WhatsApp webhook authentication is not configured"
        : "Invalid WhatsApp webhook signature"
    });
  }
  const body = z.object({
    run_id: z.coerce.number().int().positive().optional(),
    from: z.string().min(3).max(80).optional(),
    message: z.string().min(1).max(2000),
    provider_message_id: z.string().max(160).optional()
  }).parse(req.body || {});
  const payloadHash = crypto.createHash("sha256").update(req.rawBody || Buffer.from(JSON.stringify(req.body || {}))).digest("hex");
  const eventId = body.provider_message_id || `local-${payloadHash}`;
  const duplicate = one("SELECT id FROM webhook_receipts WHERE provider = ? AND event_id = ?", "whatsapp-ai-screening", eventId);
  if (duplicate) {
    return res.json({ ok: true, duplicate: true, event_id: eventId });
  }
  const phone = String(body.from || "").replace(/^whatsapp:/, "");
  const run = body.run_id
    ? one("SELECT * FROM ai_agent_runs WHERE id = ? AND agent_type = 'whatsapp_screening'", body.run_id)
    : one(`
      SELECT ar.*
      FROM ai_agent_runs ar
      JOIN candidates c ON c.id = ar.candidate_id
      WHERE ar.agent_type = 'whatsapp_screening'
        AND ar.status NOT IN ('Closed', 'Declined', 'Completed')
        AND (c.phone_normalized = ? OR c.phone_normalized = ?)
      ORDER BY ar.updated_at DESC, ar.id DESC
      LIMIT 1
    `, phone, `whatsapp:${phone}`);
  if (!run) return res.status(404).json({ ok: false, error: "No active WhatsApp screening run found." });
  const application = run.application_id ? aiAgentApplicationContext(run.application_id, Number(run.tenant_id)) : null;
  const createdAt = nowIso();
  const transition = aiScreeningTransitionForReply(run, body.message);
  let { status, currentStep, recommendation, classification } = transition;
  const faqResult = classification === "clarification" && application
    ? answerAiScreeningFaq(application, body.message)
    : null;
  if (faqResult?.answered) {
    status = "In Progress";
    currentStep = "faq_answered_continue_interest_check";
    recommendation = "Approved role knowledge-card answer sent. Await Interested, Not interested, STOP, or another role-specific question.";
  } else if (faqResult && !faqResult.answered) {
    recommendation = `${recommendation} Escalation reason: ${faqResult.escalation_reason}`;
  }
  const currentHandoff = parseJson(run.handoff_json, {});
  const selectedSlotIndex = classification === "slot_selection" ? parseSlotSelection(body.message) : null;
  const selectedSlot = selectedSlotIndex !== null ? currentHandoff.offered_slots?.[selectedSlotIndex] : null;
  if (classification === "slot_selection" && !selectedSlot) {
    status = "Clarification";
    currentStep = "slot_selection_needs_valid_option";
    recommendation = "Candidate selected a slot but no matching offered slot was found. Re-send three available options.";
  }
  const handoff = application ? { ...currentHandoff, ...buildScreeningHandoff(application, currentHandoff?.qualifiers || {}), offered_slots: currentHandoff.offered_slots || [] } : currentHandoff;
  insert(db, "webhook_receipts", {
    provider: "whatsapp-ai-screening",
    event_id: eventId,
    payload_hash: payloadHash,
    received_at: createdAt
  });
  insert(db, "ai_agent_messages", {
    tenant_id: Number(run.tenant_id),
    run_id: run.id,
    direction: "inbound",
    channel: "whatsapp",
    role: "candidate",
    message_type: "whatsapp_webhook_reply",
    content: body.message,
    metadata_json: json({ from: body.from || null, provider_message_id: body.provider_message_id || null, signature: signatureStatus, classification }),
    created_at: createdAt
  });
  if (faqResult) {
    insert(db, "ai_agent_messages", {
      tenant_id: Number(run.tenant_id),
      run_id: run.id,
      direction: "outbound",
      channel: "whatsapp",
      role: "agent",
      message_type: faqResult.answered ? "approved_knowledge_card_answer" : "faq_escalation_acknowledgement",
      content: faqResult.answer,
      metadata_json: json({
        classification,
        answered_from_knowledge_card: faqResult.answered,
        escalation_reason: faqResult.escalation_reason,
        knowledge_card: faqResult.card
      }),
      created_at: createdAt
    });
  }
  update(db, "ai_agent_runs", {
    status,
    current_step: currentStep,
    recommendation,
    handoff_json: json(handoff),
    updated_at: createdAt,
    completed_at: ["Handoff Ready", "Closed", "Declined", "Escalated"].includes(status) ? createdAt : run.completed_at
  }, "id = ?", [run.id]);
  const taskId = ensureAiScreeningReviewTask({
    run,
    application,
    status,
    recommendation,
    actorUserId: null,
    source: "whatsapp_webhook"
  });
  const aiInterview = status === "Handoff Ready"
    ? await queueAiTechnicalInterviewFromScreening({
      req,
      application,
      screeningRun: { ...run, status },
      handoff,
      actorUserId: null,
      source: "whatsapp_webhook_handoff"
    })
    : null;
  const scheduledCall = selectedSlot
    ? bookAiScreeningSlot({
      run: { ...run, handoff_json: json(currentHandoff) },
      application,
      slot: selectedSlot,
      actorUserId: null,
      source: "whatsapp_slot_selection"
    })
    : null;
  if (application) {
    insert(db, "application_events", {
      application_id: application.id,
      event_type: "ai_whatsapp_screening_reply",
      from_stage: application.stage,
      to_stage: application.stage,
      actor_user_id: null,
      notes: `WhatsApp screening reply moved run to ${status}.`,
      created_at: createdAt
    });
  }
  const ownerId = application?.recruiter_id || roleUserId(Number(run.tenant_id), ["Recruiter", "Admin"]);
  if (ownerId) {
    insert(db, "notifications", {
      tenant_id: Number(run.tenant_id),
      user_id: ownerId,
      title: `WhatsApp screening reply: ${application?.candidate_name || "Candidate"}`,
      body: status === "Handoff Ready"
        ? `${application?.req_code || "Candidate"} is interested. Handoff package is ready in AI Insights${taskId ? ` and recruiter task #${taskId}` : ""}.`
        : status === "Clarification"
          ? `${application?.req_code || "Candidate"} needs a recruiter clarification response${taskId ? ` in task #${taskId}` : ""}.`
        : status === "Escalated"
          ? `${application?.req_code || "Candidate"} needs human takeover after repeated ambiguous replies${taskId ? ` in task #${taskId}` : ""}.`
        : `Reply moved the AI screening run to ${status}.`,
      severity: ["Handoff Ready", "In Progress"].includes(status) ? "Info" : "Warning",
      entity_type: "ai_agent_run",
      entity_id: run.id,
      route: taskId ? "/app/planner?view=tasks&filter=ai-screening" : "/app/ai-insights#ai-recruitment-agents",
      read_at: null,
      created_at: createdAt
    });
  }
  enqueue("ai_agent_run", run.id, "ai.whatsapp_screening.webhook_reply", { run_id: run.id, status: scheduledCall ? "Call Scheduled" : status, current_step: scheduledCall ? "call_scheduled" : currentStep, classification, faq_answered: Boolean(faqResult?.answered), scheduled_call: scheduledCall, provider_message_id: body.provider_message_id || null, signature_verified: signatureStatus.verified, task_id: taskId, ai_interview_run_id: aiInterview?.id || null });
  res.json({ ok: true, event_id: eventId, signature: signatureStatus, run: { id: run.id, status: scheduledCall ? "Call Scheduled" : status, current_step: scheduledCall ? "call_scheduled" : currentStep, recommendation }, faq: faqResult, scheduled_call: scheduledCall, task: taskId ? { id: taskId } : null, ai_interview: aiInterview });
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
    admin_email: z.string().email(),
    admin_password: z.string().min(1).max(200)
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
    const adminCredential = hashEmployeePassword(body.admin_password);
    const adminUserId = insert(db, "users", {
      tenant_id: installedTenantId,
      full_name: body.admin_name,
      email: body.admin_email.trim(),
      external_subject: `setup|${body.admin_email.toLowerCase()}`,
      status: "active",
      avatar_initials: body.admin_name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(),
      password_hash: adminCredential.hash,
      password_salt: adminCredential.salt,
      password_iterations: adminCredential.iterations,
      password_updated_at: nowIso(),
      credential_status: "active"
    });
    const adminRole = one("SELECT id FROM roles WHERE name = ?", "Admin");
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
  if (rejectInvalidUploadedDocument(req, res)) return;
  const tenant = one("SELECT * FROM tenants ORDER BY id LIMIT 1");
  if (!tenant) return res.status(409).json({ error: "Enterprise tenant is not installed" });
  req.tenantId = tenant.id;
  const body = z.object({
    requisition_id: z.coerce.number(),
    posting_id: z.coerce.number().optional(),
    source: z.string().trim().max(80).optional(),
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
  const applicationSource = trackedApplicationSource(body.source);
  let skills = splitList(body.skills);
  const languages = splitList(body.languages);
  const requisition = one(`
    SELECT r.*, jp.id AS posting_id, jp.source_tag, jp.status AS posting_status, jp.channel
    FROM requisitions r
    JOIN job_postings jp ON jp.requisition_id = r.id
    WHERE r.id = ?
      AND jp.channel = 'Career Site'
      AND jp.status = 'Published'
      AND (jp.expires_at IS NULL OR jp.expires_at > ?)
      AND r.status NOT IN ('Cancelled', 'Closed')
      AND r.tenant_id = ?
      ${body.posting_id ? "AND jp.id = ?" : ""}
    ORDER BY jp.posted_at DESC, jp.id DESC
    LIMIT 1
  `, body.requisition_id, nowIso(), tenant.id, ...(body.posting_id ? [body.posting_id] : []));
  if (!requisition) return res.status(404).json({ error: "Published job was not found" });

  const extractedResumeText = await extractResumeTextFromUpload(req.file);
  const parsedResume = simpleResumeParse(
    extractedResumeText,
    req.file.originalname,
    parseJson(requisition.required_skills_json, [])
  );
  skills = [...new Set([...skills, ...(parsedResume.skills || [])])].filter(Boolean).slice(0, 24);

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

  let existingCandidate = one("SELECT * FROM candidates WHERE tenant_id = ? AND email_normalized = ? LIMIT 1", tenant.id, email);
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
    intake_channel: applicationSource,
    source_tag: requisition.source_tag,
    duplicate_review: Boolean(nameDobDuplicate),
    protected_fields_excluded_from_scoring: true,
    resume_original_name: req.file.originalname,
    resume_parse: parsedResume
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
    one("SELECT id FROM tenants WHERE id = ? FOR NO KEY UPDATE", tenant.id);
    existingCandidate = one("SELECT * FROM candidates WHERE tenant_id = ? AND email_normalized = ? FOR UPDATE", tenant.id, email);
    const conflictingPhone = phone && one("SELECT id FROM candidates WHERE tenant_id = ? AND phone_normalized = ? AND email_normalized IS DISTINCT FROM ? LIMIT 1", tenant.id, phone, email);
    const existingApplication = existingCandidate && one("SELECT id FROM applications WHERE candidate_id = ? AND requisition_id = ?", existingCandidate.id, requisition.id);
    if (existingApplication || conflictingPhone || existingCandidate?.directory_archived_at) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: existingApplication
        ? "This candidate has already applied for this requisition"
        : "This candidate profile requires recruiter review before applying." });
    }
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
        source: applicationSource,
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
        provider: "cognito-client-dev",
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
      parser_provider: "acme-multilayout",
      parser_version: "resume-parser-v2",
      confidence: parsedResume.confidence,
      review_status: parsedResume.confidence >= 0.55 ? "parsed" : "needs_review",
      parsed_json: json({ ...parsedResume, source_document_id: legacyDocumentId }),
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
      source: applicationSource,
      referred_by_user_id: null,
      submitted_at: nowIso(),
      updated_at: nowIso()
    });
    const recruiterNotificationId = notifyAssignedRecruiterOfSubmission({
      tenantIdValue: tenant.id,
      recruiterId: requisition.recruiter_id,
      candidateId,
      requisitionCode: requisition.req_code,
      candidateName: body.full_name.trim(),
      source: applicationSource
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
        source: applicationSource,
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
      source: applicationSource,
      correlation_id: req.correlationId,
      notification_audience: "assigned_recruiter_only",
      recruiter_id: requisition.recruiter_id,
      recruiter_notification_id: recruiterNotificationId
    });
    db.exec("COMMIT");
    const cvCollector = safeRecordAutomaticCvCollectorSnapshot({
      tenantIdValue: tenant.id,
      requisitionId: requisition.id,
      intakeSource: "Career Site"
    });
    let emailDelivery = { sent: false, skipped: true };
    const emailStarted = Date.now();
    try {
      emailDelivery = await sendEmail({
        to: email,
        subject: `Application received for ${requisition.req_code}`,
        text: `Hi ${body.full_name.trim()},\n\nWe received your application for ${requisition.req_code}. Your application reference is APP-${String(applicationId).padStart(6, "0")}.\n\nACME Global Hub Recruitment`,
        html: `<p>Hi ${body.full_name.trim()},</p><p>We received your application for <strong>${requisition.req_code}</strong>.</p><p>Application reference: <strong>APP-${String(applicationId).padStart(6, "0")}</strong></p><p>ACME Global Hub Recruitment</p>`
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
      email_delivery: Boolean(emailDelivery.sent),
      cv_collector: cvCollector ? { run_id: cvCollector.runId, status: "Awaiting Human Decision" } : null
    });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.get("/api/auth/me", (req, res) => {
  res.json(authMe(req));
});

app.post("/api/auth/admin/impersonate", requireAuth, requireTenantContext, requireStaff, requireAdmin, (req, res) => {
  const body = z.object({ user_id: z.coerce.number().int().positive() }).parse(req.body || {});
  const target = one(`
    SELECT u.id, u.tenant_id
    FROM users u
    JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = u.tenant_id
    WHERE u.id = ?
      AND u.tenant_id = ?
      AND u.status = 'active'
      AND tu.status = 'active'
    LIMIT 1
  `, body.user_id, req.auth.tenant_id);
  if (!target) return res.status(404).json(apiError(req, "IMPERSONATION_TARGET_NOT_FOUND", "Active employee account not found"));
  if (target.id === req.auth.user_id) return res.json(authMe(req));

  const currentCookies = parseCookies(req);
  if (!currentCookies[sessionCookie] || !currentCookies[refreshCookie]) {
    return res.status(409).json(apiError(req, "ADMIN_SESSION_NOT_PRESERVABLE", "Super Admin session could not be preserved"));
  }
  const targetContext = userContext(target.id);
  if (!targetContext) return res.status(404).json(apiError(req, "IMPERSONATION_TARGET_NOT_FOUND", "Employee role assignment not found"));

  res.cookie(adminSessionCookie, currentCookies[sessionCookie], cookieOptions(2 * 60 * 60 * 1000));
  res.cookie(adminRefreshCookie, currentCookies[refreshCookie], cookieOptions(2 * 60 * 60 * 1000));
  const issued = issueSession({
    req,
    tenant_id: target.tenant_id,
    actor_type: "staff",
    user_id: target.id,
    provider: "super-admin-impersonation",
    role: targetContext.role,
    replaceExisting: false
  });
  setAuthCookies(res, issued);
  authEvent(req, {
    tenant_id: req.auth.tenant_id,
    actor_type: "staff",
    user_id: req.auth.user_id,
    session_id: req.auth.session_id,
    event_type: "admin.impersonation.started",
    auth_result: "success",
    provider: "super-admin-maintenance",
    details: { target_user_id: target.id, target_email: targetContext.email, target_role: targetContext.role }
  });
  res.json({
    authenticated: true,
    actor_type: "staff",
    role: targetContext.role,
    tenant_id: target.tenant_id,
    session_id: issued.sessionId,
    actor: targetContext,
    impersonation: { active: true, admin: req.auth.actor }
  });
});

app.post("/api/auth/admin/return", requireAuth, requireTenantContext, requireStaff, (req, res) => {
  const savedAdmin = savedAdminSession(req);
  const cookies = parseCookies(req);
  if (!savedAdmin || !cookies[adminRefreshCookie]) {
    return res.status(409).json(apiError(req, "SAVED_ADMIN_SESSION_NOT_FOUND", "Saved Super Admin session is no longer available"));
  }
  update(db, "refresh_tokens", { status: "revoked", revoked_at: nowIso() }, "session_id = ? AND status = 'active'", [req.auth.session_id]);
  update(db, "user_sessions", { status: "revoked", revoked_at: nowIso() }, "id = ? AND status = 'active'", [req.auth.session_id]);
  sessionContextCache.clear();
  res.cookie(sessionCookie, savedAdmin.rawToken, cookieOptions(12 * 60 * 60 * 1000));
  res.cookie(refreshCookie, cookies[adminRefreshCookie], cookieOptions(30 * 24 * 60 * 60 * 1000));
  res.clearCookie(adminSessionCookie, { path: "/" });
  res.clearCookie(adminRefreshCookie, { path: "/" });
  authEvent(req, {
    tenant_id: savedAdmin.session.tenant_id,
    actor_type: "staff",
    user_id: savedAdmin.actor.id,
    session_id: savedAdmin.session.id,
    event_type: "admin.impersonation.ended",
    auth_result: "success",
    provider: "super-admin-maintenance",
    details: { previous_target_user_id: req.auth.user_id }
  });
  res.json({
    authenticated: true,
    actor_type: "staff",
    role: savedAdmin.actor.role,
    tenant_id: savedAdmin.session.tenant_id,
    session_id: savedAdmin.session.id,
    actor: savedAdmin.actor,
    impersonation: null
  });
});

app.post("/api/auth/staff/dev-login", (req, res) => {
  if (!devAuthEnabled) {
    return res.status(403).json({ error: "Development login is disabled. Configure Entra ID or use setup bootstrap for first admin." });
  }
  const body = z.object({
    email: z.string().email().default("omar.siddiqui@acme.example")
  }).parse(req.body || {});
  const email = body.email.toLowerCase();
  const user = one("SELECT id, tenant_id FROM users WHERE email = ? AND status = 'active'", email)
    || ensureLocalDemoStaff(email);
  if (!user) {
    const installedTenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
    if (!installedTenant) return res.status(409).json({ error: "Install the first tenant before staff login" });
    authEvent(req, {
      tenant_id: installedTenant.id,
      actor_type: "staff",
      event_type: "login.failure",
      auth_result: "disabled_or_unknown_user",
      provider: "cognito-dev",
      details: { email }
    });
    return res.status(401).json({ error: "Unknown or disabled staff user" });
  }
  const context = userContext(user.id);
  const issued = issueSession({ req, tenant_id: user.tenant_id, actor_type: "staff", user_id: user.id, provider: "cognito-dev", role: context.role });
  setAuthCookies(res, issued);
  res.json({ authenticated: true, actor_type: "staff", role: context.role, actor: context });
});

app.post("/api/auth/staff/password-login", (req, res) => {
  const body = z.object({
    email: z.string().email(),
    password: z.string().min(1).max(200)
  }).parse(req.body || {});
  const email = body.email.toLowerCase();
  let user = one("SELECT id, tenant_id, password_hash, password_salt, password_iterations, credential_status FROM users WHERE LOWER(email) = ? AND status = 'active' LIMIT 1", email);
  if (!user && devAuthEnabled) {
    user = ensureLocalDemoStaff(email);
    if (user) {
      user = one("SELECT id, tenant_id, password_hash, password_salt, password_iterations, credential_status FROM users WHERE id = ? AND status = 'active'", user.id);
    }
  }

  const installedTenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (!user) {
    if (!installedTenant) return res.status(409).json({ error: "Install the first tenant before staff login" });
    authEvent(req, {
      tenant_id: installedTenant.id,
      actor_type: "staff",
      event_type: "login.failure",
      auth_result: "unknown_user",
      provider: "employee-password",
      details: { email }
    });
    return res.status(401).json({ error: "Invalid employee email or password" });
  }
  if (user.credential_status !== "active") {
    authEvent(req, {
      tenant_id: user.tenant_id || installedTenant?.id || 1,
      actor_type: "staff",
      user_id: user.id,
      event_type: "login.failure",
      auth_result: "inactive_credentials",
      provider: "employee-password",
      details: { email }
    });
    return res.status(401).json({ error: "Invalid employee email or password" });
  }

  let credentialMatches = verifyEmployeePassword(body.password, user);
  const canUseDemoPassword = devAuthEnabled && Boolean(demoEmployeePassword) && Boolean(localDemoStaff[email]);
  if (!credentialMatches && canUseDemoPassword && body.password === demoEmployeePassword) {
    credentialMatches = true;
    if (!user.password_hash || user.credential_status !== "demo") {
      const credential = hashEmployeePassword(body.password);
      update(db, "users", {
        password_hash: credential.hash,
        password_salt: credential.salt,
        password_iterations: credential.iterations,
        password_updated_at: nowIso(),
        credential_status: "demo"
      }, "id = ?", [user.id]);
    }
  }

  if (!credentialMatches) {
    authEvent(req, {
      tenant_id: user.tenant_id || installedTenant?.id || 1,
      actor_type: "staff",
      user_id: user.id,
      event_type: "login.failure",
      auth_result: "invalid_password",
      provider: "employee-password",
      details: { email }
    });
    return res.status(401).json({ error: "Invalid employee email or password" });
  }

  const context = userContext(user.id);
  if (!context) return res.status(401).json({ error: "Invalid employee email or password" });
  const issued = issueSession({ req, tenant_id: user.tenant_id, actor_type: "staff", user_id: user.id, provider: "employee-password", role: context.role });
  setAuthCookies(res, issued);
  res.json({ authenticated: true, actor_type: "staff", role: context.role, actor: context });
});

app.post("/api/auth/staff/setup-bootstrap", (req, res) => {
  if (!process.env.RMM_SETUP_TOKEN) {
    return res.status(503).json({ error: "RMM_SETUP_TOKEN must be configured for setup bootstrap access" });
  }
  const tenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (!tenant) {
    return res.status(409).json({ error: "Install the first tenant before using Admin bootstrap login" });
  }
  const activeCredentialAdmin = one(`
    SELECT u.id
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ? AND u.status = 'active' AND r.name = 'Admin'
      AND u.credential_status = 'active' AND u.password_hash IS NOT NULL
    LIMIT 1
  `, tenant.id);
  if (activeCredentialAdmin) {
    return res.status(410).json({ error: "Setup bootstrap is disabled after an active Admin credential exists" });
  }
  const body = z.object({
    email: z.string().email(),
    setup_token: z.string().min(12)
  }).parse(req.body);
  if (body.setup_token !== process.env.RMM_SETUP_TOKEN) {
    return res.status(401).json({ error: "Invalid setup token" });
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
      details: { reason: "unknown_divisional_manager_email" }
    });
    return res.status(401).json({ error: "Unknown Admin email for setup bootstrap" });
  }
  const context = userContext(user.id);
  const issued = issueSession({ req, tenant_id: user.tenant_id, actor_type: "staff", user_id: user.id, provider: "setup-bootstrap", role: context.role });
  setAuthCookies(res, issued);
  res.json({ authenticated: true, actor_type: "staff", role: context.role, actor: context });
});

app.post("/api/auth/candidate/start", async (req, res) => {
  const body = z.object({ email: z.string().email() }).parse(req.body);
  const identity = one("SELECT * FROM candidate_identities WHERE email_normalized = ? AND status = 'active'", body.email.toLowerCase());
  if (!identity) {
    return res.json({ challenge: "email_otp", expires_in_seconds: 600, delivery: "queued" });
  }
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
    provider: "candidate-email-otp",
    details: { email: body.email.toLowerCase() }
  });
  enqueue("candidate_identity", identity.id, "candidate.otp.requested", {
    candidate_identity_id: identity.id,
    channel: "email",
    provider: "cognito-client"
  });
  const started = Date.now();
  let delivery = "queued";
  try {
    const emailResult = await sendEmail({
      to: body.email.toLowerCase(),
      subject: "Your ACME Global Hub sign-in code",
      text: `Your ACME Global Hub one-time code is ${otp}. It expires in 10 minutes.`,
      html: `<p>Your ACME Global Hub one-time code is <strong>${otp}</strong>.</p><p>It expires in 10 minutes.</p>`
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
  if (!identity) return res.status(401).json({ error: "Invalid or expired OTP" });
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
      provider: "candidate-email-otp",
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
  const issued = issueSession({ req, tenant_id: identity.tenant_id, actor_type: "candidate", candidate_id: identity.candidate_id, provider: "cognito-client-dev", role: "Candidate" });
  setAuthCookies(res, issued);
  res.json({ authenticated: true, actor_type: "candidate", role: "Candidate", actor: candidateContext(identity.candidate_id) });
});

app.post("/api/auth/refresh", (req, res) => {
  const refreshToken = parseCookies(req)[refreshCookie];
  if (!refreshToken) return res.status(401).json({ error: "Refresh token required" });
  const current = one(`
    SELECT rt.*, us.tenant_id, us.actor_type, us.user_id, us.candidate_id, us.status AS session_status
    FROM refresh_tokens rt
    JOIN user_sessions us ON us.id = rt.session_id
    WHERE rt.token_hash = ?
  `, sha256(refreshToken));
  if (!current || current.expires_at < nowIso() || current.status !== "active"
    || (current.actor_type === "staff" && (current.session_status !== "active" || !userContext(current.user_id)))) {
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
  const preservedAdmin = savedAdminSession(req);
  const presentedSessionToken = parseCookies(req)[sessionCookie]
    || (headerSessionEnabled ? req.header("x-rmm-session") : null);
  const session = sessionFromRequest(req);
  if (session) {
    update(db, "user_sessions", { status: "revoked", revoked_at: nowIso() }, "id = ?", [session.session_id]);
    if (presentedSessionToken) sessionContextCache.delete(sha256(presentedSessionToken));
    authEvent(req, {
      tenant_id: session.tenant_id,
      actor_type: session.actor_type,
      user_id: session.user_id,
      candidate_id: session.candidate_id,
      session_id: session.session_id,
      event_type: "logout",
      auth_result: "success",
      provider: "session",
      details: { role: session.role }
    });
  }
  if (preservedAdmin && preservedAdmin.session.id !== session?.session_id) {
    update(db, "refresh_tokens", { status: "revoked", revoked_at: nowIso() }, "session_id = ? AND status = 'active'", [preservedAdmin.session.id]);
    update(db, "user_sessions", { status: "revoked", revoked_at: nowIso() }, "id = ? AND status = 'active'", [preservedAdmin.session.id]);
    sessionContextCache.delete(sha256(preservedAdmin.rawToken));
  }
  clearAuthCookies(res);
  res.json({ logged_out: true });
});

function clientSafeAiInterviewForApplication(tenantValue, applicationId) {
  const row = one(`
    SELECT ar.id AS run_id, ar.status, ar.current_step, ar.score, ar.recommendation, ar.completed_at,
      i.id AS interview_id, i.meeting_link,
      sc.overall AS scorecard_overall, sc.comments AS scorecard_comments, sc.submitted_at AS scorecard_submitted_at,
      sc.criteria_json
    FROM ai_agent_runs ar
    LEFT JOIN interviews i ON i.application_id = ar.application_id AND i.meeting_link = '/candidate/ai-interview/' || ar.id
    LEFT JOIN scorecards sc ON sc.interview_id = i.id
    WHERE ar.tenant_id = ? AND ar.application_id = ? AND ar.agent_type = 'ai_technical_interview'
    ORDER BY
      CASE WHEN sc.submitted_at IS NOT NULL THEN 0 ELSE 1 END,
      CASE WHEN ar.completed_at IS NOT NULL THEN 0 ELSE 1 END,
      ar.updated_at DESC,
      ar.id DESC
    LIMIT 1
  `, tenantValue, applicationId);
  if (!row) return null;
  const criteria = parseJson(row.criteria_json, {});
  const answerCount = Array.isArray(criteria.answers) ? criteria.answers.length : 0;
  const integrityFlags = Array.isArray(criteria.integrity_flags) ? criteria.integrity_flags : [];
  const fallbackSummary = criteria.report_summary || buildAiInterviewReportSummary({
    answers: Array.isArray(criteria.answers) ? criteria.answers : [],
    integrityFlags,
    recommendation: criteria.recommendation || row.recommendation,
    compositePercent: Number(criteria.composite_percent ?? row.scorecard_overall ?? row.score ?? 0),
    communicationScore: criteria.communication_score ?? null
  });
  const reportSummary = fallbackSummary || {};
  const session = criteria.session || {};
  const elapsedMinutes = session.elapsed_seconds ? Math.max(1, Math.round(Number(session.elapsed_seconds) / 60)) : null;
  return {
    run_id: row.run_id,
    status: row.status,
    current_step: row.current_step,
    score: Number(row.score || 0),
    recommendation: row.recommendation,
    completed_at: row.completed_at,
    interview_id: row.interview_id,
    meeting_link: row.meeting_link,
    scorecard_overall: row.scorecard_overall === null || row.scorecard_overall === undefined ? null : Number(row.scorecard_overall),
    scorecard_comments: row.scorecard_comments || "",
    scorecard_submitted_at: row.scorecard_submitted_at,
    scorecard_summary: row.scorecard_overall === null || row.scorecard_overall === undefined ? null : {
      composite_percent: Number(criteria.composite_percent ?? row.scorecard_overall ?? row.score ?? 0),
      technical_score: criteria.technical_score ?? null,
      communication_score: criteria.communication_score ?? null,
      question_count: answerCount,
      integrity_flag_count: integrityFlags.length,
      integrity_status: integrityFlags.length ? "Review required" : "No integrity flags",
      strengths: Array.isArray(reportSummary.strengths) ? reportSummary.strengths.slice(0, 4) : Array.isArray(criteria.strengths) ? criteria.strengths.slice(0, 4) : [],
      gaps: Array.isArray(reportSummary.gaps) ? reportSummary.gaps.slice(0, 4) : Array.isArray(criteria.gaps) ? criteria.gaps.slice(0, 4) : [],
      red_flags: Array.isArray(reportSummary.red_flags) ? reportSummary.red_flags.slice(0, 4) : Array.isArray(criteria.red_flags) ? criteria.red_flags.slice(0, 4) : integrityFlags.slice(0, 4),
      follow_up_required: Boolean(reportSummary.follow_up_required || criteria.adaptive_summary?.follow_up_required),
      follow_up_count: Number(reportSummary.follow_up_count ?? criteria.follow_up_questions?.length ?? 0),
      transcript_link: criteria.transcript_link || row.meeting_link || null,
      elapsed_minutes: elapsedMinutes,
      pause_count: session.pause_count ?? 0,
      human_review_required: criteria.human_review_required !== false,
      no_automatic_rejection: criteria.no_automatic_rejection !== false,
      client_safe_note: reportSummary.client_safe_summary || "AI screening evidence supports recruiter review only; ACME Global Hub keeps the final decision human-controlled."
    }
  };
}

function clientVisibleResume(tenantIdValue, candidateId, policy) {
  const submittedAt = policy.client_portal_packet?.submitted_at;
  if (policy.expose_resume === false || !submittedAt) return null;
  return one(`
    SELECT cd.id, cd.file_name, cd.category, cd.status, cd.created_at
    FROM candidate_documents cd
    JOIN candidates c ON c.id = cd.candidate_id
    WHERE c.tenant_id = ? AND cd.candidate_id = ?
      AND lower(cd.category) IN ('cv', 'resume') AND cd.created_at <= ?
    ORDER BY cd.created_at DESC, cd.id DESC
    LIMIT 1
  `, tenantIdValue, candidateId, submittedAt);
}

function clientPortalSubmission(req, res, { allowAccountAccess = false } = {}) {
  const submission = one(`
    SELECT scs.*,
      sc.name AS service_client_name,
      sc.status AS service_client_status,
      sc.primary_contact_name,
      sc.primary_contact_email,
      sr.requirement_code, sr.requisition_id, sr.service_client_id AS requirement_client_id,
      sr.title AS requirement_title,
      sr.department,
      sr.location,
      sr.headcount,
      sr.priority,
      sr.status AS requirement_status,
      sr.required_skills_json,
      sr.experience_level,
      sr.work_mode,
      sr.budget_min,
      sr.budget_max,
      sr.currency,
      sr.target_start_date,
      sr.risk_summary_json,
      r.req_code AS requisition_code
    FROM service_client_submissions scs
    JOIN service_clients sc ON sc.id = scs.service_client_id
    JOIN service_requirements sr ON sr.id = scs.service_requirement_id
    LEFT JOIN requisitions r ON r.id = sr.requisition_id
    WHERE scs.id = ?
  `, req.params.id);
  if (!submission || !submissionMatchesClient(one, submission)) {
    res.status(404).json(apiError(req, "CLIENT_PORTAL_PACKET_NOT_FOUND", "Client submission packet not found."));
    return null;
  }
  const metadata = parseJson(submission.masking_policy_json, {});
  const packet = metadata.client_portal_packet;
  const tokenValue = req.query.token || req.header("x-client-portal-token") || req.body?.token;
  const validPacketToken = packet?.portal_token && new Date(packet.expires_at).getTime() > Date.now()
    && timingSafeStringEqual(packet.portal_token, tokenValue);
  const identity = allowAccountAccess && !tokenValue && packet?.submitted_at && clientPortalIdentity(req);
  const validClientAccount = identity && submission.service_client_status === "Active"
    && Number(identity.tenant_id) === Number(submission.tenant_id)
    && Number(identity.service_client_id) === Number(submission.service_client_id);
  if (!validPacketToken && !validClientAccount) {
    res.status(403).json(apiError(req, "CLIENT_PORTAL_TOKEN_INVALID", "Client portal packet token is missing or invalid."));
    return null;
  }
  const candidates = all(`
    SELECT ssc.*,
      c.full_name AS candidate_name,
      a.stage AS application_stage,
      a.status AS application_status,
      a.score AS application_score,
      r.req_code AS requisition_code
    FROM service_submission_candidates ssc
    JOIN candidates c ON c.id = ssc.candidate_id
    JOIN applications a ON a.id = ssc.application_id
    LEFT JOIN requisitions r ON r.id = a.requisition_id
    WHERE ssc.service_client_submission_id = ?
      AND ssc.tenant_id = ?
    ORDER BY ssc.suitability_score DESC, ssc.id
  `, submission.id, submission.tenant_id).map((candidate) => ({
    id: candidate.id,
    application_id: candidate.application_id,
    candidate_id: candidate.candidate_id,
    candidate_name: candidate.candidate_name,
    suitability_score: Number(candidate.suitability_score || 0),
    status: candidate.status,
    masked_profile: parseJson(candidate.profile_snapshot_json, {}),
    recruiter_comments: candidate.recruiter_comments || "",
    submitted_at: candidate.submitted_at,
    decision_at: candidate.decision_at,
    application_stage: candidate.application_stage,
    application_status: candidate.application_status,
    application_score: Number(candidate.application_score || 0),
    requisition_code: candidate.requisition_code,
    resume: clientVisibleResume(submission.tenant_id, candidate.candidate_id, metadata),
    ai_interview: clientSafeAiInterviewForApplication(submission.tenant_id, candidate.application_id)
  }));
  return { submission, packet, candidates };
}

app.get("/api/client-portal/submissions/:id/candidates/:candidateId/resume", async (req, res) => {
  const portal = clientPortalSubmission(req, res, { allowAccountAccess: true });
  if (!portal) return;
  req.tenantId = portal.submission.tenant_id;
  const candidate = portal.candidates.find((item) => Number(item.candidate_id) === Number(req.params.candidateId));
  if (!candidate?.resume) {
    return res.status(404).json(apiError(req, "CLIENT_PORTAL_RESUME_NOT_FOUND", "No client-visible resume is attached to this submitted profile."));
  }
  const document = one(`
    SELECT cd.*, c.tenant_id, c.full_name AS candidate_name
    FROM candidate_documents cd
    JOIN candidates c ON c.id = cd.candidate_id
    WHERE cd.id = ?
      AND cd.candidate_id = ?
      AND c.tenant_id = ?
  `, candidate.resume.id, candidate.candidate_id, portal.submission.tenant_id);
  if (!document) {
    return res.status(404).json(apiError(req, "CLIENT_PORTAL_RESUME_NOT_FOUND", "The submitted resume could not be found."));
  }
  const metadata = one(`
    SELECT *
    FROM document_metadata
    WHERE tenant_id = ? AND candidate_id = ? AND file_name = ?
    ORDER BY (storage_provider || '://' || storage_path = ?) DESC, created_at DESC, id DESC
    LIMIT 1
  `, portal.submission.tenant_id, document.candidate_id, document.file_name, document.blob_id || "");
  const storageRef = candidateDocumentStorageRef(document, metadata);
  if (!storageRef) {
    return res.status(404).json(apiError(req, "CLIENT_PORTAL_RESUME_FILE_UNAVAILABLE", "The submitted resume file is not available in document storage."));
  }
  try {
    const provider = documentProviderFor(storageRef.provider);
    const object = await provider.getObject({ storagePath: storageRef.storagePath });
    const download = req.query.download === "1";
    const fileType = contentTypeForDownload(document.file_name);
    const wordPreview = !download && path.extname(document.file_name).toLowerCase() === ".docx";
    const previewText = wordPreview
      ? await extractResumeText({ originalname: document.file_name, buffer: await streamToBuffer(object.body) })
      : null;
    if (download) res.attachment(safeDownloadName(document.file_name));
    else res.setHeader("Content-Disposition", "inline");
    res.setHeader("Content-Type", wordPreview ? "text/plain; charset=utf-8" : fileType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    audit(req, "CandidateDocument", document.id, download ? "client_portal_downloaded" : "client_portal_viewed", null, {
      candidate_id: document.candidate_id,
      service_client_id: portal.submission.service_client_id,
      service_client_submission_id: portal.submission.id,
      file_name: document.file_name,
      storage_provider: storageRef.provider
    });
    if (wordPreview) return res.send(previewText);
    if (object.contentLength) res.setHeader("Content-Length", String(object.contentLength));
    object.body.on("error", (error) => res.destroy(error));
    return object.body.pipe(res);
  } catch (error) {
    return res.status(error.statusCode || 502).json(apiError(
      req,
      "CLIENT_PORTAL_RESUME_VIEW_FAILED",
      "The submitted resume could not be retrieved from document storage."
    ));
  }
});

function clientPortalDecisionOutcome(decision) {
  const outcomes = {
    Shortlist: {
      candidateStatus: "Shortlisted",
      applicationStage: "Client Shortlist",
      applicationStatus: "Client Shortlisted",
      submissionStatus: "Client Shortlisted",
      taskTitle: "Prepare client shortlist handoff",
      taskType: "Client shortlist follow-up",
      nextStep: "Move shortlisted profile into client interview or offer planning."
    },
    Reject: {
      candidateStatus: "Rejected",
      applicationStage: null,
      applicationStatus: "Client Rejected",
      submissionStatus: "Client Rejected",
      taskTitle: "Record client rejection and backfill shortlist",
      taskType: "Client decision follow-up",
      nextStep: "Close this candidate path and replace the profile if the requirement remains open."
    },
    Hold: {
      candidateStatus: "Hold",
      applicationStage: null,
      applicationStatus: "Client Hold",
      submissionStatus: "Client Hold",
      taskTitle: "Review held client profile",
      taskType: "Client hold follow-up",
      nextStep: "Keep the profile paused until the client releases, rejects, or requests interview."
    },
    "Request Interview": {
      candidateStatus: "Interview Requested",
      applicationStage: "Interview",
      applicationStatus: "Client Interview Requested",
      submissionStatus: "Interview Requested",
      taskTitle: "Schedule client interview",
      taskType: "Client interview request",
      nextStep: "Coordinate interview slots in the planner and move the application into interview management."
    },
    "Request More Profiles": {
      candidateStatus: "More Profiles Requested",
      applicationStage: null,
      applicationStatus: "Client requested more profiles",
      submissionStatus: "More Profiles Requested",
      taskTitle: "Source additional client profiles",
      taskType: "Client more profiles request",
      nextStep: "Loop back to sourcing and add more qualified profiles to the client packet."
    },
    "Request Clarification": {
      candidateStatus: "Clarification Requested",
      applicationStage: null,
      applicationStatus: "Client clarification requested",
      submissionStatus: "Clarification Requested",
      taskTitle: "Respond to client clarification",
      taskType: "Client clarification request",
      nextStep: "Route the client question to the recruiter or sales owner and reply with supporting detail."
    }
  };
  return outcomes[decision] || outcomes.Hold;
}

async function sendClientPortalUpdateEmail(req, { client, subject, lines = [], htmlLines = [], operation = "client.portal.update" } = {}) {
  const to = client?.primary_contact_email;
  if (!to) return { sent: false, skipped: true, reason: "missing_client_email" };
  const started = Date.now();
  const safeSubject = subject || "ACME Global Hub client portal update";
  const text = [
    `Hi ${client.primary_contact_name || client.name || "there"},`,
    "",
    ...lines.filter(Boolean),
    "",
    "ACME Global Hub"
  ].join("\n");
  const html = [
    `<p>Hi ${htmlEscape(client.primary_contact_name || client.name || "there")},</p>`,
    ...htmlLines.filter(Boolean).map((line) => `<p>${htmlEscape(line)}</p>`),
    "<p>ACME Global Hub</p>"
  ].join("");
  try {
    const delivery = await sendEmail({ to, subject: safeSubject, text, html });
    providerCallLog(req, {
      provider_key: "smtp-email",
      operation,
      status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
      latency_ms: Date.now() - started,
      error_code: delivery.reason || delivery.error || null
    });
    return delivery;
  } catch (error) {
    providerCallLog(req, {
      provider_key: "smtp-email",
      operation,
      status: "failed",
      latency_ms: Date.now() - started,
      error_code: error.message?.slice(0, 120) || "email_failed"
    });
    return { sent: false, skipped: false, error: error.message || "email_failed" };
  }
}

function clientInterviewInternalRecipients(submission) {
  const requirementId = submission?.service_requirement_id;
  const tenantIdValue = submission?.tenant_id || firstInstalledTenant().id;
  if (!requirementId) return [];

  const requirement = one(`
    SELECT sr.id, sr.requirement_code, sr.title,
           sc.name AS client_name,
           sc.metadata_json AS client_metadata_json,
           submitter.id AS submitter_user_id,
           submitter.full_name AS submitter_name,
           submitter.email AS submitter_email
    FROM service_requirements sr
    JOIN service_clients sc ON sc.id = sr.service_client_id AND sc.tenant_id = sr.tenant_id
    LEFT JOIN users submitter ON submitter.id = ?
    WHERE sr.id = ? AND sr.tenant_id = ?
  `, submission.submitted_by || null, requirementId, tenantIdValue);
  if (!requirement) return [];

  const metadata = parseJson(requirement.client_metadata_json, {});
  const latestAssignment = one(`
    SELECT sra.primary_recruiter_id,
           primary_user.full_name AS recruiter_name,
           primary_user.email AS recruiter_email
    FROM service_recruiter_assignments sra
    LEFT JOIN users primary_user ON primary_user.id = sra.primary_recruiter_id
    WHERE sra.service_requirement_id = ?
      AND sra.tenant_id = ?
    ORDER BY CASE sra.status WHEN 'Active' THEN 1 WHEN 'Accepted' THEN 2 WHEN 'Assigned' THEN 3 ELSE 4 END,
             sra.id DESC
    LIMIT 1
  `, requirementId, tenantIdValue);

  const salesUserId = metadata.account_owner_user_id || metadata.sales_owner_user_id || null;
  const salesUser = salesUserId ? one("SELECT id, full_name, email FROM users WHERE id = ? AND tenant_id = ?", salesUserId, tenantIdValue) : null;
  const salesEmail = salesUser?.email || metadata.account_owner_email || metadata.sales_owner_email || requirement.submitter_email || null;
  const salesName = salesUser?.full_name || metadata.account_owner_name || metadata.sales_owner_name || requirement.submitter_name || "Sales owner";
  const recruiterEmail = latestAssignment?.recruiter_email || metadata.assigned_recruiter_email || metadata.preferred_recruiter_email || null;
  const recruiterName = latestAssignment?.recruiter_name || metadata.assigned_recruiter_name || metadata.preferred_recruiter_name || "Assigned recruiter";

  const candidates = [
    {
      role: "Sales",
      user_id: salesUser?.id || salesUserId || requirement.submitter_user_id || null,
      name: salesName,
      email: salesEmail
    },
    {
      role: "Recruiter",
      user_id: latestAssignment?.primary_recruiter_id || metadata.assigned_recruiter_user_id || metadata.preferred_recruiter_user_id || null,
      name: recruiterName,
      email: recruiterEmail
    }
  ];
  const seen = new Set();
  return candidates.filter((recipient) => {
    const email = String(recipient.email || "").trim().toLowerCase();
    if (!email || seen.has(email)) return false;
    seen.add(email);
    return true;
  });
}

async function sendClientL2InterviewInternalEmails(req, { submission, candidate, interview, notes = "" } = {}) {
  const recipients = clientInterviewInternalRecipients(submission);
  if (!recipients.length) return { sent: 0, skipped: true, reason: "missing_internal_recipients", deliveries: [] };
  const requirementLabel = submission?.requirement_code || submission?.requirement_title || submission?.title || "the linked requirement";
  const clientName = submission?.service_client_name || "Client";
  const candidateName = candidate?.candidate_name || "Candidate";
  const scheduledStart = interview?.scheduled_start || "";
  const subject = `L2 client interview scheduled: ${candidateName}`;
  const deliveries = [];

  for (const recipient of recipients) {
    const started = Date.now();
    const lines = [
      `Hi ${recipient.name || recipient.role},`,
      "",
      `${clientName} has scheduled the L2 client interview for ${candidateName}.`,
      `Requirement: ${requirementLabel}.`,
      scheduledStart ? `Scheduled time: ${scheduledStart} (${interview?.timezone || "client timezone"}).` : null,
      interview?.mode ? `Mode: ${interview.mode}.` : null,
      notes ? `Client note: ${notes}` : null,
      "",
      "ACME's interview stage is treated as L1. This client-scheduled slot is now tracked as L2 and has moved into the Scheduled Interview queue.",
      "",
      "ACME Global Hub"
    ].filter(Boolean);
    const html = [
      `<p>Hi ${htmlEscape(recipient.name || recipient.role)},</p>`,
      `<p><strong>${htmlEscape(clientName)}</strong> has scheduled the <strong>L2 client interview</strong> for ${htmlEscape(candidateName)}.</p>`,
      `<p><strong>Requirement:</strong> ${htmlEscape(requirementLabel)}</p>`,
      scheduledStart ? `<p><strong>Scheduled time:</strong> ${htmlEscape(scheduledStart)} (${htmlEscape(interview?.timezone || "client timezone")})</p>` : "",
      interview?.mode ? `<p><strong>Mode:</strong> ${htmlEscape(interview.mode)}</p>` : "",
      notes ? `<p><strong>Client note:</strong> ${htmlEscape(notes)}</p>` : "",
      "<p>ACME's interview stage is treated as L1. This client-scheduled slot is now tracked as L2 and has moved into the Scheduled Interview queue.</p>",
      "<p>ACME Global Hub</p>"
    ].join("");
    try {
      const delivery = await sendEmail({ to: recipient.email, subject, text: lines.join("\n"), html });
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation: "client.portal.l2_interview.internal_email",
        status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
        latency_ms: Date.now() - started,
        error_code: delivery.reason || delivery.error || null
      });
      recordNotificationDelivery(req, {
        templateKey: "client.portal.l2_interview.internal_email",
        providerMessageId: delivery.messageId || delivery.message_id || null,
        status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
        userId: recipient.user_id || null,
        errorCode: delivery.reason || delivery.error || null
      });
      deliveries.push({ role: recipient.role, to: recipient.email, ...delivery });
    } catch (error) {
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation: "client.portal.l2_interview.internal_email",
        status: "failed",
        latency_ms: Date.now() - started,
        error_code: error.message?.slice(0, 120) || "email_failed"
      });
      recordNotificationDelivery(req, {
        templateKey: "client.portal.l2_interview.internal_email",
        status: "failed",
        userId: recipient.user_id || null,
        errorCode: error.message?.slice(0, 120) || "email_failed"
      });
      deliveries.push({ role: recipient.role, to: recipient.email, sent: false, skipped: false, error: error.message || "email_failed" });
    }
  }
  return {
    sent: deliveries.filter((delivery) => delivery.sent).length,
    skipped: false,
    deliveries
  };
}

function nextPortalServiceCode(tenantIdValue, table, column, prefix) {
  const row = one(`
    SELECT ${column} AS code
    FROM ${table}
    WHERE tenant_id = ? AND ${column} LIKE ?
    ORDER BY id DESC
    LIMIT 1
  `, tenantIdValue, `${prefix}-%`);
  const number = row?.code?.match(/(\d+)$/)?.[1];
  return `${prefix}-${String((number ? Number(number) : 0) + 1).padStart(4, "0")}`;
}

function clientRegionFromCountry(country, fallback = "") {
  const normalized = String(country || "").trim().toLowerCase();
  if (!normalized) {
    const supplied = String(fallback || "").trim();
    return supplied && !["gcc", "gcc/mea", "gcc / mea"].includes(supplied.toLowerCase()) ? supplied : "Region not specified";
  }
  const groups = [
    ["GCC", ["united arab emirates", "uae", "saudi arabia", "ksa", "qatar", "kuwait", "bahrain", "oman"]],
    ["Middle East", ["jordan", "lebanon", "iraq", "yemen", "palestine", "israel", "syria", "iran", "turkey", "türkiye"]],
    ["South Asia", ["india", "pakistan", "bangladesh", "sri lanka", "nepal", "bhutan", "maldives", "afghanistan"]],
    ["Southeast Asia", ["singapore", "malaysia", "indonesia", "philippines", "thailand", "vietnam", "cambodia", "laos", "myanmar", "brunei"]],
    ["East Asia", ["china", "japan", "south korea", "korea", "hong kong", "taiwan", "mongolia"]],
    ["Europe", ["united kingdom", "uk", "ireland", "france", "germany", "spain", "italy", "netherlands", "belgium", "switzerland", "austria", "poland", "portugal", "sweden", "norway", "denmark", "finland", "greece", "romania", "czech republic"]],
    ["North America", ["united states", "united states of america", "usa", "us", "canada", "mexico"]],
    ["Africa", ["south africa", "egypt", "morocco", "algeria", "tunisia", "kenya", "nigeria", "ghana", "ethiopia", "tanzania", "uganda", "rwanda"]],
    ["Oceania", ["australia", "new zealand", "fiji", "papua new guinea"]],
    ["South America", ["brazil", "argentina", "chile", "colombia", "peru", "ecuador", "uruguay", "paraguay", "bolivia", "venezuela"]]
  ];
  return groups.find(([, countries]) => countries.includes(normalized))?.[0]
    || String(country || "").trim();
}

const clientRequirementAttachmentLimit = requirementAttachmentLimits;
const clientRequirementFiles = multer({
  storage: multer.memoryStorage(),
  limits: { files: clientRequirementAttachmentLimit.count, fileSize: clientRequirementAttachmentLimit.file_bytes, fields: 1, fieldSize: 64 * 1024 }
}).array("documents", clientRequirementAttachmentLimit.count);

function receiveClientRequirementFiles(req, res, next) {
  if (!req.path.endsWith("/register") && !clientPortalIdentity(req)) {
    return res.status(401).json(apiError(req, "CLIENT_PORTAL_SESSION_REQUIRED", "Sign in to upload or submit a requirement."));
  }
  if (!req.is("multipart/form-data")) return next();
  return clientRequirementFiles(req, res, (error) => {
    if (error) return res.status(400).json(apiError(req, "REQUIREMENT_UPLOAD_INVALID", "Upload up to 2 PDF, Word or text files totaling 4 MB."));
    const total = req.files.reduce((sum, file) => sum + file.size, 0);
    if (total > clientRequirementAttachmentLimit.total_bytes) {
      return res.status(400).json(apiError(req, "REQUIREMENT_UPLOAD_TOO_LARGE", "Supporting documents must total 4 MB or less."));
    }
    return next();
  });
}

app.post("/api/client-portal/requirements/parse-jd", receiveClientRequirementFiles, async (req, res) => {
  if (req.files?.length !== 1) return res.status(400).json(apiError(req, "JD_FILE_REQUIRED", "Upload one JD file to extract its details."));
  const [file] = req.files;
  if (!requirementDocumentType(file.originalname, file.buffer)) {
    return res.status(415).json(apiError(req, "JD_FORMAT_INVALID", "Choose a readable PDF, DOC, DOCX or TXT file."));
  }
  try {
    const text = await extractRequirementDocument(file.originalname, file.buffer);
    return res.json({ fields: parseRequirementDocument(text) });
  } catch (error) {
    const format = path.extname(file.originalname).toLowerCase();
    const password = error.name === "PasswordException" || (format === ".pdf" && /password|encrypted/i.test(error.message));
    const empty = error.message === "The JD contains no readable text";
    const code = password ? "JD_PASSWORD_REQUIRED" : empty ? "JD_NO_READABLE_TEXT" : "JD_EXTRACTION_FAILED";
    console.warn(JSON.stringify({ event: "jd.extraction_failed", correlation_id: req.correlationId, format, code, error_type: error.name }));
    const message = password ? "This PDF is password-protected. Upload an unlocked copy."
      : empty ? "No selectable text was found. Upload a text-based PDF, Word or TXT copy."
      : format === ".pdf" ? "The PDF structure could not be extracted. Export a new PDF or upload a Word or TXT copy."
      : "This document could not be extracted. Save a fresh Word or TXT copy and try again.";
    return res.status(422).json(apiError(req, code, message));
  }
});

const clientPortalRequirementSchema = z.object({
  submission_mode: z.enum(["submit", "draft"]).optional().default("submit"),
  attachments: z.array(z.object({ name: z.string().trim().min(1).max(180), type: z.string().trim().max(120).optional().default("application/octet-stream"), data_base64: z.string().min(1).max(15_000_000) })).max(clientRequirementAttachmentLimit.count).optional().default([]),
  service_client_id: z.coerce.number().int().positive().nullable().optional().default(null),
  client: z.object({
    name: z.string().trim().min(2).max(255).optional().default(""),
    client_type: z.enum(["Corporate Client", "Affiliate Company"]).optional().default("Corporate Client"),
    industry: z.string().trim().min(2).max(128).optional().default("General"),
    region: z.string().trim().min(2).max(128).optional().default("GCC/MEA"),
    primary_contact_name: z.string().trim().max(180).optional().default(""),
    primary_contact_email: z.string().trim().email().optional().or(z.literal("")).default(""),
    primary_contact_phone: z.string().trim().max(64).optional().default("")
  }).optional().default({}),
  title: z.string().trim().max(255).optional().default(""),
  department: z.string().trim().max(128).optional().default(""),
  experience: z.string().trim().max(128).optional().default(""),
  location: z.string().trim().max(128).optional().default(""),
  headcount: z.coerce.number().int().min(1).max(500).optional(),
  priority: z.enum(["Low", "Medium", "High", "Critical"]).default("Medium"),
  grade: z.string().trim().max(64).optional().default("G7"),
  band: z.string().trim().max(64).optional().default(""),
  employment_type: z.string().trim().max(64).optional().default("Permanent"),
  work_mode: z.enum(["Onsite", "Hybrid", "Remote"]).default("Hybrid"),
  sla_days: z.coerce.number().int().min(1).max(365).optional().default(35),
  budget_min: z.coerce.number().int().min(0).nullable().optional().default(null),
  budget_max: z.coerce.number().int().min(0).nullable().optional().default(null),
  currency: z.string().trim().length(3).default("AED"),
  target_start_date: z.string().trim().min(8).nullable().optional().default(null),
  required_skills: z.array(z.string().trim().min(1)).max(40).optional().default([]),
  nice_to_have: z.array(z.string().trim().min(1)).max(40).optional().default([]),
  jd_summary: z.string().trim().max(5000).optional().default(""),
  notes: z.string().trim().max(3000).optional().default("")
}).superRefine((value, context) => {
  const attachmentSizes = value.attachments.map((file, index) => {
    const buffer = Buffer.from(file.data_base64, "base64");
    if (buffer.toString("base64") !== file.data_base64 || !requirementDocumentType(file.name, buffer)) {
      context.addIssue({ code: "custom", path: ["attachments", index], message: "Choose a valid PDF, DOC, DOCX or TXT file." });
    }
    return buffer.length;
  });
  if (attachmentSizes.some((size) => size > clientRequirementAttachmentLimit.file_bytes)
    || attachmentSizes.reduce((total, size) => total + size, 0) > clientRequirementAttachmentLimit.total_bytes) {
    context.addIssue({ code: "custom", path: ["attachments"], message: "Supporting documents exceed the upload limit." });
  }
  if (value.submission_mode === "submit") {
    if (value.headcount === undefined) context.addIssue({ code: "custom", path: ["headcount"], message: "Openings is required." });
    [["title", value.title], ["location", value.location]].forEach(([field, fieldValue]) => {
      if (String(fieldValue || "").trim().length < 2) context.addIssue({ code: "custom", path: [field], message: `${field.replaceAll("_", " ")} is required.` });
    });
    if (!value.required_skills.length) context.addIssue({ code: "custom", path: ["required_skills"], message: "At least one required skill is required." });
    if (!value.jd_summary.trim()) context.addIssue({ code: "custom", path: ["jd_summary"], message: "JD summary is required." });
  }
  if (value.budget_min !== null && value.budget_max !== null && value.budget_max <= value.budget_min) {
    context.addIssue({
      code: "custom",
      path: ["budget_max"],
      message: "Maximum budget must be greater than minimum budget."
    });
  }
});

const clientPortalAccountSchema = z.object({
  contact: z.object({
    full_name: z.string().trim().min(2).max(180),
    email: z.string().trim().email(),
    role: z.string().trim().min(2).max(120),
    password: z.string().min(12).max(120)
      .regex(/[a-z]/, "Password requires a lowercase letter")
      .regex(/[A-Z]/, "Password requires an uppercase letter")
      .regex(/\d/, "Password requires a number")
      .regex(/[^A-Za-z0-9]/, "Password requires a symbol")
  }),
  company: z.object({
    name: z.string().trim().min(2).max(255),
    client_type: z.enum(["Corporate Client", "Affiliate Company"]).default("Corporate Client"),
    website: z.string().trim().max(255).optional().default(""),
    industry: z.string().trim().min(2).max(128).default("General"),
    company_size: z.string().trim().max(80).optional().default(""),
    phone: z.string().trim().max(80).optional().default(""),
    address: z.string().trim().max(500).optional().default(""),
    city: z.string().trim().max(120).optional().default(""),
    country: z.string().trim().max(120).optional().default(""),
    region: z.string().trim().min(2).max(128).default("GCC/MEA")
  })
});

app.get("/api/client-portal/intake/options", (req, res) => {
  res.json(apiSuccess(req, {
    clients: [],
    attachment_limits: clientRequirementAttachmentLimit,
    departments: ["People Operations", "Enterprise Sales", "Technology", "Finance Transformation", "Operations", "HR", "Customer Success"],
    locations: ["Dubai, UAE", "Abu Dhabi, UAE", "Doha, Qatar", "Riyadh, Saudi Arabia", "Jeddah, Saudi Arabia", "Remote - GCC/MEA"],
    priorities: ["Low", "Medium", "High", "Critical"],
    work_modes: ["Onsite", "Hybrid", "Remote"],
    employment_types: ["Permanent", "Contract", "Fixed-term", "Consulting"]
  }));
});

app.post("/api/client-portal/login", (req, res) => {
  const body = z.object({
    email: z.string().trim().email(),
    password: z.string().min(1).max(200)
  }).parse(req.body || {});
  const tenant = firstInstalledTenant();
  let portalUser = one(`SELECT * FROM client_portal_users WHERE tenant_id = ? AND lower(email) = lower(?) AND status = 'active' LIMIT 1`, tenant.id, body.email);
  let client = portalUser
    ? one("SELECT * FROM service_clients WHERE tenant_id = ? AND id = ? LIMIT 1", tenant.id, portalUser.service_client_id)
    : one(`SELECT * FROM service_clients WHERE tenant_id = ? AND lower(primary_contact_email) = lower(?) ORDER BY id DESC LIMIT 1`, tenant.id, body.email);
  if (!client) {
    verifyEmployeePassword(body.password, dummyPasswordCredential);
    return res.status(401).json(apiError(req, "CLIENT_PORTAL_INVALID_CREDENTIALS", "Invalid client email or password."));
  }
  if (!portalUser) portalUser = ensureClientPortalOwner(client);
  const credentialMatches = verifyEmployeePassword(body.password, {
    password_hash: portalUser.password_hash || client.portal_password_hash,
    password_salt: portalUser.password_salt || client.portal_password_salt,
    password_iterations: portalUser.password_iterations || client.portal_password_iterations
  });
  const usableCredentialStatuses = new Set(["active", "pending_verification"]);
  if (!credentialMatches || !usableCredentialStatuses.has(portalUser.credential_status) || !usableCredentialStatuses.has(client.portal_credential_status)) {
    return res.status(401).json(apiError(req, "CLIENT_PORTAL_INVALID_CREDENTIALS", "Invalid client email or password."));
  }
  if (client.status !== "Active") {
    const clientMetadata = parseJson(client.metadata_json, {});
    const isSuspended = String(client.status || "").toLowerCase() === "paused";
    return res.json(apiSuccess(req, {
      client: { ...client, metadata: clientMetadata },
      access: isSuspended ? "suspended" : "pending_approval",
      movement: {
        from: "Client Login",
        to: isSuspended ? "Client Account Suspended" : "DM Approval Queue",
        status: client.status,
        next_step: isSuspended
          ? "This client account is suspended by ACME Global Hub. Contact the ACME team before creating or reviewing requests."
          : "ACME Global Hub approval is required before client portal access opens."
      }
    }));
  }
  const portalSessionToken = createClientPortalToken(tenant.id, client.id, "portal_session", 12 * 60, portalUser.id);
  res.cookie(clientPortalSessionCookie, portalSessionToken, cookieOptions(12 * 60 * 60 * 1000));
  update(db, "client_portal_users", { last_login_at: nowIso(), updated_at: nowIso() }, "id = ?", [portalUser.id]);
  res.json(apiSuccess(req, {
    client,
    portal_user: publicClientPortalUser(portalUser),
    movement: {
      from: "Client Login",
      to: "Client Workspace",
      status: client.status,
      next_step: "Client portal access is active."
    }
  }));
});

app.post("/api/client-portal/dashboard", (req, res) => {
  const body = z.object({
    email: z.string().trim().email(),
    client_id: z.coerce.number().int().positive().optional()
  }).parse(req.body || {});
  const tenant = firstInstalledTenant();
  const portalIdentity = clientPortalIdentity(req);
  if (!portalIdentity) return res.status(401).json(apiError(req, "CLIENT_PORTAL_SESSION_REQUIRED", "Your client session has expired. Sign in again."));
  const client = one("SELECT * FROM service_clients WHERE tenant_id = ? AND id = ? LIMIT 1", tenant.id, portalIdentity.service_client_id);
  if (!client) {
    return res.status(404).json(apiError(req, "CLIENT_PORTAL_ACCOUNT_NOT_FOUND", "No client account was found for this email."));
  }
  if (client.status !== "Active") {
    const clientMetadata = parseJson(client.metadata_json, {});
    const isSuspended = String(client.status || "").toLowerCase() === "paused";
    return res.json(apiSuccess(req, {
      client: { ...client, metadata: clientMetadata },
      access: isSuspended ? "suspended" : "pending_approval",
      summary: {},
      requirements: [],
      submissions: [],
      interviews: [],
      offers: [],
      invoices: [],
      notifications: isSuspended ? [{
        title: "Client account suspended",
        body: "Your ACME Global Hub client dashboard is currently suspended. Existing records are preserved, but new actions are disabled until ACME reactivates the account.",
        severity: "Warning",
        created_at: client.updated_at
      }] : []
    }));
  }

  const requirements = all(`
    SELECT sr.*, r.req_code AS requisition_code, r.status AS internal_requisition_status, scon.contract_code
    FROM service_requirements sr
    LEFT JOIN requisitions r ON r.id = sr.requisition_id
    LEFT JOIN service_contracts scon ON scon.id = sr.service_contract_id
    WHERE sr.tenant_id = ? AND sr.service_client_id = ?
    ORDER BY sr.updated_at DESC, sr.id DESC
  `, tenant.id, client.id).map((row) => ({
    ...row,
    required_skills: parseJson(row.required_skills_json, []),
    fulfillment_strategy: parseJson(row.fulfillment_strategy_json, {}),
    risk_summary: parseJson(row.risk_summary_json, {})
  }));
  const contracts = all(`
    SELECT service_contracts.*,
      (
        SELECT sr.requirement_code
        FROM service_requirements sr
        WHERE sr.tenant_id = service_contracts.tenant_id
          AND sr.service_contract_id = service_contracts.id
        ORDER BY sr.updated_at DESC, sr.id DESC
        LIMIT 1
      ) AS requirement_code,
      (
        SELECT sr.title
        FROM service_requirements sr
        WHERE sr.tenant_id = service_contracts.tenant_id
          AND sr.service_contract_id = service_contracts.id
        ORDER BY sr.updated_at DESC, sr.id DESC
        LIMIT 1
      ) AS requirement_title
    FROM service_contracts
    WHERE tenant_id = ? AND service_client_id = ?
    ORDER BY updated_at DESC, id DESC
  `, tenant.id, client.id).map((row) => ({
    ...row,
    rate_card: parseJson(row.rate_card_json, {}),
    terms: parseJson(row.terms_json, {})
  }));
  const submissions = all(`
    SELECT scs.*,
      sr.requirement_code, sr.title AS requirement_title, sr.status AS requirement_status,
      sr.requisition_id, sr.service_client_id AS requirement_client_id,
      sr.department, sr.location, sr.headcount, sr.priority, sr.required_skills_json,
      sr.experience_level, sr.work_mode, sr.budget_min, sr.budget_max, sr.currency, sr.target_start_date,
      r.req_code AS requisition_code
    FROM service_client_submissions scs
    JOIN service_requirements sr ON sr.id = scs.service_requirement_id AND sr.tenant_id = scs.tenant_id
    LEFT JOIN requisitions r ON r.id = sr.requisition_id
    WHERE scs.tenant_id = ? AND scs.service_client_id = ?
    ORDER BY scs.updated_at DESC, scs.id DESC
  `, tenant.id, client.id).filter((submission) => {
    const policy = parseJson(submission.masking_policy_json, {});
    return submissionMatchesClient(one, submission) && (policy.source !== "requisition_workspace" || Boolean(policy.client_portal_packet));
  }).map((submission) => {
    const metadata = parseJson(submission.masking_policy_json, {});
    const candidates = all(`
      SELECT ssc.*,
        c.full_name AS candidate_name,
        a.stage AS application_stage,
        a.status AS application_status,
        a.score AS application_score
      FROM service_submission_candidates ssc
      JOIN candidates c ON c.id = ssc.candidate_id
      JOIN applications a ON a.id = ssc.application_id
      WHERE ssc.tenant_id = ? AND ssc.service_client_submission_id = ?
      ORDER BY ssc.suitability_score DESC, ssc.id
    `, tenant.id, submission.id).map((candidate) => ({
      id: candidate.id,
      application_id: candidate.application_id,
      candidate_id: candidate.candidate_id,
      candidate_name: candidate.candidate_name,
      suitability_score: Number(candidate.suitability_score || 0),
      status: candidate.status,
      masked_profile: parseJson(candidate.profile_snapshot_json, {}),
      recruiter_comments: candidate.recruiter_comments || "",
      submitted_at: candidate.submitted_at,
      decision_at: candidate.decision_at,
      application_stage: candidate.application_stage,
      application_status: candidate.application_status,
      application_score: Number(candidate.application_score || 0),
      resume: clientVisibleResume(tenant.id, candidate.candidate_id, metadata),
      ai_interview: clientSafeAiInterviewForApplication(tenant.id, candidate.application_id)
    }));
    return {
      ...submission,
      portal_packet: metadata.client_portal_packet || null,
      portal_token: metadata.client_portal_packet?.portal_token || null,
      required_skills: parseJson(submission.required_skills_json, []),
      candidates
    };
  });
  const interviews = all(`
    SELECT i.*, c.full_name AS candidate_name, sr.requirement_code, sr.title AS requirement_title, scs.submission_code
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN service_submission_candidates ssc ON ssc.application_id = a.id
    JOIN service_client_submissions scs ON scs.id = ssc.service_client_submission_id AND scs.tenant_id = ssc.tenant_id
    JOIN service_requirements sr ON sr.id = scs.service_requirement_id AND sr.tenant_id = scs.tenant_id
    WHERE scs.tenant_id = ? AND scs.service_client_id = ?
    ORDER BY i.scheduled_start DESC, i.id DESC
  `, tenant.id, client.id);
  const offers = all(`
    SELECT o.*, c.full_name AS candidate_name, sr.requirement_code, sr.title AS requirement_title
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN service_submission_candidates ssc ON ssc.application_id = a.id
    JOIN service_client_submissions scs ON scs.id = ssc.service_client_submission_id AND scs.tenant_id = ssc.tenant_id
    JOIN service_requirements sr ON sr.id = scs.service_requirement_id AND sr.tenant_id = scs.tenant_id
    WHERE scs.tenant_id = ? AND scs.service_client_id = ?
    ORDER BY o.created_at DESC, o.id DESC
  `, tenant.id, client.id);
  const invoices = all(`
    SELECT si.*, sp.placement_code, sr.requirement_code, sr.title AS requirement_title
    FROM service_invoices si
    JOIN service_placements sp ON sp.id = si.service_placement_id AND sp.tenant_id = si.tenant_id
    JOIN service_requirements sr ON sr.id = sp.service_requirement_id AND sr.tenant_id = sp.tenant_id
    WHERE si.tenant_id = ? AND sr.service_client_id = ?
    ORDER BY si.due_date DESC, si.id DESC
  `, tenant.id, client.id);
  const requirementEvents = all(`
    SELECT sre.id, sre.service_requirement_id, sre.created_at, sre.event_type, sre.new_status, sre.reason, sre.metadata_json,
      sr.requirement_code, sr.title, sr.status
    FROM service_requirement_events sre
    JOIN service_requirements sr ON sr.id = sre.service_requirement_id AND sr.tenant_id = sre.tenant_id
    WHERE sre.tenant_id = ? AND sr.service_client_id = ?
    ORDER BY sre.created_at DESC, sre.id DESC
    LIMIT 20
  `, tenant.id, client.id);
  const latestRequirementEvent = new Map();
  requirementEvents.forEach((event) => {
    if (!latestRequirementEvent.has(event.service_requirement_id)) {
      latestRequirementEvent.set(event.service_requirement_id, {
        ...event,
        metadata: parseJson(event.metadata_json, {})
      });
    }
  });
  const requirementReplyQueueItem = (row) => {
    const latestEvent = latestRequirementEvent.get(row.id) || {};
    const risk = row.risk_summary || {};
    const latestMetadata = latestEvent.metadata || {};
    const clarification = latestMetadata.clarification_email || risk.clarification_email || null;
    const salesReview = risk.sales_review || {};
    return {
      id: row.id,
      requirement_code: row.requirement_code,
      title: row.title,
      department: row.department,
      location: row.location,
      priority: row.priority,
      status: row.status,
      reason: latestEvent.reason || salesReview.reason || salesReview.notes || clarification?.note || row.notes || "ACME Global Hub needs your response before this requirement can continue.",
      requested_at: latestEvent.created_at || row.updated_at,
      event_type: latestEvent.event_type || "",
      event_id: latestEvent.id || null,
      subject: clarification?.subject || `${row.requirement_code} update`,
      last_client_reply: risk.client_reply || null
    };
  };
  const clarificationRequests = requirements
    .filter((row) => String(row.status || "").toLowerCase() === "clarification required")
    .map(requirementReplyQueueItem);
  const rejectedRequirements = requirements
    .filter((row) => {
      const status = String(row.status || "").toLowerCase();
      const eventType = String(latestRequirementEvent.get(row.id)?.event_type || "").toLowerCase();
      return ["on hold", "rejected", "declined"].includes(status) || eventType.includes("reject");
    })
    .map(requirementReplyQueueItem);
  const notifications = [
    ...contracts
      .filter((row) => ["Sent to Client", "Client Change Requested", "Client Accepted"].includes(row.status))
      .map((row) => ({
        service_client_id: client.id,
        created_at: row.updated_at,
        title: `${row.contract_code} ${row.status}`,
        body: row.status === "Sent to Client"
          ? "Commercial contract is waiting for your review."
          : row.status === "Client Accepted"
            ? "Commercial contract acceptance has been recorded."
            : "Contract changes were requested and ACME Global Hub has been notified.",
        type: "commercial_contract"
      })),
    ...requirementEvents
      .filter((row) => {
        const status = String(row.new_status || "").toLowerCase();
        const eventType = String(row.event_type || "").toLowerCase();
        return ["clarification required", "on hold", "rejected", "declined"].includes(status)
          || eventType.includes("clarification")
          || eventType.includes("reject");
      })
      .map((row) => ({
      service_client_id: client.id,
      created_at: row.created_at,
      title: `${row.requirement_code} moved to ${row.new_status}`,
      body: row.reason || row.title,
      type: row.event_type
      })),
    ...submissions.slice(0, 10).map((row) => ({
      service_client_id: client.id,
      created_at: row.updated_at,
      title: `${row.submission_code} ready for review`,
      body: `${row.candidates.length} candidate profile${row.candidates.length === 1 ? "" : "s"} received for ${row.requirement_code}.`,
      type: "client_submission"
    })),
    ...submissions.flatMap((row) => row.candidates
      .filter((candidate) => candidate.ai_interview && ["Completed", "Handoff Ready"].includes(candidate.ai_interview.status))
      .map((candidate) => ({
        service_client_id: client.id,
        created_at: candidate.ai_interview.completed_at || candidate.ai_interview.scorecard_submitted_at || row.updated_at,
        title: `${candidate.candidate_name} AI interview scorecard ready`,
        body: `${row.requirement_code} has an AI interview score of ${candidate.ai_interview.scorecard_overall ?? candidate.ai_interview.score} with human review still required.`,
        type: "ai_interview_scorecard"
      })))
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 20);
  const summary = {
    active_requisitions: requirements.filter((row) => !["Closed", "Cancelled", "Filled", "Fulfilled"].includes(row.status)).length,
    candidates_awaiting_review: submissions.reduce((count, row) => count + row.candidates.filter((candidate) => !candidate.decision_at).length, 0),
    interviews_scheduled: interviews.filter((row) => row.outcome === "Scheduled").length,
    offers_pending: offers.filter((row) => !["Accepted", "Declined", "Withdrawn"].includes(row.status)).length,
    pending_invoices: invoices.filter((row) => !["Paid", "Cancelled", "Written Off"].includes(row.status)).length,
    contracts_waiting_review: contracts.filter((row) => row.status === "Sent to Client").length,
    pending_actions: requirements.filter((row) => ["Submitted", "Sales Review", "DM Review", "Pending Approval"].includes(row.status)).length
      + clarificationRequests.length
      + rejectedRequirements.length
      + contracts.filter((row) => row.status === "Sent to Client").length
      + submissions.reduce((count, row) => count + row.candidates.filter((candidate) => !candidate.decision_at).length, 0)
  };
  res.json(apiSuccess(req, {
    client: { ...client, metadata: parseJson(client.metadata_json, {}) },
    portal_user: publicClientPortalUser(portalIdentity),
    portal_users: all("SELECT * FROM client_portal_users WHERE tenant_id = ? AND service_client_id = ? ORDER BY role = 'Owner' DESC, full_name", tenant.id, client.id).map(publicClientPortalUser),
    summary,
    requirements,
    contracts,
    submissions,
    interviews,
    offers,
    invoices,
    clarification_requests: clarificationRequests,
    rejected_requirements: rejectedRequirements,
    notifications
  }));
});

function publicClientPortalUser(row) {
  return row ? { id: row.id, service_client_id: row.service_client_id, full_name: row.full_name, email: row.email, role: row.role, status: row.status, credential_status: row.credential_status, last_login_at: row.last_login_at, created_at: row.created_at } : null;
}

function ensureClientPortalOwner(client) {
  let owner = one("SELECT * FROM client_portal_users WHERE tenant_id = ? AND service_client_id = ? AND role = 'Owner' ORDER BY id LIMIT 1", client.tenant_id, client.id);
  if (owner) return owner;
  const timestamp = nowIso();
  const ownerId = insert(db, "client_portal_users", {
    tenant_id: client.tenant_id, service_client_id: client.id,
    full_name: client.primary_contact_name || "Client account owner", email: client.primary_contact_email,
    role: "Owner", password_hash: client.portal_password_hash, password_salt: client.portal_password_salt,
    password_iterations: client.portal_password_iterations || 210000, password_updated_at: client.portal_password_updated_at,
    credential_status: client.portal_credential_status || "unset", status: "active", invited_by_user_id: null,
    last_login_at: null, created_at: timestamp, updated_at: timestamp
  });
  return one("SELECT * FROM client_portal_users WHERE id = ?", ownerId);
}

function createClientPortalToken(tenantIdValue, clientId, purpose, ttlMinutes, clientPortalUserId = null) {
  const token = crypto.randomBytes(32).toString("base64url");
  insert(db, "client_portal_tokens", {
    tenant_id: tenantIdValue,
    service_client_id: clientId,
    client_portal_user_id: clientPortalUserId,
    purpose,
    token_hash: sha256(token),
    expires_at: new Date(Date.now() + ttlMinutes * 60_000).toISOString(),
    used_at: null,
    created_at: nowIso()
  });
  return token;
}

function clientPortalIdentity(req) {
  const rawToken = parseCookies(req)[clientPortalSessionCookie];
  if (!rawToken) return null;
  return one(`SELECT cpu.* FROM client_portal_tokens cpt JOIN client_portal_users cpu ON cpu.id = cpt.client_portal_user_id
    WHERE cpt.purpose = 'portal_session' AND cpt.token_hash = ? AND cpt.used_at IS NULL AND cpt.expires_at > ? AND cpu.status = 'active' LIMIT 1`, sha256(rawToken), nowIso());
}

app.post("/api/client-portal/logout", (req, res) => {
  const rawToken = parseCookies(req)[clientPortalSessionCookie];
  if (rawToken) update(db, "client_portal_tokens", { used_at: nowIso() }, "purpose = 'portal_session' AND token_hash = ? AND used_at IS NULL", [sha256(rawToken)]);
  res.clearCookie(clientPortalSessionCookie, { path: "/" });
  res.json(apiSuccess(req, { signed_out: true }));
});

app.post("/api/client-portal/users/invite", async (req, res) => {
  const identity = clientPortalIdentity(req);
  if (!identity) return res.status(401).json(apiError(req, "CLIENT_PORTAL_SESSION_REQUIRED", "Sign in again before inviting a user."));
  if (identity.role !== "Owner") return res.status(403).json(apiError(req, "CLIENT_PORTAL_OWNER_REQUIRED", "Only the client account owner can invite users."));
  const body = z.object({ full_name: z.string().trim().min(2).max(160), email: z.string().trim().email(), role: z.enum(["Member", "Hiring Manager", "Finance"]).default("Member") }).parse(req.body || {});
  const existing = one("SELECT id FROM client_portal_users WHERE tenant_id = ? AND lower(email) = lower(?)", identity.tenant_id, body.email);
  if (existing) return res.status(409).json(apiError(req, "CLIENT_PORTAL_USER_EXISTS", "A client portal user already exists for this email."));
  const timestamp = nowIso();
  const userId = insert(db, "client_portal_users", { tenant_id: identity.tenant_id, service_client_id: identity.service_client_id, full_name: body.full_name, email: body.email, role: body.role, password_hash: null, password_salt: null, password_iterations: 210000, password_updated_at: null, credential_status: "invited", status: "active", invited_by_user_id: identity.id, last_login_at: null, created_at: timestamp, updated_at: timestamp });
  const invited = one("SELECT * FROM client_portal_users WHERE id = ?", userId);
  const client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", identity.service_client_id, identity.tenant_id);
  const inviteToken = createClientPortalToken(identity.tenant_id, identity.service_client_id, "client_user_invite", 24 * 60, userId);
  const delivery = await sendClientPortalUpdateEmail(req, { client: { ...client, primary_contact_email: body.email, primary_contact_name: body.full_name }, subject: `Join ${client.name} on ACME Global Hub`, lines: [`${identity.full_name} invited you to the ${client.name} client workspace as ${body.role}.`, `Set your password within 24 hours: ${allowedOrigins[0] || "http://127.0.0.1:5173"}/client-portal/reset-password?token=${inviteToken}`], operation: "client.portal.user_invited" });
  audit(req, "service_client", client.id, "client.portal_user_invited", null, { invited_user_id: userId, email: body.email, role: body.role });
  res.status(201).json(apiSuccess(req, { user: publicClientPortalUser(invited), email_delivery: delivery }));
});

app.post("/api/client-portal/forgot-password", async (req, res) => {
  const body = z.object({ email: z.string().trim().email() }).parse(req.body || {});
  const tenant = firstInstalledTenant();
  let portalUser = one("SELECT * FROM client_portal_users WHERE tenant_id = ? AND lower(email) = lower(?) AND status = 'active' LIMIT 1", tenant.id, body.email);
  let client = portalUser
    ? one("SELECT * FROM service_clients WHERE tenant_id = ? AND id = ?", tenant.id, portalUser.service_client_id)
    : one("SELECT * FROM service_clients WHERE tenant_id = ? AND lower(primary_contact_email) = lower(?) ORDER BY id DESC LIMIT 1", tenant.id, body.email);
  if (client) {
    if (!portalUser) portalUser = ensureClientPortalOwner(client);
    const token = createClientPortalToken(tenant.id, client.id, "password_reset", 30, portalUser.id);
    await sendClientPortalUpdateEmail(req, {
      client: { ...client, primary_contact_email: portalUser.email, primary_contact_name: portalUser.full_name },
      subject: "Reset your ACME Global Hub client password",
      lines: [`Open this link within 30 minutes: ${allowedOrigins[0] || "http://127.0.0.1:5173"}/client-portal/reset-password?token=${token}`],
      operation: "client.portal.password_reset_requested"
    });
    audit(req, "service_client", client.id, "client.password_reset_requested", null, { email: body.email });
  }
  res.json(apiSuccess(req, { message: "If the account exists, a password-reset link has been sent." }));
});

app.post("/api/client-portal/reset-password", (req, res) => {
  const body = z.object({ token: z.string().min(20), password: z.string().min(12).max(120) }).parse(req.body || {});
  const tenant = firstInstalledTenant();
  const record = one("SELECT * FROM client_portal_tokens WHERE tenant_id = ? AND purpose IN ('password_reset','client_user_invite') AND token_hash = ? AND used_at IS NULL AND expires_at > ?", tenant.id, sha256(body.token), nowIso());
  if (!record) return res.status(400).json(apiError(req, "CLIENT_RESET_TOKEN_INVALID", "This password-reset link is invalid or expired."));
  const credential = hashEmployeePassword(body.password);
  if (record.client_portal_user_id) {
    update(db, "client_portal_users", { password_hash: credential.hash, password_salt: credential.salt, password_iterations: credential.iterations, password_updated_at: nowIso(), credential_status: "active", updated_at: nowIso() }, "id = ? AND tenant_id = ?", [record.client_portal_user_id, tenant.id]);
    const portalUser = one("SELECT * FROM client_portal_users WHERE id = ?", record.client_portal_user_id);
    if (portalUser?.role === "Owner") update(db, "service_clients", { portal_password_hash: credential.hash, portal_password_salt: credential.salt, portal_password_iterations: credential.iterations, portal_password_updated_at: nowIso(), portal_credential_status: "active" }, "id = ? AND tenant_id = ?", [record.service_client_id, tenant.id]);
  } else {
    update(db, "service_clients", { portal_password_hash: credential.hash, portal_password_salt: credential.salt, portal_password_iterations: credential.iterations, portal_password_updated_at: nowIso(), portal_credential_status: "active" }, "id = ? AND tenant_id = ?", [record.service_client_id, tenant.id]);
  }
  update(db, "client_portal_tokens", { used_at: nowIso() }, "id = ?", [record.id]);
  audit(req, "service_client", record.service_client_id, "client.password_reset_completed", null, { completed_at: nowIso() });
  res.json(apiSuccess(req, { message: "Password updated. You can now sign in." }));
});

app.post("/api/client-portal/verify-email", (req, res) => {
  const body = z.object({ token: z.string().min(20) }).parse(req.body || {});
  const tenant = firstInstalledTenant();
  const record = one("SELECT * FROM client_portal_tokens WHERE tenant_id = ? AND purpose = 'email_verification' AND token_hash = ? AND used_at IS NULL AND expires_at > ?", tenant.id, sha256(body.token), nowIso());
  if (!record) return res.status(400).json(apiError(req, "CLIENT_VERIFY_TOKEN_INVALID", "This email-verification link is invalid or expired."));
  update(db, "service_clients", { portal_credential_status: "active", updated_at: nowIso() }, "id = ? AND tenant_id = ?", [record.service_client_id, tenant.id]);
  if (record.client_portal_user_id) update(db, "client_portal_users", { credential_status: "active", updated_at: nowIso() }, "id = ? AND tenant_id = ?", [record.client_portal_user_id, tenant.id]);
  update(db, "client_portal_tokens", { used_at: nowIso() }, "id = ?", [record.id]);
  audit(req, "service_client", record.service_client_id, "client.email_verified", null, { verified_at: nowIso() });
  res.json(apiSuccess(req, { message: "Email verified. Your registration remains in the ACME approval queue." }));
});

app.post("/api/client-portal/requirements/:id/reply", async (req, res) => {
  const body = z.object({
    email: z.string().trim().email(),
    client_id: z.coerce.number().int().positive().optional(),
    reply: z.string().trim().min(2).max(5000),
    reply_type: z.enum(["clarification", "rejection", "general"]).optional().default("general")
  }).parse(req.body || {});
  const tenant = firstInstalledTenant();
  const portalIdentity = clientPortalIdentity(req);
  if (!portalIdentity) return res.status(401).json(apiError(req, "CLIENT_PORTAL_SESSION_REQUIRED", "Sign in again before replying to a requirement."));
  const requirement = one(`
    SELECT sr.*, sc.name AS service_client_name, sc.primary_contact_name, sc.primary_contact_email, sc.status AS client_status
    FROM service_requirements sr
    JOIN service_clients sc ON sc.id = sr.service_client_id AND sc.tenant_id = sr.tenant_id
    WHERE sr.tenant_id = ? AND sr.id = ? AND sc.id = ?
    LIMIT 1
  `, tenant.id, req.params.id, portalIdentity.service_client_id);
  if (!requirement) {
    return res.status(404).json(apiError(req, "CLIENT_REQUIREMENT_NOT_FOUND", "This requirement was not found for the signed-in client."));
  }
  if (requirement.client_status !== "Active") {
    return res.status(403).json(apiError(req, "CLIENT_PORTAL_INACTIVE", "Client portal access is not active for this account yet."));
  }

  const timestamp = nowIso();
  const previousRisk = parseJson(requirement.risk_summary_json, {});
  const nextStatus = body.reply_type === "rejection"
    ? "Client Rejection Response"
    : "Clarification Response";
  const replyRecord = {
    reply: body.reply,
    reply_type: body.reply_type,
    replied_by_email: portalIdentity.email,
    replied_at: timestamp,
    previous_status: requirement.status
  };

  db.exec("BEGIN");
  try {
    update(db, "service_requirements", {
      status: nextStatus,
      risk_summary_json: json({
        ...previousRisk,
        client_reply: replyRecord,
        client_reply_history: [...(Array.isArray(previousRisk.client_reply_history) ? previousRisk.client_reply_history : []), replyRecord]
      }),
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [requirement.id, tenant.id]);

    const eventId = insert(db, "service_requirement_events", {
      tenant_id: tenant.id,
      service_requirement_id: requirement.id,
      previous_status: requirement.status,
      new_status: nextStatus,
      event_type: body.reply_type === "rejection" ? "client_rejection_reply" : "client_clarification_reply",
      reason: body.reply,
      actor_user_id: null,
      correlation_id: req.correlationId,
      metadata_json: json(replyRecord),
      created_at: timestamp
    });

    insert(db, "notifications", {
      tenant_id: tenant.id,
      user_id: null,
      title: `${requirement.requirement_code} client replied`,
      body: `${requirement.service_client_name} replied from the client dashboard: ${body.reply.slice(0, 220)}${body.reply.length > 220 ? "..." : ""}`,
      severity: "High",
      entity_type: "service_requirement",
      entity_id: requirement.id,
      route: `/app/client-requirements/${requirement.id}`,
      metadata_json: json({
        requirement_id: requirement.id,
        event_id: eventId,
        reply_type: body.reply_type,
        reply: body.reply,
        previous_status: requirement.status,
        status: nextStatus,
        moved_to: "Client Requirements / Clarification Response queue"
      }),
      read_at: null,
      created_at: timestamp
    });

    enqueue("service_requirement", requirement.id, "service.client_portal.requirement_reply", {
      requirement_id: requirement.id,
      requirement_code: requirement.requirement_code,
      client_id: requirement.service_client_id,
      client_name: requirement.service_client_name,
      reply_type: body.reply_type,
      previous_status: requirement.status,
      status: nextStatus,
      reply: body.reply,
      replied_at: timestamp
    });

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  const updatedRequirement = one("SELECT * FROM service_requirements WHERE id = ? AND tenant_id = ?", requirement.id, tenant.id);
  const emailDelivery = await sendClientPortalUpdateEmail(req, {
    client: {
      ...requirement,
      name: requirement.service_client_name
    },
    subject: `${requirement.requirement_code} reply received by ACME Global Hub`,
    lines: [
      `Your reply for ${requirement.requirement_code} - ${requirement.title || "Requirement"} has been received.`,
      `Current status: ${nextStatus}.`,
      "ACME Global Hub will review your response and continue the workflow from the RMM side."
    ],
    operation: "client.portal.requirement.reply_confirmation"
  });

  res.json(apiSuccess(req, {
    requirement: {
      ...updatedRequirement,
      required_skills: parseJson(updatedRequirement.required_skills_json, []),
      fulfillment_strategy: parseJson(updatedRequirement.fulfillment_strategy_json, {}),
      risk_summary: parseJson(updatedRequirement.risk_summary_json, {})
    },
    movement: {
      from: requirement.status,
      to: nextStatus,
      status: nextStatus,
      next_step: "The reply is now visible to ACME Global Hub for follow-up."
    },
    email_delivery: emailDelivery
  }));
});

app.post("/api/client-portal/contracts/:id/decision", async (req, res) => {
  const body = z.object({
    email: z.string().trim().email(),
    client_id: z.preprocess(
      (value) => value === null || value === "" ? undefined : value,
      z.coerce.number().int().positive().optional()
    ),
    decision: z.enum(["Accept", "Request Changes"]),
    comments: z.string().trim().max(5000).optional().default("")
  }).parse(req.body || {});
  const tenant = firstInstalledTenant();
  const portalIdentity = clientPortalIdentity(req);
  if (!portalIdentity) return res.status(401).json(apiError(req, "CLIENT_PORTAL_SESSION_REQUIRED", "Sign in again before responding to a contract."));
  const contract = one(`
    SELECT scon.*, sc.name AS client_name, sc.primary_contact_name, sc.primary_contact_email, sc.status AS client_status
    FROM service_contracts scon
    JOIN service_clients sc ON sc.id = scon.service_client_id
    WHERE scon.tenant_id = ?
      AND scon.id = ?
      AND sc.id = ?
    LIMIT 1
  `, tenant.id, req.params.id, portalIdentity.service_client_id);
  if (!contract) {
    return res.status(404).json(apiError(req, "CLIENT_CONTRACT_NOT_FOUND", "Contract was not found for this client account."));
  }
  if (contract.client_status !== "Active") {
    return res.status(403).json(apiError(req, "CLIENT_PORTAL_INACTIVE", "Client portal access is not active for this account yet."));
  }
  if (contract.status !== "Sent to Client") {
    return res.status(409).json(apiError(req, "CONTRACT_DECISION_RECORDED", "This contract response has already been recorded."));
  }

  const timestamp = nowIso();
  const previousTerms = parseJson(contract.terms_json, {});
  const nextStatus = body.decision === "Accept" ? "Client Accepted" : "Client Change Requested";
  const acceptance = {
    status: body.decision === "Accept" ? "Accepted" : "Changes Requested",
    decision: body.decision,
    comments: body.comments,
    decided_by_email: portalIdentity.email,
    decided_at: timestamp
  };

  db.exec("BEGIN");
  try {
    update(db, "service_contracts", {
      status: nextStatus,
      terms_json: json({
        ...previousTerms,
        client_acceptance: acceptance
      }),
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [contract.id, tenant.id]);
    insert(db, "audit_logs", {
      tenant_id: tenant.id,
      entity: "service_contract",
      entity_id: contract.id,
      action: body.decision === "Accept" ? "client_accepted" : "client_requested_changes",
      actor_user_id: null,
      before_json: json({ status: contract.status, terms: previousTerms }),
      after_json: json({ status: nextStatus, client_acceptance: acceptance }),
      ip_address: req.ip,
      created_at: timestamp
    });
    insert(db, "notifications", {
      tenant_id: tenant.id,
      user_id: null,
      title: `${contract.contract_code} ${nextStatus}`,
      body: body.decision === "Accept"
        ? `${contract.client_name} accepted the commercial contract. Commercial readiness can now be confirmed.`
        : `${contract.client_name} requested contract changes: ${body.comments || "No comments provided."}`,
      severity: body.decision === "Accept" ? "Info" : "Warning",
      entity_type: "service_contract",
      entity_id: contract.id,
      route: `/app/client-accounts/${contract.service_client_id}`,
      read_at: null,
      created_at: timestamp
    });
    enqueue("service_contract", contract.id, body.decision === "Accept" ? "service.contract.client_accepted" : "service.contract.client_requested_changes", {
      contract_id: contract.id,
      contract_code: contract.contract_code,
      client_id: contract.service_client_id,
      client_name: contract.client_name,
      acceptance
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  const emailDelivery = await sendClientPortalUpdateEmail(req, {
    client: {
      ...contract,
      name: contract.client_name
    },
    subject: `${contract.contract_code} ${nextStatus}`,
    lines: [
      `Your response for ${contract.contract_code} has been recorded.`,
      `Decision: ${body.decision}.`,
      body.comments ? `Comments: ${body.comments}` : "",
      "ACME Global Hub has been notified."
    ],
    operation: "client.portal.contract.decision_confirmation"
  });
  const updated = one("SELECT * FROM service_contracts WHERE id = ? AND tenant_id = ?", contract.id, tenant.id);
  res.json(apiSuccess(req, {
    contract: {
      ...updated,
      rate_card: parseJson(updated.rate_card_json, {}),
      terms: parseJson(updated.terms_json, {})
    },
    email_delivery: emailDelivery,
    movement: {
      decision: body.decision,
      to_stage: body.decision === "Accept" ? "Commercial readiness" : "Contract change review",
      application_status: nextStatus,
      next_step: body.decision === "Accept"
        ? "ACME Global Hub can now mark Commercial ready and continue the requirement workflow."
        : "ACME Global Hub must revise and resend the commercial contract."
    }
  }));
});

app.post("/api/client-portal/accounts", async (req, res) => {
  const body = clientPortalAccountSchema.parse(req.body || {});
  const tenant = firstInstalledTenant();
  const timestamp = nowIso();
  const existing = one(`
    SELECT *
    FROM service_clients
    WHERE tenant_id = ? AND lower(primary_contact_email) = lower(?)
    ORDER BY id DESC
    LIMIT 1
  `, tenant.id, body.contact.email);

  if (existing) {
    return res.status(409).json(apiError(req, "CLIENT_PORTAL_ACCOUNT_EXISTS", "A client account already exists for this email. Use Login to open the existing workspace."));
  }

  db.exec("BEGIN");
  try {
    const clientCredential = hashEmployeePassword(body.contact.password);
    const clientId = insert(db, "service_clients", {
      tenant_id: tenant.id,
      client_code: nextPortalServiceCode(tenant.id, "service_clients", "client_code", "SVC-CLI"),
      name: body.company.name,
      industry: body.company.industry,
      region: clientRegionFromCountry(body.company.country, body.company.region),
      client_type: body.company.client_type,
      primary_contact_name: body.contact.full_name,
      primary_contact_email: body.contact.email,
      primary_contact_phone: body.company.phone,
      portal_password_hash: clientCredential.hash,
      portal_password_salt: clientCredential.salt,
      portal_password_iterations: clientCredential.iterations,
      portal_password_updated_at: timestamp,
      portal_credential_status: "active",
      status: "Pending Approval",
      notes: [
        "Created from public client account registration page.",
        body.company.website ? `Website: ${body.company.website}` : null,
        body.company.company_size ? `Company size: ${body.company.company_size}` : null,
        body.company.address ? `Address: ${body.company.address}` : null
      ].filter(Boolean).join("\n"),
      metadata_json: json({
        source: "client_account_registration_page",
        portal_access_status: "Pending ACME Global Hub approval",
        registered_contact_role: body.contact.role,
        company_website: body.company.website,
        company_size: body.company.company_size,
        city: body.company.city,
        country: body.company.country
      }),
      created_by: null,
      created_at: timestamp,
      updated_at: timestamp
    });

    insert(db, "client_portal_users", {
      tenant_id: tenant.id,
      service_client_id: clientId,
      full_name: body.contact.full_name,
      email: body.contact.email,
      role: "Owner",
      password_hash: clientCredential.hash,
      password_salt: clientCredential.salt,
      password_iterations: clientCredential.iterations,
      password_updated_at: timestamp,
      credential_status: "active",
      status: "active",
      invited_by_user_id: null,
      last_login_at: null,
      created_at: timestamp,
      updated_at: timestamp
    });

    insert(db, "audit_logs", {
      tenant_id: tenant.id,
      entity: "service_client",
      entity_id: clientId,
      action: "client_account_registered",
      actor_user_id: null,
      before_json: null,
      after_json: json({ client_id: clientId, company_name: body.company.name, status: "Pending Approval", contact_email: body.contact.email }),
      ip_address: req.ip,
      created_at: timestamp
    });

    enqueue("service_client", clientId, "service.client.account_registered", {
      client_id: clientId,
      client_name: body.company.name,
      contact_email: body.contact.email,
      contact_name: body.contact.full_name,
      next_step: "Approve the client account, validate commercial prerequisites, then allow requisition intake."
    });

    notifyStaffRoles(tenant.id, ["Admin", "Divisional Manager"], {
      title: `${body.company.name} registered as a new client`,
      body: `${body.contact.full_name} submitted a client account registration. DM approval is required before portal login is enabled.`,
      severity: "High",
      entity_type: "service_client",
      entity_id: clientId,
      route: "/app/dm-approvals",
      created_at: timestamp
    });

    db.exec("COMMIT");
    const client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", clientId, tenant.id);
    const emailDelivery = await sendClientRegistrationPendingEmail(req, { client });
    res.status(201).json(apiSuccess(req, {
      client,
      email_delivery: emailDelivery,
      movement: {
        from: "Public Client Registration Page",
        to: "Client Onboarding",
        status: "Pending Approval",
        next_step: "ACME Global Hub reviews the account, then the client can create requisitions from the client workspace."
      }
    }));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.post(["/api/client-portal/requirements", "/api/client-portal/register"], receiveClientRequirementFiles, async (req, res) => {
  const isRegistration = req.path.endsWith("/register");
  let payload = req.body || {};
  if (req.is("multipart/form-data")) {
    try {
      payload = JSON.parse(req.body.payload);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid payload");
    } catch {
      return res.status(400).json(apiError(req, "REQUIREMENT_PAYLOAD_INVALID", "The requirement details could not be read."));
    }
    payload.attachments = req.files.map((file) => ({
      name: file.originalname, type: requirementDocumentType(file.originalname, file.buffer) || "application/octet-stream", data_base64: file.buffer.toString("base64")
    }));
  }
  const body = clientPortalRequirementSchema.parse(payload);
  const isDraft = !isRegistration && body.submission_mode === "draft";
  const portalIdentity = isRegistration ? null : clientPortalIdentity(req);
  if (!isRegistration && !portalIdentity) return res.status(401).json(apiError(req, "CLIENT_PORTAL_SESSION_REQUIRED", "Sign in again before creating a requirement."));
  const tenant = isRegistration ? firstInstalledTenant() : { id: portalIdentity.tenant_id };
  const timestamp = nowIso();
  const targetStart = body.target_start_date || new Date(Date.now() + body.sla_days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  db.exec("BEGIN");
  try {
    if (isRegistration) {
      const clientId = insert(db, "service_clients", {
        tenant_id: tenant.id,
        client_code: nextPortalServiceCode(tenant.id, "service_clients", "client_code", "SVC-CLI"),
        name: body.client.name || "Client portal prospect",
        industry: body.client.industry || "General",
        region: clientRegionFromCountry(body.client.country || "", body.client.region),
        client_type: body.client.client_type || "Corporate Client",
        primary_contact_name: body.client.primary_contact_name || "Client request owner",
        primary_contact_email: body.client.primary_contact_email || "client.request@example.com",
        primary_contact_phone: body.client.primary_contact_phone || "",
        status: "Pending Approval",
        notes: [body.notes, "Created from public client registration page. No client requisition is created until the client submits a requirement after approval."].filter(Boolean).join("\n"),
        metadata_json: json({
          source: "client_registration_page",
          onboarding_status: "Registration submitted",
          portal_access_status: "Pending ACME Global Hub approval",
          registration_snapshot: {
            title: body.title,
            department: body.department,
            experience: body.experience,
            location: body.location,
            headcount: body.headcount ?? 1,
            priority: body.priority,
            required_skills: body.required_skills,
            target_start_date: targetStart,
            notes: body.notes
          }
        }),
        created_by: null,
        created_at: timestamp,
        updated_at: timestamp
      });
      const client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", clientId, tenant.id);

      insert(db, "audit_logs", {
        tenant_id: tenant.id,
        entity: "service_client",
        entity_id: clientId,
        action: "client_registration_submitted",
        actor_user_id: null,
        before_json: null,
        after_json: json({ client_id: clientId, company_name: client.name, status: "Pending Approval", contact_email: client.primary_contact_email }),
        ip_address: req.ip,
        created_at: timestamp
      });

      notifyStaffRoles(tenant.id, ["Admin", "Divisional Manager"], {
        title: `${client.name} registration waiting for approval`,
        body: `${client.name} registered from the client portal. Approving this activates the client account only; requisitions appear only after the client submits a requirement.`,
        severity: "Info",
        entity_type: "service_client",
        entity_id: clientId,
        route: "/app/dm-approvals",
        created_at: timestamp
      });

      enqueue("service_client", clientId, "service.client.registration_submitted", {
        client_id: clientId,
        client_name: client.name,
        contact_email: client.primary_contact_email,
        next_step: "Approve the client registration. Requisition intake remains empty until the client creates a requirement."
      });

      db.exec("COMMIT");
      const emailDelivery = await sendClientRegistrationPendingEmail(req, { client });
      return res.status(201).json(apiSuccess(req, {
        client,
        email_delivery: emailDelivery,
        requirement: null,
        requisition: null,
        movement: {
          from: "Public Client Registration Page",
          to: "Client Registration Approvals",
          status: "Pending Approval",
          next_step: "ACME Global Hub reviews the account. After approval, the client can log in and create requisitions from the client dashboard."
        }
      }));
    }

    let client = !isRegistration
      ? one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", portalIdentity.service_client_id, tenant.id)
      : null;

    if (!isRegistration && !client) {
      db.exec("ROLLBACK");
      return res.status(404).json(apiError(req, "CLIENT_PORTAL_CLIENT_NOT_FOUND", "Selected client account was not found."));
    }

    if (!isRegistration && client.status !== "Active") {
      db.exec("ROLLBACK");
      return res.status(403).json(apiError(req, "CLIENT_PORTAL_ACCOUNT_INACTIVE", "An active client account is required to create a requirement."));
    }

    if (!client) {
      const clientId = insert(db, "service_clients", {
        tenant_id: tenant.id,
        client_code: nextPortalServiceCode(tenant.id, "service_clients", "client_code", "SVC-CLI"),
        name: body.client.name || "Client portal prospect",
        industry: body.client.industry || "General",
        region: clientRegionFromCountry(body.client.country || "", body.client.region),
        client_type: body.client.client_type || "Corporate Client",
        primary_contact_name: body.client.primary_contact_name || "Client request owner",
        primary_contact_email: body.client.primary_contact_email || "client.request@example.com",
        primary_contact_phone: body.client.primary_contact_phone || "",
        status: isRegistration ? "Pending Approval" : "Prospect",
        notes: [body.notes, isRegistration ? "Created from public client registration page." : "Created from client portal intake."].filter(Boolean).join("\n"),
        metadata_json: json({
          source: isRegistration ? "client_registration_page" : "client_portal_intake",
          onboarding_status: isRegistration ? "Registration submitted" : "Client submitted request",
          portal_access_status: isRegistration ? "Pending ACME Global Hub approval" : "Demand intake submitted"
        }),
        created_by: null,
        created_at: timestamp,
        updated_at: timestamp
      });
      client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", clientId, tenant.id);
    }

    const requirementCode = nextPortalServiceCode(tenant.id, "service_requirements", "requirement_code", "SVC-REQ");
    const contractId = insert(db, "service_contracts", {
      tenant_id: tenant.id,
      service_client_id: client.id,
      contract_code: nextPortalServiceCode(tenant.id, "service_contracts", "contract_code", "SVC-CON"),
      fee_model: client.client_type === "Affiliate Company" ? "internal_chargeback" : "contingency",
      fee_percentage: client.client_type === "Affiliate Company" ? 0 : 10,
      currency: body.currency.toUpperCase(),
      replacement_days: 60,
      payment_terms_days: 30,
      start_date: timestamp.slice(0, 10),
      end_date: null,
      status: "Draft",
      rate_card_json: json({
        source: isRegistration ? "client_registration_page" : "client_portal_intake",
        pending_commercial_validation: true,
        requirement_specific: true,
        linked_requirement_code: requirementCode
      }),
      terms_json: json({
        approval_required: true,
        invoice_trigger: "placement_joined",
        billing_contact_ready: false,
        sla_ready: false,
        requirement_specific: true,
        linked_requirement_code: requirementCode
      }),
      created_by: null,
      created_at: timestamp,
      updated_at: timestamp
    });
    const contract = one("SELECT * FROM service_contracts WHERE id = ? AND tenant_id = ?", contractId, tenant.id);
    const requirementId = insert(db, "service_requirements", {
      tenant_id: tenant.id,
      service_client_id: client.id,
      service_contract_id: contract.id,
      requisition_id: null,
      requirement_code: requirementCode,
      title: body.title || "Untitled draft",
      department: body.department || "Not specified",
      location: body.location || "Not specified",
      headcount: body.headcount ?? 1,
      priority: body.priority,
      status: isRegistration ? "Pending Client Registration Approval" : isDraft ? "Draft" : "Submitted",
      required_skills_json: json(body.required_skills),
      experience_level: body.grade || "G7",
      work_mode: body.work_mode,
      budget_min: body.budget_min,
      budget_max: body.budget_max,
      currency: body.currency.toUpperCase(),
      target_start_date: targetStart,
      fulfillment_strategy_json: json({
        source: isRegistration ? "client_registration_page" : "client_portal_intake",
        internal_requisition_id: null,
        internal_requisition_code: null,
        pending_internal_requisition: true,
        internal_requisition_gate: "Create after DM approval and route to Sales",
        band: body.band,
        ...(body.experience ? { experience: body.experience } : {}),
        employment_type: body.employment_type,
        sla_days: body.sla_days,
        nice_to_have: body.nice_to_have,
        next_rmm_stage: isRegistration ? "Client Registration Approval" : "Divisional Manager Review"
      }),
      risk_summary_json: json({
        client_submitted_at: timestamp,
        jd_summary: body.jd_summary,
        notes: body.notes,
        intake_channel: isRegistration ? "client_registration" : "client_portal"
      }),
      created_by: null,
      created_at: timestamp,
      updated_at: timestamp
    });

    const storedAttachments = [];
    for (const attachment of body.attachments) {
      const buffer = Buffer.from(attachment.data_base64, "base64");
      const stored = await documentStorage.putBuffer({ buffer, tenantId: tenant.id, category: "RequirementSupportingDocument", fileName: attachment.name, contentType: attachment.type });
      const documentId = insert(db, "document_metadata", {
        tenant_id: tenant.id,
        candidate_id: null,
        entity_type: "ServiceRequirement",
        entity_id: requirementId,
        category: "Supporting Document",
        file_name: attachment.name,
        file_type: attachment.type,
        storage_provider: stored.provider,
        storage_path: stored.storagePath,
        checksum: stored.checksum,
        uploaded_by_user_id: null,
        uploaded_by_candidate_id: null,
        retention_policy: "tenant_default",
        created_at: timestamp
      });
      storedAttachments.push({ id: documentId, name: attachment.name, type: attachment.type });
    }

    update(db, "service_contracts", {
      terms_json: json({
        approval_required: true,
        invoice_trigger: "placement_joined",
        billing_contact_ready: false,
        sla_ready: false,
        requirement_specific: true,
        linked_service_requirement_id: requirementId,
        linked_requirement_code: requirementCode
      }),
      updated_at: timestamp
    }, "id = ?", [contract.id]);

    insert(db, "service_requirement_events", {
      tenant_id: tenant.id,
      service_requirement_id: requirementId,
      previous_status: null,
      new_status: isRegistration ? "Pending Client Registration Approval" : isDraft ? "Draft" : "Submitted",
      event_type: isRegistration ? "client_registration_submitted" : isDraft ? "client_portal_requirement_draft_saved" : "client_portal_requirement_submitted",
      reason: isRegistration ? "Client registered and submitted an initial demand." : isDraft ? "Client saved the requirement as a draft." : "Client created a demand from the client portal.",
      actor_user_id: null,
      correlation_id: req.correlationId,
      metadata_json: json({
        source: isRegistration ? "client_registration" : "client_portal",
        client_id: client.id,
        contract_id: contract?.id || null,
        requisition_id: null,
        requisition_code: null,
        pending_internal_requisition: true
      }),
      created_at: timestamp
    });

    insert(db, "audit_logs", {
      tenant_id: tenant.id,
      entity: "service_requirement",
      entity_id: requirementId,
      action: isRegistration ? "client_registration_submitted" : isDraft ? "client_portal_requirement_draft_saved" : "client_portal_requirement_submitted",
      actor_user_id: null,
      before_json: null,
      after_json: json({
        requirement_code: requirementCode,
        title: body.title,
        status: isRegistration ? "Pending Client Registration Approval" : isDraft ? "Draft" : "Submitted",
        service_client_id: client.id,
        requisition_id: null,
        requisition_code: null,
        pending_internal_requisition: true
      }),
      ip_address: req.ip,
      created_at: timestamp
    });

    if (!isDraft) notifyStaffRoles(tenant.id, ["Admin", "Divisional Manager"], {
      title: isRegistration ? `${client.name} registration waiting for approval` : `${requirementCode} submitted by client`,
      body: isRegistration
        ? `${client.name} registered and submitted ${body.title}. It is waiting in Client Registration Approvals before any client account or Sales queue activation.`
        : `${client.name} submitted ${body.title}. It is now visible in DM Approvals and Client Requirements for review.`,
      severity: isRegistration ? "Info" : "High",
      entity_type: isRegistration ? "service_client" : "service_requirement",
      entity_id: isRegistration ? client.id : requirementId,
      route: "/app/dm-approvals",
      created_at: timestamp
    });

    if (!isDraft) enqueue("service_requirement", requirementId, isRegistration ? "service.client.registration_submitted" : "service.client_portal.requirement_submitted", {
      requirement_id: requirementId,
      requirement_code: requirementCode,
      requisition_id: null,
      requisition_code: null,
      pending_internal_requisition: true,
      client_id: client.id,
      client_name: client.name,
      title: body.title,
      next_step: isRegistration ? "Approve the client registration, validate commercial setup, then activate portal access." : "Divisional Manager review before Sales and recruiter assignment",
      contact_email: client.primary_contact_email
    });

    db.exec("COMMIT");
    const requirement = one(`
      SELECT sr.*, sc.name AS service_client_name, sc.client_type AS service_client_type, scon.contract_code, r.req_code AS requisition_code
      FROM service_requirements sr
      JOIN service_clients sc ON sc.id = sr.service_client_id
      LEFT JOIN service_contracts scon ON scon.id = sr.service_contract_id
      LEFT JOIN requisitions r ON r.id = sr.requisition_id
      WHERE sr.id = ? AND sr.tenant_id = ?
    `, requirementId, tenant.id);
    const emailDelivery = isDraft
      ? { sent: false, skipped: true, reason: "draft_not_submitted" }
      : isRegistration
      ? await sendClientRegistrationPendingEmail(req, { client, requirement })
      : await sendClientPortalUpdateEmail(req, {
        client,
        subject: `${requirement.requirement_code} received by ACME Global Hub`,
        lines: [
          `Your requisition ${requirement.requirement_code} - ${requirement.title} has been received.`,
          `Current status: ${requirement.status}.`,
          "It is now visible in your client dashboard and has been routed to the RMM team."
        ],
        htmlLines: [
          `Your requisition ${requirement.requirement_code} - ${requirement.title} has been received.`,
          `Current status: ${requirement.status}.`,
          "It is now visible in your client dashboard and has been routed to the RMM team."
        ],
        operation: "client.portal.requirement.created"
      });
    res.status(201).json(apiSuccess(req, {
      client,
      email_delivery: emailDelivery,
      requirement: {
        ...requirement,
        required_skills: parseJson(requirement.required_skills_json, []),
        fulfillment_strategy: parseJson(requirement.fulfillment_strategy_json, {}),
        risk_summary: parseJson(requirement.risk_summary_json, {}),
        attachments: storedAttachments,
        approval_timeline: [
          { label: isDraft ? "Draft saved" : "Submitted by client", status: "Complete", at: timestamp },
          { label: "Divisional Manager review", status: isDraft ? "Not started" : "Pending" },
          { label: "Sales review and assignment", status: "Waiting" }
        ]
      },
      requisition: null,
      movement: {
        from: isRegistration ? "Client Registration Page" : "Client Portal",
        to: isRegistration ? "Client Registration Approvals" : "DM Approvals and RMM Client Requirements",
        status: isRegistration ? "Pending Client Registration Approval" : isDraft ? "Draft" : "Submitted",
        next_step: isRegistration
          ? "ACME Global Hub can approve the client account, validate commercial terms, and then share the client portal demand link."
          : isDraft ? "Continue editing this draft from the client workspace before submitting it for approval." : "DM can approve this demand from Approvals while the same record remains available in Client Requirements."
      }
    }));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.get("/api/client-portal/submissions/:id", (req, res) => {
  const portal = clientPortalSubmission(req, res);
  if (!portal) return;
  res.json(apiSuccess(req, {
    packet: portal.packet,
    submission: {
      id: portal.submission.id,
      submission_code: portal.submission.submission_code,
      title: portal.submission.title,
      status: portal.submission.status,
      service_client_name: portal.submission.service_client_name,
      primary_contact_name: portal.submission.primary_contact_name,
      primary_contact_email: portal.submission.primary_contact_email,
      requirement_code: portal.submission.requirement_code,
      requirement_title: portal.submission.requirement_title,
      requisition_code: portal.submission.requisition_code,
      department: portal.submission.department,
      headcount: portal.submission.headcount,
      priority: portal.submission.priority,
      requirement_status: portal.submission.requirement_status,
      location: portal.submission.location,
      required_skills: parseJson(portal.submission.required_skills_json, []),
      experience_level: portal.submission.experience_level,
      work_mode: portal.submission.work_mode,
      budget_min: portal.submission.budget_min,
      budget_max: portal.submission.budget_max,
      currency: portal.submission.currency,
      target_start_date: portal.submission.target_start_date,
      risk_summary: parseJson(portal.submission.risk_summary_json, {}),
      recruiter_comments: portal.submission.recruiter_comments || "",
      submitted_at: portal.submission.submitted_at
    },
    candidates: portal.candidates
  }));
});

app.get("/api/client-portal/demo/latest", (_req, res) => {
  if (process.env.NODE_ENV !== "test" || process.env.RMM_ENABLE_DEMO_HELPERS !== "true") {
    return res.status(404).json(apiError(_req, "NOT_FOUND", "Resource not found."));
  }
  const row = one(`
    SELECT scs.id, scs.submission_code, scs.title, scs.masking_policy_json,
      sc.name AS service_client_name
    FROM service_client_submissions scs
    JOIN service_clients sc ON sc.id = scs.service_client_id
    WHERE scs.masking_policy_json LIKE '%client_portal_packet%'
    ORDER BY scs.updated_at DESC, scs.id DESC
    LIMIT 1
  `);
  if (!row) {
    return res.status(404).json(apiError(_req, "CLIENT_PORTAL_DEMO_PACKET_NOT_FOUND", "No submitted client portal packet is available yet. Submit a client submission packet first."));
  }
  const packet = parseJson(row.masking_policy_json, {})?.client_portal_packet;
  res.json(apiSuccess(_req, {
    id: row.id,
    submission_code: row.submission_code,
    title: row.title,
    service_client_name: row.service_client_name,
    packet,
    url: `${packet.portal_route}?token=${packet.portal_token}`
  }));
});

app.post("/api/client-portal/submissions/:id/decisions", async (req, res) => {
  const body = z.object({
    token: z.string().min(8).optional(),
    application_id: z.coerce.number(),
    decision: z.enum(["Shortlist", "Reject", "Hold", "Request Interview", "Request More Profiles", "Request Clarification"]),
    comments: z.string().trim().max(1000).optional().default("")
  }).parse(req.body || {});
  const portal = clientPortalSubmission(req, res);
  if (!portal) return;
  const submittedCandidate = all(`
    SELECT ssc.*,
      c.full_name AS candidate_name,
      a.stage AS application_stage,
      a.status AS application_status
    FROM service_submission_candidates ssc
    JOIN candidates c ON c.id = ssc.candidate_id
    JOIN applications a ON a.id = ssc.application_id
    WHERE ssc.service_client_submission_id = ?
      AND ssc.tenant_id = ?
      AND ssc.application_id = ?
    LIMIT 1
  `, portal.submission.id, portal.submission.tenant_id, body.application_id)[0];
  if (!submittedCandidate) {
    return res.status(404).json(apiError(req, "CLIENT_PORTAL_CANDIDATE_NOT_FOUND", "Submitted candidate was not found in this packet."));
  }
  const timestamp = nowIso();
  const outcome = clientPortalDecisionOutcome(body.decision);
  const decisionId = insert(db, "service_client_decisions", {
    tenant_id: portal.submission.tenant_id,
    service_client_submission_id: portal.submission.id,
    service_submission_candidate_id: submittedCandidate.id,
    application_id: submittedCandidate.application_id,
    candidate_id: submittedCandidate.candidate_id,
    decision: body.decision,
    reason: `Client portal response: ${body.decision}`,
    comments: body.comments || null,
    decided_by: null,
    decided_at: timestamp,
    metadata_json: json({ source: "client_portal", packet_id: portal.packet.portal_packet_id }),
    created_at: timestamp
  });
  update(db, "service_submission_candidates", {
    status: outcome.candidateStatus,
    decision_at: timestamp,
    updated_at: timestamp
  }, "id = ?", [submittedCandidate.id]);
  update(db, "service_client_submissions", {
    status: outcome.submissionStatus,
    updated_at: timestamp
  }, "id = ?", [portal.submission.id]);
  update(db, "applications", {
    stage: outcome.applicationStage || submittedCandidate.application_stage,
    status: outcome.applicationStatus,
    updated_at: timestamp
  }, "id = ?", [submittedCandidate.application_id]);
  insert(db, "application_events", {
    application_id: submittedCandidate.application_id,
    event_type: `client_portal_decision.${body.decision.toLowerCase().replace(/\s+/g, "_")}`,
    from_stage: submittedCandidate.application_stage,
    to_stage: outcome.applicationStage || submittedCandidate.application_stage,
    actor_user_id: null,
    notes: body.comments || `Client selected ${body.decision}`,
    created_at: timestamp
  });
  const taskId = insert(db, "recruitment_tasks", {
    tenant_id: portal.submission.tenant_id,
    created_by: portal.submission.submitted_by || null,
    created_at: timestamp,
    updated_at: timestamp,
    title: `${outcome.taskTitle}: ${submittedCandidate.candidate_name}`,
    description: [
      `${body.decision} response from the client portal for ${portal.submission.requirement_code || portal.submission.title}.`,
      body.comments ? `Client note: ${body.comments}` : null,
      `Next step: ${outcome.nextStep}`
    ].filter(Boolean).join(" "),
    task_type: outcome.taskType,
    priority: body.decision === "Shortlist" || body.decision === "Request Interview" ? "High" : "Medium",
    status: "Not started",
    assigned_user_id: portal.submission.submitted_by || null,
    due_at: timestamp,
    completed_at: null,
    related_entity_type: "service_client_submission",
    related_entity_id: portal.submission.id,
    reminder_config_json: json({ channels: ["in_app", "email"], before_hours: [24, 4], source: "client_portal" })
  });
  insert(db, "audit_logs", {
    tenant_id: portal.submission.tenant_id,
    entity: "service_client_decision",
    entity_id: decisionId,
    action: "client_portal.decision_received",
    actor_user_id: null,
    before_json: json({ candidate_status: submittedCandidate.status, application_status: submittedCandidate.application_status }),
    after_json: json({ decision: body.decision, candidate_status: outcome.candidateStatus, application_status: outcome.applicationStatus }),
    ip_address: req.ip,
    created_at: timestamp
  });
  enqueue("service_client_submission", portal.submission.id, "service.client_portal.decision_received", {
    submission_id: portal.submission.id,
    decision_id: decisionId,
    application_id: submittedCandidate.application_id,
    candidate_id: submittedCandidate.candidate_id,
    decision: body.decision,
    packet_id: portal.packet.portal_packet_id,
    task_id: taskId,
    next_step: outcome.nextStep
  });
  const movement = {
    decision: body.decision,
    candidate_name: submittedCandidate.candidate_name,
    from_stage: submittedCandidate.application_stage,
    to_stage: outcome.applicationStage || submittedCandidate.application_stage,
    application_status: outcome.applicationStatus,
    candidate_status: outcome.candidateStatus,
    task_title: `${outcome.taskTitle}: ${submittedCandidate.candidate_name}`,
    task_type: outcome.taskType,
    next_step: outcome.nextStep
  };
  const emailDelivery = await sendClientPortalUpdateEmail(req, {
    client: {
      name: portal.submission.service_client_name,
      primary_contact_name: portal.submission.primary_contact_name,
      primary_contact_email: portal.submission.primary_contact_email
    },
    subject: `${body.decision} recorded for ${submittedCandidate.candidate_name}`,
    lines: [
      `Your ${body.decision} decision for ${submittedCandidate.candidate_name} has been recorded.`,
      `Requirement: ${portal.submission.requirement_code || portal.submission.title}.`,
      `Current status: ${outcome.applicationStatus}.`,
      outcome.nextStep
    ],
    htmlLines: [
      `Your ${body.decision} decision for ${submittedCandidate.candidate_name} has been recorded.`,
      `Requirement: ${portal.submission.requirement_code || portal.submission.title}.`,
      `Current status: ${outcome.applicationStatus}.`,
      outcome.nextStep
    ],
    operation: "client.portal.decision.recorded"
  });
  res.status(201).json(apiSuccess(req, {
    decision: { id: decisionId, decision: body.decision, decided_at: timestamp },
    candidate: { id: submittedCandidate.id, status: outcome.candidateStatus },
    application: { id: submittedCandidate.application_id, status: outcome.applicationStatus, stage: outcome.applicationStage || submittedCandidate.application_stage },
    task: { id: taskId, title: `${outcome.taskTitle}: ${submittedCandidate.candidate_name}`, task_type: outcome.taskType },
    movement,
    next_step: outcome.nextStep,
    email_delivery: emailDelivery
  }));
});

app.post("/api/client-portal/submissions/:id/interviews", async (req, res) => {
  const body = z.object({
    token: z.string().min(8).optional(),
    application_id: z.coerce.number(),
    scheduled_start: z.string().min(8),
    duration_minutes: z.coerce.number().int().min(15).max(240).default(60),
    mode: z.string().trim().min(2).max(80).default("Teams"),
    timezone: z.string().trim().min(2).max(80).default("Asia/Dubai"),
    notes: z.string().trim().max(1000).optional().default("")
  }).parse(req.body || {});
  const portal = clientPortalSubmission(req, res);
  if (!portal) return;
  const submittedCandidate = all(`
    SELECT ssc.*,
      c.full_name AS candidate_name,
      a.stage AS application_stage,
      a.status AS application_status
    FROM service_submission_candidates ssc
    JOIN candidates c ON c.id = ssc.candidate_id
    JOIN applications a ON a.id = ssc.application_id
    WHERE ssc.service_client_submission_id = ?
      AND ssc.tenant_id = ?
      AND ssc.application_id = ?
    LIMIT 1
  `, portal.submission.id, portal.submission.tenant_id, body.application_id)[0];
  if (!submittedCandidate) {
    return res.status(404).json(apiError(req, "CLIENT_PORTAL_CANDIDATE_NOT_FOUND", "Submitted candidate was not found in this packet."));
  }
  const start = new Date(body.scheduled_start);
  if (Number.isNaN(start.getTime())) {
    return res.status(400).json(apiError(req, "CLIENT_PORTAL_INTERVIEW_DATE_INVALID", "Choose a valid interview date and time."));
  }
  const end = new Date(start.getTime() + body.duration_minutes * 60000);
  const timestamp = nowIso();
  db.exec("BEGIN");
  try {
    const interviewId = insert(db, "interviews", {
      application_id: submittedCandidate.application_id,
      type: "Client L2 Interview",
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      mode: body.mode,
      location: body.mode.toLowerCase().includes("team") || body.mode.toLowerCase().includes("online") ? "Client provided online slot" : "Client provided location",
      timezone: body.timezone,
      outcome: "Scheduled",
      meeting_link: body.mode.toLowerCase().includes("team") || body.mode.toLowerCase().includes("online") ? `https://teams.microsoft.example/client/${crypto.randomUUID()}` : null,
      created_at: timestamp
    });
    update(db, "service_submission_candidates", {
      status: "Interview Scheduled",
      decision_at: timestamp,
      updated_at: timestamp
    }, "id = ?", [submittedCandidate.id]);
    update(db, "service_client_submissions", {
      status: "Interview Scheduled",
      updated_at: timestamp
    }, "id = ?", [portal.submission.id]);
    update(db, "applications", {
      stage: "Interview",
      status: "Client Interview Scheduled",
      updated_at: timestamp
    }, "id = ?", [submittedCandidate.application_id]);
    insert(db, "application_events", {
      application_id: submittedCandidate.application_id,
      event_type: "client_portal.interview_scheduled",
      from_stage: submittedCandidate.application_stage,
      to_stage: "Interview",
      actor_user_id: null,
      notes: [body.notes || "Client scheduled L2 interview from the client dashboard.", `Slot: ${start.toISOString()}`].filter(Boolean).join(" "),
      created_at: timestamp
    });
    const internalRecipients = clientInterviewInternalRecipients(portal.submission);
    const taskId = insert(db, "recruitment_tasks", {
      tenant_id: portal.submission.tenant_id,
      created_by: portal.submission.submitted_by || null,
      created_at: timestamp,
      updated_at: timestamp,
      title: `Client interview scheduled: ${submittedCandidate.candidate_name}`,
      description: [
        `${portal.submission.service_client_name} scheduled the L2 client interview for ${submittedCandidate.candidate_name} for ${portal.submission.requirement_code || portal.submission.title}.`,
        `Slot: ${start.toISOString()} (${body.timezone}).`,
        body.notes ? `Client note: ${body.notes}` : null
      ].filter(Boolean).join(" "),
      task_type: "Client interview scheduled",
      priority: "High",
      status: "Not started",
      assigned_user_id: portal.submission.submitted_by || null,
      due_at: timestamp,
      completed_at: null,
      related_entity_type: "interview",
      related_entity_id: interviewId,
      reminder_config_json: json({ channels: ["in_app", "email"], source: "client_portal" })
    });
    internalRecipients
      .filter((recipient) => recipient.user_id)
      .forEach((recipient) => {
        insert(db, "notifications", {
          tenant_id: portal.submission.tenant_id,
          user_id: recipient.user_id,
          title: "Client scheduled an interview",
          body: `${portal.submission.service_client_name} scheduled the L2 client interview for ${submittedCandidate.candidate_name}. Moved to your Scheduled Interview queue as the assigned ${recipient.role.toLowerCase()} owner.`,
          severity: "High",
          entity_type: "interview",
          entity_id: interviewId,
          route: `/app/interviews/${interviewId}`,
          read_at: null,
          created_at: timestamp
        });
      });
    [24, 4].forEach((hours) => {
      const remindAt = new Date(start.getTime() - hours * 60 * 60 * 1000);
      if (remindAt.getTime() <= Date.now()) return;
      insert(db, "planner_reminders", {
        tenant_id: portal.submission.tenant_id,
        created_by: portal.submission.submitted_by || null,
        created_at: timestamp,
        updated_at: timestamp,
        reminder_type: "Client interview reminder",
        related_entity_type: "interview",
        related_entity_id: interviewId,
        remind_at: remindAt.toISOString(),
        channel: "email",
        status: "Pending",
        payload_json: json({
          to: portal.submission.primary_contact_email,
          subject: `Interview reminder for ${submittedCandidate.candidate_name}`,
          greeting: `Hi ${portal.submission.primary_contact_name || portal.submission.service_client_name || "there"},`,
          title: `Interview reminder: ${submittedCandidate.candidate_name}`,
          message: `${submittedCandidate.candidate_name} is scheduled for ${portal.submission.requirement_code || portal.submission.title}.`,
          when: start.toISOString(),
          link: `/client-portal/submissions/${portal.submission.id}?token=${encodeURIComponent(body.token)}`
        })
      });
    });
    insert(db, "audit_logs", {
      tenant_id: portal.submission.tenant_id,
      entity: "interview",
      entity_id: interviewId,
      action: "client_portal.interview_scheduled",
      actor_user_id: null,
      before_json: json({ application_stage: submittedCandidate.application_stage, application_status: submittedCandidate.application_status }),
      after_json: json({ scheduled_start: start.toISOString(), application_status: "Client Interview Scheduled", task_id: taskId, interview_level: "L2", interview_type: "Client L2 Interview" }),
      ip_address: req.ip,
      created_at: timestamp
    });
    enqueue("interview", interviewId, "service.client_portal.interview_scheduled", {
      interview_id: interviewId,
      submission_id: portal.submission.id,
      application_id: submittedCandidate.application_id,
      candidate_id: submittedCandidate.candidate_id,
      scheduled_start: start.toISOString(),
      interview_level: "L2",
      interview_type: "Client L2 Interview",
      task_id: taskId,
      next_step: "Recruiter and Sales should confirm the client interview slot and prepare the candidate."
    });
    db.exec("COMMIT");
    const emailDelivery = await sendClientPortalUpdateEmail(req, {
      client: {
        name: portal.submission.service_client_name,
        primary_contact_name: portal.submission.primary_contact_name,
        primary_contact_email: portal.submission.primary_contact_email
      },
      subject: `Interview scheduled for ${submittedCandidate.candidate_name}`,
      lines: [
        `Your interview slot for ${submittedCandidate.candidate_name} has been recorded.`,
        `Requirement: ${portal.submission.requirement_code || portal.submission.title}.`,
        `Scheduled time: ${start.toISOString()} (${body.timezone}).`,
        "This is tracked as L2 because the interview is scheduled by the client. The RMM team has been notified and the profile moved to the Scheduled Interview queue."
      ],
      htmlLines: [
        `Your interview slot for ${submittedCandidate.candidate_name} has been recorded.`,
        `Requirement: ${portal.submission.requirement_code || portal.submission.title}.`,
        `Scheduled time: ${start.toISOString()} (${body.timezone}).`,
        "This is tracked as L2 because the interview is scheduled by the client. The RMM team has been notified and the profile moved to the Scheduled Interview queue."
      ],
      operation: "client.portal.interview.scheduled"
    });
    const internalEmailDelivery = await sendClientL2InterviewInternalEmails(req, {
      submission: portal.submission,
      candidate: submittedCandidate,
      interview: {
        id: interviewId,
        scheduled_start: start.toISOString(),
        scheduled_end: end.toISOString(),
        mode: body.mode,
        timezone: body.timezone
      },
      notes: body.notes
    });
    res.status(201).json(apiSuccess(req, {
      interview: {
        id: interviewId,
        application_id: submittedCandidate.application_id,
        type: "Client L2 Interview",
        level: "L2",
        scheduled_start: start.toISOString(),
        scheduled_end: end.toISOString(),
        mode: body.mode,
        timezone: body.timezone,
        outcome: "Scheduled"
      },
      task: { id: taskId, title: `Client interview scheduled: ${submittedCandidate.candidate_name}` },
      movement: {
        decision: "Schedule Interview",
        candidate_name: submittedCandidate.candidate_name,
        from_stage: submittedCandidate.application_stage,
        to_stage: "Interview",
        application_status: "Client Interview Scheduled",
        candidate_status: "Interview Scheduled",
        task_title: `Client interview scheduled: ${submittedCandidate.candidate_name}`,
        interview_level: "L2",
        next_step: "The profile moved to the Scheduled Interview queue and the assigned recruiter and sales owner were notified."
      },
      email_delivery: emailDelivery,
      internal_email_delivery: internalEmailDelivery
    }));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.use(requireAuth);
app.use(requireTenantContext);
app.use(csrfProtectionMiddleware);
app.use(idempotencyMiddleware);
app.use(readModelCacheMiddleware);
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
  readClientRequirementPacket,
  auditRecord,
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
  configuredRequisitionApprovalRoles,
  resolveSalesApprovalAssignment,
  db,
  STAGES,
  all,
  one,
  insert,
  update,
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
  roleFromReq,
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
  plannerSummary: fastPlannerSummary,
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
  enqueue,
  sendEmail,
  providerCallLog,
  createClientIntakeRequisition,
  transaction: (work) => {
    db.exec("BEGIN");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}));
app.use("/api", createCandidatesRouter({
  all,
  one,
  insert: (table, values) => insert(db, table, values),
  update: (table, values, where, params) => update(db, table, values, where, params),
  json,
  nowIso,
  audit,
  candidateRows,
  roleFromReq,
  tenantId,
  actorId,
  requireStaff,
  requireRole,
  normalizeText,
  candidateDto,
  upload,
  parseJson,
  documentStorage,
  validateUploadedDocument
}));
app.use("/api", createIntegrationsRouter({
  all,
  parseJson,
  tenantId,
  requireStaff,
  requireAdmin,
  integrationRuntimeStatus,
  providerReadiness: ({ tenantId: scopedTenantId }) => providerReadiness({ db, tenantId: scopedTenantId }),
  testPostgresConnection,
  testTwilioConnection: () => createTwilioNotificationProvider().testConnection(),
  providerCallLog,
  nowIso
}));
app.use("/api", createReportsRouter({
  requireStaff,
  reports,
  all,
  insert: (table, values) => insert(db, table, values),
  update: (table, values, where, params) => update(db, table, values, where, params),
  tenantId,
  actorId,
  nowIso,
  json
}));
app.use("/api", createPipelineRouter({ requireStaff, requireRole, pipelineRows, roleFromReq, STAGES }));
app.use("/api", createInterviewsRouter({ requireStaff, interviewRows, interviewSummary, interviewsNeedingScheduling, roleFromReq }));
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
  recruiterCanAccessRequisition,
  canReadClientRequirementPacket,
  clientRequirementPacketRow,
  sourcingResumeUpload: sourcingResumeUpload.single("resume"),
  validateUploadedDocument,
  documentStorage,
  contentTypeForDownload,
  withTransaction(work) {
    db.exec("BEGIN");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
  apiError,
  incrementFilledOpenings: (requisitionId) => db.prepare("UPDATE requisitions SET filled_openings = filled_openings + 1 WHERE id = ?").run(requisitionId),
  decrementFilledOpenings: (requisitionId) => db.prepare("UPDATE requisitions SET filled_openings = MAX(0, filled_openings - 1) WHERE id = ?").run(requisitionId)
}));

function fastBootstrapRequisitions(req) {
  const scope = recruiterScopeClause("r", roleFromReq(req));
  const tenant = tenantId(req);
  const stageCountRows = all(`
    SELECT requisition_id, stage, COUNT(*) AS count
    FROM applications
    WHERE tenant_id = ? AND status != 'Removed'
    GROUP BY requisition_id, stage
  `, tenant);
  const stageCountsByRequisition = new Map();
  stageCountRows.forEach((row) => {
    if (!stageCountsByRequisition.has(row.requisition_id)) {
      stageCountsByRequisition.set(row.requisition_id, Object.fromEntries(STAGES.map((stage) => [stage, 0])));
    }
    const counts = stageCountsByRequisition.get(row.requisition_id);
    counts[row.stage] = Number(row.count || 0);
  });
  return all(`
    SELECT r.id, r.tenant_id, r.recruiter_id, r.req_code, r.status, r.created_at, r.updated_at, r.sla_days, r.target_start_date,
           r.openings, r.filled_openings, r.approval_route, r.required_skills_json, r.nice_to_have_json,
           p.title, p.grade, p.band, p.headcount,
           d.name AS department, d.cost_center,
           l.city, l.country, l.timezone,
           hm.full_name AS hiring_manager,
           rec.full_name AS recruiter,
           sr_origin.id AS service_requirement_id,
           sr_origin.requirement_code AS service_requirement_code,
           sc_origin.name AS service_client_name,
           sc_origin.client_code AS service_client_code,
           sra_origin.id AS service_assignment_id,
           sra_origin.status AS service_assignment_status,
           sra_origin.priority AS service_assignment_priority,
           sra_origin.target_closure_date AS service_assignment_due_date,
           sra_primary.full_name AS service_assignment_recruiter,
           COALESCE(apps.submitted_candidates, 0) AS submitted_candidates,
           COALESCE(pending.pending_approvals, 0) AS pending_approvals,
           pending.step_order AS pending_approval_step,
           pending.approver_role AS pending_approval_role,
           pending.approver_user_id AS pending_approval_user_id
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    JOIN users hm ON hm.id = r.hiring_manager_id
    JOIN users rec ON rec.id = r.recruiter_id
    ${requisitionOriginJoin}
    ${requisitionAssignmentJoin}
    LEFT JOIN (
      SELECT requisition_id, COUNT(*) AS submitted_candidates
      FROM applications
      WHERE tenant_id = ?
      GROUP BY requisition_id
    ) apps ON apps.requisition_id = r.id
    LEFT JOIN LATERAL (
      SELECT step_order, approver_role, approver_user_id, COUNT(*) OVER () AS pending_approvals
      FROM requisition_approvals
      WHERE requisition_id = r.id AND status = 'Pending'
      ORDER BY step_order, id
      LIMIT 1
    ) pending ON TRUE
    WHERE r.tenant_id = ?
      ${scope.sql}
    ORDER BY CASE r.status WHEN 'Open' THEN 1 WHEN 'Pending Approval' THEN 2 ELSE 3 END, r.target_start_date
  `, tenant, tenant, ...scope.params).map((row) => {
    const daysOpen = Math.max(1, Math.ceil((Date.now() - new Date(row.created_at).getTime()) / 86400000));
    const slaRisk = row.status === "Open" && daysOpen >= Number(row.sla_days || 0) * 0.75;
    const pending = row.pending_approval_role ? { status: "Pending", approver_role: row.pending_approval_role, approver_user_id: row.pending_approval_user_id } : null;
    const assignees = pending ? requisitionStageAssignees(row, pending) : [];
    return {
      ...row,
      pending_approval_owner: assignees.map((user) => user.full_name).join(", "),
      can_decide_approval: canDecideRequisitionStep(row, pending, roleFromReq(req), actorId(req), assignees),
      approval_route: parseJson(row.approval_route, []),
      required_skills: parseJson(row.required_skills_json, []),
      nice_to_have: parseJson(row.nice_to_have_json, []),
      stage_counts: stageCountsByRequisition.get(row.id) || Object.fromEntries(STAGES.map((stage) => [stage, 0])),
      days_open: daysOpen,
      is_client_origin: Boolean(row.service_requirement_id),
      requisition_origin: row.service_requirement_id ? "Client side" : "Internal",
      service_assignment: row.service_assignment_id ? {
        id: row.service_assignment_id,
        status: row.service_assignment_status,
        priority: row.service_assignment_priority,
        due_date: row.service_assignment_due_date,
        recruiter: row.service_assignment_recruiter
      } : null,
      sla_health: slaRisk ? "At Risk" : row.status === "Pending Approval" ? "Approval Hold" : "Healthy"
    };
  });
}

function fastBootstrapMetrics(req, reqs) {
  const tenant = tenantId(req);
  const offers = all(`
    SELECT o.status
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    WHERE a.tenant_id = ?
  `, tenant);
  const accepted = offers.filter((offer) => offer.status === "Accepted").length;
  const decided = offers.filter((offer) => ["Accepted", "Declined"].includes(offer.status)).length || 1;
  const pendingReqApprovals = one(`
    SELECT COUNT(*) AS count
    FROM requisition_approvals ra
    JOIN requisitions r ON r.id = ra.requisition_id
    WHERE ra.status = 'Pending' AND r.tenant_id = ?
  `, tenant)?.count || 0;
  const pendingOfferApprovals = one(`
    SELECT COUNT(*) AS count
    FROM offer_approvals oa
    JOIN offers o ON o.id = oa.offer_id
    JOIN applications a ON a.id = o.application_id
    WHERE oa.status = 'Pending' AND a.tenant_id = ?
  `, tenant)?.count || 0;
  return {
    open_requisitions: reqs.filter((row) => row.status === "Open").length,
    pending_approvals: Number(pendingReqApprovals) + Number(pendingOfferApprovals),
    sla_risk: reqs.filter((row) => row.sla_health === "At Risk").length,
    avg_time_to_fill: 33,
    offer_acceptance: Math.round((accepted / decided) * 100),
    active_candidates: one("SELECT COUNT(*) AS count FROM applications WHERE status = 'Active' AND tenant_id = ?", tenant)?.count || 0
  };
}

function managementReportPayload(tenant) {
  const rawStageRows = all(`
    SELECT stage, COUNT(*) AS count
    FROM applications
    WHERE tenant_id = ?
    GROUP BY stage
  `, tenant);
  const stageTotals = new Map();
  rawStageRows.forEach((row) => {
    const stage = row.stage === "HM Review" ? "Screening" : row.stage;
    stageTotals.set(stage, Number(stageTotals.get(stage) || 0) + Number(row.count || 0));
  });
  const byStage = STAGES
    .filter((stage) => stage !== "HM Review" && stage !== "Pre-boarding")
    .map((stage) => ({
      stage,
      count: Number(stageTotals.get(stage) || 0)
    }));
  const sources = all(`
    SELECT
      COALESCE(a.source, c.source, 'Portal') AS source,
      COUNT(a.id) AS candidates,
      SUM(CASE WHEN a.stage IN ('Interview', 'Offer', 'Pre-boarding', 'Hired') THEN 1 ELSE 0 END) AS interview_plus,
      AVG(a.score) AS avg_score
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.tenant_id = ?
    GROUP BY COALESCE(a.source, c.source, 'Portal')
    ORDER BY candidates DESC, source ASC
  `, tenant).map((row) => {
    const candidates = Number(row.candidates || 0);
    return {
      source: row.source || "Portal",
      candidates,
      interview_rate: candidates ? Math.round((Number(row.interview_plus || 0) / candidates) * 100) : 0,
      avg_score: Math.round(Number(row.avg_score || 0))
    };
  });
  const agency = all(`
    SELECT
      ag.name,
      ag.sla_hours,
      COUNT(s.id) AS submissions,
      SUM(CASE WHEN s.status IN ('Shortlisted', 'Interview') THEN 1 ELSE 0 END) AS shortlisted
    FROM agencies ag
    LEFT JOIN agency_submissions s ON s.agency_id = ag.id
    WHERE ag.tenant_id = ?
    GROUP BY ag.id, ag.name, ag.sla_hours
    ORDER BY submissions DESC, ag.name ASC
    LIMIT 8
  `, tenant).map((row) => {
    const submissions = Number(row.submissions || 0);
    return {
      name: row.name,
      sla_hours: Number(row.sla_hours || 48),
      submissions,
      shortlisted: Number(row.shortlisted || 0),
      shortlist_ratio: submissions ? Math.round((Number(row.shortlisted || 0) / submissions) * 100) : 0,
      avg_submit_hours: submissions ? 46 : 0
    };
  });
  const apps = all(`SELECT a.*, r.recruiter_id, r.created_at AS requisition_created_at, r.sla_days,
      u.full_name AS recruiter_name, COALESCE(a.source, c.source, 'Portal') AS candidate_source
    FROM applications a JOIN requisitions r ON r.id = a.requisition_id
    JOIN users u ON u.id = r.recruiter_id JOIN candidates c ON c.id = a.candidate_id
    WHERE a.tenant_id = ?`, tenant);
  const dayDiff = (start, end) => start && end ? Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000)) : null;
  const recruiterMap = new Map();
  apps.forEach((row) => {
    const current = recruiterMap.get(row.recruiter_id) || { recruiter_id: row.recruiter_id, recruiter: row.recruiter_name, applications: 0, interviews: 0, offers: 0, hires: 0, score_total: 0 };
    current.applications += 1;
    current.score_total += Number(row.score || 0);
    if (STAGES.indexOf(row.stage) >= STAGES.indexOf("Interview")) current.interviews += 1;
    if (["Offer", "Pre-boarding", "Hired"].includes(row.stage)) current.offers += 1;
    if (row.stage === "Hired" || row.status === "Hired") current.hires += 1;
    recruiterMap.set(row.recruiter_id, current);
  });
  const recruiterProductivity = [...recruiterMap.values()].map((row) => ({ ...row, avg_score: row.applications ? Math.round(row.score_total / row.applications) : 0, interview_conversion: row.applications ? Math.round((row.interviews / row.applications) * 100) : 0, hire_conversion: row.applications ? Math.round((row.hires / row.applications) * 100) : 0 })).sort((a, b) => b.hires - a.hires || b.applications - a.applications);
  const stageConversion = byStage.map((row, index) => ({ ...row, conversion_rate: index === 0 ? 100 : (Number(byStage[index - 1]?.count || 0) ? Math.round((Number(row.count || 0) / Number(byStage[index - 1].count)) * 100) : 0) }));
  const hiredApps = apps.filter((row) => row.stage === "Hired" || row.status === "Hired");
  const submittedRows = all(`SELECT scs.submitted_at, sr.created_at AS requirement_created_at FROM service_client_submissions scs JOIN service_requirements sr ON sr.id = scs.service_requirement_id WHERE scs.tenant_id = ?`, tenant);
  const average = (values) => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0;
  const cycleTime = {
    avg_time_to_fill_days: average(hiredApps.map((row) => dayDiff(row.requisition_created_at, row.updated_at)).filter((value) => value !== null)),
    avg_time_to_submit_days: average(submittedRows.map((row) => dayDiff(row.requirement_created_at, row.submitted_at)).filter((value) => value !== null))
  };
  const clientSla = all(`SELECT sr.id, sr.requirement_code, sr.title, sr.status, sr.created_at, sr.target_start_date, sr.fulfillment_strategy_json, sc.name AS client_name FROM service_requirements sr JOIN service_clients sc ON sc.id = sr.service_client_id WHERE sr.tenant_id = ? ORDER BY sr.updated_at DESC LIMIT 100`, tenant).map((row) => {
    const strategy = parseJson(row.fulfillment_strategy_json, {});
    const slaDays = Number(strategy.sla_days || 35);
    const daysOpen = dayDiff(row.created_at, nowIso()) || 0;
    return { id: row.id, requirement_code: row.requirement_code, title: row.title, client_name: row.client_name, status: row.status, sla_days: slaDays, days_open: daysOpen, sla_consumed_percent: Math.round((daysOpen / Math.max(1, slaDays)) * 100), health: daysOpen > slaDays ? "Overdue" : daysOpen >= slaDays * 0.75 ? "At Risk" : "Healthy" };
  });
  const dispositions = all(`SELECT outcome, reason_code, COUNT(*) AS count FROM candidate_dispositions WHERE tenant_id = ? GROUP BY outcome, reason_code ORDER BY count DESC`, tenant);
  const offerRows = all(`
    SELECT o.status AS status, COUNT(*) AS count
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    WHERE a.tenant_id = ?
    GROUP BY o.status
  `, tenant);
  const offerTotal = offerRows.reduce((sum, row) => sum + Number(row.count || 0), 0);
  const rejectionAnalysis = {
    reasons: dispositions,
    offers: offerRows,
    offer_decline_rate: offerTotal ? Math.round((offerRows.filter((row) => row.status === "Declined").reduce((sum, row) => sum + Number(row.count || 0), 0) / offerTotal) * 100) : 0
  };
  const financeRows = all(`SELECT currency,
      SUM(CASE WHEN status IN ('Joined','Confirmed','Active') THEN billable_amount ELSE 0 END) AS placement_value,
      COUNT(*) AS placements FROM service_placements WHERE tenant_id = ? GROUP BY currency`, tenant);
  const invoiceRows = all(`SELECT currency, SUM(total_amount) AS invoiced, SUM(amount_paid) AS collected, SUM(balance_due) AS outstanding FROM service_invoices WHERE tenant_id = ? GROUP BY currency`, tenant);
  const financeForecast = [...new Set([...financeRows.map((row) => row.currency), ...invoiceRows.map((row) => row.currency)])].map((currency) => {
    const placement = financeRows.find((row) => row.currency === currency) || {};
    const invoice = invoiceRows.find((row) => row.currency === currency) || {};
    return { currency, placement_value: Number(placement.placement_value || 0), placements: Number(placement.placements || 0), invoiced: Number(invoice.invoiced || 0), collected: Number(invoice.collected || 0), outstanding: Number(invoice.outstanding || 0), projected_unbilled: Math.max(0, Number(placement.placement_value || 0) - Number(invoice.invoiced || 0)) };
  });
  return {
    byStage,
    stage_conversion: stageConversion,
    sources,
    agency,
    recruiter_productivity: recruiterProductivity,
    cycle_time: cycleTime,
    client_sla: clientSla,
    rejection_analysis: rejectionAnalysis,
    finance_forecast: financeForecast,
    summary: {
      total_applications: byStage.reduce((sum, row) => sum + Number(row.count || 0), 0),
      total_sources: sources.length,
      agency_count: agency.length
    }
  };
}

function fastPendingApprovalSummary(reqs) {
  const rows = reqs.filter((req) => req.status === "Pending Approval" || Number(req.pending_approvals || 0) > 0);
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

function fastPlannerSummary(req) {
  const tenant = tenantId(req);
  const today = new Date().toISOString().slice(0, 10);
  return {
    tasks_due_today: one("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ? AND status <> 'Completed' AND due_at LIKE ?", tenant, `${today}%`)?.count || 0,
    overdue_tasks: one("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ? AND status <> 'Completed' AND due_at < ?", tenant, today)?.count || 0,
    open_tasks: one("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ? AND status <> 'Completed'", tenant)?.count || 0,
    meetings_today: one("SELECT COUNT(*) AS count FROM planner_meetings WHERE tenant_id = ? AND status <> 'Cancelled' AND start_at LIKE ?", tenant, `${today}%`)?.count || 0,
    upcoming_meetings: 0,
    interviews_awaiting_scheduling: one(`
      SELECT COUNT(*) AS count
      FROM applications
      WHERE tenant_id = ? AND stage IN ('HM Review', 'Interview') AND status = 'Active'
    `, tenant)?.count || 0,
    upcoming_offer_expiries: 0,
    event_mix: [],
    task_mix: []
  };
}

app.get("/api/bootstrap", requireStaff, (req, res) => {
  const role = roleFromReq(req);
  const isAdmin = roleAllows(role, "Admin");
  const canUseRequisitionMasterData = isAdmin
    || roleAllows(role, "Divisional Manager")
    || roleAllows(role, "Sales - Business Development Manager")
    || roleAllows(role, "Hiring Manager")
    || roleAllows(role, "Recruiter")
    || roleAllows(role, "TA Lead");
  const canReadAudit = auditReadRoles.has(role);
  const tenant = one("SELECT * FROM tenants WHERE id = ?", tenantId(req));
  const requisitions = fastBootstrapRequisitions(req);
  const lightweightAiInsights = {
    model_governance: {
      active_model: one("SELECT model_name, model_version, mode FROM model_registry WHERE tenant_id = ? AND is_active = 1", tenant.id),
      fairness_controls: ["Protected attributes excluded", "Recruiter override required", "No automatic rejection"],
      semantic_provider_status: Boolean(one("SELECT enabled FROM feature_flags WHERE tenant_id = ? AND flag_name = ?", tenant.id, "recommendations.semantic_match")?.enabled)
        ? "Semantic matching enabled"
        : "Rules ranker active"
    },
    sla_predictions: [],
    offer_predictions: [],
    screening_queue: {
      pending_interview_feedback: one(`
        SELECT COUNT(*) AS count
        FROM interviews i
        JOIN applications a ON a.id = i.application_id
        WHERE a.tenant_id = ? AND i.outcome IN ('Feedback due', 'Scheduled')
      `, tenant.id)?.count || 0
    },
    readiness: aiEnhancementReadiness(),
    compliance_risks: [],
    interview_slot_recommendations: [],
    assistant_workstreams: [],
    analytics_copilot: {
      supported_questions: [
        "Which requisitions are at SLA risk?",
        "Which source channels produce the best candidates?",
        "Where are offers likely to slow down?"
      ],
      mode: integrationRuntimeStatus().bedrock.configured ? "Amazon Bedrock assisted with SQL context" : integrationRuntimeStatus().openai.configured ? "Provider assisted with SQL context" : "Deterministic SQL answer mode"
    }
  };
  res.json({
    tenant,
    current_role: role,
    metrics: fastBootstrapMetrics(req, requisitions),
    requisitions,
    recentRequisitions: [...requisitions].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 8),
    pendingApprovalRequisitions: fastPendingApprovalSummary(requisitions),
    pendingServiceClients: all(`
      SELECT id, client_code, name, client_type, industry, region, primary_contact_name, primary_contact_email, primary_contact_phone, status, created_at, updated_at
      FROM service_clients
      WHERE tenant_id = ?
        AND status IN ('Pending Approval', 'Pending Client Registration Approval')
        AND (
          json_extract(metadata_json, '$.source') IN ('client_account_registration_page', 'client_registration_page')
          OR json_extract(metadata_json, '$.portal_access_status') = 'Pending ACME Global Hub approval'
          OR json_extract(metadata_json, '$.onboarding_status') = 'Registration submitted'
          OR notes LIKE '%public client%'
          OR notes LIKE '%registration page%'
          OR notes LIKE '%client account registration%'
        )
      ORDER BY created_at DESC, id DESC
      LIMIT 20
    `, tenant.id),
    pendingServiceRequirements: all(`
      SELECT sr.id, sr.requirement_code, sr.title, sr.department, sr.location, sr.headcount, sr.priority, sr.status,
        sr.created_at, sr.updated_at, sc.name AS service_client_name, sc.client_code AS service_client_code,
        json_extract(sc.metadata_json, '$.account_owner_name') AS account_owner_name,
        json_extract(sc.metadata_json, '$.account_owner') AS account_owner,
        json_extract(sc.metadata_json, '$.sales_owner_name') AS sales_owner_name,
        json_extract(sc.metadata_json, '$.account_owner_email') AS account_owner_email,
        json_extract(sc.metadata_json, '$.sales_owner_email') AS sales_owner_email,
        r.req_code AS requisition_code
      FROM service_requirements sr
      JOIN service_clients sc ON sc.id = sr.service_client_id
      LEFT JOIN requisitions r ON r.id = sr.requisition_id
      WHERE sr.tenant_id = ?
        AND sr.status IN ('Submitted', 'Sales Review', 'Clarification Required', 'Clarification Response', 'Client Rejection Response', 'On Hold', 'Intake', 'Qualified')
        AND (sr.status <> 'On Hold' OR COALESCE((sr.risk_summary_json::jsonb #>> '{dm_review,decision}'), '') <> 'Reject')
      ORDER BY sr.created_at DESC, sr.id DESC
      ${["Admin", "Divisional Manager"].includes(role) ? "" : "LIMIT 30"}
    `, tenant.id),
    plannerSummary: fastPlannerSummary(req),
    reports: managementReportPayload(tenantId(req)),
    aiInsights: lightweightAiInsights,
    audit: canReadAudit ? all(`${auditSelect} WHERE al.tenant_id = ? ORDER BY al.created_at DESC, al.id DESC LIMIT 20`, tenantId(req)).map(auditRowDto) : [],
    masterData: canUseRequisitionMasterData
      ? {
          ...masterData(),
          admin_only: !isAdmin
        }
      : {
        roles: demoRoleRows(),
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

app.get("/api/notifications", requireStaff, (req, res) => {
  const currentUserId = req.auth?.user_id || req.session?.user_id || null;
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const rows = all(`
    SELECT *
    FROM notifications
    WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?)
    ORDER BY created_at DESC, id DESC
    LIMIT ? OFFSET ?
  `, tenantId(req), currentUserId, limit, offset);
  res.json(apiSuccess(req, {
    notifications: rows.map((row) => ({
      ...row,
      action_target: row.route || (row.entity_type === "service_client" ? `client-accounts/${row.entity_id}` : row.entity_type)
    })),
    unread_count: Number(one("SELECT COUNT(*) AS count FROM notifications WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?) AND read_at IS NULL", tenantId(req), currentUserId)?.count || 0),
    pagination: { limit, offset, has_more: rows.length === limit }
  }));
});

app.patch("/api/notifications/:id/read", requireStaff, (req, res) => {
  const currentUserId = req.auth?.user_id || req.session?.user_id || null;
  update(db, "notifications", { read_at: nowIso() }, "id = ? AND tenant_id = ? AND (user_id IS NULL OR user_id = ?)", [req.params.id, tenantId(req), currentUserId]);
  res.json(apiSuccess(req, { id: Number(req.params.id), read_at: nowIso() }));
});

app.post("/api/notifications/read-all", requireStaff, (req, res) => {
  const currentUserId = req.auth?.user_id || req.session?.user_id || null;
  update(db, "notifications", { read_at: nowIso() }, "tenant_id = ? AND (user_id IS NULL OR user_id = ?) AND read_at IS NULL", [tenantId(req), currentUserId]);
  res.json(apiSuccess(req, { read_at: nowIso() }));
});

app.get("/api/dashboard/recent-requisitions", requireStaff, (req, res) => {
  res.json({
    recentRequisitions: recentRequisitionRows(req.query.limit),
    pendingApprovalRequisitions: pendingApprovalRequisitionSummary()
  });
});

app.get("/api/audit", requireStaff, requireAuditAccess, (req, res) => {
  const filters = auditQuerySchema.parse(req.query);
  const { rows, total } = auditRows(req, filters);
  res.json(apiSuccess(req, {
    audit: rows,
    pagination: { limit: filters.limit, offset: filters.offset, total }
  }));
});

app.get("/api/audit/summary", requireStaff, requireAuditAccess, (req, res) => {
  res.json(apiSuccess(req, auditSummary(req)));
});

app.get("/api/audit/export", requireStaff, requireAuditAccess, (req, res) => {
  const filters = auditQuerySchema.parse({ limit: 500, ...req.query });
  const { rows, total } = auditRows(req, filters);
  res.setHeader("Content-Disposition", `attachment; filename="rmm-audit-export-${nowIso().slice(0, 10)}.json"`);
  res.json(apiSuccess(req, {
    exported_at: nowIso(),
    row_count: rows.length,
    audit: rows,
    pagination: { limit: filters.limit, offset: filters.offset, total }
  }));
});

app.get("/api/audit/:id", requireStaff, requireAuditAccess, (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const row = auditRecord(req, id);
  if (!row) return res.status(404).json(apiError(req, "AUDIT_RECORD_NOT_FOUND", "Audit record not found"));
  res.json(apiSuccess(req, row));
});

function staffCanAccessCandidateDocument(req, candidateId, submissionId = null) {
  const role = roleFromReq(req);
  const userId = actorId(req);
  if (["Admin", "Divisional Manager"].includes(role)) return true;
  if (!userId) return false;

  if (role === "Recruiter") {
    return Boolean(one(`
      SELECT c.id
      FROM candidates c
      WHERE c.tenant_id = ? AND c.id = ?
        AND (
          NOT EXISTS (SELECT 1 FROM applications a_any WHERE a_any.tenant_id = c.tenant_id AND a_any.candidate_id = c.id)
          OR EXISTS (
            SELECT 1
            FROM applications a
            JOIN requisitions r ON r.id = a.requisition_id AND r.tenant_id = a.tenant_id
            WHERE a.tenant_id = c.tenant_id AND a.candidate_id = c.id
              AND (
                r.recruiter_id = ? OR a.referred_by_user_id = ?
                OR EXISTS (
                  SELECT 1 FROM service_recruiter_assignments sra
                  JOIN service_requirements sr ON sr.id = sra.service_requirement_id AND sr.tenant_id = sra.tenant_id
                  WHERE sra.tenant_id = a.tenant_id AND COALESCE(sr.requisition_id, sra.requisition_id) = r.id
                    AND sra.status <> 'Returned to Queue'
                    AND ? IN (sra.primary_recruiter_id, sra.sourcer_id, sra.secondary_recruiter_id)
                )
              )
          )
        )
      LIMIT 1
    `, tenantId(req), candidateId, userId, userId, userId));
  }

  if (["Interviewer", "Hiring Manager", "TA Lead"].includes(role)) {
    return Boolean(one(`
      SELECT i.id
      FROM applications a
      JOIN interviews i ON i.application_id = a.id
      JOIN interview_panelists ip ON ip.interview_id = i.id
      WHERE a.tenant_id = ? AND a.candidate_id = ? AND ip.user_id = ?
      LIMIT 1
    `, tenantId(req), candidateId, userId));
  }

  if (role === "Sales - Business Development Manager") {
    const normalizedSubmissionId = Number(submissionId);
    if (!Number.isInteger(normalizedSubmissionId) || normalizedSubmissionId <= 0) return false;
    const actorEmail = String(req.auth?.actor?.email || "").trim().toLowerCase();
    return Boolean(one(`
      SELECT ssc.id
      FROM service_submission_candidates ssc
      JOIN service_client_submissions scs ON scs.id = ssc.service_client_submission_id AND scs.tenant_id = ssc.tenant_id
      JOIN service_clients scl ON scl.id = scs.service_client_id AND scl.tenant_id = scs.tenant_id
      WHERE ssc.tenant_id = ?
        AND ssc.service_client_submission_id = ?
        AND ssc.candidate_id = ?
        AND (
          scs.submitted_by = ?
          OR CAST(json_extract(scl.metadata_json, '$.account_owner_user_id') AS TEXT) = CAST(? AS TEXT)
          OR CAST(json_extract(scl.metadata_json, '$.sales_owner_user_id') AS TEXT) = CAST(? AS TEXT)
          OR lower(COALESCE(json_extract(scl.metadata_json, '$.account_owner_email'), '')) = ?
          OR lower(COALESCE(json_extract(scl.metadata_json, '$.sales_owner_email'), '')) = ?
        )
      LIMIT 1
    `, tenantId(req), normalizedSubmissionId, candidateId, userId, userId, userId, actorEmail, actorEmail));
  }

  return false;
}

function canReadClientRequirementPacket(requirement, role, userId) {
  if (!requirement) return false;
  if (["Admin", "Divisional Manager", "TA Lead"].includes(role)) return true;
  if (!userId) return false;
  if (role === "Recruiter") {
    return Boolean(one(`
      SELECT id FROM service_recruiter_assignments
      WHERE tenant_id = ? AND service_requirement_id = ?
        AND (primary_recruiter_id = ? OR sourcer_id = ? OR secondary_recruiter_id = ?)
      LIMIT 1
    `, requirement.tenant_id, requirement.id, userId, userId, userId));
  }
  if (role !== "Sales - Business Development Manager") return false;

  const ownerIds = [requirement.account_owner_user_id, requirement.sales_owner_user_id].filter(Boolean);
  const ownerEmails = [requirement.account_owner_email, requirement.sales_owner_email].filter(Boolean);
  if (ownerIds.some((id) => String(id) === String(userId))) return true;
  if (ownerEmails.length) {
    const owner = one("SELECT email FROM users WHERE id = ? AND tenant_id = ?", userId, requirement.tenant_id);
    return Boolean(owner?.email && ownerEmails.some((email) => email.toLowerCase() === owner.email.toLowerCase()));
  }
  return !ownerIds.length && Number(requirement.client_created_by) === Number(userId);
}

function clientRequirementPacketRow(id, tenant) {
  return one(`
    SELECT sr.*, sc.name AS service_client_name, sc.created_by AS client_created_by,
      json_extract(sc.metadata_json, '$.account_owner_user_id') AS account_owner_user_id,
      json_extract(sc.metadata_json, '$.sales_owner_user_id') AS sales_owner_user_id,
      json_extract(sc.metadata_json, '$.account_owner_email') AS account_owner_email,
      json_extract(sc.metadata_json, '$.sales_owner_email') AS sales_owner_email
    FROM service_requirements sr
    JOIN service_clients sc ON sc.id = sr.service_client_id AND sc.tenant_id = sr.tenant_id
    WHERE sr.tenant_id = ? AND sr.id = ?
  `, tenant, id);
}

function readClientRequirementPacket(id, role, userId) {
  const requirement = clientRequirementPacketRow(id, tenantId());
  if (!requirement || !canReadClientRequirementPacket(requirement, role, userId)) return null;
  const strategy = parseJson(requirement.fulfillment_strategy_json, {});
  const risk = parseJson(requirement.risk_summary_json, {});
  return {
    code: requirement.requirement_code,
    title: requirement.title,
    client: requirement.service_client_name,
    department: requirement.department,
    location: requirement.location,
    headcount: requirement.headcount,
    priority: requirement.priority,
    grade: requirement.experience_level,
    ...(strategy.experience ? { experience: strategy.experience } : {}),
    band: strategy.band,
    employment_type: strategy.employment_type,
    work_mode: requirement.work_mode,
    sla_days: strategy.sla_days,
    target_start_date: requirement.target_start_date,
    budget_min: requirement.budget_min,
    budget_max: requirement.budget_max,
    currency: requirement.currency,
    submitted_at: risk.client_submitted_at || requirement.created_at,
    required_skills: parseJson(requirement.required_skills_json, []),
    nice_to_have: strategy.nice_to_have,
    jd_summary: risk.jd_summary,
    notes: risk.notes,
    attachments: all(`
      SELECT id, file_name
      FROM document_metadata
      WHERE tenant_id = ? AND entity_type = 'ServiceRequirement' AND entity_id = ?
      ORDER BY id
    `, requirement.tenant_id, requirement.id)
  };
}

function staffCanAccessDocument(req, document) {
  const role = roleFromReq(req);
  if (["Admin", "Divisional Manager"].includes(role)) return true;
  if (Number(document.uploaded_by_user_id) === Number(actorId(req))) return true;
  if (document.candidate_id || String(document.entity_type || "").toLowerCase() === "candidate") {
    return staffCanAccessCandidateDocument(req, Number(document.candidate_id || document.entity_id), req.query.submission_id);
  }
  if (String(document.entity_type || "").toLowerCase() === "servicerequirement") {
    const requirement = clientRequirementPacketRow(document.entity_id, tenantId(req));
    return Boolean(requirement && canReadClientRequirementPacket(requirement, role, actorId(req)));
  }
  return false;
}

app.get("/api/documents/:id/download", requireStaff, async (req, res) => {
  const document = one(`
    SELECT *
    FROM document_metadata
    WHERE id = ? AND tenant_id = ?
  `, req.params.id, tenantId(req));
  if (!document) return res.status(404).json(apiError(req, "DOCUMENT_NOT_FOUND", "Document not found"));
  if (!staffCanAccessDocument(req, document)) {
    return res.status(404).json(apiError(req, "DOCUMENT_NOT_FOUND", "Document not found"));
  }
  try {
    const provider = documentProviderFor(document.storage_provider);
    const object = await provider.getObject({ storagePath: document.storage_path });
    res.setHeader("Content-Type", object.contentType || document.file_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${safeDownloadName(document.file_name)}"`);
    if (object.contentLength) res.setHeader("Content-Length", String(object.contentLength));
    object.body.pipe(res);
  } catch (error) {
    res.status(error.statusCode || 502).json(apiError(
      req,
      "DOCUMENT_DOWNLOAD_FAILED",
      error.message || "Document could not be downloaded",
      { provider: document.storage_provider }
    ));
  }
});

app.get("/api/candidate-documents/:id/view", requireStaff, async (req, res) => {
  const document = one(`
    SELECT cd.*, c.tenant_id, c.full_name AS candidate_name, c.email_normalized AS candidate_email,
           c.phone_normalized AS candidate_phone, c.location AS candidate_location, c.source AS candidate_source,
           c.profile_json, c.skills_json, c.languages_json
    FROM candidate_documents cd
    JOIN candidates c ON c.id = cd.candidate_id
    WHERE cd.id = ? AND c.tenant_id = ?
  `, req.params.id, tenantId(req));
  if (!document) return res.status(404).json(apiError(req, "CANDIDATE_DOCUMENT_NOT_FOUND", "Candidate document not found"));
  if (!staffCanAccessCandidateDocument(req, document.candidate_id, req.query.submission_id)) {
    return res.status(404).json(apiError(req, "CANDIDATE_DOCUMENT_NOT_FOUND", "Candidate document not found"));
  }

  const metadata = one(`
    SELECT *
    FROM document_metadata
    WHERE tenant_id = ? AND candidate_id = ? AND file_name = ?
    ORDER BY (storage_provider || '://' || storage_path = ?) DESC, created_at DESC, id DESC
    LIMIT 1
  `, tenantId(req), document.candidate_id, document.file_name, document.blob_id || "");
  const storageRef = candidateDocumentStorageRef(document, metadata);
  const isWord = /\.docx?$/i.test(document.file_name || "");

  if (storageRef) {
    try {
      const provider = documentProviderFor(storageRef.provider);
      const object = await provider.getObject({ storagePath: storageRef.storagePath });
      res.setHeader("Content-Type", isWord ? contentTypeForDownload(document.file_name) : object.contentType || metadata?.file_type || contentTypeForDownload(document.file_name));
      res.setHeader("Content-Disposition", `${isWord ? "attachment" : "inline"}; filename="${safeDownloadName(document.file_name)}"`);
      if (object.contentLength) res.setHeader("Content-Length", String(object.contentLength));
      audit(req, "CandidateDocument", document.id, "viewed", null, {
        candidate_id: document.candidate_id,
        file_name: document.file_name,
        storage_provider: storageRef.provider
      });
      return object.body.pipe(res);
    } catch (error) {
      if (isWord && error.statusCode !== 404 && error.name !== "NoSuchKey") {
        return res.status(503).json(apiError(req, "CANDIDATE_DOCUMENT_UNAVAILABLE", "The original Word file is temporarily unavailable. Try again shortly."));
      }
      // Seeded demo documents may not have a backing binary. Fall through to a
      // readable evidence preview so the view action still gives useful context.
    }
  }

  if (isWord) {
    return res.status(404).json(apiError(req, "CANDIDATE_DOCUMENT_FILE_MISSING", "The original Word file could not be found. Ask the recruiter to reattach it."));
  }

  const profile = parseJson(document.profile_json, {});
  const skills = parseJson(document.skills_json, []);
  const languages = parseJson(document.languages_json, []);
  audit(req, "CandidateDocument", document.id, "previewed", null, {
    candidate_id: document.candidate_id,
    file_name: document.file_name,
    source: "metadata-preview"
  });
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", `inline; filename="${safeDownloadName(document.file_name || "candidate-document")}.html"`);
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${htmlEscape(document.file_name)} - ACME Global Hub</title>
  <style>
    :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #111827; background: #eef4fb; }
    body { margin: 0; padding: 36px; }
    main { max-width: 920px; margin: 0 auto; background: #fff; border: 1px solid #dce7f3; border-radius: 24px; box-shadow: 0 24px 60px rgba(15, 23, 42, .12); overflow: hidden; }
    header { padding: 30px 34px; border-bottom: 1px solid #e5edf6; }
    .eyebrow { margin: 0 0 8px; color: #2563eb; font-size: 13px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
    h1 { margin: 0; font-size: 34px; line-height: 1.1; }
    .meta { color: #64748b; font-size: 17px; margin-top: 10px; }
    section { padding: 26px 34px; border-bottom: 1px solid #e5edf6; }
    section:last-child { border-bottom: 0; }
    h2 { margin: 0 0 16px; font-size: 20px; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .field { background: #f8fafc; border: 1px solid #e5edf6; border-radius: 16px; padding: 16px; }
    .label { color: #64748b; font-size: 13px; font-weight: 700; margin-bottom: 8px; }
    .value { font-size: 18px; font-weight: 800; overflow-wrap: anywhere; }
    .tags { display: flex; flex-wrap: wrap; gap: 8px; }
    .tag { background: #eaf7f6; color: #285b5b; border-radius: 999px; padding: 7px 10px; font-size: 13px; font-weight: 700; }
    .note { color: #475569; font-size: 16px; line-height: 1.55; }
    @media (max-width: 720px) { body { padding: 14px; } .grid { grid-template-columns: 1fr; } h1 { font-size: 26px; } }
  </style>
</head>
<body>
  <main>
    <header>
      <p class="eyebrow">Candidate Document Preview</p>
      <h1>${htmlEscape(document.file_name || "Candidate document")}</h1>
      <div class="meta">${htmlEscape(document.category)} - ${htmlEscape(document.status)} - ${htmlEscape(document.created_at)}</div>
    </header>
    <section>
      <h2>Candidate</h2>
      <div class="grid">
        <div class="field"><div class="label">Name</div><div class="value">${htmlEscape(document.candidate_name)}</div></div>
        <div class="field"><div class="label">Email</div><div class="value">${htmlEscape(document.candidate_email || "Not provided")}</div></div>
        <div class="field"><div class="label">Phone</div><div class="value">${htmlEscape(document.candidate_phone || "Not provided")}</div></div>
        <div class="field"><div class="label">Location</div><div class="value">${htmlEscape(document.candidate_location || "Not provided")}</div></div>
      </div>
    </section>
    <section>
      <h2>Parsed profile summary</h2>
      <p class="note">${htmlEscape(profile.summary || profile.headline || "This demo document is stored as candidate evidence. A source file was not available, so the profile metadata is shown for review.")}</p>
    </section>
    <section>
      <h2>Skills and languages</h2>
      <div class="tags">
        ${(skills.length ? skills : ["No skills parsed"]).map((skill) => `<span class="tag">${htmlEscape(skill)}</span>`).join("")}
        ${languages.map((language) => `<span class="tag">${htmlEscape(language)}</span>`).join("")}
      </div>
    </section>
  </main>
</body>
</html>`);
});

app.post("/api/outbox/dispatch", requireStaff, requireAdmin, async (req, res) => {
  const body = z.object({
    limit: z.coerce.number().int().min(1).max(50).optional().default(10)
  }).parse(req.body || {});
  const [serviceEmail, plannerReminders] = await Promise.all([
    dispatchServiceEmailOutbox({ limit: body.limit, req }),
    dispatchPlannerEmailReminders({ limit: body.limit, req })
  ]);
  res.json(apiSuccess(req, {
    processed: serviceEmail.length + plannerReminders.length,
    results: { serviceEmail, plannerReminders }
  }));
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

app.get("/api/requisitions", requireStaff, (req, res) => {
  res.json(requisitionRows(roleFromReq(req)).map(requisitionDto));
});

app.get("/api/job-postings", requireStaff, (_req, res) => {
  res.json(jobPostingsPayload());
});

app.post("/api/job-postings/plan", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const body = z.object({
    requisition_id: z.coerce.number().int().positive(),
    channels: z.array(z.enum(jobPostingChannels)).min(1),
    locale: z.enum(["en", "ar"]).default("en"),
    title: z.string().trim().min(3).max(160).optional(),
    job_description: z.string().trim().min(20).max(5000).optional()
  }).parse(req.body);
  const requisition = requisitionRows(requestRole()).find((row) => row.id === body.requisition_id);
  if (!requisition) return res.status(404).json({ error: "Requisition not found in your tenant scope" });
  if (requisition.status !== "Open") return res.status(409).json({ error: "Only approved, open requisitions can be planned for publishing", code: "REQUISITION_NOT_APPROVED" });
  const content = postingDraftContent(requisition);
  if (body.title) content.title = body.title;
  if (body.job_description) content.summary = body.job_description;
  const created = [];
  for (const channel of [...new Set(body.channels)]) {
    const existing = one("SELECT id FROM job_postings WHERE requisition_id = ? AND channel = ? AND locale = ?", requisition.id, channel, body.locale);
    const providerState = jobBoardState(channel);
    if (existing) {
      update(db, "job_postings", { content_json: json(content), provider_state_json: json(providerState) }, "id = ?", [existing.id]);
      created.push(existing.id);
      continue;
    }
    created.push(insert(db, "job_postings", {
      requisition_id: requisition.id,
      channel,
      locale: body.locale,
      url: null,
      status: "Draft",
      source_tag: `rmm:${requisition.req_code}:${channel.toLowerCase().replaceAll(" ", "-")}`,
      posted_at: null,
      content_json: json(content),
      provider_state_json: json(providerState),
      expires_at: null
    }));
  }
  audit(req, "Requisition", requisition.id, "job_posting.plan_created", null, { posting_ids: created, channels: body.channels, locale: body.locale });
  enqueue("requisition", requisition.id, "job.posting.requested", { requisitionId: requisition.id, postingIds: created, channels: body.channels });
  res.status(201).json(jobPostingsPayload());
});

app.patch("/api/job-postings/:id/draft", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const body = z.object({
    locale: z.enum(["en", "ar"]),
    expires_at: z.string().datetime().nullable().optional(),
    content: z.object({
      title: z.string().trim().min(3).max(160),
      summary: z.string().trim().min(20).max(5000),
      responsibilities: z.array(z.string().trim().min(1)).max(30),
      requirements: z.array(z.string().trim().min(1)).min(1).max(30),
      preferred_qualifications: z.array(z.string().trim().min(1)).max(30),
      benefits: z.array(z.string().trim().min(1)).max(30),
      employment_type: z.string().nullable().optional(),
      work_mode: z.string().nullable().optional(),
      location: z.string().trim().min(2),
      show_salary: z.boolean(),
      salary: z.object({ min: z.number(), max: z.number(), currency: z.string() }).nullable().optional()
    })
  }).parse(req.body);
  const posting = one("SELECT jp.* FROM job_postings jp JOIN requisitions r ON r.id = jp.requisition_id WHERE jp.id = ? AND r.tenant_id = ?", req.params.id, tenantId());
  if (!posting) return res.status(404).json({ error: "Job posting not found" });
  if (posting.status === "Published") return res.status(409).json({ error: "Withdraw the posting before editing its published copy" });
  update(db, "job_postings", { locale: body.locale, expires_at: body.expires_at || null, content_json: json(body.content) }, "id = ?", [posting.id]);
  audit(req, "JobPosting", posting.id, "draft_updated", posting, { locale: body.locale, expires_at: body.expires_at || null });
  res.json(jobPostingsPayload());
});

app.post("/api/job-postings/:id/publish", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const posting = one(`
    SELECT jp.*, r.status AS requisition_status, r.id AS requisition_id
    FROM job_postings jp
    JOIN requisitions r ON r.id = jp.requisition_id
    WHERE jp.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId());
  if (!posting) return res.status(404).json({ error: "Job posting not found" });
  if (posting.requisition_status !== "Open") return res.status(409).json({ error: "The linked requisition must be approved and open before publishing", code: "REQUISITION_NOT_APPROVED" });
  const providerState = jobBoardState(posting.channel);
  if (!providerState.publishable) return res.status(409).json({ error: `${posting.channel} cannot publish from RMM: ${providerState.label}`, code: "PROVIDER_NOT_PUBLISHABLE", provider: providerState });
  const content = parseJson(posting.content_json, {});
  if (!content.title || !content.summary || !Array.isArray(content.requirements) || content.requirements.length === 0) {
    return res.status(409).json({ error: "Complete the title, summary, and at least one requirement before publishing", code: "POSTING_CONTENT_INCOMPLETE" });
  }
  const before = { ...posting };
  const postedAt = nowIso();
  const url = posting.url || `/#careers/${posting.id}`;
  update(db, "job_postings", {
    status: "Published",
    url,
    posted_at: postedAt
  }, "id = ?", [posting.id]);
  audit(req, "JobPosting", posting.id, "published", before, { status: "Published", url });
  enqueue("job_posting", posting.id, "job.posting.published", {
    postingId: posting.id,
    requisitionId: posting.requisition_id,
    channel: posting.channel,
    url
  });
  res.json(jobPostingsPayload());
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
  res.json(jobPostingsPayload());
});

app.delete("/api/job-postings/:id", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const posting = one(`
    SELECT jp.*, r.id AS requisition_id, r.req_code
    FROM job_postings jp
    JOIN requisitions r ON r.id = jp.requisition_id
    WHERE jp.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId());
  if (!posting) return res.status(404).json({ error: "Job posting not found" });
  audit(req, "JobPosting", posting.id, "removed", posting, { removed: true, channel: posting.channel, requisition_id: posting.requisition_id });
  enqueue("job_posting", posting.id, "job.posting.removed", {
    postingId: posting.id,
    requisitionId: posting.requisition_id,
    reqCode: posting.req_code,
    channel: posting.channel,
    previousStatus: posting.status
  });
  db.prepare("DELETE FROM job_postings WHERE id = ? AND requisition_id = ?").run(posting.id, posting.requisition_id);
  res.json({ ...jobPostingsPayload(), last_action: { posting_id: posting.id, action: "removed", channel: posting.channel, checked_at: nowIso(), summary: `${posting.channel} posting removed. The linked requisition and candidate history were preserved.` } });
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
    ...jobPostingsPayload(),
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

function linkedInterviewMeeting(req, interview) {
  return one(`
    SELECT id FROM planner_meetings
    WHERE tenant_id = ? AND application_id = ? AND external_event_id = ?
    ORDER BY id LIMIT 1
  `, tenantId(req), interview.application_id, `interview:${interview.id}`);
}

app.post("/api/interviews/:id/outcome", requireStaff, (req, res) => {
  const body = z.object({
    outcome: z.enum(["Scheduled", "Feedback due", "Passed", "Rejected", "No Show", "Cancelled"]).optional(),
    feedback_comments: z.string().trim().min(1).max(2000).optional(),
    score: z.coerce.number().min(0).max(100).optional(),
    reason_code: z.enum(["skills_gap", "experience_gap", "compensation_mismatch", "availability", "work_authorization", "candidate_withdrew", "role_cancelled", "other"]).optional(),
    reason: z.string().trim().max(600).optional()
  }).refine((value) => value.outcome ? !value.feedback_comments : value.score !== undefined && Boolean(value.feedback_comments),
    { message: "Provide an outcome or a score and feedback comments." }).parse(req.body);
  const interview = one(`
    SELECT i.*, a.requisition_id
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    WHERE i.id = ? AND a.tenant_id = ?
  `, req.params.id, tenantId());
  if (!interview) return res.status(404).json({ error: "Interview not found" });
  if (!recruiterCanAccessRequisition(interview.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Recruiters can only update interviews for assigned requisitions."));
  }
  if ((body.outcome === "Cancelled" || body.feedback_comments) && !interviewRows(roleFromReq(req), { interviewId: interview.id, limit: 1 }).length) {
    return res.status(404).json({ error: "Interview not found" });
  }
  if (body.outcome === "Cancelled" && !["Scheduled", "Feedback due"].includes(interview.outcome)) {
    return res.status(409).json({ error: "This interview can no longer be cancelled." });
  }
  if (!body.outcome && !["Scheduled", "Feedback due", "Passed", "Rejected", "Completed"].includes(interview.outcome)) {
    return res.status(409).json({ error: "Feedback is unavailable for this interview." });
  }
  const before = { ...interview };
  if (body.outcome) update(db, "interviews", { outcome: body.outcome }, "id = ?", [interview.id]);
  if (body.outcome === "Cancelled") {
    const meeting = linkedInterviewMeeting(req, interview);
    if (meeting) meetingService.cancelMeeting(req, meeting.id);
  }
  if (body.outcome === "Rejected") {
    const application = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", interview.application_id, tenantId());
    if (application && !["Hired", "Joined", "Rejected", "Closed", "Withdrawn"].includes(application.status)) {
      update(db, "applications", {
        status: "Rejected",
        updated_at: nowIso()
      }, "id = ? AND tenant_id = ?", [application.id, tenantId()]);
      insert(db, "application_events", {
        application_id: application.id,
        event_type: "interview.rejected",
        from_stage: application.stage,
        to_stage: application.stage,
        actor_user_id: actorId(req),
        notes: `Interview rejected (${body.reason_code || "other"}). ${body.reason || "Application closed and candidate returned to the available talent pool."}`,
        created_at: nowIso()
      });
      insert(db, "candidate_dispositions", {
        tenant_id: tenantId(),
        candidate_id: application.candidate_id,
        application_id: application.id,
        interview_id: interview.id,
        outcome: "Rejected",
        reason_code: body.reason_code || "other",
        reason_text: body.reason || null,
        reusable: 1,
        actor_user_id: actorId(req),
        created_at: nowIso()
      });
      audit(req, "Application", application.id, "interview.rejected", application, {
        ...application,
        status: "Rejected",
        candidate_availability: "Available"
      });
      enqueue("application", application.id, "application.interview.rejected", {
        applicationId: application.id,
        interviewId: interview.id,
        candidateId: application.candidate_id
      });
    }
  }
  if (body.feedback_comments) {
    db.prepare(`
      INSERT INTO scorecards (interview_id, submitted_by_user_id, criteria_json, overall, comments, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (interview_id, submitted_by_user_id) DO UPDATE SET
        overall = EXCLUDED.overall, comments = EXCLUDED.comments, submitted_at = EXCLUDED.submitted_at
    `).run(interview.id, actorId(req), json({}), body.score, body.feedback_comments, nowIso());
  } else if (body.score !== undefined) {
    const existing = one("SELECT id, comments FROM scorecards WHERE interview_id = ? AND submitted_by_user_id = ?", interview.id, actorId(req));
    if (existing?.comments.startsWith("Outcome updated to ")) {
      update(db, "scorecards", {
        overall: body.score,
        comments: `Outcome updated to ${body.outcome}.`,
        submitted_at: nowIso()
      }, "id = ?", [existing.id]);
    } else if (!existing) {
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
  if (body.outcome) {
    audit(req, "Interview", interview.id, "outcome.updated", before, body);
    enqueue("interview", interview.id, "interview.outcome.updated", { interviewId: interview.id, outcome: body.outcome });
  } else {
    audit(req, "Interview", interview.id, "feedback.submitted", null, { score: body.score });
  }
  res.json({
    interviews: interviewRows(roleFromReq(req)),
    summary: interviewSummary(roleFromReq(req)),
    needs_scheduling: interviewsNeedingScheduling(roleFromReq(req)),
    pagination: { limit: 100, offset: 0, has_more: Boolean(interviewRows(roleFromReq(req), { limit: 1, offset: 100 }).length) },
    scheduling_policy: {
      provider: "Internal planner / EventBridge-ready scheduler",
      meeting_mode: "Online",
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

const staffProfileFields = {
  role: z.enum(staffRoleHierarchy),
  job_title: z.string().trim().max(120).nullable().optional()
};

function staffAccessError(req, status, code, message) {
  return { status, payload: apiError(req, code, message) };
}

function manageStaffAccess(req, res, change) {
  const tenant = tenantId(req);
  db.exec("BEGIN");
  try {
    // Serialize staff changes within the tenant and recheck the acting administrator.
    one("SELECT id FROM tenants WHERE id = ? FOR UPDATE", tenant);
    const admin = userContext(actorId(req));
    const result = admin?.role === "Admin" && admin.tenant_id === tenant
      ? change(tenant)
      : staffAccessError(req, 403, "ADMIN_ACCESS_REQUIRED", "Super Admin access is required");
    db.exec("COMMIT");
    return res.status(result.status || 200).json(result.payload);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function revokeStaffUserSessions(tenant, userId, changedAt) {
  const result = db.prepare(`
    UPDATE user_sessions SET status = 'revoked', revoked_at = ?
    WHERE tenant_id = ? AND user_id = ? AND actor_type = 'staff' AND status = 'active'
  `).run(changedAt, tenant, userId);
  db.prepare(`
    UPDATE refresh_tokens SET status = 'revoked', revoked_at = ?
    WHERE status = 'active' AND session_id IN (
      SELECT id FROM user_sessions
      WHERE tenant_id = ? AND user_id = ? AND actor_type = 'staff' AND status = 'revoked'
    )
  `).run(changedAt, tenant, userId);
  return Number(result.changes || 0);
}

app.post("/api/admin/users", requireStaff, requireAdmin, (req, res) => {
  const body = z.object({
    ...staffProfileFields,
    full_name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254).toLowerCase(),
    password: z.string().min(12).max(200),
    company_id: z.number().int().positive().optional()
  }).parse(req.body);
  const credential = hashEmployeePassword(body.password);

  return manageStaffAccess(req, res, (tenant) => {
    // Staff sign-in uses a global email identifier.
    one("SELECT pg_advisory_xact_lock(hashtext(?))", `rmm-staff-email:${body.email}`);
    if (one("SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1", body.email)) {
      return staffAccessError(req, 409, "STAFF_EMAIL_EXISTS", "An employee with this email already exists");
    }
    const company = body.company_id
      ? one("SELECT id FROM companies WHERE id = ? AND tenant_id = ?", body.company_id, tenant)
      : one("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1", tenant);
    if (!company) {
      return staffAccessError(req, 400, "STAFF_COMPANY_REQUIRED", "Choose a company in this workspace");
    }
    const role = one("SELECT id FROM roles WHERE name = ?", body.role);
    if (!role) return staffAccessError(req, 409, "STAFF_ROLE_UNAVAILABLE", "The selected role is unavailable");
    const createdAt = nowIso();
    const userId = insert(db, "users", {
      tenant_id: tenant,
      full_name: body.full_name,
      email: body.email,
      external_subject: `local|${body.email}`,
      status: "active",
      avatar_initials: body.full_name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(),
      job_title: body.job_title || null,
      password_hash: credential.hash,
      password_salt: credential.salt,
      password_iterations: credential.iterations,
      password_updated_at: createdAt,
      credential_status: "active"
    });
    insert(db, "tenant_users", {
      tenant_id: tenant, user_id: userId, company_id: company.id,
      country_scope: "[]", status: "active", created_at: createdAt
    });
    insert(db, "user_roles", { user_id: userId, role_id: role.id });
    const user = {
      id: userId, full_name: body.full_name, email: body.email, role: body.role,
      job_title: body.job_title || null, status: "active", tenant_status: "active", active_sessions: 0
    };
    audit(req, "StaffAccess", userId, "employee.created", null, user);
    return { status: 201, payload: { user } };
  });
});

app.patch("/api/admin/users/:id/access", requireStaff, requireAdmin, (req, res) => {
  const targetUserId = Number(req.params.id);
  if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
    return res.status(400).json(apiError(req, "INVALID_USER_ID", "A valid staff user is required"));
  }
  const body = z.object({
    access: z.enum(["active", "inactive"]).optional(),
    role: staffProfileFields.role.optional(),
    job_title: staffProfileFields.job_title,
    revoke_sessions: z.boolean().optional().default(true)
  }).refine((value) => value.access !== undefined || value.role !== undefined || value.job_title !== undefined).parse(req.body);

  return manageStaffAccess(req, res, (tenant) => {
    const target = one(`
      SELECT u.id, u.full_name, u.email, u.job_title, u.status, u.credential_status,
             u.password_hash IS NOT NULL AND u.password_hash <> '' AS has_password,
             tu.status AS tenant_status, COALESCE(r.name, 'Recruiter') AS role
      FROM users u
      JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = u.tenant_id
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
      WHERE u.id = ? AND u.tenant_id = ?
      ORDER BY CASE r.name
        WHEN 'Admin' THEN 0 WHEN 'Divisional Manager' THEN 1
        WHEN 'Sales - Business Development Manager' THEN 2 WHEN 'Recruiter' THEN 3 ELSE 8
      END
      LIMIT 1
    `, targetUserId, tenant);
    if (!target) return staffAccessError(req, 404, "STAFF_USER_NOT_FOUND", "Staff user was not found in this workspace");

    const roleChanged = body.role !== undefined && body.role !== target.role;
    const removesAdmin = target.role === "Admin" && (body.access === "inactive" || roleChanged);
    if ((body.access === "inactive" || roleChanged) && target.id === actorId(req)) {
      return staffAccessError(req, 409, "SELF_ACCESS_REVOCATION_DENIED", "You cannot disable your own account or change your own role");
    }
    if (removesAdmin && target.status === "active" && target.tenant_status === "active") {
      const activeAdmins = one(`
        SELECT COUNT(DISTINCT u.id) AS count FROM users u
        JOIN tenant_users tu ON tu.user_id = u.id AND tu.tenant_id = u.tenant_id
        JOIN user_roles ur ON ur.user_id = u.id
        JOIN roles r ON r.id = ur.role_id
        WHERE u.tenant_id = ? AND u.status = 'active' AND tu.status = 'active' AND r.name = 'Admin'
      `, tenant);
      if (Number(activeAdmins?.count || 0) <= 1) {
        return staffAccessError(req, 409, "LAST_SUPER_ADMIN_REQUIRED", "At least one active Super Admin must remain");
      }
    }

    const nextRole = roleChanged ? one("SELECT id FROM roles WHERE name = ?", body.role) : null;
    if (roleChanged && !nextRole) {
      return staffAccessError(req, 409, "STAFF_ROLE_UNAVAILABLE", "The selected role is unavailable");
    }
    const changes = {};
    if (body.access !== undefined) {
      changes.status = body.access;
      changes.credential_status = body.access === "active" ? (target.has_password ? "active" : "unset") : "disabled";
      update(db, "tenant_users", { status: body.access }, "user_id = ? AND tenant_id = ?", [target.id, tenant]);
    }
    if (body.job_title !== undefined) changes.job_title = body.job_title || null;
    if (Object.keys(changes).length) update(db, "users", changes, "id = ? AND tenant_id = ?", [target.id, tenant]);
    if (roleChanged) {
      db.prepare("DELETE FROM user_roles WHERE user_id = ?").run(target.id);
      insert(db, "user_roles", { user_id: target.id, role_id: nextRole.id });
    }
    const revoke = roleChanged || body.access === "inactive" || (body.access !== undefined && body.revoke_sessions);
    const revokedSessions = revoke ? revokeStaffUserSessions(tenant, target.id, nowIso()) : 0;
    const user = {
      id: target.id, full_name: target.full_name, email: target.email,
      job_title: body.job_title === undefined ? target.job_title : changes.job_title,
      role: body.role || target.role,
      status: changes.status || target.status, tenant_status: body.access || target.tenant_status,
      credential_status: changes.credential_status || target.credential_status
    };
    const action = body.access === "inactive" ? "access.revoked"
      : body.access === "active" ? "access.restored"
      : roleChanged ? "role.changed" : "designation.changed";
    audit(req, "StaffAccess", target.id, action, {
      status: target.status, tenant_status: target.tenant_status, credential_status: target.credential_status,
      role: target.role, job_title: target.job_title
    }, { ...user, sessions_revoked: revokedSessions });
    // Keep the response format used by existing access actions.
    return { payload: {
      user: { ...user, ...(body.access !== undefined ? { role: user.role === "Admin" ? "Super Admin" : user.role, active_sessions: 0 } : {}) },
      sessions_revoked: revokedSessions
    } };
  });
});

app.post("/api/admin/users/:id/revoke-sessions", requireStaff, requireAdmin, (req, res) => {
  const targetUserId = Number(req.params.id);
  if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
    return res.status(400).json(apiError(req, "INVALID_USER_ID", "A valid staff user is required"));
  }
  return manageStaffAccess(req, res, (tenant) => {
    const target = one("SELECT id, email FROM users WHERE id = ? AND tenant_id = ?", targetUserId, tenant);
    if (!target) return staffAccessError(req, 404, "STAFF_USER_NOT_FOUND", "Staff user was not found in this workspace");
    const revokedSessions = revokeStaffUserSessions(tenant, target.id, nowIso());
    audit(req, "StaffAccess", target.id, "sessions.revoked", null, { sessions_revoked: revokedSessions, target_email: target.email });
    return { payload: { user_id: target.id, sessions_revoked: revokedSessions } };
  });
});

function operationsReadiness(req) {
  const tenant = one("SELECT id, name FROM tenants WHERE id = ?", tenantId(req));
  const runtime = integrationRuntimeStatus();
  const outboxByStatus = all(`
    SELECT lower(status) AS status, COUNT(*) AS count
    FROM outbox_events
    GROUP BY lower(status)
  `).reduce((result, row) => ({ ...result, [row.status]: Number(row.count || 0) }), {});
  const deliveryByStatus = all(`
    SELECT lower(status) AS status, COUNT(*) AS count
    FROM notification_deliveries
    WHERE tenant_id = ?
    GROUP BY lower(status)
  `, tenantId(req)).reduce((result, row) => ({ ...result, [row.status]: Number(row.count || 0) }), {});
  const staffByRole = all(`
    SELECT r.name AS role, COUNT(DISTINCT u.id) AS count
    FROM roles r
    LEFT JOIN user_roles ur ON ur.role_id = r.id
    LEFT JOIN users u ON u.id = ur.user_id AND u.tenant_id = ? AND lower(u.status) = 'active'
    WHERE r.name IN ('Admin', 'Divisional Manager', 'Sales - Business Development Manager', 'Recruiter')
    GROUP BY r.name
    ORDER BY CASE r.name
      WHEN 'Admin' THEN 1
      WHEN 'Divisional Manager' THEN 2
      WHEN 'Sales - Business Development Manager' THEN 3
      ELSE 4
    END
  `, tenantId(req));
  const providerRows = Object.entries(runtime)
    .filter(([, value]) => value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "configured"))
    .map(([key, value]) => ({
      key,
      configured: Boolean(value.configured),
      enabled: Boolean(value.enabled),
      mode: value.mode || (value.configured ? "production" : "fallback"),
      model: value.model || null
    }));
  const aiReadiness = aiEnhancementReadiness();
  const pendingEmails = Number(outboxByStatus.pending || 0);
  const failedEmails = Number(outboxByStatus.failed || 0) + Number(deliveryByStatus.failed || 0);
  const demoRecords = Number(one(`
    SELECT
      (SELECT COUNT(*) FROM requisitions WHERE tenant_id = ? AND (upper(req_code) LIKE 'SAMPLE-%' OR upper(req_code) LIKE 'TRIAL-%')) +
      (SELECT COUNT(*) FROM candidates WHERE tenant_id = ? AND lower(email_normalized) LIKE '%@example.com') AS count
  `, tenantId(req), tenantId(req))?.count || 0);
  const metrics = {
    active_staff: Number(one("SELECT COUNT(*) AS count FROM users WHERE tenant_id = ? AND lower(status) = 'active'", tenantId(req))?.count || 0),
    active_clients: Number(one("SELECT COUNT(*) AS count FROM service_clients WHERE tenant_id = ? AND lower(status) = 'active'", tenantId(req))?.count || 0),
    open_requirements: Number(one("SELECT COUNT(*) AS count FROM service_requirements WHERE tenant_id = ? AND lower(status) NOT IN ('closed', 'cancelled', 'rejected')", tenantId(req))?.count || 0),
    active_assignments: Number(one("SELECT COUNT(*) AS count FROM service_recruiter_assignments WHERE tenant_id = ? AND lower(status) NOT IN ('closed', 'cancelled', 'completed')", tenantId(req))?.count || 0),
    client_submissions: Number(one("SELECT COUNT(*) AS count FROM service_client_submissions WHERE tenant_id = ?", tenantId(req))?.count || 0),
    upcoming_interviews: Number(one("SELECT COUNT(*) AS count FROM interviews WHERE scheduled_start >= ?", nowIso())?.count || 0),
    ai_assessments: Number(one("SELECT COUNT(*) AS count FROM assessments")?.count || 0),
    demo_records: demoRecords
  };
  const checks = [
    { key: "database", label: "Primary database", status: tenant ? "ready" : "blocked", detail: databaseDescription() },
    { key: "person_scope", label: "Person-level access", status: staffByRole.length >= 4 ? "ready" : "attention", detail: `${staffByRole.reduce((sum, row) => sum + Number(row.count || 0), 0)} active staff identities across ${staffByRole.length} workflow roles` },
    { key: "email", label: "Email delivery", status: failedEmails ? "attention" : pendingEmails ? "working" : "ready", detail: `${pendingEmails} queued, ${failedEmails} failed` },
    { key: "client_portal", label: "Client portal workflow", status: metrics.active_clients || metrics.open_requirements ? "ready" : "attention", detail: `${metrics.active_clients} active clients, ${metrics.open_requirements} open requirements, ${metrics.client_submissions} submissions` },
    { key: "ai", label: "AI runtime", status: runtime.bedrock?.configured || runtime.openai?.configured ? "ready" : "fallback", detail: runtime.bedrock?.configured ? `Amazon Bedrock ${runtime.bedrock.model || "configured"}` : runtime.openai?.configured ? `OpenAI ${runtime.openai.model || "configured"}` : "Governed deterministic fallback active" },
    { key: "seed_data", label: "Demo-data reliance", status: demoRecords ? "attention" : "ready", detail: demoRecords ? `${demoRecords} sample or trial workflow records remain` : "No sample or trial workflow records detected" },
    { key: "production_auth", label: "Production authentication", status: process.env.NODE_ENV === "production" && devAuthEnabled ? "blocked" : "ready", detail: devAuthEnabled ? "Development identity switch is enabled" : "Development identity switch is disabled" }
  ];
  const blocking = checks.filter((check) => check.status === "blocked").length;
  const attention = checks.filter((check) => check.status === "attention").length;
  return {
    generated_at: nowIso(),
    overall_status: blocking ? "blocked" : attention ? "attention" : "ready",
    tenant: tenant || null,
    environment: {
      node_env: process.env.NODE_ENV || "development",
      database: databaseDescription(),
      demo_seed_enabled: process.env.RMM_SEED_DEMO === "true",
      dev_auth_enabled: devAuthEnabled,
      test_reset_enabled: process.env.RMM_ALLOW_TEST_RESET === "true"
    },
    checks,
    metrics,
    staff_by_role: staffByRole,
    providers: providerRows,
    ai_readiness: aiReadiness,
    email: {
      outbox: outboxByStatus,
      deliveries: deliveryByStatus,
      reminders_due: Number(one("SELECT COUNT(*) AS count FROM planner_reminders WHERE lower(status) = 'pending' AND lower(channel) = 'email' AND remind_at <= ?", nowIso())?.count || 0),
      recent: all("SELECT id, event_type, status, attempts, last_error, created_at FROM outbox_events ORDER BY created_at DESC, id DESC LIMIT 12")
    },
    audit: {
      summary: auditSummary(req),
      recent: auditRows(req, { limit: 12 })
    },
    test_workspace: {
      enabled: process.env.RMM_ALLOW_TEST_RESET === "true",
      command: "npm run test:workspace:reset",
      confirmation: "RESET TEST WORKSPACE",
      note: "The reset command preserves tenant, company, role, feature-flag, provider, model-registry, and AI question-bank configuration."
    },
    seed_modes: [
      {
        key: "empty",
        label: "Empty",
        command: "npm run seed:mode -- empty --apply",
        purpose: "Clear workflow records while preserving tenant, roles, providers, model registry, and AI question bank.",
        use_when: "Start a clean production-like functional test without sample workflow records."
      },
      {
        key: "testing",
        label: "Testing",
        command: "npm run seed:mode -- testing --apply",
        purpose: "Reset to 1 Admin, 1 DM, 2 Sales users, and 3 Recruiters with no client/candidate workflow noise.",
        use_when: "Run the DM -> Sales -> Recruiter -> Sales -> Client -> Finance path from a fresh workspace."
      },
      {
        key: "demo",
        label: "Demo",
        command: "npm run seed:mode -- demo --apply",
        purpose: "Refresh presentation/demo records for visual walkthroughs.",
        use_when: "Show a populated product demo; do not use for real workflow validation."
      },
      {
        key: "production",
        label: "Production",
        command: "npm run seed:mode -- production --apply",
        purpose: "Do not create sample records. Use migrations plus real tenant/user/client data only.",
        use_when: "Prepare AWS/Neon/RDS handoff or live deployment."
      }
    ]
  };
}

async function dispatchDueManagementReports({ limit = 10 } = {}) {
  const due = all(`SELECT * FROM management_report_schedules WHERE status = 'Active' AND next_run_at <= ? ORDER BY next_run_at, id LIMIT ?`, nowIso(), limit);
  const results = [];
  for (const schedule of due) {
    const report = managementReportPayload(schedule.tenant_id);
    const isPdf = schedule.format === "PDF";
    const content = isPdf ? await pdfBuffer(report) : Buffer.from(excelCsv(report), "utf8");
    const extension = isPdf ? "pdf" : "csv";
    const delivery = await sendEmail({
      to: parseJson(schedule.recipients_json, []),
      subject: `${schedule.name} - ACME Global Hub`,
      text: `Attached is the scheduled ${schedule.cadence.toLowerCase()} management report.`,
      attachments: [{ filename: `acme-management-report-${new Date().toISOString().slice(0, 10)}.${extension}`, content, contentType: isPdf ? "application/pdf" : "text/csv; charset=utf-8" }]
    });
    const next = new Date();
    if (schedule.cadence === "Monthly") next.setMonth(next.getMonth() + 1);
    else next.setDate(next.getDate() + 7);
    update(db, "management_report_schedules", { last_run_at: nowIso(), next_run_at: next.toISOString(), updated_at: nowIso() }, "id = ?", [schedule.id]);
    results.push({ id: schedule.id, name: schedule.name, sent: Boolean(delivery.sent), skipped: Boolean(delivery.skipped), next_run_at: next.toISOString() });
  }
  return results;
}

app.get("/api/admin/operations", requireStaff, requireAdmin, (req, res) => {
  res.json(apiSuccess(req, operationsReadiness(req)));
});

app.post("/api/admin/operations/dispatch", requireStaff, requireAdmin, async (req, res) => {
  const limit = Math.max(1, Math.min(50, Number(req.body?.limit || 20)));
  const [serviceEmail, plannerReminders] = await Promise.all([
    dispatchServiceEmailOutbox({ limit, req }),
    dispatchPlannerEmailReminders({ limit, req })
  ]);
  audit(req, "Operations", tenantId(req), "notification_dispatch_run", null, {
    service_email_count: serviceEmail.length,
    reminder_count: plannerReminders.length
  });
  res.json(apiSuccess(req, { service_email: serviceEmail, planner_reminders: plannerReminders }));
});

app.post("/api/admin/operations/outbox/:id/retry", requireStaff, requireAdmin, (req, res) => {
  const row = one("SELECT * FROM outbox_events WHERE id = ?", req.params.id);
  if (!row) return res.status(404).json(apiError(req, "OUTBOX_EVENT_NOT_FOUND", "Outbox event not found"));
  update(db, "outbox_events", {
    status: "pending",
    available_at: nowIso(),
    last_error: null
  }, "id = ?", [row.id]);
  audit(req, "OutboxEvent", row.id, "retry_requested", { status: row.status, attempts: row.attempts }, { status: "pending" });
  res.json(apiSuccess(req, { id: Number(row.id), status: "pending" }));
});

app.get("/api/admin/ai/readiness", requireStaff, requireAdmin, (_req, res) => {
  const runtimeStatus = integrationRuntimeStatus();
  const runtime = runtimeStatus.bedrock.configured ? runtimeStatus.bedrock : runtimeStatus.openai;
  const latest = one("SELECT * FROM ai_request_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1", tenantId());
  res.json({
    configured: runtime.configured,
    enabled: Boolean(runtimeStatus.bedrock.enabled || process.env.OPENAI_ENABLED === "true" || runtime.configured),
    provider: runtimeStatus.bedrock.configured ? "amazon-bedrock" : runtimeStatus.openai.configured ? "openai" : "local",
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

const aiInsightsRoles = ["Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"];

function getApplicationAiAutomationContext(applicationId) {
  return one(`
    SELECT a.*, c.full_name AS candidate_name, c.email_normalized, c.phone_normalized, c.consent_flag,
           r.req_code, r.recruiter_id, r.status AS requisition_status, p.title AS requisition_title
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE a.id = ? AND a.tenant_id = ?
  `, applicationId, tenantId());
}

function deterministicScreeningScore(application, testType) {
  const base = Number(application.score || 50);
  const typeAdjustment = testType === "technical" ? 4 : testType === "language" ? 1 : testType === "case_study" ? 3 : 2;
  return Math.max(0, Math.min(100, Math.round(base * 0.72 + 20 + typeAdjustment)));
}

function seededNumberFromText(value = "") {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededShuffle(items = [], seedValue = "") {
  const shuffled = [...items];
  let seed = seededNumberFromText(seedValue);
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;
    seed = Math.imul(seed ^ (seed >>> 13), 3266489909) >>> 0;
    const swapIndex = seed % (index + 1);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function screeningQuestionBankRowsForAssessment(row, limit = 6) {
  const title = row.requisition_title || "the role";
  const reqCode = row.req_code || "the requisition";
  const tenantIdValue = Number(row.tenant_id || tenantId());
  const sourceQuestions = selectAiInterviewQuestions(tenantIdValue, title, 18);
  return seededShuffle(
    sourceQuestions,
    `${row.assessment_id}:${row.provider_ref}:${row.type || "technical"}:${title}:${reqCode}`
  ).slice(0, limit);
}

function screeningQuestionsForAssessment(row) {
  const type = row.type || "technical";
  const title = row.requisition_title || "the role";
  const reqCode = row.req_code || "the requisition";
  const shuffledQuestions = screeningQuestionBankRowsForAssessment(row, 6);

  if (shuffledQuestions.length >= 4) {
    return shuffledQuestions.map((question, index) => ({
      id: index + 1,
      question_bank_id: question.id,
      type: "short_answer",
      prompt: question.question,
      helper: `${question.skill_theme || "Technical screening"} - ${question.difficulty || "standard"} difficulty. Answer with specific project evidence where possible.`,
      required: true,
      source_ref: question.source_ref || "Imported ACME technical screening question bank"
    }));
  }

  const base = [
    {
      id: 1,
      type: "short_answer",
      prompt: `Briefly explain your most relevant experience for ${title} (${reqCode}).`,
      helper: "Mention projects, tools, business domain, and measurable outcomes.",
      required: true
    },
    {
      id: 2,
      type: "short_answer",
      prompt: "Which 3 skills make you strongest for this requirement?",
      helper: "Use examples from your recent work, not only keywords.",
      required: true
    },
    {
      id: 3,
      type: "multiple_choice",
      prompt: "When can you join if selected?",
      options: ["Immediately", "15 days", "30 days", "45-60 days", "More than 60 days"],
      required: true
    }
  ];
  const byType = {
    technical: [
      {
        id: 4,
        type: "short_answer",
        prompt: `Describe a technical problem you solved that is close to ${title}.`,
        helper: "Include your role, the approach, and how you validated the solution.",
        required: true
      },
      {
        id: 5,
        type: "short_answer",
        prompt: "What tools, platforms, or modules have you used hands-on for this kind of work?",
        required: true
      }
    ],
    case_study: [
      {
        id: 4,
        type: "short_answer",
        prompt: `A client needs delivery for ${title} under a tight timeline. What first 3 steps would you take?`,
        required: true
      },
      {
        id: 5,
        type: "short_answer",
        prompt: "What risks would you flag early, and how would you reduce them?",
        required: true
      }
    ],
    role_fit: [
      {
        id: 4,
        type: "short_answer",
        prompt: "What type of team environment helps you perform best?",
        required: true
      },
      {
        id: 5,
        type: "short_answer",
        prompt: "Why are you interested in this role and client environment?",
        required: true
      }
    ],
    language: [
      {
        id: 4,
        type: "short_answer",
        prompt: "Write a short professional message to a client explaining a delivery delay and next steps.",
        required: true
      },
      {
        id: 5,
        type: "short_answer",
        prompt: "Summarize your experience for this role in a clear client-facing paragraph.",
        required: true
      }
    ]
  };
  return [...base, ...(byType[type] || byType.technical)];
}

function normalizedKeywordSet(value = "") {
  const stopWords = new Set(["the", "and", "for", "with", "that", "this", "you", "your", "from", "are", "was", "were", "have", "has", "how", "what", "when", "why", "into", "use", "used", "using", "then", "than", "will", "would", "should"]);
  return new Set(normalizeText(value)
    .split(/\s+/)
    .map((token) => token.replace(/[^a-z0-9+#.]/g, ""))
    .filter((token) => token.length >= 3 && !stopWords.has(token)));
}

function localScreeningEvaluation(row, answers = [], questionRows = []) {
  const questionById = new Map(questionRows.map((question, index) => [index + 1, question]));
  const questionByBankId = new Map(questionRows.map((question) => [Number(question.id), question]));
  const evaluatedAnswers = answers.map((answer, index) => {
    const question = questionByBankId.get(Number(answer.question_bank_id)) || questionById.get(Number(answer.question_id)) || questionRows[index] || {};
    const answerText = String(answer.answer || "").trim();
    const answerWords = answerText.split(/\s+/).filter(Boolean);
    const answerKeywords = normalizedKeywordSet(answerText);
    const expectedKeywords = normalizedKeywordSet(`${question.answer_key || ""} ${question.skill_theme || ""}`);
    const hits = [...expectedKeywords].filter((token) => answerKeywords.has(token)).length;
    const coverage = expectedKeywords.size ? hits / expectedKeywords.size : 0;
    const depthScore = Math.min(1, answerWords.length / 90);
    const evidenceSignals = [
      /\b(i|my|we|our)\b/i,
      /\bproject|client|implementation|migration|integration|issue|problem|scenario|validated|tested|measured|resolved\b/i,
      /\b\d+%?|\baed\b|\bdays?\b|\bweeks?\b|\bmonths?\b/i
    ].filter((pattern) => pattern.test(answerText)).length / 3;
    const score = Math.round(Math.max(25, Math.min(95, 35 + coverage * 35 + depthScore * 18 + evidenceSignals * 12)));
    return {
      question_id: Number(answer.question_id),
      question_bank_id: question.id || answer.question_bank_id || null,
      prompt: answer.question,
      answer_excerpt: answerText.slice(0, 280),
      score,
      difficulty: question.difficulty || "standard",
      theme: question.skill_theme || "General",
      evidence: {
        expected_keyword_hits: hits,
        expected_keyword_count: expectedKeywords.size,
        word_count: answerWords.length
      },
      feedback: score >= 75
        ? "Strong answer with relevant evidence against the expected rubric."
        : score >= 55
          ? "Partially aligned answer; human reviewer should probe missing depth or examples."
          : "Answer is thin or weakly aligned to the expected rubric; human follow-up required."
    };
  });
  const averageScore = evaluatedAnswers.length
    ? Math.round(evaluatedAnswers.reduce((sum, answer) => sum + Number(answer.score || 0), 0) / evaluatedAnswers.length)
    : 0;
  return {
    provider: "local-rubric",
    model: "qb-answer-key-rubric-v1",
    score: Math.max(0, Math.min(100, averageScore)),
    recommendation: averageScore >= 78 ? "Proceed to recruiter review" : averageScore >= 58 ? "Review with follow-up probes" : "Hold for detailed human review",
    summary: `${row.candidate_name} completed a ${row.type || "technical"} screening for ${row.requisition_title}. The score is based on imported QB answer keys, answer depth, and concrete evidence signals.`,
    human_review_required: true,
    evaluated_answers: evaluatedAnswers
  };
}

async function evaluateScreeningWithAi(row, answers = [], questionRows = []) {
  const fallback = localScreeningEvaluation(row, answers, questionRows);
  const ai = await generateAssistantJson({
    operation: "ai_screening_assessment_evaluation",
    system: [
      "You are an enterprise recruitment screening evaluator.",
      "Evaluate candidate answers against the provided technical question bank answer keys and rubric metadata.",
      "Return JSON with keys: score, recommendation, summary, human_review_required, evaluated_answers.",
      "Each evaluated_answers item must include question_id, question_bank_id, score, feedback, risk_flags.",
      "Do not reject automatically; all results require human review."
    ].join(" "),
    payload: {
      assessment: {
        id: row.assessment_id,
        type: row.type,
        requisition_title: row.requisition_title,
        req_code: row.req_code
      },
      questions: questionRows.map((question, index) => ({
        question_id: index + 1,
        question_bank_id: question.id,
        theme: question.skill_theme,
        difficulty: question.difficulty,
        prompt: question.question,
        answer_key: question.answer_key,
        rubric: parseJson(question.rubric_json, {})
      })),
      answers: answers.map((answer) => ({
        question_id: Number(answer.question_id),
        question_bank_id: Number(answer.question_bank_id || 0) || null,
        prompt: answer.question,
        answer: answer.answer
      })),
      guardrails: {
        no_automatic_rejection: true,
        protected_attributes_excluded: true,
        human_review_required: true
      }
    },
    fallback
  });
  const result = ai.result || fallback;
  const score = Math.max(0, Math.min(100, Math.round(Number(result.score || fallback.score || 0))));
  return {
    ...fallback,
    ...result,
    score,
    provider: ai.used ? ai.provider || "openai" : fallback.provider,
    model: ai.model || fallback.model,
    ai_used: Boolean(ai.used),
    ai_reason: ai.reason || null,
    human_review_required: true
  };
}

app.get("/api/ai-insights", requireStaff, requireRole(...aiInsightsRoles), (_req, res) => {
  res.json(aiInsights());
});

app.get("/api/candidate/ai-screening/:assessmentId", (req, res) => {
  const params = z.object({ assessmentId: z.coerce.number().int().positive() }).parse(req.params);
  if (!requirePublicCapability(req, res, "candidate-ai-screening", params.assessmentId)) return;
  const row = one(`
    SELECT ass.id AS assessment_id, ass.provider_ref, ass.type, ass.status, ass.score, ass.completed_at,
      a.id AS application_id, a.stage, a.tenant_id,
      c.full_name AS candidate_name,
      r.req_code,
      p.title AS requisition_title
    FROM assessments ass
    JOIN applications a ON a.id = ass.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE ass.id = ?
  `, params.assessmentId);
  if (!row) return res.status(404).json({ error: "AI screening test not found." });
  res.json({
    assessment: {
      id: row.assessment_id,
      provider_ref: row.provider_ref,
      type: row.type,
      status: row.status,
      score: row.score,
      completed: Boolean(row.completed_at),
      duration_minutes: 45
    },
    candidate: {
      name: row.candidate_name
    },
    requisition: {
      req_code: row.req_code,
      title: row.requisition_title
    },
    questions: screeningQuestionsForAssessment(row),
    compliance: {
      consent_disclosure_required: true,
      human_review_required: true,
      no_automatic_rejection: true,
      protected_attributes_excluded: true
    }
  });
});

app.post("/api/candidate/ai-screening/:assessmentId/submit", async (req, res) => {
  try {
  const params = z.object({ assessmentId: z.coerce.number().int().positive() }).parse(req.params);
  if (!requirePublicCapability(req, res, "candidate-ai-screening", params.assessmentId)) return;
  const body = z.object({
    consent_confirmed: z.boolean().refine(Boolean, "Consent disclosure must be accepted."),
    answers: z.array(z.object({
      question_id: z.coerce.number().int().positive(),
      question_bank_id: z.coerce.number().int().positive().optional().nullable(),
      question: z.string().min(2).max(1000),
      answer: z.string().min(1).max(4000)
    })).min(1).max(12)
  }).parse(req.body || {});
  const row = one(`
    SELECT ass.id AS assessment_id, ass.application_id, ass.status, ass.completed_at,
      a.stage,
      c.full_name AS candidate_name,
      r.req_code,
      p.title AS requisition_title
    FROM assessments ass
    JOIN applications a ON a.id = ass.application_id
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE ass.id = ?
  `, params.assessmentId);
  if (!row) return res.status(404).json({ error: "AI screening test not found." });
  if (row.completed_at) return res.status(409).json({ error: "This screening test has already been submitted." });
  const createdAt = nowIso();
  const questionRows = screeningQuestionBankRowsForAssessment(row, 6);
  const evaluation = await evaluateScreeningWithAi(row, body.answers, questionRows);
  const score = evaluation.score;
  update(db, "assessments", {
    status: "Completed",
    score,
    completed_at: createdAt
  }, "id = ?", [row.assessment_id]);
  insert(db, "application_events", {
    application_id: row.application_id,
    event_type: "ai_screening_test_submitted",
    from_stage: row.stage,
    to_stage: row.stage,
    actor_user_id: null,
    notes: `${row.candidate_name} submitted AI screening test. Score ${score}%. ${evaluation.ai_used ? "AI provider evaluation completed" : "Local QB rubric evaluation completed"}. Human review required.`,
    created_at: createdAt
  });
  enqueue("assessment", row.assessment_id, "ai.screening_test.submitted", {
    assessment_id: row.assessment_id,
    application_id: row.application_id,
    score,
    provider: evaluation.provider,
    model: evaluation.model,
    ai_used: evaluation.ai_used,
    recommendation: evaluation.recommendation,
    summary: evaluation.summary,
    human_review_required: true,
    evaluated_answers: evaluation.evaluated_answers || []
  });
  res.json({
    assessment: {
      id: row.assessment_id,
      status: "Completed",
      score,
      provider: evaluation.provider,
      model: evaluation.model,
      ai_used: evaluation.ai_used,
      recommendation: evaluation.recommendation,
      summary: evaluation.summary,
      evaluated_answers: (evaluation.evaluated_answers || []).map((answer) => ({
        question_id: answer.question_id,
        question_bank_id: answer.question_bank_id || null,
        score: answer.score,
        feedback: answer.feedback || answer.rationale || ""
      })),
      human_review_required: true
    },
    message: "Your AI screening test has been submitted to ACME Global Hub for human review."
  });
  } catch (error) {
    res.status(500).json(apiError(req, "AI_SCREENING_SUBMIT_FAILED", error.message || "Unable to evaluate AI screening test."));
  }
});

app.post("/api/ai-insights/screening-tests/assign", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const body = z.object({
    application_id: z.coerce.number().int().positive(),
    test_type: z.enum(["technical", "language", "case_study", "role_fit"]).default("technical"),
    duration_minutes: z.coerce.number().int().min(10).max(180).default(45)
  }).parse(req.body || {});
  const application = getApplicationAiAutomationContext(body.application_id);
  if (!application) return res.status(404).json({ error: "Application not found for AI screening." });
  if (!recruiterCanAccessRequisition(application.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "This candidate is assigned to another recruiter."));
  }
  if (application.stage === "Hired" || ["Hired", "Joined", "Client Submitted", "Submitted to Client", "Client Review"].includes(application.application_status || application.status)) {
    return res.status(409).json(apiError(req, "CANDIDATE_WORKFLOW_LOCKED", "This candidate is already in a locked final workflow state."));
  }
  if (!application.consent_flag) {
    return res.status(409).json({
      error: "Candidate consent is required before assigning AI screening.",
      code: "AI_SCREENING_CONSENT_REQUIRED"
    });
  }

  const createdAt = nowIso();
  const providerRef = `AI-SCREEN-${application.id}-${Date.now().toString(36).toUpperCase()}`;
  const score = deterministicScreeningScore(application, body.test_type);
  const assessmentId = insert(db, "assessments", {
    application_id: application.id,
    provider: "Local AI Screening",
    provider_ref: providerRef,
    type: body.test_type,
    score,
    status: "Invited",
    completed_at: null
  });
  const taskId = insert(db, "recruitment_tasks", {
    tenant_id: tenantId(),
    created_by: actorId(req),
    created_at: createdAt,
    updated_at: createdAt,
    title: `Review AI screening: ${application.candidate_name}`,
    description: `${application.req_code} ${application.requisition_title} - ${body.test_type.replaceAll("_", " ")} test queued for ${body.duration_minutes} minutes. Human review is required before shortlist movement.`,
    task_type: "AI screening review",
    priority: score >= 75 ? "High" : "Medium",
    status: "Open",
    assigned_user_id: application.recruiter_id || actorId(req),
    due_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    completed_at: null,
    related_entity_type: "assessment",
    related_entity_id: assessmentId,
    reminder_config_json: json({ channel: "in_app", cadence: "24h", human_review_required: true })
  });
  insert(db, "application_events", {
    application_id: application.id,
    event_type: "ai_screening_test_assigned",
    from_stage: application.stage,
    to_stage: application.stage === "Applied" ? "Screening" : application.stage,
    actor_user_id: actorId(req),
    notes: `AI screening test ${providerRef} queued. No automated rejection is permitted.`,
    created_at: createdAt
  });
  notifyStaffUsers(tenantId(req), {
    title: "AI screening queued",
    body: `${application.candidate_name} was moved into AI Screening Tests for ${application.req_code}.`,
    severity: "Info",
    entity_type: "assessment",
    entity_id: assessmentId,
    route: "/app/ai-screening-tests",
    created_at: createdAt
  });
  if (application.stage === "Applied") {
    update(db, "applications", { stage: "Screening", updated_at: createdAt }, "id = ?", [application.id]);
  }
  enqueue("assessment", assessmentId, "ai.screening_test.assigned", {
    assessment_id: assessmentId,
    application_id: application.id,
    candidate_id: application.candidate_id,
    test_type: body.test_type,
    duration_minutes: body.duration_minutes,
    human_review_required: true
  });
  providerCallLog(req, {
    provider_key: "local-ai-screening",
    operation: "ai-screening.assign",
    status: "queued",
    latency_ms: 0,
    idempotency_key: providerRef
  });
  recordAiUsage(db, {
    tenantId: tenantId(),
    feature: "ai.screening_test.assign",
    entityType: "application",
    entityId: application.id,
    model: "local-governed-screening",
    promptVersion: "ai-screening-workflow-v1",
    status: "completed",
    metadata: { assessment_id: assessmentId, task_id: taskId, test_type: body.test_type, human_review_required: true }
  });
  audit(req, "AIWorkbench", application.id, "ai_screening_test_assigned", null, { assessment_id: assessmentId, provider_ref: providerRef, task_id: taskId });
  res.status(201).json({
    assessment: {
      id: assessmentId,
      provider_ref: providerRef,
      status: "Invited",
      score,
      type: body.test_type,
      candidate_link: publicBrowserCapabilityPath(`/candidate/ai-screening/${assessmentId}`, "candidate-ai-screening", assessmentId)
    },
    task: { id: taskId, status: "Open" },
    workflow: {
      current_gate: "Recruiter review",
      next_gate: "Sales quality review after recruiter submits profiles",
      dm_gate: "DM exception or final approval when required",
      human_review_required: true
    }
  });
});

app.post("/api/ai-insights/interview-calls/queue", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const body = z.object({
    application_id: z.coerce.number().int().positive(),
    call_type: z.enum(["phone_screen", "structured_interview", "availability_check"]).default("phone_screen"),
    minutes_from_now: z.coerce.number().int().min(5).max(10080).default(30)
  }).parse(req.body || {});
  const application = getApplicationAiAutomationContext(body.application_id);
  if (!application) return res.status(404).json({ error: "Application not found for AI interview call." });
  if (!application.consent_flag) {
    return res.status(409).json({
      error: "Candidate consent is required before queuing an AI interview call.",
      code: "AI_INTERVIEW_CONSENT_REQUIRED"
    });
  }

  const createdAt = nowIso();
  const start = new Date(Date.now() + body.minutes_from_now * 60 * 1000);
  const end = new Date(start.getTime() + 20 * 60 * 1000);
  seedAiQuestionBankIfEmpty();
  const roleTitle = application.requisition_title || "General";
  const { questions, adaptive_plan: adaptivePlan } = buildAiInterviewQuestionSet(tenantId(req), roleTitle, body.call_type === "availability_check" ? 5 : 10);
  const handoff = buildScreeningHandoff(application, {
    preferred_timing_window: `AI voice ${body.call_type.replaceAll("_", " ")} scheduled at ${start.toISOString()}`
  });
  const callScript = [
    "Hello, this is the ACME Global Hub AI interview assistant.",
    `This is a consented ${body.call_type.replaceAll("_", " ")} for ${application.requisition_title}.`,
    "Your answers will be transcribed, evaluated against the role question bank, and reviewed by ACME Global Hub staff before any decision.",
    "Please answer each question with specific project examples, tools used, decisions taken, and measurable outcomes.",
    ...questions.map((question, index) => `Question ${index + 1}: ${question.question}`)
  ];
  const runId = insert(db, "ai_agent_runs", {
    tenant_id: tenantId(req),
    application_id: application.id,
    candidate_id: application.candidate_id,
    requisition_id: application.requisition_id,
    agent_type: "ai_technical_interview",
    channel: "voice_call",
    status: "AI Voice Call Queued",
    current_step: "voice_call_waiting_for_transcript",
    consent_status: "Verified",
    provider: agentProviderMode(),
    score: Number(application.score || 0),
    recommendation: "AI voice interview is queued. Transcript must be evaluated before recruiter or panel movement.",
    handoff_json: json({ ...handoff, question_set: questions, adaptive_plan: adaptivePlan, call_script: callScript }),
    compliance_json: json({
      consent_disclosure_required: true,
      time_box_minutes: 20,
      no_protected_questions: true,
      no_final_rejection_without_human: true,
      integrity_checks: ["voice_transcript_mapping", "answer_completeness", "human_review"],
      voice_call_ready: true
    }),
    metadata_json: json({
      delivery_mode: "voice_call",
      call_type: body.call_type,
      question_count: questions.length,
      adaptive_plan: adaptivePlan,
      role_title: roleTitle,
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      transcript_endpoint: null,
      candidate_fallback_link: null
    }),
    started_at: createdAt,
    updated_at: createdAt,
    completed_at: null
  });
  const interviewId = insert(db, "interviews", {
    application_id: application.id,
    type: body.call_type === "availability_check" ? "AI availability call" : "AI structured phone screen",
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: "AI voice call",
    location: application.phone_normalized || `ai-call://run/${runId}`,
    timezone: "Asia/Dubai",
    outcome: "AI call queued",
    meeting_link: aiInterviewLink(runId),
    created_at: createdAt
  });
  update(db, "ai_agent_runs", {
    metadata_json: json({
      ...parseJson(one("SELECT metadata_json FROM ai_agent_runs WHERE id = ?", runId)?.metadata_json, {}),
      interview_id: interviewId,
      transcript_endpoint: publicCapabilityPath(`/api/webhooks/ai-interview-calls/${runId}/transcript`, "ai-interview-call", runId),
      candidate_fallback_link: aiInterviewLink(runId)
    })
  }, "id = ?", [runId]);
  insert(db, "ai_agent_messages", {
    tenant_id: tenantId(req),
    run_id: runId,
    direction: "outbound",
    channel: "voice_call",
    role: "agent",
    message_type: "voice_call_script_prepared",
    content: callScript.join("\n"),
    metadata_json: json({ interview_id: interviewId, question_ids: questions.map((question) => question.id), transcript_endpoint: publicCapabilityPath(`/api/webhooks/ai-interview-calls/${runId}/transcript`, "ai-interview-call", runId) }),
    created_at: createdAt
  });
  const taskId = insert(db, "recruitment_tasks", {
    tenant_id: tenantId(),
    created_by: actorId(req),
    created_at: createdAt,
    updated_at: createdAt,
    title: `Review AI interview transcript: ${application.candidate_name}`,
    description: `${application.req_code} ${application.requisition_title} - AI voice call queued. Review transcript, consent, accommodation notes, and score before candidate movement.`,
    task_type: "AI interview transcript review",
    priority: "High",
    status: "Open",
    assigned_user_id: application.recruiter_id || actorId(req),
    due_at: new Date(end.getTime() + 24 * 60 * 60 * 1000).toISOString(),
    completed_at: null,
    related_entity_type: "interview",
    related_entity_id: interviewId,
    reminder_config_json: json({ channel: "in_app", cadence: "after_call", human_review_required: true })
  });
  insert(db, "application_events", {
    application_id: application.id,
    event_type: "ai_interview_call_queued",
    from_stage: application.stage,
    to_stage: "Interview",
    actor_user_id: actorId(req),
    notes: "AI interview call queued for structured screening. Human transcript review required before decision.",
    created_at: createdAt
  });
  notifyStaffUsers(tenantId(req), {
    title: "AI interview call queued",
    body: `${application.candidate_name} was moved into AI Interview Calls and the Interviews AI queue for ${application.req_code}.`,
    severity: "Info",
    entity_type: "interview",
    entity_id: interviewId,
    route: "/app/ai-interview-calls",
    created_at: createdAt
  });
  update(db, "applications", { stage: "Interview", updated_at: createdAt }, "id = ?", [application.id]);
  enqueue("interview", interviewId, "ai.interview_call.queued", {
    interview_id: interviewId,
    ai_agent_run_id: runId,
    application_id: application.id,
    candidate_id: application.candidate_id,
    call_type: body.call_type,
    scheduled_start: start.toISOString(),
    question_count: questions.length,
    transcript_endpoint: publicCapabilityPath(`/api/webhooks/ai-interview-calls/${runId}/transcript`, "ai-interview-call", runId),
    human_review_required: true
  });
  providerCallLog(req, {
    provider_key: "local-ai-voice",
    operation: "ai-interview-call.queue",
    status: "queued",
    latency_ms: 0,
    idempotency_key: `AI-CALL-${interviewId}`
  });
  recordAiUsage(db, {
    tenantId: tenantId(),
    feature: "ai.interview_call.queue",
    entityType: "application",
    entityId: application.id,
    model: "local-governed-voice-workflow",
    promptVersion: "ai-interview-call-workflow-v1",
    status: "completed",
    metadata: { interview_id: interviewId, task_id: taskId, call_type: body.call_type, human_review_required: true }
  });
  audit(req, "AIWorkbench", application.id, "ai_interview_call_queued", null, { interview_id: interviewId, task_id: taskId });
  res.status(201).json({
    interview: {
      id: interviewId,
      type: body.call_type,
      status: "AI call queued",
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      meeting_link: aiInterviewLink(runId)
    },
    run: {
      id: runId,
      status: "AI Voice Call Queued",
      current_step: "voice_call_waiting_for_transcript",
      candidate_fallback_link: aiInterviewLink(runId),
      transcript_endpoint: publicCapabilityPath(`/api/webhooks/ai-interview-calls/${runId}/transcript`, "ai-interview-call", runId)
    },
    call_script: callScript,
    questions,
    task: { id: taskId, status: "Open" },
    workflow: {
      current_gate: "Voice call transcript capture",
      next_gate: "Sales reviews submitted profile packet",
      dm_gate: "DM approval for exceptions or client-side release",
      human_review_required: true
    }
  });
});

app.post("/api/ai-insights/agents/whatsapp-screening/start", requireStaff, requireRole(...aiInsightsRoles), async (req, res) => {
  const body = z.object({
    application_id: z.coerce.number().int().positive(),
    language: z.enum(["English", "Arabic", "Hindi"]).default("English"),
    include_jd_pdf: z.boolean().optional().default(true)
  }).parse(req.body || {});
  const application = aiAgentApplicationContext(body.application_id);
  if (!application) return res.status(404).json({ error: "Application not found for WhatsApp screening agent." });
  if (!application.consent_flag) {
    return res.status(409).json({ error: "Candidate consent is required before WhatsApp screening.", code: "AI_AGENT_CONSENT_REQUIRED" });
  }
  const createdAt = nowIso();
  const provider = agentProviderMode();
  const handoff = buildScreeningHandoff(application, { preferred_timing_window: "Pending candidate reply" });
  const compliance = {
    consent_verified: true,
    stop_word_policy: "STOP closes the run immediately",
    whatsapp_24h_window: "template_required_after_24h",
    protected_attributes_excluded: true,
    automatic_rejection: false,
    human_handoff_triggers: ["candidate_request", "negotiation", "ambiguous_after_two_attempts", "out_of_scope_question"]
  };
  const runId = insert(db, "ai_agent_runs", {
    tenant_id: tenantId(req),
    application_id: application.id,
    candidate_id: application.candidate_id,
    requisition_id: application.requisition_id,
    agent_type: "whatsapp_screening",
    channel: "whatsapp",
    status: "Contacted",
    current_step: "outreach_sent",
    consent_status: "Verified",
    provider,
    score: Number(application.score || 0),
    recommendation: "Await candidate interest and resume/qualifier confirmation.",
    handoff_json: json(handoff),
    compliance_json: json(compliance),
    metadata_json: json({ language: body.language, include_jd_pdf: body.include_jd_pdf, template: "candidate_screening_outreach_v1" }),
    started_at: createdAt,
    updated_at: createdAt,
    completed_at: null
  });
  const message = [
    `Hi ${application.candidate_name}, ACME Global Hub is reaching out about ${application.requisition_title} (${application.req_code}).`,
    "Reply Interested, Not interested, or Need more details. You can reply STOP any time to opt out.",
    body.include_jd_pdf ? "The role summary and JD attachment are prepared for the approved template." : "The role summary is included in this message."
  ].join(" ");
  insert(db, "ai_agent_messages", {
    tenant_id: tenantId(req),
    run_id: runId,
    direction: "outbound",
    channel: "whatsapp",
    role: "agent",
    message_type: "template_outreach",
    content: message,
    metadata_json: json({ template: "candidate_screening_outreach_v1", language: body.language }),
    created_at: createdAt
  });
  insert(db, "application_events", {
    application_id: application.id,
    event_type: "ai_whatsapp_screening_started",
    from_stage: application.stage,
    to_stage: application.stage === "Applied" ? "Screening" : application.stage,
    actor_user_id: actorId(req),
    notes: "WhatsApp screening agent started with consent and human review guardrails.",
    created_at: createdAt
  });
  if (application.stage === "Applied") update(db, "applications", { stage: "Screening", updated_at: createdAt }, "id = ?", [application.id]);
  const outboxEventId = enqueue("ai_agent_run", runId, "ai.whatsapp_screening.started", { run_id: runId, application_id: application.id, candidate_id: application.candidate_id, provider, compliance, message });
  const deliveryStartedAt = Date.now();
  const deliveryAttempt = application.phone_normalized ? await createTwilioNotificationProvider().send({
    channel: "whatsapp",
    to: application.phone_normalized,
    body: message
  }).catch((error) => ({
    sent: false,
    provider: "twilio",
    channel: "whatsapp",
    error: error.message || "twilio_delivery_failed"
  })) : {
    sent: false,
    skipped: true,
    provider: "twilio",
    channel: "whatsapp",
    reason: "candidate_phone_missing"
  };
  providerCallLog(req, {
    provider_key: deliveryAttempt.provider || provider,
    operation: "ai-agent.whatsapp-screening.start",
    status: deliveryAttempt.sent ? "sent" : deliveryAttempt.skipped ? "queued_local" : "failed",
    latency_ms: Date.now() - deliveryStartedAt,
    idempotency_key: `AI-WS-${runId}`,
    error_code: deliveryAttempt.error || deliveryAttempt.reason || null
  });
  recordAiUsage(db, {
    tenantId: tenantId(req),
    feature: "ai.agent.whatsapp_screening.start",
    entityType: "application",
    entityId: application.id,
    model: provider,
    promptVersion: "acme-whatsapp-screening-agent-v1",
    status: "completed",
    metadata: { run_id: runId, language: body.language, human_review_required: true }
  });
  insert(db, "notifications", {
    tenant_id: tenantId(req),
    user_id: application.recruiter_id || actorId(req),
    title: `WhatsApp screening started: ${application.candidate_name}`,
    body: `${application.req_code} is now in AI screening. Candidate replies and handoff package will stay in AI Insights.`,
    severity: "Info",
    entity_type: "ai_agent_run",
    entity_id: runId,
    route: "/app/ai-insights#ai-recruitment-agents",
    read_at: null,
    created_at: createdAt
  });
  audit(req, "AIRecruitmentAgent", runId, "whatsapp_screening_started", null, { application_id: application.id, provider });
  res.status(201).json({
    run: { id: runId, status: "Contacted", current_step: "outreach_sent", provider },
    delivery: {
      channel: "whatsapp",
      mode: deliveryAttempt.provider || provider,
      status: deliveryAttempt.sent ? "sent" : deliveryAttempt.skipped ? "queued_local" : "failed",
      outbox_event_id: outboxEventId,
      provider_message_id: deliveryAttempt.sid || null,
      fallback_reason: deliveryAttempt.reason || deliveryAttempt.error || null,
      template: "candidate_screening_outreach_v1",
      recipient: maskPhone(application.phone_normalized)
    },
    message,
    handoff,
    compliance
  });
});

app.post("/api/ai-insights/agents/:runId/offer-slots", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  const body = z.object({
    date: z.string().optional(),
    duration_minutes: z.coerce.number().int().min(15).max(120).default(30)
  }).parse(req.body || {});
  const run = one("SELECT * FROM ai_agent_runs WHERE id = ? AND tenant_id = ? AND agent_type = 'whatsapp_screening'", params.runId, tenantId(req));
  if (!run) return res.status(404).json({ error: "WhatsApp screening run not found." });
  const application = run.application_id ? aiAgentApplicationContext(run.application_id) : null;
  if (!application) return res.status(404).json({ error: "Application context not found for this screening run." });
  const slots = nextAiScreeningSlots(application, { date: body.date, durationMinutes: body.duration_minutes });
  if (slots.length < 1) return res.status(409).json({ error: "No available recruiter slots found for the requested day." });
  const createdAt = nowIso();
  const handoff = { ...parseJson(run.handoff_json, {}), offered_slots: slots };
  const message = [
    `Please choose one ACME Global Hub recruiter discussion slot for ${application.requisition_title}:`,
    ...slots.map((slot, index) => `Slot ${index + 1}: ${slot.start_at} (${slot.timezone})`),
    "Reply with Slot 1, Slot 2, or Slot 3."
  ].join(" ");
  insert(db, "ai_agent_messages", {
    tenant_id: tenantId(req),
    run_id: run.id,
    direction: "outbound",
    channel: run.channel,
    role: "agent",
    message_type: "slot_offer",
    content: message,
    metadata_json: json({ slots, duration_minutes: body.duration_minutes }),
    created_at: createdAt
  });
  update(db, "ai_agent_runs", {
    status: "Awaiting Slot Selection",
    current_step: "slot_options_sent",
    recommendation: "Candidate has been offered three recruiter calendar slots.",
    handoff_json: json(handoff),
    updated_at: createdAt
  }, "id = ?", [run.id]);
  enqueue("ai_agent_run", run.id, "ai.whatsapp_screening.slots_offered", { run_id: run.id, slots });
  audit(req, "AIRecruitmentAgent", run.id, "slots_offered", { status: run.status }, { slots });
  res.json({ run: { id: run.id, status: "Awaiting Slot Selection", current_step: "slot_options_sent" }, message, slots });
});

app.post("/api/ai-insights/agents/:runId/reply", requireStaff, requireRole(...aiInsightsRoles), async (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  const body = z.object({
    message: z.string().min(1).max(2000),
    qualifier_updates: z.record(z.string(), z.any()).optional().default({})
  }).parse(req.body || {});
  const run = one("SELECT * FROM ai_agent_runs WHERE id = ? AND tenant_id = ?", params.runId, tenantId(req));
  if (!run) return res.status(404).json({ error: "Agent run not found." });
  const application = run.application_id ? aiAgentApplicationContext(run.application_id) : null;
  const createdAt = nowIso();
  const transition = aiScreeningTransitionForReply(run, body.message);
  let { status, currentStep, recommendation, classification } = transition;
  const faqResult = classification === "clarification" && application
    ? answerAiScreeningFaq(application, body.message)
    : null;
  if (faqResult?.answered) {
    status = "In Progress";
    currentStep = "faq_answered_continue_interest_check";
    recommendation = "Approved role knowledge-card answer sent. Await Interested, Not interested, STOP, or another role-specific question.";
  } else if (faqResult && !faqResult.answered) {
    recommendation = `${recommendation} Escalation reason: ${faqResult.escalation_reason}`;
  }
  const currentHandoff = parseJson(run.handoff_json, {});
  const selectedSlotIndex = classification === "slot_selection" ? parseSlotSelection(body.message) : null;
  const selectedSlot = selectedSlotIndex !== null ? currentHandoff.offered_slots?.[selectedSlotIndex] : null;
  if (classification === "slot_selection" && !selectedSlot) {
    status = "Clarification";
    currentStep = "slot_selection_needs_valid_option";
    recommendation = "Candidate selected a slot but no matching offered slot was found. Re-send three available options.";
  }
  const handoff = application
    ? { ...currentHandoff, ...buildScreeningHandoff(application, { ...currentHandoff?.qualifiers, ...body.qualifier_updates }), offered_slots: currentHandoff.offered_slots || [] }
    : currentHandoff;
  insert(db, "ai_agent_messages", {
    tenant_id: tenantId(req),
    run_id: run.id,
    direction: "inbound",
    channel: run.channel,
    role: "candidate",
    message_type: "candidate_reply",
    content: body.message,
    metadata_json: json({ qualifier_updates: body.qualifier_updates, classification }),
    created_at: createdAt
  });
  if (faqResult) {
    insert(db, "ai_agent_messages", {
      tenant_id: tenantId(req),
      run_id: run.id,
      direction: "outbound",
      channel: run.channel,
      role: "agent",
      message_type: faqResult.answered ? "approved_knowledge_card_answer" : "faq_escalation_acknowledgement",
      content: faqResult.answer,
      metadata_json: json({
        classification,
        answered_from_knowledge_card: faqResult.answered,
        escalation_reason: faqResult.escalation_reason,
        knowledge_card: faqResult.card
      }),
      created_at: createdAt
    });
  }
  update(db, "ai_agent_runs", {
    status,
    current_step: currentStep,
    recommendation,
    handoff_json: json(handoff),
    updated_at: createdAt,
    completed_at: ["Handoff Ready", "Closed", "Declined", "Escalated"].includes(status) ? createdAt : run.completed_at
  }, "id = ?", [run.id]);
  const taskId = ensureAiScreeningReviewTask({
    run,
    application,
    status,
    recommendation,
    actorUserId: actorId(req),
    source: "staff_reply"
  });
  const aiInterview = status === "Handoff Ready"
    ? await queueAiTechnicalInterviewFromScreening({
      req,
      application,
      screeningRun: { ...run, status },
      handoff,
      actorUserId: actorId(req),
      source: "staff_reply_handoff"
    })
    : null;
  const scheduledCall = selectedSlot
    ? bookAiScreeningSlot({
      run: { ...run, handoff_json: json(currentHandoff) },
      application,
      slot: selectedSlot,
      actorUserId: actorId(req),
      source: "staff_recorded_candidate_slot_selection"
    })
    : null;
  enqueue("ai_agent_run", run.id, "ai.whatsapp_screening.reply", { run_id: run.id, status, current_step: currentStep, classification, candidate_message: body.message, task_id: taskId, ai_interview_run_id: aiInterview?.id || null });
  if (["Handoff Ready", "Clarification", "Declined", "Closed", "Escalated"].includes(status)) {
    const ownerId = application?.recruiter_id || roleUserId(Number(run.tenant_id), ["Recruiter", "Admin"]) || actorId(req);
    insert(db, "notifications", {
      tenant_id: Number(run.tenant_id),
      user_id: ownerId,
      title: `AI screening update: ${application?.candidate_name || "Candidate"}`,
      body: status === "Handoff Ready"
        ? `${application?.req_code || "Candidate"} is interested. Handoff package is ready in AI Insights${taskId ? ` and recruiter task #${taskId}` : ""}.`
        : status === "Clarification"
          ? `${application?.req_code || "Candidate"} needs a recruiter clarification response${taskId ? ` in task #${taskId}` : ""}.`
        : status === "Escalated"
          ? `${application?.req_code || "Candidate"} needs human takeover after repeated ambiguous replies${taskId ? ` in task #${taskId}` : ""}.`
        : `${application?.req_code || "Candidate"} moved to ${status}: ${recommendation}`,
      severity: status === "Handoff Ready" ? "Info" : status === "Clarification" ? "Info" : "Warning",
      entity_type: "ai_agent_run",
      entity_id: run.id,
      route: taskId ? "/app/planner?view=tasks&filter=ai-screening" : "/app/ai-insights#ai-recruitment-agents",
      read_at: null,
      created_at: createdAt
    });
  }
  audit(req, "AIRecruitmentAgent", run.id, "whatsapp_screening_reply_recorded", { status: run.status }, { status, current_step: currentStep });
  res.json({ run: { id: run.id, status: scheduledCall ? "Call Scheduled" : status, current_step: scheduledCall ? "call_scheduled" : currentStep, recommendation }, handoff, faq: faqResult, scheduled_call: scheduledCall, task: taskId ? { id: taskId } : null, ai_interview: aiInterview });
});

app.post("/api/ai-insights/agents/:runId/nudge", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  const body = z.object({
    nudge_type: z.enum(["24h_follow_up", "72h_final", "interview_reminder_24h", "interview_reminder_1h"]).default("24h_follow_up")
  }).parse(req.body || {});
  const run = one(`
    SELECT ar.*, c.full_name AS candidate_name, c.phone_normalized, r.req_code, r.recruiter_id, p.title AS requisition_title
    FROM ai_agent_runs ar
    JOIN candidates c ON c.id = ar.candidate_id
    JOIN requisitions r ON r.id = ar.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE ar.id = ? AND ar.tenant_id = ?
  `, params.runId, tenantId(req));
  if (!run) return res.status(404).json({ error: "Agent run not found." });
  if (["Closed", "Declined", "Completed"].includes(run.status)) {
    return res.status(409).json({ error: "This agent run is already closed or completed." });
  }
  const createdAt = nowIso();
  const message = body.nudge_type === "72h_final"
    ? `Final reminder from ACME Global Hub about ${run.requisition_title}. Reply Interested, Need more details, Not interested, or STOP.`
    : body.nudge_type.startsWith("interview_reminder")
      ? `Reminder: your ACME Global Hub AI interview for ${run.requisition_title} is pending. Please complete it from your interview link.`
      : `Quick follow-up from ACME Global Hub about ${run.requisition_title}. Reply Interested, Need more details, Not interested, or STOP.`;
  insert(db, "ai_agent_messages", {
    tenant_id: tenantId(req),
    run_id: run.id,
    direction: "outbound",
    channel: run.channel,
    role: "agent",
    message_type: body.nudge_type,
    content: message,
    metadata_json: json({ phone: run.phone_normalized, template_guarded: true }),
    created_at: createdAt
  });
  update(db, "ai_agent_runs", {
    status: body.nudge_type === "72h_final" ? "Final Nudge Sent" : "Nudge Sent",
    current_step: body.nudge_type,
    updated_at: createdAt
  }, "id = ?", [run.id]);
  enqueue("ai_agent_run", run.id, "ai.agent.nudge.sent", { run_id: run.id, nudge_type: body.nudge_type, channel: run.channel, message });
  insert(db, "notifications", {
    tenant_id: tenantId(req),
    user_id: run.recruiter_id || actorId(req),
    title: `AI agent nudge sent: ${run.candidate_name}`,
    body: `${run.req_code} moved to ${body.nudge_type.replaceAll("_", " ")}. If no response follows, the run can be marked unresponsive.`,
    severity: "Info",
    entity_type: "ai_agent_run",
    entity_id: run.id,
    route: "/app/ai-insights#ai-recruitment-agents",
    read_at: null,
    created_at: createdAt
  });
  audit(req, "AIRecruitmentAgent", run.id, "nudge_sent", { status: run.status }, { status: body.nudge_type, nudge_type: body.nudge_type });
  res.json({ run: { id: run.id, status: body.nudge_type === "72h_final" ? "Final Nudge Sent" : "Nudge Sent", current_step: body.nudge_type }, message });
});

app.post("/api/ai-insights/agents/:runId/mark-unresponsive", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  const run = one(`
    SELECT *
    FROM ai_agent_runs
    WHERE id = ?
      AND tenant_id = ?
      AND agent_type = 'whatsapp_screening'
  `, params.runId, tenantId(req));
  if (!run) return res.status(404).json({ error: "WhatsApp screening run not found." });
  if (["Closed", "Declined", "Completed", "Escalated", "Handoff Ready"].includes(run.status)) {
    return res.status(409).json({ error: `This run is already ${run.status} and cannot be marked unresponsive.` });
  }
  const result = closeAiScreeningRunAsUnresponsive({ run, actorUserId: actorId(req), source: "ai_insights_manual_close" });
  if (result?.blocked) {
    return res.status(409).json({ error: result.message, code: result.code });
  }
  audit(req, "AIRecruitmentAgent", run.id, "whatsapp_screening_marked_unresponsive", { status: run.status }, result);
  res.json(result);
});

app.post("/api/ai-insights/agents/daily-digest", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const digest = buildAiAgentDailyDigest(tenantId(req));
  const createdAt = nowIso();
  const ownerId = roleUserId(tenantId(req), ["Recruiter", "Admin"]) || actorId(req);
  const body = [
    `${digest.totals.runs_updated} AI agent runs updated in the last 24 hours.`,
    `${digest.totals.handoff_ready} handoffs ready, ${digest.totals.scorecards_ready} scorecards ready, ${digest.totals.escalations} escalations.`,
    digest.latest_movements.length
      ? `Latest: ${digest.latest_movements.slice(0, 3).map((item) => `${item.req_code || "Run"} ${item.status}`).join("; ")}.`
      : "No movements in the current window."
  ].join(" ");
  const notificationId = insert(db, "notifications", {
    tenant_id: tenantId(req),
    user_id: ownerId,
    title: "AI recruitment agents daily digest",
    body,
    severity: digest.totals.escalations ? "Warning" : "Info",
    entity_type: "ai_agent_digest",
    entity_id: 0,
    route: "/app/ai-insights#ai-recruitment-agents",
    read_at: null,
    created_at: createdAt
  });
  enqueue("ai_agent_digest", notificationId, "ai.agent.daily_digest.created", {
    notification_id: notificationId,
    tenant_id: tenantId(req),
    digest
  });
  audit(req, "AIRecruitmentAgent", 0, "daily_digest_created", null, { notification_id: notificationId, totals: digest.totals });
  res.status(201).json({ notification: { id: notificationId, body }, digest });
});

app.post("/api/ai-insights/agents/question-bank/import", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const body = z.object({
    replace: z.boolean().optional().default(false),
    source_ref: z.string().trim().max(240).optional().default("AI recruitment agents question-bank import"),
    questions: z.array(z.object({
      role_title: z.string().trim().min(2).max(160),
      skill_theme: z.string().trim().min(2).max(160),
      difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
      question: z.string().trim().min(8).max(2000),
      answer_key: z.string().trim().min(2).max(4000),
      rubric: z.any().optional(),
      source_ref: z.string().trim().max(240).optional(),
      active: z.boolean().optional().default(true)
    })).min(1).max(1500)
  }).parse(req.body || {});
  const createdAt = nowIso();
  let inserted = 0;
  let updated = 0;
  db.exec("BEGIN");
  try {
    if (body.replace) {
      db.prepare("UPDATE ai_interview_question_bank SET active = 0, updated_at = ? WHERE tenant_id = ?").run(createdAt, tenantId(req));
    }
    body.questions.forEach((question) => {
      const existing = one(`
        SELECT id
        FROM ai_interview_question_bank
        WHERE tenant_id = ? AND lower(role_title) = lower(?) AND lower(skill_theme) = lower(?) AND lower(question) = lower(?)
        LIMIT 1
      `, tenantId(req), question.role_title, question.skill_theme, question.question);
      const values = {
        role_title: question.role_title,
        skill_theme: question.skill_theme,
        difficulty: question.difficulty,
        question: question.question,
        answer_key: question.answer_key,
        rubric_json: json(question.rubric || { scale: "1-5", human_review_required: true }),
        source_ref: question.source_ref || body.source_ref,
        active: question.active ? 1 : 0,
        updated_at: createdAt
      };
      if (existing) {
        update(db, "ai_interview_question_bank", values, "id = ? AND tenant_id = ?", [existing.id, tenantId(req)]);
        updated += 1;
      } else {
        insert(db, "ai_interview_question_bank", {
          tenant_id: tenantId(req),
          ...values,
          created_at: createdAt
        });
        inserted += 1;
      }
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  recordAiUsage(db, {
    tenantId: tenantId(req),
    feature: "ai.agent.question_bank.import",
    entityType: "ai_question_bank",
    entityId: 0,
    model: agentProviderMode(),
    promptVersion: "acme-question-bank-import-v1",
    status: "completed",
    metadata: { inserted, updated, replace: body.replace, source_ref: body.source_ref }
  });
  audit(req, "AIRecruitmentAgent", 0, "question_bank_imported", null, { inserted, updated, replace: body.replace });
  res.json({
    imported: inserted + updated,
    inserted,
    updated,
    question_bank: {
      active_questions: one("SELECT COUNT(*) AS count FROM ai_interview_question_bank WHERE tenant_id = ? AND active = 1", tenantId(req))?.count || 0,
      roles_covered: one("SELECT COUNT(DISTINCT role_title) AS count FROM ai_interview_question_bank WHERE tenant_id = ? AND active = 1", tenantId(req))?.count || 0
    }
  });
});

app.post("/api/ai-insights/agents/interview/start", requireStaff, requireRole(...aiInsightsRoles), async (req, res) => {
  const body = z.object({
    application_id: z.coerce.number().int().positive(),
    delivery_mode: z.enum(["web_link", "whatsapp"]).default("web_link"),
    duration_minutes: z.coerce.number().int().min(10).max(60).default(30)
  }).parse(req.body || {});
  const application = aiAgentApplicationContext(body.application_id);
  if (!application) return res.status(404).json({ error: "Application not found for AI interview agent." });
  if (!recruiterCanAccessRequisition(application.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "This candidate is assigned to another recruiter."));
  }
  if (application.stage === "Hired" || ["Hired", "Joined", "Client Submitted", "Submitted to Client", "Client Review"].includes(application.status)) {
    return res.status(409).json(apiError(req, "CANDIDATE_WORKFLOW_LOCKED", "This candidate is already in a locked final workflow state."));
  }
  if (!application.consent_flag) {
    return res.status(409).json({ error: "Candidate consent is required before AI interview.", code: "AI_INTERVIEW_CONSENT_REQUIRED" });
  }
  seedAiQuestionBankIfEmpty();
  const createdAt = nowIso();
  const roleTitle = application.requisition_title || "Recruiter";
  const { questions, adaptive_plan: adaptivePlan } = buildAiInterviewQuestionSet(tenantId(req), roleTitle, 10);
  const handoff = buildScreeningHandoff(application, { preferred_timing_window: `${body.duration_minutes} minute ${body.delivery_mode}` });
  const start = new Date(Date.now() + 30 * 60 * 1000);
  const end = new Date(start.getTime() + body.duration_minutes * 60 * 1000);
  const runId = insert(db, "ai_agent_runs", {
    tenant_id: tenantId(req),
    application_id: application.id,
    candidate_id: application.candidate_id,
    requisition_id: application.requisition_id,
    agent_type: "ai_technical_interview",
    channel: body.delivery_mode,
    status: "AI Interview Queued",
    current_step: "queued_before_panel_interview",
    consent_status: "Verified",
    provider: agentProviderMode(),
    score: Number(application.score || 0),
    recommendation: "Candidate must complete the AI technical interview before recruiter/panel interview movement.",
    handoff_json: json({ ...handoff, question_set: questions, adaptive_plan: adaptivePlan }),
    compliance_json: json({
      consent_disclosure_required: true,
      time_box_minutes: body.duration_minutes,
      no_protected_questions: true,
      no_final_rejection_without_human: true,
      integrity_checks: ["response_time", "paste_detection_web", "focus_loss", "resume_consistency"],
      queued_before_panel: true
    }),
    metadata_json: json({
      delivery_mode: body.delivery_mode,
      question_count: questions.length,
      adaptive_plan: adaptivePlan,
      role_title: roleTitle,
      requested_panel_type: "AI Insights technical interview",
      requested_panel_start: start.toISOString(),
      requested_panel_end: end.toISOString(),
      requested_mode: body.delivery_mode,
      requested_timezone: "Asia/Dubai"
    }),
    started_at: createdAt,
    updated_at: createdAt,
    completed_at: null
  });
  const interviewLink = aiInterviewLink(runId);
  const inviteMessage = composeAiInterviewInviteMessage(application, { runId, durationMinutes: body.duration_minutes, questionCount: questions.length });
  insert(db, "ai_agent_messages", {
    tenant_id: tenantId(req),
    run_id: runId,
    direction: "outbound",
    channel: body.delivery_mode,
    role: "agent",
    message_type: "interview_invite",
    content: inviteMessage,
    metadata_json: json({ question_ids: questions.map((q) => q.id) }),
    created_at: createdAt
  });
  const interviewId = insert(db, "interviews", {
    application_id: application.id,
    type: "AI Technical Screening",
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: body.delivery_mode === "whatsapp" ? "WhatsApp AI interview" : "AI web interview",
    location: body.delivery_mode === "web_link" ? interviewLink : application.phone_normalized || "WhatsApp",
    timezone: "Asia/Dubai",
    outcome: "AI Interview Queued",
    meeting_link: interviewLink,
    created_at: createdAt
  });
  const reminders = queueAiInterviewReminders({
    tenant: tenantId(req),
    createdBy: actorId(req),
    runId,
    interviewId,
    application,
    startAt: start.toISOString(),
    meetingLink: interviewLink,
    source: "ai_technical_interview_start"
  });
  const outboxEventId = enqueue("ai_agent_run", runId, "ai.technical_interview.queued_before_panel", { run_id: runId, interview_id: interviewId, application_id: application.id, question_count: questions.length, reminders });
  const delivery = await deliverAiInterviewInvite({
    req,
    application,
    runId,
    durationMinutes: body.duration_minutes,
    questionCount: questions.length,
    preferredChannel: body.delivery_mode,
    idempotencyKey: `AI-TI-${runId}`
  });
  recordAiUsage(db, {
    tenantId: tenantId(req),
    feature: "ai.agent.technical_interview.start",
    entityType: "application",
    entityId: application.id,
    model: agentProviderMode(),
    promptVersion: "acme-ai-technical-interview-agent-v1",
    status: "completed",
    metadata: { run_id: runId, interview_id: interviewId, question_count: questions.length, human_review_required: true }
  });
  audit(req, "AIRecruitmentAgent", runId, "technical_interview_started", null, { application_id: application.id, interview_id: interviewId });
  res.status(201).json({
    run: { id: runId, status: "AI Interview Queued", current_step: "queued_before_panel_interview" },
    delivery: {
      channel: delivery.channel,
      mode: delivery.mode,
      status: delivery.status,
      outbox_event_id: outboxEventId,
      provider_message_id: delivery.provider_message_id,
      fallback_reason: delivery.fallback_reason,
      recipient: delivery.recipient,
      link: delivery.link
    },
    interview: { id: interviewId, meeting_link: interviewLink },
    reminders,
    questions
  });
});

app.post("/api/ai-insights/agents/:runId/interview/submit", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  const body = z.object({
    answers: z.array(z.object({
      question_id: z.coerce.number().int().positive().optional(),
      question: z.string().min(2).max(1000),
      answer: z.string().min(1).max(4000),
      score: z.coerce.number().int().min(1).max(5).default(3)
    })).min(1).max(12),
    communication_score: z.coerce.number().int().min(1).max(5).default(3),
    integrity_flags: z.array(z.string()).optional().default([])
  }).parse(req.body || {});
  const run = one("SELECT * FROM ai_agent_runs WHERE id = ? AND tenant_id = ? AND agent_type = 'ai_technical_interview'", params.runId, tenantId(req));
  if (!run) return res.status(404).json({ error: "AI technical interview run not found." });
  const interview = one(`
    SELECT i.*
    FROM interviews i
    JOIN applications a ON a.id = i.application_id
    WHERE a.tenant_id = ? AND i.meeting_link = ?
    ORDER BY i.created_at DESC
    LIMIT 1
  `, tenantId(req), `/candidate/ai-interview/${run.id}`);
  if (!interview) return res.status(404).json({ error: "Linked AI interview session not found." });
  const evidence = enrichAiInterviewEvidence({
    tenantIdValue: tenantId(req),
    run,
    answers: body.answers.map((answer, index) => ({
      question_id: answer.question_id || null,
      sequence: index + 1,
      question: answer.question,
      answer_excerpt: answer.answer.slice(0, 500),
      score: answer.score,
      rationale: answer.score >= 4 ? "Strong practical answer" : answer.score === 3 ? "Adequate answer; verify depth with human reviewer" : "Weak or incomplete answer"
    })),
    integrityFlags: body.integrity_flags
  });
  const average = Math.round((evidence.answers.reduce((sum, answer) => sum + Number(answer.score || 0), 0) / evidence.answers.length) * 20);
  const technicalScore = Math.round(evidence.answers.reduce((sum, answer) => sum + Number(answer.score || 0), 0) / evidence.answers.length);
  const recommendation = average >= 75 && !evidence.integrity_flags.length
    ? "Proceed"
    : average >= 55
      ? "Hold for review"
      : "Not suitable - human confirmation required";
  const reportSummary = buildAiInterviewReportSummary({
    answers: evidence.answers,
    integrityFlags: evidence.integrity_flags,
    recommendation,
    compositePercent: average,
    communicationScore: body.communication_score
  });
  const criteria = {
    technical_score: technicalScore,
    communication_score: body.communication_score,
    composite_percent: average,
    integrity_flags: evidence.integrity_flags,
    answers: evidence.answers,
    follow_up_questions: evidence.follow_up_questions,
    adaptive_summary: evidence.adaptive_summary,
    report_summary: reportSummary,
    strengths: reportSummary.strengths,
    gaps: reportSummary.gaps,
    red_flags: reportSummary.red_flags,
    transcript_link: aiInterviewLink(run.id),
    recommendation,
    human_review_required: true,
    no_automatic_rejection: true
  };
  const createdAt = nowIso();
  const existing = one("SELECT id FROM scorecards WHERE interview_id = ? AND submitted_by_user_id = ?", interview.id, actorId(req));
  let scorecardId = existing?.id;
  if (scorecardId) {
    update(db, "scorecards", {
      criteria_json: json(criteria),
      overall: average,
      comments: `AI technical interview scorecard: ${recommendation}. Human review required before any final decision.`,
      submitted_at: createdAt
    }, "id = ?", [scorecardId]);
  } else {
    scorecardId = insert(db, "scorecards", {
      interview_id: interview.id,
      submitted_by_user_id: actorId(req),
      criteria_json: json(criteria),
      overall: average,
      comments: `AI technical interview scorecard: ${recommendation}. Human review required before any final decision.`,
      submitted_at: createdAt
    });
  }
  insert(db, "ai_agent_messages", {
    tenant_id: tenantId(req),
    run_id: run.id,
    direction: "inbound",
    channel: run.channel,
    role: "candidate",
    message_type: "technical_interview_answers",
    content: `Submitted ${body.answers.length} answers. Composite score ${average}%.`,
    metadata_json: json(criteria),
    created_at: createdAt
  });
  update(db, "ai_agent_runs", {
    status: "Completed",
    current_step: "scorecard_ready",
    score: average,
    recommendation,
    metadata_json: json({ ...parseJson(run.metadata_json, {}), scorecard_id: scorecardId, interview_id: interview.id }),
    updated_at: createdAt,
    completed_at: createdAt
  }, "id = ?", [run.id]);
  update(db, "interviews", { outcome: "AI scorecard ready" }, "id = ?", [interview.id]);
  insert(db, "application_events", {
    application_id: interview.application_id,
    event_type: "ai_technical_interview_scorecard_ready",
    from_stage: "Interview",
    to_stage: "Interview",
    actor_user_id: actorId(req),
    notes: `AI technical interview scorecard ready: ${average}% - ${recommendation}. Human review required.`,
    created_at: createdAt
  });
  enqueue("ai_agent_run", run.id, "ai.technical_interview.scorecard_ready", { run_id: run.id, interview_id: interview.id, scorecard_id: scorecardId, composite_percent: average, recommendation });
  audit(req, "AIRecruitmentAgent", run.id, "technical_interview_scorecard_ready", { status: run.status }, { status: "Completed", score: average, scorecard_id: scorecardId });
  res.json({ run: { id: run.id, status: "Completed", current_step: "scorecard_ready", score: average, recommendation }, scorecard: { id: scorecardId, interview_id: interview.id, overall: average, criteria } });
});

app.post("/api/ai-insights/agents/:runId/interview/decision", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
  const params = z.object({ runId: z.coerce.number().int().positive() }).parse(req.params);
  const body = z.object({
    decision: z.enum(["proceed", "hold", "not_suitable"]),
    notes: z.string().trim().max(1600).optional().default(""),
    send_candidate_message: z.boolean().optional().default(true)
  }).parse(req.body || {});
  const run = one(`
    SELECT ar.*, c.full_name AS candidate_name, c.email_normalized, c.phone_normalized,
           r.req_code, r.recruiter_id, p.title AS requisition_title
    FROM ai_agent_runs ar
    JOIN candidates c ON c.id = ar.candidate_id
    JOIN requisitions r ON r.id = ar.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE ar.id = ?
      AND ar.tenant_id = ?
      AND ar.agent_type = 'ai_technical_interview'
  `, params.runId, tenantId(req));
  if (!run) return res.status(404).json({ error: "AI technical interview run not found." });
  if (!(run.status === "Completed" || run.current_step === "scorecard_ready")) {
    return res.status(409).json({ error: "Human decision requires a completed AI interview scorecard first." });
  }
  const application = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", run.application_id, tenantId(req));
  if (!application) return res.status(404).json({ error: "Linked application not found." });
  const createdAt = nowIso();
  const previousMetadata = parseJson(run.metadata_json, {});
  const decisionLabels = {
    proceed: "Proceed to recruiter round",
    hold: "Hold for recruiter review",
    not_suitable: "Not suitable after human confirmation"
  };
  const nextStep = body.decision === "proceed"
    ? "human_confirmed_proceed_to_recruiter_round"
    : body.decision === "hold"
      ? "human_confirmed_hold_for_review"
      : "human_confirmed_not_suitable_closure_sent";
  const nextStatus = body.decision === "not_suitable" ? "Closed" : "Human Reviewed";
  const candidateMessage = body.decision === "not_suitable"
    ? `Thank you for completing the ACME Global Hub AI technical screen for ${run.requisition_title}. After human review of the full scorecard and role requirements, we will not be moving forward for this role. We appreciate your time and will keep your profile available for suitable future opportunities where consent allows.`
    : body.decision === "hold"
      ? `Thank you for completing the ACME Global Hub AI technical screen for ${run.requisition_title}. Your profile is under recruiter review and the team will update you once the review is complete.`
      : `Thank you for completing the ACME Global Hub AI technical screen for ${run.requisition_title}. Your profile has moved to the recruiter review round.`;

  db.exec("BEGIN");
  try {
    update(db, "ai_agent_runs", {
      status: nextStatus,
      current_step: nextStep,
      recommendation: decisionLabels[body.decision],
      metadata_json: json({
        ...previousMetadata,
        human_decision: {
          decision: body.decision,
          label: decisionLabels[body.decision],
          notes: body.notes,
          decided_by_user_id: actorId(req),
          decided_at: createdAt,
          candidate_message_sent: body.send_candidate_message
        }
      }),
      updated_at: createdAt,
      completed_at: run.completed_at || createdAt
    }, "id = ?", [run.id]);
    if (body.decision === "not_suitable") {
      update(db, "applications", { status: "Rejected", updated_at: createdAt }, "id = ?", [application.id]);
    } else if (body.decision === "proceed") {
      update(db, "applications", { status: "Active", stage: "HM Review", updated_at: createdAt }, "id = ?", [application.id]);
    } else {
      update(db, "applications", { status: "Hold", updated_at: createdAt }, "id = ?", [application.id]);
    }
    if (body.send_candidate_message) {
      insert(db, "ai_agent_messages", {
        tenant_id: tenantId(req),
        run_id: run.id,
        direction: "outbound",
        channel: run.channel || "web_link",
        role: "agent",
        message_type: body.decision === "not_suitable" ? "human_confirmed_closure" : "human_confirmed_status_update",
        content: candidateMessage,
        metadata_json: json({
          decision: body.decision,
          human_review_required_before_message: true,
          decided_by_user_id: actorId(req),
          notes: body.notes
        }),
        created_at: createdAt
      });
    }
    insert(db, "application_events", {
      application_id: application.id,
      event_type: "ai_interview_human_decision",
      from_stage: application.stage,
      to_stage: body.decision === "proceed" ? "HM Review" : application.stage,
      actor_user_id: actorId(req),
      notes: `${decisionLabels[body.decision]} for ${run.req_code}. ${body.notes || "No additional notes."}`,
      created_at: createdAt
    });
    insert(db, "notifications", {
      tenant_id: tenantId(req),
      user_id: run.recruiter_id || actorId(req),
      title: "AI interview human decision recorded",
      body: `${run.req_code} - ${run.candidate_name}: ${decisionLabels[body.decision]}. ${body.decision === "not_suitable" ? "Closure message was human-confirmed." : "Candidate status update recorded."}`,
      severity: body.decision === "not_suitable" ? "Warning" : "Info",
      entity_type: "ai_agent_run",
      entity_id: run.id,
      route: "/app/ai-insights#ai-recruitment-agents",
      read_at: null,
      created_at: createdAt
    });
    enqueue("ai_agent_run", run.id, "ai.technical_interview.human_decision", {
      run_id: run.id,
      application_id: application.id,
      decision: body.decision,
      candidate_message_sent: body.send_candidate_message
    });
    audit(req, "AIRecruitmentAgent", run.id, "technical_interview_human_decision", { status: run.status, current_step: run.current_step }, { decision: body.decision, nextStatus, nextStep });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  res.json({
    run: { id: run.id, status: nextStatus, current_step: nextStep, recommendation: decisionLabels[body.decision] },
    application: { id: application.id, status: body.decision === "not_suitable" ? "Rejected" : body.decision === "hold" ? "Hold" : "Active" },
    candidate_message: body.send_candidate_message ? candidateMessage : null
  });
});

app.post("/api/ai-insights/semantic-search", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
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
    configured_for_ai_provider_upgrade: integrationRuntimeStatus().bedrock.configured || integrationRuntimeStatus().openai.configured,
    results
  });
});

app.post("/api/ai-insights/resume-parsing/queue", requireStaff, requireRole(...aiInsightsRoles), (req, res) => {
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
    provider_key: "amazon-bedrock",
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
    provider_key: integrationRuntimeStatus().bedrock.configured ? "amazon-bedrock" : integrationRuntimeStatus().openai.configured ? "openai" : "local-ai",
    operation: "jd.optimize",
    status: ai.used ? "completed" : "fallback",
    latency_ms: 0,
    error_code: ai.used ? null : ai.reason
  });
  return normalizeJdOptimization({ title, skills, preferredSkills, summary, ai });
}

app.post("/api/ai-insights/jd-optimize", requireStaff, requireRole(...aiInsightsRoles), async (req, res) => {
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

app.post("/api/ai-insights/communication-draft", requireStaff, requireRole(...aiInsightsRoles), async (req, res) => {
  const body = z.object({
    candidate_id: z.coerce.number().int().positive().optional(),
    channel: z.enum(["email", "sms", "whatsapp"]).default("email"),
    purpose: z.enum(["interview_reminder", "rejection", "offer_follow_up", "agency_sla_follow_up"]).default("interview_reminder"),
    context: z.string().max(1500).optional().default("")
  }).parse(req.body);
  const candidatePurpose = body.purpose !== "agency_sla_follow_up";
  if (candidatePurpose && !body.candidate_id) {
    return res.status(422).json({ error: "Select a candidate before drafting candidate communication", code: "CANDIDATE_REQUIRED" });
  }
  const candidate = body.candidate_id
    ? candidateRows(roleFromReq(req)).find((item) => Number(item.id) === Number(body.candidate_id))
    : null;
  if (body.candidate_id && !candidate) {
    return res.status(404).json({ error: "Candidate not found in the current tenant and role scope", code: "CANDIDATE_NOT_FOUND" });
  }
  const greeting = candidate?.full_name ? `Dear ${candidate.full_name}, ` : "";
  const templates = {
    interview_reminder: `${greeting}thank you for your interest. Your interview is scheduled soon. Please confirm your availability and join on time using the provided meeting details.`,
    rejection: `${greeting}thank you for applying. After review, we will not move forward for this role. We appreciate your time and may contact you for future suitable opportunities where consent allows.`,
    offer_follow_up: `${greeting}we are following up on your offer documents. Please review the offer details and reply if you need clarification before the expiry date.`,
    agency_sla_follow_up: "Please share the qualified candidate submissions or update the open requisition status so we can protect the agreed SLA."
  };
  const fallback = {
    subject: body.purpose.replaceAll("_", " "),
    message: templates[body.purpose],
    compliance_checks: [candidate ? `Candidate selected: ${candidate.full_name}` : "Recipient context required before sending", "Consent must be valid before sending", "Recruiter must review and approve", "No sensitive personal data included"],
    send_allowed: false
  };
  const ai = await generateAssistantJson({
    operation: "candidate-communication-draft",
    system: "Draft compliant recruitment communication using approved HR tone. Do not send the message. Include consent and human-review checks.",
    payload: {
      ...body,
      candidate: candidate ? {
        id: candidate.id,
        full_name: candidate.full_name,
        current_designation: candidate.current_designation,
        applications: (candidate.applications || []).map((application) => ({ id: application.id, req_code: application.req_code, stage: application.stage }))
      } : null
    },
    fallback
  });
  providerCallLog(req, {
    provider_key: body.channel === "email" ? "smtp" : "twilio",
    operation: `communication.${body.channel}.draft`,
    status: ai.used ? "drafted" : "fallback",
    latency_ms: 0,
    error_code: ai.used ? null : ai.reason
  });
  audit(req, "AIWorkbench", body.candidate_id || 0, "communication_drafted", null, { candidate_id: body.candidate_id || null, channel: body.channel, purpose: body.purpose, ai_used: ai.used });
  res.json({
    ai_used: ai.used,
    model: ai.model || null,
    candidate: candidate ? { id: candidate.id, full_name: candidate.full_name, applications: candidate.applications || [] } : null,
    ...ai.result
  });
});

app.post("/api/ai-insights/analytics-copilot", requireStaff, requireRole(...aiInsightsRoles, "Finance"), async (req, res) => {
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
    provider_key: "amazon-bedrock",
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
      id: item.candidate.id,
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
  sales_approver_id: z.coerce.number().int().positive().optional(),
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

app.post("/api/requisitions", requireStaff, requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "TA Lead", "Hiring Manager", "Recruiter"), (req, res) => {
  const body = createRequisitionSchema.parse(req.body);
  const tenant = tenantId();
  const company = one("SELECT company_id FROM departments WHERE id = ?", body.department_id);
  const reqNumber = one("SELECT COUNT(*) + 70 AS n FROM requisitions").n;
  const approvalRoles = configuredRequisitionApprovalRoles();
  const salesApproverId = resolveSalesApprovalAssignment(req, tenant, body.sales_approver_id);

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
      approval_route: json(approvalRoles),
      required_skills_json: json(body.required_skills),
      nice_to_have_json: json(body.nice_to_have),
      jd_summary: body.jd_summary,
      created_at: nowIso(),
      updated_at: nowIso()
    });
    approvalRoles.forEach((role, index) => {
      insert(db, "requisition_approvals", {
        requisition_id: requisitionId,
        step_order: index + 1,
        approver_role: role,
        approver_user_id: role === "Sales - Business Development Manager" ? salesApproverId : null,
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

app.patch("/api/requisitions/:id", requireStaff, requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "TA Lead", "Hiring Manager"), (req, res) => {
  const body = createRequisitionSchema.parse(req.body);
  const requisition = one(`
    SELECT r.*, p.id AS position_id
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    WHERE r.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId());
  if (!requisition) return res.status(404).json({ error: "Requisition not found" });

  if (body.sales_approver_id && !["Admin", "Divisional Manager"].includes(approvalStageRole(roleFromReq(req)))) {
    return res.status(403).json({ error: "Only an administrator or divisional manager can reassign a Sales approval." });
  }
  if (body.sales_approver_id && !requisitionApproverUsers(requisition.tenant_id, "Sales - Business Development Manager", "u.id = ? AND lower(trim(u.full_name)) <> 'sudhir kakkat'", body.sales_approver_id).length) {
    return res.status(400).json({ error: "Select an active Sales approver." });
  }

  db.exec("BEGIN");
  try {
    one("SELECT id FROM requisitions WHERE id = ? AND tenant_id = ? FOR UPDATE", requisition.id, requisition.tenant_id);
    if (body.sales_approver_id) {
      db.prepare(`
        UPDATE requisition_approvals SET approver_user_id = ?
        WHERE requisition_id = ? AND approver_role IN ('Sales', 'Sales - Business Development Manager', 'Finance')
          AND status IN ('Pending', 'Waiting') AND decision_at IS NULL
      `).run(body.sales_approver_id, requisition.id);
    }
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
      sales_approver_id: body.sales_approver_id,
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

function documentProviderFor(storageProvider) {
  return createDocumentStorageProvider({
    ...process.env,
    DOCUMENT_STORAGE_PROVIDER: storageProvider,
    RMM_DOCUMENT_ROOT: applicantDocumentDir
  });
}

function safeDownloadName(fileName = "document") {
  return path.basename(fileName).replace(/[\r\n"]/g, "_") || "document";
}

function htmlEscape(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function contentTypeForDownload(fileName = "") {
  const extension = path.extname(fileName).toLowerCase();
  if (extension === ".pdf") return "application/pdf";
  if (extension === ".doc") return "application/msword";
  if (extension === ".docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (extension === ".txt") return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

function candidateDocumentStorageRef(document, metadata) {
  if (metadata?.storage_provider && metadata?.storage_path) {
    return { provider: metadata.storage_provider, storagePath: metadata.storage_path };
  }
  const blobId = String(document.blob_id || "");
  const schemeIndex = blobId.indexOf("://");
  if (schemeIndex > 0) {
    return {
      provider: blobId.slice(0, schemeIndex),
      storagePath: blobId.slice(schemeIndex + 3)
    };
  }
  if (blobId) return { provider: "local", storagePath: blobId };
  return null;
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

app.post("/api/requisitions/:id/service-requirement", requireStaff, requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "TA Lead", "Hiring Manager"), (req, res) => {
  const requisition = one(`
    SELECT r.*,
      p.title,
      p.grade,
      p.budget_min AS position_budget_min,
      p.budget_max AS position_budget_max,
      d.name AS department_name,
      l.city,
      l.country
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    JOIN departments d ON d.id = p.department_id
    JOIN locations l ON l.id = p.location_id
    WHERE r.id = ? AND r.tenant_id = ?
  `, req.params.id, tenantId(req));
  if (!requisition) return res.status(404).json({ error: "Requisition not found" });

  const existing = one(`
    SELECT sr.*, sc.name AS client_name
    FROM service_requirements sr
    JOIN service_clients sc ON sc.id = sr.service_client_id
    WHERE sr.tenant_id = ? AND sr.requisition_id = ?
      AND sr.requirement_code LIKE 'SVC-REQ-%'
    ORDER BY sr.updated_at DESC, sr.id DESC
    LIMIT 1
  `, tenantId(req), requisition.id);
  if (existing) {
    return res.json({
      service_requirement: existing,
      reused: true,
      route: "/app/client-requirements",
      message: `${existing.requirement_code} is already linked to ${requisition.req_code}.`
    });
  }

  function nextServiceCode(table, column, prefix) {
    const row = one(`
      SELECT ${column} AS code
      FROM ${table}
      WHERE tenant_id = ? AND ${column} LIKE ?
      ORDER BY id DESC
      LIMIT 1
    `, tenantId(req), `${prefix}-%`);
    const number = row?.code?.match(/(\d+)$/)?.[1];
    return `${prefix}-${String((number ? Number(number) : 0) + 1).padStart(4, "0")}`;
  }

  db.exec("BEGIN");
  try {
    let client = one(`
      SELECT *
      FROM service_clients
      WHERE tenant_id = ? AND status IN ('Active','Prospect')
      ORDER BY CASE WHEN client_code LIKE 'SAMPLE-CLI-%' THEN 0 ELSE 1 END, id
      LIMIT 1
    `, tenantId(req));
    if (!client) {
      const clientId = insert(db, "service_clients", {
        tenant_id: tenantId(req),
        client_code: nextServiceCode("service_clients", "client_code", "SVC-CLI"),
        name: "ACME Global Hub Client Services Sample",
        industry: "Enterprise technology services",
        region: "GCC / MEA",
        client_type: "Corporate Client",
        primary_contact_name: "Client Services Desk",
        primary_contact_email: "client.services@example.com",
        primary_contact_phone: "+971500000000",
        status: "Active",
        notes: "Auto-created as the default client-side bridge for internal requisitions.",
        metadata_json: json({ bridge_default: true }),
        created_by: actorId(req),
        created_at: nowIso(),
        updated_at: nowIso()
      });
      client = one("SELECT * FROM service_clients WHERE id = ?", clientId);
    }

    const contractId = insert(db, "service_contracts", {
      tenant_id: tenantId(req),
      service_client_id: client.id,
      contract_code: nextServiceCode("service_contracts", "contract_code", "SVC-CON"),
      fee_model: "contingency",
      fee_percentage: 12,
      currency: requisition.currency || "AED",
      replacement_days: 60,
      payment_terms_days: 30,
      start_date: nowIso().slice(0, 10),
      end_date: null,
      status: "Draft",
      rate_card_json: json({
        source: "internal_requisition_bridge",
        requirement_specific: true,
        source_requisition_id: requisition.id,
        source_requisition_code: requisition.req_code,
        default_success_fee_percentage: 12
      }),
      terms_json: json({
        approval_required: true,
        invoice_trigger: "placement_joined",
        billing_contact_ready: false,
        sla_ready: false,
        requirement_specific: true
      }),
      created_by: actorId(req),
      created_at: nowIso(),
      updated_at: nowIso()
    });
    const contract = one("SELECT * FROM service_contracts WHERE id = ?", contractId);

    const requirementCode = nextServiceCode("service_requirements", "requirement_code", "SVC-REQ");
    const requirementId = insert(db, "service_requirements", {
      tenant_id: tenantId(req),
      service_client_id: client.id,
      service_contract_id: contract.id,
      requisition_id: requisition.id,
      requirement_code: requirementCode,
      title: requisition.title,
      department: requisition.department_name,
      location: [requisition.city, requisition.country].filter(Boolean).join(", "),
      headcount: requisition.openings || 1,
      priority: requisition.sla_health === "At Risk" ? "High" : "Medium",
      status: "Approved for Recruitment",
      required_skills_json: requisition.required_skills_json || json([]),
      experience_level: requisition.grade || "G6",
      work_mode: requisition.work_mode || "Hybrid",
      budget_min: requisition.budget_min || requisition.position_budget_min,
      budget_max: requisition.budget_max || requisition.position_budget_max,
      currency: requisition.currency || contract.currency || "AED",
      target_start_date: requisition.target_start_date,
      fulfillment_strategy_json: json({
        source: "internal_requisition_bridge",
        source_requisition_code: requisition.req_code,
        actions: ["assign_recruiter", "submit_shortlist", "client_decision", "placement_finance"]
      }),
      risk_summary_json: json({
        sla_health: requisition.sla_health,
        bridge_created_at: nowIso(),
        note: "Created from the recruitment-side requisition workspace."
      }),
      created_by: actorId(req),
      created_at: nowIso(),
      updated_at: nowIso()
    });

    update(db, "service_contracts", {
      terms_json: json({
        approval_required: true,
        invoice_trigger: "placement_joined",
        billing_contact_ready: false,
        sla_ready: false,
        requirement_specific: true,
        linked_service_requirement_id: requirementId,
        linked_requirement_code: requirementCode
      }),
      updated_at: nowIso()
    }, "id = ?", [contract.id]);

    insert(db, "service_requirement_events", {
      tenant_id: tenantId(req),
      service_requirement_id: requirementId,
      previous_status: null,
      new_status: "Approved for Recruitment",
      event_type: "internal_requisition_linked",
      reason: `${requisition.req_code} was sent to Client Requirements from the recruitment workspace.`,
      actor_user_id: actorId(req),
      correlation_id: req.correlationId || null,
      metadata_json: json({ requisition_id: requisition.id, requisition_code: requisition.req_code, client_id: client.id, contract_id: contract.id }),
      created_at: nowIso()
    });

    audit(req, "ServiceRequirement", requirementId, "created.from_requisition", null, {
      requirement_code: requirementCode,
      requisition_id: requisition.id,
      requisition_code: requisition.req_code,
      client_id: client.id,
      contract_id: contract.id
    });
    enqueue("service_requirement", requirementId, "service_requirement.created_from_requisition", {
      requirementId,
      requisitionId: requisition.id,
      requirementCode,
      requisitionCode: requisition.req_code
    });

    const created = one(`
      SELECT sr.*, sc.name AS client_name
      FROM service_requirements sr
      JOIN service_clients sc ON sc.id = sr.service_client_id
      WHERE sr.id = ?
    `, requirementId);
    db.exec("COMMIT");
    res.status(201).json({
      service_requirement: created,
      reused: false,
      route: "/app/client-requirements",
      message: `${requirementCode} created and linked to ${requisition.req_code}.`
    });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.post("/api/requisitions/:id/repost", requireStaff, requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "TA Lead", "Hiring Manager"), (req, res) => {
  const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
  if (!requisition) return res.status(404).json({ error: "Requisition not found" });
  db.exec("BEGIN");
  try {
    one("SELECT id FROM requisitions WHERE id = ? AND tenant_id = ? FOR UPDATE", requisition.id, requisition.tenant_id);
    const approvals = all("SELECT * FROM requisition_approvals WHERE requisition_id = ? ORDER BY step_order", requisition.id);
    if (!approvals.length) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "Approval route is not configured for this requisition" });
    }
    approvals.forEach((approval, index) => {
      let salesAssignee = null;
      if (requisitionStepRole(approval.approver_role) === "Sales - Business Development Manager") {
        if (!approval.decision_at) {
          salesAssignee = approval.approver_user_id;
        } else {
          const decision = one(`
            SELECT after_json FROM audit_logs
            WHERE tenant_id = ? AND entity = 'Requisition' AND entity_id = ? AND action = 'approval.decided'
              AND CAST(json_extract(after_json, '$.approval_id') AS TEXT) = CAST(? AS TEXT)
            ORDER BY created_at DESC, id DESC LIMIT 1
          `, requisition.tenant_id, requisition.id, approval.id);
          salesAssignee = parseJson(decision?.after_json, {})?.assigned_approver_user_id || null;
        }
      }
      update(db, "requisition_approvals", {
        status: index === 0 ? "Pending" : "Waiting",
        decision_at: null,
        approver_user_id: salesAssignee,
        comments: "Re-routed through the approval workflow after requisition update."
      }, "id = ?", [approval.id]);
    });

    update(db, "requisitions", {
      status: "Pending Approval",
      updated_at: nowIso()
    }, "id = ?", [requisition.id]);

    audit(req, "Requisition", requisition.id, "approval.rerouted", { ...requisition, approvals }, {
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

app.post("/api/requisitions/:id/approve", requireStaff, (req, res) => {
  const body = z.object({
    decision: z.enum(["Approved", "Rejected"]),
    comments: z.string().trim().max(1000).optional().or(z.literal(""))
  }).parse(req.body || {});
  db.exec("BEGIN");
  try {
    const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ? FOR UPDATE", req.params.id, tenantId());
    if (!requisition) {
      db.exec("ROLLBACK");
      return res.status(404).json({ error: "Requisition not found" });
    }
    const pending = one(`
      SELECT * FROM requisition_approvals
      WHERE requisition_id = ? AND status = 'Pending'
      ORDER BY step_order, id LIMIT 1
    `, requisition.id);
    if (!pending || !canDecideRequisitionStep(requisition, pending, roleFromReq(req), actorId(req))) {
      db.exec("ROLLBACK");
      if (!pending) return res.status(409).json({ error: "No pending approval step is available for this requisition" });
      return res.status(403).json(apiError(req, "REQUISITION_APPROVAL_NOT_ASSIGNED", "Only an authorized approver assigned to this stage can decide it."));
    }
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
      assigned_approver_user_id: pending.approver_user_id,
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

app.post("/api/requisitions/:id/approval/undo", requireStaff, (req, res) => {
  const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
  if (!requisition) return res.status(404).json({ error: "Requisition not found" });
  db.exec("BEGIN");
  try {
    one("SELECT id FROM requisitions WHERE id = ? AND tenant_id = ? FOR UPDATE", requisition.id, requisition.tenant_id);
    const decisionAudit = one(`
      SELECT * FROM audit_logs
      WHERE tenant_id = ? AND entity = 'Requisition' AND entity_id = ? AND action = 'approval.decided'
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `, tenantId(), requisition.id);
    const decidedAt = Date.parse(decisionAudit?.created_at || "");
    if (!Number.isFinite(decidedAt) || Date.now() - decidedAt > 5 * 60 * 1000) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "This decision can only be undone within five minutes.", code: "REQUISITION_APPROVAL_UNDO_WINDOW_EXPIRED" });
    }

    const decision = parseJson(decisionAudit.after_json, {});
    const previous = parseJson(decisionAudit.before_json, {});
    const approvalId = Number(decision.approval_id || 0);
    if (!approvalId) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "The approval decision cannot be restored.", code: "REQUISITION_APPROVAL_UNDO_EVIDENCE_MISSING" });
    }
    const decidedStep = one("SELECT * FROM requisition_approvals WHERE id = ? AND requisition_id = ?", approvalId, requisition.id);
    if (!decidedStep?.decision_at || String(decidedStep.approver_user_id) !== String(actorId(req))
      || !canDecideRequisitionStep(requisition, { ...decidedStep, status: "Pending", decision_at: null }, roleFromReq(req), actorId(req))) {
      db.exec("ROLLBACK");
      return res.status(403).json(apiError(req, "REQUISITION_APPROVAL_NOT_ASSIGNED", "Only the assigned approver who recorded this decision can undo it."));
    }
    const laterDecision = one("SELECT id FROM requisition_approvals WHERE requisition_id = ? AND step_order > ? AND decision_at IS NOT NULL LIMIT 1", requisition.id, decidedStep.step_order);
    if (laterDecision) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "A later approval step has already been decided." });
    }
    update(db, "requisition_approvals", {
      status: "Pending",
      decision_at: null,
      approver_user_id: decision.assigned_approver_user_id || null,
      comments: "Decision undone by the Divisional Manager within five minutes."
    }, "id = ?", [decidedStep.id]);
    update(db, "requisition_approvals", { status: "Waiting" }, `
      requisition_id = ? AND step_order > ? AND status = 'Pending'
    `, [requisition.id, decidedStep.step_order]);
    const restoredStatus = previous.status || "Pending Approval";
    update(db, "requisitions", { status: restoredStatus, updated_at: nowIso() }, "id = ?", [requisition.id]);
    audit(req, "Requisition", requisition.id, "approval.undone", requisition, { approval_id: decidedStep.id, status: restoredStatus });
    enqueue("requisition", requisition.id, "requisition.approval.undone", { requisitionId: requisition.id, approvalId: decidedStep.id, status: restoredStatus });
    db.exec("COMMIT");
    res.json(requisitionDetail(requisition.id, roleFromReq(req)));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.get("/api/interview-scheduling-options", requireStaff, (req, res) => {
  const tenant = tenantId(req);
  const scope = interviewWorkflowScopeClause("r", roleFromReq(req), "a");
  const applications = all(`
    SELECT a.id, c.full_name AS candidate_name, r.req_code, p.title AS requisition_title
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE a.tenant_id = ? AND r.tenant_id = ? AND c.directory_archived_at IS NULL
      AND a.status NOT IN ('Hired', 'Joined', 'Rejected', 'Closed', 'Withdrawn')
      ${scope.sql}
    ORDER BY c.full_name, r.req_code, a.id
  `, tenant, tenant, ...scope.params);
  const activeStaffIds = new Set(activeStaffNotificationRecipients(tenant).map((user) => Number(user.id)));
  const interviewers = all("SELECT id, full_name FROM users WHERE tenant_id = ? ORDER BY full_name", tenant)
    .filter((user) => activeStaffIds.has(Number(user.id)));
  res.json({ applications, interviewers });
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
  if (!recruiterCanAccessRequisition(application.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Recruiters can only schedule interviews for assigned requisitions."));
  }
  const scheduleContext = one(`
    SELECT c.full_name AS candidate_name, r.req_code, p.title AS requisition_title
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE a.id = ? AND a.tenant_id = ?
  `, application.id, tenantId());
  const panelistIds = [...new Set(body.panelist_user_ids)];
  if (panelistIds.length) {
    const activeStaffIds = new Set(activeStaffNotificationRecipients(tenantId(req)).map((user) => Number(user.id)));
    if (panelistIds.some((id) => !activeStaffIds.has(id))) {
      return res.status(400).json({ error: "Select active interviewers from your organization." });
    }
  }
  const start = new Date(body.scheduled_start);
  if (!Number.isFinite(start.getTime())) return res.status(400).json({ error: "Enter a valid interview start time." });
  const end = new Date(start.getTime() + body.duration_minutes * 60000);
  const scheduledCreatedAt = nowIso();
  const scheduledInterviewId = insert(db, "interviews", {
    application_id: body.application_id,
    type: body.type,
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: body.mode,
    location: body.mode,
    timezone: body.timezone,
    outcome: "Scheduled",
    meeting_link: null,
    created_at: scheduledCreatedAt
  });
  panelistIds.forEach((userId) => {
    insert(db, "interview_panelists", { interview_id: scheduledInterviewId, user_id: userId, role_label: "Panelist" });
  });
  if (application.stage !== "Interview") {
    update(db, "applications", { stage: "Interview", updated_at: scheduledCreatedAt }, "id = ?", [application.id]);
  }
  audit(req, "Interview", scheduledInterviewId, "scheduled", null, { ...body, destination: "Scheduled" });
  insert(db, "notifications", {
    tenant_id: tenantId(req),
    user_id: actorId(req),
    title: "Candidate moved to scheduled interviews",
    body: `${scheduleContext?.candidate_name || "Candidate"} was added to the Scheduled queue for ${scheduleContext?.req_code || "the linked requisition"}. Choose AI interview or another outcome from Interview Management.`,
    severity: "Info",
    entity_type: "interview",
    entity_id: scheduledInterviewId,
    route: `/app/interviews/${scheduledInterviewId}`,
    read_at: null,
    created_at: scheduledCreatedAt
  });
  enqueue("interview", scheduledInterviewId, "interview.scheduled", {
    interviewId: scheduledInterviewId,
    application_id: application.id,
    destination: "Scheduled",
    mode: body.mode
  });
  return res.status(201).json({
    ...requisitionDetail(application.requisition_id, roleFromReq(req)),
    created_interview_id: scheduledInterviewId,
    interview_destination: "Scheduled"
  });
  /* Legacy AI-first implementation retained below for migration reference;
     explicit AI movement is handled through the schedule update action. */
  const agentApplication = aiAgentApplicationContext(application.id);
  if (!agentApplication) return res.status(404).json({ error: "Application context not found for AI interview queue" });
  seedAiQuestionBankIfEmpty();
  const createdAt = nowIso();
  const { questions, adaptive_plan: adaptivePlan } = buildAiInterviewQuestionSet(tenantId(req), agentApplication.requisition_title || scheduleContext?.requisition_title || "General", 10);
  const handoff = buildScreeningHandoff(agentApplication, {
    preferred_timing_window: `${body.duration_minutes} minute AI interview before panel scheduling`
  });
  const aiRunId = insert(db, "ai_agent_runs", {
    tenant_id: tenantId(req),
    application_id: application.id,
    candidate_id: application.candidate_id,
    requisition_id: application.requisition_id,
    agent_type: "ai_technical_interview",
    channel: "web_link",
    status: "AI Interview Queued",
    current_step: "queued_before_panel_interview",
    consent_status: agentApplication.consent_flag ? "Verified" : "Pending",
    provider: agentProviderMode(),
    score: Number(application.score || 0),
    recommendation: "Candidate must complete the AI technical interview before recruiter/panel interview movement.",
    handoff_json: json({ ...handoff, question_set: questions, adaptive_plan: adaptivePlan }),
    compliance_json: json({
      consent_disclosure_required: true,
      time_box_minutes: body.duration_minutes,
      no_protected_questions: true,
      no_final_rejection_without_human: true,
      integrity_checks: ["response_time", "paste_detection_web", "focus_loss", "resume_consistency"],
      queued_before_panel: true
    }),
    metadata_json: json({
      delivery_mode: "web_link",
      question_count: questions.length,
      adaptive_plan: adaptivePlan,
      role_title: agentApplication.requisition_title || scheduleContext?.requisition_title || "General",
      requested_panel_type: body.type,
      requested_panel_start: start.toISOString(),
      requested_panel_end: end.toISOString(),
      requested_mode: body.mode,
      requested_timezone: body.timezone
    }),
    started_at: createdAt,
    updated_at: createdAt,
    completed_at: null
  });
  const interviewId = insert(db, "interviews", {
    application_id: body.application_id,
    type: "AI Technical Screening",
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: "AI web interview",
    location: `/candidate/ai-interview/${aiRunId}`,
    timezone: body.timezone,
    outcome: "AI Interview Queued",
    meeting_link: `/candidate/ai-interview/${aiRunId}`,
    created_at: createdAt
  });
  body.panelist_user_ids.forEach((userId) => {
    insert(db, "interview_panelists", { interview_id: interviewId, user_id: userId, role_label: "Panelist" });
  });
  if (application.stage !== "Interview") {
    update(db, "applications", { stage: "Interview", updated_at: nowIso() }, "id = ?", [application.id]);
  }
  audit(req, "Interview", interviewId, "scheduled", null, body);
  insert(db, "notifications", {
    tenant_id: tenantId(req),
    user_id: actorId(req),
    title: "Candidate queued for AI interview",
    body: `${scheduleContext?.candidate_name || "Candidate"} was queued for AI technical screening before panel scheduling for ${scheduleContext?.req_code || "the linked requisition"}.`,
    severity: "Info",
    entity_type: "interview",
    entity_id: interviewId,
    route: `/app/interviews/${interviewId}`,
    read_at: null,
    created_at: nowIso()
  });
  insert(db, "ai_agent_messages", {
    tenant_id: tenantId(req),
    run_id: aiRunId,
    direction: "outbound",
    channel: "web_link",
    role: "agent",
    message_type: "interview_invite",
    content: `AI technical interview is queued for ${scheduleContext?.candidate_name || "candidate"}. Complete this before panel interview scheduling proceeds.`,
    metadata_json: json({ question_ids: questions.map((q) => q.id), interview_id: interviewId }),
    created_at: createdAt
  });
  enqueue("ai_agent_run", aiRunId, "ai.technical_interview.queued_before_panel", { run_id: aiRunId, interview_id: interviewId, application_id: application.id, question_count: questions.length });
  enqueue("interview", interviewId, "interview.ai_technical_screening.queued", { interviewId, aiRunId, provider: agentProviderMode() });
  recordAiUsage(db, {
    tenantId: tenantId(req),
    feature: "ai.agent.technical_interview.queued_from_interviews",
    entityType: "application",
    entityId: application.id,
    model: agentProviderMode(),
    promptVersion: "acme-ai-technical-interview-agent-v1",
    status: "completed",
    metadata: { run_id: aiRunId, interview_id: interviewId, question_count: questions.length, human_review_required: true }
  });
  res.status(201).json({
    ...requisitionDetail(application.requisition_id, roleFromReq(req)),
    created_interview_id: interviewId,
    ai_interview_run_id: aiRunId,
    ai_interview_link: aiInterviewLink(aiRunId)
  });
});

app.patch("/api/interviews/:id/schedule", requireStaff, (req, res) => {
  const body = z.object({
    application_id: z.coerce.number(),
    type: z.string().min(3),
    scheduled_start: z.string().min(8),
    duration_minutes: z.coerce.number().min(15).max(240).default(60),
    mode: z.string().default("Teams"),
    timezone: z.string().default("Asia/Dubai"),
    panelist_user_ids: z.array(z.coerce.number()).default([]),
    reschedule_only: z.boolean().default(false)
  }).parse(req.body);
  const interview = one("SELECT * FROM interviews WHERE id = ?", req.params.id);
  if (!interview) return res.status(404).json({ error: "Interview not found" });
  const application = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", body.application_id, tenantId());
  if (!application || Number(application.id) !== Number(interview.application_id)) {
    return res.status(404).json({ error: "Application not found for this interview" });
  }
  if (!recruiterCanAccessRequisition(application.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Recruiters can only schedule interviews for assigned requisitions."));
  }
  const scheduleContext = one(`
    SELECT c.full_name AS candidate_name, r.req_code, p.title AS requisition_title
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE a.id = ? AND a.tenant_id = ?
  `, application.id, tenantId());
  const start = new Date(body.scheduled_start);
  const end = new Date(start.getTime() + body.duration_minutes * 60000);
  if (!Number.isFinite(start.getTime())) return res.status(400).json({ error: "Enter a valid interview start time." });
  if (body.reschedule_only && !interviewRows(roleFromReq(req), { interviewId: interview.id, limit: 1 }).length) {
    return res.status(404).json({ error: "Interview not found" });
  }
  if (body.reschedule_only && !["Scheduled", "Feedback due"].includes(interview.outcome)) {
    return res.status(409).json({ error: "This interview can no longer be rescheduled." });
  }
  if (!req.body?.queue_ai) {
    update(db, "interviews", {
      type: body.type,
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      mode: body.mode,
      location: body.reschedule_only && body.mode === interview.mode ? interview.location : body.mode,
      timezone: body.timezone,
      outcome: "Scheduled",
      meeting_link: body.reschedule_only && body.mode === interview.mode ? interview.meeting_link : null
    }, "id = ?", [interview.id]);
    if (body.reschedule_only) {
      const meeting = linkedInterviewMeeting(req, interview);
      if (meeting) {
        meetingService.rescheduleMeeting(req, meeting.id, {
          start_at: start.toISOString(), end_at: end.toISOString(), timezone: body.timezone
        });
      }
    } else {
      update(db, "applications", { stage: "Interview", updated_at: nowIso() }, "id = ?", [application.id]);
    }
    audit(req, "Interview", interview.id, "rescheduled", interview, { ...body, destination: "Scheduled" });
    enqueue("interview", interview.id, "interview.rescheduled", {
      interviewId: interview.id,
      application_id: application.id,
      destination: "Scheduled",
      mode: body.mode
    });
    return res.json({
      ...requisitionDetail(application.requisition_id, roleFromReq(req)),
      updated_interview_id: interview.id,
      interview_destination: "Scheduled"
    });
  }
  const existingAiRunId = String(interview.meeting_link || interview.location || "").match(/\/candidate\/ai-interview\/(\d+)/)?.[1];
  let aiRunId = existingAiRunId
    ? one("SELECT id FROM ai_agent_runs WHERE id = ? AND application_id = ? AND agent_type = 'ai_technical_interview'", Number(existingAiRunId), application.id)?.id
    : null;
  const agentApplication = aiAgentApplicationContext(application.id);
  if (!agentApplication) return res.status(404).json({ error: "Application context not found for AI interview queue" });
  seedAiQuestionBankIfEmpty();
  const createdAt = nowIso();
  const { questions, adaptive_plan: adaptivePlan } = buildAiInterviewQuestionSet(tenantId(req), agentApplication.requisition_title || scheduleContext?.requisition_title || "General", 10);
  const handoff = buildScreeningHandoff(agentApplication, {
    preferred_timing_window: `${body.duration_minutes} minute AI interview before panel scheduling`
  });
  const aiRunValues = {
    status: "AI Interview Queued",
    current_step: "queued_before_panel_interview",
    consent_status: agentApplication.consent_flag ? "Verified" : "Pending",
    provider: agentProviderMode(),
    score: Number(application.score || 0),
    recommendation: "Candidate must complete the AI technical interview before recruiter/panel interview movement.",
    handoff_json: json({ ...handoff, question_set: questions, adaptive_plan: adaptivePlan }),
    compliance_json: json({
      consent_disclosure_required: true,
      time_box_minutes: body.duration_minutes,
      no_protected_questions: true,
      no_final_rejection_without_human: true,
      integrity_checks: ["response_time", "paste_detection_web", "focus_loss", "resume_consistency"],
      queued_before_panel: true
    }),
    metadata_json: json({
      delivery_mode: "web_link",
      question_count: questions.length,
      adaptive_plan: adaptivePlan,
      role_title: agentApplication.requisition_title || scheduleContext?.requisition_title || "General",
      requested_panel_type: body.type,
      requested_panel_start: start.toISOString(),
      requested_panel_end: end.toISOString(),
      requested_mode: body.mode,
      requested_timezone: body.timezone,
      rescheduled_from_interview_id: interview.id
    }),
    updated_at: createdAt,
    completed_at: null
  };
  if (aiRunId) {
    update(db, "ai_agent_runs", aiRunValues, "id = ?", [aiRunId]);
  } else {
    aiRunId = insert(db, "ai_agent_runs", {
      tenant_id: tenantId(req),
      application_id: application.id,
      candidate_id: application.candidate_id,
      requisition_id: application.requisition_id,
      agent_type: "ai_technical_interview",
      channel: "web_link",
      ...aiRunValues,
      started_at: createdAt
    });
    insert(db, "ai_agent_messages", {
      tenant_id: tenantId(req),
      run_id: aiRunId,
      direction: "outbound",
      channel: "web_link",
      role: "agent",
      message_type: "interview_invite",
      content: `AI technical interview is queued for ${scheduleContext?.candidate_name || "candidate"}. Complete this before panel interview scheduling proceeds.`,
      metadata_json: json({ question_ids: questions.map((q) => q.id), interview_id: interview.id }),
      created_at: createdAt
    });
  }
  update(db, "interviews", {
    type: "AI Technical Screening",
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: "AI web interview",
    location: `/candidate/ai-interview/${aiRunId}`,
    timezone: body.timezone,
    outcome: "AI Interview Queued",
    meeting_link: `/candidate/ai-interview/${aiRunId}`
  }, "id = ?", [interview.id]);
  update(db, "applications", { stage: "Interview", updated_at: nowIso() }, "id = ?", [application.id]);
  audit(req, "Interview", interview.id, "ai_interview_queued_from_schedule_update", interview, { ...body, aiRunId });
  insert(db, "notifications", {
    tenant_id: tenantId(req),
    user_id: actorId(req),
    title: "Candidate queued for AI interview",
    body: `${scheduleContext?.candidate_name || "Candidate"} was queued for AI technical screening before panel scheduling for ${scheduleContext?.req_code || "the linked requisition"}.`,
    severity: "Info",
    entity_type: "interview",
    entity_id: interview.id,
    route: `/app/interviews/${interview.id}`,
    read_at: null,
    created_at: nowIso()
  });
  enqueue("ai_agent_run", aiRunId, "ai.technical_interview.queued_before_panel", { run_id: aiRunId, interview_id: interview.id, application_id: application.id, question_count: questions.length, rescheduled: true });
  enqueue("interview", interview.id, "interview.ai_technical_screening.queued", { interviewId: interview.id, aiRunId, provider: agentProviderMode(), rescheduled: true });
  res.json({
    ...requisitionDetail(application.requisition_id, roleFromReq(req)),
    updated_interview_id: interview.id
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
  if (!recruiterCanAccessRequisition(application.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Recruiters can only create offers for assigned requisitions."));
  }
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
  ["Recruiter", "Sales - Business Development Manager", variance > 5 ? "Divisional Manager" : null].filter(Boolean).forEach((role) => {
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
  if (!recruiterCanAccessRequisition(offer.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Recruiters can only approve offers for assigned requisitions."));
  }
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
  if (!recruiterCanAccessRequisition(offer.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Recruiters can only update offers for assigned requisitions."));
  }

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
  requestContext.run({ tenantId: tenantId(req), actorId: actorId(req), role: roleFromReq(req) }, async () => {
    if (req.file && rejectInvalidUploadedDocument(req, res)) return;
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
    if (!recruiterCanAccessRequisition(offer.requisition_id, roleFromReq(req))) {
      return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Recruiters can only send signatures for assigned requisitions."));
    }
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
      const storedOfferLetter = await documentStorage.putObject({
        localPath: req.file.path,
        tenantId: tenantId(req),
        category: "Offer Letter",
        fileName: req.file.originalname || "offer-letter"
      });
      const offerLetterBlobId = `${storedOfferLetter.provider}://${storedOfferLetter.storagePath}`;
      const documentId = insert(db, "candidate_documents", {
        candidate_id: offer.candidate_id,
        category: "Offer Letter",
        blob_id: offerLetterBlobId,
        file_name: req.file.originalname || "offer-letter",
        status: "Uploaded",
        created_at: nowIso()
      });
      insert(db, "document_metadata", {
        tenant_id: tenantId(req),
        candidate_id: offer.candidate_id,
        entity_type: "Offer",
        entity_id: offer.id,
        category: "Offer Letter",
        file_name: req.file.originalname || "offer-letter",
        file_type: req.file.mimetype || "application/octet-stream",
        storage_provider: storedOfferLetter.provider,
        storage_path: storedOfferLetter.storagePath,
        checksum: storedOfferLetter.checksum,
        uploaded_by_user_id: actorId(req),
        uploaded_by_candidate_id: null,
        retention_policy: "offer_document",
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
  if (!recruiterCanAccessRequisition(task.requisition_id, roleFromReq(req))) {
    return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Recruiters can only update pre-boarding tasks for assigned requisitions."));
  }
  const nextStatus = task.status === "Completed" ? "Pending" : "Completed";
  update(db, "preboarding_tasks", { status: nextStatus }, "id = ?", [task.id]);
  audit(req, "PreboardingTask", task.id, "status.changed", task, { status: nextStatus });
  res.json(requisitionDetail(task.requisition_id, roleFromReq(req)));
});

function externalProfileIntakeDto(row, role) {
  const payload = parseJson(row.payload_json, {});
  return {
    id: Number(row.id),
    provider: row.provider,
    source: row.source,
    status: row.status,
    candidate_name: row.candidate_name || payload.full_name || "Identity review required",
    candidate_email: row.candidate_email || payload.email || "",
    candidate_phone: row.candidate_phone || payload.phone || "",
    location: payload.location || "",
    work_auth: payload.work_auth || "",
    nationality: payload.nationality || "",
    notice_period_days: payload.notice_period_days ?? null,
    expected_ctc: payload.expected_ctc ?? null,
    currency: payload.currency || "AED",
    skills: payload.skills || [],
    languages: payload.languages || [],
    current_company: payload.parsed?.current_company || "",
    current_designation: payload.parsed?.current_designation || "",
    experience_years: payload.parsed?.experience_years ?? null,
    certifications: payload.parsed?.certifications || [],
    summary: payload.parsed?.summary || "",
    fit: payload.fit || null,
    profile_type: payload.profile_type || "Candidate",
    resume_file_name: payload.resume_file_name || "",
    parse_confidence: Number(payload.parsed?.confidence || 0),
    requisition_id: Number(row.requisition_id),
    req_code: payload.req_code || "",
    requisition_title: payload.requisition_title || "",
    review_flags: parseJson(row.review_flags_json, []),
    received_at: row.received_at,
    reviewed_at: row.reviewed_at,
    decision_reason: row.decision_reason || "",
    candidate_id: row.candidate_id ? Number(row.candidate_id) : null,
    application_id: row.application_id ? Number(row.application_id) : null,
    can_review: ["Admin", "TA Lead", "Recruiter"].includes(role)
  };
}

app.get("/api/candidate-intake/external", requireStaff, (req, res) => {
  const status = String(req.query.status || "Pending Review").trim();
  const allowedStatuses = new Set(["Pending Review", "Accepted", "Rejected", "All"]);
  const selectedStatus = allowedStatuses.has(status) ? status : "Pending Review";
  const rows = selectedStatus === "All"
    ? all("SELECT * FROM external_profile_intake WHERE tenant_id = ? ORDER BY received_at DESC, id DESC LIMIT 100", tenantId())
    : all("SELECT * FROM external_profile_intake WHERE tenant_id = ? AND status = ? ORDER BY received_at DESC, id DESC LIMIT 100", tenantId(), selectedStatus);
  res.json({
    profiles: rows.map((row) => externalProfileIntakeDto(row, roleFromReq(req))),
    status: selectedStatus,
    governance: {
      candidate_creation: "Recruiter acceptance required",
      automatic_rejection: false,
      protected_fields_excluded: true
    }
  });
});

app.post("/api/candidate-intake/external/:id/decision", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
  const body = z.object({
    decision: z.enum(["accept", "reject"]),
    reason: z.string().trim().min(3).max(500)
  }).parse(req.body || {});
  const intake = one("SELECT * FROM external_profile_intake WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
  if (!intake) return res.status(404).json(apiError(req, "EXTERNAL_PROFILE_NOT_FOUND", "External profile intake item was not found."));
  if (intake.status !== "Pending Review") {
    return res.status(409).json(apiError(req, "EXTERNAL_PROFILE_ALREADY_REVIEWED", `This profile was already ${String(intake.status).toLowerCase()}.`));
  }
  const reviewedAt = nowIso();
  if (body.decision === "reject") {
    update(db, "external_profile_intake", {
      status: "Rejected",
      reviewed_by_user_id: actorId(req),
      decision_reason: body.reason,
      reviewed_at: reviewedAt,
      updated_at: reviewedAt
    }, "id = ? AND tenant_id = ? AND status = ?", [intake.id, tenantId(), "Pending Review"]);
    audit(req, "ExternalProfileIntake", intake.id, "external_profile.rejected", intake, { status: "Rejected", reason: body.reason });
    return res.json({ profile: externalProfileIntakeDto(one("SELECT * FROM external_profile_intake WHERE id = ?", intake.id), roleFromReq(req)), decision: "Rejected" });
  }

  const payload = parseJson(intake.payload_json, {});
  if (!payload.full_name || !payload.email) {
    return res.status(422).json(apiError(req, "EXTERNAL_PROFILE_IDENTITY_INCOMPLETE", "A reliable name and email are required before this profile can be accepted."));
  }
  const phoneConflict = payload.phone
    ? one("SELECT id, full_name FROM candidates WHERE tenant_id = ? AND phone_normalized = ? AND email_normalized <> ?", tenantId(), payload.phone, payload.email)
    : null;
  if (phoneConflict) {
    return res.status(409).json(apiError(req, "DUPLICATE_PHONE_REVIEW_REQUIRED", "The phone number belongs to another candidate profile.", { candidate_id: phoneConflict.id, candidate_name: phoneConflict.full_name }));
  }
  const existingCandidate = one("SELECT * FROM candidates WHERE tenant_id = ? AND email_normalized = ?", tenantId(), payload.email);
  if (existingCandidate && one("SELECT id FROM applications WHERE tenant_id = ? AND candidate_id = ? AND requisition_id = ?", tenantId(), existingCandidate.id, intake.requisition_id)) {
    return res.status(409).json(apiError(req, "DUPLICATE_APPLICATION", "This candidate already has an application for the requisition."));
  }

  db.exec("BEGIN");
  try {
    let candidateId = existingCandidate?.id;
    if (existingCandidate) {
      update(db, "candidates", {
        full_name: payload.full_name,
        phone_normalized: payload.phone || existingCandidate.phone_normalized,
        location: payload.location || existingCandidate.location,
        work_auth: payload.work_auth || existingCandidate.work_auth,
        nationality: payload.nationality || existingCandidate.nationality,
        notice_period_days: payload.notice_period_days ?? existingCandidate.notice_period_days,
        expected_ctc: payload.expected_ctc || existingCandidate.expected_ctc,
        currency: payload.currency,
        skills_json: json(payload.skills?.length ? payload.skills : parseJson(existingCandidate.skills_json, [])),
        languages_json: json(payload.languages?.length ? payload.languages : parseJson(existingCandidate.languages_json, [])),
        resume_blob_id: payload.resume_blob_id,
        consent_flag: 1,
        source: payload.source,
        source_ref: payload.source_tag,
        profile_json: json({ ...parseJson(existingCandidate.profile_json, {}), provider: payload.provider, provider_application_id: payload.provider_application_id, resume_parse: payload.parsed, intake_review_id: intake.id }),
        last_activity_at: reviewedAt
      }, "id = ?", [candidateId]);
    } else {
      candidateId = insert(db, "candidates", {
        tenant_id: tenantId(), full_name: payload.full_name, email_normalized: payload.email, phone_normalized: payload.phone || null,
        nationality: payload.nationality || "Not provided", location: payload.location || "Not provided", work_auth: payload.work_auth || "Not provided",
        notice_period_days: payload.notice_period_days ?? 0, current_ctc: null, expected_ctc: payload.expected_ctc || null,
        currency: payload.currency, skills_json: json(payload.skills || []), languages_json: json(payload.languages || []), resume_blob_id: payload.resume_blob_id,
        consent_flag: 1, source: payload.source, source_ref: payload.source_tag, date_of_birth: null,
        profile_json: json({ profile_type: payload.profile_type || "Candidate", provider: payload.provider, provider_application_id: payload.provider_application_id, resume_parse: payload.parsed, intake_channel: payload.source, intake_review_id: intake.id, protected_fields_excluded_from_scoring: true }),
        created_at: reviewedAt, last_activity_at: reviewedAt
      });
    }
    const documentId = insert(db, "candidate_documents", { candidate_id: candidateId, category: "Resume", blob_id: payload.resume_blob_id, file_name: payload.resume_file_name, status: "Received", created_at: reviewedAt });
    insert(db, "parsed_resume_profiles", { tenant_id: tenantId(), candidate_id: candidateId, document_id: null, parser_provider: "deterministic-provider-intake", parser_version: "job-board-v2-reviewed", confidence: payload.parsed?.confidence || 0, review_status: "reviewed", parsed_json: json({ ...payload.parsed, source_document_id: documentId, intake_review_id: intake.id }), created_at: reviewedAt });
    const applicationId = insert(db, "applications", { tenant_id: tenantId(), candidate_id: candidateId, requisition_id: intake.requisition_id, stage: "Applied", score: payload.fit?.score || 0, status: "Active", knockout_flags_json: json(payload.fit?.knockout_flags || []), matched_skills_json: json(payload.fit?.matched_skills || []), missing_skills_json: json(payload.fit?.missing_skills || []), source: payload.source, referred_by_user_id: null, submitted_at: reviewedAt, updated_at: reviewedAt });
    update(db, "external_profile_intake", { status: "Accepted", candidate_id: candidateId, application_id: applicationId, reviewed_by_user_id: actorId(req), decision_reason: body.reason, reviewed_at: reviewedAt, updated_at: reviewedAt }, "id = ? AND tenant_id = ? AND status = ?", [intake.id, tenantId(), "Pending Review"]);
    insert(db, "application_events", { application_id: applicationId, event_type: "provider.application.accepted", from_stage: null, to_stage: "Applied", actor_user_id: actorId(req), notes: `${payload.provider} profile accepted by recruiter after external intake review.`, created_at: reviewedAt });
    audit(req, "ExternalProfileIntake", intake.id, "external_profile.accepted", intake, { status: "Accepted", candidate_id: candidateId, application_id: applicationId, reason: body.reason });
    enqueue("application", applicationId, "application.provider_accepted", { provider: payload.provider, applicationId, candidateId, requisitionId: intake.requisition_id, intakeReviewId: intake.id });
    db.exec("COMMIT");
    const candidate = one("SELECT * FROM candidates WHERE id = ? AND tenant_id = ?", candidateId, tenantId());
    safeRecordAutomaticCvCollectorSnapshot({ tenantIdValue: tenantId(), requisitionId: intake.requisition_id, intakeSource: payload.source });
    return res.status(201).json({
      decision: "Accepted",
      candidate: candidateDto(candidate, roleFromReq(req)),
      profile: externalProfileIntakeDto(one("SELECT * FROM external_profile_intake WHERE id = ?", intake.id), roleFromReq(req)),
      application_id: applicationId
    });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});

app.post("/api/webhooks/job-applications/:provider", (req, res) => {
  const provider = String(req.params.provider || "job-board").trim().toLowerCase();
  const signature = req.header("x-rmm-signature");
  const secret = process.env.RMM_JOB_BOARD_WEBHOOK_SECRET || process.env.RMM_WEBHOOK_SECRET;
  if (!signature) return res.status(401).json({ error: "Webhook signature required" });
  if (!secret) return res.status(503).json({ error: "Job-board webhook secret is not configured" });
  const webhookTenantId = resolveWebhookTenant(req);
  if (!webhookTenantId) return res.status(400).json({ error: "Webhook tenant could not be resolved" });
  req.tenantId = webhookTenantId;
  const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}`;
  const valid = signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!valid) return res.status(401).json({ error: "Invalid webhook signature" });

  const body = z.object({
    event_id: z.string().trim().min(1).max(180),
    posting_id: z.coerce.number().int().positive().optional(),
    source_tag: z.string().trim().max(240).optional(),
    provider_application_id: z.string().trim().max(240).optional(),
    full_name: z.string().trim().max(160).optional().default(""),
    email: z.string().trim().max(240).optional().default(""),
    phone: z.string().trim().max(40).optional().default(""),
    location: z.string().trim().max(120).optional().default(""),
    work_auth: z.string().trim().max(120).optional().default(""),
    nationality: z.string().trim().max(80).optional().default(""),
    skills: z.union([z.array(z.string()), z.string()]).optional().default([]),
    languages: z.union([z.array(z.string()), z.string()]).optional().default([]),
    notice_period_days: z.coerce.number().min(0).max(365).optional(),
    expected_ctc: z.coerce.number().min(0).optional(),
    currency: z.string().trim().length(3).optional().default("AED"),
    resume_text: z.string().max(100000).optional().default(""),
    resume_file_name: z.string().trim().max(220).optional().default("provider-resume.pdf"),
    resume_reference: z.string().trim().max(1000).optional().default(""),
    consent: z.literal(true)
  }).refine((value) => value.posting_id || value.source_tag, { message: "posting_id or source_tag is required" }).parse(req.body);

  const priorReceipt = one("SELECT id FROM webhook_receipts WHERE provider = ? AND event_id = ?", `job-application:${provider}`, body.event_id);
  if (priorReceipt) return res.status(202).json({ accepted: true, duplicate_event: true, receipt_id: priorReceipt.id });
  const posting = body.posting_id
    ? one(`SELECT jp.*, r.*, jp.id AS posting_id, jp.status AS posting_status, jp.channel AS posting_channel, jp.source_tag AS posting_source_tag FROM job_postings jp JOIN requisitions r ON r.id = jp.requisition_id WHERE jp.id = ? AND r.tenant_id = ?`, body.posting_id, webhookTenantId)
    : one(`SELECT jp.*, r.*, jp.id AS posting_id, jp.status AS posting_status, jp.channel AS posting_channel, jp.source_tag AS posting_source_tag FROM job_postings jp JOIN requisitions r ON r.id = jp.requisition_id WHERE jp.source_tag = ? AND r.tenant_id = ?`, body.source_tag, webhookTenantId);
  if (!posting) return res.status(404).json({ error: "Job posting was not found in this tenant" });
  if (posting.posting_status !== "Published") return res.status(409).json({ error: "Applications can only be ingested for published postings" });

  const parsed = simpleResumeParse(body.resume_text, body.resume_file_name, parseJson(posting.required_skills_json, []));
  const fullName = String(body.full_name || parsed.full_name || "").replace(/\s+/g, " ").trim();
  const email = normalizeEmail(body.email || parsed.email);
  const phone = normalizePhone(body.phone || parsed.phone);
  const suppliedSkills = Array.isArray(body.skills) ? body.skills : splitList(body.skills);
  const skills = [...new Set([...suppliedSkills, ...(parsed.skills || [])].map((skill) => String(skill).trim()).filter(Boolean))];
  const languages = Array.isArray(body.languages) ? body.languages : splitList(body.languages);
  const reviewFlags = [];
  if (fullName.length < 2 || !/^[\p{L}][\p{L}.' -]{1,159}$/u.test(fullName)) reviewFlags.push("Reliable full name required");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) reviewFlags.push("Reliable email required");
  const phoneConflict = phone ? one("SELECT id, full_name FROM candidates WHERE tenant_id = ? AND phone_normalized = ? AND email_normalized <> ?", webhookTenantId, phone, email) : null;
  if (phoneConflict) reviewFlags.push(`Phone matches existing candidate ${phoneConflict.full_name}`);

  const existingCandidate = one("SELECT * FROM candidates WHERE tenant_id = ? AND email_normalized = ?", webhookTenantId, email);
  if (existingCandidate && one("SELECT id FROM applications WHERE tenant_id = ? AND candidate_id = ? AND requisition_id = ?", webhookTenantId, existingCandidate.id, posting.requisition_id)) reviewFlags.push("Candidate already has an application for this requisition");
  const fit = applicationFit(posting, skills, languages, body.notice_period_days ?? parsed.notice_period_days ?? 0, body.expected_ctc || null);
  const source = posting.posting_channel || provider;
  const resumeBlobId = body.resume_reference || `${provider}://application/${body.provider_application_id || body.event_id}/resume`;
  const receivedAt = nowIso();
  const payloadHash = crypto.createHash("sha256").update(raw).digest("hex");
  db.exec("BEGIN");
  try {
    const receiptId = insert(db, "webhook_receipts", { provider: `job-application:${provider}`, event_id: body.event_id, payload_hash: payloadHash, received_at: receivedAt });
    const stagedPayload = {
      provider,
      provider_application_id: body.provider_application_id || null,
      posting_id: posting.posting_id,
      requisition_id: posting.requisition_id,
      requisition_title: posting.title,
      req_code: posting.req_code,
      recruiter_id: posting.recruiter_id || null,
      source,
      source_tag: posting.posting_source_tag,
      full_name: fullName,
      email,
      phone,
      location: body.location || parsed.location || "",
      work_auth: body.work_auth || parsed.work_auth || "",
      nationality: body.nationality || "",
      notice_period_days: body.notice_period_days ?? parsed.notice_period_days ?? 0,
      expected_ctc: body.expected_ctc || null,
      currency: body.currency.toUpperCase(),
      skills,
      languages,
      resume_blob_id: resumeBlobId,
      resume_file_name: body.resume_file_name,
      parsed,
      fit,
      profile_type: "Candidate"
    };
    const intakeId = insert(db, "external_profile_intake", {
      tenant_id: webhookTenantId,
      receipt_id: receiptId,
      requisition_id: posting.requisition_id,
      posting_id: posting.posting_id,
      provider,
      provider_event_id: body.event_id,
      provider_application_id: body.provider_application_id || null,
      source,
      candidate_name: fullName || null,
      candidate_email: email || null,
      candidate_phone: phone || null,
      status: "Pending Review",
      payload_json: json(stagedPayload),
      review_flags_json: json(reviewFlags),
      candidate_id: null,
      application_id: null,
      reviewed_by_user_id: null,
      decision_reason: null,
      received_at: receivedAt,
      reviewed_at: null,
      updated_at: receivedAt
    });
    const reviewerId = posting.recruiter_id || roleUserId(webhookTenantId, ["Recruiter", "Admin"]);
    if (reviewerId) {
      insert(db, "notifications", {
        tenant_id: webhookTenantId,
        user_id: reviewerId,
        title: "External profile awaiting review",
        body: `${posting.req_code} - ${fullName || "A new profile"} arrived from ${source}. Accept or reject it before it enters Candidates.`,
        severity: reviewFlags.length ? "Warning" : "Info",
        entity_type: "external_profile_intake",
        entity_id: intakeId,
        route: "/app/add-profiles#external-intake",
        read_at: null,
        created_at: receivedAt
      });
    }
    insert(db, "audit_logs", { tenant_id: webhookTenantId, entity: "ExternalProfileIntake", entity_id: intakeId, action: "external_profile.staged", actor_user_id: null, before_json: null, after_json: json({ provider, posting_id: posting.posting_id, requisition_id: posting.requisition_id, source_tag: posting.posting_source_tag, parse_confidence: parsed.confidence, receipt_id: receiptId, review_flags: reviewFlags }), ip_address: req.ip, created_at: receivedAt });
    enqueue("external_profile_intake", intakeId, "external_profile.review_required", { provider, intakeId, requisitionId: posting.requisition_id, postingId: posting.posting_id, receiptId, recruiter_id: reviewerId });
    db.exec("COMMIT");
    return res.status(202).json({ accepted: true, intake_id: intakeId, intake_status: "Pending Review", candidate_created: false, candidate_queue: false, source, parse_confidence: parsed.confidence, review_flags: reviewFlags, extracted: { full_name: fullName, email, phone, skills } });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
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
app.get("/runtime-config.js", (_req, res) => {
  res.type("application/javascript");
  res.set("Cache-Control", "no-store");
  res.send(`window.__RMM_RUNTIME_ROLE__=${JSON.stringify(runtimeRole)};`);
});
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

let outboxWorkerBusy = false;
const awsOutboxConsumer = runtimeRole === "worker" ? createAwsOutboxConsumer() : null;
const outboxWorkerEnabled = !isVercelRuntime
  && process.env.RMM_OUTBOX_WORKER !== "false"
  && (runtimeRole === "worker" || runtimeRole === "combined");
const outboxWorkerIntervalMs = Number(process.env.RMM_OUTBOX_INTERVAL_MS || 30_000);
const outboxWorkerBatchSize = Number(process.env.RMM_OUTBOX_BATCH_SIZE || 10);

if (outboxWorkerEnabled) {
  const outboxWorker = setInterval(async () => {
    if (outboxWorkerBusy) return;
    outboxWorkerBusy = true;
    try {
      await dispatchServiceEmailOutbox({ limit: outboxWorkerBatchSize });
      await dispatchPlannerEmailReminders({ limit: outboxWorkerBatchSize });
      await dispatchDueManagementReports({ limit: outboxWorkerBatchSize });
      if (awsOutboxConsumer) {
        const delivery = await awsOutboxConsumer.drain({ limit: outboxWorkerBatchSize });
        if (delivery.failed) console.warn("AWS outbox delivery deferred", { failed: delivery.failed, received: delivery.received });
      }
    } catch (error) {
      console.warn("Outbox worker dispatch failed:", error?.message || error);
    } finally {
      outboxWorkerBusy = false;
    }
  }, Math.max(5_000, outboxWorkerIntervalMs));
  outboxWorker.unref?.();
}

if (!isVercelRuntime && process.env.RMM_SUPPRESS_LISTEN !== "true") {
  const listenHost = process.env.HOST || "127.0.0.1";
  app.listen(port, listenHost, () => {
    console.log(`ACME Global Hub RMM API running on http://${listenHost}:${port}`);
    console.log(`SQL database: ${databaseDescription()}`);
  });
}

export default app;
