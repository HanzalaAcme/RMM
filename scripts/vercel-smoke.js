const productionMode = process.argv.includes("--production");
process.env.NODE_ENV = "test";
process.env.RMM_DB_DRIVER = "postgres";
process.env.RMM_TEST_SCHEMA = `vercel-smoke-${productionMode ? "production" : "preview"}-${process.pid}`;

if (productionMode) {
  process.env.RMM_VERCEL_DEMO = "false";
  process.env.RMM_SEED_DEMO = "false";
  process.env.RMM_ENABLE_DEV_AUTH = process.env.RMM_ENABLE_DEV_AUTH || "true";
} else {
  process.env.RMM_VERCEL_DEMO = "true";
  process.env.RMM_SEED_DEMO = "true";
  process.env.RMM_ENABLE_DEV_AUTH = "true";
}

process.env.RMM_OUTBOX_WORKER = "false";
process.env.RMM_DISABLE_RATE_LIMITS = "true";
process.env.RMM_SUPPRESS_LISTEN = "true";

const { default: app } = await import("../server/index.js");

const server = app.listen(0, "127.0.0.1");

function listenAddress() {
  return new Promise((resolve) => {
    server.once("listening", () => resolve(server.address()));
  });
}

async function closeServer() {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function assertOk(response, label) {
  if (response.ok) return response;
  const body = await response.text().catch(() => "");
  throw new Error(`${label} failed with ${response.status}: ${body.slice(0, 300)}`);
}

const address = await listenAddress();
const baseUrl = `http://127.0.0.1:${address.port}`;

try {
  await assertOk(await fetch(`${baseUrl}/api/health`), "health");

  const login = await assertOk(await fetch(`${baseUrl}/api/auth/staff/dev-login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "admin.aisha@acme.example" })
  }), "staff dev login");
  const cookie = login.headers.get("set-cookie")?.split(";")[0] || "";

  await assertOk(await fetch(`${baseUrl}/api/integrations`, {
    headers: { cookie }
  }), "integrations");

  await assertOk(await fetch(`${baseUrl}/api/recruitment-services/status`, {
    headers: { cookie }
  }), "recruitment services");

  console.log("Vercel smoke check passed.");
} finally {
  await closeServer();
}
