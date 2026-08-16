import crypto from "node:crypto";
import { getDb } from "../server/db.js";

const [, , emailArg, fullNameArg, rolesArg, jobTitleArg] = process.argv;
const email = String(emailArg || "").trim();
const normalizedEmail = email.toLowerCase();
const fullName = String(fullNameArg || "").trim();
const jobTitle = String(jobTitleArg || "").trim() || null;
const requestedRoles = String(rolesArg || "")
  .split(",")
  .map((role) => role.trim())
  .map((role) => role.toLowerCase() === "super admin" ? "Admin" : role)
  .filter(Boolean);
const password = String(process.env.RMM_STAFF_PASSWORD || "");

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error("Usage: npm run staff:provision -- user@company.com \"Full Name\" \"Recruiter\" \"Optional job title\"");
}
if (fullName.length < 2) throw new Error("A real staff full name is required.");
if (requestedRoles.length === 0) throw new Error("At least one role is required.");
if (!password.length) throw new Error("Set RMM_STAFF_PASSWORD to a non-empty custom password.");

const db = getDb();
const tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
if (!tenant) throw new Error("Install the tenant before provisioning staff.");
const company = db.prepare("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
const availableRoles = db.prepare("SELECT id, name FROM roles").all();
const roleIds = new Map(availableRoles.map((role) => [role.name, role.id]));
const unknownRoles = requestedRoles.filter((role) => !roleIds.has(role));
if (unknownRoles.length) {
  throw new Error(`Unknown role(s): ${unknownRoles.join(", ")}. Available: ${availableRoles.map((role) => role.name).join(", ")}`);
}

const iterations = Number(process.env.RMM_EMPLOYEE_PASSWORD_ITERATIONS || 210000);
const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto.pbkdf2Sync(password, salt, iterations, 32, "sha256").toString("hex");
const now = new Date().toISOString();
const initials = fullName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();

db.exec("BEGIN");
try {
  let user = db.prepare("SELECT id FROM users WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1").get(tenant.id, normalizedEmail);
  if (user) {
    db.prepare(
      `UPDATE users SET
        full_name = ?, email = ?, status = 'active', avatar_initials = ?, job_title = ?,
        password_hash = ?, password_salt = ?, password_iterations = ?,
        password_updated_at = ?, credential_status = 'active'
       WHERE id = ?`
    ).run(fullName, email, initials, jobTitle, hash, salt, iterations, now, user.id);
  } else {
    user = db.prepare(
      `INSERT INTO users (
        tenant_id, full_name, email, external_subject, status, avatar_initials, job_title,
        password_hash, password_salt, password_iterations, password_updated_at, credential_status
      ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, 'active')
      RETURNING id`
    ).get(tenant.id, fullName, email, `local|${normalizedEmail}`, initials, jobTitle, hash, salt, iterations, now);
  }

  db.prepare("DELETE FROM user_roles WHERE user_id = ?").run(user.id);
  for (const role of requestedRoles) {
    db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(user.id, roleIds.get(role));
  }

  const tenantUser = db.prepare("SELECT id FROM tenant_users WHERE tenant_id = ? AND user_id = ?").get(tenant.id, user.id);
  if (tenantUser) {
    db.prepare("UPDATE tenant_users SET company_id = ?, status = 'active' WHERE id = ?").run(company?.id || null, tenantUser.id);
  } else {
    db.prepare(
      `INSERT INTO tenant_users (tenant_id, user_id, company_id, country_scope, status, created_at)
       VALUES (?, ?, ?, '[]', 'active', ?)`
    ).run(tenant.id, user.id, company?.id || null, now);
  }
  db.exec("COMMIT");
  console.log(JSON.stringify({ provisioned: true, email, full_name: fullName, job_title: jobTitle, roles: requestedRoles }, null, 2));
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
