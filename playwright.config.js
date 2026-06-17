import { defineConfig, devices } from "@playwright/test";
import os from "node:os";
import path from "node:path";

const apiPort = Number(process.env.PW_API_PORT || 4151);
const webPort = Number(process.env.PW_WEB_PORT || 5174);
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const webOrigin = `http://127.0.0.1:${webPort}`;
const e2eDbPath = process.env.PW_RMM_DB_PATH || path.join(os.tmpdir(), "acme-rmm-playwright.sqlite");

process.env.RMM_DB_PATH = e2eDbPath;
process.env.RMM_SEED_DEMO = "true";
process.env.RMM_DISABLE_RATE_LIMITS = "true";
process.env.PW_API_ORIGIN = apiOrigin;
process.env.PW_WEB_ORIGIN = webOrigin;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  expect: { timeout: 8_000 },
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
        RMM_DB_PATH: e2eDbPath,
        RMM_SEED_DEMO: "true",
        RMM_DISABLE_RATE_LIMITS: "true",
        RMM_ALLOWED_ORIGINS: `${webOrigin},http://localhost:${webPort}`
      },
      url: `${apiOrigin}/api/health`,
      reuseExistingServer: false,
      timeout: 15_000
    },
    {
      command: `npm run dev:web -- --host 127.0.0.1 --port ${webPort} --strictPort`,
      env: { VITE_API_BASE: apiOrigin },
      url: webOrigin,
      reuseExistingServer: false,
      timeout: 15_000
    }
  ],
  projects: [
    { name: "desktop-1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "desktop-1280", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "tablet-1024", use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 } } },
    { name: "tablet-768", use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 } } },
    { name: "mobile-390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }
  ]
});
