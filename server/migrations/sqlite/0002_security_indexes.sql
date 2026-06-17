CREATE INDEX IF NOT EXISTS idx_applications_tenant_candidate ON applications(tenant_id, candidate_id, status, stage);
CREATE INDEX IF NOT EXISTS idx_requisitions_tenant_status_created ON requisitions(tenant_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_provider_call_logs_tenant_status ON provider_call_logs(tenant_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_action ON audit_logs(tenant_id, action, created_at);
