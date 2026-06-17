import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const port = 4597;
const dbPath = path.join(mkdtempSync(path.join(os.tmpdir(), "rmm-security-")), "rmm.sqlite");
process.env.RMM_DB_PATH = dbPath;
process.env.RMM_SEED_DEMO = "true";
process.env.RMM_WEBHOOK_SECRET = "test-webhook-secret";
process.env.PORT = String(port);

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

const company = db.prepare("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
const interviewerRole = db.prepare("SELECT id FROM roles WHERE name = 'Interviewer' LIMIT 1").get();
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
const interviewerToken = "interviewer-security-session-token";
createSession({ token: interviewerToken, actorType: "staff", userId: interviewerUserId });

const child = spawn(process.execPath, ["--no-warnings", "server/index.js"], {
  cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
  env: { ...process.env, RMM_DB_PATH: dbPath, RMM_SEED_DEMO: "true", RMM_WEBHOOK_SECRET: process.env.RMM_WEBHOOK_SECRET, PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"]
});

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
    child.stdout.on("data", (chunk) => {
      if (String(chunk).includes("ACME RMM API running")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on("data", (chunk) => {
      const text = String(chunk);
      if (text.includes("EADDRINUSE")) {
        clearTimeout(timer);
        reject(new Error(text));
      }
    });
  });

  const candidateCookie = `rmm_session=${encodeURIComponent(candidateToken)}`;
  const recruiterCookie = `rmm_session=${encodeURIComponent(recruiterToken)}`;

  const staffOnly = await fetch(`http://127.0.0.1:${port}/api/candidates`, { headers: { cookie: candidateCookie } });
  assert.equal(staffOnly.status, 403, "candidate session must be blocked from staff candidate directory");
  assert.equal((await staffOnly.json()).error.code, "STAFF_ACCESS_REQUIRED");

  const ownWorkspace = await fetch(`http://127.0.0.1:${port}/api/candidate/me`, { headers: { cookie: candidateCookie } });
  assert.equal(ownWorkspace.status, 200, "candidate session should access own workspace");
  const ownBody = await ownWorkspace.json();
  assert.equal(ownBody.success, true);
  assert.equal(ownBody.data.profile.id, candidate.id);

  const deniedCors = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { origin: "https://evil.example" } });
  assert.equal(deniedCors.status, 403, "unknown CORS origin should be rejected");

  const staffAllowed = await fetch(`http://127.0.0.1:${port}/api/candidates`, { headers: { cookie: recruiterCookie } });
  assert.equal(staffAllowed.status, 200, "staff session should access staff candidate directory");
  const candidateDirectory = await staffAllowed.json();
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

  const auditList = await fetch(`http://127.0.0.1:${port}/api/audit?limit=20`, { headers: { cookie: recruiterCookie } });
  assert.equal(auditList.status, 200, "audit list endpoint should be available to staff roles with audit navigation");
  const auditListBody = await auditList.json();
  assert.ok(auditListBody.success, "audit list should use structured API response");
  assert.ok(Array.isArray(auditListBody.data.audit), "audit list should return rows");
  const auditSummary = await fetch(`http://127.0.0.1:${port}/api/audit/summary`, { headers: { cookie: recruiterCookie } });
  assert.equal(auditSummary.status, 200, "audit summary endpoint should be available");
  const auditExport = await fetch(`http://127.0.0.1:${port}/api/audit/export?limit=10`, { headers: { cookie: recruiterCookie } });
  assert.equal(auditExport.status, 200, "audit export endpoint should return JSON export");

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

  const readinessBlocked = await fetch(`http://127.0.0.1:${port}/api/admin/integrations/readiness`, { headers: { cookie: recruiterCookie } });
  assert.equal(readinessBlocked.status, 403, "non-admin staff should be blocked from integration readiness");
  const readinessAllowed = await fetch(`http://127.0.0.1:${port}/api/admin/integrations/readiness`, { headers: { cookie: `rmm_session=${encodeURIComponent(adminToken)}` } });
  assert.equal(readinessAllowed.status, 200, "admin should access integration readiness");
  const readinessBody = await readinessAllowed.json();
  assert.ok(readinessBody.providers.some((provider) => provider.provider_key === "azure-openai"));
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
  child.kill();
}
