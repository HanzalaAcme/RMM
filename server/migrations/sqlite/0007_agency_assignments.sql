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
