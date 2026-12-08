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
  insert(db, "service_recruiter_assignments", {
    tenant_id: admin.tenant_id, service_requirement_id: id, requisition_id: requisition.id,
    assignment_code: "SVC-ASG-REQUIREMENT-TEST", primary_recruiter_id: recruiter.id, priority: "High",
    status: "Active", workload_snapshot_json: "{}", recommendation_json: "{}",
    assigned_by: dmId, assigned_at: assignedAt, created_at: assignedAt, updated_at: assignedAt
  });
  assert.deepEqual((await (await request(requisitionPath, { cookie: recruiterCookie })).json()).client_requirement, packet);
  assert.equal(await (await request(downloadPath, { cookie: recruiterCookie })).text(), attachmentText);
  console.log("Client submission, DM approval, role-scoped requisition and attachment checks passed");
} finally {
  await new Promise((resolve) => server.close(resolve));
  if (documentPath) rmSync(new URL(`../data/applicant-documents/${documentPath.replaceAll("\\", "/")}`, import.meta.url), { force: true });
}
