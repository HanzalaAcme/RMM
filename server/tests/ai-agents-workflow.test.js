import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer } from "node:http";

process.env.NODE_ENV = "test";
process.env.RMM_TEST_SCHEMA = `ai_agents_workflow_${process.pid}`;
process.env.RMM_SUPPRESS_LISTEN = "true";
process.env.RMM_OUTBOX_WORKER = "false";
process.env.RMM_DISABLE_RATE_LIMITS = "true";
process.env.RMM_ENABLE_DEV_AUTH = "true";
process.env.RMM_JOB_BOARD_WEBHOOK_SECRET = "ai-agent-test-job-board-secret";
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
  const postingId = insert(db, "job_postings", {
    requisition_id: requisitionId,
    channel: "LinkedIn",
    locale: "en",
    url: "https://example.invalid/jobs/ai-req-001",
    status: "Published",
    source_tag: "AI-REQ-001:linkedin",
    posted_at: createdAt
  });
  return { tenantId, requisitionId, applicationId, postingId };
}

const { requisitionId, applicationId, postingId } = seedApplication();
const server = createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const loginResponse = await postJson(baseUrl, "/api/auth/staff/dev-login", { email: "amina.hassan@acme.example" });
  assert.equal(loginResponse.status, 200, "dev admin login should succeed");
  const cookie = cookieHeader(loginResponse);
  const originalStage = db.prepare("SELECT stage FROM applications WHERE id = ?").get(applicationId).stage;
  db.prepare("UPDATE applications SET stage = ? WHERE id = ?").run("Interview", applicationId);
  const queue = await fetch(`${baseUrl}/api/interviews`, { headers: { cookie } });
  assert.equal(queue.status, 200);
  const queuePayload = await queue.json();
  assert.ok(queuePayload.needs_scheduling.some((row) => Number(row.application_id) === Number(applicationId)));
  assert.ok(!queuePayload.interviews.some((row) => Number(row.application_id) === Number(applicationId)));
  db.prepare("UPDATE applications SET stage = ? WHERE id = ?").run(originalStage, applicationId);
  assert.ok(cookie.includes("rmm_session="), "login should issue a staff session cookie");

  const collectorResponse = await postJson(baseUrl, `/api/requisitions/${requisitionId}/cv-collector-agent/run`, {}, cookie);
  assert.equal(collectorResponse.status, 201, "JD-aware CV collector agent should run for an accessible requisition");
  const collectorPayload = await collectorResponse.json();
  assert.equal(collectorPayload.run.agent_type, "jd_cv_collection_review");
  assert.equal(collectorPayload.run.status, "Awaiting Human Decision");
  assert.equal(collectorPayload.run.current_step, "human_decision");
  assert.equal(collectorPayload.run.result.summary.profiles_reviewed, 1);
  assert.equal(collectorPayload.run.result.governance.no_automatic_rejection, true);
  assert.equal(collectorPayload.run.result.governance.human_review_required, true);
  assert.equal(
    Object.values(collectorPayload.run.result.buckets).flat().length,
    1,
    "every reviewed CV should be placed into exactly one advisory bucket"
  );
  const collectorRun = db.prepare("SELECT * FROM ai_agent_runs WHERE id = ?").get(collectorPayload.run.id);
  assert.equal(collectorRun.requisition_id, requisitionId, "collector run should remain tied to the selected requisition");
  assert.equal(db.prepare("SELECT status FROM applications WHERE id = ?").get(applicationId).status, "Eligible", "collector agent must not reject or move candidates automatically");

  const latestCollectorResponse = await fetch(`${baseUrl}/api/requisitions/${requisitionId}/cv-collector-agent/latest`, { headers: { cookie } });
  assert.equal(latestCollectorResponse.status, 200, "latest collector result should be reloadable");
  const latestCollectorPayload = await latestCollectorResponse.json();
  assert.equal(latestCollectorPayload.run.id, collectorPayload.run.id);

  const acceptResponse = await postJson(baseUrl, `/api/requisitions/${requisitionId}/cv-collector-agent/applications/${applicationId}/decision`, {
    decision: "accept",
    reason: "Strong JD and CV evidence confirmed by recruiter."
  }, cookie);
  assert.equal(acceptResponse.status, 200, "human reviewer should be able to accept a collected CV");
  const acceptPayload = await acceptResponse.json();
  assert.equal(acceptPayload.decision, "Accepted");
  assert.equal(db.prepare("SELECT stage FROM applications WHERE id = ?").get(applicationId).stage, "Screening");
  assert.equal(Object.values(acceptPayload.run.result.buckets).flat().find((item) => item.application_id === applicationId).human_decision, "Accepted");

  const linkedInBody = JSON.stringify({
    event_id: "linkedin-application-001",
    posting_id: postingId,
    provider_application_id: "linkedin-app-001",
    full_name: "Layla LinkedIn",
    email: "layla.linkedin@example.com",
    phone: "+971500001212",
    location: "Dubai, UAE",
    work_auth: "UAE work authorized",
    skills: ["Dynamics 365", "Finance operations"],
    languages: ["English"],
    notice_period_days: 30,
    expected_ctc: 39000,
    currency: "AED",
    resume_text: "Layla LinkedIn\nlayla.linkedin@example.com\nDynamics 365 Finance operations consultant",
    resume_file_name: "layla-linkedin.pdf",
    resume_reference: "linkedin://application/linkedin-app-001/resume",
    consent: true
  });
  const linkedInSignature = `sha256=${crypto.createHmac("sha256", process.env.RMM_JOB_BOARD_WEBHOOK_SECRET).update(linkedInBody).digest("hex")}`;
  const linkedInResponse = await fetch(`${baseUrl}/api/webhooks/job-applications/linkedin`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-rmm-signature": linkedInSignature },
    body: linkedInBody
  });
  assert.equal(linkedInResponse.status, 202, "signed LinkedIn application webhook should be staged for recruiter review");
  const linkedInPayload = await linkedInResponse.json();
  assert.equal(linkedInPayload.source, "LinkedIn");
  assert.equal(linkedInPayload.intake_status, "Pending Review");
  assert.equal(linkedInPayload.candidate_created, false);
  assert.equal(linkedInPayload.candidate_queue, false);
  assert.equal(db.prepare("SELECT id FROM candidates WHERE lower(email_normalized) = lower(?)").get("layla.linkedin@example.com"), undefined, "staged profile must not enter Candidates before acceptance");

  const intakeResponse = await fetch(`${baseUrl}/api/candidate-intake/external`, { headers: { cookie } });
  assert.equal(intakeResponse.status, 200, "staff should be able to open the external intake list");
  const intakePayload = await intakeResponse.json();
  const stagedProfile = intakePayload.profiles.find((profile) => Number(profile.id) === Number(linkedInPayload.intake_id));
  assert.equal(stagedProfile.source, "LinkedIn");
  assert.equal(stagedProfile.candidate_name, "Layla LinkedIn");
  assert.equal(stagedProfile.can_review, true);

  const externalAcceptResponse = await postJson(baseUrl, `/api/candidate-intake/external/${linkedInPayload.intake_id}/decision`, {
    decision: "accept",
    reason: "Source, resume evidence, identity, and requisition fit reviewed by recruiter."
  }, cookie);
  assert.equal(externalAcceptResponse.status, 201, "recruiter should be able to accept a reviewed external profile");
  const externalAcceptPayload = await externalAcceptResponse.json();
  assert.equal(externalAcceptPayload.decision, "Accepted");
  assert.ok(externalAcceptPayload.candidate?.id, "acceptance should create the candidate record");
  assert.ok(externalAcceptPayload.application_id, "acceptance should create the requisition application");

  const automaticRun = db.prepare("SELECT * FROM ai_agent_runs WHERE agent_type = 'jd_cv_collection_review' AND requisition_id = ? ORDER BY id DESC LIMIT 1").get(requisitionId);
  const automaticResult = parseJson(automaticRun.handoff_json, {});
  assert.equal(automaticResult.summary.profiles_reviewed, 2, "automatic agent snapshot should collect all requisition applications");
  assert.ok(automaticResult.source_breakdown.some((item) => item.source === "LinkedIn" && item.applications === 2));
  assert.equal(Object.values(automaticResult.buckets).flat().find((item) => item.application_id === applicationId).human_decision, "Accepted", "automatic refresh should preserve prior human decisions");

  const rejectResponse = await postJson(baseUrl, `/api/requisitions/${requisitionId}/cv-collector-agent/applications/${externalAcceptPayload.application_id}/decision`, {
    decision: "reject",
    reason: "Required implementation evidence is insufficient for this requisition."
  }, cookie);
  assert.equal(rejectResponse.status, 200, "human reviewer should be able to reject a collected CV with a reason");
  const rejectPayload = await rejectResponse.json();
  assert.equal(rejectPayload.decision, "Rejected");
  assert.equal(db.prepare("SELECT status FROM applications WHERE id = ?").get(externalAcceptPayload.application_id).status, "Rejected");
  assert.equal(db.prepare("SELECT reusable FROM candidate_dispositions WHERE application_id = ? ORDER BY id DESC LIMIT 1").get(externalAcceptPayload.application_id).reusable, 1, "rejected candidate should remain reusable in the talent pool");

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

  const optionsRes = await fetch(`${baseUrl}/api/interview-scheduling-options`, { headers: { cookie } });
  assert.equal(optionsRes.status, 200);
  const options = await optionsRes.json();
  assert.ok(options.applications.some((row) => Number(row.id) === Number(applicationId)));
  const interviewer = options.interviewers.find((user) => user.full_name === "Amina Hassan");
  assert.ok(interviewer);
  const schedule = {
    application_id: applicationId, type: "Technical panel",
    scheduled_start: new Date(Date.now() + 86_400_000).toISOString(),
    duration_minutes: 45, mode: "Teams", timezone: "Asia/Dubai",
    panelist_user_ids: [interviewer.id]
  };
  const created = await postJson(baseUrl, "/api/interviews", schedule, cookie);
  assert.equal(created.status, 201);
  const { created_interview_id: interviewId } = await created.json();
  const path = `/api/interviews/${interviewId}`;
  const detail = await fetch(baseUrl + path, { headers: { cookie } });
  assert.equal(detail.status, 200);
  assert.deepEqual((await detail.json()).interview.interviewers, ["Amina Hassan"]);
  const linkedMeetingId = insert(db, "planner_meetings", {
    tenant_id: db.prepare("SELECT tenant_id FROM applications WHERE id = ?").get(applicationId).tenant_id,
    application_id: applicationId, title: "Technical panel", meeting_type: "Interview",
    start_at: schedule.scheduled_start, end_at: new Date(Date.parse(schedule.scheduled_start) + 45 * 60_000).toISOString(),
    created_at: nowIso(), updated_at: nowIso(), status: "Scheduled", external_event_id: `interview:${interviewId}`
  });
  const movedStart = new Date(Date.now() + 172_800_000).toISOString();
  const moved = await fetch(`${baseUrl}${path}/schedule`, {
    method: "PATCH", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ ...schedule, scheduled_start: movedStart, reschedule_only: true })
  });
  assert.equal(moved.status, 200);
  assert.equal(db.prepare("SELECT scheduled_start FROM interviews WHERE id = ?").get(interviewId).scheduled_start, movedStart);
  assert.equal(db.prepare("SELECT start_at FROM planner_meetings WHERE id = ?").get(linkedMeetingId).start_at, movedStart);
  const feedback = await postJson(baseUrl, path + "/outcome", { score: 82, feedback_comments: "Strong technical examples." }, cookie);
  assert.equal(feedback.status, 200);
  const scorecard = db.prepare("SELECT overall, comments FROM scorecards WHERE interview_id = ?").get(interviewId);
  assert.equal(Number(scorecard.overall), 82);
  assert.equal(scorecard.comments, "Strong technical examples.");
  assert.equal(db.prepare("SELECT outcome FROM interviews WHERE id = ?").get(interviewId).outcome, "Scheduled");
  const cancelled = await postJson(baseUrl, path + "/outcome", { outcome: "Cancelled" }, cookie);
  assert.equal(cancelled.status, 200);
  assert.equal(Number((await cancelled.json()).summary.cancelled), 1);
  assert.equal(db.prepare("SELECT status FROM planner_meetings WHERE id = ?").get(linkedMeetingId).status, "Cancelled");
  assert.equal(db.prepare("SELECT stage FROM applications WHERE id = ?").get(applicationId).stage, "Interview");
  const late = await postJson(baseUrl, path + "/outcome", { score: 92, feedback_comments: "Should be refused." }, cookie);
  assert.equal(late.status, 409);
  console.log("Interview scheduling, rescheduling, feedback, and cancellation regression passed");
  console.log("AI recruitment agents workflow regression passed");
} finally {
  await new Promise((resolve) => server.close(resolve));
}
