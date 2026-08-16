import assert from "node:assert/strict";
import { createServer } from "node:http";
import express from "express";
import { createRecruitmentServicesRouter } from "../modules/recruitment-services/index.js";
import { insert, json, parseJson, nowIso } from "../db.js";
import { createPostgresTestDatabase } from "./postgres-test-db.js";

const originalEnv = {
  RECRUITMENT_SERVICES_ENABLED: process.env.RECRUITMENT_SERVICES_ENABLED,
  SERVICES_CLIENT_PORTAL_ENABLED: process.env.SERVICES_CLIENT_PORTAL_ENABLED,
  SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED: process.env.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED,
  SERVICES_SOURCING_ENABLED: process.env.SERVICES_SOURCING_ENABLED
};

function apiSuccess(req, data) {
  return { success: true, data, correlation_id: req.correlationId || "person-scope-test" };
}

function apiError(req, code, message, extra = {}) {
  return { success: false, error: { code, message, ...extra }, correlation_id: req.correlationId || "person-scope-test" };
}

function seedUser(db, tenantId, roleId, fullName, email) {
  const userId = insert(db, "users", {
    tenant_id: tenantId,
    full_name: fullName,
    email,
    external_subject: `test-${email}`,
    status: "active",
    avatar_initials: fullName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()
  });
  insert(db, "user_roles", { user_id: userId, role_id: roleId });
  return userId;
}

function seedRequirementBundle(db, tenantId, owner, recruiter, suffix) {
  const timestamp = nowIso();
  const clientId = insert(db, "service_clients", {
    tenant_id: tenantId,
    client_code: `SVC-CLI-${suffix}`,
    name: `${owner.name} Client`,
    industry: "Technology",
    region: "GCC/MEA",
    client_type: "Corporate Client",
    primary_contact_name: "Client Contact",
    primary_contact_email: `${suffix.toLowerCase()}@client.example.com`,
    primary_contact_phone: "+971500000000",
    status: "Active",
    notes: "Scope regression client",
    metadata_json: json({
      account_owner: owner.name,
      account_owner_name: owner.name,
      account_owner_email: owner.email,
      account_owner_user_id: owner.id,
      sales_owner_name: owner.name,
      sales_owner_email: owner.email,
      sales_owner_user_id: owner.id,
      assigned_recruiter_user_id: recruiter.id,
      assigned_recruiter_email: recruiter.email
    }),
    created_by: owner.id,
    created_at: timestamp,
    updated_at: timestamp
  });
  const requirementId = insert(db, "service_requirements", {
    tenant_id: tenantId,
    service_client_id: clientId,
    service_contract_id: null,
    requisition_id: null,
    requirement_code: `SVC-REQ-${suffix}`,
    title: `${owner.name} Demand`,
    department: "Technology",
    location: "Dubai, UAE",
    headcount: 1,
    priority: "High",
    status: "Approved for Recruitment",
    required_skills_json: json(["D365", "Delivery"]),
    experience_level: "Mid",
    work_mode: "Hybrid",
    budget_min: 25000,
    budget_max: 35000,
    currency: "AED",
    target_start_date: "2026-07-20",
    fulfillment_strategy_json: json({ owner: owner.name }),
    risk_summary_json: json({}),
    created_by: owner.id,
    created_at: timestamp,
    updated_at: timestamp
  });
  const assignmentId = insert(db, "service_recruiter_assignments", {
    tenant_id: tenantId,
    service_requirement_id: requirementId,
    requisition_id: null,
    assignment_code: `SVC-ASG-${suffix}`,
    primary_recruiter_id: recruiter.id,
    sourcer_id: null,
    secondary_recruiter_id: null,
    priority: "High",
    target_closure_date: "2026-07-30",
    status: "Active",
    workload_snapshot_json: json({}),
    recommendation_json: json({}),
    assigned_by: owner.id,
    assigned_at: timestamp,
    created_at: timestamp,
    updated_at: timestamp
  });
  const submissionId = insert(db, "service_client_submissions", {
    tenant_id: tenantId,
    service_requirement_id: requirementId,
    service_client_id: clientId,
    submission_code: `SVC-SUB-${suffix}`,
    title: `${owner.name} submission`,
    status: "Recruiter Approved Submission",
    recruiter_comments: "Ready for Sales review",
    masking_policy_json: json({ hide_contact: true }),
    submitted_by: recruiter.id,
    submitted_at: timestamp,
    created_at: timestamp,
    updated_at: timestamp
  });
  return { clientId, requirementId, assignmentId, submissionId };
}

