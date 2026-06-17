CREATE TABLE IF NOT EXISTS requisition_jd_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  required_skills_json TEXT NOT NULL,
  nice_to_have_json TEXT NOT NULL,
  jd_summary TEXT NOT NULL,
  provider_mode TEXT NOT NULL,
  optimizer_result_json TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_requisition_jd_versions_req_time ON requisition_jd_versions(tenant_id, requisition_id, created_at);
