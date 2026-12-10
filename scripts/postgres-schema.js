import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const schemaPath = path.join(rootDir, "server", "schema.sql");
const postgresSchemaPath = path.join(rootDir, "server", "postgres-schema.sql");
const postgresMigrationsPath = path.join(rootDir, "server", "migrations", "postgres");

const dryRun = process.argv.includes("--dry-run");
const writeSchema = process.argv.includes("--write");

function readEnvFile(filePath) {
  try {
    const body = readFileSync(filePath, "utf8");
    for (const line of body.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const index = trimmed.indexOf("=");
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (key && process.env[key] === undefined) {
        process.env[key] = value.replace(/^['"]|['"]$/g, "");
      }
    }
  } catch {
    // Optional local env files are allowed to be absent.
  }
}

function sqliteToPostgres(sql) {
  return sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().toUpperCase().startsWith("PRAGMA "))
    .join("\n")
    .replace(/\bINTEGER PRIMARY KEY AUTOINCREMENT\b/g, "BIGSERIAL PRIMARY KEY")
    .replace(/\b([A-Za-z][A-Za-z0-9_]*_id)\s+INTEGER\b/g, "$1 BIGINT")
    .replace(/\bREAL\b/g, "DOUBLE PRECISION");
}

function splitSqlStatements(sql) {
  const statements = [];
  let current = "";
  let quote = null;
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];
    current += char;
    if (quote) {
      if (char === quote && next === quote) {
        current += next;
        index += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === ";") {
      const statement = current.trim().replace(/;+\s*$/g, "");
      if (statement) statements.push(statement);
      current = "";
    }
  }
  const tail = current.trim().replace(/;+\s*$/g, "");
  if (tail) statements.push(tail);
  return statements;
}

function constraintName(table, columns, refTable) {
  const raw = `fk_${table}_${columns.replace(/[^a-zA-Z0-9_]+/g, "_")}_${refTable}`;
  return raw.slice(0, 60).replace(/_+$/g, "");
}

function deferForeignKeys(statements) {
  const deferred = [];
  const prepared = statements.map((statement) => {
    const tableMatch = statement.match(/^CREATE TABLE IF NOT EXISTS\s+([A-Za-z0-9_]+)/i);
    if (!tableMatch) return statement;
    const table = tableMatch[1];
    const lines = statement.split(/\r?\n/);
    const kept = [];
    for (const line of lines) {
      const fkMatch = line.match(/^\s*,?\s*FOREIGN KEY\s*\(([^)]+)\)\s+REFERENCES\s+([A-Za-z0-9_]+)\(([^)]+)\)(.*?)(,?)\s*$/i);
      if (!fkMatch) {
        kept.push(line);
        continue;
      }
      const [, columns, refTable, refColumns, actions] = fkMatch;
      const name = constraintName(table, columns, refTable);
      deferred.push(`
DO $$
BEGIN
  ALTER TABLE ${table} ADD CONSTRAINT ${name}
    FOREIGN KEY (${columns}) REFERENCES ${refTable}(${refColumns})${actions || ""};
EXCEPTION WHEN duplicate_object THEN NULL;
END $$`);
    }
    return kept.join("\n").replace(/,\s*\n\)/g, "\n)");
  });
  return [...prepared, ...deferred];
}

async function main() {
  readEnvFile(path.join(rootDir, ".env.local"));
  readEnvFile(path.join(rootDir, ".env"));

  const schema = sqliteToPostgres(readFileSync(schemaPath, "utf8"));
  const migrationSql = readdirSync(postgresMigrationsPath)
    .filter((name) => /^\d+.*\.sql$/i.test(name) && name !== "0001_baseline.sql")
    .sort()
    .map((name) => readFileSync(path.join(postgresMigrationsPath, name), "utf8"))
    .join("\n\n");
  const baselineStatements = deferForeignKeys(splitSqlStatements(schema));
  const tableStatements = baselineStatements.filter((statement) =>
    /^CREATE TABLE IF NOT EXISTS\b/i.test(statement.trim())
  );
  const postTableStatements = baselineStatements.filter((statement) =>
    !/^CREATE TABLE IF NOT EXISTS\b/i.test(statement.trim())
  );
  const statements = [
    ...tableStatements,
    ...splitSqlStatements(migrationSql),
    ...postTableStatements
  ];
  const ddl = [
    "-- PostgreSQL / Amazon RDS baseline generated from server/schema.sql.",
    "-- PostgreSQL is the application runtime database. Do not put seed/demo data in this file.",
    "-- Refresh with: npm run schema:postgres",
    "",
    statements.join(";\n\n") + ";"
  ].join("\n");

  if (writeSchema) {
    writeFileSync(postgresSchemaPath, ddl, "utf8");
    console.log(`Wrote ${path.relative(rootDir, postgresSchemaPath)}`);
    return;
  }

  const employeeAuditMigration = readFileSync(path.join(rootDir, "server", "migrations", "postgres-employee-audit.sql"), "utf8");
  if (dryRun) {
    console.log(ddl + "\n" + employeeAuditMigration);
    return;
  }

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required. Set it to the Amazon RDS/Aurora PostgreSQL connection string.");
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === "false" ? false : { rejectUnauthorized: true },
  });

  await client.connect();
  try {
    await client.query("BEGIN");
    for (const statement of statements) {
      await client.query(statement);
    }
    await client.query(employeeAuditMigration);
    await client.query("COMMIT");
    console.log(`Postgres baseline migration applied (${statements.length} statements)`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
