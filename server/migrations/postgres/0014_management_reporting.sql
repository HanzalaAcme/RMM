CREATE TABLE IF NOT EXISTS management_report_schedules (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  cadence TEXT NOT NULL,
  format TEXT NOT NULL,
  recipients_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active',
  next_run_at TEXT NOT NULL,
  last_run_at TEXT,
  created_by BIGINT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_management_report_schedules_due
  ON management_report_schedules(tenant_id, status, next_run_at);
