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
