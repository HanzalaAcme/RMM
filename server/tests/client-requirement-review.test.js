import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(os.tmpdir(), "rmm-client-requirement-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  RMM_TEST_SCHEMA: path.join(testDir, "postgres"),
  RMM_SUPPRESS_LISTEN: "true",
  RMM_OUTBOX_WORKER: "false",
  RMM_ENABLE_DEV_AUTH: "true",
  RMM_SEED_DEMO: "true",
  RMM_TEST_RESET: "true",
  SMTP_HOST: "",
  SENDGRID_API_KEY: "",
  DOCUMENT_STORAGE_PROVIDER: "local",
  RECRUITMENT_SERVICES_ENABLED: "true",
  SERVICES_CLIENT_PORTAL_ENABLED: "true",
  SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED: "true"
});

const [{ default: app }, { getDb, insert, update, json, nowIso }] = await Promise.all([
  import("../index.js"),
  import("../db.js")
]);
const db = getDb();
const admin = db.prepare("SELECT * FROM users WHERE email = 'amina.hassan@acme.example'").get();
const recruiter = db.prepare("SELECT * FROM users WHERE email = 'priya.menon@acme.example'").get();
const sales = db.prepare("SELECT * FROM users WHERE email = 'faisal.alkarim@acme.example'").get();
const dmRole = db.prepare("SELECT id FROM roles WHERE name = 'Divisional Manager'").get();
const dmEmail = "client-demand-dm@example.com";
const dmId = insert(db, "users", {
  tenant_id: admin.tenant_id, full_name: "Demand Test Manager", email: dmEmail,
  external_subject: "demand-test-manager", status: "active", avatar_initials: "DM"
});
insert(db, "user_roles", { user_id: dmId, role_id: dmRole.id });
insert(db, "tenant_users", { tenant_id: admin.tenant_id, user_id: dmId, company_id: null, country_scope: "[]", status: "active", created_at: nowIso() });

const server = createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let documentPath;
const multipartDocumentPaths = [];

