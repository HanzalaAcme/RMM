import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const engine = process.argv[2] || "postgres";
const dryRun = process.argv.includes("--dry-run");

if (engine === "mysql") {
  const sql = readFileSync(path.resolve(__dirname, "..", "server", "mysql-schema.sql"), "utf8");
  console.log(sql);
  if (!dryRun) {
    console.log("MySQL execution is intentionally manual until production connection policy is configured.");
  }
} else if (engine === "postgres" || engine === "neon") {
  await import("./postgres-schema.js");
} else {
  throw new Error(`Unsupported migration engine: ${engine}`);
}
