import assert from "node:assert/strict";
import { createServer } from "node:http";
import express from "express";
import { createRecruitmentServicesRouter } from "../modules/recruitment-services/index.js";
import { insert, update, json, parseJson, nowIso } from "../db.js";
import { createPostgresTestDatabase } from "./postgres-test-db.js";

const originalEnv = {
  RECRUITMENT_SERVICES_ENABLED: process.env.RECRUITMENT_SERVICES_ENABLED,
  SERVICES_CLIENT_PORTAL_ENABLED: process.env.SERVICES_CLIENT_PORTAL_ENABLED,
  SERVICES_COMMERCIAL_ENABLED: process.env.SERVICES_COMMERCIAL_ENABLED,
  SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED: process.env.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED,
  SERVICES_SOURCING_ENABLED: process.env.SERVICES_SOURCING_ENABLED
};

function apiSuccess(req, data) {
  return { success: true, data, correlation_id: req.correlationId || "test" };
}

function apiError(req, code, message, extra = {}) {
  return { success: false, error: { code, message, ...extra }, correlation_id: req.correlationId || "test" };
}

function postJson(baseUrl, pathName, body) {
  return fetch(`${baseUrl}${pathName}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

function seedInternalRequisition(db, tenantIdValue, adminId, recruiterId) {
  const timestamp = nowIso();
  const companyId = insert(db, "companies", {
    tenant_id: tenantIdValue,
    name: "ACME Global",
    country: "UAE",
    default_currency: "AED"
  });
  const departmentId = insert(db, "departments", {
    company_id: companyId,
    name: "Technology",
    cost_center: "TECH-001"
  });
  const locationId = insert(db, "locations", {
    company_id: companyId,
    city: "Dubai",
    country: "UAE",
    timezone: "Asia/Dubai",
    supports_arabic: 1
  });
  const positionId = insert(db, "positions", {
    tenant_id: tenantIdValue,
    company_id: companyId,
    department_id: departmentId,
    location_id: locationId,
    title: "Senior Dynamics Consultant",
    grade: "G7",
    band: "Professional",
    reports_to_user_id: adminId,
    budget_min: 30000,
    budget_max: 42000,
    currency: "AED",
    headcount: 1,
    status: "Open",
    created_at: timestamp
  });
  return insert(db, "requisitions", {
    tenant_id: tenantIdValue,
    position_id: positionId,
    hiring_manager_id: adminId,
    recruiter_id: recruiterId,
    req_code: "TRIAL-SVC-DELIVERY",
    openings: 1,
    filled_openings: 0,
    target_start_date: "2026-07-20",
    budget_min: 30000,
    budget_max: 42000,
    currency: "AED",
    employment_type: "Permanent",
    work_mode: "Hybrid",
    sla_days: 35,
    status: "Open",
    approval_route: json([{ step: "HM", status: "Approved" }, { step: "Finance", status: "Approved" }, { step: "HR", status: "Approved" }]),
    required_skills_json: json(["Dynamics 365", "Finance operations", "GCC localization"]),
    nice_to_have_json: json(["Arabic"]),
    jd_summary: "Configure D365 finance localization for a GCC client rollout.",
    created_at: timestamp,
    updated_at: timestamp
  });
}

function seedApplication(db, tenantIdValue, requisitionId) {
  const timestamp = nowIso();
  const candidateId = insert(db, "candidates", {
    tenant_id: tenantIdValue,
    full_name: "Aisha Delivery",
    email_normalized: "aisha.delivery@example.com",
    phone_normalized: "971500001234",
    nationality: "UAE",
    location: "Dubai, UAE",
    work_auth: "GCC work authorized",
    notice_period_days: 30,
    current_ctc: 30000,
    expected_ctc: 38000,
    currency: "AED",
    skills_json: json(["Dynamics 365", "Finance operations", "GCC localization", "Stakeholder management"]),
    languages_json: json(["English", "Arabic"]),
    resume_blob_id: "resume/aisha-delivery.pdf",
    consent_flag: 1,
    source: "Portal",
    source_ref: "svc-delivery-test",
    date_of_birth: "1992-01-01",
    profile_json: json({ summary: "D365 finance consultant with GCC rollout experience." }),
    created_at: timestamp,
    last_activity_at: timestamp
  });
  const applicationId = insert(db, "applications", {
    tenant_id: tenantIdValue,
    candidate_id: candidateId,
    requisition_id: requisitionId,
    stage: "Screening",
    score: 91,
    status: "Active",
    knockout_flags_json: json([]),
    matched_skills_json: json(["Dynamics 365", "Finance operations", "GCC localization"]),
    missing_skills_json: json([]),
    source: "Portal",
    referred_by_user_id: null,
    submitted_at: timestamp,
    updated_at: timestamp
  });
  return { candidateId, applicationId };
}

async function withServer(callback) {
  const db = createPostgresTestDatabase("recruitment-services-delivery");
  const tenantIdValue = insert(db, "tenants", {
    code: "test",
    name: "Test Tenant",
    region: "GCC",
    retention_months: 24,
    created_at: nowIso()
  });
  const adminId = insert(db, "users", {
    tenant_id: tenantIdValue,
    full_name: "System Administrator",
    email: "admin@example.com",
    external_subject: "test-admin",
    status: "active",
    avatar_initials: "SA"
  });
  const recruiterId = insert(db, "users", {
    tenant_id: tenantIdValue,
    full_name: "Service Recruiter",
    email: "recruiter@example.com",
    external_subject: "test-recruiter",
    status: "active",
    avatar_initials: "SR"
  });
  const requisitionId = seedInternalRequisition(db, tenantIdValue, adminId, recruiterId);
  const application = seedApplication(db, tenantIdValue, requisitionId);

  const audits = [];
  const outbox = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.tenantId = tenantIdValue;
    req.correlationId = "delivery-test";
    req.auth = { role: "Admin", actor_type: "staff", user_id: adminId };
    next();
  });
  app.use("/api/recruitment-services", createRecruitmentServicesRouter({
    requireStaff: (_req, _res, next) => next(),
    requireRole: (...roles) => (req, res, next) => {
      if (!roles.includes(req.auth.role)) return res.status(403).json(apiError(req, "INSUFFICIENT_ROLE_SCOPE", "Insufficient role scope"));
      return next();
    },
    apiSuccess,
    apiError,
    all: (sql, ...params) => db.prepare(sql).all(...params).map((row) => ({ ...row })),
    one: (sql, ...params) => db.prepare(sql).get(...params),
    insert: (table, values) => insert(db, table, values),
    update: (table, values, where, params) => update(db, table, values, where, params),
    json,
    parseJson,
    nowIso,
    tenantId: (req) => req.tenantId,
    actorId: (req) => req.auth.user_id,
    audit: (_req, entity, entityId, action, beforeValue, afterValue) => audits.push({ entity, entityId, action, beforeValue, afterValue }),
    enqueue: (aggregateType, aggregateId, eventType, payload) => outbox.push({ aggregateType, aggregateId, eventType, payload })
  }));

  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await callback({
      baseUrl: `http://127.0.0.1:${port}`,
      db,
      audits,
      outbox,
      tenantIdValue,
      recruiterId,
      requisitionId,
      ...application
    });
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    db.close();
  }
}

