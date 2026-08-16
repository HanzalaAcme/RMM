import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createIdempotencyMiddleware } from "../../server/middleware/idempotency.js";
import { redactForAi } from "../../server/ai/pii-redaction.service.js";
import { maskAuditPayload } from "../../server/services/pii-masking.service.js";

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

const aiPayload = redactForAi({
  full_name: "Candidate",
  location: "Dubai",
  workAuth: "Resident visa",
  current_company: "Sensitive Employer",
  skills: ["Node.js"]
});
assert.deepEqual(aiPayload, { skills: ["Node.js"] });

const auditPayload = maskAuditPayload({
  signer_email: "candidate@example.com",
  signerEmail: "candidate@example.com",
  candidate_phone: "+971500000000",
  safe: "retained"
});
assert.deepEqual(auditPayload, {
  signer_email: "[redacted]",
  signerEmail: "[redacted]",
  candidate_phone: "[redacted]",
  safe: "retained"
});

const stored = new Map();
const middleware = createIdempotencyMiddleware({
  lookup: (key) => stored.get(key),
  store: (row) => stored.set(row.key, { ...row, status: "succeeded", response_ref: { tenant: row.req.tenantId } })
});

function request(tenantId, path = "/api/tasks") {
  return {
    method: "POST",
    path,
    baseUrl: "",
    body: {},
    tenantId,
    auth: { user_id: 7 },
    correlationId: "test",
    header: (name) => name === "idempotency-key" ? "shared-key" : null
  };
}

let nextCalls = 0;
middleware(request(1), responseRecorder(), () => { nextCalls += 1; });
middleware(request(2), responseRecorder(), () => { nextCalls += 1; });
middleware(request(1, "/api/offers"), responseRecorder(), () => { nextCalls += 1; });
assert.equal(nextCalls, 3, "tenant and route scopes must not replay each other's responses");
assert.equal(stored.size, 3);

const serverSource = readFileSync(new URL("../../server/index.js", import.meta.url), "utf8");
const vercelSource = readFileSync(new URL("../../vercel.json", import.meta.url), "utf8");
const postgresWorkerSource = readFileSync(new URL("../../server/postgres-worker.js", import.meta.url), "utf8");
const postgresMigrationSource = readFileSync(new URL("../../scripts/postgres-schema.js", import.meta.url), "utf8");
const postgresSchemaSource = readFileSync(new URL("../../server/postgres-schema.sql", import.meta.url), "utf8");
const candidateInterviewSource = readFileSync(new URL("../../src/modules/CandidateAiInterview/index.jsx", import.meta.url), "utf8");
const candidateScreeningSource = readFileSync(new URL("../../src/modules/CandidateAiScreening/index.jsx", import.meta.url), "utf8");
assert.match(serverSource, /process\.env\.NODE_ENV === "test"\s*&& process\.env\.RMM_ENABLE_DEV_AUTH === "true"/);
assert.equal(JSON.parse(vercelSource).env.RMM_ENABLE_DEV_AUTH, "false");
assert.match(postgresWorkerSource, /rejectUnauthorized:\s*true/);
assert.doesNotMatch(postgresWorkerSource, /rejectUnauthorized:\s*false/);
assert.match(postgresMigrationSource, /rejectUnauthorized:\s*true/);
assert.doesNotMatch(postgresMigrationSource, /rejectUnauthorized:\s*false/);
assert.match(postgresSchemaSource, /CREATE TABLE IF NOT EXISTS security_rate_limits/);
assert.match(serverSource, /INSERT INTO security_rate_limits[\s\S]*ON CONFLICT \(rate_key\) DO UPDATE/);
assert.doesNotMatch(serverSource, /const rateBuckets = new Map/);
assert.match(serverSource, /req\.path,[\s\S]*tokens\.status/);
assert.match(serverSource, /app\.get\("\/api\/ai-interview-calls\/:runId\/script"[\s\S]*requirePublicCapability/);
assert.match(serverSource, /RMM_ENABLE_DEMO_HELPERS/);
assert.match(serverSource, /verifyRequiredWebhookSignature/);
assert.match(serverSource, /RMM_STAFF_SESSION_IDLE_SECONDS/);
assert.doesNotMatch(candidateInterviewSource, /\?token=\$\{encodeURIComponent\(capability\)\}/);
assert.doesNotMatch(candidateScreeningSource, /\?token=\$\{encodeURIComponent\(capability\)\}/);
assert.match(candidateInterviewSource, /X-RMM-Capability/);
assert.match(candidateScreeningSource, /X-RMM-Capability/);

console.log("security fix regression checks passed");
