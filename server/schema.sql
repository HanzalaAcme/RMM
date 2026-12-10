PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  retention_months INTEGER NOT NULL DEFAULT 24,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_approval_policies (
  tenant_id INTEGER PRIMARY KEY,
  policy_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  default_currency TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  cost_center TEXT NOT NULL,
  FOREIGN KEY (company_id) REFERENCES companies(id)
);

CREATE TABLE IF NOT EXISTS locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  timezone TEXT NOT NULL,
  supports_arabic INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (company_id) REFERENCES companies(id)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  external_subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  avatar_initials TEXT NOT NULL,
  job_title TEXT,
  password_hash TEXT,
  password_salt TEXT,
  password_iterations INTEGER NOT NULL DEFAULT 210000,
  password_updated_at TEXT,
  credential_status TEXT NOT NULL DEFAULT 'unset',
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE (tenant_id, external_subject)
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, role_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE IF NOT EXISTS tenant_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  company_id INTEGER,
  country_scope TEXT NOT NULL DEFAULT '["UAE","Saudi Arabia","Qatar"]',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (company_id) REFERENCES companies(id),
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS candidate_identities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  email_normalized TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  otp_hash TEXT,
  otp_expires_at TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  consent_required INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  UNIQUE (provider, subject),
  UNIQUE (tenant_id, email_normalized)
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  actor_type TEXT NOT NULL,
  user_id INTEGER,
  candidate_id INTEGER,
  session_token_hash TEXT NOT NULL UNIQUE,
  device_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  user_agent_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id)
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_family TEXT NOT NULL,
  status TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  rotated_at TEXT,
  revoked_at TEXT,
  replaced_by_hash TEXT,
  FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS token_revocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  actor_type TEXT NOT NULL,
  user_id INTEGER,
  candidate_id INTEGER,
  token_family TEXT,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id)
);

CREATE TABLE IF NOT EXISTS auth_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  actor_type TEXT NOT NULL,
  user_id INTEGER,
  candidate_id INTEGER,
  session_id INTEGER,
  event_type TEXT NOT NULL,
  auth_result TEXT NOT NULL,
  provider TEXT NOT NULL,
  route TEXT NOT NULL,
  ip_hash TEXT,
  device_hash TEXT,
  correlation_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (session_id) REFERENCES user_sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_actor_status ON user_sessions(actor_type, user_id, candidate_id, status);
CREATE INDEX IF NOT EXISTS idx_refresh_family ON refresh_tokens(token_family, status);
CREATE INDEX IF NOT EXISTS idx_auth_events_time ON auth_events(event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_auth_events_actor ON auth_events(actor_type, user_id, candidate_id, created_at);

CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  company_id INTEGER NOT NULL,
  department_id INTEGER NOT NULL,
  location_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  grade TEXT NOT NULL,
  band TEXT NOT NULL,
  reports_to_user_id INTEGER,
  budget_min INTEGER NOT NULL,
  budget_max INTEGER NOT NULL,
  currency TEXT NOT NULL,
  headcount INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (department_id) REFERENCES departments(id),
  FOREIGN KEY (location_id) REFERENCES locations(id),
  FOREIGN KEY (reports_to_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS requisitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  position_id INTEGER NOT NULL,
  hiring_manager_id INTEGER NOT NULL,
  recruiter_id INTEGER NOT NULL,
  req_code TEXT NOT NULL UNIQUE,
  openings INTEGER NOT NULL,
  filled_openings INTEGER NOT NULL DEFAULT 0,
  target_start_date TEXT NOT NULL,
  budget_min INTEGER NOT NULL,
  budget_max INTEGER NOT NULL,
  currency TEXT NOT NULL,
  employment_type TEXT NOT NULL,
  work_mode TEXT NOT NULL,
  sla_days INTEGER NOT NULL,
  status TEXT NOT NULL,
  approval_route TEXT NOT NULL,
  required_skills_json TEXT NOT NULL,
  nice_to_have_json TEXT NOT NULL,
  jd_summary TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (position_id) REFERENCES positions(id),
  FOREIGN KEY (hiring_manager_id) REFERENCES users(id),
  FOREIGN KEY (recruiter_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_requisitions_status_target ON requisitions(status, target_start_date);
CREATE INDEX IF NOT EXISTS idx_requisitions_hm_status ON requisitions(hiring_manager_id, status);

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

CREATE TABLE IF NOT EXISTS service_clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  client_code TEXT NOT NULL,
  name TEXT NOT NULL,
  industry TEXT NOT NULL,
  region TEXT NOT NULL,
  client_type TEXT NOT NULL DEFAULT 'Corporate Client',
  primary_contact_name TEXT,
  primary_contact_email TEXT,
  primary_contact_phone TEXT,
  portal_password_hash TEXT,
  portal_password_salt TEXT,
  portal_password_iterations INTEGER NOT NULL DEFAULT 210000,
  portal_password_updated_at TEXT,
  portal_credential_status TEXT NOT NULL DEFAULT 'unset',
  status TEXT NOT NULL,
  notes TEXT,
  metadata_json TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  UNIQUE (tenant_id, client_code)
);

CREATE INDEX IF NOT EXISTS idx_service_clients_tenant_status ON service_clients(tenant_id, status, name);

CREATE TABLE IF NOT EXISTS client_portal_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_client_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Member',
  password_hash TEXT,
  password_salt TEXT,
  password_iterations INTEGER NOT NULL DEFAULT 210000,
  password_updated_at TEXT,
  credential_status TEXT NOT NULL DEFAULT 'invited',
  status TEXT NOT NULL DEFAULT 'active',
  invited_by_user_id INTEGER,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE,
  FOREIGN KEY (invited_by_user_id) REFERENCES client_portal_users(id),
  UNIQUE (tenant_id, email)
);

CREATE INDEX IF NOT EXISTS idx_client_portal_users_client_status ON client_portal_users(tenant_id, service_client_id, status);

CREATE TABLE IF NOT EXISTS service_contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_client_id INTEGER NOT NULL,
  contract_code TEXT NOT NULL,
  fee_model TEXT NOT NULL,
  fee_percentage REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  replacement_days INTEGER NOT NULL DEFAULT 0,
  payment_terms_days INTEGER NOT NULL DEFAULT 30,
  start_date TEXT NOT NULL,
  end_date TEXT,
  status TEXT NOT NULL,
  rate_card_json TEXT NOT NULL,
  terms_json TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id),
  UNIQUE (tenant_id, contract_code)
);

