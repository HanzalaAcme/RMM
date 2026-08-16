import { defineConfig, devices } from "@playwright/test";
import os from "node:os";
import path from "node:path";

const apiPort = Number(process.env.PW_API_PORT || 4151);
const webPort = Number(process.env.PW_WEB_PORT || 5174);
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const webOrigin = `http://127.0.0.1:${webPort}`;
const e2eSchemaIdentity = process.env.PW_RMM_TEST_SCHEMA || path.join(os.tmpdir(), "acme-rmm-playwright-postgres");

process.env.NODE_ENV = "test";
process.env.RMM_DB_DRIVER = "postgres";
process.env.RMM_TEST_SCHEMA = e2eSchemaIdentity;
// The Playwright worker imports server/db.js for fixture setup. It must attach
// to the API-owned schema without recreating or reseeding it.
process.env.RMM_TEST_RESET = "false";
process.env.RMM_SEED_DEMO = "false";
process.env.RMM_DISABLE_RATE_LIMITS = "true";
process.env.PW_API_ORIGIN = apiOrigin;
process.env.PW_WEB_ORIGIN = webOrigin;

export default defineConfig({
  testDir: "./tests/e2e",
  // Authenticated PostgreSQL-backed routes can legitimately exceed the old
  // 30-second SQLite-era test budget when the test database is remote.
  timeout: 180_000,
  expect: { timeout: 60_000 },
  workers: 1,
  use: {
    baseURL: webOrigin,
    trace: "retain-on-failure"
  },
  webServer: [
    {
      command: "npm run dev:api",
      env: {
        NODE_ENV: "test",
        PORT: String(apiPort),
        RMM_DB_DRIVER: "postgres",
        RMM_TEST_SCHEMA: e2eSchemaIdentity,
        RMM_TEST_RESET: "true",
        RMM_SEED_DEMO: "true",
        RMM_DISABLE_RATE_LIMITS: "true",
        RMM_ALLOWED_ORIGINS: `${webOrigin},http://localhost:${webPort}`
      },
      url: `${apiOrigin}/api/health`,
      reuseExistingServer: false,
      // PostgreSQL test isolation recreates and seeds the complete enterprise
      // schema before the API becomes healthy. Remote Neon/RDS connections can
      // legitimately take longer than the old SQLite startup window.
      timeout: 300_000
    },
    {
      command: `npm run dev:web -- --host 127.0.0.1 --port ${webPort} --strictPort`,
      env: { VITE_API_BASE: apiOrigin },
      url: webOrigin,
      reuseExistingServer: false,
      timeout: 60_000
    }
  ],
  projects: [
    { name: "desktop-1920", use: { ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 } } },
    { name: "desktop-1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "desktop-1280", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "tablet-1024", use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 } } },
    { name: "tablet-768", use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 } } },
    { name: "mobile-390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }
  ]
});
