import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

const runtimeFiles = [
  "server/index.js",
  "server/modules/recruitment-services/index.js",
  "server/routes",
  "server/services",
  "server/middleware",
].map((entry) => path.join(rootDir, entry));

function readText(relativePath) {
  return readFileSync(path.join(rootDir, relativePath), "utf8");
}

function tableNames(sql) {
  return [...new Set(
    [...sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+([A-Za-z0-9_]+)/g)]
      .map((match) => match[1])
      .filter((name) => !name.startsWith("sqlite_")),
  )].sort();
}

function walkFiles(entries) {
  const { readdirSync, statSync } = awaitImportFs();
  const files = [];
  for (const entry of entries) {
    const stat = statSync(entry);
    if (stat.isDirectory()) {
      files.push(...walkFiles(readdirSync(entry).map((name) => path.join(entry, name))));
    } else if (/\.(js|mjs|sql)$/.test(entry)) {
      files.push(entry);
    }
  }
  return files;
}

function awaitImportFs() {
  // Kept as a tiny indirection so the file has one import block and remains easy to scan.
  return requireFs;
}

import { readdirSync, statSync } from "node:fs";
const requireFs = { readdirSync, statSync };

const sqliteTables = tableNames(readText("server/schema.sql"));
const postgresTables = tableNames(readText("server/postgres-schema.sql"));
const missingInPostgres = sqliteTables.filter((name) => !postgresTables.includes(name));
const extraInPostgres = postgresTables.filter((name) => !sqliteTables.includes(name));

const forbiddenPatterns = [
  { name: "INSERT OR", pattern: /\bINSERT\s+OR\b/i },
  { name: "REPLACE INTO", pattern: /\bREPLACE\s+INTO\b/i },
  { name: "last_insert_rowid", pattern: /\blast_insert_rowid\s*\(/i },
  { name: "sqlite_master", pattern: /\bsqlite_master\b/i },
  { name: "strftime", pattern: /\bstrftime\s*\(/i },
  { name: "json_set", pattern: /\bjson_set\s*\(/i },
  { name: "json_object", pattern: /\bjson_object\s*\(/i },
  { name: "GROUP_CONCAT", pattern: /\bGROUP_CONCAT\s*\(/i },
  { name: "COLLATE NOCASE", pattern: /\bCOLLATE\s+NOCASE\b/i },
];

const requiredTranslatorSnippets = [
  "json_extract",
  "datetime",
  "date",
  "julianday",
  "GREATEST(0",
  "PRAGMA\\s+table_info",
];

const findings = [];
for (const file of walkFiles(runtimeFiles)) {
  const relative = path.relative(rootDir, file).replace(/\\/g, "/");
  const text = readFileSync(file, "utf8");
  for (const rule of forbiddenPatterns) {
    const match = text.match(rule.pattern);
    if (match) findings.push(`${relative}: unsupported SQLite-only SQL pattern: ${rule.name}`);
  }
}

if (missingInPostgres.length) {
  findings.push(`Postgres schema missing SQLite tables: ${missingInPostgres.join(", ")}`);
}

if (extraInPostgres.length) {
  findings.push(`Postgres schema has unexpected extra tables: ${extraInPostgres.join(", ")}`);
}

const worker = readText("server/postgres-worker.js");
for (const snippet of requiredTranslatorSnippets) {
  if (!worker.includes(snippet)) {
    findings.push(`Postgres worker is missing translator support for ${snippet}`);
  }
}

if (findings.length) {
  console.error(findings.join("\n"));
  process.exit(1);
}

console.log(JSON.stringify({
  ok: true,
  sqlite_tables: sqliteTables.length,
  postgres_tables: postgresTables.length,
  checked_runtime_sql_patterns: forbiddenPatterns.map((rule) => rule.name),
}, null, 2));
