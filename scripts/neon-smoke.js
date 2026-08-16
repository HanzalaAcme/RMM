import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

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

async function main() {
  const envFileIndex = process.argv.indexOf("--env-file");
  const envFile = envFileIndex >= 0 ? process.argv[envFileIndex + 1] : null;
  if (envFile) readEnvFile(path.resolve(rootDir, envFile));
  else {
    readEnvFile(path.join(rootDir, ".env.local"));
    readEnvFile(path.join(rootDir, ".env"));
  }

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required. Set it to the Neon Postgres pooled connection string.");
  }
  const hostname = new URL(process.env.DATABASE_URL).hostname;
  if (!hostname.endsWith(".neon.tech")) {
    throw new Error(`DATABASE_URL is not a Neon endpoint (${hostname}). Use --env-file with the production Vercel environment export.`);
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === "false" ? false : { rejectUnauthorized: false },
  });

  await client.connect();
  try {
    const info = await client.query("SELECT current_database() AS database, current_schema() AS schema, current_user AS role");
    const tables = await client.query(
      "SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'",
    );
    console.log(`Neon connection OK: database=${info.rows[0].database}, schema=${info.rows[0].schema}, role=${info.rows[0].role}, tables=${tables.rows[0].count}`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
