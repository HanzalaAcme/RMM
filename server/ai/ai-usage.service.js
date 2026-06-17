import { json, nowIso } from "../db.js";

export function ensureAiUsageTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_request_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      feature TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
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
      metadata_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_request_logs_tenant_feature_time ON ai_request_logs(tenant_id, feature, created_at);
  `);
}

export function recordAiUsage(db, {
  tenantId,
  feature,
  entityType = null,
  entityId = null,
  model,
  requestId = null,
  promptVersion,
  usage = {},
  latencyMs = 0,
  status,
  errorCode = null,
  metadata = {}
}) {
  ensureAiUsageTables(db);
  const inputTokens = Number(usage.input_tokens ?? usage.prompt_tokens ?? 0);
  const outputTokens = Number(usage.output_tokens ?? usage.completion_tokens ?? 0);
  const totalTokens = Number(usage.total_tokens ?? inputTokens + outputTokens);
  db.prepare(`
    INSERT INTO ai_request_logs (
      tenant_id, feature, entity_type, entity_id, model, request_id, prompt_version,
      input_tokens, output_tokens, total_tokens, estimated_cost, latency_ms,
      status, error_code, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tenantId,
    feature,
    entityType,
    entityId,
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
    json(metadata),
    nowIso()
  );
}
