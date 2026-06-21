import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureAuthSeed, ensureDemoAgencies, ensureDemoPlanner, ensureRoleCatalog, seedDatabase } from "./seed.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const dataDir = path.join(rootDir, "data");
const schemaPath = path.join(__dirname, "schema.sql");

export const databasePath = process.env.RMM_DB_PATH || path.join(dataDir, "rmm.sqlite");

let db;

export function getDb() {
  if (db) return db;
  mkdirSync(dataDir, { recursive: true });
  db = new DatabaseSync(databasePath);
  db.exec(readFileSync(schemaPath, "utf8"));
  ensureRuntimeMigrations(db);
  ensureRoleCatalog(db);
  const tenantCount = db.prepare("SELECT COUNT(*) AS count FROM tenants").get().count;
  if (tenantCount === 0 && process.env.RMM_SEED_DEMO === "true") {
    seedDatabase(db);
  }
  if (process.env.RMM_SEED_DEMO === "true") {
    ensureDemoAgencies(db);
    ensureAuthSeed(db);
    ensureDemoPlanner(db);
  }
  return db;
}

function ensureRuntimeMigrations(dbRef) {
  const offerColumns = dbRef.prepare("PRAGMA table_info(offers)").all().map((column) => column.name);
  if (!offerColumns.includes("signature_request_count")) {
    dbRef.exec("ALTER TABLE offers ADD COLUMN signature_request_count INTEGER NOT NULL DEFAULT 0");
  }
  dbRef.exec("UPDATE offers SET signature_request_count = 1 WHERE status = 'Signature Requested' AND signature_request_count = 0");

  const serviceClientColumns = dbRef.prepare("PRAGMA table_info(service_clients)").all().map((column) => column.name);
  if (!serviceClientColumns.includes("client_type")) {
    dbRef.exec("ALTER TABLE service_clients ADD COLUMN client_type TEXT NOT NULL DEFAULT 'Corporate Client'");
  }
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
