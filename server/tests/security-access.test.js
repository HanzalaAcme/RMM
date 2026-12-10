import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const port = 4597;
const testSchemaIdentity = path.join(mkdtempSync(path.join(os.tmpdir(), "rmm-security-")), "postgres");
process.env.NODE_ENV = "test";
process.env.RMM_ALLOWED_ORIGINS = "http://127.0.0.1:5173";
process.env.RMM_TEST_SCHEMA = testSchemaIdentity;
process.env.RMM_SEED_DEMO = "true";
process.env.RMM_WEBHOOK_SECRET = "test-webhook-secret";
process.env.RMM_WHATSAPP_WEBHOOK_SECRET = "test-whatsapp-webhook-secret";
process.env.RMM_LINK_SIGNING_SECRET = "test-public-capability-secret-with-sufficient-entropy";
process.env.PORT = String(port);
process.env.RMM_SUPPRESS_LISTEN = "true";
process.env.RMM_OUTBOX_WORKER = "false";

const { getDb, insert, json, nowIso } = await import("../db.js");
const db = getDb();
const tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
assert.ok(tenant?.id, "seeded tenant should exist for security test");

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function createSession({ token, actorType, userId = null, candidateId = null, tenantId = tenant.id }) {
  return insert(db, "user_sessions", {
    tenant_id: tenantId,
    actor_type: actorType,
    user_id: userId,
    candidate_id: candidateId,
    session_token_hash: sha256(token),
    device_hash: `test-device-${token}`,
    ip_hash: `test-ip-${token}`,
    user_agent_hash: `test-agent-${token}`,
    status: "active",
    issued_at: nowIso(),
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    revoked_at: null,
    last_seen_at: nowIso()
  });
}

