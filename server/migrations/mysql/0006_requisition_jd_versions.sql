CREATE TABLE IF NOT EXISTS requisition_jd_versions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tenant_id INT NOT NULL,
  requisition_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  required_skills_json JSON NOT NULL,
  nice_to_have_json JSON NOT NULL,
  jd_summary TEXT NOT NULL,
  provider_mode VARCHAR(80) NOT NULL,
  optimizer_result_json JSON NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL,
  KEY idx_requisition_jd_versions_req_time (tenant_id, requisition_id, created_at)
);
