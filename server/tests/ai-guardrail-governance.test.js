import assert from "node:assert/strict";
import {
  ensureAiUsageTables,
  recordAiUsage,
  recordGuardrailReview,
  upsertGuardrailPolicy
} from "../ai/ai-usage.service.js";
import { insert, nowIso } from "../db.js";
import { createPostgresTestDatabase } from "./postgres-test-db.js";

const db = createPostgresTestDatabase("ai-guardrail-governance");
ensureAiUsageTables(db);
const tenantId = insert(db, "tenants", {
  code: "guardrail-test",
  name: "Guardrail Test Tenant",
  region: "GCC/MEA",
  retention_months: 24,
  created_at: nowIso()
});
const reviewerUserId = insert(db, "users", {
  tenant_id: tenantId,
  full_name: "Guardrail Reviewer",
  email: "guardrail.reviewer@example.com",
  external_subject: "test|guardrail-reviewer",
  status: "active",
  avatar_initials: "GR"
});
assert.ok(Number.isInteger(tenantId) && tenantId > 0);
assert.equal(db.prepare("SELECT id FROM tenants WHERE id = ?").get(tenantId).id, tenantId);

upsertGuardrailPolicy(db, {
  tenantId,
  provider: "bedrock",
  guardrailId: "gr-rmm-production",
  guardrailVersion: "7",
  policyVersion: "2026-07",
  status: "approved",
  configurationFingerprint: "sha256:test",
  approvedByUserId: reviewerUserId,
  approvedAt: "2026-07-26T00:00:00.000Z"
});

const requestLogId = recordAiUsage(db, {
  tenantId,
  feature: "cv_summary",
  entityType: "candidate",
  entityId: 42,
  provider: "bedrock",
  model: "anthropic.claude-test",
  requestId: "request-42",
  promptVersion: "cv-summary-v2",
  status: "blocked",
  guardrail: {
    id: "gr-rmm-production",
    version: "7",
    policyVersion: "2026-07",
    action: "blocked",
    intervened: true,
    reasonCodes: ["inputAssessment.sensitiveInformationPolicy.action"]
  },
  humanReview: { required: true, status: "pending" },
  retentionUntil: "2027-01-26T00:00:00.000Z",
  payloadFingerprint: "sha256:payload"
});

recordGuardrailReview(db, {
  tenantId,
  aiRequestLogId: requestLogId,
  decision: "rejected",
  reviewerUserId,
  reasonCode: "sensitive_data"
});

const log = db.prepare("SELECT * FROM ai_request_logs WHERE id = ?").get(requestLogId);
assert.equal(log.provider, "bedrock");
assert.equal(log.guardrail_action, "blocked");
assert.equal(log.guardrail_intervened, 1);
assert.equal(log.human_review_status, "rejected");
assert.equal(log.reviewed_by_user_id, reviewerUserId);
assert.deepEqual(JSON.parse(log.guardrail_reason_codes_json), ["inputAssessment.sensitiveInformationPolicy.action"]);
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM ai_guardrail_policies").get().count, 1);
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM ai_guardrail_reviews").get().count, 1);

db.close();
console.log("AI guardrail governance tests passed.");
