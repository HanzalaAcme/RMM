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
  update,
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

  function cvCollectorCandidate(result, requisitionId, thresholds) {
    const application = result.application || {};
    const candidate = result.candidate || application.candidate || {};
    const documentEvidence = one(`
      SELECT c.resume_blob_id, COUNT(cd.id) AS document_count
      FROM candidates c
      LEFT JOIN candidate_documents cd ON cd.candidate_id = c.id
      WHERE c.id = ? AND c.tenant_id = ?
      GROUP BY c.id, c.resume_blob_id
    `, candidate.id, tenantId());
    const documentCount = Math.max(Number(documentEvidence?.document_count || 0), documentEvidence?.resume_blob_id ? 1 : 0);
    const hardFilters = result.explanation?.hard_filters || [];
    const score = Math.round(Number(result.score || 0));
    const bucket = documentCount < 1
      ? "Needs CV"
      : hardFilters.length || score < thresholds.strong_match_score
        ? (score >= thresholds.review_score ? "Recruiter Review" : "Limited Match")
        : "Strong Match";

    return {
      application_id: Number(application.id),
      candidate_id: Number(candidate.id),
      requisition_id: Number(requisitionId),
      candidate_name: candidate.full_name,
      source: application.source || candidate.source || "Unknown",
      stage: application.stage,
      score,
      confidence: Math.round(Number(result.confidence || 0)),
      bucket,
      cv_attached: documentCount > 0,
      document_count: documentCount,
      matched_skills: application.matched_skills || [],
      missing_skills: application.missing_skills || [],
      review_flags: hardFilters,
      review_summary: result.explanation?.ai?.summary || null,
      strengths: result.explanation?.ai?.strengths || [],
      risks: result.explanation?.ai?.risks || [],
      recruiter_next_step: result.explanation?.ai?.recruiter_next_step
        || (bucket === "Strong Match" ? "Review the evidence and consider shortlisting" : "Review the CV and JD evidence before changing workflow stage")
    };
  }

  function serializeCvCollectorRun(row) {
    if (!row) return null;
    return {
      id: Number(row.id),
      agent_type: row.agent_type,
      status: row.status,
      current_step: row.current_step,
      provider: row.provider,
      score: Number(row.score || 0),
      recommendation: row.recommendation,
      started_at: row.started_at,
      completed_at: row.completed_at,
      result: parseJson(row.handoff_json, {})
    };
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

  router.get(
    "/requisitions/:id/cv-collector-agent/latest",
    requireStaff,
    requireRole("Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    (req, res) => {
      const detail = requisitionDetail(req.params.id, roleFromReq(req));
      if (!detail) return res.status(404).json({ error: "Requisition not found" });
      const run = one(`
        SELECT *
        FROM ai_agent_runs
        WHERE tenant_id = ? AND requisition_id = ? AND agent_type = 'jd_cv_collection_review'
        ORDER BY id DESC
        LIMIT 1
      `, tenantId(req), detail.id);
      res.json({ run: serializeCvCollectorRun(run) });
    }
  );

  router.post(
    "/requisitions/:id/cv-collector-agent/run",
    requireStaff,
    requireRole("Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    async (req, res) => {
      const settings = z.object({
        strong_match_score: z.coerce.number().min(50).max(100).default(75),
        review_score: z.coerce.number().min(0).max(99).default(50)
      }).superRefine((value, ctx) => {
        if (value.review_score >= value.strong_match_score) {
          ctx.addIssue({ code: "custom", path: ["review_score"], message: "Review score must be lower than strong-match score" });
        }
      }).parse(req.body || {});
      const detail = requisitionDetail(req.params.id, roleFromReq(req));
      if (!detail) return res.status(404).json({ error: "Requisition not found" });
      if (!detail.applications?.length) {
        return res.status(422).json({
          error: "No CVs are attached to this requisition",
          code: "CV_COLLECTOR_EMPTY_REQUISITION"
        });
      }

      const startedAt = nowIso();
      const ranked = await rankRequisition(detail.id, req, optimizerSettingsFromBody({
        minimum_shortlist_score: settings.strong_match_score
      }));
      const candidates = ranked.results.map((result) => cvCollectorCandidate(result, detail.id, settings));
      const buckets = {
        strong_match: candidates.filter((candidate) => candidate.bucket === "Strong Match"),
        recruiter_review: candidates.filter((candidate) => candidate.bucket === "Recruiter Review"),
        limited_match: candidates.filter((candidate) => candidate.bucket === "Limited Match"),
        needs_cv: candidates.filter((candidate) => candidate.bucket === "Needs CV")
      };
      const sourceBreakdown = [...new Set(candidates.map((candidate) => candidate.source))].map((source) => ({
        source,
        applications: candidates.filter((candidate) => candidate.source === source).length
      }));
      const averageScore = Math.round(candidates.reduce((sum, candidate) => sum + candidate.score, 0) / Math.max(1, candidates.length));
      const result = {
        requisition: {
          id: Number(detail.id),
          req_code: detail.req_code,
          title: detail.title,
          jd_summary: detail.jd_summary,
          required_skills: detail.required_skills,
          nice_to_have: detail.nice_to_have
        },
        summary: {
          cvs_collected: candidates.filter((candidate) => candidate.cv_attached).length,
          profiles_reviewed: candidates.length,
          strong_matches: buckets.strong_match.length,
          recruiter_review: buckets.recruiter_review.length,
          limited_matches: buckets.limited_match.length,
          missing_cv: buckets.needs_cv.length,
          average_score: averageScore
        },
        thresholds: settings,
        buckets,
        source_breakdown: sourceBreakdown,
        intake: {
          automatic: false,
          trigger_source: "Staff-requested requisition refresh",
          note: "Career-site and signed job-board webhook applications already attached to this requisition are collected automatically."
        },
        governance: {
          advisory_only: true,
          human_review_required: true,
          no_automatic_rejection: true,
          protected_features_excluded: ranked.policy.protected_features_excluded
        },
        recommendation_run_id: ranked.run_id
      };
      const completedAt = nowIso();
      const agentRunId = insert(db, "ai_agent_runs", {
        tenant_id: tenantId(req),
        application_id: null,
        candidate_id: null,
        requisition_id: Number(detail.id),
        agent_type: "jd_cv_collection_review",
        channel: "workspace",
        status: "Awaiting Human Decision",
        current_step: "human_decision",
        consent_status: "candidate_records_checked",
        provider: ranked.model?.name || "local-governed-agent",
        score: averageScore,
        recommendation: `${buckets.strong_match.length} strong match(es), ${buckets.recruiter_review.length} requiring recruiter review, ${buckets.limited_match.length} limited match(es), and ${buckets.needs_cv.length} missing CV(s).`,
        handoff_json: json(result),
        compliance_json: json(result.governance),
        metadata_json: json({
          recommendation_run_id: ranked.run_id,
          actor_user_id: actorId(req),
          thresholds: settings
        }),
        started_at: startedAt,
        updated_at: completedAt,
        completed_at: null
      });
      audit(req, "AIAgentRun", agentRunId, "cv_collection_review_completed", null, {
        requisition_id: Number(detail.id),
        profiles_reviewed: candidates.length,
        bucket_counts: result.summary,
        human_review_required: true
      });
      enqueue("ai_agent_run", agentRunId, "cv_collector.completed", {
        requisition_id: Number(detail.id),
        recommendation_run_id: ranked.run_id,
        profiles_reviewed: candidates.length
      });
      res.status(201).json({
        run: serializeCvCollectorRun(one("SELECT * FROM ai_agent_runs WHERE id = ?", agentRunId)),
        ranking: ranked
      });
    }
  );

  router.post(
    "/requisitions/:id/cv-collector-agent/applications/:applicationId/decision",
    requireStaff,
    requireRole("Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    (req, res) => {
      const body = z.object({
        decision: z.enum(["accept", "reject"]),
        reason: z.string().trim().max(1000).optional().default("")
      }).superRefine((value, ctx) => {
        if (value.decision === "reject" && value.reason.length < 3) {
          ctx.addIssue({ code: "custom", path: ["reason"], message: "Give a brief reason before rejecting this application" });
        }
      }).parse(req.body || {});
      const detail = requisitionDetail(req.params.id, roleFromReq(req));
      if (!detail) return res.status(404).json({ error: "Requisition not found" });
      const application = one(`
        SELECT a.*, c.full_name
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        WHERE a.id = ? AND a.requisition_id = ? AND a.tenant_id = ?
      `, req.params.applicationId, detail.id, tenantId(req));
      if (!application) return res.status(404).json({ error: "Application was not found in this requisition" });
      if (["Hired", "Joined", "Client Submitted", "Removed"].includes(application.status) || application.stage === "Hired") {
        return res.status(409).json({ error: "This application has already reached a locked workflow state" });
      }

      const decidedAt = nowIso();
      const accepted = body.decision === "accept";
      const next = accepted
        ? { stage: "Screening", status: "Active" }
        : { stage: application.stage, status: "Rejected" };
      update(db, "applications", { ...next, updated_at: decidedAt }, "id = ? AND requisition_id = ? AND tenant_id = ?", [application.id, detail.id, tenantId(req)]);
      insert(db, "application_events", {
        application_id: application.id,
        event_type: accepted ? "cv_collector.human_accepted" : "cv_collector.human_rejected",
        from_stage: application.stage,
        to_stage: next.stage,
        actor_user_id: actorId(req),
        notes: body.reason || `${application.full_name} accepted for recruiter screening after JD/CV review.`,
        created_at: decidedAt
      });
      if (!accepted) {
        insert(db, "candidate_dispositions", {
          tenant_id: tenantId(req),
          candidate_id: application.candidate_id,
          application_id: application.id,
          interview_id: null,
          outcome: "Rejected",
          reason_code: "cv_collector_human_reject",
          reason_text: body.reason,
          reusable: 1,
          actor_user_id: actorId(req),
          created_at: decidedAt
        });
      }
      insert(db, "recommendation_feedback", {
        tenant_id: tenantId(req),
        requisition_id: Number(detail.id),
        candidate_id: application.candidate_id,
        application_id: application.id,
        action: accepted ? "accepted_for_screening" : "rejected_by_human",
        reason: body.reason || "Human reviewer accepted the agent recommendation for screening.",
        actor_user_id: actorId(req),
        created_at: decidedAt
      });

      const latestRun = one(`
        SELECT * FROM ai_agent_runs
        WHERE tenant_id = ? AND requisition_id = ? AND agent_type = 'jd_cv_collection_review'
        ORDER BY id DESC
        LIMIT 1
      `, tenantId(req), detail.id);
      if (latestRun) {
        const runResult = parseJson(latestRun.handoff_json, {});
        for (const candidates of Object.values(runResult.buckets || {})) {
          if (!Array.isArray(candidates)) continue;
          const candidate = candidates.find((item) => Number(item.application_id) === Number(application.id));
          if (candidate) {
            candidate.human_decision = accepted ? "Accepted" : "Rejected";
            candidate.decision_reason = body.reason || null;
            candidate.decided_at = decidedAt;
            candidate.decided_by_user_id = actorId(req);
          }
        }
        const reviewedCandidates = Object.values(runResult.buckets || {}).flatMap((candidates) => Array.isArray(candidates) ? candidates : []);
        const allDecided = reviewedCandidates.length > 0 && reviewedCandidates.every((candidate) => candidate.human_decision);
        update(db, "ai_agent_runs", {
          handoff_json: json(runResult),
          status: allDecided ? "Completed" : "Awaiting Human Decision",
          current_step: allDecided ? "completed" : "human_decision",
          updated_at: decidedAt,
          completed_at: allDecided ? decidedAt : null
        }, "id = ?", [latestRun.id]);
      }

      audit(req, "Application", application.id, accepted ? "cv_collector.human_accepted" : "cv_collector.human_rejected", application, {
        ...next,
        reason: body.reason,
        agent_run_id: latestRun?.id || null
      });
      enqueue("application", application.id, accepted ? "application.cv_collector.accepted" : "application.cv_collector.rejected", {
        application_id: application.id,
        candidate_id: application.candidate_id,
        requisition_id: Number(detail.id),
        agent_run_id: latestRun?.id || null,
        actor_user_id: actorId(req)
      });
      res.json({
        decision: accepted ? "Accepted" : "Rejected",
        application_id: Number(application.id),
        candidate_id: Number(application.candidate_id),
        stage: next.stage,
        status: next.status,
        decided_at: decidedAt,
        run: latestRun ? serializeCvCollectorRun(one("SELECT * FROM ai_agent_runs WHERE id = ?", latestRun.id)) : null,
        requisition: requisitionDetail(detail.id, roleFromReq(req))
      });
    }
  );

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
