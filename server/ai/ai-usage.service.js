import { json, nowIso } from "../db.js";

export function ensureAiUsageTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_request_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      feature TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      provider TEXT NOT NULL DEFAULT 'unknown',
      model TEXT NOT NULL,
      request_id TEXT,
      prompt_version TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_cost REAL NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      error_code TEXT,
      guardrail_id TEXT,
      guardrail_version TEXT,
      guardrail_policy_version TEXT,
      guardrail_action TEXT NOT NULL DEFAULT 'not_evaluated',
      guardrail_intervened INTEGER NOT NULL DEFAULT 0,
      guardrail_reason_codes_json TEXT NOT NULL DEFAULT '[]',
      human_review_required INTEGER NOT NULL DEFAULT 0,
      human_review_status TEXT NOT NULL DEFAULT 'not_required',
      reviewed_by_user_id INTEGER,
      reviewed_at TEXT,
      retention_until TEXT,
      payload_fingerprint TEXT,
      metadata_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  const columns = new Set(db.prepare("PRAGMA table_info(ai_request_logs)").all().map((column) => column.name));
  const additions = [
    ["provider", "TEXT NOT NULL DEFAULT 'unknown'"],
    ["guardrail_id", "TEXT"],
    ["guardrail_version", "TEXT"],
    ["guardrail_policy_version", "TEXT"],
    ["guardrail_action", "TEXT NOT NULL DEFAULT 'not_evaluated'"],
    ["guardrail_intervened", "INTEGER NOT NULL DEFAULT 0"],
    ["guardrail_reason_codes_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["human_review_required", "INTEGER NOT NULL DEFAULT 0"],
    ["human_review_status", "TEXT NOT NULL DEFAULT 'not_required'"],
    ["reviewed_by_user_id", "INTEGER"],
    ["reviewed_at", "TEXT"],
    ["retention_until", "TEXT"],
    ["payload_fingerprint", "TEXT"]
  ];
  for (const [name, definition] of additions) {
    if (!columns.has(name)) db.exec(`ALTER TABLE ai_request_logs ADD COLUMN ${name} ${definition}`);
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_ai_request_logs_tenant_feature_time ON ai_request_logs(tenant_id, feature, created_at);
    CREATE INDEX IF NOT EXISTS idx_ai_request_logs_guardrail_action ON ai_request_logs(tenant_id, guardrail_action, created_at);
    CREATE INDEX IF NOT EXISTS idx_ai_request_logs_retention ON ai_request_logs(tenant_id, retention_until);
    CREATE TABLE IF NOT EXISTS ai_guardrail_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      provider TEXT NOT NULL,
      guardrail_id TEXT NOT NULL,
      guardrail_version TEXT NOT NULL,
      policy_version TEXT NOT NULL,
      status TEXT NOT NULL,
      configuration_fingerprint TEXT NOT NULL,
      approved_by_user_id INTEGER,
      approved_at TEXT,
      effective_from TEXT,
      effective_to TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (tenant_id, provider, guardrail_id, guardrail_version, policy_version)
    );
    CREATE INDEX IF NOT EXISTS idx_ai_guardrail_policies_effective ON ai_guardrail_policies(tenant_id, provider, status, effective_from);
    CREATE TABLE IF NOT EXISTS ai_guardrail_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      ai_request_log_id INTEGER NOT NULL,
      decision TEXT NOT NULL,
      reviewer_user_id INTEGER NOT NULL,
      reason_code TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_guardrail_reviews_request ON ai_guardrail_reviews(tenant_id, ai_request_log_id, created_at);
  `);
}

export function recordAiUsage(db, {
  tenantId,
  feature,
  entityType = null,
  entityId = null,
  provider = "unknown",
  model,
  requestId = null,
  promptVersion,
  usage = {},
  latencyMs = 0,
  status,
  errorCode = null,
  guardrail = {},
  humanReview = {},
  retentionUntil = null,
  payloadFingerprint = null,
  metadata = {}
}) {
  ensureAiUsageTables(db);
  const inputTokens = Number(usage.input_tokens ?? usage.prompt_tokens ?? 0);
  const outputTokens = Number(usage.output_tokens ?? usage.completion_tokens ?? 0);
  const totalTokens = Number(usage.total_tokens ?? inputTokens + outputTokens);
  const result = db.prepare(`
    INSERT INTO ai_request_logs (
      tenant_id, feature, entity_type, entity_id, provider, model, request_id, prompt_version,
      input_tokens, output_tokens, total_tokens, estimated_cost, latency_ms,
      status, error_code, guardrail_id, guardrail_version, guardrail_policy_version,
      guardrail_action, guardrail_intervened, guardrail_reason_codes_json,
      human_review_required, human_review_status, retention_until, payload_fingerprint,
      metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tenantId,
    feature,
    entityType,
    entityId,
    provider,
    model,
    requestId,
    promptVersion,
    inputTokens,
    outputTokens,
    totalTokens,
    0,
    latencyMs,
    status,
    errorCode,
    guardrail.id || null,
    guardrail.version || null,
    guardrail.policyVersion || null,
    guardrail.action || "not_evaluated",
    guardrail.intervened ? 1 : 0,
    json(Array.isArray(guardrail.reasonCodes) ? guardrail.reasonCodes : []),
    humanReview.required ? 1 : 0,
    humanReview.status || (humanReview.required ? "pending" : "not_required"),
    retentionUntil,
    payloadFingerprint,
    json(metadata),
    nowIso()
  );
  return Number(result.lastInsertRowid);
}

