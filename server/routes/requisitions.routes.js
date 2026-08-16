import express from "express";
import { z } from "zod";

const createRequisitionSchema = z.object({
  title: z.string().trim().min(3, "Role title is required"),
  department_id: z.coerce.number().int().positive(),
  location_id: z.coerce.number().int().positive(),
  hiring_manager_id: z.coerce.number().int().positive(),
  recruiter_id: z.coerce.number().int().positive(),
  grade: z.string().trim().min(1, "Grade is required"),
  band: z.string().trim().min(1, "Band is required"),
  openings: z.coerce.number().int().min(1).max(50),
  target_start_date: z.string().refine((value) => !Number.isNaN(new Date(value).getTime()), "Target start date is invalid"),
  budget_min: z.coerce.number().int().min(1),
  budget_max: z.coerce.number().int().min(1),
  currency: z.string().trim().length(3),
  employment_type: z.string().trim().default("Permanent"),
  work_mode: z.string().trim().default("Hybrid"),
  sla_days: z.coerce.number().int().min(7).max(120),
  required_skills: z.array(z.string().trim().min(1)).min(1, "At least one required skill is required"),
  nice_to_have: z.array(z.string().trim().min(1)).default([]),
  jd_summary: z.string().trim().min(40, "Job description summary must describe the role")
}).superRefine((body, ctx) => {
  if (body.budget_max < body.budget_min) {
    ctx.addIssue({ code: "custom", path: ["budget_max"], message: "Maximum budget must be greater than or equal to minimum budget" });
  }
});

export function findCreatedRequisitionByIdempotencyKey({ one, idempotencyKey }) {
  if (!idempotencyKey) return null;
  return one(
    "SELECT aggregate_id FROM outbox_events WHERE event_type = ? AND aggregate_type = ? AND payload_json LIKE ? ORDER BY id DESC LIMIT 1",
    "requisition.created",
    "requisition",
    `%${idempotencyKey}%`
  );
}

