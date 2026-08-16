import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.NODE_ENV = "test";
process.env.RMM_TEST_SCHEMA = path.join(mkdtempSync(path.join(os.tmpdir(), "rmm-install-")), "postgres");
delete process.env.RMM_SEED_DEMO;

const { getDb } = await import("../db.js");
const db = getDb();

const tenants = db.prepare("SELECT COUNT(*) AS count FROM tenants").get();
assert.equal(tenants.count, 0, "enterprise install must start without demo tenants");

const roles = db.prepare("SELECT name FROM roles ORDER BY id").all().map((row) => row.name);
assert.deepEqual(roles, [
  "Admin",
  "Divisional Manager",
  "Sales - Business Development Manager",
  "Recruiter"
], "role catalog should match the approved four-role hierarchy before tenant setup");

const requisitions = db.prepare("SELECT COUNT(*) AS count FROM requisitions").get();
assert.equal(requisitions.count, 0, "enterprise install must not seed requisitions");

const outbox = db.prepare("SELECT COUNT(*) AS count FROM outbox_events").get();
assert.equal(outbox.count, 0, "enterprise install must not seed outbox events");

const audit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs").get();
assert.equal(audit.count, 0, "enterprise install must not seed audit logs");

const notificationsTable = db.prepare("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'notifications'").get();
assert.ok(notificationsTable, "notification inbox table should be available");

const aiRequestLogTable = db.prepare("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'ai_request_logs'").get();
assert.ok(aiRequestLogTable, "AI usage log table should be available");

console.log("Enterprise install smoke data checks passed");
