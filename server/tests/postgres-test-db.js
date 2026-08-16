import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { createPostgresSyncDatabase } from "../postgres-sync.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");

dotenv.config({ path: path.join(rootDir, ".env.local"), override: false, quiet: true });
dotenv.config({ path: path.join(rootDir, ".env"), override: false, quiet: true });

export function createPostgresTestDatabase(label) {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required for PostgreSQL-backed tests.");
  }

  const suffix = crypto
    .createHash("sha256")
    .update(`${label}:${process.pid}`)
    .digest("hex")
    .slice(0, 16);
  const db = createPostgresSyncDatabase({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === "false" ? false : true,
    schema: `rmm_test_${suffix}`,
    resetSchema: true
  });
  db.rawExec(readFileSync(path.resolve(__dirname, "../postgres-schema.sql"), "utf8"));
  return db;
}
