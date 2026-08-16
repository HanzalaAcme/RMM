-- Additive MySQL production-direction migration.
ALTER TABLE ai_request_logs ADD COLUMN provider VARCHAR(64) NOT NULL DEFAULT 'unknown';
ALTER TABLE ai_request_logs ADD COLUMN guardrail_id VARCHAR(255) NULL;
ALTER TABLE ai_request_logs ADD COLUMN guardrail_version VARCHAR(64) NULL;
ALTER TABLE ai_request_logs ADD COLUMN guardrail_policy_version VARCHAR(64) NULL;
ALTER TABLE ai_request_logs ADD COLUMN guardrail_action VARCHAR(32) NOT NULL DEFAULT 'not_evaluated';
ALTER TABLE ai_request_logs ADD COLUMN guardrail_intervened BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ai_request_logs ADD COLUMN guardrail_reason_codes_json JSON NOT NULL;
ALTER TABLE ai_request_logs ADD COLUMN human_review_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ai_request_logs ADD COLUMN human_review_status VARCHAR(32) NOT NULL DEFAULT 'not_required';
ALTER TABLE ai_request_logs ADD COLUMN reviewed_by_user_id BIGINT NULL;
ALTER TABLE ai_request_logs ADD COLUMN reviewed_at DATETIME NULL;
ALTER TABLE ai_request_logs ADD COLUMN retention_until DATETIME NULL;
ALTER TABLE ai_request_logs ADD COLUMN payload_fingerprint VARCHAR(128) NULL;

CREATE INDEX idx_ai_request_logs_guardrail_action ON ai_request_logs(tenant_id, guardrail_action, created_at);
CREATE INDEX idx_ai_request_logs_retention ON ai_request_logs(tenant_id, retention_until);

CREATE TABLE IF NOT EXISTS ai_guardrail_policies (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  provider VARCHAR(64) NOT NULL,
  guardrail_id VARCHAR(255) NOT NULL,
  guardrail_version VARCHAR(64) NOT NULL,
  policy_version VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL,
  configuration_fingerprint VARCHAR(128) NOT NULL,
  approved_by_user_id BIGINT NULL,
  approved_at DATETIME NULL,
  effective_from DATETIME NULL,
  effective_to DATETIME NULL,
  metadata_json JSON NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uq_ai_guardrail_policy (tenant_id, provider, guardrail_id, guardrail_version, policy_version),
  CONSTRAINT fk_ai_guardrail_policy_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_ai_guardrail_policy_approver FOREIGN KEY (approved_by_user_id) REFERENCES users(id)
);

CREATE INDEX idx_ai_guardrail_policies_effective ON ai_guardrail_policies(tenant_id, provider, status, effective_from);

CREATE TABLE IF NOT EXISTS ai_guardrail_reviews (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  ai_request_log_id BIGINT NOT NULL,
  decision VARCHAR(32) NOT NULL,
  reviewer_user_id BIGINT NOT NULL,
  reason_code VARCHAR(128) NULL,
  notes TEXT NULL,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_ai_guardrail_review_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_ai_guardrail_review_request FOREIGN KEY (ai_request_log_id) REFERENCES ai_request_logs(id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_guardrail_review_user FOREIGN KEY (reviewer_user_id) REFERENCES users(id)
);

CREATE INDEX idx_ai_guardrail_reviews_request ON ai_guardrail_reviews(tenant_id, ai_request_log_id, created_at);
