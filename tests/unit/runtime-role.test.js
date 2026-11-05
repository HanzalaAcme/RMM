import assert from "node:assert/strict";
import { allowsRuntimeRequest, resolveRuntimeRole, runtimeRoleMiddleware } from "../../server/runtime-role.js";

assert.equal(resolveRuntimeRole({}), "combined");
assert.equal(resolveRuntimeRole({ RMM_RUNTIME_ROLE: " Public " }), "public");
assert.throws(() => resolveRuntimeRole({ RMM_RUNTIME_ROLE: "other" }), /RMM_RUNTIME_ROLE/);
assert.throws(() => resolveRuntimeRole({ RMM_AWS_NATIVE_ONLY: "true" }), /explicit/);
const awsNativeEnv = {
  RMM_AWS_NATIVE_ONLY: "true",
  RMM_RUNTIME_ROLE: "public",
  NODE_ENV: "production",
  AWS_REGION: "eu-west-1",
  RMM_DB_DRIVER: "postgres",
  PGSSL: "true",
  DOCUMENT_STORAGE_PROVIDER: "s3",
  AI_PROVIDER: "bedrock",
  BEDROCK_ENABLED: "true",
  EMAIL_PROVIDER: "ses",
  DATABASE_URL: "postgresql://db.example.invalid/rmm",
  S3_DOCUMENT_BUCKET: "rmm-documents",
  BEDROCK_MODEL_ID: "approved-model",
  BEDROCK_RESUME_MODEL_ID: "approved-resume-model",
  SQS_OUTBOX_QUEUE_URL: "https://sqs.eu-west-1.amazonaws.com/123/rmm",
  EVENTBRIDGE_BUS_NAME: "rmm-events",
  EMAIL_FROM: "verified@example.com",
  RMM_CSRF_SECRET: "test-csrf-secret",
  RMM_LINK_SIGNING_SECRET: "test-link-signing-secret",
  RMM_SETUP_TOKEN: "test-setup-token",
  RMM_WEBHOOK_SECRET: "test-webhook-secret"
};
assert.equal(resolveRuntimeRole(awsNativeEnv), "public");
assert.throws(() => resolveRuntimeRole({ ...awsNativeEnv, AWS_REGION: "me-south-1" }), /AWS_REGION/);
assert.throws(() => resolveRuntimeRole({ ...awsNativeEnv, S3_DOCUMENT_BUCKET: "replace-with-bucket" }), /S3_DOCUMENT_BUCKET/);
assert.throws(() => resolveRuntimeRole({ ...awsNativeEnv, RMM_LINK_SIGNING_SECRET: "" }), /RMM_LINK_SIGNING_SECRET/);
assert.throws(() => resolveRuntimeRole({ ...awsNativeEnv, SAGEMAKER_ENABLED: "true" }), /SAGEMAKER_ENDPOINT_NAME/);
assert.throws(() => resolveRuntimeRole({ ...awsNativeEnv, RMM_SEED_DEMO: "true" }), /demo seeding/);

for (const role of ["public", "private", "worker"]) {
  assert.equal(allowsRuntimeRequest(role, "/api/health"), true);
  assert.equal(allowsRuntimeRequest(role, "/api/ready"), true);
}

for (const path of [
  "/api/client-portal/login",
  "/api/client-portal/register",
  "/api/auth/csrf",
  "/api/auth/candidate/start",
  "/api/careers/jobs",
  "/api/candidate/ai-screening/123",
  "/api/webhooks/job-applications/linkedin"
]) {
  assert.equal(allowsRuntimeRequest("public", path), true, `${path} must be reachable on the public task`);
}

for (const path of [
  "/api/auth/staff/password-login",
  "/api/auth/refresh",
  "/api/auth/logout",
  "/api/auth/admin/impersonate",
  "/api/bootstrap",
  "/api/recruitment-services/clients",
  "/api/setup/tenant",
  "/api/candidates"
]) {
  assert.equal(allowsRuntimeRequest("public", path), false, `${path} must stay off the public task`);
  assert.equal(allowsRuntimeRequest("worker", path), false, `${path} must stay off the worker task`);
  assert.equal(allowsRuntimeRequest("private", path), true);
}

assert.equal(allowsRuntimeRequest("worker", "/client-register"), false);
assert.equal(allowsRuntimeRequest("public", "/client-register"), true);
assert.equal(allowsRuntimeRequest("public", "/app/command"), false);
assert.equal(allowsRuntimeRequest("public", "/login"), false);

let nextCalled = false;
let rejectedStatus = null;
const middleware = runtimeRoleMiddleware("public");
middleware({ path: "/api/bootstrap" }, {
  status(code) {
    rejectedStatus = code;
    return this;
  },
  json(body) {
    assert.equal(body.error.code, "NOT_FOUND");
  }
}, () => { nextCalled = true; });
assert.equal(rejectedStatus, 404);
assert.equal(nextCalled, false);

console.log("Runtime role isolation checks passed");
