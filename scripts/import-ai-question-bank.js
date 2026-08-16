import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDb, insert, json, nowIso, update } from "../server/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const defaultSource = path.join(rootDir, "server", "data", "ai-question-bank.json");

function argValue(name, fallback = null) {
  const prefix = `${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

function normalizeText(value, fallback = "") {
  return String(value ?? fallback).trim();
}

function normalizeDifficulty(value) {
  const normalized = normalizeText(value, "medium").toLowerCase();
  if (["easy", "medium", "hard"].includes(normalized)) return normalized;
  return "medium";
}

function readPayload(filePath) {
  const raw = readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.questions)) {
    throw new Error(`Question-bank payload must contain a questions array: ${filePath}`);
  }
  return parsed;
}

const sourcePath = path.resolve(argValue("--source", defaultSource));
const tenantId = Number(argValue("--tenant", process.env.RMM_TENANT_ID || 1));
const replace = process.argv.includes("--replace");
const payload = readPayload(sourcePath);
const db = getDb();
const createdAt = nowIso();
let inserted = 0;
let updated = 0;
let skipped = 0;

if (!Number.isFinite(tenantId) || tenantId <= 0) {
  throw new Error(`Invalid tenant id: ${tenantId}`);
}

const tenant = db.prepare("SELECT id FROM tenants WHERE id = ?").get(tenantId);
if (!tenant) {
  throw new Error(`Tenant ${tenantId} does not exist. Install or seed the tenant before importing the question bank.`);
}

db.exec("BEGIN");
try {
  if (replace || payload.replace) {
    db.prepare("UPDATE ai_interview_question_bank SET active = 0, updated_at = ? WHERE tenant_id = ?").run(createdAt, tenantId);
  }

  for (const entry of payload.questions) {
    const roleTitle = normalizeText(entry.role_title);
    const skillTheme = normalizeText(entry.skill_theme, "General technical screening");
    const question = normalizeText(entry.question);
    const answerKey = normalizeText(entry.answer_key, "Evaluate against the supplied role rubric and require human review.");
    if (!roleTitle || !question) {
      skipped += 1;
      continue;
    }
    const existing = db.prepare(`
      SELECT id
      FROM ai_interview_question_bank
      WHERE tenant_id = ?
        AND lower(role_title) = lower(?)
        AND lower(skill_theme) = lower(?)
        AND lower(question) = lower(?)
      LIMIT 1
    `).get(tenantId, roleTitle, skillTheme, question);
    const values = {
      role_title: roleTitle,
      skill_theme: skillTheme,
      difficulty: normalizeDifficulty(entry.difficulty),
      question,
      answer_key: answerKey,
      rubric_json: json({
        scale: "1-5",
        dimensions: ["technical_depth", "practical_delivery", "communication_clarity"],
        human_review_required: true,
        ...(entry.rubric || {})
      }),
      source_ref: normalizeText(entry.source_ref, payload.source_ref || "ACME technical screening question bank"),
      active: entry.active === false ? 0 : 1,
      updated_at: createdAt
    };
    if (existing) {
      update(db, "ai_interview_question_bank", values, "id = ? AND tenant_id = ?", [existing.id, tenantId]);
      updated += 1;
    } else {
      insert(db, "ai_interview_question_bank", {
        tenant_id: tenantId,
        ...values,
        created_at: createdAt
      });
      inserted += 1;
    }
  }
  db.exec("COMMIT");
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}

const summary = db.prepare(`
  SELECT COUNT(*) AS active_questions, COUNT(DISTINCT role_title) AS roles_covered
  FROM ai_interview_question_bank
  WHERE tenant_id = ? AND active = 1
`).get(tenantId);

const bySource = db.prepare(`
  SELECT
    CASE
      WHEN instr(source_ref, '::') > 0 THEN substr(source_ref, 1, instr(source_ref, '::') - 1)
      ELSE source_ref
    END AS source,
    COUNT(*) AS questions,
    COUNT(DISTINCT role_title) AS roles
  FROM ai_interview_question_bank
  WHERE tenant_id = ? AND active = 1
  GROUP BY source
  ORDER BY source
`).all(tenantId);

console.log(JSON.stringify({
  source: sourcePath,
  tenant_id: tenantId,
  inserted,
  updated,
  skipped,
  active_questions: Number(summary.active_questions || 0),
  roles_covered: Number(summary.roles_covered || 0),
  by_source: bySource
}, null, 2));
