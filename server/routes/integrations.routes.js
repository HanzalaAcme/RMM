import express from "express";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..", "..");
const localEnvPath = path.join(rootDir, ".env.local");
const SECRET_VALUE_PATTERN = /(password|secret|token|key|database_url|url)/i;
const ALLOWED_SECRET_KEYS = new Set([
  "AI_PROVIDER",
  "BEDROCK_ENABLED",
  "AWS_REGION",
  "BEDROCK_REGION",
  "BEDROCK_MODEL_ID",
  "BEDROCK_GUARDRAIL_ID",
  "BEDROCK_GUARDRAIL_VERSION",
  "TEXTRACT_ENABLED",
  "TEXTRACT_MAX_SYNC_BYTES",
  "COMPREHEND_ENABLED",
  "COMPREHEND_LANGUAGE_CODE",
  "TRANSCRIBE_ENABLED",
  "TRANSCRIBE_OUTPUT_BUCKET",
  "TRANSCRIBE_LANGUAGE_CODE",
  "BEDROCK_KNOWLEDGE_BASE_ENABLED",
  "BEDROCK_KNOWLEDGE_BASE_ID",
  "BEDROCK_KNOWLEDGE_BASE_RESULTS",
  "SAGEMAKER_ENABLED",
  "SAGEMAKER_ENDPOINT_NAME",
  "COGNITO_USER_POOL_ID",
  "COGNITO_CLIENT_ID",
  "CLIENT_COGNITO_USER_POOL_ID",
  "CLIENT_COGNITO_CLIENT_ID",
  "SQS_OUTBOX_QUEUE_URL",
  "EVENTBRIDGE_BUS_NAME",
  "CLOUDWATCH_LOG_GROUP",
  "DOCUMENT_STORAGE_PROVIDER",
  "S3_DOCUMENT_BUCKET",
  "S3_REGION",
  "BLOB_READ_WRITE_TOKEN",
  "BLOB_ACCESS",
  "MICROSOFT_TENANT_ID",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "GRAPH_TENANT_ID",
  "GRAPH_CLIENT_ID",
  "GRAPH_CLIENT_SECRET",
  "SHAREPOINT_SITE_ID",
  "SHAREPOINT_LIBRARY_ID",
  "EMAIL_PROVIDER",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "EMAIL_FROM",
  "SENDGRID_API_KEY",
  "RMM_DB_DRIVER",
  "DATABASE_URL",
  "PGSSL",
  "RDS_DATABASE",
  "NEON_PROJECT_ID",
  "NEON_BRANCH_ID",
  "NEON_DATABASE",
  "POSTGRES_DATABASE",
  "DOCUSIGN_INTEGRATION_KEY",
  "DOCUSIGN_USER_ID",
  "DOCUSIGN_ACCOUNT_ID",
  "DOCUSIGN_BASE_URI",
  "DOCUSIGN_PRIVATE_KEY",
  "DOCUSIGN_WEBHOOK_SECRET",
  "TWILIO_ENABLED",
  "TWILIO_MODE",
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_FROM_NUMBER",
  "TWILIO_VOICE_FROM",
  "TWILIO_VOICE_TWIML_BASE_URL",
  "TWILIO_PHONE_SENDER",
  "TWILIO_SMS_FROM",
  "TWILIO_WHATSAPP_FROM",
  "TWILIO_WEBHOOK_SECRET",
  "RMM_WHATSAPP_WEBHOOK_SECRET",
  "APP_BASE_URL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL"
]);

function masked(value) {
  const text = String(value || "");
  if (!text) return "";
  if (text.length <= 12) return "*".repeat(Math.max(4, text.length));
  return `${text.slice(0, 6)}...${text.slice(-4)}`;
}

function parseEnvBody(body) {
  const entries = new Map();
  const lines = [];
  if (!body) return { entries, lines };
  for (const line of body.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)\s*=(.*)$/);
    if (match) {
      entries.set(match[1], match[2]);
    }
    lines.push(line);
  }
  return { entries, lines };
}

