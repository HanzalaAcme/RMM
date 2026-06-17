import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDb } from "../server/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const engine = process.argv[2] || "sqlite";
const dryRun = process.argv.includes("--dry-run");

if (engine === "sqlite") {
  const db = getDb();
  const sql = readFileSync(path.resolve(__dirname, "..", "server", "schema.sql"), "utf8");
  if (dryRun) {
    console.log(sql);
  } else {
    db.exec(sql);
    console.log("SQLite baseline migration applied");
  }
} else if (engine === "mysql") {
  const sql = readFileSync(path.resolve(__dirname, "..", "server", "mysql-schema.sql"), "utf8");
  console.log(sql);
  if (!dryRun) {
    console.log("MySQL execution is intentionally manual until production connection policy is configured.");
  }
} else {
  throw new Error(`Unsupported migration engine: ${engine}`);
}
