CREATE TABLE IF NOT EXISTS interview_priority_runs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT NULL,
  provider_mode VARCHAR(60) NOT NULL,
  formula_version VARCHAR(120) NOT NULL,
  weight_config_json JSON NOT NULL,
  status VARCHAR(60) NOT NULL,
  created_by BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  completed_at DATETIME(6) NULL,
  KEY idx_interview_priority_runs_tenant_time (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS interview_priority_scores (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  run_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  priority_score INT NOT NULL,
  priority_category VARCHAR(80) NOT NULL,
  eligibility_status VARCHAR(80) NOT NULL,
  component_scores_json JSON NOT NULL,
  strongest_factors_json JSON NOT NULL,
  risk_factors_json JSON NOT NULL,
  missing_data_json JSON NOT NULL,
  recommended_time_window VARCHAR(160) NOT NULL,
  recommended_action VARCHAR(120) NOT NULL,
  explanation TEXT NOT NULL,
  generated_at DATETIME(6) NOT NULL,
  KEY idx_interview_priority_scores_tenant_app (tenant_id, application_id, generated_at),
  KEY idx_interview_priority_scores_tenant_score (tenant_id, priority_score, priority_category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS interview_priority_overrides (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  score_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  original_category VARCHAR(80) NOT NULL,
  override_category VARCHAR(80) NOT NULL,
  reason TEXT NOT NULL,
  overridden_by BIGINT NULL,
  overridden_at DATETIME(6) NOT NULL,
  KEY idx_interview_priority_overrides_tenant_app (tenant_id, application_id, overridden_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