async function request(route, { body, cookie, status = 200 } = {}) {
  const response = await fetch(`${base}/api${route}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  assert.equal(response.status, status, `${route}: ${response.status === status ? "" : await response.text()}`);
  return response;
}

async function staffLogin(email) {
  const response = await request("/auth/staff/dev-login", { body: { email } });
  const cookie = response.headers.getSetCookie()[0]?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

try {
  const dmCookie = await staffLogin(dmEmail);
  const recruiterCookie = await staffLogin(recruiter.email);
  const salesCookie = await staffLogin(sales.email);
  const email = "client-demand@example.com";
  const password = "Client-Demand-Test-42!";
  const registered = await request("/client-portal/accounts", {
    status: 201,
    body: { contact: { email, password, full_name: "Client Test", role: "Recruiter" }, company: { name: "Demand Test Company" } }
  });
  const { data: { client } } = await registered.json();
  await request(`/recruitment-services/clients/${client.id}/approve`, {
    cookie: dmCookie, body: { reason: "Verified test company" }
  });

  const login = await request("/client-portal/login", { body: { email, password } });
  const clientCookie = login.headers.getSetCookie()[0]?.split(";")[0];
  assert.ok(clientCookie);
  const minimumRequirement = { title: "QA Analyst", location: "Doha, Qatar", required_skills: ["Testing"], jd_summary: "Test the release." };
  await request("/client-portal/requirements", { cookie: clientCookie, status: 400, body: minimumRequirement });
  const optionalDepartment = await request("/client-portal/requirements", {
    cookie: clientCookie, status: 201, body: { ...minimumRequirement, headcount: 2 }
  });
  const { data: optionalDepartmentData } = await optionalDepartment.json();
  assert.equal(optionalDepartmentData.requirement.department, "Not specified");
  assert.equal(optionalDepartmentData.requirement.headcount, 2);
  const jdText = "Job title: Integration Engineer\nDepartment: Technology\nLocation: Doha\nOpenings: 2\nExperience: 3–5 years\nBudget: QAR 10,000 – 15,000\nEmployment type: Contract\nRequired skills: REST, SQL\nPreferred skills: Workday\nResponsibilities: Support integrations.";
  const makeUpload = (files, payload) => {
    const form = new FormData();
    if (payload) form.append("payload", JSON.stringify(payload));
    for (const [name, text] of files) form.append("documents", new Blob([text], { type: "text/plain" }), name);
    return form;
  };
  const parsePath = base + "/api/client-portal/requirements/parse-jd";
  assert.equal((await fetch(parsePath, { method: "POST", body: makeUpload([["jd.txt", jdText]]) })).status, 401);
  const parse = await fetch(parsePath, { method: "POST", headers: { cookie: clientCookie }, body: makeUpload([["jd.txt", jdText]]) });
  assert.equal(parse.status, 200);
  const { fields } = await parse.json();
  assert.deepEqual(fields, { title: "Integration Engineer", department: "Technology", location: "Doha", experience: "3–5 years",
    required_skills: "REST, SQL", nice_to_have: "Workday", headcount: 2, budget_min: 10000, budget_max: 15000,
    currency: "QAR", employment_type: "Contract", jd_summary: "Support integrations." });
  const { default: PDFDocument } = await import("pdfkit");
  const jdPdf = new PDFDocument();
  const chunks = [];
  jdPdf.on("data", (chunk) => chunks.push(chunk));
  const completedPdf = new Promise((resolve) => jdPdf.once("end", () => resolve(Buffer.concat(chunks))));
  jdPdf.text(jdText.replace("–", "-").replace("–", "-"));
  jdPdf.end();
  const pdfBytes = await completedPdf;
  const pdf = await fetch(parsePath, { method: "POST", headers: { cookie: clientCookie }, body: makeUpload([["role.pdf", pdfBytes]]) });
  assert.equal(pdf.status, 200);
  assert.equal((await pdf.json()).fields.title, "Integration Engineer");
  const emptyText = await fetch(parsePath, { method: "POST", headers: { cookie: clientCookie }, body: makeUpload([["empty.txt", "JD"]]) });
  assert.equal(emptyText.status, 422);
  assert.equal((await emptyText.json()).error.code, "JD_NO_READABLE_TEXT");
  if (process.env.RMM_TEST_JD_BROWSER === "true") {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === "/api/client-portal/dashboard") return route.fulfill({ json: { client, requirements: [] } });
        const response = await route.fetch({ url: base + url.pathname + url.search, headers: { ...route.request().headers(), cookie: clientCookie } });
        return route.fulfill({ response });
      });
      const url = process.env.RMM_TEST_JD_BROWSER_URL || "http://127.0.0.1:5174";
      await page.goto(url + "/client-portal/request");
      await page.getByLabel(/Role title/).fill("Entered by recruiter");
      const response = page.waitForResponse((result) => result.url().endsWith("/parse-jd"));
      await page.locator("input[type=file]").setInputFiles({ name: "role.pdf", mimeType: "application/pdf", buffer: pdfBytes });
      assert.equal((await response).status(), 200);
      await page.getByText(/JD processed/).waitFor();
      assert.equal(await page.getByLabel(/Role title/).inputValue(), "Entered by recruiter");
      assert.equal(await page.getByLabel(/Openings/).inputValue(), "2");
      assert.equal(await page.getByLabel(/JD summary/).inputValue(), "Support integrations.");
      await page.getByRole("button", { name: "Replace entered values" }).click();
      assert.equal(await page.getByLabel(/Role title/).inputValue(), "Integration Engineer");
      assert.deepEqual(errors, []);
      console.log("Chrome JD upload, network response, and form autofill verified against the local API.");
    } finally { await browser.close(); }
  }
  const unreadable = await fetch(parsePath, { method: "POST", headers: { cookie: clientCookie }, body: makeUpload([["broken.pdf", jdText]]) });
  assert.equal(unreadable.status, 415);
  const submissionUrl = base + "/api/client-portal/requirements";
  const multipartRequirement = { ...minimumRequirement, headcount: 2, experience: fields.experience };
  const submitMultipart = (files) => fetch(submissionUrl, { method: "POST", headers: { cookie: clientCookie }, body: makeUpload(files, multipartRequirement) });
  assert.equal((await submitMultipart([["a.txt", "a"], ["b.txt", "b"], ["c.txt", "c"]])).status, 400);
  assert.equal((await submitMultipart([["a.txt", "a".repeat(2 * 1024 * 1024)], ["b.txt", "b".repeat(2 * 1024 * 1024 + 1)]])).status, 400);
  const multipart = await submitMultipart([["jd.txt", jdText], ["support.txt", "Additional background."]]);
  assert.equal(multipart.status, 201);
  const multipartResult = await multipart.json();
  multipartDocumentPaths.push(...db.prepare("SELECT storage_path FROM document_metadata WHERE entity_type = 'ServiceRequirement' AND entity_id = ?").all(multipartResult.data.requirement.id).map((row) => row.storage_path));
  const multipartRecord = await (await request("/records/service_requirement/" + multipartResult.data.requirement.id, { cookie: dmCookie })).json();
  assert.equal(multipartRecord.record.client_requirement.experience, "3–5 years");
  assert.equal(multipartRecord.record.client_requirement.attachments.length, 2);
  const attachmentText = "Client-provided supporting context.";
  const submitted = await request("/client-portal/requirements", {
    cookie: clientCookie, status: 201,
    body: {
      title: "Client Integration Lead", department: "Technology", location: "Doha, Qatar",
      headcount: 3, priority: "High", grade: "G9", band: "B4", employment_type: "Contract",
      work_mode: "Remote", sla_days: 17, target_start_date: "2027-01-15", budget_min: 0,
      budget_max: null, currency: "QAR", required_skills: ["Integration", "Data migration"],
      nice_to_have: ["Workday"], jd_summary: "Own the rollout.\nCoordinate regional teams.",
      notes: "Client requests two technical interviews.",
      attachments: [{ name: "role-brief.txt", type: "text/plain", data_base64: Buffer.from(attachmentText).toString("base64") }]
    }
  });
  const { data } = await submitted.json();
  const id = data.requirement.id;
  const recordPath = `/records/service_requirement/${id}`;
  assert.equal(data.requisition, null, "Submission must wait for DM approval before creating a requisition");
  assert.equal(data.requirement.status, "Submitted");
  const queue = await (await request("/bootstrap", { cookie: dmCookie })).json();
  assert.ok(queue.pendingServiceRequirements.some((item) => item.id === id));
  const record = await (await request(recordPath, { cookie: dmCookie })).json();
  const packet = record.record.client_requirement;
  assert.deepEqual(packet, {
    code: data.requirement.requirement_code, title: "Client Integration Lead", client: "Demand Test Company",
    department: "Technology", location: "Doha, Qatar", headcount: 3, priority: "High", grade: "G9",
    band: "B4", employment_type: "Contract", work_mode: "Remote", sla_days: 17,
    target_start_date: "2027-01-15", budget_min: 0, budget_max: null, currency: "QAR",
    submitted_at: data.requirement.created_at, required_skills: ["Integration", "Data migration"],
    nice_to_have: ["Workday"], jd_summary: "Own the rollout.\nCoordinate regional teams.",
    notes: "Client requests two technical interviews.",
    attachments: [{ id: data.requirement.attachments[0].id, file_name: "role-brief.txt" }]
  });

  const attachment = packet.attachments[0];
  assert.equal(attachment.file_name, "role-brief.txt");
  documentPath = db.prepare("SELECT storage_path FROM document_metadata WHERE id = ?").get(attachment.id).storage_path;
  const downloadPath = `/documents/${attachment.id}/download`;
  assert.equal(await (await request(downloadPath, { cookie: dmCookie })).text(), attachmentText);
  await request(downloadPath, { cookie: recruiterCookie, status: 404 });
  await request(downloadPath, { cookie: salesCookie, status: 404 });
  await request(recordPath, { cookie: recruiterCookie, status: 404 });
  await request(recordPath, { cookie: salesCookie, status: 404 });

  const decision = await request(`/recruitment-services/requirements/${id}/review`, {
    cookie: dmCookie, body: { decision: "Approve", reason: "Verified complete scope" }
  });
  const { data: approved } = await decision.json();
  assert.equal(approved.requirement.status, "Approved for Recruitment");
  const postApprovalQueue = await (await request("/bootstrap", { cookie: dmCookie })).json();
  assert.ok(!postApprovalQueue.pendingServiceRequirements.some((item) => item.id === id));
  const requisitionPath = `/requisitions/${approved.requisition.id}`;
  const requisition = await (await request(requisitionPath, { cookie: dmCookie })).json();
  assert.equal(requisition.band, "B4");
  assert.deepEqual(requisition.client_requirement, packet);
  const salesRequisition = await (await request(requisitionPath, { cookie: salesCookie })).json();
  assert.equal(salesRequisition.client_requirement, null);
  update(db, "service_clients", { metadata_json: json({ account_owner_user_id: sales.id }) }, "id = ?", [client.id]);
  assert.deepEqual((await (await request(requisitionPath, { cookie: salesCookie })).json()).client_requirement, packet);

  assert.equal((await request(requisitionPath, { cookie: recruiterCookie, status: 404 })).status, 404);
  const assignedAt = nowIso();
  const assignmentId = insert(db, "service_recruiter_assignments", {
    tenant_id: admin.tenant_id, service_requirement_id: id, requisition_id: requisition.id,
    assignment_code: "SVC-ASG-REQUIREMENT-TEST", primary_recruiter_id: recruiter.id, priority: "High",
    status: "Active", workload_snapshot_json: "{}", recommendation_json: "{}",
    assigned_by: dmId, assigned_at: assignedAt, created_at: assignedAt, updated_at: assignedAt
  });
  assert.deepEqual((await (await request(requisitionPath, { cookie: recruiterCookie })).json()).client_requirement, packet);
  assert.equal(await (await request(downloadPath, { cookie: recruiterCookie })).text(), attachmentText);
  const assignmentPath = `/records/service_assignment/${assignmentId}`;
  const assignment = (await (await request(assignmentPath, { cookie: recruiterCookie })).json()).record;
  assert.equal(assignment.linked_requisition_id, requisition.id);
  assert.equal(assignment.location, "Doha, Qatar");
  assert.equal(assignment.can_work, true);
  assert.deepEqual(assignment.client_requirement, packet);
  const dmAssignment = (await (await request(assignmentPath, { cookie: dmCookie })).json()).record;
  assert.equal(dmAssignment.can_work, false);
  const salesAssignment = (await (await request(assignmentPath, { cookie: salesCookie })).json()).record;
  assert.equal(salesAssignment.can_work, false);
  await request(`/recruitment-services/assignments/${assignmentId}/client-submissions`, {
    cookie: salesCookie, status: 403, body: { metadata: { application_ids: [999999] } }
  });
  const unrelatedSalesCookie = await staffLogin("leila.mansour@acme.example");
  await request(assignmentPath, { cookie: unrelatedSalesCookie, status: 404 });
  update(db, "service_recruiter_assignments", { primary_recruiter_id: sales.id }, "id = ?", [assignmentId]);
  const salesOwned = (await (await request(assignmentPath, { cookie: salesCookie })).json()).record;
  assert.equal(salesOwned.can_work, true);
  update(db, "service_recruiter_assignments", { primary_recruiter_id: recruiter.id }, "id = ?", [assignmentId]);
  const otherRecruiterCookie = await staffLogin("omar.siddiqui@acme.example");
  await request(assignmentPath, { cookie: otherRecruiterCookie, status: 404 });

  const applicant = db.prepare("SELECT id, full_name FROM candidates WHERE tenant_id = ? ORDER BY id LIMIT 1").get(admin.tenant_id);
  const applicationId = insert(db, "applications", {
    tenant_id: admin.tenant_id, candidate_id: applicant.id, requisition_id: requisition.id,
    stage: "Screening", status: "Active", score: 80, source: "Test",
    knockout_flags_json: "[]", matched_skills_json: "[]", missing_skills_json: "[]",
    submitted_at: assignedAt, updated_at: assignedAt
  });
  const schedulePath = `/recruitment-services/assignments/${assignmentId}/workflow/schedule-interviews`;
  const start = new Date(Date.now() + 2 * 86400000).toISOString();
  await request(schedulePath, { cookie: recruiterCookie, status: 409, body: {
    application_ids: [999999], interviewDate: start
  } });
  const unchanged = (await (await request(assignmentPath, { cookie: recruiterCookie })).json()).record;
  assert.equal(unchanged.status, "Active", "An invalid scheduling attempt must leave the assignment alone");

  const scheduleBody = {
    application_ids: [applicationId], interviewDate: start, interviewMode: "Teams",
    timezone: "Asia/Dubai", duration_minutes: 30
  };
  const { data: scheduled } = await (await request(schedulePath, { cookie: recruiterCookie, body: scheduleBody })).json();
  const [slot] = scheduled.scheduled_interviews;
  assert.equal(slot.candidate_name, applicant.full_name);
  const { interview } = await (await request(`/interviews/${slot.interview_id}`, { cookie: recruiterCookie })).json();
  assert.equal(interview.outcome, "Scheduled");
  assert.equal(interview.scheduled_start, start);
  assert.equal(interview.meeting_link, null);
  assert.equal(new Date(interview.scheduled_end) - new Date(start), 30 * 60 * 1000);
  const interviews = (await (await request("/interviews", { cookie: recruiterCookie })).json()).interviews;
  assert.ok(interviews.some((item) => item.id === slot.interview_id));
  const { data: retried } = await (await request(schedulePath, { cookie: recruiterCookie, body: scheduleBody })).json();
  assert.equal(retried.scheduled_interviews[0].interview_id, slot.interview_id);
  assert.equal(retried.scheduled_interviews[0].existing, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM interviews WHERE application_id = ?").get(applicationId).count, 1);
  const authLedger = (await (await request(`/audit?source=authentication&actor_id=${recruiter.id}&action=login&limit=1`, {
    cookie: dmCookie
  })).json()).data;
  assert.equal(authLedger.audit.length, 1);
  assert.equal(authLedger.audit[0].action, "login.success");
  assert.equal(authLedger.audit[0].actor.full_name, recruiter.full_name);
  assert.ok(authLedger.audit[0].id < 0);
  await request(`/audit/${authLedger.audit[0].id}`, { cookie: dmCookie });

  const changeFilters = new URLSearchParams({
    actor: recruiter.full_name, source: "record_change", entity: "interviews", action: "created",
    from: assignedAt.slice(0, 10), to: assignedAt.slice(0, 10)
  });
  const ledger = (await (await request(`/audit?${changeFilters}`, { cookie: dmCookie })).json()).data;
  assert.equal(ledger.pagination.total, 1, "Only the requested recruiter's interview creation should match");
  assert.equal(ledger.audit[0].entity_id, slot.interview_id);
  assert.equal(ledger.audit[0].after.scheduled_start, start);
  assert.equal(ledger.audit[0].after.outcome, "Scheduled");
  const changes = (await (await request(`/audit?actor_id=${recruiter.id}&source=record_change&entity=applications&action=updated`, {
    cookie: dmCookie
  })).json()).data.audit;
  assert.ok(changes.some((item) => item.entity_id === applicationId && item.before.stage === "Screening" && item.after.stage === "Interview"));
  const unauditedFixture = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE entity_id = ? AND entity = 'applications' AND action = 'created'").get(applicationId);
  assert.equal(unauditedFixture.count, 0, "An unrelated database write must never inherit the last employee identity");
  const adminLogin = await request("/auth/staff/dev-login", { body: { email: admin.email } });
  const cookiesFor = (response) => response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
  const switched = await request("/auth/admin/impersonate", {
    cookie: cookiesFor(adminLogin), body: { user_id: recruiter.id }
  });
  const maintenanceSchedule = await request(schedulePath, {
    cookie: cookiesFor(switched), body: { ...scheduleBody, interviewDate: new Date(Date.parse(start) + 3600000).toISOString() }
  });
  const maintenanceId = (await maintenanceSchedule.json()).data.scheduled_interviews[0].interview_id;
  const { data: maintenanceLedger } = await (await request(`/audit?source=record_change&entity=interviews&actor_id=${admin.id}`, { cookie: dmCookie })).json();
  const maintenanceEntry = maintenanceLedger.audit.find((item) => item.entity_id === maintenanceId);
  assert.equal(maintenanceEntry.actor.full_name, admin.full_name);
  assert.equal(maintenanceEntry.details.acting_as_name, recruiter.full_name);
  console.log("Client approval, assigned interview scheduling, employee sign-ins and audited field changes passed");
} finally {
  await new Promise((resolve) => server.close(resolve));
  for (const storedPath of multipartDocumentPaths) rmSync(new URL(`../data/applicant-documents/${storedPath.replaceAll("\\", "/")}`, import.meta.url), { force: true });
  if (documentPath) rmSync(new URL(`../data/applicant-documents/${documentPath.replaceAll("\\", "/")}`, import.meta.url), { force: true });
}
