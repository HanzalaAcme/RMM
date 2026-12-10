import { Worker } from "node:worker_threads";
import { requestContext } from "./request-context.js";

const defaultTimeoutMs = Number(process.env.RMM_POSTGRES_SYNC_TIMEOUT_MS || 30000);
const slowQueryThresholdMs = Math.max(50, Number(process.env.RMM_SLOW_QUERY_MS || 750));
const responseBufferBytes = Math.max(
  1024 * 1024,
  Number(process.env.RMM_POSTGRES_SYNC_BUFFER_MB || 32) * 1024 * 1024
);

export function createPostgresSyncDatabase({ connectionString, ssl = true, schema, resetSchema = false }) {
  return new PostgresSyncDatabase({ connectionString, ssl, schema, resetSchema });
}

class PostgresSyncDatabase {
  constructor({ connectionString, ssl, schema, resetSchema }) {
    this.dialect = "postgres";
    this.signalBuffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT * 2);
    this.signal = new Int32Array(this.signalBuffer);
    this.responseBuffer = new SharedArrayBuffer(responseBufferBytes);
    this.responseBytes = new Uint8Array(this.responseBuffer);
    this.decoder = new TextDecoder();
    this.worker = new Worker(new URL("./postgres-worker.js", import.meta.url), {
      workerData: { connectionString, ssl, schema, resetSchema },
      type: "module",
    });
    this.worker.unref();
  }

  prepare(sql) {
    return new PostgresSyncStatement(this, sql);
  }

  exec(sql) {
    return this.call("exec", sql, []);
  }

  rawExec(sql) {
    return this.call("rawExec", sql, []);
  }

  close() {
    return this.worker.terminate();
  }

  call(mode, sql, params) {
    const startedAt = performance.now();
    Atomics.store(this.signal, 0, 0);
    Atomics.store(this.signal, 1, 0);
    this.worker.postMessage({
      mode,
      sql,
      params,
      auditContext: requestContext.getStore()?.audit || null,
      signal: this.signalBuffer,
      response: this.responseBuffer,
    });
    const status = Atomics.wait(this.signal, 0, 0, defaultTimeoutMs);
    if (status === "timed-out") {
      throw new Error(`Postgres query timed out after ${defaultTimeoutMs}ms`);
    }
    const length = Atomics.load(this.signal, 1);
    if (length <= 0 || length > this.responseBytes.byteLength) {
      throw new Error("Postgres worker returned an invalid shared-memory response");
    }
    const payload = JSON.parse(this.decoder.decode(this.responseBytes.subarray(0, length)));
    if (!payload.ok) {
      throw new Error(payload.error || "Postgres query failed");
    }
    const durationMs = Math.round((performance.now() - startedAt) * 10) / 10;
    if (durationMs >= slowQueryThresholdMs) {
      console.warn(JSON.stringify({
        level: "warn",
        event: "database.slow_query",
        duration_ms: durationMs,
        mode,
        sql_fingerprint: String(sql).replace(/\s+/g, " ").trim().slice(0, 240),
        parameter_count: params.length
      }));
    }
    return payload.result;
  }
}

class PostgresSyncStatement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
  }

  get(...params) {
    return this.db.call("get", this.sql, params);
  }

  all(...params) {
    return this.db.call("all", this.sql, params);
  }

  run(...params) {
    return this.db.call("run", this.sql, params);
  }
}
