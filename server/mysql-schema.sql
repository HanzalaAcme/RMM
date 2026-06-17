-- Production DDL direction for Azure Database for MySQL Flexible Server.
-- The runnable local app uses SQLite. Keep this schema aligned with server/schema.sql.

CREATE TABLE tenants (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  region VARCHAR(64) NOT NULL,
  retention_months INT NOT NULL DEFAULT 24,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_tenants_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE candidates (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  email_normalized VARCHAR(320) NULL,
  phone_normalized VARCHAR(32) NULL,
  nationality VARCHAR(96) NOT NULL,
  location VARCHAR(128) NOT NULL,
  work_auth VARCHAR(128) NOT NULL,
  notice_period_days INT NOT NULL,
  current_ctc INT NULL,
  expected_ctc INT NULL,
  currency CHAR(3) NOT NULL,
  skills_json JSON NOT NULL,
  languages_json JSON NOT NULL,
  resume_blob_id VARCHAR(255) NULL,
  consent_flag TINYINT(1) NOT NULL DEFAULT 0,
  source VARCHAR(64) NOT NULL,
  source_ref VARCHAR(255) NULL,
  date_of_birth DATE NULL,
  profile_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL,
  last_activity_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_candidates_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE KEY uq_candidates_tenant_email (tenant_id, email_normalized),
  KEY idx_candidates_tenant_phone (tenant_id, phone_normalized),
  KEY idx_candidates_tenant_name_dob (tenant_id, full_name, date_of_birth)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE requisitions (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  position_id BIGINT NOT NULL,
  hiring_manager_id BIGINT NOT NULL,
  recruiter_id BIGINT NOT NULL,
  req_code VARCHAR(64) NOT NULL,
  openings INT NOT NULL,
  filled_openings INT NOT NULL DEFAULT 0,
  target_start_date DATE NOT NULL,
  budget_min INT NOT NULL,
  budget_max INT NOT NULL,
  currency CHAR(3) NOT NULL,
  employment_type VARCHAR(64) NOT NULL,
  work_mode VARCHAR(64) NOT NULL,
  sla_days INT NOT NULL,
  status VARCHAR(64) NOT NULL,
  approval_route JSON NOT NULL,
  required_skills_json JSON NOT NULL,
  nice_to_have_json JSON NOT NULL,
  jd_summary TEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_requisitions_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE KEY uq_requisitions_req_code (req_code),
  KEY idx_requisitions_tenant_status (tenant_id, status, target_start_date),
  KEY idx_requisitions_hm_status (tenant_id, hiring_manager_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS requisition_jd_versions (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  title VARCHAR(255) NOT NULL,
  required_skills_json JSON NOT NULL,
  nice_to_have_json JSON NOT NULL,
  jd_summary TEXT NOT NULL,
  provider_mode VARCHAR(80) NOT NULL,
  optimizer_result_json JSON NULL,
  created_by BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_requisition_jd_versions_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_requisition_jd_versions_req FOREIGN KEY (requisition_id) REFERENCES requisitions(id) ON DELETE CASCADE,
  KEY idx_requisition_jd_versions_req_time (tenant_id, requisition_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE applications (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  stage VARCHAR(64) NOT NULL,
  score INT NOT NULL,
  status VARCHAR(64) NOT NULL,
  knockout_flags_json JSON NOT NULL,
  matched_skills_json JSON NOT NULL,
  missing_skills_json JSON NOT NULL,
  source VARCHAR(64) NOT NULL,
  referred_by_user_id BIGINT NULL,
  submitted_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_applications_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_applications_candidate FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  CONSTRAINT fk_applications_requisition FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  UNIQUE KEY uq_applications_candidate_req (candidate_id, requisition_id),
  KEY idx_applications_tenant_stage_score (tenant_id, stage, status, score)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE interviews (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  application_id BIGINT NOT NULL,
  type VARCHAR(64) NOT NULL,
  scheduled_start DATETIME(6) NOT NULL,
  scheduled_end DATETIME(6) NOT NULL,
  mode VARCHAR(64) NOT NULL,
  location VARCHAR(255) NULL,
  timezone VARCHAR(64) NOT NULL,
  outcome VARCHAR(64) NOT NULL,
  meeting_link TEXT NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_interviews_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  KEY idx_interviews_application_time (application_id, scheduled_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE offers (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  application_id BIGINT NOT NULL,
  grade VARCHAR(32) NOT NULL,
  base_amount INT NOT NULL,
  allowances_json JSON NOT NULL,
  benefits_json JSON NOT NULL,
  variable_pay INT NOT NULL,
  currency CHAR(3) NOT NULL,
  variance_percent DECIMAL(8,2) NOT NULL,
  status VARCHAR(64) NOT NULL,
  letter_blob_id VARCHAR(255) NULL,
  signature_request_count INT NOT NULL DEFAULT 0,
  expiry_date DATE NOT NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_offers_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  KEY idx_offers_status_expiry (status, expiry_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS recruitment_tasks (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  created_by BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  task_type VARCHAR(80) NOT NULL,
  priority VARCHAR(40) NOT NULL,
  status VARCHAR(60) NOT NULL,
  assigned_user_id BIGINT NULL,
  due_at DATETIME(6) NULL,
  completed_at DATETIME(6) NULL,
  related_entity_type VARCHAR(96) NULL,
  related_entity_id BIGINT NULL,
  reminder_config_json JSON NOT NULL,
  CONSTRAINT fk_recruitment_tasks_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_recruitment_tasks_created_by FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_recruitment_tasks_assigned FOREIGN KEY (assigned_user_id) REFERENCES users(id),
  KEY idx_recruitment_tasks_tenant_status_due (tenant_id, status, due_at),
  KEY idx_recruitment_tasks_assigned_due (tenant_id, assigned_user_id, due_at),
  KEY idx_recruitment_tasks_related (tenant_id, related_entity_type, related_entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS planner_events (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  created_by BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  event_type VARCHAR(80) NOT NULL,
  start_at DATETIME(6) NOT NULL,
  end_at DATETIME(6) NULL,
  all_day TINYINT(1) NOT NULL DEFAULT 0,
  timezone VARCHAR(80) NOT NULL DEFAULT 'Asia/Dubai',
  assigned_user_id BIGINT NULL,
  related_entity_type VARCHAR(96) NULL,
  related_entity_id BIGINT NULL,
  status VARCHAR(60) NOT NULL,
  location VARCHAR(255) NULL,
  meeting_url TEXT NULL,
  source_type VARCHAR(80) NOT NULL DEFAULT 'manual',
  source_id VARCHAR(191) NOT NULL,
  CONSTRAINT fk_planner_events_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_planner_events_created_by FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_planner_events_assigned FOREIGN KEY (assigned_user_id) REFERENCES users(id),
  UNIQUE KEY uq_planner_event_source (tenant_id, source_type, source_id),
  KEY idx_planner_events_tenant_start (tenant_id, start_at),
  KEY idx_planner_events_assigned_start (tenant_id, assigned_user_id, start_at),
  KEY idx_planner_events_related (tenant_id, related_entity_type, related_entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS planner_meetings (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  created_by BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  title VARCHAR(255) NOT NULL,
  meeting_type VARCHAR(80) NOT NULL,
  start_at DATETIME(6) NOT NULL,
  end_at DATETIME(6) NOT NULL,
  timezone VARCHAR(80) NOT NULL DEFAULT 'Asia/Dubai',
  organizer_user_id BIGINT NULL,
  candidate_id BIGINT NULL,
  requisition_id BIGINT NULL,
  application_id BIGINT NULL,
  location VARCHAR(255) NULL,
  meeting_url TEXT NULL,
  agenda TEXT NULL,
  status VARCHAR(60) NOT NULL,
  provider_mode VARCHAR(60) NOT NULL DEFAULT 'local',
  external_event_id VARCHAR(255) NULL,
  CONSTRAINT fk_planner_meetings_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_planner_meetings_created_by FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_planner_meetings_organizer FOREIGN KEY (organizer_user_id) REFERENCES users(id),
  CONSTRAINT fk_planner_meetings_candidate FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  CONSTRAINT fk_planner_meetings_requisition FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  CONSTRAINT fk_planner_meetings_application FOREIGN KEY (application_id) REFERENCES applications(id),
  KEY idx_planner_meetings_tenant_start (tenant_id, start_at),
  KEY idx_planner_meetings_candidate (tenant_id, candidate_id, start_at),
  KEY idx_planner_meetings_application (tenant_id, application_id, start_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS planner_meeting_participants (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  created_by BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  meeting_id BIGINT NOT NULL,
  user_id BIGINT NULL,
  candidate_id BIGINT NULL,
  participant_name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NULL,
  role VARCHAR(80) NOT NULL,
  status VARCHAR(60) NOT NULL,
  CONSTRAINT fk_planner_participants_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_planner_participants_created_by FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_planner_participants_meeting FOREIGN KEY (meeting_id) REFERENCES planner_meetings(id) ON DELETE CASCADE,
  CONSTRAINT fk_planner_participants_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_planner_participants_candidate FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  KEY idx_planner_participants_meeting (tenant_id, meeting_id),
  KEY idx_planner_participants_user (tenant_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS planner_reminders (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  created_by BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  reminder_type VARCHAR(80) NOT NULL,
  related_entity_type VARCHAR(96) NOT NULL,
  related_entity_id BIGINT NOT NULL,
  remind_at DATETIME(6) NOT NULL,
  channel VARCHAR(40) NOT NULL,
  status VARCHAR(60) NOT NULL,
  payload_json JSON NOT NULL,
  CONSTRAINT fk_planner_reminders_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_planner_reminders_created_by FOREIGN KEY (created_by) REFERENCES users(id),
  KEY idx_planner_reminders_due (tenant_id, status, remind_at),
  KEY idx_planner_reminders_related (tenant_id, related_entity_type, related_entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE agencies (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  name VARCHAR(255) NOT NULL,
  contract_type VARCHAR(128) NOT NULL,
  fee_model VARCHAR(255) NOT NULL,
  sla_hours INT NOT NULL,
  active TINYINT(1) NOT NULL,
  contacts_json JSON NOT NULL,
  CONSTRAINT fk_agencies_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  KEY idx_agencies_tenant_active (tenant_id, active, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE agency_submissions (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  agency_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  submitted_at DATETIME(6) NOT NULL,
  status VARCHAR(64) NOT NULL,
  feedback TEXT NULL,
  CONSTRAINT fk_agency_submissions_agency FOREIGN KEY (agency_id) REFERENCES agencies(id),
  CONSTRAINT fk_agency_submissions_requisition FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  CONSTRAINT fk_agency_submissions_candidate FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  UNIQUE KEY uq_agency_submission_candidate_req (agency_id, requisition_id, candidate_id),
  KEY idx_agency_submissions_agency_time (agency_id, submitted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE agency_requisition_assignments (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  agency_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  assigned_by_user_id BIGINT NULL,
  assigned_at DATETIME(6) NOT NULL,
  status VARCHAR(64) NOT NULL,
  notes TEXT NULL,
  CONSTRAINT fk_agency_assignments_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_agency_assignments_agency FOREIGN KEY (agency_id) REFERENCES agencies(id),
  CONSTRAINT fk_agency_assignments_requisition FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  UNIQUE KEY uq_agency_assignment_req (agency_id, requisition_id),
  KEY idx_agency_assignments_tenant_status (tenant_id, status, assigned_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE invoices (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  agency_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  amount INT NOT NULL,
  currency CHAR(3) NOT NULL,
  status VARCHAR(64) NOT NULL,
  guarantee_until DATE NULL,
  CONSTRAINT fk_invoices_agency FOREIGN KEY (agency_id) REFERENCES agencies(id),
  CONSTRAINT fk_invoices_candidate FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  CONSTRAINT fk_invoices_requisition FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  KEY idx_invoices_agency_status (agency_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE audit_logs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  entity VARCHAR(96) NOT NULL,
  entity_id BIGINT NOT NULL,
  action VARCHAR(128) NOT NULL,
  actor_user_id BIGINT NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  ip_address VARCHAR(96) NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_audit_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  KEY idx_audit_tenant_entity_time (tenant_id, entity, entity_id, created_at),
  KEY idx_audit_actor_time (actor_user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE outbox_events (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  aggregate_type VARCHAR(64) NOT NULL,
  aggregate_id BIGINT NOT NULL,
  event_type VARCHAR(128) NOT NULL,
  dispatch_key VARCHAR(128) NOT NULL,
  payload_json JSON NOT NULL,
  status ENUM('pending','processing','succeeded','failed','dead_lettered') NOT NULL DEFAULT 'pending',
  attempts INT NOT NULL DEFAULT 0,
  available_at DATETIME(6) NOT NULL,
  last_error TEXT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_outbox_dispatch_key (dispatch_key),
  KEY idx_outbox_status_available (status, available_at),
  KEY idx_outbox_aggregate (aggregate_type, aggregate_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE webhook_receipts (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  provider VARCHAR(64) NOT NULL,
  event_id VARCHAR(191) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  received_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_webhook_provider_event (provider, event_id),
  KEY idx_webhook_received (received_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE recommendation_scores (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  run_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  score DECIMAL(8,2) NOT NULL,
  eligibility_status VARCHAR(64) NOT NULL,
  explanation_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_recommendation_scores_run (run_id, score),
  KEY idx_recommendation_scores_candidate (candidate_id, run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE document_metadata (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NULL,
  entity_type VARCHAR(96) NOT NULL,
  entity_id BIGINT NULL,
  category VARCHAR(96) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_type VARCHAR(128) NOT NULL,
  storage_provider VARCHAR(64) NOT NULL,
  storage_path VARCHAR(512) NOT NULL,
  checksum CHAR(64) NOT NULL,
  uploaded_by_user_id BIGINT NULL,
  uploaded_by_candidate_id BIGINT NULL,
  retention_policy VARCHAR(128) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_document_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  KEY idx_document_entity (tenant_id, entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE parsed_resume_profiles (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  document_id BIGINT NULL,
  parser_provider VARCHAR(64) NOT NULL,
  parser_version VARCHAR(64) NOT NULL,
  confidence DECIMAL(5,2) NOT NULL,
  review_status VARCHAR(64) NOT NULL,
  parsed_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_parsed_resume_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  KEY idx_parsed_resume_candidate (tenant_id, candidate_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE vector_index_documents (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  entity_type VARCHAR(96) NOT NULL,
  entity_id BIGINT NOT NULL,
  vector_provider VARCHAR(96) NOT NULL,
  vector_document_id VARCHAR(255) NOT NULL,
  embedding_model VARCHAR(128) NOT NULL,
  source_checksum CHAR(64) NOT NULL,
  refresh_status VARCHAR(64) NOT NULL,
  refreshed_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_vector_entity_provider (tenant_id, entity_type, entity_id, vector_provider)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ai_governance_events (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  entity_type VARCHAR(96) NOT NULL,
  entity_id BIGINT NOT NULL,
  model_name VARCHAR(128) NOT NULL,
  model_version VARCHAR(128) NOT NULL,
  scoring_config_version VARCHAR(128) NOT NULL,
  input_feature_summary_json JSON NOT NULL,
  output_json JSON NOT NULL,
  protected_features_excluded_json JSON NOT NULL,
  override_reason TEXT NULL,
  actor_user_id BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_ai_governance_entity (tenant_id, entity_type, entity_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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

CREATE TABLE ai_fairness_audits (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  model_name VARCHAR(128) NOT NULL,
  model_version VARCHAR(128) NOT NULL,
  metric_name VARCHAR(128) NOT NULL,
  metric_value DECIMAL(12,4) NOT NULL,
  distribution_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_ai_fairness_tenant_time (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE duplicate_fraud_reviews (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NULL,
  match_candidate_id BIGINT NULL,
  risk_score INT NOT NULL,
  status VARCHAR(64) NOT NULL,
  reasons_json JSON NOT NULL,
  reviewer_user_id BIGINT NULL,
  resolved_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_duplicate_fraud_status (tenant_id, status, risk_score)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE offer_acceptance_risks (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  offer_id BIGINT NOT NULL,
  risk_level VARCHAR(32) NOT NULL,
  risk_score INT NOT NULL,
  reasons_json JSON NOT NULL,
  mitigations_json JSON NOT NULL,
  model_version VARCHAR(64) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_offer_risk_offer (tenant_id, offer_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE sla_predictions (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  risk_level VARCHAR(32) NOT NULL,
  risk_score INT NOT NULL,
  reasons_json JSON NOT NULL,
  escalation_json JSON NOT NULL,
  predicted_at DATETIME(6) NOT NULL,
  KEY idx_sla_predictions_req (tenant_id, requisition_id, predicted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE graph_calendar_events (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  interview_id BIGINT NOT NULL,
  provider VARCHAR(64) NOT NULL,
  external_event_id VARCHAR(255) NOT NULL,
  meeting_url TEXT NULL,
  sync_status VARCHAR(64) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_graph_external_event (tenant_id, provider, external_event_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE signature_envelopes (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  offer_id BIGINT NOT NULL,
  provider VARCHAR(64) NOT NULL,
  external_envelope_id VARCHAR(255) NOT NULL,
  status VARCHAR(64) NOT NULL,
  signed_document_id BIGINT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_signature_envelope (tenant_id, provider, external_envelope_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE notification_deliveries (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NULL,
  user_id BIGINT NULL,
  channel VARCHAR(32) NOT NULL,
  template_key VARCHAR(128) NOT NULL,
  provider VARCHAR(64) NOT NULL,
  provider_message_id VARCHAR(255) NULL,
  status VARCHAR(64) NOT NULL,
  consent_checked TINYINT(1) NOT NULL DEFAULT 0,
  error_code VARCHAR(128) NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_notification_delivery_status (tenant_id, status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE external_job_postings (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  job_posting_id BIGINT NOT NULL,
  provider VARCHAR(64) NOT NULL,
  external_posting_id VARCHAR(255) NULL,
  external_url TEXT NULL,
  locale VARCHAR(16) NOT NULL,
  status VARCHAR(64) NOT NULL,
  last_error TEXT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_external_job_posting (tenant_id, job_posting_id, provider, locale)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE provider_results (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  provider VARCHAR(64) NOT NULL,
  provider_ref VARCHAR(255) NOT NULL,
  subject_type VARCHAR(64) NOT NULL,
  subject_id BIGINT NOT NULL,
  result_type VARCHAR(64) NOT NULL,
  status VARCHAR(64) NOT NULL,
  score DECIMAL(8,2) NULL,
  completed_at DATETIME(6) NULL,
  normalized_json JSON NOT NULL,
  raw_payload_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_provider_result (tenant_id, provider, provider_ref)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE analytics_projection_runs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  projection_name VARCHAR(128) NOT NULL,
  status VARCHAR(64) NOT NULL,
  started_at DATETIME(6) NOT NULL,
  completed_at DATETIME(6) NULL,
  error_code VARCHAR(128) NULL,
  KEY idx_projection_runs (tenant_id, projection_name, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE analytics_pipeline_daily (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id BIGINT NOT NULL,
  report_date DATE NOT NULL,
  requisition_id BIGINT NULL,
  source VARCHAR(64) NULL,
  stage VARCHAR(64) NULL,
  application_count INT NOT NULL DEFAULT 0,
  conversion_count INT NOT NULL DEFAULT 0,
  time_to_fill_days DECIMAL(8,2) NULL,
  offer_acceptance_rate DECIMAL(8,4) NULL,
  ai_recommendation_avg_score DECIMAL(8,2) NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_analytics_pipeline_daily (tenant_id, report_date, requisition_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