CREATE INDEX IF NOT EXISTS idx_service_contracts_client_status ON service_contracts(tenant_id, service_client_id, status);

CREATE TABLE IF NOT EXISTS service_requirements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_client_id INTEGER NOT NULL,
  service_contract_id INTEGER,
  requisition_id INTEGER,
  requirement_code TEXT NOT NULL,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  location TEXT NOT NULL,
  headcount INTEGER NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL,
  required_skills_json TEXT NOT NULL,
  experience_level TEXT NOT NULL,
  work_mode TEXT NOT NULL,
  budget_min INTEGER,
  budget_max INTEGER,
  currency TEXT NOT NULL,
  target_start_date TEXT,
  fulfillment_strategy_json TEXT NOT NULL,
  risk_summary_json TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE,
  FOREIGN KEY (service_contract_id) REFERENCES service_contracts(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  UNIQUE (tenant_id, requirement_code)
);

CREATE INDEX IF NOT EXISTS idx_service_requirements_tenant_status ON service_requirements(tenant_id, status, priority, target_start_date);
CREATE INDEX IF NOT EXISTS idx_service_requirements_client_status ON service_requirements(tenant_id, service_client_id, status);

CREATE TABLE IF NOT EXISTS client_portal_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_client_id INTEGER NOT NULL,
  client_portal_user_id INTEGER,
  purpose TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE,
  FOREIGN KEY (client_portal_user_id) REFERENCES client_portal_users(id) ON DELETE CASCADE,
  UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS idx_client_portal_tokens_lookup ON client_portal_tokens(tenant_id, purpose, token_hash, expires_at);

CREATE TABLE IF NOT EXISTS service_recruiter_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_requirement_id INTEGER NOT NULL,
  requisition_id INTEGER,
  assignment_code TEXT,
  primary_recruiter_id INTEGER NOT NULL,
  sourcer_id INTEGER,
  secondary_recruiter_id INTEGER,
  priority TEXT NOT NULL,
  target_closure_date TEXT,
  status TEXT NOT NULL,
  workload_snapshot_json TEXT NOT NULL,
  recommendation_json TEXT NOT NULL,
  assigned_by INTEGER,
  assigned_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_requirement_id) REFERENCES service_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (primary_recruiter_id) REFERENCES users(id),
  FOREIGN KEY (sourcer_id) REFERENCES users(id),
  FOREIGN KEY (secondary_recruiter_id) REFERENCES users(id),
  FOREIGN KEY (assigned_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_service_assignments_tenant_status ON service_recruiter_assignments(tenant_id, status, priority, target_closure_date);
CREATE INDEX IF NOT EXISTS idx_service_assignments_recruiter ON service_recruiter_assignments(tenant_id, primary_recruiter_id, status);
CREATE INDEX IF NOT EXISTS idx_service_assignments_requirement ON service_recruiter_assignments(tenant_id, service_requirement_id, status);

CREATE TABLE IF NOT EXISTS service_requirement_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_requirement_id INTEGER NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  event_type TEXT NOT NULL,
  reason TEXT,
  actor_user_id INTEGER,
  correlation_id TEXT,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_requirement_id) REFERENCES service_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_service_requirement_events_req_time ON service_requirement_events(tenant_id, service_requirement_id, created_at);
CREATE INDEX IF NOT EXISTS idx_service_requirement_events_type_time ON service_requirement_events(tenant_id, event_type, created_at);

