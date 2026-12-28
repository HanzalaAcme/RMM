import express from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { allowedTransitionsFor, validateTransition } from "../services/pipeline-workflow.service.js";
import { sendEmail } from "../integrations.js";
import { applicationSources } from "../../shared/sourcing-channels.js";
import { commonResumeSkills, readResumeForIntake } from "./candidates.routes.js";
import { cvBankCriteria, cvBankMatch } from "../services/cv-bank-match.service.js";

const sourcingImportRow = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(240).transform((value) => value.toLowerCase()),
  phone: z.string().trim().max(40).transform((value) => value.replace(/\D/g, "")),
  location: z.string().trim().max(120),
  skills: z.string().trim().max(1000)
});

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
  recruiterCanAccessRequisition,
  sourcingResumeUpload,
  validateUploadedDocument,
  documentStorage,
  contentTypeForDownload,
  withTransaction,
  apiError,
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

  function normalizeSkill(value) {
    return String(value || "").trim().toLowerCase();
  }

  function htmlEscape(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function nextScopedCode(table, column, prefix) {
    const result = one(`SELECT COUNT(*) AS count FROM ${table} WHERE tenant_id = ?`, tenantId());
    return `${prefix}-${String(Number(result?.count || 0) + 1).padStart(4, "0")}`;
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

  async function sendClientSubmissionEmail(req, { client, requirement, application, submissionId }) {
    const to = client?.primary_contact_email;
    if (!to) return { sent: false, skipped: true, reason: "missing_client_email" };
    const portalUrl = `${req.protocol}://${req.get("host")}/client-portal/sign-in`;
    const subject = `${requirement?.requirement_code || application.req_code || "Requirement"} shortlist packet ready`;
    const text = [
      `Hi ${client.primary_contact_name || client.name || "there"},`,
      "",
      `A candidate profile has been submitted for your review by ACME Global Hub.`,
      `Requirement: ${requirement?.title || application.title}`,
      `Candidate: ${application.full_name}`,
      `Submission ID: ${submissionId}`,
      "",
      `Open the client portal to review, shortlist, reject, hold, request interview, or request more profiles: ${portalUrl}`,
      "",
      "ACME Global Hub"
    ].join("\n");
    const html = [
      `<p>Hi ${htmlEscape(client.primary_contact_name || client.name || "there")},</p>`,
      "<p>A candidate profile has been submitted for your review by ACME Global Hub.</p>",
      `<p><strong>Requirement:</strong> ${htmlEscape(requirement?.title || application.title)}</p>`,
      `<p><strong>Candidate:</strong> ${htmlEscape(application.full_name)}</p>`,
      `<p><strong>Submission ID:</strong> ${htmlEscape(submissionId)}</p>`,
      `<p><a href="${htmlEscape(portalUrl)}">Open the client portal</a> to review, shortlist, reject, hold, request interview, or request more profiles.</p>`,
      "<p>ACME Global Hub</p>"
    ].join("");
    try {
      return await sendEmail({ to, subject, text, html });
    } catch (error) {
      return { sent: false, skipped: false, error: error.message || "email_failed" };
    }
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
    if (!recruiterCanAccessRequisition(before.requisition_id, roleFromReq(req))) {
      return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "This candidate is assigned to another recruiter."));
    }
    if (before.stage === "Hired" || ["Hired", "Joined", "Client Submitted", "Submitted to Client", "Client Review"].includes(before.status)) {
      return res.status(409).json({ error: "This candidate is already in a locked final workflow state.", code: "CANDIDATE_WORKFLOW_LOCKED" });
    }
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
    if (!recruiterCanAccessRequisition(before.requisition_id, roleFromReq(req))) {
      return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "This candidate is assigned to another recruiter."));
    }
    if (before.stage === "Hired" || ["Hired", "Joined", "Client Submitted", "Submitted to Client", "Client Review"].includes(before.status)) {
      return res.status(409).json({ error: "This candidate is already in a locked final workflow state.", code: "CANDIDATE_WORKFLOW_LOCKED" });
    }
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

  router.post("/applications/:id/dm-review", requireStaff, (req, res) => {
    const role = roleFromReq(req);
    if (!["Admin", "Divisional Manager", "DM (Divisional Manager)"].includes(role)) {
      return res.status(403).json({ error: "Only the Divisional Manager can decide recruiter approval requests.", code: "DM_REVIEW_ROLE_REQUIRED" });
    }
    const body = z.object({
      decision: z.enum(["approve", "reject", "undo"]),
      notes: z.string().trim().max(1000).optional()
    }).parse(req.body || {});
    const before = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
    if (!before) return res.status(404).json({ error: "Application not found" });
    if (body.decision === "undo") {
      const decisionAudit = one(`
        SELECT * FROM audit_logs
        WHERE tenant_id = ? AND entity = 'Application' AND entity_id = ?
          AND action IN ('dm.review.approved', 'dm.review.rejected', 'dm.review.rejectd')
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      `, tenantId(), before.id);
      const decidedAt = Date.parse(decisionAudit?.created_at || "");
      if (!decisionAudit || !Number.isFinite(decidedAt) || Date.now() - decidedAt > 5 * 60 * 1000) {
        return res.status(409).json({ error: "This decision can only be undone within five minutes.", code: "DM_REVIEW_UNDO_WINDOW_EXPIRED" });
      }
      const previous = parseJson(decisionAudit.before_json, {});
      const restoredStatus = previous.status || "Active";
      const timestamp = nowIso();
      update("applications", { status: restoredStatus, updated_at: timestamp }, "id = ?", [before.id]);
      insert("application_events", {
        application_id: before.id,
        event_type: "dm.review.undone",
        from_stage: before.stage,
        to_stage: before.stage,
        actor_user_id: actorId(req),
        notes: body.notes || `Divisional Manager undid the ${before.status === "Rejected" ? "rejection" : "approval"}.`,
        created_at: timestamp
      });
      audit(req, "Application", before.id, "dm.review.undone", before, { status: restoredStatus, stage: before.stage });
      enqueue("application", before.id, "application.dm_review.undone", { applicationId: before.id, status: restoredStatus, stage: before.stage });
      return res.json({ application_id: before.id, stage: before.stage, status: restoredStatus, undone_at: timestamp });
    }
    const nextStatus = body.decision === "approve" ? "DM Approved" : "Rejected";
    const timestamp = nowIso();
    update("applications", { status: nextStatus, updated_at: timestamp }, "id = ?", [before.id]);
    insert("application_events", {
      application_id: before.id,
      event_type: body.decision === "approve" ? "dm.review.approved" : "dm.review.rejected",
      from_stage: before.stage,
      to_stage: before.stage,
      actor_user_id: actorId(req),
      notes: body.notes || (body.decision === "approve" ? "Divisional Manager approved the recruiter request." : "Divisional Manager rejected the recruiter request."),
      created_at: timestamp
    });
    audit(req, "Application", before.id, body.decision === "approve" ? "dm.review.approved" : "dm.review.rejected", before, { status: nextStatus, stage: before.stage });
    enqueue("application", before.id, `application.dm_review.${body.decision}d`, { applicationId: before.id, status: nextStatus, stage: before.stage });
    res.json({ application_id: before.id, stage: before.stage, status: nextStatus, decided_at: timestamp });
  });

  router.get("/requisitions/:id/candidate-options", requireStaff, (req, res) => {
    const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
    if (!requisition) return res.status(404).json({ error: "Requisition not found" });
    if (!recruiterCanAccessRequisition(requisition.id, roleFromReq(req))) {
      return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "You can only attach candidates to requisitions assigned to you."));
    }
    const filters = z.object({
      q: z.string().trim().max(200).optional(),
      source: z.string().trim().max(80).optional(),
      min_fit: z.coerce.number().int().min(0).max(100).optional(),
      max_notice: z.coerce.number().int().min(0).max(365).optional()
    }).parse(req.query);
    const { text, minFit } = parseCandidateOptionQuery(filters.q);
    const minimumFit = Math.max(minFit ?? 0, filters.min_fit ?? 0);
    const criteria = cvBankCriteria(
      parseJson(requisition.required_skills_json),
      parseJson(requisition.nice_to_have_json),
      requisition.jd_summary,
      commonResumeSkills
    );
    const candidates = all(`
      SELECT c.id, c.full_name, c.email_normalized, c.phone_normalized, c.location, c.work_auth, c.source,
             c.expected_ctc, c.notice_period_days, c.skills_json, c.languages_json, c.profile_json
      FROM candidates c
      WHERE c.tenant_id = ?
        AND c.directory_archived_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM applications a
          WHERE a.candidate_id = c.id AND a.tenant_id = c.tenant_id
            AND (a.requisition_id = ? AND a.status != 'Removed'
              OR a.status NOT IN ('Removed', 'Rejected', 'Closed', 'Withdrawn', 'Client Rejected'))
        )
      ORDER BY c.last_activity_at DESC, c.full_name ASC, c.id ASC
    `, tenantId(), requisition.id);
    const sources = [...new Set(candidates.map((candidate) => candidate.source).filter(Boolean))].sort();
    const results = candidates.flatMap((candidate) => {
      if (filters.source && candidate.source !== filters.source) return [];
      if (filters.max_notice !== undefined && candidate.notice_period_days > filters.max_notice) return [];
      const skills = parseJson(candidate.skills_json, []);
      const profile = parseJson(candidate.profile_json, {});
      const searchText = [
        candidate.full_name, candidate.email_normalized, candidate.phone_normalized, candidate.location,
        candidate.work_auth, candidate.source, profile.current_company, profile.current_designation, ...skills
      ].join(" ").toLowerCase();
      if (text && !searchText.includes(text)) return [];
      const languages = parseJson(candidate.languages_json, []);
      const match = cvBankMatch(criteria, skills, languages);
      if (minimumFit && (match.score === null || match.score < minimumFit)) return [];
      return [{
        id: candidate.id,
        full_name: candidate.full_name,
        location: candidate.location,
        work_auth: candidate.work_auth,
        source: candidate.source,
        expected_ctc: candidate.expected_ctc,
        notice_period_days: candidate.notice_period_days,
        skills,
        languages,
        fit_score: match.score,
        matched_skills: [...match.required.matched, ...match.preferred.matched],
        missing_skills: [...match.required.missing, ...match.preferred.missing],
        required_match: match.required,
        preferred_match: match.preferred
      }];
    }).sort((left, right) => (right.fit_score ?? -1) - (left.fit_score ?? -1)
      || right.required_match.matched.length - left.required_match.matched.length);
    res.json({ requisition_id: Number(requisition.id), candidates: results.slice(0, 25), total: results.length, sources, matching_basis: criteria.basis });
  });

  router.post("/requisitions/:id/applications", requireStaff, (req, res) => {
    const body = z.object({
      candidate_id: z.coerce.number().int().positive(),
      stage: z.enum(STAGES).optional().default("Applied"),
      source: z.string().trim().min(1).max(80).optional()
    }).parse(req.body);
    const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
    if (!requisition) return res.status(404).json({ error: "Requisition not found" });
    if (!recruiterCanAccessRequisition(requisition.id, roleFromReq(req))) {
      return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "You can only attach candidates to requisitions assigned to you."));
    }
    if (!["Open", "Approved", "Approved for Recruitment"].includes(requisition.status)) {
      return res.status(409).json({ error: "Candidate profiles can be added after the requisition is approved and open." });
    }
    const candidate = one("SELECT * FROM candidates WHERE id = ? AND tenant_id = ?", body.candidate_id, tenantId());
    if (!candidate) return res.status(404).json({ error: "Candidate profile not found" });
    if (candidate.directory_archived_at) return res.status(409).json({ error: "Restore this profile to the directory before attaching it." });
    update("applications", {
      status: "Rejected",
      updated_at: nowIso()
    }, `candidate_id = ? AND tenant_id = ?
      AND status NOT IN ('Rejected', 'Closed', 'Withdrawn', 'Client Rejected', 'Removed', 'Hired', 'Joined')
      AND (
        SELECT i.outcome
        FROM interviews i
        WHERE i.application_id = applications.id
        ORDER BY i.scheduled_start DESC, i.id DESC
        LIMIT 1
      ) = 'Rejected'`, [candidate.id, tenantId()]);
    const activeAssignment = activeCandidateAssignment(candidate.id);
    if (activeAssignment && Number(activeAssignment.requisition_id) !== Number(requisition.id)) {
      return res.status(409).json({
        error: `${candidate.full_name} is already assigned to ${activeAssignment.req_code} under ${activeAssignment.assigned_recruiter || "another recruiter"}. Remove that requisition assignment before attaching the candidate again.`,
        code: "CANDIDATE_ALREADY_ASSIGNED"
      });
    }
    const existing = one("SELECT * FROM applications WHERE candidate_id = ? AND requisition_id = ? AND tenant_id = ?", candidate.id, requisition.id, tenantId());
    if (existing && !["Removed", "Rejected", "Closed", "Withdrawn", "Client Rejected"].includes(existing.status)) {
      return res.status(409).json({ error: "This candidate is already attached to the requisition." });
    }
    attachCandidate(req, requisition, candidate, body, existing);
    res.status(201).json(requisitionDetail(requisition.id, roleFromReq(req)));
  });

  function activeCandidateAssignment(candidateId) {
    return one(`
      SELECT a.id, a.requisition_id, a.stage, a.status, r.req_code, u.full_name AS assigned_recruiter
      FROM applications a
      JOIN requisitions r ON r.id = a.requisition_id
      LEFT JOIN users u ON u.id = r.recruiter_id
      WHERE a.candidate_id = ? AND a.tenant_id = ?
        AND a.status NOT IN ('Removed', 'Rejected', 'Closed', 'Withdrawn', 'Client Rejected')
      ORDER BY a.updated_at DESC, a.id DESC
      LIMIT 1
    `, candidateId, tenantId());
  }

  function attachCandidate(req, requisition, candidate, body, existing) {
    const fit = candidateFitForRequisition(candidate, requisition);
    const applicationValues = {
      stage: body.stage,
      score: fit.score,
      status: "Active",
      knockout_flags_json: JSON.stringify(fit.knockoutFlags),
      matched_skills_json: JSON.stringify(fit.matchedSkills),
      missing_skills_json: JSON.stringify(fit.missingSkills),
      source: body.source || candidate.source || "Talent Pool",
      referred_by_user_id: actorId(req),
      submitted_at: nowIso(),
      updated_at: nowIso()
    };
    const applicationId = existing?.id || insert("applications", {
      tenant_id: tenantId(),
      candidate_id: candidate.id,
      requisition_id: requisition.id,
      ...applicationValues
    });
    if (existing) {
      update("applications", applicationValues, "id = ? AND requisition_id = ? AND tenant_id = ?", [existing.id, requisition.id, tenantId()]);
    }
    insert("application_events", {
      application_id: applicationId,
      event_type: existing ? "candidate.reattached" : "candidate.attached",
      from_stage: null,
      to_stage: body.stage,
      actor_user_id: actorId(req),
      notes: `${candidate.full_name} added to ${requisition.req_code} from requisition workspace.`,
      created_at: nowIso()
    });
    audit(req, "Application", applicationId, "candidate.attached", null, {
      requisition_id: requisition.id,
      candidate_id: candidate.id,
      stage: body.stage,
      score: fit.score,
      source: applicationValues.source
    });
    enqueue("application", applicationId, "application.candidate.attached", { applicationId, requisitionId: requisition.id, candidateId: candidate.id });
  }

  function sourcingRequisition(req, res, next) {
    const role = roleFromReq(req);
    if (!["Admin", "Divisional Manager", "TA Lead", "Recruiter"].includes(role)) {
      return res.status(403).json({ error: "Your role cannot import candidates." });
    }
    const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", req.params.id, tenantId());
    if (!requisition) return res.status(404).json({ error: "Requisition not found" });
    if (!recruiterCanAccessRequisition(requisition.id, role)) {
      return res.status(403).json({ error: "You can only import candidates for requisitions assigned to you." });
    }
    if (!["Open", "Approved", "Approved for Recruitment"].includes(requisition.status)) {
      return res.status(409).json({ error: "Candidate profiles can be added after the requisition is approved for recruitment." });
    }
    res.locals.sourcingRequisition = requisition;
    next();
  }

  router.post("/requisitions/:id/sourcing-import", requireStaff, sourcingRequisition, (req, res) => {
    const { source, rows } = z.object({
      source: z.enum(applicationSources),
      rows: z.array(z.object({
        row: z.number().int().min(2),
        full_name: z.string(),
        email: z.string(),
        phone: z.string().default(""),
        location: z.string().default(""),
        skills: z.string().default("")
      })).min(1).max(100)
    }).parse(req.body);
    const requisition = res.locals.sourcingRequisition;
    const results = withTransaction(() => {
      one("SELECT id FROM tenants WHERE id = ? FOR NO KEY UPDATE", requisition.tenant_id);
      return rows.map((row) => importCandidate(req, requisition, source, row));
    });
    res.json({ results, imported: results.filter((row) => row.status === "imported").length });
  });

  function importCandidate(req, requisition, source, row) {
    const result = { row: row.row };
    const parsed = sourcingImportRow.safeParse(row);
    if (!parsed.success) {
      const field = parsed.error.issues[0].path[0];
      return { ...result, status: "skipped", reason: `Missing or invalid ${String(field).replaceAll("_", " ")}.` };
    }
    const { full_name, email, phone, location, skills } = parsed.data;
    const tenant = tenantId();
    if (phone && one("SELECT id FROM candidates WHERE tenant_id = ? AND phone_normalized = ? AND email_normalized IS DISTINCT FROM ? LIMIT 1", tenant, phone, email)) {
      return { ...result, status: "skipped", reason: "That phone number matches a profile with a different email. Review it in the candidate directory." };
    }
    let candidate = one("SELECT * FROM candidates WHERE tenant_id = ? AND email_normalized = ? FOR UPDATE", tenant, email);
    if (candidate) {
      if (candidate.directory_archived_at) return { ...result, status: "skipped", reason: "The matching profile is archived." };
      if (one("SELECT id FROM applications WHERE tenant_id = ? AND requisition_id = ? AND candidate_id = ?", tenant, requisition.id, candidate.id)) {
        return { ...result, status: "skipped", reason: "This candidate already has an application for this requisition." };
      }
      if (activeCandidateAssignment(candidate.id)) {
        return { ...result, status: "skipped", reason: "This candidate is active on another requisition." };
      }
    } else {
      const timestamp = nowIso();
      const profile = {
        tenant_id: tenant, full_name, email_normalized: email, phone_normalized: phone || null,
        location: location || "Not specified", nationality: "Not specified", work_auth: "Not specified",
        currency: requisition.currency, notice_period_days: 30, skills_json: JSON.stringify(skills.split(/[;,]/).map((skill) => skill.trim()).filter(Boolean)),
        languages_json: "[]", profile_json: JSON.stringify({ created_from: "sourcing_import" }),
        source, created_at: timestamp, last_activity_at: timestamp
      };
      candidate = { ...profile, id: insert("candidates", profile) };
      audit(req, "Candidate", candidate.id, "candidate.imported", null, { requisition_id: requisition.id, source });
    }
    attachCandidate(req, requisition, candidate, { stage: "Applied", source });
    return { ...result, status: "imported" };
  }

  function resumeImportTarget(requisition, identity) {
    const tenant = requisition.tenant_id;
    const matches = all(`
      SELECT DISTINCT c.id
      FROM document_metadata dm
      JOIN candidates c ON c.id = dm.candidate_id AND c.tenant_id = dm.tenant_id
      WHERE dm.tenant_id = ? AND lower(dm.category) IN ('resume', 'cv') AND dm.checksum = ?
      LIMIT 2
    `, tenant, identity.checksum);
    const byEmail = identity.email && one("SELECT * FROM candidates WHERE tenant_id = ? AND email_normalized = ?", tenant, identity.email);
    if (matches.length > 1 || (matches.length && byEmail && matches[0].id !== byEmail.id)) {
      return { reason: "The CV and parsed email match different profiles. Review these profiles in the candidate directory." };
    }
    const sameFile = matches.length === 1;
    const candidate = sameFile ? one("SELECT * FROM candidates WHERE tenant_id = ? AND id = ?", tenant, matches[0].id) : byEmail;
    if (!candidate && (!identity.email || !identity.name)) {
      return { reason: "A readable name and email are required. Try a text-based CV or add the profile manually." };
    }
    if (identity.phone && one("SELECT id FROM candidates WHERE tenant_id = ? AND phone_normalized = ? AND id <> ? LIMIT 1", tenant, identity.phone, candidate?.id || 0)) {
      return { reason: "The phone number matches a different candidate profile. Review the match in the candidate directory." };
    }
    if (!candidate) return { sameFile };
    if (candidate.directory_archived_at) return { reason: "The matching profile is archived." };
    const application = one("SELECT * FROM applications WHERE tenant_id = ? AND requisition_id = ? AND candidate_id = ?", tenant, requisition.id, candidate.id);
    if (application && ["Removed", "Closed", "Rejected", "Withdrawn", "Client Rejected", "Hired", "Joined"].includes(application.status)) {
      return { reason: "This candidate already has a closed application for the requisition." };
    }
    if (application && sameFile) return { reason: "This CV is already attached to a candidate on this requisition." };
    const assignment = activeCandidateAssignment(candidate.id);
    if (assignment && Number(assignment.requisition_id) !== Number(requisition.id)) {
      return { reason: "The matching candidate is active on another requisition." };
    }
    return { candidate, application, sameFile };
  }

  function saveImportedResume(req, requisition, source, parsed, identity, file, stored) {
    return withTransaction(() => {
      one("SELECT id FROM tenants WHERE id = ? FOR NO KEY UPDATE", requisition.tenant_id);
      const current = one("SELECT * FROM requisitions WHERE tenant_id = ? AND id = ? FOR NO KEY UPDATE", requisition.tenant_id, requisition.id);
      if (!current || !["Open", "Approved", "Approved for Recruitment"].includes(current.status)
        || !recruiterCanAccessRequisition(requisition.id, roleFromReq(req))) {
        return { status: "skipped", reason: "This requisition is no longer available for import." };
      }
      const target = resumeImportTarget(current, identity);
      if (target.reason) return { status: "skipped", reason: target.reason };
      if (!target.sameFile && !stored) return { status: "skipped", reason: "The existing CV changed during import. Retry this file." };
      const timestamp = nowIso();
      let candidate = target.candidate;
      if (!candidate) {
        const notice = parsed.notice_period_days;
        const values = {
          tenant_id: current.tenant_id,
          full_name: identity.name,
          email_normalized: identity.email,
          phone_normalized: identity.phone || null,
          nationality: "Not specified",
          location: parsed.location || "Not specified",
          work_auth: parsed.work_auth || "Not specified",
          notice_period_days: Number.isInteger(notice) && notice >= 0 && notice <= 365 ? notice : 30,
          currency: current.currency,
          skills_json: JSON.stringify(parsed.skills || []),
          languages_json: JSON.stringify(parsed.languages || []),
          profile_json: JSON.stringify({
            created_from: "sourcing_resume_import", current_company: parsed.current_company,
            current_designation: parsed.current_designation, experience_years: parsed.experience_years,
            linkedin_url: parsed.linkedin_url, certifications: parsed.certifications, summary: parsed.summary
          }),
          source, source_ref: file.originalname, created_at: timestamp, last_activity_at: timestamp
        };
        candidate = { ...values, id: insert("candidates", values) };
        audit(req, "Candidate", candidate.id, "candidate.imported", null, { requisition_id: current.id, source });
      }
      if (!target.sameFile) {
        const blobId = `${stored.provider}://${stored.storagePath}`;
        const documentId = insert("candidate_documents", {
          candidate_id: candidate.id, category: "Resume", blob_id: blobId,
          file_name: file.originalname, status: "Received", created_at: timestamp
        });
        insert("document_metadata", {
          tenant_id: current.tenant_id, candidate_id: candidate.id, entity_type: "Candidate", entity_id: candidate.id,
          category: "Resume", file_name: file.originalname, file_type: contentTypeForDownload(file.originalname),
          storage_provider: stored.provider, storage_path: stored.storagePath, checksum: identity.checksum,
          uploaded_by_user_id: actorId(req), retention_policy: "tenant_default", created_at: timestamp
        });
        update("candidates", { resume_blob_id: blobId, last_activity_at: timestamp }, "id = ? AND tenant_id = ?", [candidate.id, current.tenant_id]);
        audit(req, "CandidateDocument", documentId, "resume.imported", null, { candidate_id: candidate.id, requisition_id: current.id, source });
      }
      if (!target.application) attachCandidate(req, current, candidate, { stage: "Applied", source });
      return {
        status: target.application ? "updated" : "imported",
        candidate_name: candidate.full_name,
        kept_upload: !target.sameFile
      };
    });
  }

  router.post("/requisitions/:id/sourcing-resumes", requireStaff, sourcingRequisition, sourcingResumeUpload, async (req, res) => {
    const file = req.file;
    const validation = validateUploadedDocument(file);
    if (!validation.valid) return res.json({ status: "skipped", reason: validation.message });
    const source = z.enum(applicationSources).parse(req.body.source);
    const requisition = res.locals.sourcingRequisition;
    const { parsed } = await readResumeForIntake(file, parseJson(requisition.required_skills_json));
    const email = z.string().trim().email().max(240).safeParse(parsed.email);
    const phone = String(parsed.phone || "").replace(/\D/g, "");
    const name = String(parsed.full_name || "").trim();
    const identity = {
      email: email.success ? email.data.toLowerCase() : "",
      name: /^[\p{L}][\p{L}\p{M}.'’ -]{1,119}$/u.test(name) ? name : "",
      phone: phone.length >= 8 && phone.length <= 16 ? phone : "",
      checksum: crypto.createHash("sha256").update(file.buffer).digest("hex")
    };
    const initial = resumeImportTarget(requisition, identity);
    if (initial.reason) return res.json({ status: "skipped", reason: initial.reason });
    const stored = initial.sameFile ? null : await documentStorage.putBuffer({
      buffer: file.buffer, tenantId: requisition.tenant_id, category: "Resume", fileName: file.originalname,
      contentType: contentTypeForDownload(file.originalname)
    });
    let result;
    try {
      result = saveImportedResume(req, requisition, source, parsed, identity, file, stored);
    } finally {
      if (stored && !result?.kept_upload) {
        await documentStorage.deleteObject(stored).catch(() => console.warn("Unable to clean up an unused sourcing CV upload."));
      }
    }
    const { kept_upload, ...response } = result;
    res.json(response);
  });

  router.delete("/requisitions/:id/applications/:applicationId", requireStaff, (req, res) => {
    const application = one(`
      SELECT a.*, c.full_name, r.req_code
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      WHERE a.id = ? AND a.requisition_id = ? AND a.tenant_id = ?
    `, req.params.applicationId, req.params.id, tenantId());
    if (!application) return res.status(404).json({ error: "Application not found for this requisition" });
    if (!recruiterCanAccessRequisition(application.requisition_id, roleFromReq(req))) {
      return res.status(403).json(apiError(req, "RECRUITER_REQUISITION_SCOPE_REQUIRED", "Only the recruiter assigned to this requisition can remove the candidate."));
    }
    const linkedSubmission = one("SELECT id FROM service_submission_candidates WHERE application_id = ? AND tenant_id = ? LIMIT 1", application.id, tenantId());
    if (linkedSubmission) {
      return res.status(409).json({ error: "This candidate has already been sent to a client. Close or decide the client submission before removing the requisition link." });
    }
    const removal = update(
      "applications",
      { status: "Removed", updated_at: nowIso() },
      "id = ? AND requisition_id = ? AND tenant_id = ? AND status != ?",
      [application.id, application.requisition_id, tenantId(), "Removed"]
    );
    if (!Number(removal?.changes || 0)) {
      return res.status(409).json({ error: "The candidate was not detached from this requisition. Refresh and try again." });
    }
    insert("application_events", {
      application_id: application.id,
      event_type: "candidate.removed_from_requisition",
      from_stage: application.stage,
      to_stage: null,
      actor_user_id: actorId(req),
      notes: `${application.full_name} removed from ${application.req_code}. Candidate profile remains in talent pool.`,
      created_at: nowIso()
    });
    audit(req, "Application", application.id, "candidate.removed_from_requisition", application, {
      requisition_id: application.requisition_id,
      candidate_id: application.candidate_id
    });
    const detail = requisitionDetail(application.requisition_id, roleFromReq(req));
    res.json({ ...detail, detached_application_id: application.id });
  });

  router.post("/requisitions/:id/applications/:applicationId/send-to-client", requireStaff, async (req, res) => {
    const clientSubmissionRoles = new Set(["Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager"]);
    if (!clientSubmissionRoles.has(roleFromReq(req))) {
      return res.status(403).json({
        error: "Your role is not permitted to submit candidate profiles directly to clients."
      });
    }
    const body = z.object({
      recruiter_comments: z.string().trim().max(1000).optional(),
      client_id: z.coerce.number().int().positive().optional()
    }).parse(req.body || {});
    const application = one(`
      SELECT a.*, c.full_name, c.email_normalized, c.phone_normalized, c.location AS candidate_location,
             c.work_auth, c.notice_period_days, c.expected_ctc, c.skills_json, c.languages_json,
             r.req_code, r.status AS requisition_status, r.budget_min, r.budget_max, r.currency,
             r.priority, r.target_start_date, r.required_skills_json,
             p.title, p.grade, p.band, d.name AS department, l.city, l.country
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      JOIN departments d ON d.id = p.department_id
      JOIN locations l ON l.id = p.location_id
      WHERE a.id = ? AND a.requisition_id = ? AND a.tenant_id = ?
    `, req.params.applicationId, req.params.id, tenantId());
    if (!application) return res.status(404).json({ error: "Application not found for this requisition" });

    const timestamp = nowIso();
    let client = null;
    if (body.client_id) {
      client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", body.client_id, tenantId());
      if (!client) return res.status(404).json({ error: "Selected client was not found" });
    }

    let requirement = one(`
      SELECT sr.*, sc.name AS service_client_name
      FROM service_requirements sr
      JOIN service_clients sc ON sc.id = sr.service_client_id
      WHERE sr.requisition_id = ? AND sr.tenant_id = ?
        ${client ? "AND sr.service_client_id = ?" : ""}
      ORDER BY sr.updated_at DESC, sr.id DESC
      LIMIT 1
    `, ...(client ? [application.requisition_id, tenantId(), client.id] : [application.requisition_id, tenantId()]));

    client = requirement
      ? one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", requirement.service_client_id, tenantId())
      : client;
    if (!client) {
      client = one("SELECT * FROM service_clients WHERE tenant_id = ? AND status = 'Active' ORDER BY updated_at DESC, id DESC LIMIT 1", tenantId());
    }
    if (!client) {
      const clientId = insert("service_clients", {
        tenant_id: tenantId(),
        client_code: nextScopedCode("service_clients", "client_code", "SVC-CLI"),
        name: "Client Review Workspace",
        industry: application.department || "Recruitment",
        region: application.country || "GCC / MEA",
        client_type: "Corporate Client",
        primary_contact_name: "Client Hiring Team",
        primary_contact_email: "client.review@example.com",
        primary_contact_phone: "",
        status: "Active",
        notes: "Auto-created from requisition candidate submission.",
        metadata_json: JSON.stringify({ source: "requisition_send_to_client", requisition_id: application.requisition_id }),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });
      client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", clientId, tenantId());
    }

    if (!requirement) {
      const requirementCode = nextScopedCode("service_requirements", "requirement_code", "SVC-REQ");
      const contractId = insert("service_contracts", {
        tenant_id: tenantId(),
        service_client_id: client.id,
        contract_code: nextScopedCode("service_contracts", "contract_code", "SVC-CON"),
        fee_model: "contingency",
        fee_percentage: 12,
        currency: application.currency || "AED",
        replacement_days: 60,
        payment_terms_days: 30,
        start_date: timestamp.slice(0, 10),
        end_date: null,
        status: "Draft",
        rate_card_json: JSON.stringify({
          source: "requisition_send_to_client",
          requirement_specific: true,
          source_requisition_id: application.requisition_id,
          source_requisition_code: application.req_code
        }),
        terms_json: JSON.stringify({
          approval_required: true,
          invoice_trigger: "placement_joined",
          billing_contact_ready: false,
          sla_ready: false,
          requirement_specific: true,
          linked_requirement_code: requirementCode
        }),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });
      const requirementId = insert("service_requirements", {
        tenant_id: tenantId(),
        service_client_id: client.id,
        service_contract_id: contractId,
        requisition_id: application.requisition_id,
        requirement_code: requirementCode,
        title: application.title,
        department: application.department,
        location: `${application.city}, ${application.country}`,
        headcount: 1,
        priority: application.priority || "Medium",
        status: "Delivery",
        required_skills_json: application.required_skills_json || "[]",
        experience_level: application.grade || application.band || "Professional",
        work_mode: "Hybrid",
        budget_min: application.budget_min,
        budget_max: application.budget_max,
        currency: application.currency || "AED",
        target_start_date: application.target_start_date,
        fulfillment_strategy_json: JSON.stringify({ source: "requisition_send_to_client", recruiter_ready: true }),
        risk_summary_json: JSON.stringify({ status: "Client review", notes: "Created directly from requisition candidate submission." }),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });
      update("service_contracts", {
        terms_json: JSON.stringify({
          approval_required: true,
          invoice_trigger: "placement_joined",
          billing_contact_ready: false,
          sla_ready: false,
          requirement_specific: true,
          linked_service_requirement_id: requirementId,
          linked_requirement_code: requirementCode
        }),
        updated_at: timestamp
      }, "id = ?", [contractId]);
      insert("service_requirement_events", {
        tenant_id: tenantId(),
        service_requirement_id: requirementId,
        previous_status: null,
        new_status: "Delivery",
        event_type: "created_from_requisition_submission",
        reason: `${application.req_code} candidate sent to client review.`,
        actor_user_id: actorId(req),
        correlation_id: req.correlationId || null,
        metadata_json: JSON.stringify({ requisition_id: application.requisition_id, application_id: application.id }),
        created_at: timestamp
      });
      requirement = one("SELECT sr.*, sc.name AS service_client_name FROM service_requirements sr JOIN service_clients sc ON sc.id = sr.service_client_id WHERE sr.id = ? AND sr.tenant_id = ?", requirementId, tenantId());
    }

    const submissionId = insert("service_client_submissions", {
      tenant_id: tenantId(),
      service_requirement_id: requirement.id,
      service_client_id: requirement.service_client_id,
      submission_code: nextScopedCode("service_client_submissions", "submission_code", "SVC-SUB"),
      title: `${application.title} shortlist packet`,
      status: "Client Review",
      recruiter_comments: body.recruiter_comments || "Submitted directly from the requisition workspace.",
      masking_policy_json: JSON.stringify({ hide_contact: true, expose_resume: true, source: "requisition_workspace" }),
      submitted_by: actorId(req),
      submitted_at: timestamp,
      created_at: timestamp,
      updated_at: timestamp
    });

    insert("service_submission_candidates", {
      tenant_id: tenantId(),
      service_client_submission_id: submissionId,
      application_id: application.id,
      candidate_id: application.candidate_id,
      suitability_score: application.score,
      status: "Submitted",
      profile_snapshot_json: JSON.stringify({
        candidate_name: application.full_name,
        location: application.candidate_location,
        work_auth: application.work_auth,
        skills: parseJson(application.skills_json, []),
        languages: parseJson(application.languages_json, []),
        notice_period_days: application.notice_period_days,
        expected_ctc: application.expected_ctc,
        match_score: application.score,
        matched_skills: parseJson(application.matched_skills_json, []),
        missing_skills: parseJson(application.missing_skills_json, [])
      }),
      recruiter_comments: body.recruiter_comments || null,
      submitted_at: timestamp,
      decision_at: null,
      updated_at: timestamp
    });

    update("applications", { status: "Client Submitted", updated_at: timestamp }, "id = ?", [application.id]);
    insert("application_events", {
      application_id: application.id,
      event_type: "client_submitted",
      from_stage: application.stage,
      to_stage: application.stage,
      actor_user_id: actorId(req),
      notes: `${application.full_name} sent to ${requirement.service_client_name || client.name} client portal review.`,
      created_at: timestamp
    });
    audit(req, "Application", application.id, "client_submitted", application, {
      submission_id: submissionId,
      requirement_id: requirement.id,
      client_id: requirement.service_client_id
    });
    enqueue("service_client_submission", submissionId, "service.client_submission.created", {
      submission_id: submissionId,
      requisition_id: application.requisition_id,
      application_id: application.id,
      candidate_id: application.candidate_id
    });
    const emailDelivery = await sendClientSubmissionEmail(req, {
      client,
      requirement,
      application,
      submissionId
    });
    const portalUrl = `${req.protocol}://${req.get("host")}/client-portal/sign-in`;
    const clientEmailSubject = `${requirement?.requirement_code || application.req_code || "Requirement"} shortlist packet ready`;
    const clientEmailText = [
      `Hi ${client.primary_contact_name || client.name || "there"},`,
      "",
      "A candidate profile has been submitted for your review by ACME Global Hub.",
      `Requirement: ${requirement?.title || application.title}`,
      `Candidate: ${application.full_name}`,
      `Submission ID: ${submissionId}`,
      "",
      `Open the client portal to review: ${portalUrl}`,
      "",
      "ACME Global Hub"
    ].join("\n");
    enqueue(
      "service_client_submission",
      submissionId,
      emailDelivery.sent ? "service.client_submission.client_email_sent" : "service.client_submission.client_email_queued",
      {
        submission_id: submissionId,
        requisition_id: application.requisition_id,
        application_id: application.id,
        candidate_id: application.candidate_id,
        to: client.primary_contact_email || null,
        subject: clientEmailSubject,
        text: clientEmailText,
        html: `<p>Hi ${htmlEscape(client.primary_contact_name || client.name || "there")},</p><p>A candidate profile has been submitted for your review by ACME Global Hub.</p><p><strong>Requirement:</strong> ${htmlEscape(requirement?.title || application.title)}</p><p><strong>Candidate:</strong> ${htmlEscape(application.full_name)}</p><p><strong>Submission ID:</strong> ${htmlEscape(submissionId)}</p><p><a href="${htmlEscape(portalUrl)}">Open the client portal to review</a>.</p><p>ACME Global Hub</p>`,
        delivery: emailDelivery
      }
    );
    res.status(201).json({
      ...requisitionDetail(application.requisition_id, roleFromReq(req)),
      client_submission: {
        id: submissionId,
        status: "Client Review",
        client_name: requirement.service_client_name || client.name,
        email_delivery: emailDelivery
      }
    });
  });

  router.post("/applications/:id/transition", requireStaff, transitionApplication);
  router.post("/applications/:id/stage", requireStaff, transitionApplication);
  router.post("/applications/:id/manual-route", requireStaff, manualRouteApplication);

  return router;
}
