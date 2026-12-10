import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { ensureAuthSeed, ensureDemoAgencies, ensureDemoPlanner, ensureRoleCatalog, seedDatabase } from "./seed.js";
import { createPostgresSyncDatabase } from "./postgres-sync.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "..", ".env.local"), override: false, quiet: true });
dotenv.config({ path: path.resolve(__dirname, "..", ".env"), override: false, quiet: true });

let db;
let activeDatabaseDescription = "PostgreSQL (not connected)";

export function databaseDescription() {
  return activeDatabaseDescription;
}

export function getDb() {
  if (db) return db;
  const dbDriver = (process.env.RMM_DB_DRIVER || process.env.RMM_DATABASE_PROVIDER || "postgres").toLowerCase();
  if (!["postgres", "postgresql", "neon"].includes(dbDriver)) {
    throw new Error(
      `Unsupported RMM_DB_DRIVER "${dbDriver}". ACME RMM now requires PostgreSQL; set RMM_DB_DRIVER=postgres and DATABASE_URL.`
    );
  }
  const connectionString = process.env.RMM_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Set DATABASE_URL or RMM_DATABASE_URL. ACME RMM requires PostgreSQL.");
  }
  const isTestRuntime = process.env.NODE_ENV === "test";
  const testIdentity = process.env.RMM_TEST_SCHEMA || process.env.RMM_DB_PATH || `${process.pid}`;
  const testSchema = isTestRuntime
    ? `rmm_test_${crypto.createHash("sha256").update(testIdentity).digest("hex").slice(0, 16)}`
    : undefined;
  db = createPostgresSyncDatabase({
    connectionString,
    ssl: process.env.PGSSL === "false" ? false : true,
    schema: testSchema,
    resetSchema: isTestRuntime && process.env.RMM_TEST_RESET !== "false",
  });
  activeDatabaseDescription = `PostgreSQL (${process.env.RDS_DATABASE || process.env.POSTGRES_DATABASE || process.env.NEON_DATABASE || "DATABASE_URL"}${testSchema ? `, schema=${testSchema}` : ""})`;
  if (isTestRuntime && process.env.RMM_TEST_RESET !== "false") {
    db.rawExec(readFileSync(path.join(__dirname, "postgres-schema.sql"), "utf8"));
  }
  const runtimeMigrationsEnabled = process.env.RMM_RUNTIME_MIGRATIONS !== "false";
  if (runtimeMigrationsEnabled && !(isTestRuntime && process.env.RMM_TEST_RESET === "false")) {
    ensureRuntimeMigrations(db);
  }
  ensureRoleCatalog(db);
  if (isTestRuntime && process.env.RMM_SEED_DEMO === "true") {
    const tenantCount = db.prepare("SELECT COUNT(*) AS count FROM tenants").get().count;
    if (tenantCount === 0) seedDatabase(db);
    ensureDemoAgencies(db);
    ensureAuthSeed(db);
    ensureDemoPlanner(db);
  }
  return db;
}

