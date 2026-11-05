import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.NODE_ENV = "test";
process.env.RMM_TEST_SCHEMA = path.join(mkdtempSync(path.join(os.tmpdir(), "rmm-approval-policy-")), "postgres");
process.env.RMM_SUPPRESS_LISTEN = "true";
process.env.RMM_OUTBOX_WORKER = "false";
process.env.RMM_ENABLE_DEV_AUTH = "true";

const [{ default: app }, { getDb, insert, json, nowIso }] = await Promise.all([
  import("../index.js"),
  import("../db.js")
]);
const db = getDb();
const tenantId = insert(db, "tenants", {
  code: "approval-policy-test",
  name: "Approval Policy Test",
  region: "GCC",
  retention_months: 24,
  created_at: nowIso()
});
const adminRoleId = db.prepare("SELECT id FROM roles WHERE name = 'Admin'").get()?.id
  || insert(db, "roles", { code: "admin", name: "Admin" });
const userId = insert(db, "users", {
  tenant_id: tenantId,
  full_name: "Policy Test Admin",
  email: "policy.admin@example.com",
  external_subject: "policy-test-admin",
  status: "active",
  avatar_initials: "PA"
});
insert(db, "user_roles", { user_id: userId, role_id: adminRoleId });
insert(db, "tenant_users", {
  tenant_id: tenantId,
  user_id: userId,
  company_id: null,
  country_scope: json(["UAE"]),
  status: "active",
  created_at: nowIso()
});

const server = createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

try {
  const login = await fetch(`${baseUrl}/api/auth/staff/dev-login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "policy.admin@example.com" })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie?.()[0]?.split(";")[0]
    || login.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);

  const updateResponse = await fetch(`${baseUrl}/api/recruitment-services/approval-policy`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ policy: { client: { approve: ["Admin"] } } })
  });
  assert.equal(updateResponse.status, 200, await updateResponse.text());

  const stored = db.prepare("SELECT policy_json FROM service_approval_policies WHERE tenant_id = ?").get(tenantId);
  assert.deepEqual(JSON.parse(stored.policy_json).client.approve, ["Admin"]);

  const readResponse = await fetch(`${baseUrl}/api/recruitment-services/approval-policy`, {
    headers: { cookie }
  });
  assert.equal(readResponse.status, 200);
  const payload = await readResponse.json();
  assert.deepEqual(payload.data.policy.client.approve, ["Admin"]);
  console.log("Approval policy persists in PostgreSQL and is returned to staff.");
} finally {
  await new Promise((resolve) => server.close(resolve));
}