CREATE TABLE IF NOT EXISTS requisition_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requisition_id INTEGER NOT NULL,
  step_order INTEGER NOT NULL,
  approver_role TEXT NOT NULL,
  approver_user_id INTEGER,
  status TEXT NOT NULL,
  decision_at TEXT,
  comments TEXT,
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id) ON DELETE CASCADE,
  FOREIGN KEY (approver_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS job_postings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requisition_id INTEGER NOT NULL,
  channel TEXT NOT NULL,
  locale TEXT NOT NULL,
  url TEXT,
  status TEXT NOT NULL,
  source_tag TEXT NOT NULL,
  posted_at TEXT,
  content_json TEXT NOT NULL DEFAULT '{}',
  provider_state_json TEXT NOT NULL DEFAULT '{}',
  expires_at TEXT,
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id) ON DELETE CASCADE,
  UNIQUE (requisition_id, channel, locale)
);

CREATE TABLE IF NOT EXISTS candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  email_normalized TEXT,
  phone_normalized TEXT,
  nationality TEXT NOT NULL,
  location TEXT NOT NULL,
  work_auth TEXT NOT NULL,
  notice_period_days INTEGER NOT NULL,
  current_ctc INTEGER,
  expected_ctc INTEGER,
  currency TEXT NOT NULL,
  skills_json TEXT NOT NULL,
  languages_json TEXT NOT NULL,
  resume_blob_id TEXT,
  consent_flag INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL,
  source_ref TEXT,
  date_of_birth TEXT,
  profile_json TEXT NOT NULL,
  directory_archived_at TEXT,
  created_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE (tenant_id, email_normalized)
);

CREATE INDEX IF NOT EXISTS idx_candidates_phone ON candidates(tenant_id, phone_normalized);
CREATE INDEX IF NOT EXISTS idx_candidates_name_dob ON candidates(tenant_id, full_name, date_of_birth);

CREATE TABLE IF NOT EXISTS candidate_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL,
  consent_type TEXT NOT NULL,
  version TEXT NOT NULL,
  status TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS candidate_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL,
  category TEXT NOT NULL,
  blob_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  stage TEXT NOT NULL,
  score INTEGER NOT NULL,
  status TEXT NOT NULL,
  knockout_flags_json TEXT NOT NULL,
  matched_skills_json TEXT NOT NULL,
  missing_skills_json TEXT NOT NULL,
  source TEXT NOT NULL,
  referred_by_user_id INTEGER,
  submitted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (referred_by_user_id) REFERENCES users(id),
  UNIQUE (candidate_id, requisition_id)
);

CREATE INDEX IF NOT EXISTS idx_applications_stage_score ON applications(stage, status, score);
CREATE INDEX IF NOT EXISTS idx_candidates_tenant_activity ON candidates(tenant_id, last_activity_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_candidates_tenant_email ON candidates(tenant_id, email_normalized);
CREATE INDEX IF NOT EXISTS idx_applications_tenant_candidate_status ON applications(tenant_id, candidate_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_applications_tenant_requisition_stage ON applications(tenant_id, requisition_id, stage, status);

CREATE TABLE IF NOT EXISTS application_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT,
  actor_user_id INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS service_client_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_requirement_id INTEGER NOT NULL,
  service_client_id INTEGER NOT NULL,
  submission_code TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  recruiter_comments TEXT,
  masking_policy_json TEXT NOT NULL,
  submitted_by INTEGER,
  submitted_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_requirement_id) REFERENCES service_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE,
  FOREIGN KEY (submitted_by) REFERENCES users(id),
  UNIQUE (tenant_id, submission_code)
);

CREATE INDEX IF NOT EXISTS idx_service_client_submissions_tenant_status ON service_client_submissions(tenant_id, status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_service_client_submissions_requirement ON service_client_submissions(tenant_id, service_requirement_id, status);

CREATE TABLE IF NOT EXISTS service_submission_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_client_submission_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  suitability_score INTEGER NOT NULL,
  status TEXT NOT NULL,
  profile_snapshot_json TEXT NOT NULL,
  recruiter_comments TEXT,
  submitted_at TEXT NOT NULL,
  decision_at TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_client_submission_id) REFERENCES service_client_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  UNIQUE (service_client_submission_id, application_id)
);

CREATE INDEX IF NOT EXISTS idx_service_submission_candidates_status ON service_submission_candidates(tenant_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_service_submission_candidates_application ON service_submission_candidates(tenant_id, application_id);

CREATE TABLE IF NOT EXISTS service_client_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_client_submission_id INTEGER NOT NULL,
  service_submission_candidate_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  decision TEXT NOT NULL,
  reason TEXT,
  comments TEXT,
  decided_by INTEGER,
  decided_at TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_client_submission_id) REFERENCES service_client_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (service_submission_candidate_id) REFERENCES service_submission_candidates(id) ON DELETE CASCADE,
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (decided_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_service_client_decisions_submission ON service_client_decisions(tenant_id, service_client_submission_id, decided_at);
CREATE INDEX IF NOT EXISTS idx_service_client_decisions_application ON service_client_decisions(tenant_id, application_id, decided_at);
CREATE INDEX IF NOT EXISTS idx_service_client_decisions_decision ON service_client_decisions(tenant_id, decision, decided_at);

CREATE TABLE IF NOT EXISTS service_placements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_requirement_id INTEGER NOT NULL,
  service_client_id INTEGER NOT NULL,
  service_contract_id INTEGER,
  requisition_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  offer_id INTEGER,
  placement_code TEXT NOT NULL,
  status TEXT NOT NULL,
  joined_on TEXT NOT NULL,
  billable_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  joining_notes TEXT,
  evidence_json TEXT NOT NULL,
  confirmed_by INTEGER,
  confirmed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_requirement_id) REFERENCES service_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE,
  FOREIGN KEY (service_contract_id) REFERENCES service_contracts(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (offer_id) REFERENCES offers(id),
  FOREIGN KEY (confirmed_by) REFERENCES users(id),
  UNIQUE (tenant_id, placement_code),
  UNIQUE (tenant_id, application_id)
);

