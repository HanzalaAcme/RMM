import assert from "node:assert/strict";
import { createServer } from "node:http";

process.env.NODE_ENV = "test";
process.env.RMM_TEST_SCHEMA = `ai_agents_workflow_${process.pid}`;
process.env.RMM_SUPPRESS_LISTEN = "true";
process.env.RMM_OUTBOX_WORKER = "false";
process.env.RMM_DISABLE_RATE_LIMITS = "true";
process.env.RMM_ENABLE_DEV_AUTH = "true";
delete process.env.RMM_SEED_DEMO;
delete process.env.TWILIO_ENABLED;
delete process.env.SMTP_HOST;
delete process.env.SENDGRID_API_KEY;

const { getDb, insert, json, nowIso, parseJson } = await import("../db.js");
const app = (await import("../index.js")).default;
const db = getDb();

function cookieHeader(response) {
  const cookies = response.headers.getSetCookie?.() || [response.headers.get("set-cookie")].filter(Boolean);
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

async function postJson(baseUrl, pathName, body, cookie = "") {
  return fetch(`${baseUrl}${pathName}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {})
    },
    body: JSON.stringify(body)
  });
}

function seedApplication() {
  const createdAt = nowIso();
  const tenantId = insert(db, "tenants", {
    code: "AIAGENT",
    name: "AI Agent Test Tenant",
    region: "GCC/MEA",
    retention_months: 24,
    created_at: createdAt
  });
  const companyId = insert(db, "companies", {
    tenant_id: tenantId,
    name: "ACME Global Hub",
    country: "UAE",
    default_currency: "AED"
  });
  const departmentId = insert(db, "departments", {
    company_id: companyId,
    name: "Technology",
    cost_center: "TECH"
  });
  const locationId = insert(db, "locations", {
    company_id: companyId,
    city: "Dubai",
    country: "UAE",
    timezone: "Asia/Dubai",
    supports_arabic: 1
  });
  const adminId = insert(db, "users", {
    tenant_id: tenantId,
    full_name: "Amina Hassan",
    email: "amina.hassan@acme.example",
    external_subject: "test|amina",
    status: "active",
    avatar_initials: "AH"
  });
  insert(db, "tenant_users", {
    tenant_id: tenantId,
    user_id: adminId,
    company_id: companyId,
    country_scope: json(["UAE"]),
    status: "active",
    created_at: createdAt
  });
  const adminRole = db.prepare("SELECT id FROM roles WHERE name = 'Admin'").get();
  insert(db, "user_roles", { user_id: adminId, role_id: adminRole.id });
  const positionId = insert(db, "positions", {
    tenant_id: tenantId,
    company_id: companyId,
    department_id: departmentId,
    location_id: locationId,
    title: "D365 Finance Consultant",
    grade: "G7",
    band: "Professional",
    reports_to_user_id: adminId,
    budget_min: 30000,
    budget_max: 42000,
    currency: "AED",
    headcount: 1,
    status: "Open",
    created_at: createdAt
  });
  const requisitionId = insert(db, "requisitions", {
    tenant_id: tenantId,
    position_id: positionId,
    hiring_manager_id: adminId,
    recruiter_id: adminId,
    req_code: "AI-REQ-001",
    openings: 1,
    filled_openings: 0,
    target_start_date: "2026-07-30",
    budget_min: 30000,
    budget_max: 42000,
    currency: "AED",
    employment_type: "Permanent",
    work_mode: "Hybrid",
    sla_days: 30,
    status: "Open",
    approval_route: json([{ step: "Admin", status: "Approved" }]),
    required_skills_json: json(["Dynamics 365", "Finance operations"]),
    nice_to_have_json: json(["Arabic"]),
    jd_summary: "D365 Finance implementation for GCC rollout.",
    created_at: createdAt,
    updated_at: createdAt
  });
  const candidateId = insert(db, "candidates", {
    tenant_id: tenantId,
    full_name: "Aisha Agent",
    email_normalized: "aisha.agent@example.com",
    phone_normalized: "971500009999",
    nationality: "UAE",
    location: "Dubai, UAE",
    work_auth: "GCC work authorized",
    notice_period_days: 30,
    current_ctc: 30000,
    expected_ctc: 38000,
    currency: "AED",
    skills_json: json(["Dynamics 365", "Finance operations", "Stakeholder management"]),
    languages_json: json(["English"]),
    resume_blob_id: "resume/aisha-agent.pdf",
    consent_flag: 1,
    source: "LinkedIn",
    source_ref: "ai-agent-test",
    date_of_birth: "1992-01-01",
    profile_json: json({ summary: "D365 finance consultant" }),
    created_at: createdAt,
    last_activity_at: createdAt
  });
  const applicationId = insert(db, "applications", {
    tenant_id: tenantId,
    candidate_id: candidateId,
    requisition_id: requisitionId,
    stage: "Applied",
    score: 86,
    status: "Eligible",
    knockout_flags_json: json([]),
    matched_skills_json: json(["Dynamics 365", "Finance operations"]),
    missing_skills_json: json([]),
    source: "LinkedIn",
    referred_by_user_id: null,
    submitted_at: createdAt,
    updated_at: createdAt
  });
  return { tenantId, applicationId };
}

const { applicationId } = seedApplication();
const server = createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const loginResponse = await postJson(baseUrl, "/api/auth/staff/dev-login", { email: "amina.hassan@acme.example" });
  assert.equal(loginResponse.status, 200, "dev admin login should succeed");
  const cookie = cookieHeader(loginResponse);
  assert.ok(cookie.includes("rmm_session="), "login should issue a staff session cookie");

  const startResponse = await postJson(baseUrl, "/api/ai-insights/agents/whatsapp-screening/start", {
    application_id: applicationId,
    language: "English",
    include_jd_pdf: false
  }, cookie);
  assert.equal(startResponse.status, 201, "WhatsApp screening start should succeed");
  const startPayload = await startResponse.json();
  assert.equal(startPayload.run.status, "Contacted");
  assert.equal(startPayload.delivery.channel, "whatsapp");
  assert.ok(["queued_local", "sent", "failed"].includes(startPayload.delivery.status));
  assert.equal(startPayload.handoff.schema, "acme.ai_recruitment_handoff.v1");
  assert.equal(startPayload.handoff.compliance_contract.no_automatic_rejection, true);
  assert.ok(startPayload.delivery.outbox_event_id, "screening start should create an outbox event");

  const replyResponse = await postJson(baseUrl, `/api/ai-insights/agents/${startPayload.run.id}/reply`, {
    message: "Interested, please send the technical interview.",
    qualifier_updates: { expected_ctc: 38000, notice_days: 30 }
  }, cookie);
  assert.equal(replyResponse.status, 200, "handoff-ready reply should succeed");
  const replyPayload = await replyResponse.json();
  assert.equal(replyPayload.run.status, "Handoff Ready");
  assert.ok(replyPayload.ai_interview?.id, "handoff-ready reply should auto-queue AI technical interview");
  assert.equal(replyPayload.ai_interview.delivery.status, "queued_local", "without live credentials the candidate invite should be locally queued/skipped with evidence");
  assert.ok(replyPayload.ai_interview.delivery.link.includes(`/candidate/ai-interview/${replyPayload.ai_interview.id}`));

  const aiRun = db.prepare("SELECT * FROM ai_agent_runs WHERE id = ?").get(replyPayload.ai_interview.id);
  assert.equal(aiRun.agent_type, "ai_technical_interview");
  assert.equal(aiRun.current_step, "queued_from_screening_handoff");
  const aiHandoff = parseJson(aiRun.handoff_json, {});
  assert.equal(aiHandoff.schema, "acme.ai_recruitment_handoff.v1");
  assert.equal(aiHandoff.source_agent_run_id, startPayload.run.id);
  assert.ok(Array.isArray(aiHandoff.conversation_log), "AI interview handoff should preserve conversation trace");

  const inviteMessage = db.prepare("SELECT * FROM ai_agent_messages WHERE run_id = ? AND message_type = 'interview_invite' ORDER BY id DESC LIMIT 1").get(replyPayload.ai_interview.id);
  assert.ok(inviteMessage, "auto-queued interview should store invite message");
  const inviteMetadata = parseJson(inviteMessage.metadata_json, {});
  assert.equal(inviteMetadata.delivery.status, "queued_local");
  assert.ok(inviteMessage.content.includes(`/candidate/ai-interview/${replyPayload.ai_interview.id}`));

  const providerLog = db.prepare("SELECT * FROM provider_call_logs WHERE operation = 'ai-agent.technical-interview.invite' ORDER BY id DESC LIMIT 1").get();
  assert.ok(providerLog, "delivery attempt should be logged for diagnostics");
  assert.equal(providerLog.status, "queued_local");

  const summaryResponse = await fetch(`${baseUrl}/api/ai-insights`, { headers: { cookie } });
  assert.equal(summaryResponse.status, 200, "AI insights summary should load");
  const summaryPayload = await summaryResponse.json();
  assert.ok(summaryPayload.recruitment_agents?.kpis, "AI KPI summary should be present");
  assert.ok(summaryPayload.recruitment_agents?.guardrails?.includes("No automated rejection; human confirmation required"));

  console.log("AI recruitment agents workflow regression passed");
} finally {
  await new Promise((resolve) => server.close(resolve));
}
