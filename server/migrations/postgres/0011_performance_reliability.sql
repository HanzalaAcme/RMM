CREATE INDEX IF NOT EXISTS idx_candidates_tenant_activity ON candidates(tenant_id, last_activity_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_candidates_tenant_email ON candidates(tenant_id, email_normalized);
CREATE INDEX IF NOT EXISTS idx_applications_tenant_candidate_status ON applications(tenant_id, candidate_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_applications_tenant_requisition_stage ON applications(tenant_id, requisition_id, stage, status);
CREATE INDEX IF NOT EXISTS idx_interviews_application_schedule ON interviews(application_id, scheduled_start, outcome);
CREATE INDEX IF NOT EXISTS idx_requisitions_tenant_status_updated ON requisitions(tenant_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_tenant_user_created ON notifications(tenant_id, user_id, created_at DESC, id DESC);
