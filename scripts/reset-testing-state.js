import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDb } from "../server/db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const backupDir = path.join(
  rootDir,
  "data",
  "backups",
  `pre-testing-reset-${new Date().toISOString().replace(/[:.]/g, "-")}`
);

const keepTables = new Set([
  "tenants",
  "companies",
  "departments",
  "locations",
  "roles",
  "feature_flags",
  "integration_providers",
  "model_registry",
  "ai_interview_question_bank"
]);

const roles = [
  ["admin", "Admin"],
  ["divisional_manager", "Divisional Manager"],
  ["sales_business_development_manager", "Sales - Business Development Manager"],
  ["recruiter", "Recruiter"]
];

const testUsers = [
  ["Aisha Rahman", "admin.aisha@acme.example", "cognito|admin.aisha", "AR", "Admin"],
  ["Nadia Khan", "dm.nadia@acme.example", "cognito|dm.nadia", "NK", "Divisional Manager"],
  ["Faisal Al-Karim", "sales.faisal@acme.example", "cognito|sales.faisal", "FA", "Sales - Business Development Manager"],
  ["Leila Mansour", "sales.leila@acme.example", "cognito|sales.leila", "LM", "Sales - Business Development Manager"],
  ["Omar Siddiqui", "recruiter.omar@acme.example", "cognito|recruiter.omar", "OS", "Recruiter"],
  ["Priya Menon", "recruiter.priya@acme.example", "cognito|recruiter.priya", "PM", "Recruiter"],
  ["Sara Qureshi", "recruiter.sara@acme.example", "cognito|recruiter.sara", "SQ", "Recruiter"]
];

function nowIso() {
  return new Date().toISOString();
}

const db = getDb();
const tables = db
  .prepare(
    `SELECT table_name AS name
     FROM information_schema.tables
     WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
     ORDER BY table_name`
  )
  .all()
  .map((row) => row.name);

mkdirSync(backupDir, { recursive: true });
const backup = {
  created_at: nowIso(),
  database: "PostgreSQL",
  tables: Object.fromEntries(tables.map((table) => [table, db.prepare(`SELECT * FROM "${table}"`).all()]))
};
writeFileSync(path.join(backupDir, "postgres-backup.json"), JSON.stringify(backup, null, 2), "utf8");

db.exec("BEGIN");
try {
  const resetTables = tables.filter((table) => !keepTables.has(table));
  if (resetTables.length > 0) {
    db.exec(`TRUNCATE TABLE ${resetTables.map((table) => `"${table}"`).join(", ")} RESTART IDENTITY CASCADE`);
  }

  let tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
  if (!tenant) {
    db.prepare(
      "INSERT INTO tenants (code, name, region, retention_months, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("acme-global", "ACME Global Hub", "GCC/MEA", 24, nowIso());
    tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
  }

  let company = db.prepare("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
  if (!company) {
    db.prepare(
      "INSERT INTO companies (tenant_id, name, country, default_currency) VALUES (?, ?, ?, ?)"
    ).run(tenant.id, "ACME Global Hub", "United Arab Emirates", "AED");
    company = db.prepare("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
  }

  for (const [code, name] of roles) {
    db.prepare(
      `INSERT INTO roles (code, name) VALUES (?, ?)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name`
    ).run(code, name);
  }
  const roleIds = new Map(db.prepare("SELECT id, name FROM roles").all().map((role) => [role.name, role.id]));

  for (const [fullName, email, subject, initials, role] of testUsers) {
    const userId = db.prepare(
      `INSERT INTO users (
         tenant_id, full_name, email, external_subject, status, avatar_initials, credential_status
       ) VALUES (?, ?, ?, ?, 'active', ?, 'demo')
       RETURNING id`
    ).get(tenant.id, fullName, email, subject, initials).id;
    db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(userId, roleIds.get(role));
    db.prepare(
      `INSERT INTO tenant_users (
         tenant_id, user_id, company_id, country_scope, status, created_at
       ) VALUES (?, ?, ?, ?, 'active', ?)`
    ).run(tenant.id, userId, company.id, JSON.stringify(["UAE", "Saudi Arabia", "Qatar"]), nowIso());
  }

  db.exec("COMMIT");
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}

const counts = {};
for (const table of [
  "users",
  "service_clients",
  "service_requirements",
  "requisitions",
  "candidates",
  "applications",
  "service_client_submissions",
  "interviews",
  "offers",
  "preboarding_tasks",
  "notifications"
]) {
  counts[table] = db.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count;
}

console.log(JSON.stringify({
  database: "PostgreSQL",
  backup: path.join(backupDir, "postgres-backup.json"),
  counts,
  testUsers: testUsers.map(([full_name, email, external_subject, avatar_initials, role]) => ({
    full_name,
    email,
    external_subject,
    avatar_initials,
    role
  }))
}, null, 2));