try {
  process.env.RECRUITMENT_SERVICES_ENABLED = "true";
  process.env.SERVICES_CLIENT_PORTAL_ENABLED = "true";
  process.env.SERVICES_COMMERCIAL_ENABLED = "true";
  process.env.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED = "true";
  process.env.SERVICES_SOURCING_ENABLED = "true";

  await withServer(async ({ baseUrl, db, audits, outbox, tenantIdValue, recruiterId, requisitionId, candidateId, applicationId }) => {
    const clientResponse = await postJson(baseUrl, "/api/recruitment-services/clients", {
      name: "ACME Banking Client",
      industry: "Banking",
      region: "UAE",
      primary_contact: { name: "Client Sponsor", email: "sponsor@example.com", phone: "+971500000001" }
    });
    assert.equal(clientResponse.status, 201);
    const clientPayload = await clientResponse.json();

    const requirementResponse = await postJson(baseUrl, "/api/recruitment-services/requirements", {
      service_client_id: clientPayload.data.client.id,
      requisition_id: requisitionId,
      title: "Senior Dynamics Consultant",
      department: "Technology",
      location: "Dubai, UAE",
      priority: "High",
      required_skills: ["Dynamics 365", "Finance operations", "GCC localization"],
      target_start_date: "2026-07-20"
    });
    assert.equal(requirementResponse.status, 201);
    const requirementPayload = await requirementResponse.json();

    const assignResponse = await postJson(baseUrl, `/api/recruitment-services/requirements/${requirementPayload.data.requirement.id}/assign`, {
      primary_recruiter_id: recruiterId,
      priority: "Critical",
      target_closure_date: "2026-07-10"
    });
    assert.equal(assignResponse.status, 201);
    const assignmentPayload = await assignResponse.json();
    const assignmentId = assignmentPayload.data.assignment.id;

    const submissionResponse = await postJson(baseUrl, "/api/recruitment-services/submissions", {
      service_requirement_id: requirementPayload.data.requirement.id,
      application_ids: [applicationId],
      recruiter_comments: "Strong D365 finance profile. Share masked profile with the client for shortlist review."
    });
    assert.equal(submissionResponse.status, 201);
    const submissionPayload = await submissionResponse.json();
    assert.equal(submissionPayload.data.submission.status, "Client Review");
    assert.equal(submissionPayload.data.candidates.length, 1);
    assert.equal(submissionPayload.data.candidates[0].candidate_id, candidateId);
    assert.equal(submissionPayload.data.candidates[0].application_id, applicationId);

    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM candidates WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_client_submissions WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_submission_candidates WHERE tenant_id = ?").get(tenantIdValue).count, 1);

    const detailResponse = await fetch(`${baseUrl}/api/recruitment-services/submissions/${submissionPayload.data.submission.id}`);
    assert.equal(detailResponse.status, 200);
    const detailPayload = await detailResponse.json();
    assert.equal(detailPayload.data.candidates[0].masked_profile.candidate_name, "Aisha Delivery");
    assert.equal(detailPayload.data.candidates[0].masked_profile.email, undefined);

    const decisionResponse = await postJson(baseUrl, `/api/recruitment-services/submissions/${submissionPayload.data.submission.id}/decisions`, {
      application_id: applicationId,
      decision: "Shortlist",
      reason: "Client shortlisted the consultant for stakeholder interview.",
      comments: "Proceed to client interview scheduling."
    });
    assert.equal(decisionResponse.status, 201);
    const decisionPayload = await decisionResponse.json();
    assert.equal(decisionPayload.data.decision.decision, "Shortlist");
    assert.equal(decisionPayload.data.candidate.status, "Shortlisted");

    const applicationRow = db.prepare("SELECT * FROM applications WHERE id = ? AND tenant_id = ?").get(applicationId, tenantIdValue);
    assert.equal(applicationRow.candidate_id, candidateId);
    assert.equal(applicationRow.stage, "Client Shortlist");
    assert.equal(applicationRow.status, "Client Shortlisted");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM candidates WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM application_events WHERE application_id = ? AND event_type = 'client_decision.shortlist'").get(applicationId).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ? AND related_entity_type = 'service_client_submission'").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_client_decisions WHERE tenant_id = ? AND decision = 'Shortlist'").get(tenantIdValue).count, 1);

    assert.ok(audits.some((entry) => entry.entity === "service_client_submission" && entry.action === "created"));
    assert.ok(audits.some((entry) => entry.entity === "service_client_decision" && entry.action === "created"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.client_submission.created"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.client_decision.shortlist"));

    const handoffResponse = await postJson(baseUrl, `/api/recruitment-services/assignments/${assignmentId}/workflow/submit-to-sales`, {
      reason: "Recruiter approved shortlist and handed off to Sales for review.",
      metadata: {
        submission_id: submissionPayload.data.submission.id,
        source: "delivery_regression"
      }
    });
    assert.equal(handoffResponse.status, 200);
    const handoffPayload = await handoffResponse.json();
    assert.equal(handoffPayload.data.assignment.status, "Sales Handoff Ready");

    const handoffSubmissionResponse = await fetch(`${baseUrl}/api/recruitment-services/submissions/${submissionPayload.data.submission.id}`);
    assert.equal(handoffSubmissionResponse.status, 200);
    const handoffSubmission = await handoffSubmissionResponse.json();
    assert.equal(handoffSubmission.data.submission.status, "Sales Handoff Ready");

    const submitToSalesResponse = await postJson(baseUrl, `/api/recruitment-services/submissions/${submissionPayload.data.submission.id}/submit-to-sales`, {
      reason: "Recruiter forwarded Sales Handoff packet to Sales review."
    });
    assert.equal(submitToSalesResponse.status, 200);
    const submitToSalesPayload = await submitToSalesResponse.json();
    assert.equal(submitToSalesPayload.data.submission.status, "Recruiter Approved Submission");
    assert.equal(db.prepare("SELECT status FROM service_recruiter_assignments WHERE id = ?").get(assignmentId).status, "Submitted to Sales");
  });

  console.log("Recruitment Services delivery bridge checks passed");
} finally {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
