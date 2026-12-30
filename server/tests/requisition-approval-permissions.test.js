import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

Object.assign(process.env, {
  NODE_ENV: "test",
  RMM_TEST_SCHEMA: `requisition-approval-${randomUUID()}`,
  RMM_SUPPRESS_LISTEN: "true",
  RMM_OUTBOX_WORKER: "false",
  RMM_ENABLE_DEV_AUTH: "true",
  RMM_SEED_DEMO: "true",
  RMM_TEST_RESET: "true"
});

const { default: app } = await import("../index.js");
const { getDb, insert, nowIso } = await import("../db.js");
const db = getDb();
const tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get().id;

function staff(name, role) {
  const email = `${randomUUID()}@example.test`;
  const userId = insert(db, "users", {
    tenant_id: tenant, full_name: name, email, external_subject: email, status: "active", avatar_initials: "QA"
  });
  const roleId = db.prepare("SELECT id FROM roles WHERE name = ?").get(role).id;
  insert(db, "user_roles", { user_id: userId, role_id: roleId });
  insert(db, "tenant_users", {
    tenant_id: tenant, user_id: userId, country_scope: "[]", status: "active", created_at: nowIso()
  });
  return { id: userId, email, name };
}

const manager = staff("Sudhir Kakkat", "Divisional Manager");
const otherManager = staff("QA Other Manager", "Divisional Manager");
const sales = staff("QA Assigned Sales", "Sales - Business Development Manager");
const otherSales = staff("QA Other Sales", "Sales - Business Development Manager");
const recruiter = staff("QA Assigned Recruiter", "Recruiter");
const otherRecruiter = staff("QA Other Recruiter", "Recruiter");
const admin = staff("QA Administrator", "Admin");

const server = createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/api`;

async function request(path, cookie, body, expected = 200) {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json();
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(data)}`);
  return { data, cookie: response.headers.getSetCookie()[0]?.split(";")[0] };
}

try {
  for (const user of [manager, otherManager, sales, otherSales, recruiter, otherRecruiter, admin]) {
    ({ cookie: user.cookie } = await request("/auth/staff/dev-login", null, { email: user.email }));
    assert.ok(user.cookie);
  }
  const department = db.prepare("SELECT d.id FROM departments d JOIN companies c ON c.id = d.company_id WHERE c.tenant_id = ? LIMIT 1").get(tenant).id;
  const location = db.prepare("SELECT l.id FROM locations l JOIN companies c ON c.id = l.company_id WHERE c.tenant_id = ? LIMIT 1").get(tenant).id;
  const { data: { data: created } } = await request("/requisitions", admin.cookie, {
    title: "Approval permission fixture", department_id: department, location_id: location,
    hiring_manager_id: otherManager.id, recruiter_id: recruiter.id, sales_approver_id: sales.id,
    budget_min: 100, budget_max: 200, currency: "AED", openings: 1, grade: "G7", band: "Professional",
    target_start_date: "2027-06-01", sla_days: 30, required_skills: ["Testing"], jd_summary: "A requisition used to verify sequential role approval."
  }, 201);
  const path = `/requisitions/${created.id}`;
  const detail = async (user) => (await request(path, user.cookie)).data;
  const decide = async (user, expected = 200) => (await request(path + "/approve", user.cookie, { decision: "Approved" }, expected)).data;

  assert.equal((await detail(manager)).can_decide_approval, true);
  assert.equal((await detail(admin)).can_decide_approval, false);
  assert.equal((await detail(manager)).approvals[0].approver_name, manager.name);
  await decide(admin, 403);
  await decide(otherManager, 403);
  await decide(sales, 403);
  await decide(recruiter, 403);

  const managerDecision = await decide(manager);
  assert.deepEqual(managerDecision.approvals.map((step) => step.status), ["Approved", "Pending", "Waiting"]);
  assert.equal((await detail(sales)).can_decide_approval, true);
  assert.equal((await detail(otherSales)).can_decide_approval, false);
  await decide(manager, 403);
  await decide(otherSales, 403);
  await decide(recruiter, 403);

  const salesDecision = await decide(sales);
  assert.deepEqual(salesDecision.approvals.map((step) => step.status), ["Approved", "Approved", "Pending"]);
  assert.equal((await detail(recruiter)).can_decide_approval, true);
  await decide(otherRecruiter, 403);
  await decide(sales, 403);

  const finished = await decide(recruiter);
  assert.equal(finished.status, "Open");
  assert.equal(finished.can_decide_approval, false);
  assert.deepEqual(finished.approvals.map((step) => step.status), ["Approved", "Approved", "Approved"]);
  assert.deepEqual(finished.approvals.map((step) => step.approver_name), [manager.name, sales.name, recruiter.name]);
  await request(path + "/approval/undo", manager.cookie, {}, 403);
  await request(path + "/repost", admin.cookie, {});
  const rerouted = await detail(manager);
  assert.deepEqual(rerouted.approvals.map((step) => step.status), ["Pending", "Waiting", "Waiting"]);
  assert.deepEqual(rerouted.approvals.map((step) => step.approver_name), [manager.name, sales.name, recruiter.name]);
  const audit = db.prepare("SELECT before_json FROM audit_logs WHERE action = 'approval.rerouted' AND entity_id = ?").get(created.id);
  assert.deepEqual(JSON.parse(audit.before_json).approvals.map((step) => step.approver_user_id), [manager.id, sales.id, recruiter.id]);
  const { data: bootstrap } = await request("/bootstrap", manager.cookie);
  assert.equal(bootstrap.requisitions.find((row) => row.id === created.id).can_decide_approval, true);

  console.log("Requisition approval role and assignment regression passed");
} finally {
  await new Promise((resolve) => server.close(resolve));
}
