import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer } from "node:http";

// Set DATABASE_URL to a provisioned test database, as in the PostgreSQL CI service.
// Require an explicit value before imports can load a developer's .env files.
assert.ok(process.env.DATABASE_URL, "DATABASE_URL must explicitly point to a provisioned PostgreSQL test database.");

process.env.NODE_ENV = "test";
process.env.RMM_DB_DRIVER = "postgres";
process.env.RMM_TEST_SCHEMA = `client_registration_${process.pid}_${crypto.randomUUID()}`;
process.env.RMM_TEST_RESET = "true";
process.env.RMM_RUNTIME_MIGRATIONS = "true";
process.env.RMM_SEED_DEMO = "true";
process.env.RMM_SUPPRESS_LISTEN = "true";
process.env.RMM_OUTBOX_WORKER = "false";
process.env.RMM_ALLOWED_ORIGINS = "http://127.0.0.1:5173";
process.env.EMAIL_PROVIDER = "sendgrid";
process.env.SENDGRID_API_KEY = "registration-test-synthetic-sendgrid-key";
process.env.EMAIL_FROM = "registration-test@example.com";
// Empty values prevent dotenv from loading real SMTP settings as a fallback.
process.env.SMTP_HOST = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";
// The outbox publisher uses the AWS SDK, not fetch, so disable it explicitly.
process.env.SQS_OUTBOX_QUEUE_URL = "";

const expectedSchema = `rmm_test_${crypto.createHash("sha256").update(process.env.RMM_TEST_SCHEMA).digest("hex").slice(0, 16)}`;
const originalFetch = globalThis.fetch;
const outgoingEmails = [];
const blockedRequests = [];
let baseUrl;
let db;
let server;

globalThis.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.href === "https://api.sendgrid.com/v3/mail/send") {
    assert.equal(options.method, "POST");
    assert.equal(new Headers(options.headers).get("authorization"), `Bearer ${process.env.SENDGRID_API_KEY}`);
    outgoingEmails.push(JSON.parse(options.body));
    return new Response(null, { status: 202, headers: { "x-message-id": "synthetic-registration-email" } });
  }
  if (baseUrl && url.origin === baseUrl && url.pathname.startsWith("/api/")) {
    // Do not let redirects turn a permitted loopback request into external traffic.
    return originalFetch(input, { ...options, redirect: "error" });
  }
  blockedRequests.push(url.origin);
  throw new Error("Unexpected network request blocked by client registration test");
};

async function post(route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  return { status: response.status, payload: await response.json() };
}

try {
  const { getDb } = await import("../db.js");
  db = getDb();
  assert.equal(db.prepare("SELECT current_schema() AS schema").get().schema, expectedSchema);
  assert.ok(db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get()?.id, "demo seed should provide the registration tenant");
  const { default: app } = await import("../index.js");
  server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const account = {
    contact: {
      full_name: "Registration Test Owner",
      email: "registration.owner@example.com",
      role: "Hiring Manager",
      password: "SyntheticRegistration123!"
    },
    company: {
      name: "Registration Test Company",
      industry: "Technology",
      country: "United Arab Emirates"
    }
  };
  const registered = await post("/api/client-portal/accounts", account);
  assert.equal(registered.status, 201, JSON.stringify(registered.payload));
  assert.equal(registered.payload.data.client.status, "Pending Approval");
  assert.equal(registered.payload.data.client.portal_credential_status, "pending_verification");
  assert.equal(registered.payload.data.verification_delivery.sent, true);
  assert.equal(registered.payload.data.verification_delivery.provider, "sendgrid");

  const verificationEmails = outgoingEmails.filter((email) => email.subject === "Verify your ACME Global Hub client email");
  assert.equal(verificationEmails.length, 1, "registration should send exactly one verification email");
  const verificationEmail = verificationEmails[0];
  assert.deepEqual(verificationEmail.personalizations, [{ to: [{ email: account.contact.email }] }]);
  assert.equal(verificationEmail.from.email, process.env.EMAIL_FROM);
  const text = verificationEmail.content.find((part) => part.type === "text/plain")?.value;
  const html = verificationEmail.content.find((part) => part.type === "text/html")?.value;
  assert.ok(text, "verification email should contain a plain-text body");
  assert.ok(html, "verification email should contain an HTML body");
  const textLinks = (text.match(/https?:\/\/[^\s<>"']+/g) || []).map((link) => new URL(link));
  const verificationLinks = textLinks.filter((link) => link.searchParams.get("view") === "verify-email");
  assert.equal(verificationLinks.length, 1, "plain text should include the verification URL");
  const verificationUrl = verificationLinks[0];
  assert.equal(verificationUrl.origin, process.env.RMM_ALLOWED_ORIGINS);
  assert.equal(verificationUrl.pathname, "/client-register");
  const token = verificationUrl.searchParams.get("token");
  assert.ok(token && token.length >= 20, "verification URL should carry an actionable token");
  const htmlLinks = Array.from(html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi), (match) => match[1].replaceAll("&amp;", "&"));
  assert.ok(htmlLinks.includes(verificationUrl.href), "HTML must link to the same token URL as the plain-text email");

  const credentials = { email: account.contact.email, password: account.contact.password };
  const beforeVerification = await post("/api/client-portal/login", credentials);
  assert.equal(beforeVerification.status, 403);
  assert.equal(beforeVerification.payload.error.code, "CLIENT_EMAIL_VERIFICATION_REQUIRED");

  // Use the token delivered in the email, rather than reading or fabricating it in the database.
  const verified = await post("/api/client-portal/verify-email", { token });
  assert.equal(verified.status, 200, JSON.stringify(verified.payload));
  const verificationAudit = db.prepare("SELECT tenant_id FROM audit_logs WHERE entity = ? AND entity_id = ? AND action = ?").get("service_client", registered.payload.data.client.id, "client.email_verified");
  assert.equal(verificationAudit?.tenant_id, registered.payload.data.client.tenant_id, "verification audit must use the validated token's tenant");
  const reusedToken = await post("/api/client-portal/verify-email", { token });
  assert.equal(reusedToken.status, 400, "verification tokens remain single-use");
  assert.equal(reusedToken.payload.error.code, "CLIENT_VERIFY_TOKEN_INVALID");
  const afterVerification = await post("/api/client-portal/login", credentials);
  assert.equal(afterVerification.status, 200, JSON.stringify(afterVerification.payload));
  assert.equal(afterVerification.payload.data.access, "pending_approval");
  assert.equal(afterVerification.payload.data.client.id, registered.payload.data.client.id);
  assert.equal(afterVerification.payload.data.client.status, "Pending Approval", "email verification must not approve the account");
  assert.equal(afterVerification.payload.data.client.portal_credential_status, "active");

  const emailCount = outgoingEmails.length;
  const duplicate = await post("/api/client-portal/accounts", {
    ...account,
    contact: { ...account.contact, email: account.contact.email.toUpperCase() }
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.payload.error.code, "CLIENT_PORTAL_ACCOUNT_EXISTS");
  assert.equal(outgoingEmails.length, emailCount, "duplicate registration must not send more emails");
  assert.deepEqual(blockedRequests, [], "registration should not attempt any unexpected external request");
  console.log("Client registration, verification email, and pending-approval login regression checks passed");
} finally {
  try {
    if (server?.listening) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (db) await db.close();
  }
}