function ensureRuntimeMigrations(dbRef) {
  if (dbRef.dialect === "postgres") {
    dbRef.exec(`
      CREATE TABLE IF NOT EXISTS service_approval_policies (
        tenant_id BIGINT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
        policy_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    dbRef.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT");
    dbRef.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title TEXT");
    dbRef.exec("ALTER TABLE candidates ADD COLUMN IF NOT EXISTS directory_archived_at TEXT");
    dbRef.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_salt TEXT");
    dbRef.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_iterations INTEGER NOT NULL DEFAULT 210000");
    dbRef.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_updated_at TEXT");
    dbRef.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS credential_status TEXT NOT NULL DEFAULT 'unset'");
    dbRef.exec("ALTER TABLE service_clients ADD COLUMN IF NOT EXISTS portal_password_hash TEXT");
    dbRef.exec("ALTER TABLE service_clients ADD COLUMN IF NOT EXISTS portal_password_salt TEXT");
    dbRef.exec("ALTER TABLE service_clients ADD COLUMN IF NOT EXISTS portal_password_iterations INTEGER NOT NULL DEFAULT 210000");
    dbRef.exec("ALTER TABLE service_clients ADD COLUMN IF NOT EXISTS portal_password_updated_at TEXT");
    dbRef.exec("ALTER TABLE service_clients ADD COLUMN IF NOT EXISTS portal_credential_status TEXT NOT NULL DEFAULT 'unset'");

    dbRef.exec("ALTER TABLE offers ADD COLUMN IF NOT EXISTS signature_request_count INTEGER NOT NULL DEFAULT 0");
    dbRef.exec("UPDATE offers SET signature_request_count = 1 WHERE status = 'Signature Requested' AND signature_request_count = 0");

    dbRef.exec("ALTER TABLE service_clients ADD COLUMN IF NOT EXISTS client_type TEXT NOT NULL DEFAULT 'Corporate Client'");
    dbRef.exec("ALTER TABLE service_recruiter_assignments ADD COLUMN IF NOT EXISTS assignment_code TEXT");
    dbRef.exec("ALTER TABLE job_postings ADD COLUMN IF NOT EXISTS content_json TEXT NOT NULL DEFAULT '{}'");
    dbRef.exec("ALTER TABLE job_postings ADD COLUMN IF NOT EXISTS provider_state_json TEXT NOT NULL DEFAULT '{}'");
    dbRef.exec("ALTER TABLE job_postings ADD COLUMN IF NOT EXISTS expires_at TEXT");
    dbRef.exec(`
      CREATE TABLE IF NOT EXISTS ai_agent_runs (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER NOT NULL REFERENCES tenants(id),
        application_id INTEGER REFERENCES applications(id) ON DELETE CASCADE,
        candidate_id INTEGER REFERENCES candidates(id),
        requisition_id INTEGER REFERENCES requisitions(id),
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
      )
    `);
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_tenant_type_status ON ai_agent_runs(tenant_id, agent_type, status, updated_at)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_application ON ai_agent_runs(application_id, agent_type, updated_at)");
    dbRef.exec(`
      CREATE TABLE IF NOT EXISTS ai_agent_messages (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER NOT NULL REFERENCES tenants(id),
        run_id INTEGER NOT NULL REFERENCES ai_agent_runs(id) ON DELETE CASCADE,
        direction TEXT NOT NULL,
        channel TEXT NOT NULL,
        role TEXT NOT NULL,
        message_type TEXT NOT NULL,
        content TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      )
    `);
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_ai_agent_messages_run_created ON ai_agent_messages(run_id, created_at)");
    dbRef.exec(`
      CREATE TABLE IF NOT EXISTS external_profile_intake (
        id BIGSERIAL PRIMARY KEY,
        tenant_id BIGINT NOT NULL REFERENCES tenants(id),
        receipt_id BIGINT,
        requisition_id BIGINT NOT NULL REFERENCES requisitions(id),
        posting_id BIGINT NOT NULL REFERENCES job_postings(id),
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
        candidate_id BIGINT REFERENCES candidates(id),
        application_id BIGINT REFERENCES applications(id),
        reviewed_by_user_id BIGINT REFERENCES users(id),
        decision_reason TEXT,
        received_at TEXT NOT NULL,
        reviewed_at TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE (tenant_id, provider, provider_event_id)
      )
    `);
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_external_profile_intake_review ON external_profile_intake(tenant_id, status, received_at DESC)");
    dbRef.exec(`
      CREATE TABLE IF NOT EXISTS ai_interview_question_bank (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER NOT NULL REFERENCES tenants(id),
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
      )
    `);
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_ai_question_bank_role_theme ON ai_interview_question_bank(tenant_id, role_title, skill_theme, active)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_candidates_tenant_activity ON candidates(tenant_id, last_activity_at DESC, id DESC)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_candidates_tenant_email ON candidates(tenant_id, email_normalized)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_applications_tenant_candidate_status ON applications(tenant_id, candidate_id, status, updated_at DESC)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_applications_tenant_requisition_stage ON applications(tenant_id, requisition_id, stage, status)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_interviews_application_schedule ON interviews(application_id, scheduled_start, outcome)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_requisitions_tenant_status_updated ON requisitions(tenant_id, status, updated_at DESC)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at DESC, id DESC)");
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_notifications_tenant_user_created ON notifications(tenant_id, user_id, created_at DESC, id DESC)");
    dbRef.exec(`CREATE TABLE IF NOT EXISTS client_portal_tokens (
      id BIGSERIAL PRIMARY KEY,
      tenant_id BIGINT NOT NULL REFERENCES tenants(id),
      service_client_id BIGINT NOT NULL REFERENCES service_clients(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_client_portal_tokens_lookup ON client_portal_tokens(tenant_id, purpose, token_hash, expires_at)");
    dbRef.exec(`CREATE TABLE IF NOT EXISTS client_portal_users (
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
    )`);
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_client_portal_users_client_status ON client_portal_users(tenant_id, service_client_id, status)");
    dbRef.exec("ALTER TABLE client_portal_tokens ADD COLUMN IF NOT EXISTS client_portal_user_id BIGINT REFERENCES client_portal_users(id) ON DELETE CASCADE");
    dbRef.exec(`CREATE TABLE IF NOT EXISTS management_report_schedules (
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
    )`);
    dbRef.exec("CREATE INDEX IF NOT EXISTS idx_management_report_schedules_due ON management_report_schedules(tenant_id, status, next_run_at)");
    if (!dbRef.prepare("SELECT to_regclass('rmm_audit_events') IS NOT NULL AS installed").get().installed) {
      dbRef.rawExec(readFileSync(path.join(__dirname, "migrations", "postgres-employee-audit.sql"), "utf8"));
    }
    return;
  }
  throw new Error(`Unsupported database dialect "${dbRef.dialect}". PostgreSQL is required.`);
}

export function json(value) {
  return JSON.stringify(value);
}

export function parseJson(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function insert(dbRef, table, values) {
  const keys = Object.keys(values);
  const placeholders = keys.map(() => "?").join(", ");
  const sql = `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${placeholders})`;
  const result = dbRef.prepare(sql).run(...keys.map((key) => values[key]));
  return Number(result.lastInsertRowid);
}

export function update(dbRef, table, values, whereSql, whereParams = []) {
  const keys = Object.keys(values);
  const assignments = keys.map((key) => `${key} = ?`).join(", ");
  const sql = `UPDATE ${table} SET ${assignments} WHERE ${whereSql}`;
  return dbRef.prepare(sql).run(...keys.map((key) => values[key]), ...whereParams);
}

export function nowIso() {
  return new Date().toISOString();
}