function seedPendingRegistration(db, tenantId) {
  const timestamp = nowIso();
  return insert(db, "service_clients", {
    tenant_id: tenantId,
    client_code: "SVC-CLI-PENDING",
    name: "Pending Portal Registration",
    industry: "Technology",
    region: "GCC/MEA",
    client_type: "Corporate Client",
    primary_contact_name: "Pending Contact",
    primary_contact_email: "pending@client.example.com",
    primary_contact_phone: "+971500000001",
    status: "Pending Client Registration Approval",
    notes: "Created from public client account registration page",
    metadata_json: json({
      source: "client_account_registration_page",
      portal_access_status: "Pending ACME Global Hub approval",
      onboarding_status: "Registration submitted"
    }),
    created_by: null,
    created_at: timestamp,
    updated_at: timestamp
  });
}

async function getJson(baseUrl, pathName, headers = {}) {
  const response = await fetch(`${baseUrl}${pathName}`, { headers });
  const body = await response.json();
  return { response, body };
}

async function withServer(callback) {
  const db = createPostgresTestDatabase("recruitment-services-person-scope");
  const tenantId = insert(db, "tenants", { code: "scope", name: "Scope Tenant", region: "GCC", retention_months: 24, created_at: nowIso() });
  const adminRoleId = insert(db, "roles", { code: "admin", name: "Admin" });
  const salesRoleId = insert(db, "roles", { code: "sales_bdm", name: "Sales - Business Development Manager" });
  const recruiterRoleId = insert(db, "roles", { code: "recruiter", name: "Recruiter" });
  const adminId = seedUser(db, tenantId, adminRoleId, "System Admin", "admin@example.com");
  const faisalId = seedUser(db, tenantId, salesRoleId, "Faisal Al-Karim", "faisal@example.com");
  const leilaId = seedUser(db, tenantId, salesRoleId, "Leila Mansour", "leila@example.com");
  const omarId = seedUser(db, tenantId, recruiterRoleId, "Omar Recruiter", "omar@example.com");
  const priyaId = seedUser(db, tenantId, recruiterRoleId, "Priya Recruiter", "priya@example.com");
  const faisalBundle = seedRequirementBundle(db, tenantId, { id: faisalId, name: "Faisal Al-Karim", email: "faisal@example.com" }, { id: omarId, email: "omar@example.com" }, "FAISAL");
  const leilaBundle = seedRequirementBundle(db, tenantId, { id: leilaId, name: "Leila Mansour", email: "leila@example.com" }, { id: priyaId, email: "priya@example.com" }, "LEILA");
  const pendingRegistrationId = seedPendingRegistration(db, tenantId);

  const users = new Map([
    [String(adminId), { id: adminId, role: "Admin", full_name: "System Admin", email: "admin@example.com" }],
    [String(faisalId), { id: faisalId, role: "Sales - Business Development Manager", full_name: "Faisal Al-Karim", email: "faisal@example.com" }],
    [String(leilaId), { id: leilaId, role: "Sales - Business Development Manager", full_name: "Leila Mansour", email: "leila@example.com" }],
    [String(omarId), { id: omarId, role: "Recruiter", full_name: "Omar Recruiter", email: "omar@example.com" }],
    [String(priyaId), { id: priyaId, role: "Recruiter", full_name: "Priya Recruiter", email: "priya@example.com" }]
  ]);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const user = users.get(req.header("x-test-user-id")) || users.get(String(adminId));
    req.tenantId = tenantId;
    req.correlationId = "person-scope-test";
    req.auth = { role: user.role, actor_type: "staff", user_id: user.id, actor: user };
    next();
  });
  app.use("/api/recruitment-services", createRecruitmentServicesRouter({
    requireStaff: (_req, _res, next) => next(),
    requireRole: (...roles) => (req, res, next) => roles.includes(req.auth.role) ? next() : res.status(403).json(apiError(req, "INSUFFICIENT_ROLE_SCOPE", "Insufficient role scope")),
    apiSuccess,
    apiError,
    all: (sql, ...params) => db.prepare(sql).all(...params).map((row) => ({ ...row })),
    one: (sql, ...params) => db.prepare(sql).get(...params),
    insert: (table, values) => insert(db, table, values),
    update: () => {},
    json,
    parseJson,
    nowIso,
    tenantId: (req) => req.tenantId,
    actorId: (req) => req.auth.user_id,
    audit: () => {},
    enqueue: () => {}
  }));

  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await callback({ baseUrl: `http://127.0.0.1:${port}`, ids: { adminId, faisalId, leilaId, omarId, priyaId, faisalBundle, leilaBundle, pendingRegistrationId } });
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    db.close();
  }
}

