import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { createRecruitmentServicesRouter } from "../modules/recruitment-services/index.js";
import { insert, update, json, nowIso } from "../db.js";

const originalEnv = {
  RECRUITMENT_SERVICES_ENABLED: process.env.RECRUITMENT_SERVICES_ENABLED,
  SERVICES_CLIENT_PORTAL_ENABLED: process.env.SERVICES_CLIENT_PORTAL_ENABLED,
  SERVICES_COMMERCIAL_ENABLED: process.env.SERVICES_COMMERCIAL_ENABLED,
  SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED: process.env.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED,
  SERVICES_SOURCING_ENABLED: process.env.SERVICES_SOURCING_ENABLED,
  SERVICES_FINANCE_ENABLED: process.env.SERVICES_FINANCE_ENABLED,
  SERVICES_COLLECTIONS_ENABLED: process.env.SERVICES_COLLECTIONS_ENABLED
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
    req_code: "TRIAL-SVC-FINANCE",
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
    full_name: "Aisha Finance",
    email_normalized: "aisha.finance@example.com",
    phone_normalized: "971500001235",
    nationality: "UAE",
    location: "Dubai, UAE",
    work_auth: "GCC work authorized",
    notice_period_days: 30,
    current_ctc: 30000,
    expected_ctc: 38000,
    currency: "AED",
    skills_json: json(["Dynamics 365", "Finance operations", "GCC localization", "Stakeholder management"]),
    languages_json: json(["English", "Arabic"]),
    resume_blob_id: "resume/aisha-finance.pdf",
    consent_flag: 1,
    source: "Portal",
    source_ref: "svc-finance-test",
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
  insert(db, "offers", {
    application_id: applicationId,
    grade: "G7",
    base_amount: 38000,
    allowances_json: json({ housing: 0, transport: 0 }),
    benefits_json: json(["medical"]),
    variable_pay: 0,
    currency: "AED",
    variance_percent: 0,
    status: "Accepted",
    letter_blob_id: "offers/aisha-finance.pdf",
    signature_request_count: 1,
    expiry_date: "2026-07-01",
    created_at: timestamp
  });
  insert(db, "preboarding_tasks", {
    candidate_id: candidateId,
    application_id: applicationId,
    category: "Documents",
    title: "Collect signed offer and identity documents",
    owner_role: "HR",
    due_date: "2026-06-30",
    status: "Completed",
    attachments_json: json([])
  });
  return { candidateId, applicationId };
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
    req.correlationId = "finance-test";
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
  process.env.SERVICES_FINANCE_ENABLED = "true";
  process.env.SERVICES_COLLECTIONS_ENABLED = "true";

  await withServer(async ({ baseUrl, db, audits, outbox, tenantIdValue, recruiterId, requisitionId, candidateId, applicationId }) => {
    const clientResponse = await postJson(baseUrl, "/api/recruitment-services/clients", {
      name: "ACME Banking Client",
      industry: "Banking",
      region: "UAE",
      primary_contact: { name: "Client Sponsor", email: "sponsor@example.com", phone: "+971500000001" }
    });
    assert.equal(clientResponse.status, 201);
    const clientPayload = await clientResponse.json();

    const contractResponse = await postJson(baseUrl, "/api/recruitment-services/contracts", {
      service_client_id: clientPayload.data.client.id,
      fee_model: "contingency",
      fee_percentage: 15,
      payment_terms_days: 30,
      replacement_days: 90
    });
    assert.equal(contractResponse.status, 201);
    const contractPayload = await contractResponse.json();

    const requirementResponse = await postJson(baseUrl, "/api/recruitment-services/requirements", {
      service_client_id: clientPayload.data.client.id,
      service_contract_id: contractPayload.data.contract.id,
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

    const submissionResponse = await postJson(baseUrl, "/api/recruitment-services/submissions", {
      service_requirement_id: requirementPayload.data.requirement.id,
      application_ids: [applicationId],
      recruiter_comments: "Strong D365 finance profile. Share masked profile with the client for shortlist review."
    });
    assert.equal(submissionResponse.status, 201);
    const submissionPayload = await submissionResponse.json();

    const decisionResponse = await postJson(baseUrl, `/api/recruitment-services/submissions/${submissionPayload.data.submission.id}/decisions`, {
      application_id: applicationId,
      decision: "Shortlist",
      reason: "Client shortlisted the consultant for stakeholder interview.",
      comments: "Proceed to client interview scheduling."
    });
    assert.equal(decisionResponse.status, 201);

    const placementResponse = await postJson(baseUrl, "/api/recruitment-services/placements", {
      service_requirement_id: requirementPayload.data.requirement.id,
      application_id: applicationId,
      joined_on: "2026-07-24",
      billable_amount: 38000,
      joining_notes: "Client confirmed the candidate joined on site."
    });
    assert.equal(placementResponse.status, 201);
    const placementPayload = await placementResponse.json();
    assert.equal(placementPayload.data.placement.candidate_id, candidateId);
    assert.equal(placementPayload.data.placement.application_id, applicationId);
    assert.equal(placementPayload.data.placement.status, "Billing Eligible");
    assert.equal(placementPayload.data.fee_calculation.fee_amount, 5700);

    const billingResponse = await postJson(baseUrl, `/api/recruitment-services/placements/${placementPayload.data.placement.id}/billing-instructions`, {
      billing_contact_name: "Client Finance",
      billing_contact_email: "finance@example.com",
      purchase_order_ref: "PO-2026-001",
      notes: "Bill once joining evidence is attached."
    });
    assert.equal(billingResponse.status, 201);
    const billingPayload = await billingResponse.json();
    assert.equal(billingPayload.data.billing_instruction.status, "Approved");
    assert.equal(billingPayload.data.placement.status, "Billing Initiated");

    const billingSubmitResponse = await postJson(baseUrl, `/api/recruitment-services/billing-instructions/${billingPayload.data.billing_instruction.id}/submit`, {
      reason: "Finance submitted the approved billing instruction for invoice preparation."
    });
    assert.equal(billingSubmitResponse.status, 200);
    const billingSubmitPayload = await billingSubmitResponse.json();
    assert.equal(billingSubmitPayload.data.billing_instruction.status, "Submitted");

    const billingApproveResponse = await postJson(baseUrl, `/api/recruitment-services/billing-instructions/${billingPayload.data.billing_instruction.id}/approve`, {
      reason: "Finance control approved the billing instruction."
    });
    assert.equal(billingApproveResponse.status, 200);
    const billingApprovePayload = await billingApproveResponse.json();
    assert.equal(billingApprovePayload.data.billing_instruction.status, "Approved");

    const invoiceResponse = await postJson(baseUrl, "/api/recruitment-services/invoices", {
      service_billing_instruction_id: billingPayload.data.billing_instruction.id,
      invoice_date: "2026-07-25"
    });
    assert.equal(invoiceResponse.status, 201);
    const invoicePayload = await invoiceResponse.json();
    assert.equal(invoicePayload.data.invoice.status, "Issued");
    assert.equal(invoicePayload.data.invoice.total_amount, 5700);
    assert.equal(invoicePayload.data.lines.length, 1);

    const invoiceSubmitResponse = await postJson(baseUrl, `/api/recruitment-services/invoices/${invoicePayload.data.invoice.id}/submit`, {
      reason: "Submit the invoice package to the client finance contact."
    });
    assert.equal(invoiceSubmitResponse.status, 200);
    const invoiceSubmitPayload = await invoiceSubmitResponse.json();
    assert.equal(invoiceSubmitPayload.data.invoice.status, "Submitted");

    const invoiceAcknowledgeResponse = await postJson(baseUrl, `/api/recruitment-services/invoices/${invoicePayload.data.invoice.id}/acknowledge`, {
      reason: "Client acknowledged invoice receipt."
    });
    assert.equal(invoiceAcknowledgeResponse.status, 200);
    const invoiceAcknowledgePayload = await invoiceAcknowledgeResponse.json();
    assert.equal(invoiceAcknowledgePayload.data.invoice.status, "Acknowledged");

    const partialPaymentResponse = await postJson(baseUrl, `/api/recruitment-services/invoices/${invoicePayload.data.invoice.id}/payments`, {
      amount: 2000,
      received_on: "2026-08-01",
      payment_reference: "BANK-PARTIAL-1"
    });
    assert.equal(partialPaymentResponse.status, 201);
    const partialPaymentPayload = await partialPaymentResponse.json();
    assert.equal(partialPaymentPayload.data.invoice.status, "Partially Paid");
    assert.equal(partialPaymentPayload.data.invoice.amount_paid, 2000);
    assert.equal(partialPaymentPayload.data.invoice.balance_due, 3700);

    const finalPaymentResponse = await postJson(baseUrl, `/api/recruitment-services/invoices/${invoicePayload.data.invoice.id}/payments`, {
      amount: 3700,
      received_on: "2026-08-05",
      payment_reference: "BANK-FINAL-1"
    });
    assert.equal(finalPaymentResponse.status, 201);
    const finalPaymentPayload = await finalPaymentResponse.json();
    assert.equal(finalPaymentPayload.data.invoice.status, "Paid");
    assert.equal(finalPaymentPayload.data.invoice.balance_due, 0);

    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM candidates WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_placements WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_fee_calculations WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_billing_instructions WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_invoices WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_invoice_lines WHERE tenant_id = ?").get(tenantIdValue).count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_payments WHERE tenant_id = ?").get(tenantIdValue).count, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_payment_allocations WHERE tenant_id = ?").get(tenantIdValue).count, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM service_collection_actions WHERE tenant_id = ?").get(tenantIdValue).count, 3);

    assert.ok(audits.some((entry) => entry.entity === "service_placement" && entry.action === "created"));
    assert.ok(audits.some((entry) => entry.entity === "service_invoice" && entry.action === "issued"));
    assert.ok(audits.some((entry) => entry.entity === "service_payment" && entry.action === "allocated"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.placement.created"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.invoice.issued"));
    assert.ok(outbox.some((entry) => entry.eventType === "service.payment.allocated"));
  });

  console.log("Recruitment Services placement-to-payment checks passed");
} finally {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