CREATE INDEX IF NOT EXISTS idx_service_placements_status ON service_placements(tenant_id, status, joined_on);
CREATE INDEX IF NOT EXISTS idx_service_placements_requirement ON service_placements(tenant_id, service_requirement_id, status);

CREATE TABLE IF NOT EXISTS service_fee_calculations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_placement_id INTEGER NOT NULL,
  service_contract_id INTEGER,
  fee_model TEXT NOT NULL,
  fee_percentage REAL NOT NULL DEFAULT 0,
  billable_amount INTEGER NOT NULL,
  fee_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  calculation_json TEXT NOT NULL,
  calculated_by INTEGER,
  calculated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_placement_id) REFERENCES service_placements(id) ON DELETE CASCADE,
  FOREIGN KEY (service_contract_id) REFERENCES service_contracts(id),
  FOREIGN KEY (calculated_by) REFERENCES users(id),
  UNIQUE (tenant_id, service_placement_id)
);

CREATE INDEX IF NOT EXISTS idx_service_fee_calculations_status ON service_fee_calculations(tenant_id, status, calculated_at);

CREATE TABLE IF NOT EXISTS service_billing_instructions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_placement_id INTEGER NOT NULL,
  service_fee_calculation_id INTEGER NOT NULL,
  instruction_code TEXT NOT NULL,
  status TEXT NOT NULL,
  billing_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  billing_contact_name TEXT NOT NULL,
  billing_contact_email TEXT NOT NULL,
  purchase_order_ref TEXT,
  notes TEXT,
  metadata_json TEXT NOT NULL,
  approved_by INTEGER,
  approved_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_placement_id) REFERENCES service_placements(id) ON DELETE CASCADE,
  FOREIGN KEY (service_fee_calculation_id) REFERENCES service_fee_calculations(id),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  UNIQUE (tenant_id, instruction_code),
  UNIQUE (tenant_id, service_placement_id)
);

CREATE INDEX IF NOT EXISTS idx_service_billing_instructions_status ON service_billing_instructions(tenant_id, status, approved_at);

CREATE TABLE IF NOT EXISTS service_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_billing_instruction_id INTEGER NOT NULL,
  service_placement_id INTEGER NOT NULL,
  invoice_number TEXT NOT NULL,
  status TEXT NOT NULL,
  invoice_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  subtotal_amount INTEGER NOT NULL,
  tax_amount INTEGER NOT NULL DEFAULT 0,
  total_amount INTEGER NOT NULL,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  balance_due INTEGER NOT NULL,
  currency TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  issued_by INTEGER,
  issued_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_billing_instruction_id) REFERENCES service_billing_instructions(id) ON DELETE CASCADE,
  FOREIGN KEY (service_placement_id) REFERENCES service_placements(id) ON DELETE CASCADE,
  FOREIGN KEY (issued_by) REFERENCES users(id),
  UNIQUE (tenant_id, invoice_number),
  UNIQUE (tenant_id, service_billing_instruction_id)
);

CREATE INDEX IF NOT EXISTS idx_service_invoices_status_due ON service_invoices(tenant_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_service_invoices_placement ON service_invoices(tenant_id, service_placement_id, status);

CREATE TABLE IF NOT EXISTS service_invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_invoice_id INTEGER NOT NULL,
  line_type TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_amount INTEGER NOT NULL,
  line_amount INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_invoice_id) REFERENCES service_invoices(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_service_invoice_lines_invoice ON service_invoice_lines(tenant_id, service_invoice_id);

CREATE TABLE IF NOT EXISTS service_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  payment_reference TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  method TEXT NOT NULL,
  status TEXT NOT NULL,
  received_on TEXT NOT NULL,
  notes TEXT,
  received_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (received_by) REFERENCES users(id),
  UNIQUE (tenant_id, payment_reference)
);

CREATE INDEX IF NOT EXISTS idx_service_payments_status_received ON service_payments(tenant_id, status, received_on);

