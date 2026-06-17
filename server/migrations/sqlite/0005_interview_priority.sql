CREATE TABLE IF NOT EXISTS interview_priority_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  requisition_id INTEGER,
  provider_mode TEXT NOT NULL,
  formula_version TEXT NOT NULL,
  weight_config_json TEXT NOT NULL,
  status TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS interview_priority_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  run_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  priority_score INTEGER NOT NULL,
  priority_category TEXT NOT NULL,
  eligibility_status TEXT NOT NULL,
  component_scores_json TEXT NOT NULL,
  strongest_factors_json TEXT NOT NULL,
  risk_factors_json TEXT NOT NULL,
  missing_data_json TEXT NOT NULL,
  recommended_time_window TEXT NOT NULL,
  recommended_action TEXT NOT NULL,
  explanation TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (run_id) REFERENCES interview_priority_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id)
);

CREATE TABLE IF NOT EXISTS interview_priority_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  score_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  original_category TEXT NOT NULL,
  override_category TEXT NOT NULL,
  reason TEXT NOT NULL,
  overridden_by INTEGER,
  overridden_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (score_id) REFERENCES interview_priority_scores(id),
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (overridden_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_interview_priority_runs_tenant_time ON interview_priority_runs(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_interview_priority_scores_tenant_app ON interview_priority_scores(tenant_id, application_id, generated_at);
CREATE INDEX IF NOT EXISTS idx_interview_priority_scores_tenant_score ON interview_priority_scores(tenant_id, priority_score, priority_category);
CREATE INDEX IF NOT EXISTS idx_interview_priority_overrides_tenant_app ON interview_priority_overrides(tenant_id, application_id, overridden_at);
