import assert from "node:assert/strict";
import { createServer } from "node:http";
import express from "express";
import { createRecruitmentServicesRouter } from "../modules/recruitment-services/index.js";
import { recruitmentServicesFlagSnapshot } from "../modules/recruitment-services/shared/feature-flags.js";

const originalEnv = {
  RECRUITMENT_SERVICES_ENABLED: process.env.RECRUITMENT_SERVICES_ENABLED,
  SERVICES_CLIENT_PORTAL_ENABLED: process.env.SERVICES_CLIENT_PORTAL_ENABLED
};

function requireStaff(req, _res, next) {
  req.auth = { role: "Admin", actor_type: "staff" };
  next();
}

function apiSuccess(req, data) {
  return { success: true, data, correlation_id: req.correlationId || "test" };
}

function apiError(req, code, message, extra = {}) {
  return { success: false, error: { code, message, ...extra }, correlation_id: req.correlationId || "test" };
}

async function withServer(callback) {
  const app = express();
  app.use("/api/recruitment-services", createRecruitmentServicesRouter({ requireStaff, apiSuccess, apiError }));
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await callback(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

try {
  process.env.RECRUITMENT_SERVICES_ENABLED = "false";
  process.env.SERVICES_CLIENT_PORTAL_ENABLED = "true";
  assert.equal(recruitmentServicesFlagSnapshot().SERVICES_CLIENT_PORTAL_ENABLED, true);

  await withServer(async (baseUrl) => {
    const statusResponse = await fetch(`${baseUrl}/api/recruitment-services/status`);
    assert.equal(statusResponse.status, 200);
    const status = await statusResponse.json();
    assert.equal(status.data.enabled, false);
    assert.equal(status.data.flags.SERVICES_CLIENT_PORTAL_ENABLED, true);

    const disabledDashboard = await fetch(`${baseUrl}/api/recruitment-services/dashboard`);
    assert.equal(disabledDashboard.status, 403);
    const disabledPayload = await disabledDashboard.json();
    assert.equal(disabledPayload.error.code, "RECRUITMENT_SERVICES_DISABLED");
  });

  process.env.RECRUITMENT_SERVICES_ENABLED = "true";
  await withServer(async (baseUrl) => {
    const dashboardResponse = await fetch(`${baseUrl}/api/recruitment-services/dashboard`);
    assert.equal(dashboardResponse.status, 200);
    const dashboard = await dashboardResponse.json();
    assert.equal(dashboard.data.boundaries.internal_recruitment_preserved, true);
    assert.equal(dashboard.data.boundaries.duplicate_recruitment_engine_created, false);
    assert.ok(dashboard.data.workstreams.length >= 8);
  });

  console.log("Recruitment Services shell checks passed");
} finally {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

