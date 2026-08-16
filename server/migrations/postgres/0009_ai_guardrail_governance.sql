-- Additive Amazon RDS/Aurora PostgreSQL and Neon migration.
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_id TEXT;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_version TEXT;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_policy_version TEXT;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_action TEXT NOT NULL DEFAULT 'not_evaluated';
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_intervened BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_reason_codes_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS human_review_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS human_review_status TEXT NOT NULL DEFAULT 'not_required';
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS reviewed_by_user_id BIGINT;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ;
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS payload_fingerprint TEXT;

CREATE INDEX IF NOT EXISTS idx_ai_request_logs_guardrail_action ON ai_request_logs(tenant_id, guardrail_action, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_request_logs_retention ON ai_request_logs(tenant_id, retention_until);

CREATE TABLE IF NOT EXISTS ai_guardrail_policies (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  provider TEXT NOT NULL,
  guardrail_id TEXT NOT NULL,
  guardrail_version TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'retired')),
  configuration_fingerprint TEXT NOT NULL,
  approved_by_user_id BIGINT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  effective_from TIMESTAMPTZ,
  effective_to TIMESTAMPTZ,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, provider, guardrail_id, guardrail_version, policy_version)
);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_policies_effective ON ai_guardrail_policies(tenant_id, provider, status, effective_from);

CREATE TABLE IF NOT EXISTS ai_guardrail_reviews (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  ai_request_log_id BIGINT NOT NULL REFERENCES ai_request_logs(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected', 'overridden', 'escalated')),
  reviewer_user_id BIGINT NOT NULL REFERENCES users(id),
  reason_code TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_reviews_request ON ai_guardrail_reviews(tenant_id, ai_request_log_id, created_at);
