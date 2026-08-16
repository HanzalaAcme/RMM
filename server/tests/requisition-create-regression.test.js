import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.NODE_ENV = "test";
process.env.RMM_TEST_SCHEMA = path.join(mkdtempSync(path.join(os.tmpdir(), "rmm-req-create-")), "postgres");
delete process.env.RMM_SEED_DEMO;

const { getDb, insert, json } = await import("../db.js");
const { findCreatedRequisitionByIdempotencyKey } = await import("../routes/requisitions.routes.js");

const db = getDb();
const requisitionId = 12345;
const idempotencyKey = "req-create-test-key";

insert(db, "outbox_events", {
  aggregate_type: "requisition",
  aggregate_id: requisitionId,
  event_type: "requisition.created",
  dispatch_key: "requisition.created.test-key",
  payload_json: json({ requisitionId, idempotencyKey, actor_user_id: 1 }),
  status: "pending",
  attempts: 0,
  available_at: new Date().toISOString(),
  last_error: null,
  created_at: new Date().toISOString()
});

const found = findCreatedRequisitionByIdempotencyKey({
  one: (sql, ...params) => db.prepare(sql).get(...params),
  idempotencyKey
});

assert.equal(found?.aggregate_id, requisitionId, "create requisition idempotency lookup should find the outbox aggregate");

console.log("Requisition create idempotency regression passed");