export function upsertGuardrailPolicy(db, {
  tenantId,
  provider,
  guardrailId,
  guardrailVersion,
  policyVersion,
  status = "draft",
  configurationFingerprint,
  approvedByUserId = null,
  approvedAt = null,
  effectiveFrom = null,
  effectiveTo = null,
  metadata = {}
}) {
  ensureAiUsageTables(db);
  const allowed = new Set(["draft", "approved", "retired"]);
  if (!allowed.has(status)) throw new Error(`Unsupported guardrail policy status: ${status}`);
  const timestamp = nowIso();
  db.prepare(`
    INSERT INTO ai_guardrail_policies (
      tenant_id, provider, guardrail_id, guardrail_version, policy_version, status,
      configuration_fingerprint, approved_by_user_id, approved_at, effective_from,
      effective_to, metadata_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id, provider, guardrail_id, guardrail_version, policy_version)
    DO UPDATE SET
      status = excluded.status,
      configuration_fingerprint = excluded.configuration_fingerprint,
      approved_by_user_id = excluded.approved_by_user_id,
      approved_at = excluded.approved_at,
      effective_from = excluded.effective_from,
      effective_to = excluded.effective_to,
      metadata_json = excluded.metadata_json,
      updated_at = excluded.updated_at
  `).run(
    tenantId, provider, guardrailId, guardrailVersion, policyVersion, status,
    configurationFingerprint, approvedByUserId, approvedAt, effectiveFrom,
    effectiveTo, json(metadata), timestamp, timestamp
  );
}

export function recordGuardrailReview(db, {
  tenantId,
  aiRequestLogId,
  decision,
  reviewerUserId,
  reasonCode = null,
  notes = null
}) {
  ensureAiUsageTables(db);
  const allowed = new Set(["approved", "rejected", "overridden", "escalated"]);
  if (!allowed.has(decision)) throw new Error(`Unsupported guardrail review decision: ${decision}`);
  const timestamp = nowIso();
  db.exec("BEGIN");
  try {
    const result = db.prepare(`
      INSERT INTO ai_guardrail_reviews (
        tenant_id, ai_request_log_id, decision, reviewer_user_id, reason_code, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(tenantId, aiRequestLogId, decision, reviewerUserId, reasonCode, notes, timestamp);
    db.prepare(`
      UPDATE ai_request_logs
      SET human_review_status = ?, reviewed_by_user_id = ?, reviewed_at = ?
      WHERE id = ? AND tenant_id = ?
    `).run(decision, reviewerUserId, timestamp, aiRequestLogId, tenantId);
    db.exec("COMMIT");
    return Number(result.lastInsertRowid);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
