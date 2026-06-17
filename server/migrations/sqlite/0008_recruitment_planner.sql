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
