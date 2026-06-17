import express from "express";
import { z } from "zod";
import { allowedTransitionsFor, validateTransition } from "../services/pipeline-workflow.service.js";

export function createApplicationsRouter({
  STAGES,
  all,
  one,
  insert,
  update,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue,
  requireStaff,
  requisitionDetail,
  roleFromReq,
  incrementFilledOpenings,
  decrementFilledOpenings
}) {
  const router = express.Router();

  function parseJson(value, fallback = []) {
    if (!value) return fallback;
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }

  function applicationDetail(applicationId) {
    const row = one(`
      SELECT a.*, c.full_name AS candidate_name, c.email_normalized AS candidate_email,
             c.location, c.work_auth, c.notice_period_days, c.expected_ctc, c.skills_json, c.languages_json,
             r.req_code, r.status AS requisition_status, r.target_start_date, r.required_skills_json,
             p.title AS requisition_title, p.grade, d.name AS department, l.city, l.country
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      JOIN departments d ON d.id = p.department_id
      JOIN locations l ON l.id = p.location_id
      WHERE a.id = ? AND a.tenant_id = ?
    `, applicationId, tenantId());
    if (!row) return null;
    return {
      id: row.id,
      stage: row.stage,
      score: row.score,
      status: row.status,
      source: row.source,
      days_in_stage: Math.max(0, Math.round((Date.now() - new Date(row.updated_at || row.submitted_at).getTime()) / 86400000)),
      submitted_at: row.submitted_at,
      updated_at: row.updated_at,
      matched_skills: parseJson(row.matched_skills_json, []),
      missing_skills: parseJson(row.missing_skills_json, []),
      knockout_flags: parseJson(row.knockout_flags_json, []),
      allowed_transitions: allowedTransitionsFor(row),
      candidate: {
        id: row.candidate_id,
        full_name: row.candidate_name,
        email: row.candidate_email,
        location: row.location,
        work_auth: row.work_auth,
        notice_period_days: row.notice_period_days,
        expected_ctc: row.expected_ctc,
        skills: parseJson(row.skills_json, []),
        languages: parseJson(row.languages_json, [])
      },
      requisition: {
        id: row.requisition_id,
        req_code: row.req_code,
        title: row.requisition_title,
        status: row.requisition_status,
        target_start_date: row.target_start_date,
        required_skills: parseJson(row.required_skills_json, []),
        grade: row.grade,
        department: row.department,
        location: `${row.city}, ${row.country}`
      },
      events: all(`
        SELECT ae.*, u.full_name AS actor_name
        FROM application_events ae
        LEFT JOIN users u ON u.id = ae.actor_user_id
        WHERE ae.application_id = ?
        ORDER BY ae.created_at DESC
      `, row.id),
      interviews: all("SELECT * FROM interviews WHERE application_id = ? ORDER BY scheduled_start DESC", row.id),
      offers: all("SELECT * FROM offers WHERE application_id = ? ORDER BY created_at DESC", row.id)
    };
  }

  function transitionApplication(req, res) {
    const body = z.object({
      stage: z.enum(STAGES),
      status: z.string().trim().min(1).max(60).optional(),
      notes: z.string().optional(),
      reason: z.string().optional(),
      confirmed: z.boolean().optional()
    }).parse(req.body);
    const before = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
    if (!before) return res.status(404).json({ error: "Application not found" });
    const validation = validateTransition(before, body);
    if (!validation.ok) {
      return res.status(409).json({
        error: validation.message,
        code: validation.code,
        allowed_transitions: allowedTransitionsFor(before)
      });
    }
    if (validation.transition.confirmation_required && !body.confirmed) {
      return res.status(409).json({
        error: `${validation.transition.label} requires confirmation`,
        code: "TRANSITION_CONFIRMATION_REQUIRED",
        allowed_transitions: allowedTransitionsFor(before)
      });
    }
    const nextStatus = body.stage === "Hired"
      ? "Hired"
      : body.status || validation.transition.status || "Active";
    update("applications", {
      stage: body.stage,
      status: nextStatus,
      updated_at: nowIso()
    }, "id = ?", [before.id]);
    insert("application_events", {
      application_id: before.id,
      event_type: "stage.changed",
      from_stage: before.stage,
      to_stage: body.stage,
      actor_user_id: actorId(req),
      notes: body.reason || body.notes || `Moved to ${body.stage}.`,
      created_at: nowIso()
    });
    if (body.stage === "Hired") incrementFilledOpenings(before.requisition_id);
    audit(req, "Application", before.id, "stage.changed", before, body);
    enqueue("application", before.id, "application.stage.changed", { applicationId: before.id, stage: body.stage });
    res.json(requisitionDetail(before.requisition_id, roleFromReq(req)));
  }

  function manualRouteApplication(req, res) {
    const body = z.object({
      stage: z.enum(STAGES),
      reason: z.string().trim().min(3).max(1000),
      notes: z.string().optional()
    }).parse(req.body);
    const before = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
    if (!before) return res.status(404).json({ error: "Application not found" });
    if (before.stage === body.stage) {
      return res.status(409).json({ error: `Application is already in ${body.stage}` });
    }
    update("applications", {
      stage: body.stage,
      status: body.stage === "Hired" ? "Hired" : "Active",
      updated_at: nowIso()
    }, "id = ?", [before.id]);
    if (before.stage === "Hired" && body.stage !== "Hired") decrementFilledOpenings(before.requisition_id);
    if (before.stage !== "Hired" && body.stage === "Hired") incrementFilledOpenings(before.requisition_id);
    insert("application_events", {
      application_id: before.id,
      event_type: "stage.manual_routed",
      from_stage: before.stage,
      to_stage: body.stage,
      actor_user_id: actorId(req),
      notes: body.notes || body.reason,
      created_at: nowIso()
    });
    audit(req, "Application", before.id, "stage.manual_routed", before, body);
    enqueue("application", before.id, "application.stage.manual_routed", { applicationId: before.id, stage: body.stage });
    res.json(requisitionDetail(before.requisition_id, roleFromReq(req)));
  }

  router.get("/applications/:id", requireStaff, (req, res) => {
    const detail = applicationDetail(req.params.id);
    if (!detail) return res.status(404).json({ error: "Application not found" });
    res.json(detail);
  });

  router.get("/applications/:id/transitions", requireStaff, (req, res) => {
    const application = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
    if (!application) return res.status(404).json({ error: "Application not found" });
    res.json({ application_id: application.id, current_stage: application.stage, allowed_transitions: allowedTransitionsFor(application) });
  });

  router.post("/applications/:id/transition", requireStaff, transitionApplication);
  router.post("/applications/:id/stage", requireStaff, transitionApplication);
  router.post("/applications/:id/manual-route", requireStaff, manualRouteApplication);

  return router;
}
