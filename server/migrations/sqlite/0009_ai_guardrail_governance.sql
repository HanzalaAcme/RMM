-- Additive AI guardrail evidence and governance schema for existing SQLite databases.
ALTER TABLE ai_request_logs ADD COLUMN provider TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE ai_request_logs ADD COLUMN guardrail_id TEXT;
ALTER TABLE ai_request_logs ADD COLUMN guardrail_version TEXT;
ALTER TABLE ai_request_logs ADD COLUMN guardrail_policy_version TEXT;
ALTER TABLE ai_request_logs ADD COLUMN guardrail_action TEXT NOT NULL DEFAULT 'not_evaluated';
ALTER TABLE ai_request_logs ADD COLUMN guardrail_intervened INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_request_logs ADD COLUMN guardrail_reason_codes_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE ai_request_logs ADD COLUMN human_review_required INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_request_logs ADD COLUMN human_review_status TEXT NOT NULL DEFAULT 'not_required';
ALTER TABLE ai_request_logs ADD COLUMN reviewed_by_user_id INTEGER;
ALTER TABLE ai_request_logs ADD COLUMN reviewed_at TEXT;
ALTER TABLE ai_request_logs ADD COLUMN retention_until TEXT;
ALTER TABLE ai_request_logs ADD COLUMN payload_fingerprint TEXT;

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
  UNIQUE (tenant_id, provider, guardrail_id, guardrail_version, policy_version),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (approved_by_user_id) REFERENCES users(id)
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
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (ai_request_log_id) REFERENCES ai_request_logs(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewer_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_reviews_request ON ai_guardrail_reviews(tenant_id, ai_request_log_id, created_at);