let candidate = db.prepare("SELECT id FROM candidates WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
if (!candidate) {
  const candidateId = insert(db, "candidates", {
    tenant_id: tenant.id,
    full_name: "Security Test Candidate",
    email_normalized: "security.candidate@example.com",
    phone_normalized: "971500000001",
    nationality: "UAE",
    location: "Dubai, UAE",
    work_auth: "GCC work authorized",
    notice_period_days: 30,
    current_ctc: null,
    expected_ctc: null,
    currency: "AED",
    skills_json: json(["Testing"]),
    languages_json: json(["English"]),
    resume_blob_id: null,
    consent_flag: 1,
    source: "Portal",
    source_ref: null,
    date_of_birth: null,
    profile_json: json({}),
    created_at: nowIso(),
    last_activity_at: nowIso()
  });
  candidate = { id: candidateId };
}

const recruiterUser = db.prepare(`
  SELECT u.id
  FROM users u
  JOIN user_roles ur ON ur.user_id = u.id
  JOIN roles r ON r.id = ur.role_id
  WHERE u.tenant_id = ? AND r.name = 'Recruiter'
  LIMIT 1
`).get(tenant.id) || db.prepare("SELECT id FROM users WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
assert.ok(recruiterUser?.id, "seeded recruiter user should exist");

const candidateToken = "candidate-security-session-token";
const recruiterToken = "recruiter-security-session-token";
createSession({ token: candidateToken, actorType: "candidate", candidateId: candidate.id });
createSession({ token: recruiterToken, actorType: "staff", userId: recruiterUser.id });

const salesUser = db.prepare(`
  SELECT u.id
  FROM users u
  JOIN user_roles ur ON ur.user_id = u.id
  JOIN roles r ON r.id = ur.role_id
  WHERE u.tenant_id = ? AND r.name = 'Sales - Business Development Manager'
  LIMIT 1
`).get(tenant.id);
assert.ok(salesUser?.id, "seeded Sales user should exist");
const salesToken = "sales-security-session-token";
createSession({ token: salesToken, actorType: "staff", userId: salesUser.id });

const adminUser = db.prepare(`
  SELECT u.id
  FROM users u
  JOIN user_roles ur ON ur.user_id = u.id
  JOIN roles r ON r.id = ur.role_id
  WHERE u.tenant_id = ? AND r.name = 'Admin'
  LIMIT 1
`).get(tenant.id);
assert.ok(adminUser?.id, "seeded admin user should exist");
const adminToken = "admin-security-session-token";
createSession({ token: adminToken, actorType: "staff", userId: adminUser.id });

const serviceTestAt = nowIso();
const serviceClientId = insert(db, "service_clients", {
  tenant_id: tenant.id,
  client_code: "SVC-CLI-SECURITY-DETAIL",
  name: "Security Detail Client",
  industry: "Technology",
  region: "UAE",
  status: "Active",
  metadata_json: json({}),
  created_at: serviceTestAt,
  updated_at: serviceTestAt
});
function seedServiceRequirement(code) {
  return insert(db, "service_requirements", {
    tenant_id: tenant.id,
    service_client_id: serviceClientId,
    requirement_code: code,
    title: "Security Detail Requirement",
    department: "Technology",
    location: "Dubai, UAE",
    headcount: 1,
    priority: "Medium",
    status: "Approved for Recruitment",
    required_skills_json: json(["Testing"]),
    experience_level: "Mid",
    work_mode: "Hybrid",
    currency: "AED",
    fulfillment_strategy_json: json({}),
    risk_summary_json: json({}),
    created_at: serviceTestAt,
    updated_at: serviceTestAt
  });
}
const assignedServiceRequirementId = seedServiceRequirement("SVC-REQ-SECURITY-ASSIGNED");
const unassignedServiceRequirementId = seedServiceRequirement("SVC-REQ-SECURITY-UNASSIGNED");
insert(db, "service_recruiter_assignments", {
  tenant_id: tenant.id,
  service_requirement_id: assignedServiceRequirementId,
  primary_recruiter_id: recruiterUser.id,
  priority: "Medium",
  status: "Active",
  workload_snapshot_json: json({}),
  recommendation_json: json({}),
  assigned_at: serviceTestAt,
  created_at: serviceTestAt,
  updated_at: serviceTestAt
});

const company = db.prepare("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
const interviewerRole = db.prepare("SELECT id FROM roles WHERE name = 'Interviewer' LIMIT 1").get() || {
  id: insert(db, "roles", { code: "INTERVIEWER_TEST", name: "Interviewer" })
};
const interviewerUserId = insert(db, "users", {
  tenant_id: tenant.id,
  full_name: "Security Interviewer",
  email: "security.interviewer@example.com",
  external_subject: "security|interviewer",
  status: "active",
  avatar_initials: "SI"
});
insert(db, "user_roles", { user_id: interviewerUserId, role_id: interviewerRole.id });
insert(db, "tenant_users", {
  tenant_id: tenant.id,
  user_id: interviewerUserId,
  company_id: company?.id || null,
  country_scope: json(["UAE"]),
  status: "active",
  created_at: nowIso()
});
let interviewerToken = "interviewer-security-session-token";
createSession({ token: interviewerToken, actorType: "staff", userId: interviewerUserId });

const { default: app } = await import("../index.js");
const server = app.listen(port, "127.0.0.1");

function signedHeaders(body) {
  const raw = Buffer.from(JSON.stringify(body));
  return {
    "content-type": "application/json",
    "x-rmm-tenant-id": String(tenant.id),
    "x-rmm-signature": `sha256=${crypto.createHmac("sha256", process.env.RMM_WEBHOOK_SECRET).update(raw).digest("hex")}`
  };
}

try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("API did not start for security test")), 8000);
    server.once("listening", () => {
      clearTimeout(timer);
      resolve();
    });
    server.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });

  const candidateCookie = `rmm_session=${encodeURIComponent(candidateToken)}`;
  const recruiterCookie = `rmm_session=${encodeURIComponent(recruiterToken)}`;

  const careerJobs = await fetch(`http://127.0.0.1:${port}/api/careers/jobs`);
  assert.equal(careerJobs.status, 200, "public career jobs must load against PostgreSQL");

  const staffOnly = await fetch(`http://127.0.0.1:${port}/api/candidates`, { headers: { cookie: candidateCookie } });
  assert.equal(staffOnly.status, 403, "candidate session must be blocked from staff candidate directory");
  assert.equal((await staffOnly.json()).error.code, "STAFF_ACCESS_REQUIRED");

  const assignedDetail = await fetch(`http://127.0.0.1:${port}/api/records/service_requirement/${assignedServiceRequirementId}`, { headers: { cookie: recruiterCookie } });
  assert.equal(assignedDetail.status, 200, "recruiter must open an assigned service requirement");
  assert.equal((await assignedDetail.json()).record.id, assignedServiceRequirementId);
  const unassignedDetail = await fetch(`http://127.0.0.1:${port}/api/records/service_requirement/${unassignedServiceRequirementId}`, { headers: { cookie: recruiterCookie } });
  assert.equal(unassignedDetail.status, 404, "recruiter must not open an unassigned service requirement");
  const recruiterClientDetail = await fetch(`http://127.0.0.1:${port}/api/records/service_client/${serviceClientId}`, { headers: { cookie: recruiterCookie } });
  assert.equal(recruiterClientDetail.status, 403, "recruiter requirement access must not grant client record access");

  const ownWorkspace = await fetch(`http://127.0.0.1:${port}/api/candidate/me`, { headers: { cookie: candidateCookie } });
  assert.equal(ownWorkspace.status, 200, "candidate session should access own workspace");
  const ownBody = await ownWorkspace.json();
  assert.equal(ownBody.success, true);
  assert.equal(ownBody.data.profile.id, candidate.id);

  const deniedCors = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { origin: "https://evil.example" } });
  assert.equal(deniedCors.status, 403, "unknown CORS origin should be rejected");

  const malformedCookie = await fetch(`http://127.0.0.1:${port}/api/auth/me`, { headers: { cookie: "rmm_session=%ZZ" } });
  assert.equal(malformedCookie.status, 200, "malformed percent-encoded cookies must not crash request processing");
  assert.equal((await malformedCookie.json()).authenticated, false);

  const missingCallCapability = await fetch(`http://127.0.0.1:${port}/api/ai-interview-calls/1/script`);
  assert.equal(missingCallCapability.status, 401, "AI call scripts must require a signed capability");
  const expiredAt = Math.floor(Date.now() / 1000) - 60;
  const expiredSignature = crypto.createHmac("sha256", process.env.RMM_LINK_SIGNING_SECRET)
    .update(`ai-interview-call:1:${expiredAt}`).digest("base64url");
  const expiredCallCapability = await fetch(`http://127.0.0.1:${port}/api/ai-interview-calls/1/script`, {
    headers: { "x-rmm-capability": `${expiredAt}.${expiredSignature}` }
  });
  assert.equal(expiredCallCapability.status, 401, "expired public capabilities must be rejected");
  const futureAt = Math.floor(Date.now() / 1000) + 300;
  const futureSignature = crypto.createHmac("sha256", process.env.RMM_LINK_SIGNING_SECRET)
    .update(`ai-interview-call:999999:${futureAt}`).digest("base64url");
  const acceptedCallCapability = await fetch(`http://127.0.0.1:${port}/api/ai-interview-calls/999999/script`, {
    headers: { "x-rmm-capability": `${futureAt}.${futureSignature}` }
  });
  assert.equal(acceptedCallCapability.status, 404, "a valid capability must pass authentication and reach object lookup");

  const demoPacket = await fetch(`http://127.0.0.1:${port}/api/client-portal/demo/latest`);
  assert.equal(demoPacket.status, 404, "client packet demo-token helper must be disabled outside explicit test-helper mode");

  const intakeOptions = await fetch(`http://127.0.0.1:${port}/api/client-portal/intake/options`);
  assert.deepEqual((await intakeOptions.json()).data.clients, [], "public intake options must not disclose client contacts");

  const unknownClientLogin = await fetch(`http://127.0.0.1:${port}/api/client-portal/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "unknown-client@example.invalid", password: "not-the-password" })
  });
  assert.equal(unknownClientLogin.status, 401, "unknown client accounts must use the generic credential failure response");
  assert.equal((await unknownClientLogin.json()).error.code, "CLIENT_PORTAL_INVALID_CREDENTIALS");

  const clientEmail = "verification-disabled-client@example.com";
  const clientPassword = "ClientTest!12345";
  const clientRegistration = await fetch(`http://127.0.0.1:${port}/api/client-portal/accounts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contact: { full_name: "Verification Test Client", email: clientEmail, role: "Hiring Manager", password: clientPassword },
      company: { name: "Verification Test Company", industry: "Technology", country: "Bahrain" }
    })
  });
  assert.equal(clientRegistration.status, 201, "client registration should not depend on email delivery");
  const registeredClient = (await clientRegistration.json()).data.client;
  assert.equal(registeredClient.status, "Pending Approval", "DM approval must still be required");
  assert.equal(registeredClient.portal_credential_status, "active", "new client credentials should not wait for email verification");
  const registeredOwner = db.prepare("SELECT id, credential_status FROM client_portal_users WHERE service_client_id = ? AND tenant_id = ?").get(registeredClient.id, tenant.id);
  assert.equal(registeredOwner.credential_status, "active");
  assert.equal(db.prepare("SELECT count(*) AS count FROM client_portal_tokens WHERE service_client_id = ? AND purpose = 'email_verification'").get(registeredClient.id).count, 0);

  async function loginClient(password) {
    return fetch(`http://127.0.0.1:${port}/api/client-portal/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: clientEmail, password })
    });
  }
  const wrongClientPassword = await loginClient("WrongPassword!123");
  assert.equal(wrongClientPassword.status, 401, "disabling email verification must not weaken password checks");
  const pendingClientLogin = await loginClient(clientPassword);
  assert.equal(pendingClientLogin.status, 200);
  assert.equal((await pendingClientLogin.json()).data.access, "pending_approval", "valid credentials must not bypass DM approval");
  assert.equal(pendingClientLogin.headers.get("set-cookie"), null, "pending clients must not receive workspace sessions");

  db.prepare("UPDATE service_clients SET status = 'Active', portal_credential_status = 'pending_verification' WHERE id = ?").run(registeredClient.id);
  db.prepare("UPDATE client_portal_users SET credential_status = 'pending_verification' WHERE id = ?").run(registeredOwner.id);
  const legacyClientLogin = await loginClient(clientPassword);
  assert.equal(legacyClientLogin.status, 200, "previously registered clients should no longer be blocked by email verification");
  assert.equal((await legacyClientLogin.json()).data.client.status, "Active");
  assert.match(legacyClientLogin.headers.get("set-cookie") || "", /rmm_client_session=/, "approved client should receive a portal session");

  const unknownCandidateStart = await fetch(`http://127.0.0.1:${port}/api/auth/candidate/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "unknown-candidate@example.invalid" })
  });
  assert.equal(unknownCandidateStart.status, 200, "candidate OTP start must not reveal whether an identity exists");
  assert.equal((await unknownCandidateStart.json()).challenge, "email_otp");

  const webhookBody = { run_id: 999999, message: "Hello", provider_message_id: "security-webhook-proof" };
  const webhookRaw = JSON.stringify(webhookBody);
  const unsignedWebhook = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp/ai-screening`, {
    method: "POST", headers: { "content-type": "application/json" }, body: webhookRaw
  });
  assert.equal(unsignedWebhook.status, 401, "WhatsApp mutation webhooks must reject missing signatures");
  const webhookSignature = crypto.createHmac("sha256", process.env.RMM_WHATSAPP_WEBHOOK_SECRET).update(webhookRaw).digest("hex");
  const signedWebhook = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp/ai-screening`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-rmm-signature": webhookSignature },
    body: webhookRaw
  });
  assert.equal(signedWebhook.status, 404, "a correctly signed WhatsApp webhook must reach its run lookup");

  const staffAllowed = await fetch(`http://127.0.0.1:${port}/api/candidates`, { headers: { cookie: recruiterCookie } });
  assert.equal(staffAllowed.status, 200, "staff session should access staff candidate directory");
  const candidateDirectory = await staffAllowed.json();
  const resumeForm = new FormData();
  resumeForm.set(
    "resume",
    new Blob([
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n",
      "Security Upload Candidate\nsecurity.upload@example.com\nReact Node.js\n%%EOF"
    ], { type: "application/pdf" }),
    "security-upload-candidate.pdf"
  );
  const parsedResumeResponse = await fetch(`http://127.0.0.1:${port}/api/candidates/parse-resume`, {
    method: "POST",
    headers: { cookie: recruiterCookie },
    body: resumeForm
  });
  assert.equal(parsedResumeResponse.status, 200, "staff CV parsing should durably stage the uploaded document");
  const parsedResumeBody = await parsedResumeResponse.json();
  assert.ok(parsedResumeBody.pending_upload_id, "parsed CV should return a server-owned pending upload reference");

  const createdCandidateResponse = await fetch(`http://127.0.0.1:${port}/api/candidates`, {
    method: "POST",
    headers: { cookie: recruiterCookie, "content-type": "application/json" },
    body: JSON.stringify({
      full_name: "Security Upload Candidate",
      email: "security.upload@example.com",
      phone: "971500000099",
      nationality: "UAE",
      location: "Dubai, UAE",
      work_auth: "GCC work authorized",
      notice_period_days: 30,
      current_ctc: null,
      expected_ctc: null,
      currency: "AED",
      skills: ["React", "Node.js"],
      languages: ["English"],
      source: "Recruiter upload",
      source_ref: "security-upload-candidate.pdf",
      resume_file_name: "security-upload-candidate.pdf",
      pending_upload_id: parsedResumeBody.pending_upload_id
    })
  });
  assert.equal(createdCandidateResponse.status, 201, "staff should create a candidate with the staged CV");
  const createdCandidate = (await createdCandidateResponse.json()).candidate;
  const createdCandidateDetail = await fetch(`http://127.0.0.1:${port}/api/records/candidate/${createdCandidate.id}`, {
    headers: { cookie: recruiterCookie }
  });
  assert.equal(createdCandidateDetail.status, 200);
  const createdCandidateRecord = (await createdCandidateDetail.json()).record;
  assert.equal(createdCandidateRecord.documents.length, 1, "new candidate profile should show the uploaded CV");
  assert.equal(createdCandidateRecord.ai_readout.profile_quality, "Resume attached", "candidate overview should reflect the linked CV");
  const createdDocumentView = await fetch(
    `http://127.0.0.1:${port}/api/candidate-documents/${createdCandidateRecord.documents[0].id}/view`,
    { headers: { cookie: recruiterCookie } }
  );
  assert.equal(createdDocumentView.status, 200, "stored CV should remain viewable after the parsing temp file is deleted");
  const interviewerDocumentEnumeration = await fetch(
    `http://127.0.0.1:${port}/api/candidate-documents/${createdCandidateRecord.documents[0].id}/view`,
    { headers: { cookie: `rmm_session=${encodeURIComponent(interviewerToken)}` } }
  );
  assert.equal(interviewerDocumentEnumeration.status, 404, "an unassigned interviewer must not enumerate candidate documents");

  const idleToken = "expired-idle-security-session";
  createSession({ token: idleToken, actorType: "staff", userId: recruiterUser.id });
  db.prepare("UPDATE user_sessions SET last_seen_at = ? WHERE session_token_hash = ?")
    .run(new Date(Date.now() - 31 * 60_000).toISOString(), sha256(idleToken));
  const idleSession = await fetch(`http://127.0.0.1:${port}/api/auth/me`, {
    headers: { cookie: `rmm_session=${encodeURIComponent(idleToken)}` }
  });
  assert.equal((await idleSession.json()).authenticated, false, "staff sessions must expire after the heartbeat lease lapses");

  const backgroundedMobileToken = "backgrounded-mobile-security-session";
  createSession({ token: backgroundedMobileToken, actorType: "staff", userId: recruiterUser.id });
  db.prepare("UPDATE user_sessions SET last_seen_at = ? WHERE session_token_hash = ?")
    .run(new Date(Date.now() - 29 * 60_000).toISOString(), sha256(backgroundedMobileToken));
  const backgroundedMobileSession = await fetch(`http://127.0.0.1:${port}/api/auth/me`, {
    headers: { cookie: `rmm_session=${encodeURIComponent(backgroundedMobileToken)}` }
  });
  assert.equal((await backgroundedMobileSession.json()).authenticated, true, "staff sessions should tolerate a briefly backgrounded mobile tab within the idle lease");

  const firstCandidate = candidateDirectory.candidates?.[0];
  if (firstCandidate) {
    const candidateDetail = await fetch(`http://127.0.0.1:${port}/api/records/candidate/${firstCandidate.id}`, { headers: { cookie: recruiterCookie } });
    assert.equal(candidateDetail.status, 200, "staff should open rich candidate record details");
    const candidateDetailBody = await candidateDetail.json();
    assert.ok(candidateDetailBody.record.subsections.includes("documents"), "candidate detail should expose document subsection");
    assert.ok(Array.isArray(candidateDetailBody.record.applications_detail), "candidate detail should include related application details");
  }

  const pipelineFiltered = await fetch(`http://127.0.0.1:${port}/api/pipeline?stage=Interview&minScore=70`, { headers: { cookie: recruiterCookie } });
  assert.equal(pipelineFiltered.status, 200, "pipeline filters should be accepted by API");
  const pipelineFilteredBody = await pipelineFiltered.json();
  assert.equal(pipelineFilteredBody.filters.stage, "Interview");
  assert.ok(pipelineFilteredBody.columns.every((column) => column.stage === "Interview" || column.cards.length === 0));

  const salesPipeline = await fetch(`http://127.0.0.1:${port}/api/pipeline`, { headers: { cookie: `rmm_session=${encodeURIComponent(salesToken)}` } });
  assert.equal(salesPipeline.status, 200, "Sales workspace should access its ownership-scoped pipeline");
  const salesPipelineBody = await salesPipeline.json();
  assert.ok(Array.isArray(salesPipelineBody.columns), "Sales pipeline should return the stage board contract");
  const firstPipelineCard = pipelineFilteredBody.columns.flatMap((column) => column.cards)[0];
  if (firstPipelineCard) {
    const applicationDetail = await fetch(`http://127.0.0.1:${port}/api/records/application/${firstPipelineCard.id}`, { headers: { cookie: recruiterCookie } });
    assert.equal(applicationDetail.status, 200, "staff should open rich application record details");
    const applicationDetailBody = await applicationDetail.json();
    assert.ok(applicationDetailBody.record.subsections.includes("events"), "application detail should include event timeline");
    assert.ok(Array.isArray(applicationDetailBody.record.allowed_transitions), "application detail should include allowed transitions");

    const directApplicationDetail = await fetch(`http://127.0.0.1:${port}/api/applications/${firstPipelineCard.id}`, { headers: { cookie: recruiterCookie } });
    assert.equal(directApplicationDetail.status, 200, "application detail API should load selected pipeline card");
    const directApplicationBody = await directApplicationDetail.json();
    assert.equal(directApplicationBody.id, firstPipelineCard.id);
    assert.ok(Array.isArray(directApplicationBody.events), "application detail API should include timeline events");

    const transitionMetadata = await fetch(`http://127.0.0.1:${port}/api/applications/${firstPipelineCard.id}/transitions`, { headers: { cookie: recruiterCookie } });
    assert.equal(transitionMetadata.status, 200, "application transition metadata should be available");
    const transitionBody = await transitionMetadata.json();
    assert.ok(Array.isArray(transitionBody.allowed_transitions), "transition metadata should include allowed transitions");
  }

  const requisition = db.prepare("SELECT id FROM requisitions WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
  assert.ok(requisition?.id, "demo data should include a requisition for JD optimizer tests");
  const jdOptimize = await fetch(`http://127.0.0.1:${port}/api/ai/requisitions/${requisition.id}/jd-optimize`, {
    method: "POST",
    headers: { cookie: recruiterCookie, "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(jdOptimize.status, 200, "JD optimizer should run for an existing requisition");
  const jdOptimizeBody = await jdOptimize.json();
  assert.equal(jdOptimizeBody.prompt_version, "rmm-jd-optimizer-v1");
  assert.ok(jdOptimizeBody.optimized?.summary, "JD optimizer should return optimized summary");

  const jdApply = await fetch(`http://127.0.0.1:${port}/api/requisitions/${requisition.id}/job-description`, {
    method: "PATCH",
    headers: { cookie: recruiterCookie, "content-type": "application/json" },
    body: JSON.stringify({
      confirmed: true,
      title: jdOptimizeBody.optimized.title,
      required_skills: jdOptimizeBody.optimized.must_have_skills,
      nice_to_have: jdOptimizeBody.optimized.preferred_skills,
      jd_summary: jdOptimizeBody.optimized.summary,
      optimizer_result: jdOptimizeBody
    })
  });
  assert.equal(jdApply.status, 200, "optimized JD should be persisted after confirmation");
  const jdVersions = await fetch(`http://127.0.0.1:${port}/api/requisitions/${requisition.id}/job-description/versions`, { headers: { cookie: recruiterCookie } });
  assert.equal(jdVersions.status, 200, "JD version history should load");
  assert.ok((await jdVersions.json()).versions.length >= 1, "JD apply should create at least one version row");

  const agenciesResponse = await fetch(`http://127.0.0.1:${port}/api/agencies`, { headers: { cookie: recruiterCookie } });
  assert.equal(agenciesResponse.status, 200, "agency list should be available to recruiter");
  const agenciesBody = await agenciesResponse.json();
  assert.ok(agenciesBody.agencies.length >= 6, "demo mode should expose multiple agencies for vendor testing");
  const firstAgency = agenciesBody.agencies[0];
  const agencyDetail = await fetch(`http://127.0.0.1:${port}/api/agencies/${firstAgency.id}`, { headers: { cookie: recruiterCookie } });
  assert.equal(agencyDetail.status, 200, "agency detail endpoint should load selected partner");
  const agencyAssign = await fetch(`http://127.0.0.1:${port}/api/agencies/${firstAgency.id}/assign-requisition`, {
    method: "POST",
    headers: { cookie: recruiterCookie, "content-type": "application/json" },
    body: JSON.stringify({ requisition_id: requisition.id, notes: "Security test assignment" })
  });
  assert.equal(agencyAssign.status, 200, "agency assignment endpoint should persist requisition coverage");
  const agencySubmissions = await fetch(`http://127.0.0.1:${port}/api/agencies/${firstAgency.id}/submissions`, { headers: { cookie: recruiterCookie } });
  assert.equal(agencySubmissions.status, 200, "agency submissions endpoint should load selected partner submissions");

  const preboardingTask = db.prepare("SELECT id FROM preboarding_tasks ORDER BY id LIMIT 1").get();
  if (preboardingTask?.id) {
    const preboardingDetail = await fetch(`http://127.0.0.1:${port}/api/records/preboarding_task/${preboardingTask.id}`, { headers: { cookie: recruiterCookie } });
    assert.equal(preboardingDetail.status, 200, "preboarding task backend detail should load");
    const preboardingBody = await preboardingDetail.json();
    assert.ok(preboardingBody.record.subsections.includes("evidence"), "preboarding detail should include evidence subsection");
  }

  const jobPosting = db.prepare("SELECT id FROM job_postings ORDER BY id LIMIT 1").get();
  if (jobPosting?.id) {
    const jobPostingDetail = await fetch(`http://127.0.0.1:${port}/api/records/job_posting/${jobPosting.id}`, { headers: { cookie: recruiterCookie } });
    assert.equal(jobPostingDetail.status, 200, "job posting backend detail should load");
    const jobPostingBody = await jobPostingDetail.json();
    assert.ok(jobPostingBody.record.subsections.includes("publishing_policy"), "job posting detail should include publishing policy subsection");
  }

  const offerForSignature = db.prepare(`
    SELECT o.id, c.full_name AS candidate_name, c.email_normalized AS candidate_email
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.tenant_id = ?
    ORDER BY o.id DESC
    LIMIT 1
  `).get(tenant.id);
  assert.ok(offerForSignature?.id, "demo data should include an offer for signature workflow tests");
  const signatureForm = new FormData();
  signatureForm.set("signer_name", offerForSignature.candidate_name);
  signatureForm.set("candidate_email", offerForSignature.candidate_email);
  signatureForm.set("candidate_phone", "971500000000");
  signatureForm.set("message", "Security regression signature request.");
  const signatureResponse = await fetch(`http://127.0.0.1:${port}/api/offers/${offerForSignature.id}/send-signature`, {
    method: "POST",
    headers: { cookie: recruiterCookie },
    body: signatureForm
  });
  assert.equal(signatureResponse.status, 200, "multipart signature request should not lose tenant context");
  const signatureBody = await signatureResponse.json();
  assert.ok(signatureBody.signature, "signature workflow should return signature result metadata");
  assert.equal(signatureBody.signature.signer_email, offerForSignature.candidate_email);

  for (const token of [recruiterToken, salesToken, candidateToken]) {
    for (const route of ["/audit", "/audit/summary", "/audit/export", "/audit/1", "/records/audit/1"]) {
      const response = await fetch(`http://127.0.0.1:${port}/api${route}`, { headers: { cookie: `rmm_session=${token}` } });
      assert.equal(response.status, 403, `${route} must be restricted to Audit roles`);
    }
  }
  const auditHeaders = { cookie: `rmm_session=${adminToken}` };
  const auditList = await fetch(`http://127.0.0.1:${port}/api/audit?limit=20`, { headers: auditHeaders });
  assert.equal(auditList.status, 200);
  const auditListBody = await auditList.json();
  assert.ok(auditListBody.success);
  assert.ok(Array.isArray(auditListBody.data.audit));
  const auditSummary = await fetch(`http://127.0.0.1:${port}/api/audit/summary`, { headers: auditHeaders });
  assert.equal(auditSummary.status, 200);
  const auditExport = await fetch(`http://127.0.0.1:${port}/api/audit/export?limit=10`, { headers: auditHeaders });
  assert.equal(auditExport.status, 200);

  const priorityRun = await fetch(`http://127.0.0.1:${port}/api/ai/interviews/prioritize`, {
    method: "POST",
    headers: { cookie: recruiterCookie, "content-type": "application/json" },
    body: JSON.stringify({ maximum_candidates: 50 })
  });
  assert.equal(priorityRun.status, 201, "recruiter should run deterministic interview prioritization");
  const priorityRunBody = await priorityRun.json();
  assert.equal(priorityRunBody.provider_mode, "local");
  assert.equal(priorityRunBody.formula_version, "interview-priority-local-v1");
  assert.ok(priorityRunBody.results.length > 0, "priority run should score seeded eligible applications");
  assert.ok(priorityRunBody.results[0].component_scores.candidate_job_match, "priority results should include component breakdown");

  const priorityList = await fetch(`http://127.0.0.1:${port}/api/ai/interviews/priorities?page_size=10`, { headers: { cookie: recruiterCookie } });
  assert.equal(priorityList.status, 200, "recruiter should list priority queue");
  const priorityListBody = await priorityList.json();
  const firstPriority = priorityListBody.results[0];
  assert.ok(firstPriority?.application_id, "priority list should include application ids");
  const priorityDetail = await fetch(`http://127.0.0.1:${port}/api/ai/interviews/priorities/${firstPriority.application_id}`, { headers: { cookie: recruiterCookie } });
  assert.equal(priorityDetail.status, 200, "priority detail endpoint should load by application");
  const priorityDetailBody = await priorityDetail.json();
  assert.equal(priorityDetailBody.result.application_id, firstPriority.application_id);
  const overridePriority = await fetch(`http://127.0.0.1:${port}/api/ai/interviews/priorities/${firstPriority.application_id}/override`, {
    method: "POST",
    headers: { cookie: recruiterCookie, "content-type": "application/json" },
    body: JSON.stringify({ override_category: "High", reason: "Recruiter reviewed urgent stakeholder need." })
  });
  assert.equal(overridePriority.status, 201, "authorized recruiter should store priority override");
  const overrideBody = await overridePriority.json();
  assert.equal(overrideBody.result.override_category, "High");
  assert.ok(overrideBody.result.calculated_category, "override must preserve calculated category separately");

  const adminOnly = await fetch(`http://127.0.0.1:${port}/api/admin/master-data`, { headers: { cookie: recruiterCookie } });
  assert.equal(adminOnly.status, 403, "non-admin staff should be blocked from admin-only master data");

  const maintenanceImpersonation = await fetch(`http://127.0.0.1:${port}/api/auth/admin/impersonate`, {
    method: "POST",
    headers: {
      cookie: `rmm_session=${encodeURIComponent(adminToken)}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ user_id: recruiterUser.id })
  });
  assert.equal(
    maintenanceImpersonation.status,
    409,
    "authenticated Super Admin should reach maintenance impersonation session preservation"
  );
  assert.equal(
    (await maintenanceImpersonation.json()).error.code,
    "ADMIN_SESSION_NOT_PRESERVABLE",
    "maintenance impersonation must authenticate the Super Admin before checking refresh-cookie preservation"
  );

  const recruiterAccessMutation = await fetch(`http://127.0.0.1:${port}/api/admin/users/${interviewerUserId}/access`, {
    method: "PATCH",
    headers: { cookie: recruiterCookie, "content-type": "application/json" },
    body: JSON.stringify({ access: "inactive", revoke_sessions: true })
  });
  assert.equal(recruiterAccessMutation.status, 403, "non-admin staff must not change user access");

  const selfDisable = await fetch(`http://127.0.0.1:${port}/api/admin/users/${adminUser.id}/access`, {
    method: "PATCH",
    headers: { cookie: `rmm_session=${encodeURIComponent(adminToken)}`, "content-type": "application/json" },
    body: JSON.stringify({ access: "inactive", revoke_sessions: true })
  });
  assert.equal(selfDisable.status, 409, "Super Admin must not disable their own account");

  const disableInterviewer = await fetch(`http://127.0.0.1:${port}/api/admin/users/${interviewerUserId}/access`, {
    method: "PATCH",
    headers: { cookie: `rmm_session=${encodeURIComponent(adminToken)}`, "content-type": "application/json" },
    body: JSON.stringify({ access: "inactive", revoke_sessions: true })
  });
  assert.equal(disableInterviewer.status, 200, "Super Admin should disable a tenant staff user");
  const disabledInterviewer = await disableInterviewer.json();
  assert.equal(disabledInterviewer.user.status, "inactive");
  assert.equal(disabledInterviewer.sessions_revoked, 1, "disabling access should revoke active sessions");
  const revokedInterviewerSession = await fetch(`http://127.0.0.1:${port}/api/auth/me`, {
    headers: { cookie: `rmm_session=${encodeURIComponent(interviewerToken)}` }
  });
  assert.equal((await revokedInterviewerSession.json()).authenticated, false, "revoked staff session must stop authenticating immediately");
  assert.ok(
    db.prepare("SELECT id FROM audit_logs WHERE tenant_id = ? AND entity = 'StaffAccess' AND entity_id = ? AND action = 'access.revoked'").get(tenant.id, interviewerUserId),
    "staff access revocation should be recorded in the audit trail"
  );

  const restoreInterviewer = await fetch(`http://127.0.0.1:${port}/api/admin/users/${interviewerUserId}/access`, {
    method: "PATCH",
    headers: { cookie: `rmm_session=${encodeURIComponent(adminToken)}`, "content-type": "application/json" },
    body: JSON.stringify({ access: "active", revoke_sessions: true })
  });
  assert.equal(restoreInterviewer.status, 200, "Super Admin should restore tenant staff access");
  interviewerToken = "interviewer-security-session-token-restored";
  createSession({ token: interviewerToken, actorType: "staff", userId: interviewerUserId });

  const readinessBlocked = await fetch(`http://127.0.0.1:${port}/api/admin/integrations/readiness`, { headers: { cookie: recruiterCookie } });
  assert.equal(readinessBlocked.status, 403, "non-admin staff should be blocked from integration readiness");
  const readinessAllowed = await fetch(`http://127.0.0.1:${port}/api/admin/integrations/readiness`, { headers: { cookie: `rmm_session=${encodeURIComponent(adminToken)}` } });
  assert.equal(readinessAllowed.status, 200, "admin should access integration readiness");

  const operationsBlocked = await fetch(`http://127.0.0.1:${port}/api/admin/operations`, { headers: { cookie: recruiterCookie } });
  assert.equal(operationsBlocked.status, 403, "non-admin staff should be blocked from operations readiness");
  const operationsAllowed = await fetch(`http://127.0.0.1:${port}/api/admin/operations`, {
    headers: { cookie: `rmm_session=${encodeURIComponent(adminToken)}` }
  });
  assert.equal(operationsAllowed.status, 200, "admin should access operations readiness");
  const operationsBody = await operationsAllowed.json();
  assert.equal(operationsBody.success, true);
  assert.ok(Array.isArray(operationsBody.data?.checks), "operations readiness should expose promotion checks");
  assert.ok(
    operationsBody.data?.staff_by_role?.some((entry) => entry.role === "Admin" && Number(entry.count) >= 1),
    "operations readiness should report the active Admin identity"
  );
  const readinessBody = await readinessAllowed.json();
  assert.ok(readinessBody.providers.some((provider) => provider.provider_key === "amazon-bedrock"));
  assert.equal(JSON.stringify(readinessBody).includes(process.env.RMM_WEBHOOK_SECRET), false, "readiness must not leak secret values");

  const csrfOrigin = "http://127.0.0.1:5173";
  const csrfBlocked = await fetch(`http://127.0.0.1:${port}/api/integrations/twilio/test`, {
    method: "POST",
    headers: { cookie: `rmm_session=${encodeURIComponent(adminToken)}`, origin: csrfOrigin, "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(csrfBlocked.status, 403, "browser-origin mutation without CSRF should be rejected");
  const csrfIssue = await fetch(`http://127.0.0.1:${port}/api/auth/csrf`, { headers: { origin: csrfOrigin } });
  assert.equal(csrfIssue.status, 200, "CSRF token endpoint should issue token");
  const csrfBody = await csrfIssue.json();
  const csrfCookie = csrfIssue.headers.get("set-cookie")?.split(";")[0];
  assert.ok(csrfBody.csrfToken && csrfCookie, "CSRF token and cookie should be returned");
  const csrfAllowed = await fetch(`http://127.0.0.1:${port}/api/integrations/twilio/test`, {
    method: "POST",
    headers: {
      cookie: `rmm_session=${encodeURIComponent(adminToken)}; ${csrfCookie}`,
      origin: csrfOrigin,
      "content-type": "application/json",
      "x-csrf-token": csrfBody.csrfToken
    },
    body: "{}"
  });
  assert.equal(csrfAllowed.status, 200, "browser-origin mutation with valid CSRF should be allowed");

  const staffBase = `http://127.0.0.1:${port}`;
  const adminCookie = `rmm_session=${encodeURIComponent(adminToken)}`;
  function staffRequest(route, method, data, session = adminCookie) {
    return fetch(staffBase + route, {
      method,
      headers: { cookie: `${session}; ${csrfCookie}`, origin: csrfOrigin, "x-csrf-token": csrfBody.csrfToken, "content-type": "application/json" },
      ...(data ? { body: JSON.stringify(data) } : {})
    });
  }
  const profileEditRoute = `/api/candidates/${createdCandidateRecord.id}/profile`;
  const editedCandidate = await staffRequest(profileEditRoute, "PATCH", {
    full_name: "Candidate Profile Regression", nationality: "Indian", location: "Bengaluru",
    work_auth: "Authorized", experience_years: 2.5, linkedin_url: "linkedin.com/in/profile-test",
    current_ctc: 0, expected_ctc: 125000, currency: "inr", notice_period_days: 0,
    skills: ["SQL", "SQL", "Java"], languages: ["English", "Hindi"], profile_type: "Specialist",
    certifications: ["Example certification"], summary: "Works on integrations.", source: "Referral",
    source_ref: "Internal referral"
  });
  assert.equal(editedCandidate.status, 200);
  const editedProfileData = await staffRequest(`/api/records/candidate/${createdCandidateRecord.id}`, "GET");
  const editedProfile = (await editedProfileData.json()).record;
  assert.equal(editedProfile.full_name, "Candidate Profile Regression");
  assert.equal(editedProfile.profile.experience_years, 2.5);
  assert.equal(editedProfile.profile.linkedin_url, "https://linkedin.com/in/profile-test");
  assert.equal(editedProfile.profile.summary, "Works on integrations.");
  assert.equal(editedProfile.notice_period_days, 0);
  assert.equal(editedProfile.current_ctc, 0);
  assert.equal(editedProfile.currency, "INR");
  assert.deepEqual(editedProfile.skills, ["SQL", "Java"]);
  assert.deepEqual(editedProfile.profile.certifications, ["Example certification"]);
  assert.equal(editedProfile.documents[0].id, createdCandidateRecord.documents[0].id);
  assert.equal((await staffRequest(profileEditRoute, "PATCH", { linkedin_url: "https://example.com/in/fake" })).status, 400);
  assert.equal((await staffRequest(profileEditRoute, "PATCH", { consent_flag: true })).status, 400);
  assert.equal((await staffRequest(profileEditRoute, "PATCH", { experience_years: null, linkedin_url: "", certifications: [] })).status, 200);
  const clearedProfile = (await (await staffRequest(`/api/records/candidate/${createdCandidateRecord.id}`, "GET")).json()).record;
  assert.equal(clearedProfile.profile.experience_years, null);
  assert.equal(clearedProfile.profile.linkedin_url, "");
  assert.deepEqual(clearedProfile.profile.certifications, []);

  const archivedSource = await staffRequest("/api/pipeline", "GET");
  assert.equal(archivedSource.status, 200);
  const archivedCard = (await archivedSource.json()).columns.flatMap((column) => column.cards)[0];
  assert.ok(archivedCard?.candidate?.id, "select a seeded application for the archive regression");
  const archivedId = archivedCard.candidate.id;
  const archiveRoute = `/api/candidates/${archivedId}/directory-status`;
  const archiveSearch = `/api/candidates/archived?q=${encodeURIComponent(archivedCard.candidate.full_name)}`;
  assert.equal((await staffRequest("/api/candidates/archived", "GET", null, recruiterCookie)).status, 403);
  assert.equal((await staffRequest(archiveRoute, "PATCH", { archived: true })).status, 200);
  try {
    const archivedList = await staffRequest(archiveSearch, "GET");
    assert.equal(archivedList.status, 200);
    assert.ok((await archivedList.json()).candidates.some((candidate) => candidate.id === archivedId));
    const activeDirectory = await staffRequest("/api/candidates", "GET");
    assert.ok(!(await activeDirectory.json()).candidates.some((candidate) => candidate.id === archivedId));
    const activePipeline = await staffRequest("/api/pipeline", "GET");
    assert.ok(!(await activePipeline.json()).columns.some((column) => column.cards.some((card) => card.candidate.id === archivedId)));
    const archivedProfile = await staffRequest(`/api/records/candidate/${archivedId}`, "GET");
    assert.equal(archivedProfile.status, 200);
    assert.ok((await archivedProfile.json()).record.applications_detail.some((application) => application.id === archivedCard.id));
  } finally {
    assert.equal((await staffRequest(archiveRoute, "PATCH", { archived: false })).status, 200);
  }
  const restoredPipeline = await staffRequest("/api/pipeline", "GET");
  assert.ok((await restoredPipeline.json()).columns.some((column) => column.cards.some((card) => card.id === archivedCard.id)));

  const newEmployee = {
    full_name: "Staff Access Test Employee", email: "staff.access@example.com",
    job_title: "Recruitment Specialist", role: "Recruiter", password: "Test-employee-pass!42"
  };
  const deniedStaffCreate = await staffRequest("/api/admin/users", "POST", newEmployee, recruiterCookie);
  assert.equal(deniedStaffCreate.status, 403, "only Super Admins can create employees");
  const newStaffResponse = await staffRequest("/api/admin/users", "POST", newEmployee);
  assert.equal(newStaffResponse.status, 201, "Super Admin should create an employee");
  const newStaff = (await newStaffResponse.json()).user;
  assert.equal(newStaff.role, "Recruiter");
  assert.equal(newStaff.job_title, newEmployee.job_title);
  assert.equal(Object.hasOwn(newStaff, "password_hash"), false);
  assert.equal((await staffRequest("/api/admin/users", "POST", { ...newEmployee, email: newEmployee.email.toUpperCase() })).status, 409);

  const staffRoute = `/api/admin/users/${newStaff.id}/access`;
  async function signInEmployee() {
    const response = await staffRequest("/api/auth/staff/password-login", "POST", {
      email: newEmployee.email, password: newEmployee.password
    }, "");
    const body = await response.json();
    const cookie = response.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
    return { status: response.status, role: body.role, cookie };
  }
  const recruited = await signInEmployee();
  assert.equal(recruited.status, 200, "employee can use the initial password");
  assert.equal(recruited.role, "Recruiter");
  assert.equal((await staffRequest("/api/admin/master-data", "GET", null, recruited.cookie)).status, 403);

  const promoted = await staffRequest(staffRoute, "PATCH", { role: "Admin", job_title: "Operations Lead" });
  assert.equal(promoted.status, 200);
  const updated = await promoted.json();
  assert.equal(updated.user.role, "Admin");
  assert.equal(updated.user.job_title, "Operations Lead");
  assert.equal(updated.sessions_revoked, 1);
  assert.equal((await staffRequest("/api/auth/refresh", "POST", {}, recruited.cookie)).status, 401, "a role change revokes old refresh tokens");
  const adminEmployee = await signInEmployee();
  assert.equal(adminEmployee.status, 200);
  assert.equal(adminEmployee.role, "Admin");
  assert.equal((await staffRequest("/api/admin/master-data", "GET", null, adminEmployee.cookie)).status, 200);
  assert.equal((await staffRequest(staffRoute, "PATCH", { role: "Recruiter" }, adminEmployee.cookie)).status, 409, "an admin cannot remove their own admin role");
  assert.equal((await staffRequest(staffRoute, "PATCH", { access: "inactive" })).status, 200);
  assert.equal((await staffRequest("/api/admin/master-data", "GET", null, adminEmployee.cookie)).status, 401, "revoked staff cannot reuse a session");
  assert.equal((await signInEmployee()).status, 401, "revoked staff cannot sign in");
  assert.equal((await staffRequest(staffRoute, "PATCH", { access: "active" })).status, 200);
  assert.equal((await signInEmployee()).status, 200, "restored staff can use the original password");
  const staffAudit = db.prepare("SELECT action, after_json FROM audit_logs WHERE entity = 'StaffAccess' AND entity_id = ?").all(newStaff.id);
  assert.ok(staffAudit.some((entry) => entry.action === "employee.created"));
  assert.ok(staffAudit.some((entry) => entry.action === "role.changed"));
  assert.ok(staffAudit.every((entry) => !(entry.after_json || "").includes(newEmployee.password)));

  const interviewerCookie = `rmm_session=${encodeURIComponent(interviewerToken)}`;
  const interviewerCandidates = await fetch(`http://127.0.0.1:${port}/api/candidates`, { headers: { cookie: interviewerCookie } });
  assert.equal(interviewerCandidates.status, 403, "interviewer must not access full candidate directory");
  const interviewerInterviews = await fetch(`http://127.0.0.1:${port}/api/interviews`, { headers: { cookie: interviewerCookie } });
  assert.equal(interviewerInterviews.status, 200, "interviewer should access interview workspace");

  const body = { event_id: "evt-security-1", category: "docusign", status: "completed" };
  const validWebhook = await fetch(`http://127.0.0.1:${port}/api/webhooks/docusign`, {
    method: "POST",
    headers: signedHeaders(body),
    body: JSON.stringify(body)
  });
  assert.equal(validWebhook.status, 202, "valid signed webhook should be accepted");
  assert.equal((await validWebhook.json()).duplicate, false);

  const duplicateWebhook = await fetch(`http://127.0.0.1:${port}/api/webhooks/docusign`, {
    method: "POST",
    headers: signedHeaders(body),
    body: JSON.stringify(body)
  });
  assert.equal(duplicateWebhook.status, 202, "duplicate signed webhook should still be accepted");
  assert.equal((await duplicateWebhook.json()).duplicate, true);
  const receiptCount = db.prepare("SELECT COUNT(*) AS count FROM webhook_receipts WHERE provider = ? AND event_id = ?").get("docusign", body.event_id).count;
  assert.equal(receiptCount, 1, "duplicate webhook must not create duplicate receipts");

  const invalidWebhook = await fetch(`http://127.0.0.1:${port}/api/webhooks/docusign`, {
    method: "POST",
    headers: { ...signedHeaders({ event_id: "evt-security-bad" }), "x-rmm-signature": "sha256=bad" },
    body: JSON.stringify({ event_id: "evt-security-bad" })
  });
  assert.equal(invalidWebhook.status, 401, "invalid webhook signature should be rejected");

  const secondTenantId = insert(db, "tenants", {
    code: "security-tenant-two",
    name: "Security Tenant Two",
    region: "UAE",
    retention_months: 24,
    created_at: nowIso()
  });
  insert(db, "candidates", {
    tenant_id: secondTenantId,
    full_name: "Other Tenant Candidate",
    email_normalized: "other.tenant@example.com",
    phone_normalized: "971599999999",
    nationality: "UAE",
    location: "Dubai, UAE",
    work_auth: "GCC work authorized",
    notice_period_days: 30,
    current_ctc: null,
    expected_ctc: null,
    currency: "AED",
    skills_json: json(["Isolation"]),
    languages_json: json(["English"]),
    resume_blob_id: null,
    consent_flag: 1,
    source: "Portal",
    source_ref: null,
    date_of_birth: null,
    profile_json: json({}),
    created_at: nowIso(),
    last_activity_at: nowIso()
  });
  const scoped = await fetch(`http://127.0.0.1:${port}/api/candidates`, { headers: { cookie: recruiterCookie } });
  const scopedBody = await scoped.json();
  assert.equal(scopedBody.candidates.some((item) => item.full_name === "Other Tenant Candidate"), false, "staff API must not leak another tenant candidate");

  console.log("Security access, webhook, and tenant isolation checks passed");
} finally {
  await new Promise((resolve) => server.close(resolve));
}
