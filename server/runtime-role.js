const VALID_ROLES = new Set(["combined", "public", "private", "worker"]);

const PUBLIC_API_PREFIXES = [
  "/api/client-portal/",
  "/api/careers/",
  "/api/candidate/",
  "/api/auth/candidate/",
  "/api/ai-interview-calls/",
  "/api/webhooks/"
];

const PUBLIC_API_EXACT = new Set(["/api/auth/csrf"]);

export function resolveRuntimeRole(env = process.env) {
  const role = String(env.RMM_RUNTIME_ROLE || "combined").trim().toLowerCase();
  if (!VALID_ROLES.has(role)) {
    throw new Error("RMM_RUNTIME_ROLE must be combined, public, private, or worker.");
  }
  if (env.RMM_AWS_NATIVE_ONLY === "true" && role === "combined") {
    throw new Error("AWS native deployment requires an explicit public, private, or worker runtime role.");
  }
  if (env.RMM_AWS_NATIVE_ONLY === "true") {
    const expected = {
      NODE_ENV: "production",
      AWS_REGION: "eu-west-1",
      RMM_DB_DRIVER: "postgres",
      PGSSL: "true",
      DOCUMENT_STORAGE_PROVIDER: "s3",
      AI_PROVIDER: "bedrock",
      BEDROCK_ENABLED: "true",
      EMAIL_PROVIDER: "ses"
    };
    for (const [name, value] of Object.entries(expected)) {
      if (env[name] !== value) throw new Error(`AWS native deployment requires ${name}=${value}.`);
    }
    for (const name of ["DATABASE_URL", "S3_DOCUMENT_BUCKET", "BEDROCK_MODEL_ID", "BEDROCK_RESUME_MODEL_ID", "SQS_OUTBOX_QUEUE_URL", "EVENTBRIDGE_BUS_NAME", "EMAIL_FROM", "RMM_CSRF_SECRET", "RMM_LINK_SIGNING_SECRET", "RMM_SETUP_TOKEN", "RMM_WEBHOOK_SECRET"]) {
      if (!env[name] || /(replace-with|your_|change-me)/i.test(String(env[name]))) {
        throw new Error(`AWS native deployment requires a configured ${name}.`);
      }
    }
    if (env.SAGEMAKER_ENABLED === "true" && (!env.SAGEMAKER_ENDPOINT_NAME || /(replace-with|your_|change-me)/i.test(env.SAGEMAKER_ENDPOINT_NAME))) {
      throw new Error("AWS native deployment requires SAGEMAKER_ENDPOINT_NAME when SageMaker scoring is enabled.");
    }
    if (env.TRANSCRIBE_ENABLED === "true" && (!env.TRANSCRIBE_OUTPUT_BUCKET || /(replace-with|your_|change-me)/i.test(env.TRANSCRIBE_OUTPUT_BUCKET))) {
      throw new Error("AWS native deployment requires TRANSCRIBE_OUTPUT_BUCKET when Transcribe is enabled.");
    }
    if (env.RMM_SEED_DEMO === "true" || env.RMM_ENABLE_DEV_AUTH === "true" || env.RMM_ENABLE_HEADER_SESSION === "true") {
      throw new Error("AWS native deployment cannot enable demo seeding or development authentication.");
    }
  }
  return role;
}

export function allowsRuntimeRequest(role, requestPath) {
  const path = String(requestPath || "").split("?")[0];
  if (role === "combined" || role === "private") return true;
  if (path === "/api/health" || path === "/api/ready") return true;
  if (role === "worker") return false;
  if (path === "/login" || path === "/setup" || path === "/app" || path.startsWith("/app/")) return false;
  if (!path.startsWith("/api/")) return true;
  return PUBLIC_API_EXACT.has(path)
    || PUBLIC_API_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function runtimeRoleMiddleware(role) {
  return (req, res, next) => {
    if (allowsRuntimeRequest(role, req.path)) return next();
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found" } });
  };
}