function quoteEnvValue(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (/[\s#"'`]/.test(text)) return JSON.stringify(text);
  return text;
}

function updateLocalEnv(values) {
  const existing = existsSync(localEnvPath) ? readFileSync(localEnvPath, "utf8") : "";
  const { entries, lines } = parseEnvBody(existing);
  const updates = Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => [key, quoteEnvValue(value)]);
  const updateMap = new Map(updates);
  const seen = new Set();
  const output = lines.map((line) => {
    const match = line.match(/^([A-Z0-9_]+)\s*=/);
    if (!match || !updateMap.has(match[1])) return line;
    seen.add(match[1]);
    return `${match[1]}=${updateMap.get(match[1])}`;
  });
  for (const [key, value] of updates) {
    if (!seen.has(key) && !entries.has(key)) output.push(`${key}=${value}`);
  }
  for (const [key, value] of updates) {
    if (!seen.has(key) && entries.has(key)) output.push(`${key}=${value}`);
  }
  writeFileSync(localEnvPath, `${output.join("\n").replace(/\s+$/g, "")}\n`, "utf8");
  for (const [key, value] of Object.entries(values)) {
    process.env[key] = String(value ?? "").trim();
  }
}

function publicCredentialState(names) {
  return Object.fromEntries(names.map((name) => {
    const value = process.env[name];
    return [name, {
      configured: Boolean(String(value || "").trim()),
      value: SECRET_VALUE_PATTERN.test(name) ? masked(value) : String(value || "")
    }];
  }));
}

export function createIntegrationsRouter({
  all,
  parseJson,
  tenantId,
  requireStaff,
  requireAdmin,
  integrationRuntimeStatus,
  providerReadiness,
  testPostgresConnection,
  testTwilioConnection,
  providerCallLog,
  nowIso
}) {
  const router = express.Router();

  router.get("/admin/integrations/readiness", requireStaff, requireAdmin, (_req, res) => {
    const providers = providerReadiness({ tenantId: tenantId() });
    res.json({
      tenant_id: tenantId(),
      generated_at: nowIso(),
      providers,
      summary: {
        total: providers.length,
        production_configured: providers.filter((provider) => provider.mode === "production").length,
        local_available: providers.filter((provider) => provider.mode === "local").length,
        feature_disabled: providers.filter((provider) => provider.status === "feature_disabled").length,
        credential_required: providers.filter((provider) => provider.status === "credential_required").length
      }
    });
  });

  router.get("/integrations", requireStaff, (req, res) => {
    const readiness = providerReadiness({ tenantId: tenantId() });
    res.json({
      providers: readiness,
      readiness: req.auth?.role === "Admin" ? readiness : [],
      flags: all("SELECT flag_name, enabled, targeting_json FROM feature_flags WHERE tenant_id = ? ORDER BY flag_name", tenantId()).map((flag) => ({
        ...flag,
        targeting: parseJson(flag.targeting_json, {})
      })),
      call_logs: all("SELECT * FROM provider_call_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 25", tenantId()),
      runtime: integrationRuntimeStatus()
    });
  });

  async function handlePostgresTest(req, res) {
    const started = Date.now();
    try {
      const result = await testPostgresConnection();
      providerCallLog(req, {
        provider_key: "rds-postgres",
        operation: "connection.test",
        status: result.connected ? "connected" : "skipped",
        latency_ms: result.latency_ms || Date.now() - started
      });
      res.json(result);
    } catch (error) {
      providerCallLog(req, {
        provider_key: "rds-postgres",
        operation: "connection.test",
        status: "failed",
        latency_ms: Date.now() - started,
        error_code: error.code || error.message?.slice(0, 80) || "postgres_failed"
      });
      res.status(502).json({ connected: false, error: "Postgres connection failed" });
    }
  }

  router.post("/integrations/postgres/test", requireStaff, requireAdmin, handlePostgresTest);
  router.post("/integrations/neon/test", requireStaff, requireAdmin, handlePostgresTest);

  router.post("/integrations/postgres/credentials", requireStaff, requireAdmin, (req, res) => {
    const body = req.body || {};
    const databaseUrl = String(body.database_url || body.DATABASE_URL || "").trim();
    const driver = String(body.driver || body.RMM_DB_DRIVER || "postgres").trim().toLowerCase();
    const pgssl = body.pgssl === false || body.PGSSL === false || String(body.pgssl || body.PGSSL || "true").toLowerCase() === "false"
      ? "false"
      : "true";

    if (!["postgres", "neon"].includes(driver)) {
      return res.status(400).json({ error: "Database driver must be postgres or neon." });
    }
    if (!databaseUrl || !/^postgres(ql)?:\/\//i.test(databaseUrl)) {
      return res.status(400).json({ error: "Enter a valid Postgres or Neon DATABASE_URL." });
    }

    const updates = {
      RMM_DB_DRIVER: driver === "neon" ? "postgres" : driver,
      DATABASE_URL: databaseUrl,
      PGSSL: pgssl
    };
    for (const [key, source] of Object.entries({
      NEON_PROJECT_ID: body.neon_project_id || body.NEON_PROJECT_ID,
      NEON_BRANCH_ID: body.neon_branch_id || body.NEON_BRANCH_ID,
      NEON_DATABASE: body.neon_database || body.NEON_DATABASE,
      POSTGRES_DATABASE: body.postgres_database || body.POSTGRES_DATABASE
    })) {
      if (source !== undefined && source !== null && String(source).trim()) {
        updates[key] = String(source).trim();
      }
    }

    updateLocalEnv(updates);
    providerCallLog(req, {
      provider_key: driver === "neon" ? "neon" : "rds-postgres",
      operation: "credentials.saved",
      status: "configured",
      latency_ms: 0
    });
    res.json({
      saved: true,
      provider: driver,
      env_file: ".env.local",
      credentials: publicCredentialState(Object.keys(updates))
    });
  });

  router.post("/integrations/credentials", requireStaff, requireAdmin, (req, res) => {
    const values = req.body?.values && typeof req.body.values === "object" ? req.body.values : {};
    const updates = {};
    const rejected = [];
    for (const [rawKey, rawValue] of Object.entries(values)) {
      const key = String(rawKey || "").trim().toUpperCase();
      const value = String(rawValue ?? "").trim();
      if (!key || !value) continue;
      if (!ALLOWED_SECRET_KEYS.has(key)) {
        rejected.push(key);
        continue;
      }
      updates[key] = value;
    }
    if (!Object.keys(updates).length) {
      return res.status(400).json({ error: "Enter at least one supported integration value." });
    }
    updateLocalEnv(updates);
    providerCallLog(req, {
      provider_key: String(req.body?.provider_key || "integration-secrets").slice(0, 80),
      operation: "credentials.saved",
      status: rejected.length ? "configured_with_rejections" : "configured",
      latency_ms: 0,
      error_code: rejected.length ? `rejected:${rejected.join(",")}`.slice(0, 80) : null
    });
    res.json({
      saved: true,
      saved_keys: Object.keys(updates),
      rejected_keys: rejected,
      env_file: ".env.local",
      credentials: publicCredentialState(Object.keys(updates))
    });
  });

  router.post("/integrations/twilio/test", requireStaff, requireAdmin, async (req, res) => {
    const started = Date.now();
    try {
      const result = await testTwilioConnection();
      providerCallLog(req, {
        provider_key: "twilio",
        operation: "connection.test",
        status: result.connected ? "connected" : "skipped",
        latency_ms: result.latency_ms || Date.now() - started,
        error_code: result.connected ? null : result.reason || result.error || null
      });
      res.status(result.connected || result.skipped ? 200 : 502).json(result);
    } catch (error) {
      providerCallLog(req, {
        provider_key: "twilio",
        operation: "connection.test",
        status: "failed",
        latency_ms: Date.now() - started,
        error_code: error.code || error.message?.slice(0, 80) || "twilio_failed"
      });
      res.status(502).json({ connected: false, error: "Twilio connection failed" });
    }
  });

  return router;
}