CREATE TABLE IF NOT EXISTS service_payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_payment_id INTEGER NOT NULL,
  service_invoice_id INTEGER NOT NULL,
  allocated_amount INTEGER NOT NULL,
  allocated_at TEXT NOT NULL,
  allocated_by INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_payment_id) REFERENCES service_payments(id) ON DELETE CASCADE,
  FOREIGN KEY (service_invoice_id) REFERENCES service_invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (allocated_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_service_payment_allocations_invoice ON service_payment_allocations(tenant_id, service_invoice_id, allocated_at);
CREATE INDEX IF NOT EXISTS idx_service_payment_allocations_payment ON service_payment_allocations(tenant_id, service_payment_id);

CREATE TABLE IF NOT EXISTS service_collection_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  service_invoice_id INTEGER NOT NULL,
  action_type TEXT NOT NULL,
  status TEXT NOT NULL,
  due_date TEXT,
  notes TEXT,
  metadata_json TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (service_invoice_id) REFERENCES service_invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_service_collection_actions_invoice ON service_collection_actions(tenant_id, service_invoice_id, created_at);
CREATE INDEX IF NOT EXISTS idx_service_collection_actions_status ON service_collection_actions(tenant_id, status, due_date);

CREATE TABLE IF NOT EXISTS interviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  scheduled_start TEXT NOT NULL,
  scheduled_end TEXT NOT NULL,
  mode TEXT NOT NULL,
  location TEXT,
  timezone TEXT NOT NULL,
  outcome TEXT NOT NULL,
  meeting_link TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS interview_panelists (
  interview_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role_label TEXT NOT NULL,
  PRIMARY KEY (interview_id, user_id),
  FOREIGN KEY (interview_id) REFERENCES interviews(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS scorecards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  interview_id INTEGER NOT NULL,
  submitted_by_user_id INTEGER NOT NULL,
  criteria_json TEXT NOT NULL,
  overall INTEGER NOT NULL,
  comments TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  FOREIGN KEY (interview_id) REFERENCES interviews(id) ON DELETE CASCADE,
  FOREIGN KEY (submitted_by_user_id) REFERENCES users(id),
  UNIQUE (interview_id, submitted_by_user_id)
);

CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  type TEXT NOT NULL,
  score INTEGER NOT NULL,
  status TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  UNIQUE (provider, provider_ref)
);

CREATE TABLE IF NOT EXISTS candidate_dispositions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  interview_id INTEGER,
  outcome TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  reason_text TEXT,
  reusable INTEGER NOT NULL DEFAULT 1,
  actor_user_id INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  FOREIGN KEY (interview_id) REFERENCES interviews(id),
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_candidate_dispositions_history ON candidate_dispositions(tenant_id, candidate_id, created_at);

CREATE TABLE IF NOT EXISTS ai_agent_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  application_id INTEGER,
  candidate_id INTEGER,
  requisition_id INTEGER,
  agent_type TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  current_step TEXT NOT NULL,
  consent_status TEXT NOT NULL DEFAULT 'Pending',
  provider TEXT NOT NULL DEFAULT 'local-governed-agent',
  score INTEGER NOT NULL DEFAULT 0,
  recommendation TEXT,
  handoff_json TEXT NOT NULL DEFAULT '{}',
  compliance_json TEXT NOT NULL DEFAULT '{}',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id)
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_tenant_type_status ON ai_agent_runs(tenant_id, agent_type, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_application ON ai_agent_runs(application_id, agent_type, updated_at);

CREATE TABLE IF NOT EXISTS ai_agent_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  run_id INTEGER NOT NULL,
  direction TEXT NOT NULL,
  channel TEXT NOT NULL,
  role TEXT NOT NULL,
  message_type TEXT NOT NULL,
  content TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (run_id) REFERENCES ai_agent_runs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_messages_run_created ON ai_agent_messages(run_id, created_at);

CREATE TABLE IF NOT EXISTS ai_interview_question_bank (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  role_title TEXT NOT NULL,
  skill_theme TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  question TEXT NOT NULL,
  answer_key TEXT NOT NULL,
  rubric_json TEXT NOT NULL DEFAULT '{}',
  source_ref TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE INDEX IF NOT EXISTS idx_ai_question_bank_role_theme ON ai_interview_question_bank(tenant_id, role_title, skill_theme, active);

CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL,
  grade TEXT NOT NULL,
  base_amount INTEGER NOT NULL,
  allowances_json TEXT NOT NULL,
  benefits_json TEXT NOT NULL,
  variable_pay INTEGER NOT NULL,
  currency TEXT NOT NULL,
  variance_percent REAL NOT NULL,
  status TEXT NOT NULL,
  letter_blob_id TEXT,
  signature_request_count INTEGER NOT NULL DEFAULT 0,
  expiry_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS offer_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id INTEGER NOT NULL,
  approver_role TEXT NOT NULL,
  approver_user_id INTEGER,
  status TEXT NOT NULL,
  decision_at TEXT,
  comments TEXT,
  FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE,
  FOREIGN KEY (approver_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS preboarding_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL,
  application_id INTEGER,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL,
  attachments_json TEXT NOT NULL,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
  FOREIGN KEY (application_id) REFERENCES applications(id)
);

CREATE TABLE IF NOT EXISTS recruitment_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  task_type TEXT NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL,
  assigned_user_id INTEGER,
  due_at TEXT,
  completed_at TEXT,
  related_entity_type TEXT,
  related_entity_id INTEGER,
  reminder_config_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (assigned_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_recruitment_tasks_tenant_status_due ON recruitment_tasks(tenant_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_recruitment_tasks_assigned_due ON recruitment_tasks(tenant_id, assigned_user_id, due_at);
CREATE INDEX IF NOT EXISTS idx_recruitment_tasks_related ON recruitment_tasks(tenant_id, related_entity_type, related_entity_id);

CREATE TABLE IF NOT EXISTS planner_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  event_type TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT,
  all_day INTEGER NOT NULL DEFAULT 0,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dubai',
  assigned_user_id INTEGER,
  related_entity_type TEXT,
  related_entity_id INTEGER,
  status TEXT NOT NULL,
  location TEXT,
  meeting_url TEXT,
  source_type TEXT NOT NULL DEFAULT 'manual',
  source_id TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (assigned_user_id) REFERENCES users(id),
  UNIQUE (tenant_id, source_type, source_id)
);

CREATE INDEX IF NOT EXISTS idx_planner_events_tenant_start ON planner_events(tenant_id, start_at);
CREATE INDEX IF NOT EXISTS idx_planner_events_assigned_start ON planner_events(tenant_id, assigned_user_id, start_at);
CREATE INDEX IF NOT EXISTS idx_planner_events_related ON planner_events(tenant_id, related_entity_type, related_entity_id);

CREATE TABLE IF NOT EXISTS planner_meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  title TEXT NOT NULL,
  meeting_type TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dubai',
  organizer_user_id INTEGER,
  candidate_id INTEGER,
  requisition_id INTEGER,
  application_id INTEGER,
  location TEXT,
  meeting_url TEXT,
  agenda TEXT,
  status TEXT NOT NULL,
  provider_mode TEXT NOT NULL DEFAULT 'local',
  external_event_id TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (organizer_user_id) REFERENCES users(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (application_id) REFERENCES applications(id)
);

CREATE INDEX IF NOT EXISTS idx_planner_meetings_tenant_start ON planner_meetings(tenant_id, start_at);
CREATE INDEX IF NOT EXISTS idx_planner_meetings_candidate ON planner_meetings(tenant_id, candidate_id, start_at);
CREATE INDEX IF NOT EXISTS idx_planner_meetings_application ON planner_meetings(tenant_id, application_id, start_at);

CREATE TABLE IF NOT EXISTS planner_meeting_participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  meeting_id INTEGER NOT NULL,
  user_id INTEGER,
  candidate_id INTEGER,
  participant_name TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL,
  status TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (meeting_id) REFERENCES planner_meetings(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id)
);

CREATE INDEX IF NOT EXISTS idx_planner_participants_meeting ON planner_meeting_participants(tenant_id, meeting_id);
CREATE INDEX IF NOT EXISTS idx_planner_participants_user ON planner_meeting_participants(tenant_id, user_id);

CREATE TABLE IF NOT EXISTS planner_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  reminder_type TEXT NOT NULL,
  related_entity_type TEXT NOT NULL,
  related_entity_id INTEGER NOT NULL,
  remind_at TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_planner_reminders_due ON planner_reminders(tenant_id, status, remind_at);
CREATE INDEX IF NOT EXISTS idx_planner_reminders_related ON planner_reminders(tenant_id, related_entity_type, related_entity_id);

CREATE TABLE IF NOT EXISTS agencies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  contract_type TEXT NOT NULL,
  fee_model TEXT NOT NULL,
  sla_hours INTEGER NOT NULL,
  active INTEGER NOT NULL,
  contacts_json TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS agency_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  submitted_at TEXT NOT NULL,
  status TEXT NOT NULL,
  feedback TEXT,
  FOREIGN KEY (agency_id) REFERENCES agencies(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  UNIQUE (agency_id, requisition_id, candidate_id)
);

CREATE TABLE IF NOT EXISTS agency_requisition_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  agency_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  assigned_by_user_id INTEGER,
  assigned_at TEXT NOT NULL,
  status TEXT NOT NULL,
  notes TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (agency_id) REFERENCES agencies(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (assigned_by_user_id) REFERENCES users(id),
  UNIQUE (agency_id, requisition_id)
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  guarantee_until TEXT,
  FOREIGN KEY (agency_id) REFERENCES agencies(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id)
);

CREATE TABLE IF NOT EXISTS talent_pools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS talent_pool_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pool_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  added_at TEXT NOT NULL,
  FOREIGN KEY (pool_id) REFERENCES talent_pools(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  UNIQUE (pool_id, candidate_id)
);

CREATE TABLE IF NOT EXISTS talent_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  pool_id INTEGER,
  campaign_name TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  sent_count INTEGER NOT NULL DEFAULT 0,
  open_rate REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (pool_id) REFERENCES talent_pools(id)
);

CREATE TABLE IF NOT EXISTS feature_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  flag_name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  targeting_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE (tenant_id, flag_name)
);

