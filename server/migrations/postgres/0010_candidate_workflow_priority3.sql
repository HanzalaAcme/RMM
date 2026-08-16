CREATE TABLE IF NOT EXISTS candidate_dispositions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  candidate_id BIGINT NOT NULL REFERENCES candidates(id),
  application_id BIGINT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  interview_id BIGINT REFERENCES interviews(id),
  outcome TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  reason_text TEXT,
  reusable BOOLEAN NOT NULL DEFAULT TRUE,
  actor_user_id BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_candidate_dispositions_history ON candidate_dispositions(tenant_id, candidate_id, created_at);

INSERT INTO feature_flags (tenant_id, flag_name, enabled, targeting_json, created_at)
SELECT id, 'workflow.requisition_approval_route', 1,
       '{"roles":["Divisional Manager","Sales - Business Development Manager","Recruiter"]}'::jsonb,
       CURRENT_TIMESTAMP
FROM tenants
ON CONFLICT (tenant_id, flag_name) DO NOTHING;
