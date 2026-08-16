import express from "express";
import { z } from "zod";
import {
  calculateInterviewPriority,
  DEFAULT_INTERVIEW_PRIORITY_WEIGHTS,
  INTERVIEW_PRIORITY_FORMULA_VERSION,
  rowToPriority
} from "../services/ai/interview-priority.service.js";

const prioritizeSchema = z.object({
  requisition_id: z.coerce.number().optional(),
  department_id: z.coerce.number().optional(),
  recruiter_id: z.coerce.number().optional(),
  location: z.string().trim().optional(),
  maximum_candidates: z.coerce.number().int().min(1).max(200).optional().default(100)
});

const listSchema = z.object({
  category: z.string().optional(),
  requisition_id: z.coerce.number().optional(),
  recruiter_id: z.coerce.number().optional(),
  sort: z.enum(["score", "generated", "candidate"]).optional().default("score"),
  page: z.coerce.number().int().min(1).optional().default(1),
  page_size: z.coerce.number().int().min(1).max(100).optional().default(25)
});

const overrideSchema = z.object({
  override_category: z.enum(["Critical", "High", "Standard", "Low", "Review required"]),
  reason: z.string().trim().min(8).max(1000)
});

export function createInterviewPriorityRouter({
  all,
  one,
  insert,
  update,
  json,
  nowIso,
  tenantId,
  actorId,
  roleFromReq,
  requireStaff,
  requireRole,
  audit,
  enqueue,
  recordAiUsage
}) {
  const router = express.Router();
  const salesRole = "Sales - Business Development Manager";
  const readRole = requireRole("Admin", "TA Lead", "Recruiter", salesRole, "Hiring Manager", "Interviewer");
  const runRole = requireRole("Admin", "TA Lead", "Recruiter", salesRole);
  const overrideRole = requireRole("Admin", "TA Lead", "Recruiter", salesRole);

  function salesScope(req, requisitionAlias) {
    if (roleFromReq?.(req) !== salesRole) return { sql: "", params: [] };
    const userId = actorId(req);
    if (!userId) return { sql: " AND 1 = 0", params: [] };
    const actor = one("SELECT email FROM users WHERE id = ? AND tenant_id = ?", userId, tenantId());
    const email = String(actor?.email || "").trim().toLowerCase();
    return {
      sql: `
        AND EXISTS (
          SELECT 1
          FROM service_requirements sr_priority_scope
          JOIN service_clients sc_priority_scope
            ON sc_priority_scope.id = sr_priority_scope.service_client_id
           AND sc_priority_scope.tenant_id = sr_priority_scope.tenant_id
          WHERE sr_priority_scope.tenant_id = ${requisitionAlias}.tenant_id
            AND sr_priority_scope.requisition_id = ${requisitionAlias}.id
            AND (
              CAST(json_extract(sc_priority_scope.metadata_json, '$.account_owner_user_id') AS TEXT) = CAST(? AS TEXT)
              OR CAST(json_extract(sc_priority_scope.metadata_json, '$.sales_owner_user_id') AS TEXT) = CAST(? AS TEXT)
              OR lower(COALESCE(json_extract(sc_priority_scope.metadata_json, '$.account_owner_email'), '')) = ?
              OR lower(COALESCE(json_extract(sc_priority_scope.metadata_json, '$.sales_owner_email'), '')) = ?
              OR EXISTS (
                SELECT 1
                FROM service_client_submissions scsub_priority_scope
                WHERE scsub_priority_scope.tenant_id = sr_priority_scope.tenant_id
                  AND scsub_priority_scope.service_requirement_id = sr_priority_scope.id
                  AND scsub_priority_scope.submitted_by = ?
              )
            )
        )
      `,
      params: [userId, userId, email, email, userId]
    };
  }

  function applicationRows(req, filters = {}) {
    const params = [tenantId()];
    const clauses = ["a.tenant_id = ?"];
    const scope = salesScope(req, "r");
    if (filters.requisition_id) {
      clauses.push("r.id = ?");
      params.push(filters.requisition_id);
    }
    if (filters.department_id) {
      clauses.push("p.department_id = ?");
      params.push(filters.department_id);
    }
    if (filters.recruiter_id) {
      clauses.push("r.recruiter_id = ?");
      params.push(filters.recruiter_id);
    }
    if (filters.location) {
      clauses.push("(LOWER(l.city) LIKE ? OR LOWER(l.country) LIKE ?)");
      params.push(`%${filters.location.toLowerCase()}%`, `%${filters.location.toLowerCase()}%`);
    }
    params.push(...scope.params, filters.maximum_candidates || 100);
    return all(`
      SELECT a.*, c.full_name, c.notice_period_days, c.consent_flag, c.skills_json AS candidate_skills_json,
             c.profile_json AS candidate_profile_json, c.last_activity_at, c.work_auth,
             r.id AS req_id, r.req_code, r.required_skills_json AS req_required_skills_json,
             r.sla_days, r.created_at AS req_created_at, r.budget_max AS req_budget_max,
             r.currency AS req_currency, r.openings AS req_openings, r.recruiter_id,
             p.title, p.department_id, l.city, l.country
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      JOIN locations l ON l.id = p.location_id
      WHERE ${clauses.join(" AND ")}
        ${scope.sql}
      ORDER BY a.updated_at DESC
      LIMIT ?
    `, ...params);
  }

  function buildPriority(row, generatedAt) {
    const assessments = all("SELECT * FROM assessments WHERE application_id = ? ORDER BY completed_at DESC", row.id);
    const events = all("SELECT * FROM application_events WHERE application_id = ? ORDER BY created_at DESC", row.id);
    const duplicateReview = one(`
      SELECT *
      FROM duplicate_fraud_reviews
      WHERE tenant_id = ? AND (candidate_id = ? OR match_candidate_id = ?) AND resolved_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1
    `, tenantId(), row.candidate_id, row.candidate_id);
    const existingInterview = one("SELECT * FROM interviews WHERE application_id = ? ORDER BY scheduled_start DESC LIMIT 1", row.id);
    return calculateInterviewPriority({
      application: row,
      candidate: {
        id: row.candidate_id,
        full_name: row.full_name,
        notice_period_days: row.notice_period_days,
        consent_flag: row.consent_flag,
        skills_json: row.candidate_skills_json,
        profile_json: row.candidate_profile_json,
        last_activity_at: row.last_activity_at,
        work_auth: row.work_auth
      },
      requisition: {
        id: row.req_id,
        title: row.title,
        req_code: row.req_code,
        required_skills_json: row.req_required_skills_json,
        sla_days: row.sla_days,
        created_at: row.req_created_at,
        budget_max: row.req_budget_max,
        currency: row.req_currency,
        openings: row.req_openings
      },
      assessments,
      events,
      duplicateReview,
      existingInterview,
      generatedAt
    });
  }

  function prioritySelect(req, whereSql = "", params = []) {
    const scope = salesScope(req, "req");
    return all(`
      SELECT s.*, r.provider_mode, r.formula_version, r.weight_config_json,
             c.full_name AS candidate_name,
             req.req_code,
             p.title AS requisition_title,
             latest_i.outcome AS current_interview_status,
             CASE WHEN c.notice_period_days <= 30 THEN 'Available soon' ELSE 'Notice constrained' END AS availability,
             CASE
               WHEN CAST(julianday('now') - julianday(req.created_at) AS INTEGER) >= req.sla_days THEN 'At Risk'
               WHEN CAST(julianday('now') - julianday(req.created_at) AS INTEGER) >= req.sla_days * 0.75 THEN 'Watch'
               ELSE 'Healthy'
             END AS sla_risk,
             o.override_category,
             o.reason AS override_reason
      FROM interview_priority_scores s
      JOIN interview_priority_runs r ON r.id = s.run_id
      JOIN candidates c ON c.id = s.candidate_id
      JOIN requisitions req ON req.id = s.requisition_id
      JOIN positions p ON p.id = req.position_id
      LEFT JOIN interviews latest_i ON latest_i.id = (
        SELECT i.id FROM interviews i WHERE i.application_id = s.application_id ORDER BY i.scheduled_start DESC LIMIT 1
      )
      LEFT JOIN interview_priority_overrides o ON o.id = (
        SELECT id FROM interview_priority_overrides io WHERE io.application_id = s.application_id AND io.tenant_id = s.tenant_id ORDER BY overridden_at DESC LIMIT 1
      )
      WHERE s.tenant_id = ?
        AND s.id IN (
          SELECT MAX(id)
          FROM interview_priority_scores
          WHERE tenant_id = ?
          GROUP BY application_id
        )
        ${scope.sql}
        ${whereSql}
    `, tenantId(), tenantId(), ...scope.params, ...params).map(rowToPriority);
  }

  router.post("/ai/interviews/prioritize", requireStaff, runRole, (req, res) => {
    const filters = prioritizeSchema.parse(req.body || {});
    const generatedAt = nowIso();
    const rows = applicationRows(req, filters);
    const runId = insert("interview_priority_runs", {
      tenant_id: tenantId(),
      requisition_id: filters.requisition_id || null,
      provider_mode: "local",
      formula_version: INTERVIEW_PRIORITY_FORMULA_VERSION,
      weight_config_json: json(DEFAULT_INTERVIEW_PRIORITY_WEIGHTS),
      status: "running",
      created_by: actorId(req),
      created_at: generatedAt,
      completed_at: null
    });
    const results = rows.map((row) => buildPriority(row, generatedAt));
    results.forEach((result) => {
      insert("interview_priority_scores", {
        tenant_id: tenantId(),
        run_id: runId,
        application_id: result.application_id,
        candidate_id: result.candidate_id,
        requisition_id: result.requisition_id,
        priority_score: result.priority_score,
        priority_category: result.priority_category,
        eligibility_status: result.eligibility_status,
        component_scores_json: json(result.component_scores),
        strongest_factors_json: json(result.strongest_factors),
        risk_factors_json: json(result.risk_factors),
        missing_data_json: json(result.missing_data),
        recommended_time_window: result.recommended_time_window,
        recommended_action: result.recommended_action,
        explanation: result.explanation,
        generated_at: result.generated_at
      });
    });
    update("interview_priority_runs", { status: "completed", completed_at: generatedAt }, "id = ?", [runId]);
    recordAiUsage?.({
      tenantId: tenantId(),
      feature: "ai.interview_priority.run",
      entityType: filters.requisition_id ? "requisition" : "interview_priority",
      entityId: filters.requisition_id || runId,
      model: "local",
      promptVersion: INTERVIEW_PRIORITY_FORMULA_VERSION,
      status: "completed",
      metadata: { result_count: results.length }
    });
    audit(req, "AIInterviewPriorityRun", runId, "prioritized", null, { filters, result_count: results.length });
    enqueue?.("ai_interview_priority", runId, "ai.interview_priority.completed", { runId, result_count: results.length });
    res.status(201).json({
      run_id: runId,
      provider_mode: "local",
      formula_version: INTERVIEW_PRIORITY_FORMULA_VERSION,
      weight_configuration: DEFAULT_INTERVIEW_PRIORITY_WEIGHTS,
      results
    });
  });

  router.get("/ai/interviews/priorities", requireStaff, readRole, (req, res) => {
    const query = listSchema.parse(req.query || {});
    const params = [];
    const clauses = [];
    if (query.category) {
      clauses.push("AND COALESCE(o.override_category, s.priority_category) = ?");
      params.push(query.category);
    }
    if (query.requisition_id) {
      clauses.push("AND s.requisition_id = ?");
      params.push(query.requisition_id);
    }
    if (query.recruiter_id) {
      clauses.push("AND req.recruiter_id = ?");
      params.push(query.recruiter_id);
    }
    const sortSql = query.sort === "candidate"
      ? "candidate_name ASC"
      : query.sort === "generated"
        ? "generated_at DESC"
        : "priority_score DESC";
    const offset = (query.page - 1) * query.page_size;
    const results = prioritySelect(req, `${clauses.join(" ")} ORDER BY ${sortSql} LIMIT ? OFFSET ?`, [...params, query.page_size, offset]);
    res.json({
      provider_mode: "local",
      formula_version: INTERVIEW_PRIORITY_FORMULA_VERSION,
      permissions: ["ai.interview_priority.read"],
      page: query.page,
      page_size: query.page_size,
      results
    });
  });

  router.get("/ai/interviews/priorities/:applicationId", requireStaff, readRole, (req, res) => {
    const applicationId = z.coerce.number().parse(req.params.applicationId);
    const result = prioritySelect(req, "AND s.application_id = ? ORDER BY s.generated_at DESC LIMIT 1", [applicationId])[0];
    if (!result) return res.status(404).json({ error: "Interview priority score not found" });
    res.json({ result });
  });

  router.post("/ai/interviews/priorities/:applicationId/override", requireStaff, overrideRole, (req, res) => {
    const applicationId = z.coerce.number().parse(req.params.applicationId);
    const body = overrideSchema.parse(req.body || {});
    const current = prioritySelect(req, "AND s.application_id = ? ORDER BY s.generated_at DESC LIMIT 1", [applicationId])[0];
    if (!current) return res.status(404).json({ error: "Interview priority score not found" });
    const overrideId = insert("interview_priority_overrides", {
      tenant_id: tenantId(),
      score_id: current.id,
      application_id: applicationId,
      original_category: current.calculated_category,
      override_category: body.override_category,
      reason: body.reason,
      overridden_by: actorId(req),
      overridden_at: nowIso()
    });
    audit(req, "InterviewPriority", current.id, "override.created", current, { override_id: overrideId, ...body });
    res.status(201).json({ override_id: overrideId, result: prioritySelect(req, "AND s.application_id = ? ORDER BY s.generated_at DESC LIMIT 1", [applicationId])[0] });
  });

  return router;
}
