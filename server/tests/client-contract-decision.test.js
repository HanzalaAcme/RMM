import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.NODE_ENV = "test";
process.env.RMM_TEST_SCHEMA = path.join(mkdtempSync(path.join(os.tmpdir(), "rmm-contract-decision-")), "postgres");
process.env.RMM_SUPPRESS_LISTEN = "true";
process.env.RMM_OUTBOX_WORKER = "false";
process.env.RMM_ENABLE_DEV_AUTH = "true";
process.env.RMM_SEED_DEMO = "false";
delete process.env.SMTP_HOST;
delete process.env.SENDGRID_API_KEY;

const [{ default: app }, { getDb, insert, json, nowIso, update }] = await Promise.all([
  import("../index.js"),
  import("../db.js")
]);
const db = getDb();
const timestamp = nowIso();
const tenantId = insert(db, "tenants", {
  code: "contract-decision-test",
  name: "Contract Decision Test",
  region: "GCC",
  retention_months: 24,
  created_at: timestamp
});
const adminRoleId = db.prepare("SELECT id FROM roles WHERE name = 'Admin'").get()?.id
  || insert(db, "roles", { code: "admin", name: "Admin" });
const staffUserId = insert(db, "users", {
  tenant_id: tenantId,
  full_name: "Contract Test Admin",
  email: "contract.admin@example.com",
  external_subject: "contract-test-admin",
  status: "active",
  avatar_initials: "CA"
});
insert(db, "user_roles", { user_id: staffUserId, role_id: adminRoleId });
insert(db, "tenant_users", {
  tenant_id: tenantId,
  user_id: staffUserId,
  company_id: null,
  country_scope: json(["UAE", "Saudi Arabia", "Qatar"]),
  status: "active",
  created_at: timestamp
});
const staffUser = { email: "contract.admin@example.com", tenant_id: tenantId };
const clientId = insert(db, "service_clients", {
  tenant_id: tenantId,
  client_code: "SVC-CLI-TEST",
  name: "Contract Test Client",
  industry: "Technology",
  region: "GCC/MEA",
  client_type: "Corporate Client",
  primary_contact_name: "Client Contact",
  primary_contact_email: "contract.client@example.com",
  primary_contact_phone: "+971500000000",
  status: "Active",
  notes: null,
  metadata_json: json({}),
  created_by: null,
  created_at: timestamp,
  updated_at: timestamp
});
const clientPassword = "Contract-Test-Password-2026!";
const clientSalt = crypto.randomBytes(16).toString("hex");
update(db, "service_clients", {
  portal_password_hash: crypto.pbkdf2Sync(clientPassword, clientSalt, 210000, 32, "sha256").toString("hex"),
  portal_password_salt: clientSalt,
  portal_password_iterations: 210000,
  portal_credential_status: "active"
}, "id = ?", [clientId]);

function seedContract(code) {
  return insert(db, "service_contracts", {
    tenant_id: tenantId,
    service_client_id: clientId,
    contract_code: code,
    fee_model: "contingency",
    fee_percentage: 10,
    currency: "AED",
    replacement_days: 60,
    payment_terms_days: 30,
    start_date: timestamp.slice(0, 10),
    end_date: null,
    status: "Sent to Client",
    rate_card_json: json({}),
    terms_json: json({ client_readiness: { status: "Sent to Client" } }),
    created_by: null,
    created_at: timestamp,
    updated_at: timestamp
  });
}

const acceptedContractId = seedContract("SVC-CON-ACCEPT");
const changesContractId = seedContract("SVC-CON-CHANGES");
const sendClientId = insert(db, "service_clients", {
  tenant_id: staffUser.tenant_id,
  client_code: "SVC-CLI-SEND-TEST",
  name: "Contract Send Test Client",
  industry: "Technology",
  region: "GCC/MEA",
  client_type: "Corporate Client",
  primary_contact_name: "Review Contact",
  primary_contact_email: "review.contact@example.com",
  primary_contact_phone: "+971500000001",
  status: "Active",
  notes: null,
  metadata_json: json({}),
  created_by: null,
  created_at: timestamp,
  updated_at: timestamp
});
const sendContractId = insert(db, "service_contracts", {
  tenant_id: staffUser.tenant_id,
  service_client_id: sendClientId,
  contract_code: "SVC-CON-SEND",
  fee_model: "contingency",
  fee_percentage: 10,
  currency: "AED",
  replacement_days: 60,
  payment_terms_days: 30,
  start_date: timestamp.slice(0, 10),
  end_date: null,
  status: "Active",
  rate_card_json: json({}),
  terms_json: json({ commercially_ready: true }),
  created_by: null,
  created_at: timestamp,
  updated_at: timestamp
});
const server = createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
let clientCookie = "";

async function decide(contractId, body) {
  return fetch(`${baseUrl}/api/client-portal/contracts/${contractId}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: clientCookie },
    body: JSON.stringify(body)
  });
}

try {
  const login = await fetch(`${baseUrl}/api/auth/staff/dev-login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: staffUser.email })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie?.()[0]?.split(";")[0]
    || login.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, "staff login should issue a session cookie");

  const sent = await fetch(`${baseUrl}/api/recruitment-services/contracts/${sendContractId}/send-to-client`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({})
  });
  assert.equal(sent.status, 200);
  const sentPayload = await sent.json();
  assert.equal(sentPayload.data.contract.status, "Sent to Client");

  const clientLogin = await fetch(`${baseUrl}/api/client-portal/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "contract.client@example.com", password: clientPassword })
  });
  assert.equal(clientLogin.status, 200);
  clientCookie = clientLogin.headers.getSetCookie?.()[0]?.split(";")[0]
    || clientLogin.headers.get("set-cookie")?.split(";")[0];
  assert.ok(clientCookie, "client login must issue a portal session cookie");

  const accepted = await decide(acceptedContractId, {
    email: "contract.client@example.com",
    client_id: null,
    decision: "Accept",
    comments: "Accepted"
  });
  assert.equal(accepted.status, 200);
  const acceptedPayload = await accepted.json();
  assert.equal(acceptedPayload.data.contract.status, "Client Accepted");

  const changes = await decide(changesContractId, {
    email: "contract.client@example.com",
    client_id: clientId,
    decision: "Request Changes",
    comments: "Please revise the payment terms."
  });
  assert.equal(changes.status, 200);
  const changesPayload = await changes.json();
  assert.equal(changesPayload.data.contract.status, "Client Change Requested");

  const repeated = await decide(acceptedContractId, {
    email: "contract.client@example.com",
    client_id: clientId,
    decision: "Accept"
  });
  assert.equal(repeated.status, 409);
  const repeatedPayload = await repeated.json();
  assert.equal(repeatedPayload.error.code, "CONTRACT_DECISION_RECORDED");

  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE entity_type = 'service_contract'").get().count,
    3
  );
  assert.deepEqual(
    db.prepare("SELECT status FROM service_contracts WHERE id IN (?, ?) ORDER BY id")
      .all(acceptedContractId, changesContractId)
      .map((row) => row.status),
    ["Client Accepted", "Client Change Requested"]
  );
  console.log("Client contract decision regression checks passed");
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  db.close();
}