try {
  process.env.RECRUITMENT_SERVICES_ENABLED = "true";
  process.env.SERVICES_CLIENT_PORTAL_ENABLED = "true";
  process.env.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED = "true";
  process.env.SERVICES_SOURCING_ENABLED = "true";

  await withServer(async ({ baseUrl, ids }) => {
    const adminHeaders = { "x-test-user-id": String(ids.adminId) };
    const faisalHeaders = { "x-test-user-id": String(ids.faisalId) };
    const leilaHeaders = { "x-test-user-id": String(ids.leilaId) };
    const omarHeaders = { "x-test-user-id": String(ids.omarId) };
    const priyaHeaders = { "x-test-user-id": String(ids.priyaId) };

    const faisalClients = await getJson(baseUrl, "/api/recruitment-services/clients", faisalHeaders);
    assert.equal(faisalClients.response.status, 200);
    assert.deepEqual(faisalClients.body.data.clients.map((item) => item.client_code), ["SVC-CLI-FAISAL"]);
    assert(!faisalClients.body.data.clients.some((item) => item.client_code === "SVC-CLI-PENDING"));

    const leilaClients = await getJson(baseUrl, "/api/recruitment-services/clients", leilaHeaders);
    assert.equal(leilaClients.response.status, 200);
    assert.deepEqual(leilaClients.body.data.clients.map((item) => item.client_code), ["SVC-CLI-LEILA"]);
    assert(!leilaClients.body.data.clients.some((item) => item.client_code === "SVC-CLI-PENDING"));

    const adminRegistrationQueue = await getJson(baseUrl, "/api/recruitment-services/dashboard?section=client-registration-approvals", adminHeaders);
    assert.deepEqual(adminRegistrationQueue.body.data.foundation_records.registrationApprovals.map((item) => item.client_code), ["SVC-CLI-PENDING"]);
    const salesRegistrationQueue = await getJson(baseUrl, "/api/recruitment-services/dashboard?section=client-registration-approvals", faisalHeaders);
    assert.deepEqual(salesRegistrationQueue.body.data.foundation_records.registrationApprovals, []);

    const blockedClient = await getJson(baseUrl, `/api/recruitment-services/clients/${ids.faisalBundle.clientId}`, leilaHeaders);
    assert.equal(blockedClient.response.status, 404);

    const faisalRequirements = await getJson(baseUrl, "/api/recruitment-services/requirements", faisalHeaders);
    assert.equal(faisalRequirements.response.status, 200);
    assert.deepEqual(faisalRequirements.body.data.requirements.map((item) => item.requirement_code), ["SVC-REQ-FAISAL"]);

    const leilaRequirements = await getJson(baseUrl, "/api/recruitment-services/requirements", leilaHeaders);
    assert.equal(leilaRequirements.response.status, 200);
    assert.deepEqual(leilaRequirements.body.data.requirements.map((item) => item.requirement_code), ["SVC-REQ-LEILA"]);

    const blockedDetail = await getJson(baseUrl, `/api/recruitment-services/requirements/${ids.faisalBundle.requirementId}`, leilaHeaders);
    assert.equal(blockedDetail.response.status, 404);

    const faisalAssignments = await getJson(baseUrl, "/api/recruitment-services/assignments", faisalHeaders);
    assert.deepEqual(faisalAssignments.body.data.assignments.map((item) => item.requirement_code), ["SVC-REQ-FAISAL"]);
    const leilaAssignments = await getJson(baseUrl, "/api/recruitment-services/assignments", leilaHeaders);
    assert.deepEqual(leilaAssignments.body.data.assignments.map((item) => item.requirement_code), ["SVC-REQ-LEILA"]);

    const leilaSubmissions = await getJson(baseUrl, "/api/recruitment-services/submissions", leilaHeaders);
    assert.deepEqual(leilaSubmissions.body.data.submissions.map((item) => item.submission_code), ["SVC-SUB-LEILA"]);
    const blockedSubmission = await getJson(baseUrl, `/api/recruitment-services/submissions/${ids.faisalBundle.submissionId}`, leilaHeaders);
    assert.equal(blockedSubmission.response.status, 404);

    const omarAssignments = await getJson(baseUrl, "/api/recruitment-services/assignments", omarHeaders);
    assert.deepEqual(omarAssignments.body.data.assignments.map((item) => item.requirement_code), ["SVC-REQ-FAISAL"]);
    const priyaAssignments = await getJson(baseUrl, "/api/recruitment-services/assignments", priyaHeaders);
    assert.deepEqual(priyaAssignments.body.data.assignments.map((item) => item.requirement_code), ["SVC-REQ-LEILA"]);
  });

  console.log("Recruitment Services person scope checks passed");
} finally {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
