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
  SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED: process.env.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED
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
    req_code: "TRIAL-SVC-001",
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
    approval_route: json([
      { step: "HM", status: "Approved" },
      { step: "Finance", status: "Approved" },
      { step: "HR", status: "Approved" }
    ]),
    required_skills_json: json(["Dynamics 365", "Finance operations", "GCC localization"]),
    nice_to_have_json: json(["Arabic"]),
    jd_summary: "Configure D365 finance localization for a GCC client rollout.",
    created_at: timestamp,
    updated_at: timestamp
  });
}

async function withServer(callback) {
  const db = createPostgresTestDatabase("recruitment-services-assignment");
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
  const adminRoleId = insert(db, "roles", { code: "admin", name: "Admin" });
  const recruiterRoleId = insert(db, "roles", { code: "recruiter", name: "Recruiter" });
  insert(db, "user_roles", { user_id: adminId, role_id: adminRoleId });
  insert(db, "user_roles", { user_id: recruiterId, role_id: recruiterRoleId });
  const requisitionId = seedInternalRequisition(db, tenantIdValue, adminId, recruiterId);

  const audits = [];
  const outbox = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.tenantId = tenantIdValue;
    req.correlationId = "assignment-test";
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
      adminId,
      recruiterId,
      requisitionId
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

  await withServer(async ({ baseUrl, db, audits, outbox, tenantIdValue, recruiterId, requisitionId }) => {
    const clientResponse = await postJson(baseUrl, "/api/recruitment-services/clients", {
      name: "ACME Banking Client",
      industry: "Banking",
      region: "UAE",
      primary_contact: { name: "Client Sponsor", email: "sponsor@example.com", phone: "+971500000001" }
    });
    assert.equal(clientResponse.status, 201, await clientResponse.clone().text());
    const clientPayload = await clientResponse.json();

    const unlinkedRequirementResponse = await postJson(baseUrl, "/api/recruitment-services/requirements", {
      service_client_id: clientPayload.data.client.id,
      title: "Unlinked Client Requirement",
      priority: "Medium"
    });
    assert.equal(unlinkedRequirementResponse.status, 201);
    const unlinkedRequirement = await unlinkedRequirementResponse.json();

    const unlinkedAssignResponse = await postJson(
      baseUrl,
      `/api/recruitment-services/requirements/${unlinkedRequirement.data.requirement.id}/assign`,
      { primary_recruiter_id: recruiterId, target_closure_date: "2026-07-10" }
    );
    assert.equal(unlinkedAssignResponse.status, 409);
    const unlinkedAssignPayload = await unlinkedAssignResponse.json();
    assert.equal(unlinkedAssignPayload.error.code, "INTERNAL_REQUISITION_CREATION_REQUIRED");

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

    const optionsResponse = await fetch(`${baseUrl}/api/recruitment-services/assignment-options`);
    assert.equal(optionsResponse.status, 200);
    const optionsPayload = await optionsResponse.json();
    assert.ok(optionsPayload.data.users.some((user) => user.id === recruiterId && user.roles.includes("Recruiter")));

    const reviewResponse = await postJson(baseUrl, `/api/recruitment-services/requirements/${requirementPayload.data.requirement.id}/review`, {
      decision: "Approve",
      reason: "Commercial controls, client sponsor, and delivery prerequisites are ready.",
      notes: "Sales gate approved from assignment regression.",
      metadata: { source: "assignment-regression" }
    });
    assert.equal(reviewResponse.status, 200);
    const reviewPayload = await reviewResponse.json();
    assert.equal(reviewPayload.data.requirement.status, "Approved for Recruitment");
    assert.equal(reviewPayload.data.review.decision, "Approve");

    const queueBeforeResponse = await fetch(`${baseUrl}/api/recruitment-services/assignments/queue`);
    assert.equal(queueBeforeResponse.status, 200);
    const queueBefore = await queueBeforeResponse.json();
    assert.ok(queueBefore.data.requirements.some((item) => item.id === requirementPayload.data.requirement.id));

    const assignResponse = await postJson(baseUrl, `/api/recruitment-services/requirements/${requirementPayload.data.requirement.id}/assign`, {
      primary_recruiter_id: recruiterId,
      priority: "Critical",
      target_closure_date: "2026-07-10",
      reason: "Client delivery priority requires a named recruiter and planner checkpoint.",
      recommendation: { source: "gate-3-regression" }
    });
    assert.equal(assignResponse.status, 201);
    const assignPayload = await assignResponse.json();
    assert.equal(assignPayload.data.requirement.status, "Recruiter Assigned");
    assert.equal(assignPayload.data.assignment.status, "Active");
    assert.equal(assignPayload.data.assignment.primary_recruiter_name, "Service Recruiter");
    assert.equal(assignPayload.data.planner.task_id > 0, true);
    assert.equal(assignPayload.data.planner.event_id > 0, true);

    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_recruiter_assignments WHERE tenant_id = ? AND status = 'Active'").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_requirement_events WHERE tenant_id = ? AND event_type = 'recruiter_assigned'").get(tenantIdValue).count, 1);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM service_requirement_events WHERE tenant_id = ? AND service_requirement_id = ? AND event_type = 'dm_review.approve'")
        .get(tenantIdValue, requirementPayload.data.requirement.id).count,
      1
    );
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ? AND related_entity_type = 'service_requirement'").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM planner_events WHERE tenant_id = ? AND source_type = 'service_assignment'").get(tenantIdValue).count, 1);

    const assignmentDetailResponse = await fetch(`${baseUrl}/api/recruitment-services/requirements/${requirementPayload.data.requirement.id}/assignment`);
    assert.equal(assignmentDetailResponse.status, 200);
    const assignmentDetail = await assignmentDetailResponse.json();
    assert.equal(assignmentDetail.data.assignment.primary_recruiter_name, "Service Recruiter");
    assert.equal(assignmentDetail.data.events[0].event_type, "recruiter_assigned");

    const assignmentsResponse = await fetch(`${baseUrl}/api/recruitment-services/assignments`);
    assert.equal(assignmentsResponse.status, 200);
    const assignmentsPayload = await assignmentsResponse.json();
    assert.equal(assignmentsPayload.data.assignments.length, 1);
    assert.equal(assignmentsPayload.data.assignments[0].requisition_code, "TRIAL-SVC-001");

    const acceptResponse = await postJson(
      baseUrl,
      `/api/recruitment-services/assignments/${assignPayload.data.assignment.id}/workflow/accept`,
      {
        reason: "Recruiter acknowledged ownership and is ready to begin delivery.",
        notes: "Acceptance is an open working state, not completion."
      }
    );
    assert.equal(acceptResponse.status, 200);
    const acceptPayload = await acceptResponse.json();
    assert.equal(acceptPayload.data.assignment.status, "Accepted");

    const assignmentsAfterAcceptResponse = await fetch(`${baseUrl}/api/recruitment-services/assignments`);
    assert.equal(assignmentsAfterAcceptResponse.status, 200);
    const assignmentsAfterAccept = await assignmentsAfterAcceptResponse.json();
    assert.equal(assignmentsAfterAccept.data.assignments.length, 1);
    assert.equal(assignmentsAfterAccept.data.assignments[0].status, "Accepted");

    const queueAfterResponse = await fetch(`${baseUrl}/api/recruitment-services/assignments/queue`);
    assert.equal(queueAfterResponse.status, 200);
    const queueAfter = await queueAfterResponse.json();
    assert.equal(queueAfter.data.requirements.some((item) => item.id === requirementPayload.data.requirement.id), false);

    const dashboardResponse = await fetch(`${baseUrl}/api/recruitment-services/dashboard`);
    assert.equal(dashboardResponse.status, 200);
    const dashboardPayload = await dashboardResponse.json();
    assert.equal(dashboardPayload.data.summary.active_service_assignments, 1);
    assert.equal(dashboardPayload.data.summary.unassigned_service_requirements, 1);

    assert.ok(audits.some((entry) => entry.entity === "service_recruiter_assignment" && entry.action === "created"));
    assert.ok(audits.some((entry) => entry.entity === "service_requirement" && entry.action === "status.changed"));
    assert.ok(audits.some((entry) => entry.entity === "service_requirement_event" && entry.action === "created"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.requirement.dm_review"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.requirement.assigned"));
    assert.ok(outbox.some((entry) => entry.eventType === "planner.task.created"));
    assert.ok(outbox.some((entry) => entry.eventType === "planner.event.created"));

    const returnResponse = await postJson(
      baseUrl,
      `/api/recruitment-services/assignments/${assignPayload.data.assignment.id}/return-to-queue`,
      {
        reason: "Delivery ownership is being reset for manager reassignment.",
        metadata: { source: "assignment-regression" }
      }
    );
    assert.equal(returnResponse.status, 200);
    const returnPayload = await returnResponse.json();
    assert.equal(returnPayload.data.assignment.status, "Returned to Queue");
    assert.equal(returnPayload.data.requirement.status, "Approved for Recruitment");
    assert.equal(db.prepare("SELECT status FROM recruitment_tasks WHERE tenant_id = ? AND related_entity_type = 'service_requirement' AND related_entity_id = ?").get(tenantIdValue, requirementPayload.data.requirement.id).status, "Cancelled");
    assert.equal(db.prepare("SELECT status FROM planner_events WHERE tenant_id = ? AND source_type = 'service_assignment' AND source_id = ?").get(tenantIdValue, `assignment:${assignPayload.data.assignment.id}`).status, "Cancelled");

    const restoredQueueResponse = await fetch(`${baseUrl}/api/recruitment-services/assignments/queue`);
    assert.equal(restoredQueueResponse.status, 200);
    const restoredQueue = await restoredQueueResponse.json();
    assert.equal(restoredQueue.data.requirements.some((item) => item.id === requirementPayload.data.requirement.id), true);
    assert.ok(audits.some((entry) => entry.entity === "service_recruiter_assignment" && entry.action === "returned_to_queue"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.assignment.returned_to_queue"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.requirement.assignment_queue.restored"));
  });

  console.log("Recruitment Services assignment checks passed");
} finally {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