CREATE TABLE IF NOT EXISTS integration_providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  provider_key TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  category TEXT NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL,
  feature_flag TEXT,
  adapter_contract TEXT NOT NULL,
  last_checked_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE (tenant_id, provider_key)
);

CREATE TABLE IF NOT EXISTS provider_call_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  provider_key TEXT NOT NULL,
  direction TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT,
  status TEXT NOT NULL,
  latency_ms INTEGER,
  correlation_id TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS candidate_feature_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  version TEXT NOT NULL,
  features_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  UNIQUE (tenant_id, candidate_id, version)
);

CREATE TABLE IF NOT EXISTS requisition_feature_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  policy_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  UNIQUE (tenant_id, requisition_id)
);

CREATE TABLE IF NOT EXISTS recommendation_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  mode TEXT NOT NULL,
  created_by_user_id INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (created_by_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS recommendation_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  score REAL NOT NULL,
  eligibility_status TEXT NOT NULL,
  explanation_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (run_id) REFERENCES recommendation_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id)
);

CREATE INDEX IF NOT EXISTS idx_recommendation_scores_run ON recommendation_scores(run_id, score);
CREATE INDEX IF NOT EXISTS idx_recommendation_scores_candidate ON recommendation_scores(candidate_id, run_id);

CREATE TABLE IF NOT EXISTS recommendation_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  application_id INTEGER,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  actor_user_id INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS model_registry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL,
  thresholds_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE (tenant_id, model_name, model_version)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  response_ref TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aggregate_type TEXT NOT NULL,
  aggregate_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  dispatch_key TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  actor_user_id INTEGER,
  before_json TEXT,
  after_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_audit_entity_time ON audit_logs(entity, entity_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_actor_time ON audit_logs(actor_user_id, created_at);

CREATE TABLE IF NOT EXISTS document_metadata (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  candidate_id INTEGER,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  category TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  storage_provider TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  checksum TEXT NOT NULL,
  uploaded_by_user_id INTEGER,
  uploaded_by_candidate_id INTEGER,
  retention_policy TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id),
  FOREIGN KEY (uploaded_by_candidate_id) REFERENCES candidates(id)
);

