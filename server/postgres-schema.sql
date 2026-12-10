-- PostgreSQL / Amazon RDS baseline generated from server/schema.sql.
-- PostgreSQL is the application runtime database. Do not put seed/demo data in this file.
-- Refresh with: npm run schema:postgres

CREATE TABLE IF NOT EXISTS tenants (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  retention_months INTEGER NOT NULL DEFAULT 24,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_approval_policies (
  tenant_id BIGINT PRIMARY KEY,
  policy_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  default_currency TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS departments (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  cost_center TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS locations (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  timezone TEXT NOT NULL,
  supports_arabic INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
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
  UNIQUE (tenant_id, external_subject)
);

CREATE TABLE IF NOT EXISTS roles (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id BIGINT NOT NULL,
  role_id BIGINT NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS tenant_users (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  company_id BIGINT,
  country_scope TEXT NOT NULL DEFAULT '["UAE","Saudi Arabia","Qatar"]',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS candidate_identities (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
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
  UNIQUE (provider, subject),
  UNIQUE (tenant_id, email_normalized)
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  actor_type TEXT NOT NULL,
  user_id BIGINT,
  candidate_id BIGINT,
  session_token_hash TEXT NOT NULL UNIQUE,
  device_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  user_agent_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_family TEXT NOT NULL,
  status TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  rotated_at TEXT,
  revoked_at TEXT,
  replaced_by_hash TEXT
);

CREATE TABLE IF NOT EXISTS token_revocations (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  actor_type TEXT NOT NULL,
  user_id BIGINT,
  candidate_id BIGINT,
  token_family TEXT,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_events (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  actor_type TEXT NOT NULL,
  user_id BIGINT,
  candidate_id BIGINT,
  session_id BIGINT,
  event_type TEXT NOT NULL,
  auth_result TEXT NOT NULL,
  provider TEXT NOT NULL,
  route TEXT NOT NULL,
  ip_hash TEXT,
  device_hash TEXT,
  correlation_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS positions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  company_id BIGINT NOT NULL,
  department_id BIGINT NOT NULL,
  location_id BIGINT NOT NULL,
  title TEXT NOT NULL,
  grade TEXT NOT NULL,
  band TEXT NOT NULL,
  reports_to_user_id BIGINT,
  budget_min INTEGER NOT NULL,
  budget_max INTEGER NOT NULL,
  currency TEXT NOT NULL,
  headcount INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requisitions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  position_id BIGINT NOT NULL,
  hiring_manager_id BIGINT NOT NULL,
  recruiter_id BIGINT NOT NULL,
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
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requisition_jd_versions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  title TEXT NOT NULL,
  required_skills_json TEXT NOT NULL,
  nice_to_have_json TEXT NOT NULL,
  jd_summary TEXT NOT NULL,
  provider_mode TEXT NOT NULL,
  optimizer_result_json TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_clients (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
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
  UNIQUE (tenant_id, client_code)
);

CREATE TABLE IF NOT EXISTS client_portal_users (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_client_id BIGINT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Member',
  password_hash TEXT,
  password_salt TEXT,
  password_iterations INTEGER NOT NULL DEFAULT 210000,
  password_updated_at TEXT,
  credential_status TEXT NOT NULL DEFAULT 'invited',
  status TEXT NOT NULL DEFAULT 'active',
  invited_by_user_id BIGINT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, email)
);

CREATE TABLE IF NOT EXISTS service_contracts (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_client_id BIGINT NOT NULL,
  contract_code TEXT NOT NULL,
  fee_model TEXT NOT NULL,
  fee_percentage DOUBLE PRECISION NOT NULL DEFAULT 0,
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
  UNIQUE (tenant_id, contract_code)
);

CREATE TABLE IF NOT EXISTS service_requirements (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_client_id BIGINT NOT NULL,
  service_contract_id BIGINT,
  requisition_id BIGINT,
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
  UNIQUE (tenant_id, requirement_code)
);

CREATE TABLE IF NOT EXISTS client_portal_tokens (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_client_id BIGINT NOT NULL,
  client_portal_user_id BIGINT,
  purpose TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (token_hash)
);

CREATE TABLE IF NOT EXISTS service_recruiter_assignments (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_requirement_id BIGINT NOT NULL,
  requisition_id BIGINT,
  assignment_code TEXT,
  primary_recruiter_id BIGINT NOT NULL,
  sourcer_id BIGINT,
  secondary_recruiter_id BIGINT,
  priority TEXT NOT NULL,
  target_closure_date TEXT,
  status TEXT NOT NULL,
  workload_snapshot_json TEXT NOT NULL,
  recommendation_json TEXT NOT NULL,
  assigned_by INTEGER,
  assigned_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_requirement_events (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_requirement_id BIGINT NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  event_type TEXT NOT NULL,
  reason TEXT,
  actor_user_id BIGINT,
  correlation_id TEXT,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requisition_approvals (
  id BIGSERIAL PRIMARY KEY,
  requisition_id BIGINT NOT NULL,
  step_order INTEGER NOT NULL,
  approver_role TEXT NOT NULL,
  approver_user_id BIGINT,
  status TEXT NOT NULL,
  decision_at TEXT,
  comments TEXT
);

CREATE TABLE IF NOT EXISTS job_postings (
  id BIGSERIAL PRIMARY KEY,
  requisition_id BIGINT NOT NULL,
  channel TEXT NOT NULL,
  locale TEXT NOT NULL,
  url TEXT,
  status TEXT NOT NULL,
  source_tag TEXT NOT NULL,
  posted_at TEXT,
  content_json TEXT NOT NULL DEFAULT '{}',
  provider_state_json TEXT NOT NULL DEFAULT '{}',
  expires_at TEXT,
  UNIQUE (requisition_id, channel, locale)
);

CREATE TABLE IF NOT EXISTS candidates (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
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
  UNIQUE (tenant_id, email_normalized)
);

ALTER TABLE candidates ADD COLUMN IF NOT EXISTS directory_archived_at TEXT;

CREATE TABLE IF NOT EXISTS candidate_consents (
  id BIGSERIAL PRIMARY KEY,
  candidate_id BIGINT NOT NULL,
  consent_type TEXT NOT NULL,
  version TEXT NOT NULL,
  status TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS candidate_documents (
  id BIGSERIAL PRIMARY KEY,
  candidate_id BIGINT NOT NULL,
  category TEXT NOT NULL,
  blob_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS applications (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  stage TEXT NOT NULL,
  score INTEGER NOT NULL,
  status TEXT NOT NULL,
  knockout_flags_json TEXT NOT NULL,
  matched_skills_json TEXT NOT NULL,
  missing_skills_json TEXT NOT NULL,
  source TEXT NOT NULL,
  referred_by_user_id BIGINT,
  submitted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (candidate_id, requisition_id)
);

CREATE TABLE IF NOT EXISTS application_events (
  id BIGSERIAL PRIMARY KEY,
  application_id BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT,
  actor_user_id BIGINT,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_client_submissions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_requirement_id BIGINT NOT NULL,
  service_client_id BIGINT NOT NULL,
  submission_code TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  recruiter_comments TEXT,
  masking_policy_json TEXT NOT NULL,
  submitted_by INTEGER,
  submitted_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, submission_code)
);

CREATE TABLE IF NOT EXISTS service_submission_candidates (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_client_submission_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  suitability_score INTEGER NOT NULL,
  status TEXT NOT NULL,
  profile_snapshot_json TEXT NOT NULL,
  recruiter_comments TEXT,
  submitted_at TEXT NOT NULL,
  decision_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (service_client_submission_id, application_id)
);

CREATE TABLE IF NOT EXISTS service_client_decisions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_client_submission_id BIGINT NOT NULL,
  service_submission_candidate_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  decision TEXT NOT NULL,
  reason TEXT,
  comments TEXT,
  decided_by INTEGER,
  decided_at TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_placements (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_requirement_id BIGINT NOT NULL,
  service_client_id BIGINT NOT NULL,
  service_contract_id BIGINT,
  requisition_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  offer_id BIGINT,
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
  UNIQUE (tenant_id, placement_code),
  UNIQUE (tenant_id, application_id)
);

CREATE TABLE IF NOT EXISTS service_fee_calculations (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_placement_id BIGINT NOT NULL,
  service_contract_id BIGINT,
  fee_model TEXT NOT NULL,
  fee_percentage DOUBLE PRECISION NOT NULL DEFAULT 0,
  billable_amount INTEGER NOT NULL,
  fee_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  calculation_json TEXT NOT NULL,
  calculated_by INTEGER,
  calculated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, service_placement_id)
);

CREATE TABLE IF NOT EXISTS service_billing_instructions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_placement_id BIGINT NOT NULL,
  service_fee_calculation_id BIGINT NOT NULL,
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
  UNIQUE (tenant_id, instruction_code),
  UNIQUE (tenant_id, service_placement_id)
);

CREATE TABLE IF NOT EXISTS service_invoices (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_billing_instruction_id BIGINT NOT NULL,
  service_placement_id BIGINT NOT NULL,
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
  UNIQUE (tenant_id, invoice_number),
  UNIQUE (tenant_id, service_billing_instruction_id)
);

CREATE TABLE IF NOT EXISTS service_invoice_lines (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_invoice_id BIGINT NOT NULL,
  line_type TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_amount INTEGER NOT NULL,
  line_amount INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_payments (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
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
  UNIQUE (tenant_id, payment_reference)
);

CREATE TABLE IF NOT EXISTS service_payment_allocations (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_payment_id BIGINT NOT NULL,
  service_invoice_id BIGINT NOT NULL,
  allocated_amount INTEGER NOT NULL,
  allocated_at TEXT NOT NULL,
  allocated_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_collection_actions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  service_invoice_id BIGINT NOT NULL,
  action_type TEXT NOT NULL,
  status TEXT NOT NULL,
  due_date TEXT,
  notes TEXT,
  metadata_json TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interviews (
  id BIGSERIAL PRIMARY KEY,
  application_id BIGINT NOT NULL,
  type TEXT NOT NULL,
  scheduled_start TEXT NOT NULL,
  scheduled_end TEXT NOT NULL,
  mode TEXT NOT NULL,
  location TEXT,
  timezone TEXT NOT NULL,
  outcome TEXT NOT NULL,
  meeting_link TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interview_panelists (
  interview_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  role_label TEXT NOT NULL,
  PRIMARY KEY (interview_id, user_id)
);

CREATE TABLE IF NOT EXISTS scorecards (
  id BIGSERIAL PRIMARY KEY,
  interview_id BIGINT NOT NULL,
  submitted_by_user_id BIGINT NOT NULL,
  criteria_json TEXT NOT NULL,
  overall INTEGER NOT NULL,
  comments TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  UNIQUE (interview_id, submitted_by_user_id)
);

CREATE TABLE IF NOT EXISTS assessments (
  id BIGSERIAL PRIMARY KEY,
  application_id BIGINT NOT NULL,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  type TEXT NOT NULL,
  score INTEGER NOT NULL,
  status TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE (provider, provider_ref)
);

CREATE TABLE IF NOT EXISTS candidate_dispositions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  interview_id BIGINT,
  outcome TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  reason_text TEXT,
  reusable INTEGER NOT NULL DEFAULT 1,
  actor_user_id BIGINT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_agent_runs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  application_id BIGINT,
  candidate_id BIGINT,
  requisition_id BIGINT,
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
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS ai_agent_messages (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  run_id BIGINT NOT NULL,
  direction TEXT NOT NULL,
  channel TEXT NOT NULL,
  role TEXT NOT NULL,
  message_type TEXT NOT NULL,
  content TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_interview_question_bank (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  role_title TEXT NOT NULL,
  skill_theme TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  question TEXT NOT NULL,
  answer_key TEXT NOT NULL,
  rubric_json TEXT NOT NULL DEFAULT '{}',
  source_ref TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS offers (
  id BIGSERIAL PRIMARY KEY,
  application_id BIGINT NOT NULL,
  grade TEXT NOT NULL,
  base_amount INTEGER NOT NULL,
  allowances_json TEXT NOT NULL,
  benefits_json TEXT NOT NULL,
  variable_pay INTEGER NOT NULL,
  currency TEXT NOT NULL,
  variance_percent DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL,
  letter_blob_id TEXT,
  signature_request_count INTEGER NOT NULL DEFAULT 0,
  expiry_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS offer_approvals (
  id BIGSERIAL PRIMARY KEY,
  offer_id BIGINT NOT NULL,
  approver_role TEXT NOT NULL,
  approver_user_id BIGINT,
  status TEXT NOT NULL,
  decision_at TEXT,
  comments TEXT
);

CREATE TABLE IF NOT EXISTS preboarding_tasks (
  id BIGSERIAL PRIMARY KEY,
  candidate_id BIGINT NOT NULL,
  application_id BIGINT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL,
  attachments_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recruitment_tasks (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  task_type TEXT NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL,
  assigned_user_id BIGINT,
  due_at TEXT,
  completed_at TEXT,
  related_entity_type TEXT,
  related_entity_id BIGINT,
  reminder_config_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS planner_events (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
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
  assigned_user_id BIGINT,
  related_entity_type TEXT,
  related_entity_id BIGINT,
  status TEXT NOT NULL,
  location TEXT,
  meeting_url TEXT,
  source_type TEXT NOT NULL DEFAULT 'manual',
  source_id TEXT NOT NULL,
  UNIQUE (tenant_id, source_type, source_id)
);

CREATE TABLE IF NOT EXISTS planner_meetings (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  title TEXT NOT NULL,
  meeting_type TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dubai',
  organizer_user_id BIGINT,
  candidate_id BIGINT,
  requisition_id BIGINT,
  application_id BIGINT,
  location TEXT,
  meeting_url TEXT,
  agenda TEXT,
  status TEXT NOT NULL,
  provider_mode TEXT NOT NULL DEFAULT 'local',
  external_event_id TEXT
);

CREATE TABLE IF NOT EXISTS planner_meeting_participants (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  meeting_id BIGINT NOT NULL,
  user_id BIGINT,
  candidate_id BIGINT,
  participant_name TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS planner_reminders (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  reminder_type TEXT NOT NULL,
  related_entity_type TEXT NOT NULL,
  related_entity_id BIGINT NOT NULL,
  remind_at TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS agencies (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  contract_type TEXT NOT NULL,
  fee_model TEXT NOT NULL,
  sla_hours INTEGER NOT NULL,
  active INTEGER NOT NULL,
  contacts_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agency_submissions (
  id BIGSERIAL PRIMARY KEY,
  agency_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  submitted_at TEXT NOT NULL,
  status TEXT NOT NULL,
  feedback TEXT,
  UNIQUE (agency_id, requisition_id, candidate_id)
);

CREATE TABLE IF NOT EXISTS agency_requisition_assignments (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  agency_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  assigned_by_user_id BIGINT,
  assigned_at TEXT NOT NULL,
  status TEXT NOT NULL,
  notes TEXT,
  UNIQUE (agency_id, requisition_id)
);

CREATE TABLE IF NOT EXISTS invoices (
  id BIGSERIAL PRIMARY KEY,
  agency_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  guarantee_until TEXT
);

CREATE TABLE IF NOT EXISTS talent_pools (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS talent_pool_members (
  id BIGSERIAL PRIMARY KEY,
  pool_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  status TEXT NOT NULL,
  added_at TEXT NOT NULL,
  UNIQUE (pool_id, candidate_id)
);

CREATE TABLE IF NOT EXISTS talent_campaigns (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  pool_id BIGINT,
  campaign_name TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  sent_count INTEGER NOT NULL DEFAULT 0,
  open_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feature_flags (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  flag_name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  targeting_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, flag_name)
);

CREATE TABLE IF NOT EXISTS integration_providers (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  provider_key TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  category TEXT NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL,
  feature_flag TEXT,
  adapter_contract TEXT NOT NULL,
  last_checked_at TEXT,
  UNIQUE (tenant_id, provider_key)
);

CREATE TABLE IF NOT EXISTS provider_call_logs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  provider_key TEXT NOT NULL,
  direction TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT,
  status TEXT NOT NULL,
  latency_ms INTEGER,
  correlation_id TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS candidate_feature_snapshots (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  version TEXT NOT NULL,
  features_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, candidate_id, version)
);

CREATE TABLE IF NOT EXISTS requisition_feature_profiles (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  policy_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, requisition_id)
);

CREATE TABLE IF NOT EXISTS recommendation_runs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  mode TEXT NOT NULL,
  created_by_user_id BIGINT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recommendation_scores (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  score DOUBLE PRECISION NOT NULL,
  eligibility_status TEXT NOT NULL,
  explanation_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recommendation_feedback (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  application_id BIGINT,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  actor_user_id BIGINT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_registry (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL,
  thresholds_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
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
  id BIGSERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id BIGSERIAL PRIMARY KEY,
  aggregate_type TEXT NOT NULL,
  aggregate_id BIGINT NOT NULL,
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
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  entity TEXT NOT NULL,
  entity_id BIGINT NOT NULL,
  action TEXT NOT NULL,
  actor_user_id BIGINT,
  before_json TEXT,
  after_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_metadata (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT,
  entity_type TEXT NOT NULL,
  entity_id BIGINT,
  category TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  storage_provider TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  checksum TEXT NOT NULL,
  uploaded_by_user_id BIGINT,
  uploaded_by_candidate_id BIGINT,
  retention_policy TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parsed_resume_profiles (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  document_id BIGINT,
  parser_provider TEXT NOT NULL,
  parser_version TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  review_status TEXT NOT NULL,
  parsed_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vector_index_documents (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id BIGINT NOT NULL,
  vector_provider TEXT NOT NULL,
  vector_document_id TEXT NOT NULL,
  embedding_model TEXT NOT NULL,
  source_checksum TEXT NOT NULL,
  refresh_status TEXT NOT NULL,
  refreshed_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, entity_type, entity_id, vector_provider)
);

CREATE TABLE IF NOT EXISTS embedding_refresh_jobs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id BIGINT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  available_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_governance_events (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id BIGINT NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  scoring_config_version TEXT NOT NULL,
  input_feature_summary_json TEXT NOT NULL,
  output_json TEXT NOT NULL,
  protected_features_excluded_json TEXT NOT NULL,
  override_reason TEXT,
  actor_user_id BIGINT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_request_logs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  feature TEXT NOT NULL,
  entity_type TEXT,
  entity_id BIGINT,
  provider TEXT NOT NULL DEFAULT 'unknown',
  model TEXT NOT NULL,
  request_id TEXT,
  prompt_version TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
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
  reviewed_by_user_id BIGINT,
  reviewed_at TEXT,
  retention_until TEXT,
  payload_fingerprint TEXT,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS external_profile_intake (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  receipt_id BIGINT,
  requisition_id BIGINT NOT NULL,
  posting_id BIGINT NOT NULL,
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
  candidate_id BIGINT,
  application_id BIGINT,
  reviewed_by_user_id BIGINT,
  decision_reason TEXT,
  received_at TEXT NOT NULL,
  reviewed_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, provider, provider_event_id)
);

CREATE TABLE IF NOT EXISTS ai_guardrail_policies (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  provider TEXT NOT NULL,
  guardrail_id TEXT NOT NULL,
  guardrail_version TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status TEXT NOT NULL,
  configuration_fingerprint TEXT NOT NULL,
  approved_by_user_id BIGINT,
  approved_at TEXT,
  effective_from TEXT,
  effective_to TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, provider, guardrail_id, guardrail_version, policy_version)
);

CREATE TABLE IF NOT EXISTS ai_guardrail_reviews (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  ai_request_log_id BIGINT NOT NULL,
  decision TEXT NOT NULL,
  reviewer_user_id BIGINT NOT NULL,
  reason_code TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interview_priority_runs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT,
  provider_mode TEXT NOT NULL,
  formula_version TEXT NOT NULL,
  weight_config_json TEXT NOT NULL,
  status TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS interview_priority_scores (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  run_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  candidate_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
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
  generated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interview_priority_overrides (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  score_id BIGINT NOT NULL,
  application_id BIGINT NOT NULL,
  original_category TEXT NOT NULL,
  override_category TEXT NOT NULL,
  reason TEXT NOT NULL,
  overridden_by INTEGER,
  overridden_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_fairness_audits (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  metric_name TEXT NOT NULL,
  metric_value DOUBLE PRECISION NOT NULL,
  distribution_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS duplicate_fraud_reviews (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT,
  match_candidate_id BIGINT,
  risk_score INTEGER NOT NULL,
  status TEXT NOT NULL,
  reasons_json TEXT NOT NULL,
  reviewer_user_id BIGINT,
  resolved_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS offer_acceptance_risks (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  offer_id BIGINT NOT NULL,
  risk_level TEXT NOT NULL,
  risk_score INTEGER NOT NULL,
  reasons_json TEXT NOT NULL,
  mitigations_json TEXT NOT NULL,
  model_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sla_predictions (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  requisition_id BIGINT NOT NULL,
  risk_level TEXT NOT NULL,
  risk_score INTEGER NOT NULL,
  reasons_json TEXT NOT NULL,
  escalation_json TEXT NOT NULL,
  predicted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS graph_calendar_events (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  interview_id BIGINT NOT NULL,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  meeting_url TEXT,
  sync_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, provider, external_event_id)
);

CREATE TABLE IF NOT EXISTS signature_envelopes (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  offer_id BIGINT NOT NULL,
  provider TEXT NOT NULL,
  external_envelope_id TEXT NOT NULL,
  status TEXT NOT NULL,
  signed_document_id BIGINT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, provider, external_envelope_id)
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  candidate_id BIGINT,
  user_id BIGINT,
  channel TEXT NOT NULL,
  template_key TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL,
  consent_checked INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'Info',
  entity_type TEXT,
  entity_id BIGINT,
  route TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS external_job_postings (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  job_posting_id BIGINT NOT NULL,
  provider TEXT NOT NULL,
  external_posting_id TEXT,
  external_url TEXT,
  locale TEXT NOT NULL,
  status TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, job_posting_id, provider, locale)
);

CREATE TABLE IF NOT EXISTS provider_results (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  subject_type TEXT NOT NULL,
  subject_id BIGINT NOT NULL,
  result_type TEXT NOT NULL,
  status TEXT NOT NULL,
  score DOUBLE PRECISION,
  completed_at TEXT,
  normalized_json TEXT NOT NULL,
  raw_payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, provider, provider_ref)
);

CREATE TABLE IF NOT EXISTS analytics_projection_runs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  projection_name TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  error_code TEXT
);

CREATE TABLE IF NOT EXISTS analytics_pipeline_daily (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  report_date TEXT NOT NULL,
  requisition_id BIGINT,
  source TEXT,
  stage TEXT,
  application_count INTEGER NOT NULL DEFAULT 0,
  conversion_count INTEGER NOT NULL DEFAULT 0,
  time_to_fill_days DOUBLE PRECISION,
  offer_acceptance_rate DOUBLE PRECISION,
  ai_recommendation_avg_score DOUBLE PRECISION,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS management_report_schedules (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  cadence TEXT NOT NULL,
  format TEXT NOT NULL,
  recipients_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active',
  next_run_at TEXT NOT NULL,
  last_run_at TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Additive Amazon RDS/Aurora PostgreSQL and Neon migration.
ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'unknown';

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_id TEXT;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_version TEXT;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_policy_version TEXT;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_action TEXT NOT NULL DEFAULT 'not_evaluated';

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_intervened BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS guardrail_reason_codes_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS human_review_required BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS human_review_status TEXT NOT NULL DEFAULT 'not_required';

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS reviewed_by_user_id BIGINT;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ;

ALTER TABLE ai_request_logs ADD COLUMN IF NOT EXISTS payload_fingerprint TEXT;

CREATE INDEX IF NOT EXISTS idx_ai_request_logs_guardrail_action ON ai_request_logs(tenant_id, guardrail_action, created_at);

CREATE INDEX IF NOT EXISTS idx_ai_request_logs_retention ON ai_request_logs(tenant_id, retention_until);

CREATE TABLE IF NOT EXISTS ai_guardrail_policies (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  provider TEXT NOT NULL,
  guardrail_id TEXT NOT NULL,
  guardrail_version TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'retired')),
  configuration_fingerprint TEXT NOT NULL,
  approved_by_user_id BIGINT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  effective_from TIMESTAMPTZ,
  effective_to TIMESTAMPTZ,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, provider, guardrail_id, guardrail_version, policy_version)
);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_policies_effective ON ai_guardrail_policies(tenant_id, provider, status, effective_from);

CREATE TABLE IF NOT EXISTS ai_guardrail_reviews (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  ai_request_log_id BIGINT NOT NULL REFERENCES ai_request_logs(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected', 'overridden', 'escalated')),
  reviewer_user_id BIGINT NOT NULL REFERENCES users(id),
  reason_code TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_reviews_request ON ai_guardrail_reviews(tenant_id, ai_request_log_id, created_at);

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

CREATE INDEX IF NOT EXISTS idx_candidates_tenant_activity ON candidates(tenant_id, last_activity_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_candidates_tenant_email ON candidates(tenant_id, email_normalized);

CREATE INDEX IF NOT EXISTS idx_applications_tenant_candidate_status ON applications(tenant_id, candidate_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_applications_tenant_requisition_stage ON applications(tenant_id, requisition_id, stage, status);

CREATE INDEX IF NOT EXISTS idx_interviews_application_schedule ON interviews(application_id, scheduled_start, outcome);

CREATE INDEX IF NOT EXISTS idx_requisitions_tenant_status_updated ON requisitions(tenant_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_tenant_user_created ON notifications(tenant_id, user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS client_portal_tokens (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  service_client_id BIGINT NOT NULL REFERENCES service_clients(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_client_portal_tokens_lookup ON client_portal_tokens(tenant_id, purpose, token_hash, expires_at);

CREATE TABLE IF NOT EXISTS client_portal_users (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  service_client_id BIGINT NOT NULL REFERENCES service_clients(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Member',
  password_hash TEXT,
  password_salt TEXT,
  password_iterations INTEGER NOT NULL DEFAULT 210000,
  password_updated_at TEXT,
  credential_status TEXT NOT NULL DEFAULT 'invited',
  status TEXT NOT NULL DEFAULT 'active',
  invited_by_user_id BIGINT REFERENCES client_portal_users(id),
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, email)
);

CREATE INDEX IF NOT EXISTS idx_client_portal_users_client_status
  ON client_portal_users(tenant_id, service_client_id, status);

ALTER TABLE client_portal_tokens
  ADD COLUMN IF NOT EXISTS client_portal_user_id BIGINT REFERENCES client_portal_users(id) ON DELETE CASCADE;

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

CREATE TABLE IF NOT EXISTS security_rate_limits (
  rate_key TEXT PRIMARY KEY,
  route_class TEXT NOT NULL,
  request_count INTEGER NOT NULL,
  window_started_at TEXT NOT NULL,
  reset_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_security_rate_limits_reset_at ON security_rate_limits(reset_at);

CREATE INDEX IF NOT EXISTS idx_sessions_actor_status ON user_sessions(actor_type, user_id, candidate_id, status);

CREATE INDEX IF NOT EXISTS idx_refresh_family ON refresh_tokens(token_family, status);

CREATE INDEX IF NOT EXISTS idx_auth_events_time ON auth_events(event_type, created_at);

CREATE INDEX IF NOT EXISTS idx_auth_events_actor ON auth_events(actor_type, user_id, candidate_id, created_at);

CREATE INDEX IF NOT EXISTS idx_requisitions_status_target ON requisitions(status, target_start_date);

CREATE INDEX IF NOT EXISTS idx_requisitions_hm_status ON requisitions(hiring_manager_id, status);

CREATE INDEX IF NOT EXISTS idx_requisition_jd_versions_req_time ON requisition_jd_versions(tenant_id, requisition_id, created_at);

CREATE INDEX IF NOT EXISTS idx_service_clients_tenant_status ON service_clients(tenant_id, status, name);

CREATE INDEX IF NOT EXISTS idx_client_portal_users_client_status ON client_portal_users(tenant_id, service_client_id, status);

CREATE INDEX IF NOT EXISTS idx_service_contracts_client_status ON service_contracts(tenant_id, service_client_id, status);

CREATE INDEX IF NOT EXISTS idx_service_requirements_tenant_status ON service_requirements(tenant_id, status, priority, target_start_date);

CREATE INDEX IF NOT EXISTS idx_service_requirements_client_status ON service_requirements(tenant_id, service_client_id, status);

CREATE INDEX IF NOT EXISTS idx_client_portal_tokens_lookup ON client_portal_tokens(tenant_id, purpose, token_hash, expires_at);

CREATE INDEX IF NOT EXISTS idx_service_assignments_tenant_status ON service_recruiter_assignments(tenant_id, status, priority, target_closure_date);

CREATE INDEX IF NOT EXISTS idx_service_assignments_recruiter ON service_recruiter_assignments(tenant_id, primary_recruiter_id, status);

CREATE INDEX IF NOT EXISTS idx_service_assignments_requirement ON service_recruiter_assignments(tenant_id, service_requirement_id, status);

CREATE INDEX IF NOT EXISTS idx_service_requirement_events_req_time ON service_requirement_events(tenant_id, service_requirement_id, created_at);

CREATE INDEX IF NOT EXISTS idx_service_requirement_events_type_time ON service_requirement_events(tenant_id, event_type, created_at);

CREATE INDEX IF NOT EXISTS idx_candidates_phone ON candidates(tenant_id, phone_normalized);

CREATE INDEX IF NOT EXISTS idx_candidates_name_dob ON candidates(tenant_id, full_name, date_of_birth);

CREATE INDEX IF NOT EXISTS idx_applications_stage_score ON applications(stage, status, score);

CREATE INDEX IF NOT EXISTS idx_candidates_tenant_activity ON candidates(tenant_id, last_activity_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_candidates_tenant_email ON candidates(tenant_id, email_normalized);

CREATE INDEX IF NOT EXISTS idx_applications_tenant_candidate_status ON applications(tenant_id, candidate_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_applications_tenant_requisition_stage ON applications(tenant_id, requisition_id, stage, status);

CREATE INDEX IF NOT EXISTS idx_service_client_submissions_tenant_status ON service_client_submissions(tenant_id, status, submitted_at);

CREATE INDEX IF NOT EXISTS idx_service_client_submissions_requirement ON service_client_submissions(tenant_id, service_requirement_id, status);

CREATE INDEX IF NOT EXISTS idx_service_submission_candidates_status ON service_submission_candidates(tenant_id, status, updated_at);

CREATE INDEX IF NOT EXISTS idx_service_submission_candidates_application ON service_submission_candidates(tenant_id, application_id);

CREATE INDEX IF NOT EXISTS idx_service_client_decisions_submission ON service_client_decisions(tenant_id, service_client_submission_id, decided_at);

CREATE INDEX IF NOT EXISTS idx_service_client_decisions_application ON service_client_decisions(tenant_id, application_id, decided_at);

CREATE INDEX IF NOT EXISTS idx_service_client_decisions_decision ON service_client_decisions(tenant_id, decision, decided_at);

CREATE INDEX IF NOT EXISTS idx_service_placements_status ON service_placements(tenant_id, status, joined_on);

CREATE INDEX IF NOT EXISTS idx_service_placements_requirement ON service_placements(tenant_id, service_requirement_id, status);

CREATE INDEX IF NOT EXISTS idx_service_fee_calculations_status ON service_fee_calculations(tenant_id, status, calculated_at);

CREATE INDEX IF NOT EXISTS idx_service_billing_instructions_status ON service_billing_instructions(tenant_id, status, approved_at);

CREATE INDEX IF NOT EXISTS idx_service_invoices_status_due ON service_invoices(tenant_id, status, due_date);

CREATE INDEX IF NOT EXISTS idx_service_invoices_placement ON service_invoices(tenant_id, service_placement_id, status);

CREATE INDEX IF NOT EXISTS idx_service_invoice_lines_invoice ON service_invoice_lines(tenant_id, service_invoice_id);

CREATE INDEX IF NOT EXISTS idx_service_payments_status_received ON service_payments(tenant_id, status, received_on);

CREATE INDEX IF NOT EXISTS idx_service_payment_allocations_invoice ON service_payment_allocations(tenant_id, service_invoice_id, allocated_at);

CREATE INDEX IF NOT EXISTS idx_service_payment_allocations_payment ON service_payment_allocations(tenant_id, service_payment_id);

CREATE INDEX IF NOT EXISTS idx_service_collection_actions_invoice ON service_collection_actions(tenant_id, service_invoice_id, created_at);

CREATE INDEX IF NOT EXISTS idx_service_collection_actions_status ON service_collection_actions(tenant_id, status, due_date);

CREATE INDEX IF NOT EXISTS idx_candidate_dispositions_history ON candidate_dispositions(tenant_id, candidate_id, created_at);

CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_tenant_type_status ON ai_agent_runs(tenant_id, agent_type, status, updated_at);

CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_application ON ai_agent_runs(application_id, agent_type, updated_at);

CREATE INDEX IF NOT EXISTS idx_ai_agent_messages_run_created ON ai_agent_messages(run_id, created_at);

CREATE INDEX IF NOT EXISTS idx_ai_question_bank_role_theme ON ai_interview_question_bank(tenant_id, role_title, skill_theme, active);

CREATE INDEX IF NOT EXISTS idx_recruitment_tasks_tenant_status_due ON recruitment_tasks(tenant_id, status, due_at);

CREATE INDEX IF NOT EXISTS idx_recruitment_tasks_assigned_due ON recruitment_tasks(tenant_id, assigned_user_id, due_at);

CREATE INDEX IF NOT EXISTS idx_recruitment_tasks_related ON recruitment_tasks(tenant_id, related_entity_type, related_entity_id);

CREATE INDEX IF NOT EXISTS idx_planner_events_tenant_start ON planner_events(tenant_id, start_at);

CREATE INDEX IF NOT EXISTS idx_planner_events_assigned_start ON planner_events(tenant_id, assigned_user_id, start_at);

CREATE INDEX IF NOT EXISTS idx_planner_events_related ON planner_events(tenant_id, related_entity_type, related_entity_id);

CREATE INDEX IF NOT EXISTS idx_planner_meetings_tenant_start ON planner_meetings(tenant_id, start_at);

CREATE INDEX IF NOT EXISTS idx_planner_meetings_candidate ON planner_meetings(tenant_id, candidate_id, start_at);

CREATE INDEX IF NOT EXISTS idx_planner_meetings_application ON planner_meetings(tenant_id, application_id, start_at);

CREATE INDEX IF NOT EXISTS idx_planner_participants_meeting ON planner_meeting_participants(tenant_id, meeting_id);

CREATE INDEX IF NOT EXISTS idx_planner_participants_user ON planner_meeting_participants(tenant_id, user_id);

CREATE INDEX IF NOT EXISTS idx_planner_reminders_due ON planner_reminders(tenant_id, status, remind_at);

CREATE INDEX IF NOT EXISTS idx_planner_reminders_related ON planner_reminders(tenant_id, related_entity_type, related_entity_id);

CREATE INDEX IF NOT EXISTS idx_recommendation_scores_run ON recommendation_scores(run_id, score);

CREATE INDEX IF NOT EXISTS idx_recommendation_scores_candidate ON recommendation_scores(candidate_id, run_id);

CREATE INDEX IF NOT EXISTS idx_audit_entity_time ON audit_logs(entity, entity_id, created_at);

CREATE INDEX IF NOT EXISTS idx_audit_actor_time ON audit_logs(actor_user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_document_metadata_entity ON document_metadata(tenant_id, entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_parsed_resume_candidate ON parsed_resume_profiles(tenant_id, candidate_id, created_at);

CREATE INDEX IF NOT EXISTS idx_embedding_jobs_status ON embedding_refresh_jobs(status, available_at);

CREATE INDEX IF NOT EXISTS idx_ai_governance_entity ON ai_governance_events(tenant_id, entity_type, entity_id, created_at);

CREATE INDEX IF NOT EXISTS idx_external_profile_intake_review
  ON external_profile_intake(tenant_id, status, received_at);

CREATE INDEX IF NOT EXISTS idx_ai_request_logs_tenant_feature_time ON ai_request_logs(tenant_id, feature, created_at);

CREATE INDEX IF NOT EXISTS idx_ai_request_logs_guardrail_action ON ai_request_logs(tenant_id, guardrail_action, created_at);

CREATE INDEX IF NOT EXISTS idx_ai_request_logs_retention ON ai_request_logs(tenant_id, retention_until);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_policies_effective ON ai_guardrail_policies(tenant_id, provider, status, effective_from);

CREATE INDEX IF NOT EXISTS idx_ai_guardrail_reviews_request ON ai_guardrail_reviews(tenant_id, ai_request_log_id, created_at);

CREATE INDEX IF NOT EXISTS idx_interview_priority_runs_tenant_time ON interview_priority_runs(tenant_id, created_at);

CREATE INDEX IF NOT EXISTS idx_interview_priority_scores_tenant_app ON interview_priority_scores(tenant_id, application_id, generated_at);

CREATE INDEX IF NOT EXISTS idx_interview_priority_scores_tenant_score ON interview_priority_scores(tenant_id, priority_score, priority_category);

CREATE INDEX IF NOT EXISTS idx_interview_priority_overrides_tenant_app ON interview_priority_overrides(tenant_id, application_id, overridden_at);

CREATE INDEX IF NOT EXISTS idx_duplicate_fraud_status ON duplicate_fraud_reviews(tenant_id, status, risk_score);

CREATE INDEX IF NOT EXISTS idx_sla_predictions_req ON sla_predictions(tenant_id, requisition_id, predicted_at);

CREATE INDEX IF NOT EXISTS idx_notification_delivery_status ON notification_deliveries(tenant_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(tenant_id, user_id, read_at, created_at);

CREATE INDEX IF NOT EXISTS idx_analytics_pipeline_daily ON analytics_pipeline_daily(tenant_id, report_date, requisition_id);

CREATE INDEX IF NOT EXISTS idx_management_report_schedules_due ON management_report_schedules(tenant_id, status, next_run_at);

CREATE INDEX IF NOT EXISTS idx_interviews_application_schedule ON interviews(application_id, scheduled_start, outcome);

CREATE INDEX IF NOT EXISTS idx_requisitions_tenant_status_updated ON requisitions(tenant_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_tenant_user_created ON notifications(tenant_id, user_id, created_at DESC, id DESC);


DO $$
BEGIN
  ALTER TABLE service_approval_policies ADD CONSTRAINT fk_service_approval_policies_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE companies ADD CONSTRAINT fk_companies_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE departments ADD CONSTRAINT fk_departments_company_id_companies
    FOREIGN KEY (company_id) REFERENCES companies(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE locations ADD CONSTRAINT fk_locations_company_id_companies
    FOREIGN KEY (company_id) REFERENCES companies(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE users ADD CONSTRAINT fk_users_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE user_roles ADD CONSTRAINT fk_user_roles_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE user_roles ADD CONSTRAINT fk_user_roles_role_id_roles
    FOREIGN KEY (role_id) REFERENCES roles(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE tenant_users ADD CONSTRAINT fk_tenant_users_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE tenant_users ADD CONSTRAINT fk_tenant_users_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE tenant_users ADD CONSTRAINT fk_tenant_users_company_id_companies
    FOREIGN KEY (company_id) REFERENCES companies(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_identities ADD CONSTRAINT fk_candidate_identities_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_identities ADD CONSTRAINT fk_candidate_identities_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE user_sessions ADD CONSTRAINT fk_user_sessions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE user_sessions ADD CONSTRAINT fk_user_sessions_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE user_sessions ADD CONSTRAINT fk_user_sessions_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE refresh_tokens ADD CONSTRAINT fk_refresh_tokens_session_id_user_sessions
    FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE token_revocations ADD CONSTRAINT fk_token_revocations_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE token_revocations ADD CONSTRAINT fk_token_revocations_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE token_revocations ADD CONSTRAINT fk_token_revocations_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE auth_events ADD CONSTRAINT fk_auth_events_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE auth_events ADD CONSTRAINT fk_auth_events_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE auth_events ADD CONSTRAINT fk_auth_events_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE auth_events ADD CONSTRAINT fk_auth_events_session_id_user_sessions
    FOREIGN KEY (session_id) REFERENCES user_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE positions ADD CONSTRAINT fk_positions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE positions ADD CONSTRAINT fk_positions_company_id_companies
    FOREIGN KEY (company_id) REFERENCES companies(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE positions ADD CONSTRAINT fk_positions_department_id_departments
    FOREIGN KEY (department_id) REFERENCES departments(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE positions ADD CONSTRAINT fk_positions_location_id_locations
    FOREIGN KEY (location_id) REFERENCES locations(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE positions ADD CONSTRAINT fk_positions_reports_to_user_id_users
    FOREIGN KEY (reports_to_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisitions ADD CONSTRAINT fk_requisitions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisitions ADD CONSTRAINT fk_requisitions_position_id_positions
    FOREIGN KEY (position_id) REFERENCES positions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisitions ADD CONSTRAINT fk_requisitions_hiring_manager_id_users
    FOREIGN KEY (hiring_manager_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisitions ADD CONSTRAINT fk_requisitions_recruiter_id_users
    FOREIGN KEY (recruiter_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisition_jd_versions ADD CONSTRAINT fk_requisition_jd_versions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisition_jd_versions ADD CONSTRAINT fk_requisition_jd_versions_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisition_jd_versions ADD CONSTRAINT fk_requisition_jd_versions_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_clients ADD CONSTRAINT fk_service_clients_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_clients ADD CONSTRAINT fk_service_clients_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE client_portal_users ADD CONSTRAINT fk_client_portal_users_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE client_portal_users ADD CONSTRAINT fk_client_portal_users_service_client_id_service_clients
    FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE client_portal_users ADD CONSTRAINT fk_client_portal_users_invited_by_user_id_client_portal_user
    FOREIGN KEY (invited_by_user_id) REFERENCES client_portal_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_contracts ADD CONSTRAINT fk_service_contracts_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_contracts ADD CONSTRAINT fk_service_contracts_service_client_id_service_clients
    FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_contracts ADD CONSTRAINT fk_service_contracts_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_requirements ADD CONSTRAINT fk_service_requirements_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_requirements ADD CONSTRAINT fk_service_requirements_service_client_id_service_clients
    FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_requirements ADD CONSTRAINT fk_service_requirements_service_contract_id_service_contract
    FOREIGN KEY (service_contract_id) REFERENCES service_contracts(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_requirements ADD CONSTRAINT fk_service_requirements_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_requirements ADD CONSTRAINT fk_service_requirements_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE client_portal_tokens ADD CONSTRAINT fk_client_portal_tokens_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE client_portal_tokens ADD CONSTRAINT fk_client_portal_tokens_service_client_id_service_clients
    FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE client_portal_tokens ADD CONSTRAINT fk_client_portal_tokens_client_portal_user_id_client_portal
    FOREIGN KEY (client_portal_user_id) REFERENCES client_portal_users(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_recruiter_assignments ADD CONSTRAINT fk_service_recruiter_assignments_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_recruiter_assignments ADD CONSTRAINT fk_service_recruiter_assignments_service_requirement_id_serv
    FOREIGN KEY (service_requirement_id) REFERENCES service_requirements(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_recruiter_assignments ADD CONSTRAINT fk_service_recruiter_assignments_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_recruiter_assignments ADD CONSTRAINT fk_service_recruiter_assignments_primary_recruiter_id_users
    FOREIGN KEY (primary_recruiter_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_recruiter_assignments ADD CONSTRAINT fk_service_recruiter_assignments_sourcer_id_users
    FOREIGN KEY (sourcer_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_recruiter_assignments ADD CONSTRAINT fk_service_recruiter_assignments_secondary_recruiter_id_user
    FOREIGN KEY (secondary_recruiter_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_recruiter_assignments ADD CONSTRAINT fk_service_recruiter_assignments_assigned_by_users
    FOREIGN KEY (assigned_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_requirement_events ADD CONSTRAINT fk_service_requirement_events_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_requirement_events ADD CONSTRAINT fk_service_requirement_events_service_requirement_id_service
    FOREIGN KEY (service_requirement_id) REFERENCES service_requirements(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_requirement_events ADD CONSTRAINT fk_service_requirement_events_actor_user_id_users
    FOREIGN KEY (actor_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisition_approvals ADD CONSTRAINT fk_requisition_approvals_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisition_approvals ADD CONSTRAINT fk_requisition_approvals_approver_user_id_users
    FOREIGN KEY (approver_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE job_postings ADD CONSTRAINT fk_job_postings_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidates ADD CONSTRAINT fk_candidates_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_consents ADD CONSTRAINT fk_candidate_consents_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_documents ADD CONSTRAINT fk_candidate_documents_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE applications ADD CONSTRAINT fk_applications_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE applications ADD CONSTRAINT fk_applications_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE applications ADD CONSTRAINT fk_applications_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE applications ADD CONSTRAINT fk_applications_referred_by_user_id_users
    FOREIGN KEY (referred_by_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE application_events ADD CONSTRAINT fk_application_events_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE application_events ADD CONSTRAINT fk_application_events_actor_user_id_users
    FOREIGN KEY (actor_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_submissions ADD CONSTRAINT fk_service_client_submissions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_submissions ADD CONSTRAINT fk_service_client_submissions_service_requirement_id_service
    FOREIGN KEY (service_requirement_id) REFERENCES service_requirements(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_submissions ADD CONSTRAINT fk_service_client_submissions_service_client_id_service_clie
    FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_submissions ADD CONSTRAINT fk_service_client_submissions_submitted_by_users
    FOREIGN KEY (submitted_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_submission_candidates ADD CONSTRAINT fk_service_submission_candidates_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_submission_candidates ADD CONSTRAINT fk_service_submission_candidates_service_client_submission_i
    FOREIGN KEY (service_client_submission_id) REFERENCES service_client_submissions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_submission_candidates ADD CONSTRAINT fk_service_submission_candidates_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_submission_candidates ADD CONSTRAINT fk_service_submission_candidates_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_decisions ADD CONSTRAINT fk_service_client_decisions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_decisions ADD CONSTRAINT fk_service_client_decisions_service_client_submission_id_ser
    FOREIGN KEY (service_client_submission_id) REFERENCES service_client_submissions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_decisions ADD CONSTRAINT fk_service_client_decisions_service_submission_candidate_id
    FOREIGN KEY (service_submission_candidate_id) REFERENCES service_submission_candidates(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_decisions ADD CONSTRAINT fk_service_client_decisions_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_decisions ADD CONSTRAINT fk_service_client_decisions_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_client_decisions ADD CONSTRAINT fk_service_client_decisions_decided_by_users
    FOREIGN KEY (decided_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_service_requirement_id_service_require
    FOREIGN KEY (service_requirement_id) REFERENCES service_requirements(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_service_client_id_service_clients
    FOREIGN KEY (service_client_id) REFERENCES service_clients(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_service_contract_id_service_contracts
    FOREIGN KEY (service_contract_id) REFERENCES service_contracts(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_offer_id_offers
    FOREIGN KEY (offer_id) REFERENCES offers(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_placements ADD CONSTRAINT fk_service_placements_confirmed_by_users
    FOREIGN KEY (confirmed_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_fee_calculations ADD CONSTRAINT fk_service_fee_calculations_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_fee_calculations ADD CONSTRAINT fk_service_fee_calculations_service_placement_id_service_pla
    FOREIGN KEY (service_placement_id) REFERENCES service_placements(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_fee_calculations ADD CONSTRAINT fk_service_fee_calculations_service_contract_id_service_cont
    FOREIGN KEY (service_contract_id) REFERENCES service_contracts(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_fee_calculations ADD CONSTRAINT fk_service_fee_calculations_calculated_by_users
    FOREIGN KEY (calculated_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_billing_instructions ADD CONSTRAINT fk_service_billing_instructions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_billing_instructions ADD CONSTRAINT fk_service_billing_instructions_service_placement_id_service
    FOREIGN KEY (service_placement_id) REFERENCES service_placements(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_billing_instructions ADD CONSTRAINT fk_service_billing_instructions_service_fee_calculation_id_s
    FOREIGN KEY (service_fee_calculation_id) REFERENCES service_fee_calculations(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_billing_instructions ADD CONSTRAINT fk_service_billing_instructions_approved_by_users
    FOREIGN KEY (approved_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_invoices ADD CONSTRAINT fk_service_invoices_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_invoices ADD CONSTRAINT fk_service_invoices_service_billing_instruction_id_service_b
    FOREIGN KEY (service_billing_instruction_id) REFERENCES service_billing_instructions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_invoices ADD CONSTRAINT fk_service_invoices_service_placement_id_service_placements
    FOREIGN KEY (service_placement_id) REFERENCES service_placements(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_invoices ADD CONSTRAINT fk_service_invoices_issued_by_users
    FOREIGN KEY (issued_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_invoice_lines ADD CONSTRAINT fk_service_invoice_lines_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_invoice_lines ADD CONSTRAINT fk_service_invoice_lines_service_invoice_id_service_invoices
    FOREIGN KEY (service_invoice_id) REFERENCES service_invoices(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_payments ADD CONSTRAINT fk_service_payments_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_payments ADD CONSTRAINT fk_service_payments_received_by_users
    FOREIGN KEY (received_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_payment_allocations ADD CONSTRAINT fk_service_payment_allocations_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_payment_allocations ADD CONSTRAINT fk_service_payment_allocations_service_payment_id_service_pa
    FOREIGN KEY (service_payment_id) REFERENCES service_payments(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_payment_allocations ADD CONSTRAINT fk_service_payment_allocations_service_invoice_id_service_in
    FOREIGN KEY (service_invoice_id) REFERENCES service_invoices(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_payment_allocations ADD CONSTRAINT fk_service_payment_allocations_allocated_by_users
    FOREIGN KEY (allocated_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_collection_actions ADD CONSTRAINT fk_service_collection_actions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_collection_actions ADD CONSTRAINT fk_service_collection_actions_service_invoice_id_service_inv
    FOREIGN KEY (service_invoice_id) REFERENCES service_invoices(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE service_collection_actions ADD CONSTRAINT fk_service_collection_actions_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interviews ADD CONSTRAINT fk_interviews_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_panelists ADD CONSTRAINT fk_interview_panelists_interview_id_interviews
    FOREIGN KEY (interview_id) REFERENCES interviews(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_panelists ADD CONSTRAINT fk_interview_panelists_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE scorecards ADD CONSTRAINT fk_scorecards_interview_id_interviews
    FOREIGN KEY (interview_id) REFERENCES interviews(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE scorecards ADD CONSTRAINT fk_scorecards_submitted_by_user_id_users
    FOREIGN KEY (submitted_by_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE assessments ADD CONSTRAINT fk_assessments_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_dispositions ADD CONSTRAINT fk_candidate_dispositions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_dispositions ADD CONSTRAINT fk_candidate_dispositions_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_dispositions ADD CONSTRAINT fk_candidate_dispositions_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_dispositions ADD CONSTRAINT fk_candidate_dispositions_interview_id_interviews
    FOREIGN KEY (interview_id) REFERENCES interviews(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_dispositions ADD CONSTRAINT fk_candidate_dispositions_actor_user_id_users
    FOREIGN KEY (actor_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_agent_runs ADD CONSTRAINT fk_ai_agent_runs_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_agent_runs ADD CONSTRAINT fk_ai_agent_runs_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_agent_runs ADD CONSTRAINT fk_ai_agent_runs_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_agent_runs ADD CONSTRAINT fk_ai_agent_runs_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_agent_messages ADD CONSTRAINT fk_ai_agent_messages_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_agent_messages ADD CONSTRAINT fk_ai_agent_messages_run_id_ai_agent_runs
    FOREIGN KEY (run_id) REFERENCES ai_agent_runs(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_interview_question_bank ADD CONSTRAINT fk_ai_interview_question_bank_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE offers ADD CONSTRAINT fk_offers_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE offer_approvals ADD CONSTRAINT fk_offer_approvals_offer_id_offers
    FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE offer_approvals ADD CONSTRAINT fk_offer_approvals_approver_user_id_users
    FOREIGN KEY (approver_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE preboarding_tasks ADD CONSTRAINT fk_preboarding_tasks_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE preboarding_tasks ADD CONSTRAINT fk_preboarding_tasks_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recruitment_tasks ADD CONSTRAINT fk_recruitment_tasks_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recruitment_tasks ADD CONSTRAINT fk_recruitment_tasks_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recruitment_tasks ADD CONSTRAINT fk_recruitment_tasks_assigned_user_id_users
    FOREIGN KEY (assigned_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_events ADD CONSTRAINT fk_planner_events_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_events ADD CONSTRAINT fk_planner_events_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_events ADD CONSTRAINT fk_planner_events_assigned_user_id_users
    FOREIGN KEY (assigned_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meetings ADD CONSTRAINT fk_planner_meetings_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meetings ADD CONSTRAINT fk_planner_meetings_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meetings ADD CONSTRAINT fk_planner_meetings_organizer_user_id_users
    FOREIGN KEY (organizer_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meetings ADD CONSTRAINT fk_planner_meetings_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meetings ADD CONSTRAINT fk_planner_meetings_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meetings ADD CONSTRAINT fk_planner_meetings_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meeting_participants ADD CONSTRAINT fk_planner_meeting_participants_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meeting_participants ADD CONSTRAINT fk_planner_meeting_participants_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meeting_participants ADD CONSTRAINT fk_planner_meeting_participants_meeting_id_planner_meetings
    FOREIGN KEY (meeting_id) REFERENCES planner_meetings(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meeting_participants ADD CONSTRAINT fk_planner_meeting_participants_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_meeting_participants ADD CONSTRAINT fk_planner_meeting_participants_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_reminders ADD CONSTRAINT fk_planner_reminders_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE planner_reminders ADD CONSTRAINT fk_planner_reminders_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE agencies ADD CONSTRAINT fk_agencies_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE agency_submissions ADD CONSTRAINT fk_agency_submissions_agency_id_agencies
    FOREIGN KEY (agency_id) REFERENCES agencies(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE agency_submissions ADD CONSTRAINT fk_agency_submissions_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE agency_submissions ADD CONSTRAINT fk_agency_submissions_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE agency_requisition_assignments ADD CONSTRAINT fk_agency_requisition_assignments_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE agency_requisition_assignments ADD CONSTRAINT fk_agency_requisition_assignments_agency_id_agencies
    FOREIGN KEY (agency_id) REFERENCES agencies(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE agency_requisition_assignments ADD CONSTRAINT fk_agency_requisition_assignments_requisition_id_requisition
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE agency_requisition_assignments ADD CONSTRAINT fk_agency_requisition_assignments_assigned_by_user_id_users
    FOREIGN KEY (assigned_by_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE invoices ADD CONSTRAINT fk_invoices_agency_id_agencies
    FOREIGN KEY (agency_id) REFERENCES agencies(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE invoices ADD CONSTRAINT fk_invoices_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE invoices ADD CONSTRAINT fk_invoices_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE talent_pools ADD CONSTRAINT fk_talent_pools_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE talent_pool_members ADD CONSTRAINT fk_talent_pool_members_pool_id_talent_pools
    FOREIGN KEY (pool_id) REFERENCES talent_pools(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE talent_pool_members ADD CONSTRAINT fk_talent_pool_members_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE talent_campaigns ADD CONSTRAINT fk_talent_campaigns_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE talent_campaigns ADD CONSTRAINT fk_talent_campaigns_pool_id_talent_pools
    FOREIGN KEY (pool_id) REFERENCES talent_pools(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE feature_flags ADD CONSTRAINT fk_feature_flags_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE integration_providers ADD CONSTRAINT fk_integration_providers_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE provider_call_logs ADD CONSTRAINT fk_provider_call_logs_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_feature_snapshots ADD CONSTRAINT fk_candidate_feature_snapshots_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE candidate_feature_snapshots ADD CONSTRAINT fk_candidate_feature_snapshots_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisition_feature_profiles ADD CONSTRAINT fk_requisition_feature_profiles_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE requisition_feature_profiles ADD CONSTRAINT fk_requisition_feature_profiles_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_runs ADD CONSTRAINT fk_recommendation_runs_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_runs ADD CONSTRAINT fk_recommendation_runs_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_runs ADD CONSTRAINT fk_recommendation_runs_created_by_user_id_users
    FOREIGN KEY (created_by_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_scores ADD CONSTRAINT fk_recommendation_scores_run_id_recommendation_runs
    FOREIGN KEY (run_id) REFERENCES recommendation_runs(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_scores ADD CONSTRAINT fk_recommendation_scores_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_scores ADD CONSTRAINT fk_recommendation_scores_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_feedback ADD CONSTRAINT fk_recommendation_feedback_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_feedback ADD CONSTRAINT fk_recommendation_feedback_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_feedback ADD CONSTRAINT fk_recommendation_feedback_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_feedback ADD CONSTRAINT fk_recommendation_feedback_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE recommendation_feedback ADD CONSTRAINT fk_recommendation_feedback_actor_user_id_users
    FOREIGN KEY (actor_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE model_registry ADD CONSTRAINT fk_model_registry_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE audit_logs ADD CONSTRAINT fk_audit_logs_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE audit_logs ADD CONSTRAINT fk_audit_logs_actor_user_id_users
    FOREIGN KEY (actor_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE document_metadata ADD CONSTRAINT fk_document_metadata_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE document_metadata ADD CONSTRAINT fk_document_metadata_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE document_metadata ADD CONSTRAINT fk_document_metadata_uploaded_by_user_id_users
    FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE document_metadata ADD CONSTRAINT fk_document_metadata_uploaded_by_candidate_id_candidates
    FOREIGN KEY (uploaded_by_candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE parsed_resume_profiles ADD CONSTRAINT fk_parsed_resume_profiles_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE parsed_resume_profiles ADD CONSTRAINT fk_parsed_resume_profiles_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE parsed_resume_profiles ADD CONSTRAINT fk_parsed_resume_profiles_document_id_document_metadata
    FOREIGN KEY (document_id) REFERENCES document_metadata(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE vector_index_documents ADD CONSTRAINT fk_vector_index_documents_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE embedding_refresh_jobs ADD CONSTRAINT fk_embedding_refresh_jobs_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_governance_events ADD CONSTRAINT fk_ai_governance_events_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_governance_events ADD CONSTRAINT fk_ai_governance_events_actor_user_id_users
    FOREIGN KEY (actor_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_request_logs ADD CONSTRAINT fk_ai_request_logs_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_request_logs ADD CONSTRAINT fk_ai_request_logs_reviewed_by_user_id_users
    FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE external_profile_intake ADD CONSTRAINT fk_external_profile_intake_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE external_profile_intake ADD CONSTRAINT fk_external_profile_intake_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE external_profile_intake ADD CONSTRAINT fk_external_profile_intake_posting_id_job_postings
    FOREIGN KEY (posting_id) REFERENCES job_postings(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE external_profile_intake ADD CONSTRAINT fk_external_profile_intake_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE external_profile_intake ADD CONSTRAINT fk_external_profile_intake_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE external_profile_intake ADD CONSTRAINT fk_external_profile_intake_reviewed_by_user_id_users
    FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_guardrail_policies ADD CONSTRAINT fk_ai_guardrail_policies_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_guardrail_policies ADD CONSTRAINT fk_ai_guardrail_policies_approved_by_user_id_users
    FOREIGN KEY (approved_by_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_guardrail_reviews ADD CONSTRAINT fk_ai_guardrail_reviews_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_guardrail_reviews ADD CONSTRAINT fk_ai_guardrail_reviews_ai_request_log_id_ai_request_logs
    FOREIGN KEY (ai_request_log_id) REFERENCES ai_request_logs(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_guardrail_reviews ADD CONSTRAINT fk_ai_guardrail_reviews_reviewer_user_id_users
    FOREIGN KEY (reviewer_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_runs ADD CONSTRAINT fk_interview_priority_runs_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_runs ADD CONSTRAINT fk_interview_priority_runs_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_runs ADD CONSTRAINT fk_interview_priority_runs_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_scores ADD CONSTRAINT fk_interview_priority_scores_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_scores ADD CONSTRAINT fk_interview_priority_scores_run_id_interview_priority_runs
    FOREIGN KEY (run_id) REFERENCES interview_priority_runs(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_scores ADD CONSTRAINT fk_interview_priority_scores_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_scores ADD CONSTRAINT fk_interview_priority_scores_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_scores ADD CONSTRAINT fk_interview_priority_scores_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_overrides ADD CONSTRAINT fk_interview_priority_overrides_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_overrides ADD CONSTRAINT fk_interview_priority_overrides_score_id_interview_priority
    FOREIGN KEY (score_id) REFERENCES interview_priority_scores(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_overrides ADD CONSTRAINT fk_interview_priority_overrides_application_id_applications
    FOREIGN KEY (application_id) REFERENCES applications(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE interview_priority_overrides ADD CONSTRAINT fk_interview_priority_overrides_overridden_by_users
    FOREIGN KEY (overridden_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE ai_fairness_audits ADD CONSTRAINT fk_ai_fairness_audits_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE duplicate_fraud_reviews ADD CONSTRAINT fk_duplicate_fraud_reviews_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE duplicate_fraud_reviews ADD CONSTRAINT fk_duplicate_fraud_reviews_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE duplicate_fraud_reviews ADD CONSTRAINT fk_duplicate_fraud_reviews_match_candidate_id_candidates
    FOREIGN KEY (match_candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE duplicate_fraud_reviews ADD CONSTRAINT fk_duplicate_fraud_reviews_reviewer_user_id_users
    FOREIGN KEY (reviewer_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE offer_acceptance_risks ADD CONSTRAINT fk_offer_acceptance_risks_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE offer_acceptance_risks ADD CONSTRAINT fk_offer_acceptance_risks_offer_id_offers
    FOREIGN KEY (offer_id) REFERENCES offers(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE sla_predictions ADD CONSTRAINT fk_sla_predictions_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE sla_predictions ADD CONSTRAINT fk_sla_predictions_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE graph_calendar_events ADD CONSTRAINT fk_graph_calendar_events_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE graph_calendar_events ADD CONSTRAINT fk_graph_calendar_events_interview_id_interviews
    FOREIGN KEY (interview_id) REFERENCES interviews(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE signature_envelopes ADD CONSTRAINT fk_signature_envelopes_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE signature_envelopes ADD CONSTRAINT fk_signature_envelopes_offer_id_offers
    FOREIGN KEY (offer_id) REFERENCES offers(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE signature_envelopes ADD CONSTRAINT fk_signature_envelopes_signed_document_id_document_metadata
    FOREIGN KEY (signed_document_id) REFERENCES document_metadata(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE notification_deliveries ADD CONSTRAINT fk_notification_deliveries_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE notification_deliveries ADD CONSTRAINT fk_notification_deliveries_candidate_id_candidates
    FOREIGN KEY (candidate_id) REFERENCES candidates(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE notification_deliveries ADD CONSTRAINT fk_notification_deliveries_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE notifications ADD CONSTRAINT fk_notifications_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE notifications ADD CONSTRAINT fk_notifications_user_id_users
    FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE external_job_postings ADD CONSTRAINT fk_external_job_postings_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE external_job_postings ADD CONSTRAINT fk_external_job_postings_job_posting_id_job_postings
    FOREIGN KEY (job_posting_id) REFERENCES job_postings(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE provider_results ADD CONSTRAINT fk_provider_results_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE analytics_projection_runs ADD CONSTRAINT fk_analytics_projection_runs_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE analytics_pipeline_daily ADD CONSTRAINT fk_analytics_pipeline_daily_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE analytics_pipeline_daily ADD CONSTRAINT fk_analytics_pipeline_daily_requisition_id_requisitions
    FOREIGN KEY (requisition_id) REFERENCES requisitions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE management_report_schedules ADD CONSTRAINT fk_management_report_schedules_tenant_id_tenants
    FOREIGN KEY (tenant_id) REFERENCES tenants(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


DO $$
BEGIN
  ALTER TABLE management_report_schedules ADD CONSTRAINT fk_management_report_schedules_created_by_users
    FOREIGN KEY (created_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;