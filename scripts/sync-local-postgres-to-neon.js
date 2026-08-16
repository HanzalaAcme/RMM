import fs from "node:fs";
import pg from "pg";

const { Client } = pg;

function readEnv(filePath) {
  const values = {};
  if (!fs.existsSync(filePath)) return values;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 1) continue;
    values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return values;
}

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

const rawArgs = process.argv.slice(2);
function option(name, fallback) {
  const index = rawArgs.indexOf(name);
  return index >= 0 && rawArgs[index + 1] ? rawArgs[index + 1] : fallback;
}

const execute = rawArgs.includes("--execute") || process.env.RMM_SYNC_EXECUTE === "true";
const sourceEnv = readEnv(option("--source-env", ".env.local"));
const processDatabaseUrl = process.env.DATABASE_URL;
const processDatabaseIsNeon = (() => {
  try {
    return Boolean(processDatabaseUrl) && new URL(processDatabaseUrl).hostname.includes("neon.tech");
  } catch {
    return false;
  }
})();
const targetEnv = rawArgs.includes("--target-process-env") || processDatabaseIsNeon
  ? process.env
  : readEnv(option("--target-env", ".env.vercel.production"));
const sourceUrl = process.env.SOURCE_DATABASE_URL || sourceEnv.DATABASE_URL;
const targetUrl = targetEnv.DATABASE_URL;

if (!sourceUrl || !targetUrl) {
  throw new Error(`Database URL missing (source=${Boolean(sourceUrl)}, target=${Boolean(targetUrl)}).`);
}
if (!new URL(targetUrl).hostname.includes("neon.tech")) throw new Error("Target DATABASE_URL is not a Neon endpoint.");
if (sourceUrl === targetUrl) throw new Error("Source and target databases must be different.");

const source = new Client({ connectionString: sourceUrl, ssl: sourceEnv.PGSSL === "false" ? false : { rejectUnauthorized: false } });
const target = new Client({ connectionString: targetUrl, ssl: { rejectUnauthorized: false } });
const copyTables = [
  "tenants", "companies", "departments", "locations", "roles", "users",
  "tenant_users", "user_roles", "feature_flags", "integration_providers",
  "model_registry", "ai_interview_question_bank", "audit_logs"
];

async function tableNames(client) {
  const result = await client.query(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);
  return result.rows.map((row) => row.table_name);
}

async function copyTable(table) {
  const sourceRows = (await source.query(`SELECT * FROM ${quoteIdentifier(table)} ORDER BY id`)).rows;
  if (!sourceRows.length) return 0;
  const targetColumns = new Set((await target.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = $1
  `, [table])).rows.map((row) => row.column_name));
  const columns = Object.keys(sourceRows[0]).filter((column) => targetColumns.has(column));
  for (let offset = 0; offset < sourceRows.length; offset += 100) {
    const rows = sourceRows.slice(offset, offset + 100);
    const values = [];
    const tuples = rows.map((row) => `(${columns.map((column) => {
      values.push(row[column]);
      return `$${values.length}`;
    }).join(", ")})`);
    await target.query(
      `INSERT INTO ${quoteIdentifier(table)} (${columns.map(quoteIdentifier).join(", ")}) VALUES ${tuples.join(", ")}`,
      values
    );
  }
  const sequence = await target.query("SELECT pg_get_serial_sequence($1, 'id') AS name", [`public.${table}`]);
  if (sequence.rows[0]?.name) {
    await target.query(
      `SELECT setval($1, COALESCE((SELECT MAX(id) FROM ${quoteIdentifier(table)}), 1), true)`,
      [sequence.rows[0].name]
    );
  }
  return sourceRows.length;
}

await source.connect();
await target.connect();
try {
  const sourceTables = new Set(await tableNames(source));
  const targetTables = await tableNames(target);
  const counts = {};
  for (const table of copyTables) {
    if (!sourceTables.has(table) || !targetTables.includes(table)) continue;
    counts[table] = Number((await source.query(`SELECT COUNT(*)::int AS count FROM ${quoteIdentifier(table)}`)).rows[0].count);
  }
  console.log("Synchronization plan:", JSON.stringify(counts));
  if (!execute) {
    console.log("Dry run only. Add --execute to replace Neon operational data with this clean local production baseline.");
  } else {
    await target.query("BEGIN");
    try {
      await target.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title TEXT");
      await target.query(`TRUNCATE TABLE ${targetTables.map(quoteIdentifier).join(", ")} RESTART IDENTITY CASCADE`);
      for (const table of copyTables) {
        if (!sourceTables.has(table) || !targetTables.includes(table)) continue;
        console.log(`${table}: copied ${await copyTable(table)}`);
      }
      await target.query("COMMIT");
      console.log("Neon synchronization completed.");
    } catch (error) {
      await target.query("ROLLBACK");
      throw error;
    }
  }
} finally {
  await source.end();
  await target.end();
}
