import { parentPort, workerData } from "node:worker_threads";
import pg from "pg";

const { Client, types } = pg;

types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(23, (value) => Number(value));
types.setTypeParser(1700, (value) => Number(value));

const client = new Client({
  connectionString: workerData.connectionString,
  ssl: workerData.ssl === false ? false : { rejectUnauthorized: true },
  connectionTimeoutMillis: Number(process.env.RMM_POSTGRES_CONNECT_TIMEOUT_MS || 15000),
});

const tableIdCache = new Map();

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
      const statement = current.trim();
      if (statement) statements.push(statement);
      current = "";
    }
  }
  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function replaceQuestionPlaceholders(sql) {
  let count = 0;
  let quote = null;
  let output = "";
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];
    if (quote) {
      output += char;
      if (char === quote && next === quote) {
        output += next;
        index += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      output += char;
      continue;
    }
    if (char === "?") {
      count += 1;
      output += `$${count}`;
      continue;
    }
    output += char;
  }
  return output;
}

function translateSqliteFunctions(sql) {
  return sql
    .replace(
      /\bjson_extract\(\s*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?)\s*,\s*'\$\.([A-Za-z_][A-Za-z0-9_]*)'\s*\)/gi,
      "($1)::jsonb ->> '$2'"
    )
    .replace(
      /CAST\(julianday\('now'\)\s*-\s*julianday\(([^)]+)\)\s+AS\s+INTEGER\)/gi,
      "FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - ($1)::timestamptz)) / 86400)::INTEGER"
    )
    .replace(/\bINTEGER PRIMARY KEY AUTOINCREMENT\b/gi, "BIGSERIAL PRIMARY KEY")
    .replace(/\b([A-Za-z][A-Za-z0-9_]*_id)\s+INTEGER\b/gi, "$1 BIGINT")
    .replace(/\bREAL\b/gi, "DOUBLE PRECISION")
    .replace(/\bMAX\(0,\s*([^)]+)\)/gi, "GREATEST(0, $1)")
    .replace(/\bdatetime\('now'\)/gi, "CURRENT_TIMESTAMP")
    .replace(/\bdate\('now'\s*,\s*'\+(\d+)\s+day'\)/gi, "(CURRENT_DATE + INTERVAL '$1 days')")
    .replace(/\bdate\('now'\)/gi, "CURRENT_DATE")
    .replace(/\bdatetime\(COALESCE\(([^,]+),\s*([^)]+)\)\)/gi, "(COALESCE($1, $2))::timestamptz")
    .replace(/\bdatetime\(\?\)/gi, "?::timestamptz")
    .replace(/\bdate\(\?\)/gi, "?::date")
    .replace(/\bdatetime\(([A-Za-z0-9_.]+)\)/gi, "($1)::timestamptz")
    .replace(/\bdate\(([A-Za-z0-9_.]+)\)/gi, "($1)::date");
}

function translateSql(sql) {
  return replaceQuestionPlaceholders(translateSqliteFunctions(sql));
}

async function hasIdColumn(table) {
  if (tableIdCache.has(table)) return tableIdCache.get(table);
  const result = await client.query(
    "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = 'id') AS has_id",
    [table],
  );
  const hasId = Boolean(result.rows[0]?.has_id);
  tableIdCache.set(table, hasId);
  return hasId;
}

async function maybeInsertReturning(sql) {
  const match = sql.match(/^\s*INSERT\s+INTO\s+"?([A-Za-z0-9_]+)"?/i);
  if (!match) return sql;
  if (/\bRETURNING\b/i.test(sql)) return sql;
  return (await hasIdColumn(match[1])) ? `${sql} RETURNING id` : sql;
}

async function pragmaTableInfo(sql) {
  const match = sql.match(/^\s*PRAGMA\s+table_info\(([^)]+)\)/i);
  if (!match) return null;
  const table = match[1].replace(/^["']|["']$/g, "");
  const result = await client.query(
    "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position",
    [table],
  );
  return result.rows;
}

let activeAuditContext = null;

async function applyAuditContext(sql, auditContext) {
  if (/^\s*(BEGIN|START TRANSACTION|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(sql)) {
    activeAuditContext = null;
    return;
  }
  // The connection is shared by many requests. Clear the previous principal before another write.
  if (!/^\s*(INSERT|UPDATE|DELETE|MERGE|WITH)\b/i.test(sql)) return;
  const nextContext = auditContext ? JSON.stringify(auditContext) : "";
  if (nextContext === activeAuditContext) return;
  await client.query("SELECT set_config('rmm.employee_audit_context', $1, false)", [nextContext]);
  activeAuditContext = nextContext;
}

async function execute({ mode, sql, params, auditContext }) {
  if (mode === "rawExec") {
    await client.query("SELECT set_config('rmm.employee_audit_context', $1, false)", [auditContext ? JSON.stringify(auditContext) : ""]);
    activeAuditContext = null;
    await client.query(sql);
    return { changes: 0, lastInsertRowid: undefined };
  }

  const pragmaRows = await pragmaTableInfo(sql);
  if (pragmaRows) {
    if (mode === "get") return pragmaRows[0];
    if (mode === "all") return pragmaRows;
    return { changes: 0, lastInsertRowid: undefined };
  }

  if (mode === "exec") {
    const statements = splitSqlStatements(sql)
      .filter((statement) => !statement.trim().toUpperCase().startsWith("PRAGMA "));
    for (const statement of statements) {
      await applyAuditContext(statement, auditContext);
      await client.query(translateSql(statement), []);
    }
    return { changes: 0, lastInsertRowid: undefined };
  }

  let translated = translateSql(sql);
  if (mode === "run") {
    translated = await maybeInsertReturning(translated);
  }
  await applyAuditContext(translated, auditContext);
  const result = await client.query(translated, params.map((value) => value === undefined ? null : value));
  if (mode === "get") return result.rows[0];
  if (mode === "all") return result.rows;
  return {
    changes: result.rowCount || 0,
    lastInsertRowid: result.rows[0]?.id,
  };
}

await client.connect();

if (workerData.schema) {
  const schema = String(workerData.schema);
  if (!/^rmm_test_[a-z0-9_]+$/.test(schema)) {
    throw new Error("PostgreSQL test schema must start with rmm_test_ and contain only lowercase letters, numbers, and underscores");
  }
  if (workerData.resetSchema) {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.query(`CREATE SCHEMA "${schema}"`);
  }
  await client.query(`SET search_path TO "${schema}"`);
} else {
  // Never inherit a test search_path from a pooled connection.
  await client.query("SET search_path TO public");
}

parentPort.on("message", async (message) => {
  const signal = new Int32Array(message.signal);
  const response = new Uint8Array(message.response);
  let payload;
  try {
    const result = await execute(message);
    payload = JSON.stringify({ ok: true, result });
  } catch (error) {
    activeAuditContext = null;
    payload = JSON.stringify({ ok: false, error: error.message });
  } finally {
    let bytes = new TextEncoder().encode(payload);
    if (bytes.byteLength > response.byteLength) {
      bytes = new TextEncoder().encode(JSON.stringify({
        ok: false,
        error: `Postgres response exceeded the ${response.byteLength}-byte shared-memory buffer`
      }));
    }
    response.set(bytes);
    Atomics.store(signal, 1, bytes.byteLength);
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0, 1);
  }
});