CREATE INDEX IF NOT EXISTS idx_document_metadata_entity ON document_metadata(tenant_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS parsed_resume_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  document_id INTEGER,
  parser_provider TEXT NOT NULL,
  parser_version TEXT NOT NULL,
  confidence REAL NOT NULL,
  review_status TEXT NOT NULL,
  parsed_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (document_id) REFERENCES document_metadata(id)
);

CREATE INDEX IF NOT EXISTS idx_parsed_resume_candidate ON parsed_resume_profiles(tenant_id, candidate_id, created_at);

CREATE TABLE IF NOT EXISTS vector_index_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  vector_provider TEXT NOT NULL,
  vector_document_id TEXT NOT NULL,
  embedding_model TEXT NOT NULL,
  source_checksum TEXT NOT NULL,
  refresh_status TEXT NOT NULL,
  refreshed_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE (tenant_id, entity_type, entity_id, vector_provider)
);

CREATE TABLE IF NOT EXISTS embedding_refresh_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  available_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE INDEX IF NOT EXISTS idx_embedding_jobs_status ON embedding_refresh_jobs(status, available_at);

CREATE TABLE IF NOT EXISTS ai_governance_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  scoring_config_version TEXT NOT NULL,
  input_feature_summary_json TEXT NOT NULL,
  output_json TEXT NOT NULL,
  protected_features_excluded_json TEXT NOT NULL,
  override_reason TEXT,
  actor_user_id INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_ai_governance_entity ON ai_governance_events(tenant_id, entity_type, entity_id, created_at);

CREATE TABLE IF NOT EXISTS ai_request_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  feature TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  provider TEXT NOT NULL DEFAULT 'unknown',
  model TEXT NOT NULL,
  request_id TEXT,
  prompt_version TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost REAL NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  error_code TEXT,
  guardrail_id TEXT,
  guardrail_version TEXT,
  guardrail_policy_version TEXT,
  guardrail_action TEXT NOT NULL DEFAULT 'not_evaluated',
  guardrail_intervened INTEGER NOT NULL DEFAULT 0,
  guardrail_reason_codes_json TEXT NOT NULL DEFAULT '[]',
  human_review_required INTEGER NOT NULL DEFAULT 0,
  human_review_status TEXT NOT NULL DEFAULT 'not_required',
  reviewed_by_user_id INTEGER,
  reviewed_at TEXT,
  retention_until TEXT,
  payload_fingerprint TEXT,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS external_profile_intake (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  receipt_id INTEGER,
  requisition_id INTEGER NOT NULL,
  posting_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  provider_application_id TEXT,
  source TEXT NOT NULL,
  candidate_name TEXT,
  candidate_email TEXT,
  candidate_phone TEXT,
  status TEXT NOT NULL DEFAULT 'Pending Review',
  payload_json TEXT NOT NULL,
  review_flags_json TEXT NOT NULL DEFAULT '[]',
  candidate_id INTEGER,
  application_id INTEGER,
  reviewed_by_user_id INTEGER,
  decision_reason TEXT,
  received_at TEXT NOT NULL,
  reviewed_at TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id),
  FOREIGN KEY (posting_id) REFERENCES job_postings(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id),
  UNIQUE (tenant_id, provider, provider_event_id)
);

CREATE INDEX IF NOT EXISTS idx_external_profile_intake_review
  ON external_profile_intake(tenant_id, status, received_at);

