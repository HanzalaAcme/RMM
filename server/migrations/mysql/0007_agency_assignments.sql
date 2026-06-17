CREATE TABLE IF NOT EXISTS agency_requisition_assignments (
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