export function createRequisitionsRouter({
  db,
  STAGES,
  all,
  one,
  insert,
  json,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue,
  requireStaff,
  requireRole,
  roleFromReq,
  requisitionRows,
  requisitionDto,
  requisitionDetail,
  rankRequisition,
  optimizerSettingsFromBody
}) {
  const router = express.Router();

  function success(req, data, extra = {}) {
    return { success: true, data, correlation_id: req.correlationId, ...extra };
  }

  function ensureTenantRecord(sql, tenant, id, label) {
    const record = one(sql, id, tenant);
    if (!record) {
      const error = new Error(`${label} does not belong to this tenant`);
      error.statusCode = 400;
      throw error;
    }
    return record;
  }

  function parseJson(value, fallback = []) {
    if (!value) return fallback;
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }

  function normalizeSkill(value) {
    return String(value || "").trim().toLowerCase();
  }

  function candidateFitForRequisition(candidate, requisition) {
    const requiredSkills = parseJson(requisition.required_skills_json, []).map(normalizeSkill).filter(Boolean);
    const candidateSkills = parseJson(candidate.skills_json, []).map(normalizeSkill).filter(Boolean);
    const matchedSkills = requiredSkills.filter((skill) => candidateSkills.some((candidateSkill) => candidateSkill.includes(skill) || skill.includes(candidateSkill)));
    const missingSkills = requiredSkills.filter((skill) => !matchedSkills.includes(skill));
    const skillScore = requiredSkills.length ? Math.round((matchedSkills.length / requiredSkills.length) * 100) : 70;
    const budgetPenalty = candidate.expected_ctc && requisition.budget_max && Number(candidate.expected_ctc) > Number(requisition.budget_max) ? 8 : 0;
    const noticePenalty = Number(candidate.notice_period_days || 0) > 45 ? 5 : 0;
    const score = Math.max(35, Math.min(98, skillScore + 10 - budgetPenalty - noticePenalty));
    return {
      score,
      matchedSkills: matchedSkills.map((skill) => skill.replace(/\b\w/g, (letter) => letter.toUpperCase())),
      missingSkills: missingSkills.map((skill) => skill.replace(/\b\w/g, (letter) => letter.toUpperCase())),
      knockoutFlags: budgetPenalty ? ["Budget review"] : []
    };
  }

  function parseCandidateOptionQuery(rawQuery) {
    const raw = String(rawQuery || "").trim();
    if (!raw) return { text: "", minFit: null };

    const fitMatch = raw.match(/(?:^|\s)(\d{1,3})\s*%(?:\s*(?:fit|match|score)\b)?|\b(?:fit|match|score)\s*(?:>=|above|over|at\s+least)?\s*(\d{1,3})\b/i);
    const fitValue = fitMatch ? Number(fitMatch[1] || fitMatch[2]) : null;
    const minFit = Number.isFinite(fitValue) ? Math.max(0, Math.min(100, fitValue)) : null;
    const text = minFit === null
      ? raw
      : raw
        .replace(/\b\d{1,3}\s*%\s*(?:fit|match|score)?\b/gi, " ")
        .replace(/\b(?:fit|match|score)\s*(?:>=|above|over|at\s+least)?\s*\d{1,3}\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();

    return { text: text.toLowerCase(), minFit };
  }

  router.get("/requisitions", requireStaff, (_req, res) => {
    res.json({ requisitions: requisitionRows().map(requisitionDto) });
  });

  router.get("/requisitions/:id/candidate-options", requireStaff, (req, res) => {
    const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", req.params.id, tenantId(req));
    if (!requisition) return res.status(404).json({ error: "Requisition not found" });
    const { text: q, minFit } = parseCandidateOptionQuery(req.query.q);
    const candidates = all(`
      SELECT c.*
      FROM candidates c
      WHERE c.tenant_id = ?
        AND c.id NOT IN (
          SELECT candidate_id
          FROM applications
          WHERE requisition_id = ? AND tenant_id = ? AND status != 'Removed'
        )
      ORDER BY c.last_activity_at DESC, c.full_name ASC
      LIMIT 250
    `, tenantId(req), requisition.id, tenantId(req))
      .filter((candidate) => {
        const fit = candidateFitForRequisition(candidate, requisition);
        if (minFit !== null && fit.score < minFit) return false;
        if (!q) return true;
        const haystack = [
          candidate.full_name,
          candidate.email_normalized,
          candidate.phone_e164,
          candidate.phone,
          candidate.location,
          candidate.work_auth,
          candidate.source,
          candidate.current_company,
          candidate.current_designation,
          parseJson(candidate.skills_json, []).join(" ")
        ].join(" ").toLowerCase();
        return haystack.includes(q);
      })
      .slice(0, 25)
      .map((candidate) => {
        const fit = candidateFitForRequisition(candidate, requisition);
        return {
          id: candidate.id,
          full_name: candidate.full_name,
          email: candidate.email_normalized,
          location: candidate.location,
          work_auth: candidate.work_auth,
          source: candidate.source,
          expected_ctc: candidate.expected_ctc,
          notice_period_days: candidate.notice_period_days,
          skills: parseJson(candidate.skills_json, []),
          languages: parseJson(candidate.languages_json, []),
          fit_score: fit.score,
          matched_skills: fit.matchedSkills,
          missing_skills: fit.missingSkills
        };
      });
    res.json({ requisition_id: Number(requisition.id), candidates });
  });

  router.get("/requisitions/:id", requireStaff, (req, res) => {
    const detail = requisitionDetail(req.params.id, roleFromReq(req));
    if (!detail) return res.status(404).json({ error: "Requisition not found" });
    res.json(detail);
  });

  router.post("/requisitions", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager"), (req, res) => {
    const body = createRequisitionSchema.parse(req.body);
    const tenant = req.tenantId || tenantId(req);
    const department = ensureTenantRecord(`
      SELECT d.*, c.id AS company_id
      FROM departments d
      JOIN companies c ON c.id = d.company_id
      WHERE d.id = ? AND c.tenant_id = ?
    `, tenant, body.department_id, "Department");
    ensureTenantRecord(`
      SELECT l.*
      FROM locations l
      JOIN companies c ON c.id = l.company_id
      WHERE l.id = ? AND c.tenant_id = ?
    `, tenant, body.location_id, "Location");
    ensureTenantRecord("SELECT id FROM users WHERE id = ? AND tenant_id = ? AND status = 'active'", tenant, body.hiring_manager_id, "Hiring manager");
    ensureTenantRecord("SELECT id FROM users WHERE id = ? AND tenant_id = ? AND status = 'active'", tenant, body.recruiter_id, "Recruiter");

    const idempotencyKey = req.header("idempotency-key");
    if (idempotencyKey) {
      const existing = findCreatedRequisitionByIdempotencyKey({ one, idempotencyKey });
      if (existing?.aggregate_id) {
        const detail = requisitionDetail(existing.aggregate_id, roleFromReq(req));
        if (detail) return res.status(200).json(success(req, detail, { idempotent_replay: true }));
      }
    }

    const reqNumber = one("SELECT COUNT(*) + 70 AS n FROM requisitions WHERE tenant_id = ?", tenant).n;
    const createdAt = nowIso();
    db.exec("BEGIN");
    try {
      const positionId = insert(db, "positions", {
        tenant_id: tenant,
        company_id: department.company_id,
        department_id: body.department_id,
        location_id: body.location_id,
        title: body.title,
        grade: body.grade,
        band: body.band,
        reports_to_user_id: body.hiring_manager_id,
        budget_min: body.budget_min,
        budget_max: body.budget_max,
        currency: body.currency.toUpperCase(),
        headcount: body.openings,
        status: "Approved",
        created_at: createdAt
      });
      const requisitionId = insert(db, "requisitions", {
        tenant_id: tenant,
        position_id: positionId,
        hiring_manager_id: body.hiring_manager_id,
        recruiter_id: body.recruiter_id,
        req_code: `REQ-2026-${reqNumber}`,
        openings: body.openings,
        filled_openings: 0,
        target_start_date: body.target_start_date,
        budget_min: body.budget_min,
        budget_max: body.budget_max,
        currency: body.currency.toUpperCase(),
        employment_type: body.employment_type,
        work_mode: body.work_mode,
        sla_days: body.sla_days,
        status: "Pending Approval",
        approval_route: json(["HM", "Finance", "HR"]),
        required_skills_json: json(body.required_skills),
        nice_to_have_json: json(body.nice_to_have),
        jd_summary: body.jd_summary,
        created_at: createdAt,
        updated_at: createdAt
      });
      ["HM", "Finance", "HR"].forEach((role, index) => {
        insert(db, "requisition_approvals", {
          requisition_id: requisitionId,
          step_order: index + 1,
          approver_role: role,
          approver_user_id: role === "HM" ? body.hiring_manager_id : null,
          status: index === 0 ? "Pending" : "Waiting",
          decision_at: null,
          comments: "Auto-routed by approval matrix."
        });
      });
      ["Career Site", "Internal Jobs", "Agencies"].forEach((channel) => {
        insert(db, "job_postings", {
          requisition_id: requisitionId,
          channel,
          locale: channel === "Internal Jobs" ? "ar-AE" : "en",
          url: null,
          status: "Draft",
          source_tag: `REQ-2026-${reqNumber}:${channel.toLowerCase().replaceAll(" ", "_")}`,
          posted_at: null
        });
      });
      audit(req, "Requisition", requisitionId, "created", null, body);
      enqueue("requisition", requisitionId, "requisition.created", { requisitionId, idempotencyKey, actor_user_id: actorId(req) });
      enqueue("requisition", requisitionId, "requisition.approval.requested", { requisitionId });
      db.exec("COMMIT");
      res.status(201).json(success(req, requisitionDetail(requisitionId, roleFromReq(req))));
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  });

  router.post("/requisitions/:id/recommendations/rank", requireStaff, async (req, res) => {
    const ranked = await rankRequisition(req.params.id, req);
    if (!ranked) return res.status(404).json({ error: "Requisition not found" });
    enqueue("recommendation", ranked.run_id, "recommendations.ranked", {
      requisition_id: Number(req.params.id),
      model: ranked.model,
      result_count: ranked.results.length
    });
    res.status(201).json(ranked);
  });

  router.post("/requisitions/:id/cv-optimizer", requireStaff, async (req, res) => {
    const optimizerSettings = optimizerSettingsFromBody(req.body || {});
    const ranked = await rankRequisition(req.params.id, req, optimizerSettings);
    if (!ranked) return res.status(404).json({ error: "Requisition not found" });
    const detail = requisitionDetail(req.params.id, roleFromReq(req));
    const sourceMix = [...new Set(detail.applications.map((application) => application.source))].map((source) => {
      const scoped = detail.applications.filter((application) => application.source === source);
      return {
        source,
        applications: scoped.length,
        average_score: Math.round(scoped.reduce((sum, application) => sum + Number(application.score || 0), 0) / Math.max(1, scoped.length))
      };
    }).sort((a, b) => b.applications - a.applications);
    const stageMix = [...new Set(detail.applications.map((application) => application.stage))].map((stage) => ({
      stage,
      count: detail.applications.filter((application) => application.stage === stage).length
    })).filter((stage) => stage.count > 0);
    const topCandidates = ranked.results.slice(0, 10).map((item, index) => ({
      rank: index + 1,
      application_id: item.application.id,
      candidate_id: item.candidate.id,
      candidate: {
        id: item.candidate.id,
        full_name: item.candidate.full_name,
        email: item.candidate.email,
        location: item.candidate.location,
        work_auth: item.candidate.work_auth,
        notice_period_days: item.candidate.notice_period_days,
        expected_ctc: item.candidate.expected_ctc,
        skills: item.candidate.skills,
        languages: item.candidate.languages
      },
      source: item.application.source,
      stage: item.application.stage,
      score: item.score,
      confidence: item.confidence,
      uncertainty: item.uncertainty,
      rank_probability: item.rank_probability,
      eligibility_status: item.eligibility_status,
      matched_skills: item.application.matched_skills,
      missing_skills: item.application.missing_skills,
      top_factors: item.explanation.top_factors,
      hard_filters: item.explanation.hard_filters,
      advanced_scoring: item.explanation.advanced_scoring,
      ai_summary: item.explanation.ai?.summary || null,
      ai_strengths: item.explanation.ai?.strengths || [],
      ai_risks: item.explanation.ai?.risks || [],
      recruiter_next_step: item.explanation.ai?.recruiter_next_step || (item.eligibility_status === "Eligible" ? "Shortlist for recruiter review" : "Review hard filters before progressing")
    }));
    const strongMatches = topCandidates.filter((candidate) => candidate.score >= optimizerSettings.minimum_shortlist_score && candidate.eligibility_status === "Eligible").length;
    const needsReview = topCandidates.filter((candidate) => candidate.eligibility_status !== "Eligible").length;
    res.status(201).json({
      run_id: ranked.run_id,
      model: ranked.model,
      policy: ranked.policy,
      role: {
        id: detail.id,
        req_code: detail.req_code,
        title: detail.title,
        department: detail.department,
        location: `${detail.city}, ${detail.country}`,
        openings: detail.openings,
        submitted_candidates: detail.submitted_candidates,
        required_skills: detail.required_skills,
        nice_to_have: detail.nice_to_have,
        budget_max: detail.budget_max,
        currency: detail.currency,
        sla_health: detail.sla_health
      },
      parameters: {
        ...optimizerSettings.weights_percent,
        semantic_resume_match: ranked.policy.semantic_match_enabled ? optimizerSettings.weights_percent.semantic_resume_match : "off",
        max_notice_days: optimizerSettings.max_notice_days,
        budget_strictness: optimizerSettings.budget_strictness,
        minimum_shortlist_score: optimizerSettings.minimum_shortlist_score,
        protected_features_excluded: ranked.policy.protected_features_excluded
      },
      summary: {
        applications_analyzed: ranked.results.length,
        strong_matches: strongMatches,
        needs_review: needsReview,
        top_score: topCandidates[0]?.score || 0,
        recommended_shortlist_size: Math.min(5, Math.max(1, strongMatches || topCandidates.length))
      },
      source_mix: sourceMix,
      stage_mix: stageMix,
      top_candidates: topCandidates
    });
  });

  return router;
}
