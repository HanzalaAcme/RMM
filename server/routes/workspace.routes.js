import express from "express";
import { z } from "zod";

export function createWorkspaceRouter({
  all,
  one,
  insert,
  update,
  nowIso,
  tenantId,
  actorId,
  requireStaff,
  roleFromReq,
  candidateRows,
  requisitionRows,
  requisitionDto,
  requisitionDetail,
  pipelineRows,
  interviewRows,
  offerRows,
  agencyRows,
  talentPoolRows,
  jobPostingRows,
  integrationRows,
  preboardingRows,
  reports
}) {
  const router = express.Router();

  function like(term) {
    return `%${String(term || "").trim().toLowerCase()}%`;
  }

  function parseJson(value, fallback) {
    try {
      return value ? JSON.parse(value) : fallback;
    } catch {
      return fallback;
    }
  }

  function applicationContext(applicationId, role) {
    const card = pipelineRows(role).flatMap((column) => column.cards).find((item) => Number(item.id) === Number(applicationId));
    if (!card) return null;
    return {
      ...card,
      events: all(`
        SELECT ae.*, u.full_name AS actor_name
        FROM application_events ae
        LEFT JOIN users u ON u.id = ae.actor_user_id
        WHERE ae.application_id = ?
        ORDER BY ae.created_at DESC
      `, applicationId),
      interviews: interviewRows(role).filter((row) => Number(row.application_id) === Number(applicationId)),
      offers: offerRows(role).filter((row) => Number(row.application_id) === Number(applicationId)),
      assessments: all("SELECT * FROM assessments WHERE application_id = ? ORDER BY completed_at DESC, id DESC", applicationId),
      preboarding: preboardingRows(role).filter((row) => Number(row.application_id) === Number(applicationId)),
      subsections: ["candidate", "requisition", "events", "interviews", "offers", "assessments", "preboarding", "allowed_transitions"]
    };
  }

  function candidateContext(candidateId, role) {
    const candidate = candidateRows(role).find((item) => Number(item.id) === Number(candidateId));
    if (!candidate) return null;
    const applicationIds = (candidate.applications || []).map((item) => Number(item.id));
    return {
      ...candidate,
      consents: all("SELECT * FROM candidate_consents WHERE candidate_id = ? ORDER BY captured_at DESC", candidateId),
      documents: all("SELECT * FROM candidate_documents WHERE candidate_id = ? ORDER BY created_at DESC", candidateId),
      applications_detail: applicationIds.map((id) => applicationContext(id, role)).filter(Boolean),
      interviews: interviewRows(role).filter((row) => applicationIds.includes(Number(row.application_id))),
      offers: offerRows(role).filter((row) => applicationIds.includes(Number(row.application_id))),
      preboarding: preboardingRows(role).filter((row) => Number(row.candidate_id) === Number(candidateId)),
      duplicate_policy: {
        email_or_phone: "Block and review merge",
        name_similarity: "Manual review",
        protected_fields: "Excluded from ranking"
      },
      ai_readout: {
        profile_quality: candidate.resume_blob_id ? "Resume attached" : "Resume not attached",
        consent_ready: candidate.consent_flag ? "Consent captured" : "Consent missing",
        active_applications: applicationIds.length
      },
      subsections: ["profile", "consents", "documents", "applications_detail", "interviews", "offers", "preboarding", "duplicate_policy", "ai_readout"]
    };
  }

  function interviewContext(interviewId, role) {
    const interview = interviewRows(role).find((row) => Number(row.id) === Number(interviewId));
    if (!interview) return null;
    return {
      ...interview,
      panelists: all(`
        SELECT ip.*, u.full_name, u.email
        FROM interview_panelists ip
        JOIN users u ON u.id = ip.user_id
        WHERE ip.interview_id = ?
        ORDER BY ip.role_label, u.full_name
      `, interviewId),
      scorecards: all("SELECT * FROM scorecards WHERE interview_id = ? ORDER BY submitted_at DESC", interviewId)
        .map((row) => ({ ...row, criteria: parseJson(row.criteria_json, []) })),
      application: applicationContext(interview.application_id, role),
      subsections: ["schedule", "panelists", "scorecards", "application"]
    };
  }

  function offerContext(offerId, role) {
    const offer = offerRows(role).find((row) => Number(row.id) === Number(offerId));
    if (!offer) return null;
    return {
      ...offer,
      envelopes: all("SELECT * FROM signature_envelopes WHERE offer_id = ? ORDER BY created_at DESC", offerId),
      application: applicationContext(offer.application_id, role),
      decision_support: {
        variance_percent: offer.variance_percent,
        expiry_date: offer.expiry_date,
        acceptance_risk: Number(offer.variance_percent || 0) > 20 ? "Review compensation variance" : "Normal range"
      },
      subsections: ["compensation", "approvals", "envelopes", "application", "decision_support"]
    };
  }

  function preboardingTaskContext(taskId, role) {
    const task = preboardingRows(role).find((row) => Number(row.id) === Number(taskId));
    if (!task) return null;
    return {
      ...task,
      candidate: task.candidate_id ? candidateContext(task.candidate_id, role) : null,
      application: task.application_id ? applicationContext(task.application_id, role) : null,
      evidence: all(`
        SELECT cd.*
        FROM candidate_documents cd
        WHERE cd.candidate_id = ?
        ORDER BY cd.created_at DESC
      `, task.candidate_id),
      guidance: task.status === "Completed"
        ? "Task is complete. Keep evidence attached for audit and onboarding readiness."
        : "Follow up with the owner and close this task before joining date risk increases.",
      subsections: ["task", "candidate", "application", "evidence", "guidance"]
    };
  }

  function jobPostingContext(postingId, role) {
    const posting = jobPostingRows().find((row) => Number(row.id) === Number(postingId));
    if (!posting) return null;
    return {
      ...posting,
      requisition: requisitionDetail(posting.requisition_id, role),
      publishing_policy: {
        source_tag_required: true,
        localized_copy_required: posting.locale?.toLowerCase().startsWith("ar"),
        agency_channels_require_vendor_assignment: posting.channel?.toLowerCase().includes("agenc")
      },
      ai_checks: [
        "Optimize wording before posting",
        "Confirm source tag and locale",
        "Check channel readiness and duplicate posting risk"
      ],
      subsections: ["posting", "requisition", "publishing_policy", "ai_checks"]
    };
  }

  function talentPoolContext(poolId) {
    const pool = talentPoolRows().pools.find((row) => Number(row.id) === Number(poolId));
    if (!pool) return null;
    return {
      ...pool,
      members: all(`
        SELECT tpm.*, c.full_name, c.location, c.source, c.skills_json
        FROM talent_pool_members tpm
        JOIN candidates c ON c.id = tpm.candidate_id
        WHERE tpm.pool_id = ?
        ORDER BY tpm.added_at DESC
      `, poolId).map((row) => ({ ...row, skills: parseJson(row.skills_json, []) })),
      subsections: ["summary", "members", "campaigns", "tags"]
    };
  }

  function ensureOperationalNotifications(req) {
    const tenant = tenantId();
    const userId = actorId(req);
    const existingRecent = one("SELECT COUNT(*) AS count FROM notifications WHERE tenant_id = ? AND user_id IS ? AND created_at > ?", tenant, userId, new Date(Date.now() - 60 * 60 * 1000).toISOString())?.count || 0;
    if (existingRecent) return;
    const pendingApproval = all(`
      SELECT r.id, r.req_code, p.title
      FROM requisitions r
      JOIN positions p ON p.id = r.position_id
      WHERE r.tenant_id = ? AND r.status = 'Pending Approval'
      ORDER BY r.updated_at DESC
      LIMIT 3
    `, tenant);
    const feedbackDue = all(`
      SELECT i.id, c.full_name
      FROM interviews i
      JOIN applications a ON a.id = i.application_id
      JOIN candidates c ON c.id = a.candidate_id
      WHERE a.tenant_id = ? AND i.outcome IN ('Scheduled', 'Feedback due')
      ORDER BY i.scheduled_start
      LIMIT 3
    `, tenant);
    const tasksDue = all(`
      SELECT pt.id, pt.title, c.full_name
      FROM preboarding_tasks pt
      JOIN candidates c ON c.id = pt.candidate_id
      WHERE c.tenant_id = ? AND pt.status <> 'Completed'
      ORDER BY pt.due_date
      LIMIT 3
    `, tenant);
    [
      ...pendingApproval.map((row) => ({
        title: `${row.req_code} pending approval`,
        body: row.title,
        severity: "Warning",
        entity_type: "requisition",
        entity_id: row.id,
        route: `/app/requisitions/${row.id}`
      })),
      ...feedbackDue.map((row) => ({
        title: "Interview feedback required",
        body: row.full_name,
        severity: "Info",
        entity_type: "interview",
        entity_id: row.id,
        route: `/app/interviews/${row.id}`
      })),
      ...tasksDue.map((row) => ({
        title: "Preboarding task pending",
        body: `${row.full_name}: ${row.title}`,
        severity: "Warning",
        entity_type: "preboarding_task",
        entity_id: row.id,
        route: `/app/preboarding?taskId=${row.id}`
      }))
    ].forEach((notification) => {
      insert("notifications", {
        tenant_id: tenant,
        user_id: userId,
        title: notification.title,
        body: notification.body,
        severity: notification.severity,
        entity_type: notification.entity_type,
        entity_id: notification.entity_id,
        route: notification.route,
        read_at: null,
        created_at: nowIso()
      });
    });
  }

  router.get("/search", requireStaff, (req, res) => {
    const query = z.string().min(1).max(120).parse(req.query.q || "");
    const term = like(query);
    const role = roleFromReq(req);
    const requisitions = all(`
      SELECT r.id, r.req_code, p.title
      FROM requisitions r
      JOIN positions p ON p.id = r.position_id
      WHERE r.tenant_id = ? AND (LOWER(r.req_code) LIKE ? OR LOWER(p.title) LIKE ?)
      ORDER BY r.updated_at DESC
      LIMIT 8
    `, tenantId(), term, term).map((row) => ({ type: "requisition", id: row.id, label: `${row.req_code} - ${row.title}`, route: `/app/requisitions/${row.id}` }));
    const candidates = candidateRows(role)
      .filter((candidate) => `${candidate.full_name} ${candidate.email || ""} ${(candidate.skills || []).join(" ")}`.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 8)
      .map((candidate) => ({ type: "candidate", id: candidate.id, label: candidate.full_name, route: `/app/candidates/${candidate.id}` }));
    const applications = all(`
      SELECT a.id, c.full_name, r.req_code, p.title
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE a.tenant_id = ? AND (LOWER(c.full_name) LIKE ? OR LOWER(r.req_code) LIKE ? OR LOWER(p.title) LIKE ?)
      ORDER BY a.updated_at DESC
      LIMIT 8
    `, tenantId(), term, term, term).map((row) => ({ type: "application", id: row.id, label: `${row.full_name} - ${row.req_code}`, route: `/app/pipeline/applications/${row.id}` }));
    const interviews = interviewRows(role)
      .filter((row) => `${row.candidate_name} ${row.req_code} ${row.requisition_title}`.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 6)
      .map((row) => ({ type: "interview", id: row.id, label: `${row.candidate_name} interview`, route: `/app/interviews/${row.id}` }));
    const offers = offerRows(role)
      .filter((row) => `${row.candidate_name} ${row.req_code} ${row.requisition_title}`.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 6)
      .map((row) => ({ type: "offer", id: row.id, label: `${row.candidate_name} offer`, route: `/app/offers/${row.id}` }));
    const agencies = agencyRows()
      .filter((row) => row.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 6)
      .map((row) => ({ type: "agency", id: row.id, label: row.name, route: `/app/agencies/${row.id}` }));
    const talent_pools = talentPoolRows().pools
      .filter((row) => row.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 6)
      .map((row) => ({ type: "talent_pool", id: row.id, label: row.name, route: `/app/talent-pools/${row.id}` }));
    res.json({ query, groups: { requisitions, candidates, applications, interviews, offers, agencies, talent_pools } });
  });

  router.get("/notifications", requireStaff, (req, res) => {
    ensureOperationalNotifications(req);
    const rows = all(`
      SELECT *
      FROM notifications
      WHERE tenant_id = ? AND (user_id IS NULL OR user_id IS ?)
      ORDER BY read_at IS NOT NULL, created_at DESC
      LIMIT 30
    `, tenantId(), actorId(req));
    res.json({ notifications: rows, unread_count: rows.filter((row) => !row.read_at).length });
  });

  router.patch("/notifications/:id/read", requireStaff, (req, res) => {
    const notification = one("SELECT * FROM notifications WHERE id = ? AND tenant_id = ? AND (user_id IS NULL OR user_id IS ?)", req.params.id, tenantId(), actorId(req));
    if (!notification) return res.status(404).json({ error: "Notification not found" });
    update("notifications", { read_at: nowIso() }, "id = ?", [notification.id]);
    res.json({ ...notification, read_at: nowIso() });
  });

  router.post("/notifications/read-all", requireStaff, (req, res) => {
    const readAt = nowIso();
    all("SELECT id FROM notifications WHERE tenant_id = ? AND (user_id IS NULL OR user_id IS ?) AND read_at IS NULL", tenantId(), actorId(req))
      .forEach((row) => update("notifications", { read_at: readAt }, "id = ?", [row.id]));
    res.json({ read_at: readAt });
  });

  router.get("/records/:type/:id", requireStaff, (req, res) => {
    const { type, id } = z.object({ type: z.string(), id: z.coerce.number() }).parse(req.params);
    const role = roleFromReq(req);
    if (type === "requisition") {
      const record = requisitionDetail(id, role);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "candidate") {
      const record = candidateContext(id, role);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "application") {
      const record = applicationContext(id, role);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "interview") {
      const record = interviewContext(id, role);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "offer") {
      const record = offerContext(id, role);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "offer_signature") {
      const record = offerContext(id, role);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "preboarding_task") {
      const record = preboardingTaskContext(id, role);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "job_posting") {
      const record = jobPostingContext(id, role);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "agency") {
      const record = agencyRows().find((row) => Number(row.id) === id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "talent_pool") {
      const record = talentPoolContext(id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "provider") {
      const record = integrationRows(req).providers.find((row) => Number(row.id) === id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "audit") {
      const record = all("SELECT * FROM audit_logs WHERE tenant_id = ? AND id = ?", tenantId(), id)[0];
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    res.status(404).json({ error: "Unsupported record type" });
  });

  router.get("/module-summaries", requireStaff, (req, res) => {
    res.json({
      requisitions: requisitionRows().map(requisitionDto),
      reports: reports(),
      postings: jobPostingRows(),
      preboarding: preboardingRows(roleFromReq(req)).slice(0, 10)
    });
  });

  return router;
}
