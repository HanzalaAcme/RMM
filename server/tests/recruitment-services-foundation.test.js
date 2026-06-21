import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { createRecruitmentServicesRouter } from "../modules/recruitment-services/index.js";
import { insert, update, json, parseJson, nowIso } from "../db.js";

const originalEnv = {
  RECRUITMENT_SERVICES_ENABLED: process.env.RECRUITMENT_SERVICES_ENABLED,
  SERVICES_CLIENT_PORTAL_ENABLED: process.env.SERVICES_CLIENT_PORTAL_ENABLED,
  SERVICES_COMMERCIAL_ENABLED: process.env.SERVICES_COMMERCIAL_ENABLED,
  SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED: process.env.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const schemaSql = readFileSync(path.resolve(__dirname, "../schema.sql"), "utf8");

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

async function withServer(callback) {
  const db = new DatabaseSync(":memory:");
  db.exec(schemaSql);
  const tenantIdValue = insert(db, "tenants", {
    code: "test",
    name: "Test Tenant",
    region: "GCC",
    retention_months: 24,
    created_at: nowIso()
  });
  const userId = insert(db, "users", {
    tenant_id: tenantIdValue,
    full_name: "System Administrator",
    email: "admin@example.com",
    external_subject: "test-admin",
    status: "active",
    avatar_initials: "SA"
  });

  const audits = [];
  const outbox = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.tenantId = tenantIdValue;
    req.auth = { role: "Admin", actor_type: "staff", user_id: userId };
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
      tenantIdValue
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

  await withServer(async ({ baseUrl, db, audits, outbox, tenantIdValue }) => {
    const statusResponse = await fetch(`${baseUrl}/api/recruitment-services/status`);
    assert.equal(statusResponse.status, 200);
    const status = await statusResponse.json();
    assert.equal(status.data.release_gate, "gate-5");

    const clientResponse = await postJson(baseUrl, "/api/recruitment-services/clients", {
      name: "ACME Banking Client",
      industry: "Banking",
      region: "UAE",
      primary_contact: { name: "Client Sponsor", email: "sponsor@example.com", phone: "+971500000001" },
      metadata: { segment: "enterprise" }
    });
    assert.equal(clientResponse.status, 201);
    const clientPayload = await clientResponse.json();
    assert.equal(clientPayload.data.client.name, "ACME Banking Client");
    assert.equal(clientPayload.data.client.client_type, "Corporate Client");
    assert.equal(clientPayload.data.client.workflow_model, "corporate-client");
    assert.match(clientPayload.data.client.client_code, /^SVC-CLI-/);

    const contractResponse = await postJson(baseUrl, "/api/recruitment-services/contracts", {
      service_client_id: clientPayload.data.client.id,
      fee_model: "contingency",
      fee_percentage: 15,
      replacement_days: 90,
      terms: { payment_trigger: "candidate start date" }
    });
    assert.equal(contractResponse.status, 201);
    const contractPayload = await contractResponse.json();
    assert.equal(contractPayload.data.contract.service_client_id, clientPayload.data.client.id);
    assert.equal(contractPayload.data.contract.fee_percentage, 15);

    const requirementResponse = await postJson(baseUrl, "/api/recruitment-services/requirements", {
      service_client_id: clientPayload.data.client.id,
      service_contract_id: contractPayload.data.contract.id,
      title: "Senior Dynamics Consultant",
      department: "Technology",
      location: "Dubai, UAE",
      priority: "High",
      required_skills: ["Dynamics 365", "Finance operations", "GCC localization"],
      fulfillment_strategy: { sourcing_channels: ["LinkedIn", "Bayt"] },
      risk_summary: { sla: "new requirement" }
    });
    assert.equal(requirementResponse.status, 201);
    const requirementPayload = await requirementResponse.json();
    assert.equal(requirementPayload.data.requirement.service_client_name, "ACME Banking Client");
    assert.deepEqual(requirementPayload.data.requirement.required_skills.slice(0, 2), ["Dynamics 365", "Finance operations"]);

    const dashboardResponse = await fetch(`${baseUrl}/api/recruitment-services/dashboard`);
    assert.equal(dashboardResponse.status, 200);
    const dashboard = await dashboardResponse.json();
    assert.equal(dashboard.data.summary.active_clients, 1);
    assert.equal(dashboard.data.summary.open_service_requirements, 1);

    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_clients WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_contracts WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_requirements WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.deepEqual(audits.map((entry) => entry.entity), ["service_client", "service_contract", "service_requirement"]);
    assert.deepEqual(outbox.map((entry) => entry.eventType), ["service.client.created", "service.contract.created", "service.requirement.created"]);

    const verifyClientResponse = await postJson(baseUrl, `/api/recruitment-services/clients/${clientPayload.data.client.id}/verify`, {
      reason: "Enterprise prerequisites verified for service delivery."
    });
    assert.equal(verifyClientResponse.status, 200);
    const verifyClientPayload = await verifyClientResponse.json();
    assert.equal(verifyClientPayload.data.client.status, "Active");
    assert.equal(verifyClientPayload.data.last_action.action, "verified");

    const approveClientResponse = await postJson(baseUrl, `/api/recruitment-services/clients/${clientPayload.data.client.id}/approve`, {
      reason: "Client account approved for live requirements."
    });
    assert.equal(approveClientResponse.status, 200);
    const approveClientPayload = await approveClientResponse.json();
    assert.equal(approveClientPayload.data.client.status, "Active");
    assert.equal(approveClientPayload.data.last_action.action, "approved");

    const submitRequirementResponse = await postJson(baseUrl, `/api/recruitment-services/requirements/${requirementPayload.data.requirement.id}/submit`, {
      reason: "Client submitted the demand for commercial and delivery review."
    });
    assert.equal(submitRequirementResponse.status, 200);
    const submitRequirementPayload = await submitRequirementResponse.json();
    assert.equal(submitRequirementPayload.data.requirement.status, "Submitted");

    const analyzeRequirementResponse = await postJson(baseUrl, `/api/recruitment-services/requirements/${requirementPayload.data.requirement.id}/analyze`, {
      reason: "AI-assisted feasibility check before recruiter assignment."
    });
    assert.equal(analyzeRequirementResponse.status, 200);
    const analyzeRequirementPayload = await analyzeRequirementResponse.json();
    assert.equal(analyzeRequirementPayload.data.analysis.workflow_model, "corporate-client");
    assert.equal(analyzeRequirementPayload.data.requirement.risk_summary.requirement_analysis.sourcing_feasibility, "strong");

    const approveRequirementResponse = await postJson(baseUrl, `/api/recruitment-services/requirements/${requirementPayload.data.requirement.id}/sales-approve`, {
      reason: "Commercial readiness cleared for recruitment delivery."
    });
    assert.equal(approveRequirementResponse.status, 200);
    const approveRequirementPayload = await approveRequirementResponse.json();
    assert.equal(approveRequirementPayload.data.requirement.status, "Approved for Recruitment");

    assert.ok(audits.some((entry) => entry.entity === "service_client" && entry.action === "verified"));
    assert.ok(audits.some((entry) => entry.entity === "service_client" && entry.action === "approved"));
    assert.ok(audits.some((entry) => entry.entity === "service_requirement" && entry.action === "submitted"));
    assert.ok(audits.some((entry) => entry.entity === "service_requirement" && entry.action === "analyzed"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.client.verified"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.client.approved"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.requirement.submitted"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.requirement.analyzed"));

    const affiliateResponse = await postJson(baseUrl, "/api/recruitment-services/clients", {
      name: "ACME Affiliate Partner",
      industry: "Recruitment partner",
      region: "GCC / MEA",
      client_type: "Affiliate Company",
      status: "Prospect",
      primary_contact: { name: "Affiliate Sponsor", email: "affiliate@example.com", phone: "+971500000002" },
      metadata: { segment: "affiliate" }
    });
    assert.equal(affiliateResponse.status, 201);
    const affiliatePayload = await affiliateResponse.json();
    assert.equal(affiliatePayload.data.client.client_type, "Affiliate Company");
    assert.equal(affiliatePayload.data.client.workflow_model, "affiliate-company");
    assert.equal(affiliatePayload.data.client.metadata.requirement_controls.candidate_source_lock, true);
    const affiliateRow = db.prepare("SELECT client_type, metadata_json FROM service_clients WHERE id = ?").get(affiliatePayload.data.client.id);
    assert.equal(affiliateRow.client_type, "Affiliate Company");
    assert.equal(JSON.parse(affiliateRow.metadata_json).workflow_model, "affiliate-company");
    assert.equal(audits.at(-1).action, "created");
    assert.equal(outbox.at(-1).payload.client_type, "Affiliate Company");
  });

  process.env.SERVICES_CLIENT_PORTAL_ENABLED = "false";
  await withServer(async ({ baseUrl }) => {
    const disabledResponse = await fetch(`${baseUrl}/api/recruitment-services/clients`);
    assert.equal(disabledResponse.status, 403);
    const disabledPayload = await disabledResponse.json();
    assert.equal(disabledPayload.error.code, "SERVICES_WORKSTREAM_DISABLED");
    assert.equal(disabledPayload.error.required_flag, "SERVICES_CLIENT_PORTAL_ENABLED");
  });

  console.log("Recruitment Services foundation checks passed");
} finally {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
