import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const port = 4599;
const dbPath = path.join(mkdtempSync(path.join(os.tmpdir(), "rmm-planner-")), "rmm.sqlite");
process.env.RMM_DB_PATH = dbPath;
process.env.RMM_SEED_DEMO = "true";
process.env.PORT = String(port);

const { getDb, insert, nowIso } = await import("../db.js");
const db = getDb();
const tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
const admin = db.prepare(`
  SELECT u.id
  FROM users u
  JOIN user_roles ur ON ur.user_id = u.id
  JOIN roles r ON r.id = ur.role_id
  WHERE u.tenant_id = ? AND r.name = 'Admin'
  LIMIT 1
`).get(tenant.id);
assert.ok(admin?.id, "demo seed should include an admin");

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

const token = "planner-regression-session";
insert(db, "user_sessions", {
  tenant_id: tenant.id,
  actor_type: "staff",
  user_id: admin.id,
  candidate_id: null,
  session_token_hash: sha256(token),
  device_hash: "planner-device",
  ip_hash: "planner-ip",
  user_agent_hash: "planner-agent",
  status: "active",
  issued_at: nowIso(),
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  revoked_at: null,
  last_seen_at: nowIso()
});

const child = spawn(process.execPath, ["--no-warnings", "server/index.js"], {
  cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
  env: { ...process.env, RMM_DB_PATH: dbPath, RMM_SEED_DEMO: "true", PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"]
});

const headers = { cookie: `rmm_session=${encodeURIComponent(token)}`, "content-type": "application/json" };

try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("API did not start for planner regression test")), 8000);
    child.stdout.on("data", (chunk) => {
      if (String(chunk).includes("ACME RMM API running")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on("data", (chunk) => {
      const text = String(chunk);
      if (text.includes("EADDRINUSE")) {
        clearTimeout(timer);
        reject(new Error(text));
      }
    });
  });

  const planner = await fetch(`http://127.0.0.1:${port}/api/planner`, { headers });
  assert.equal(planner.status, 200, "planner should load for admin");
  const plannerBody = await planner.json();
  assert.ok(plannerBody.tasks.length >= 1, "planner should include task rows");
  assert.ok(plannerBody.events.some((event) => event.event_type === "Interview"), "calendar should derive interview events");
  assert.ok(plannerBody.timeline.length >= 1, "planner should include timeline rows");

  const req = db.prepare("SELECT id FROM requisitions WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
  const application = db.prepare("SELECT id, candidate_id, requisition_id FROM applications WHERE tenant_id = ? ORDER BY score DESC LIMIT 1").get(tenant.id);
  assert.ok(req?.id && application?.id, "demo data should include requisition and application");

  const taskCreate = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title: "Planner regression follow-up",
      task_type: "Candidate follow-up",
      priority: "High",
      due_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      related_entity_type: "requisition",
      related_entity_id: req.id
    })
  });
  assert.equal(taskCreate.status, 201, "task creation should persist");
  const createdTask = (await taskCreate.json()).task;

  const calendar = await fetch(`http://127.0.0.1:${port}/api/calendar`, { headers });
  assert.equal(calendar.status, 200, "calendar should load");
  const calendarBody = await calendar.json();
  assert.ok(calendarBody.events.some((event) => event.source_id === `task:${createdTask.id}`), "created task should appear as calendar event");

  const completed = await fetch(`http://127.0.0.1:${port}/api/tasks/${createdTask.id}/complete`, { method: "POST", headers, body: "{}" });
  assert.equal(completed.status, 200, "task completion should work");
  assert.equal((await completed.json()).task.status, "Completed");

  const meetingCreate = await fetch(`http://127.0.0.1:${port}/api/meetings`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title: "Planner regression interview",
      meeting_type: "Interview planning",
      start_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      duration_minutes: 45,
      candidate_id: application.candidate_id,
      requisition_id: application.requisition_id,
      application_id: application.id,
      agenda: "Confirm interview slot from planner."
    })
  });
  assert.equal(meetingCreate.status, 201, "meeting creation should persist");
  const meeting = (await meetingCreate.json()).meeting;
  assert.ok(meeting.meeting_url, "local meeting provider should generate a URL");
  const interview = db.prepare("SELECT id FROM interviews WHERE application_id = ? ORDER BY id DESC LIMIT 1").get(application.id);
  assert.ok(interview?.id, "interview-type planner meeting should reuse interview workflow");

  const cvOptimizer = await fetch(`http://127.0.0.1:${port}/api/requisitions/${req.id}/cv-optimizer`, {
    method: "POST",
    headers,
    body: JSON.stringify({ minimum_shortlist_score: 70 })
  });
  assert.equal(cvOptimizer.status, 201, "CV optimizer should run");
  const optimizerBody = await cvOptimizer.json();
  assert.ok(optimizerBody.parameters, "CV optimizer should include parameters for UI renderer");
  assert.ok(Array.isArray(optimizerBody.source_mix), "CV optimizer should include source mix");
  assert.ok(Array.isArray(optimizerBody.stage_mix), "CV optimizer should include stage mix");
  assert.ok(Array.isArray(optimizerBody.top_candidates), "CV optimizer should include ranked candidates");

  console.log("Planner and CV optimizer regression checks passed");
} finally {
  child.kill();
}