CREATE INDEX IF NOT EXISTS idx_ai_request_logs_tenant_feature_time ON ai_request_logs(tenant_id, feature, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_request_logs_guardrail_action ON ai_request_logs(tenant_id, guardrail_action, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_request_logs_retention ON ai_request_logs(tenant_id, retention_until);

CREATE TABLE IF NOT EXISTS ai_guardrail_policies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  guardrail_id TEXT NOT NULL,
  guardrail_version TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status TEXT NOT NULL,
  configuration_fingerprint TEXT NOT NULL,
  approved_by_user_id INTEGER,
  approved_at TEXT,
  effective_from TEXT,
  effective_to TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, provider, guardrail_id, guardrail_version, policy_version),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (approved_by_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_policies_effective ON ai_guardrail_policies(tenant_id, provider, status, effective_from);

CREATE TABLE IF NOT EXISTS ai_guardrail_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  ai_request_log_id INTEGER NOT NULL,
  decision TEXT NOT NULL,
  reviewer_user_id INTEGER NOT NULL,
  reason_code TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (ai_request_log_id) REFERENCES ai_request_logs(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewer_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_reviews_request ON ai_guardrail_reviews(tenant_id, ai_request_log_id, created_at);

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

CREATE TABLE IF NOT EXISTS ai_fairness_audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  metric_name TEXT NOT NULL,
  metric_value REAL NOT NULL,
  distribution_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS duplicate_fraud_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  candidate_id INTEGER,
  match_candidate_id INTEGER,
  risk_score INTEGER NOT NULL,
  status TEXT NOT NULL,
  reasons_json TEXT NOT NULL,
  reviewer_user_id INTEGER,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (match_candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (reviewer_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_duplicate_fraud_status ON duplicate_fraud_reviews(tenant_id, status, risk_score);

CREATE TABLE IF NOT EXISTS offer_acceptance_risks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  offer_id INTEGER NOT NULL,
  risk_level TEXT NOT NULL,
  risk_score INTEGER NOT NULL,
  reasons_json TEXT NOT NULL,
  mitigations_json TEXT NOT NULL,
  model_version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (offer_id) REFERENCES offers(id)
);

CREATE TABLE IF NOT EXISTS sla_predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  requisition_id INTEGER NOT NULL,
  risk_level TEXT NOT NULL,
  risk_score INTEGER NOT NULL,
  reasons_json TEXT NOT NULL,
  escalation_json TEXT NOT NULL,
  predicted_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id)
);

CREATE INDEX IF NOT EXISTS idx_sla_predictions_req ON sla_predictions(tenant_id, requisition_id, predicted_at);

CREATE TABLE IF NOT EXISTS graph_calendar_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  interview_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  meeting_url TEXT,
  sync_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (interview_id) REFERENCES interviews(id),
  UNIQUE (tenant_id, provider, external_event_id)
);

CREATE TABLE IF NOT EXISTS signature_envelopes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  offer_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  external_envelope_id TEXT NOT NULL,
  status TEXT NOT NULL,
  signed_document_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (offer_id) REFERENCES offers(id),
  FOREIGN KEY (signed_document_id) REFERENCES document_metadata(id),
  UNIQUE (tenant_id, provider, external_envelope_id)
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  candidate_id INTEGER,
  user_id INTEGER,
  channel TEXT NOT NULL,
  template_key TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL,
  consent_checked INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_notification_delivery_status ON notification_deliveries(tenant_id, status, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  user_id INTEGER,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'Info',
  entity_type TEXT,
  entity_id INTEGER,
  route TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(tenant_id, user_id, read_at, created_at);

CREATE TABLE IF NOT EXISTS external_job_postings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  job_posting_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  external_posting_id TEXT,
  external_url TEXT,
  locale TEXT NOT NULL,
  status TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (job_posting_id) REFERENCES job_postings(id),
  UNIQUE (tenant_id, job_posting_id, provider, locale)
);

CREATE TABLE IF NOT EXISTS provider_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  subject_type TEXT NOT NULL,
  subject_id INTEGER NOT NULL,
  result_type TEXT NOT NULL,
  status TEXT NOT NULL,
  score REAL,
  completed_at TEXT,
  normalized_json TEXT NOT NULL,
  raw_payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  UNIQUE (tenant_id, provider, provider_ref)
);

CREATE TABLE IF NOT EXISTS analytics_projection_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  projection_name TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  error_code TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS analytics_pipeline_daily (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  report_date TEXT NOT NULL,
  requisition_id INTEGER,
  source TEXT,
  stage TEXT,
  application_count INTEGER NOT NULL DEFAULT 0,
  conversion_count INTEGER NOT NULL DEFAULT 0,
  time_to_fill_days REAL,
  offer_acceptance_rate REAL,
  ai_recommendation_avg_score REAL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requisition_id) REFERENCES requisitions(id)
);

CREATE INDEX IF NOT EXISTS idx_analytics_pipeline_daily ON analytics_pipeline_daily(tenant_id, report_date, requisition_id);

CREATE TABLE IF NOT EXISTS management_report_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  cadence TEXT NOT NULL,
  format TEXT NOT NULL,
  recipients_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active',
  next_run_at TEXT NOT NULL,
  last_run_at TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_management_report_schedules_due ON management_report_schedules(tenant_id, status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_interviews_application_schedule ON interviews(application_id, scheduled_start, outcome);
CREATE INDEX IF NOT EXISTS idx_requisitions_tenant_status_updated ON requisitions(tenant_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_tenant_user_created ON notifications(tenant_id, user_id, created_at DESC, id DESC);
