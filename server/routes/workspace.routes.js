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
  readClientRequirementPacket,
  auditRecord,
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

  function clientRegion(region, metadataJson) {
    const metadata = parseJson(metadataJson, {});
    const country = String(metadata.country || metadata.registration_country || "").trim().toLowerCase();
    if (!country) return region;
    const groups = [
      ["GCC", ["united arab emirates", "uae", "saudi arabia", "ksa", "qatar", "kuwait", "bahrain", "oman"]],
      ["Middle East", ["jordan", "lebanon", "iraq", "yemen", "palestine", "israel", "syria", "iran", "turkey", "türkiye"]],
      ["South Asia", ["india", "pakistan", "bangladesh", "sri lanka", "nepal", "bhutan", "maldives", "afghanistan"]],
      ["Southeast Asia", ["singapore", "malaysia", "indonesia", "philippines", "thailand", "vietnam", "cambodia", "laos", "myanmar", "brunei"]],
      ["East Asia", ["china", "japan", "south korea", "korea", "hong kong", "taiwan", "mongolia"]],
      ["Europe", ["united kingdom", "uk", "ireland", "france", "germany", "spain", "italy", "netherlands", "belgium", "switzerland", "austria", "poland", "portugal", "sweden", "norway", "denmark", "finland", "greece", "romania", "czech republic"]],
      ["North America", ["united states", "united states of america", "usa", "us", "canada", "mexico"]],
      ["Africa", ["south africa", "egypt", "morocco", "algeria", "tunisia", "kenya", "nigeria", "ghana", "ethiopia", "tanzania", "uganda", "rwanda"]],
      ["Oceania", ["australia", "new zealand", "fiji", "papua new guinea"]],
      ["South America", ["brazil", "argentina", "chile", "colombia", "peru", "ecuador", "uruguay", "paraguay", "bolivia", "venezuela"]]
    ];
    return groups.find(([, countries]) => countries.includes(country))?.[0]
      || metadata.country
      || region;
  }

  function applicationContext(applicationId, role, history = {}) {
    const card = pipelineRows(role, history).flatMap((column) => column.cards).find((item) => Number(item.id) === Number(applicationId));
    if (!card) return null;
    const recruiterOnlyEvidence = role === "Recruiter" ? {
      interview_reviews: all(`
        SELECT s.*, i.type AS interview_type, i.outcome AS interview_outcome,
               i.scheduled_start, u.full_name AS reviewer_name
        FROM scorecards s
        JOIN interviews i ON i.id = s.interview_id
        JOIN applications a ON a.id = i.application_id
        LEFT JOIN users u ON u.id = s.submitted_by_user_id
        WHERE a.id = ? AND a.tenant_id = ?
        ORDER BY s.submitted_at DESC, s.id DESC
      `, applicationId, tenantId()).map((review) => ({
        ...review,
        criteria: parseJson(review.criteria_json, {})
      })),
      ai_interview_runs: all(`
        SELECT id, agent_type, status, score, recommendation, completed_at, updated_at
        FROM ai_agent_runs
        WHERE application_id = ? AND tenant_id = ?
        ORDER BY updated_at DESC, id DESC
      `, applicationId, tenantId())
    } : {};
    return {
      ...card,
      ...recruiterOnlyEvidence,
      events: all(`
        SELECT ae.*, u.full_name AS actor_name
        FROM application_events ae
        LEFT JOIN users u ON u.id = ae.actor_user_id
        WHERE ae.application_id = ?
        ORDER BY ae.created_at DESC
      `, applicationId),
      interviews: interviewRows(role, history).filter((row) => Number(row.application_id) === Number(applicationId)),
      offers: offerRows(role, history).filter((row) => Number(row.application_id) === Number(applicationId)),
      assessments: all("SELECT * FROM assessments WHERE application_id = ? ORDER BY completed_at DESC, id DESC", applicationId),
      preboarding: preboardingRows(role, history).filter((row) => Number(row.application_id) === Number(applicationId)),
      recruiter_review_workspace: role === "Recruiter",
      subsections: ["candidate", "requisition", "events", "interviews", "interview_reviews", "ai_interview_runs", "offers", "assessments", "preboarding", "allowed_transitions"]
    };
  }

  function candidateContext(candidateId, role) {
    const [candidate] = candidateRows(role, { candidateId, limit: 1, includeArchived: ["Admin", "TA Lead"].includes(role) });
    if (!candidate) return null;
    const history = candidate.directory_archived_at ? { historyCandidateId: candidate.id } : {};
    const applicationIds = (candidate.applications || []).map((item) => Number(item.id));
    const documents = all("SELECT * FROM candidate_documents WHERE candidate_id = ? ORDER BY created_at DESC", candidateId);
    const hasResume = documents.some(({ category }) => /^(resume|cv)$/i.test(category?.trim() || ""));
    return {
      ...candidate,
      consents: all("SELECT * FROM candidate_consents WHERE candidate_id = ? ORDER BY captured_at DESC", candidateId),
      documents,
      applications_detail: applicationIds.map((id) => applicationContext(id, role, history)).filter(Boolean),
      interviews: interviewRows(role, history).filter((row) => applicationIds.includes(Number(row.application_id))),
      offers: offerRows(role, history).filter((row) => applicationIds.includes(Number(row.application_id))),
      preboarding: preboardingRows(role, history).filter((row) => Number(row.candidate_id) === Number(candidateId)),
      duplicate_policy: {
        email_or_phone: "Block and review merge",
        name_similarity: "Manual review",
        protected_fields: "Excluded from ranking"
      },
      ai_readout: {
        profile_quality: hasResume ? "Resume attached" : "Resume not attached",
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
    const role = roleFromReq(req);
    const recentCutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const today = new Date();
    const offerRiskCutoff = new Date(today);
    offerRiskCutoff.setDate(today.getDate() + 3);
    const joiningDueCutoff = new Date(today);
    joiningDueCutoff.setDate(today.getDate() + 7);
    const offerRiskCutoffDate = offerRiskCutoff.toISOString().slice(0, 10);
    const joiningDueCutoffDate = joiningDueCutoff.toISOString().slice(0, 10);
    const existingRecent = userId == null
      ? one(`
        SELECT COUNT(*) AS count
        FROM notifications
        WHERE tenant_id = ?
          AND user_id IS NULL
          AND created_at > ?
      `, tenant, recentCutoff)?.count || 0
      : one(`
        SELECT COUNT(*) AS count
        FROM notifications
        WHERE tenant_id = ?
          AND user_id = ?
          AND created_at > ?
      `, tenant, userId, recentCutoff)?.count || 0;
    if (existingRecent) return;
    if (role === "Recruiter") {
      const newAssignments = all(`
        SELECT sra.id, sr.requirement_code, sr.title, sc.name AS client_name
        FROM service_recruiter_assignments sra
        JOIN service_requirements sr ON sr.id = sra.service_requirement_id AND sr.tenant_id = sra.tenant_id
        JOIN service_clients sc ON sc.id = sr.service_client_id AND sc.tenant_id = sr.tenant_id
        WHERE sra.tenant_id = ?
          AND sra.status IN ('Active', 'Assigned')
          AND (sra.primary_recruiter_id = ? OR sra.sourcer_id = ? OR sra.secondary_recruiter_id = ?)
        ORDER BY sra.created_at DESC, sra.id DESC
        LIMIT 3
      `, tenant, userId, userId, userId);
      const clarificationResponses = all(`
        SELECT sra.id, sr.requirement_code, sr.title
        FROM service_recruiter_assignments sra
        JOIN service_requirements sr ON sr.id = sra.service_requirement_id AND sr.tenant_id = sra.tenant_id
        WHERE sra.tenant_id = ?
          AND sr.status IN ('Clarification Response', 'Clarification Resolved', 'Sales Review')
          AND (sra.primary_recruiter_id = ? OR sra.sourcer_id = ? OR sra.secondary_recruiter_id = ?)
        ORDER BY sr.updated_at DESC, sr.id DESC
        LIMIT 3
      `, tenant, userId, userId, userId);
      const clientFeedback = all(`
        SELECT scs.id, scs.submission_code, sr.requirement_code, sr.title
        FROM service_client_submissions scs
        JOIN service_requirements sr ON sr.id = scs.service_requirement_id AND sr.tenant_id = scs.tenant_id
        JOIN service_recruiter_assignments sra ON sra.service_requirement_id = sr.id AND sra.tenant_id = sr.tenant_id
        WHERE scs.tenant_id = ?
          AND scs.status IN ('Client Review', 'Clarification Requested', 'Shortlisted', 'Interview Requested')
          AND (sra.primary_recruiter_id = ? OR sra.sourcer_id = ? OR sra.secondary_recruiter_id = ?)
        ORDER BY scs.updated_at DESC, scs.id DESC
        LIMIT 3
      `, tenant, userId, userId, userId);
      const feedbackDue = all(`
        SELECT i.id, c.full_name, r.req_code
        FROM interviews i
        JOIN applications a ON a.id = i.application_id
        JOIN candidates c ON c.id = a.candidate_id
        JOIN requisitions r ON r.id = a.requisition_id
        WHERE a.tenant_id = ?
          AND i.outcome IN ('Scheduled', 'Feedback due')
          AND r.recruiter_id = ?
        ORDER BY i.scheduled_start
        LIMIT 3
      `, tenant, userId);
      const offerRisk = all(`
        SELECT o.id, c.full_name, r.req_code, o.variance_percent, o.expiry_date
        FROM offers o
        JOIN applications a ON a.id = o.application_id
        JOIN candidates c ON c.id = a.candidate_id
        JOIN requisitions r ON r.id = a.requisition_id
        WHERE a.tenant_id = ?
          AND r.recruiter_id = ?
          AND (o.status IN ('Pending Approval', 'Issued') OR o.expiry_date <= ? OR ABS(COALESCE(o.variance_percent, 0)) > 5)
        ORDER BY o.expiry_date, o.id DESC
        LIMIT 3
      `, tenant, userId, offerRiskCutoffDate);
      const joiningDue = all(`
        SELECT pt.id, pt.title, c.full_name, r.req_code
        FROM preboarding_tasks pt
        JOIN candidates c ON c.id = pt.candidate_id
        JOIN applications a ON a.id = pt.application_id
        JOIN requisitions r ON r.id = a.requisition_id
        WHERE c.tenant_id = ?
          AND r.recruiter_id = ?
          AND pt.status <> 'Completed'
          AND (pt.due_date IS NULL OR pt.due_date <= ?)
        ORDER BY pt.due_date, pt.id DESC
        LIMIT 3
      `, tenant, userId, joiningDueCutoffDate);
      [
        ...newAssignments.map((row) => ({
          title: "New recruiter assignment",
          body: `${row.requirement_code}: ${row.title} - ${row.client_name}`,
          severity: "Info",
          entity_type: "service_recruiter_assignment",
          entity_id: row.id,
          route: `/app/service-assignments/${row.id}`
        })),
        ...clarificationResponses.map((row) => ({
          title: "Clarification response ready",
          body: `${row.requirement_code}: ${row.title}`,
          severity: "Info",
          entity_type: "service_requirement",
          entity_id: row.id,
          route: `/app/service-assignments/${row.id}`
        })),
        ...clientFeedback.map((row) => ({
          title: "Client feedback via Sales",
          body: `${row.submission_code}: ${row.requirement_code} - ${row.title}`,
          severity: "Info",
          entity_type: "service_client_submission",
          entity_id: row.id,
          route: `/app/client-submissions/${row.id}`
        })),
        ...feedbackDue.map((row) => ({
          title: "Interview feedback pending",
          body: `${row.full_name} - ${row.req_code}`,
          severity: "Warning",
          entity_type: "interview",
          entity_id: row.id,
          route: `/app/interviews/${row.id}`
        })),
        ...offerRisk.map((row) => ({
          title: "Offer risk",
          body: `${row.full_name} - ${row.req_code} - variance ${row.variance_percent || 0}%`,
          severity: "Warning",
          entity_type: "offer",
          entity_id: row.id,
          route: `/app/offers/${row.id}`
        })),
        ...joiningDue.map((row) => ({
          title: "Joining confirmation due",
          body: `${row.full_name}: ${row.title} - ${row.req_code}`,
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
      return;
    }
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
    const tenant = tenantId();
    const lowerQuery = query.toLowerCase();
    const safeRows = (resolver) => {
      try {
        return resolver();
      } catch {
        return [];
      }
    };
    const compact = (...parts) => parts.filter((part) => part !== undefined && part !== null && String(part).trim()).join(" - ");
    const includes = (...parts) => compact(...parts).toLowerCase().includes(lowerQuery);
    const normalizeSkills = (skills) => Array.isArray(skills) ? skills.join(" ") : skills || "";

    const requisitions = safeRows(() => all(`
      SELECT r.id, r.req_code, r.status, r.grade, r.required_skills_json, p.title, d.name AS department, l.city, l.country
      FROM requisitions r
      JOIN positions p ON p.id = r.position_id
      LEFT JOIN departments d ON d.id = p.department_id
      LEFT JOIN locations l ON l.id = r.location_id
      WHERE r.tenant_id = ?
        AND (
          LOWER(r.req_code) LIKE ?
          OR LOWER(r.status) LIKE ?
          OR LOWER(COALESCE(r.grade, '')) LIKE ?
          OR LOWER(COALESCE(r.required_skills_json, '')) LIKE ?
          OR LOWER(p.title) LIKE ?
          OR LOWER(COALESCE(d.name, '')) LIKE ?
          OR LOWER(COALESCE(l.city, '')) LIKE ?
          OR LOWER(COALESCE(l.country, '')) LIKE ?
        )
      ORDER BY r.updated_at DESC
      LIMIT 8
    `, tenant, term, term, term, term, term, term, term, term).map((row) => ({
      type: "requisition",
      id: row.id,
      label: `${row.req_code} - ${row.title}`,
      subtitle: compact(row.department, row.city || row.country, row.status),
      route: `/app/requisitions/${row.id}`
    })));
    const candidates = candidateRows(role)
      .filter((candidate) => includes(candidate.full_name, candidate.email, candidate.phone, candidate.location, candidate.source, normalizeSkills(candidate.skills)))
      .slice(0, 8)
      .map((candidate) => ({
        type: "candidate",
        id: candidate.id,
        label: candidate.full_name,
        subtitle: compact(candidate.location, candidate.source, candidate.email),
        route: `/app/candidates/${candidate.id}`
      }));
    const applications = safeRows(() => all(`
      SELECT a.id, a.stage, a.status, c.full_name, c.email, r.req_code, p.title
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE a.tenant_id = ?
        AND (
          LOWER(c.full_name) LIKE ?
          OR LOWER(COALESCE(c.email, '')) LIKE ?
          OR LOWER(r.req_code) LIKE ?
          OR LOWER(p.title) LIKE ?
          OR LOWER(a.stage) LIKE ?
          OR LOWER(a.status) LIKE ?
        )
      ORDER BY a.updated_at DESC
      LIMIT 8
    `, tenant, term, term, term, term, term, term).map((row) => ({
      type: "application",
      id: row.id,
      label: `${row.full_name} - ${row.req_code}`,
      subtitle: compact(row.title, row.stage, row.status),
      route: `/app/pipeline/applications/${row.id}`
    })));
    const interviews = interviewRows(role)
      .filter((row) => includes(row.candidate_name, row.req_code, row.requisition_title, row.interview_type, row.mode, row.status, row.start_time))
      .slice(0, 6)
      .map((row) => ({
        type: "interview",
        id: row.id,
        label: `${row.candidate_name} interview`,
        subtitle: compact(row.req_code, row.requisition_title, row.status),
        route: `/app/interviews/${row.id}`
      }));
    const offers = offerRows(role)
      .filter((row) => includes(row.candidate_name, row.req_code, row.requisition_title, row.status, row.currency, row.package_amount))
      .slice(0, 6)
      .map((row) => ({
        type: "offer",
        id: row.id,
        label: `${row.candidate_name} offer`,
        subtitle: compact(row.req_code, row.status, row.currency && row.package_amount ? `${row.currency} ${row.package_amount}` : null),
        route: `/app/offers/${row.id}`
      }));
    const preboarding = preboardingRows(role)
      .filter((row) => includes(row.candidate_name, row.req_code, row.requisition_title, row.title, row.owner, row.status, row.due_date))
      .slice(0, 6)
      .map((row) => ({
        type: "preboarding_task",
        id: row.id,
        label: `${row.candidate_name} - ${row.title}`,
        subtitle: compact(row.req_code, row.owner, row.status),
        route: `/app/preboarding/${row.id}`
      }));
    const job_postings = jobPostingRows()
      .filter((row) => includes(row.req_code, row.requisition_title, row.title, row.channel, row.source_tag, row.url, row.status, row.city, row.country))
      .slice(0, 8)
      .map((row) => ({
        type: "job_posting",
        id: row.id,
        label: `${row.req_code} - ${row.channel}`,
        subtitle: compact(row.requisition_title || row.title, row.status, row.city || row.country),
        route: `/app/job-postings/${row.id}`
      }));
    const agencies = agencyRows()
      .filter((row) => includes(row.name, row.contact_email, row.status, row.fee_model))
      .slice(0, 6)
      .map((row) => ({
        type: "agency",
        id: row.id,
        label: row.name,
        subtitle: compact(row.status, row.fee_model, row.contact_email),
        route: `/app/agencies/${row.id}`
      }));
    const talent_pools = talentPoolRows().pools
      .filter((row) => includes(row.name, row.description, row.owner_name, row.tags))
      .slice(0, 6)
      .map((row) => ({
        type: "talent_pool",
        id: row.id,
        label: row.name,
        subtitle: compact(row.owner_name, row.description),
        route: `/app/talent-pools/${row.id}`
      }));
    const integrations = safeRows(() => all(`
      SELECT id, provider_key, provider_name, category, priority, status, adapter_contract
      FROM integration_providers
      WHERE tenant_id = ?
        AND (
          LOWER(provider_key) LIKE ?
          OR LOWER(provider_name) LIKE ?
          OR LOWER(category) LIKE ?
          OR LOWER(priority) LIKE ?
          OR LOWER(status) LIKE ?
          OR LOWER(adapter_contract) LIKE ?
        )
      ORDER BY priority, category, provider_name
      LIMIT 8
    `, tenant, term, term, term, term, term, term).map((row) => ({
      type: "provider",
      id: row.id,
      label: row.provider_name,
      subtitle: compact(row.category, row.status, row.adapter_contract),
      route: `/app/integrations/${row.id}`
    })));
    const audit = ["Admin", "Divisional Manager"].includes(role) ? safeRows(() => all(`
      SELECT al.id, al.entity, al.entity_id, al.action, al.created_at,
        COALESCE(al.actor_name_snapshot, users.full_name) AS actor_name
      FROM rmm_audit_events al
      LEFT JOIN users ON users.id = al.actor_user_id AND users.tenant_id = al.tenant_id
      WHERE al.tenant_id = ?
        AND (LOWER(al.entity) LIKE ? OR LOWER(al.action) LIKE ?
          OR LOWER(COALESCE(al.actor_name_snapshot, users.full_name, '')) LIKE ?)
      ORDER BY al.created_at DESC
      LIMIT 8
    `, tenant, term, term, term).map((row) => ({
      type: "audit",
      id: row.id,
      label: `${row.entity} #${row.entity_id} - ${row.action}`,
      subtitle: compact(row.actor_name || "System", row.created_at),
      route: `/app/audit/${row.id}`
    }))) : [];
    const service_clients = safeRows(() => all(`
      SELECT id, client_code, name, industry, region, primary_contact_name, primary_contact_email, status
      FROM service_clients
      WHERE tenant_id = ?
        AND (
          LOWER(client_code) LIKE ?
          OR LOWER(name) LIKE ?
          OR LOWER(COALESCE(industry, '')) LIKE ?
          OR LOWER(COALESCE(region, '')) LIKE ?
          OR LOWER(COALESCE(primary_contact_name, '')) LIKE ?
          OR LOWER(COALESCE(primary_contact_email, '')) LIKE ?
          OR LOWER(status) LIKE ?
        )
      ORDER BY updated_at DESC, id DESC
      LIMIT 8
    `, tenant, term, term, term, term, term, term, term).map((row) => ({
      type: "service_client",
      id: row.id,
      label: `${row.client_code} - ${row.name}`,
      subtitle: compact(row.industry, row.region, row.status),
      route: `/app/client-accounts?clientId=${row.id}`
    })));
    const service_requirements = safeRows(() => all(`
      SELECT sr.id, sr.requirement_code, sr.title, sr.department, sr.location, sr.priority, sr.status, sc.name AS client_name
      FROM service_requirements sr
      JOIN service_clients sc ON sc.id = sr.service_client_id
      WHERE sr.tenant_id = ?
        AND (
          LOWER(sr.requirement_code) LIKE ?
          OR LOWER(sr.title) LIKE ?
          OR LOWER(COALESCE(sr.department, '')) LIKE ?
          OR LOWER(COALESCE(sr.location, '')) LIKE ?
          OR LOWER(COALESCE(sr.priority, '')) LIKE ?
          OR LOWER(sr.status) LIKE ?
          OR LOWER(sc.name) LIKE ?
        )
      ORDER BY sr.updated_at DESC, sr.id DESC
      LIMIT 8
    `, tenant, term, term, term, term, term, term, term).map((row) => ({
      type: "service_requirement",
      id: row.id,
      label: `${row.requirement_code} - ${row.title}`,
      subtitle: compact(row.client_name, row.department, row.status),
      route: `/app/client-requirements?requirementId=${row.id}`
    })));
    const service_assignments = safeRows(() => all(`
      SELECT sra.id, sra.status, sra.priority, sr.requirement_code, sr.title AS requirement_title, sc.name AS client_name, users.full_name AS recruiter_name
      FROM service_recruiter_assignments sra
      JOIN service_requirements sr ON sr.id = sra.service_requirement_id
      JOIN service_clients sc ON sc.id = sr.service_client_id
      LEFT JOIN users ON users.id = sra.primary_recruiter_id
      WHERE sra.tenant_id = ?
        AND (
          LOWER(sra.status) LIKE ?
          OR LOWER(COALESCE(sra.priority, '')) LIKE ?
          OR LOWER(sr.requirement_code) LIKE ?
          OR LOWER(sr.title) LIKE ?
          OR LOWER(sc.name) LIKE ?
          OR LOWER(COALESCE(users.full_name, '')) LIKE ?
        )
      ORDER BY sra.updated_at DESC, sra.id DESC
      LIMIT 8
    `, tenant, term, term, term, term, term, term).map((row) => ({
      type: "service_assignment",
      id: row.id,
      label: `${row.requirement_code} assignment`,
      subtitle: compact(row.client_name, row.recruiter_name, row.status),
      route: `/app/service-assignments/${row.id}`
    })));
    const service_submissions = safeRows(() => all(`
      SELECT scs.id, scs.submission_code, scs.title, scs.status, sc.name AS client_name, sr.requirement_code, sr.title AS requirement_title
      FROM service_client_submissions scs
      JOIN service_clients sc ON sc.id = scs.service_client_id
      JOIN service_requirements sr ON sr.id = scs.service_requirement_id
      WHERE scs.tenant_id = ?
        AND (
          LOWER(scs.submission_code) LIKE ?
          OR LOWER(COALESCE(scs.title, '')) LIKE ?
          OR LOWER(scs.status) LIKE ?
          OR LOWER(sc.name) LIKE ?
          OR LOWER(sr.requirement_code) LIKE ?
          OR LOWER(sr.title) LIKE ?
        )
      ORDER BY scs.updated_at DESC, scs.id DESC
      LIMIT 8
    `, tenant, term, term, term, term, term, term).map((row) => ({
      type: "service_submission",
      id: row.id,
      label: `${row.submission_code} - ${row.title || row.requirement_title}`,
      subtitle: compact(row.client_name, row.requirement_code, row.status),
      route: `/app/client-submissions?submissionId=${row.id}`
    })));
    const service_placements = safeRows(() => all(`
      SELECT sp.id, sp.placement_code, sp.status, sp.billable_amount, sp.currency, sc.name AS client_name, sr.requirement_code, sr.title AS requirement_title, c.full_name AS candidate_name
      FROM service_placements sp
      JOIN service_clients sc ON sc.id = sp.service_client_id
      JOIN service_requirements sr ON sr.id = sp.service_requirement_id
      LEFT JOIN candidates c ON c.id = sp.candidate_id
      WHERE sp.tenant_id = ?
        AND (
          LOWER(sp.placement_code) LIKE ?
          OR LOWER(sp.status) LIKE ?
          OR LOWER(sc.name) LIKE ?
          OR LOWER(sr.requirement_code) LIKE ?
          OR LOWER(sr.title) LIKE ?
          OR LOWER(COALESCE(c.full_name, '')) LIKE ?
        )
      ORDER BY sp.updated_at DESC, sp.id DESC
      LIMIT 8
    `, tenant, term, term, term, term, term, term).map((row) => ({
      type: "service_placement",
      id: row.id,
      label: `${row.placement_code} - ${row.candidate_name || row.client_name}`,
      subtitle: compact(row.requirement_code, row.status, row.currency && row.billable_amount ? `${row.currency} ${row.billable_amount}` : null),
      route: `/app/placement-finance?placementId=${row.id}`
    })));
    const service_invoices = safeRows(() => all(`
      SELECT si.id, si.invoice_number, si.status, si.total_amount, si.currency, si.due_date, sp.placement_code, sc.name AS client_name
      FROM service_invoices si
      LEFT JOIN service_placements sp ON sp.id = si.service_placement_id
      LEFT JOIN service_clients sc ON sc.id = sp.service_client_id
      WHERE si.tenant_id = ?
        AND (
          LOWER(si.invoice_number) LIKE ?
          OR LOWER(si.status) LIKE ?
          OR LOWER(COALESCE(si.due_date, '')) LIKE ?
          OR LOWER(COALESCE(sp.placement_code, '')) LIKE ?
          OR LOWER(COALESCE(sc.name, '')) LIKE ?
        )
      ORDER BY si.updated_at DESC, si.id DESC
      LIMIT 8
    `, tenant, term, term, term, term, term).map((row) => ({
      type: "service_invoice",
      id: row.id,
      label: `${row.invoice_number} - ${row.client_name || "Service invoice"}`,
      subtitle: compact(row.status, row.currency && row.total_amount ? `${row.currency} ${row.total_amount}` : null, row.due_date),
      route: `/app/placement-finance?invoiceId=${row.id}`
    })));
    res.json({
      query,
      groups: {
        requisitions,
        candidates,
        applications,
        interviews,
        preboarding,
        offers,
        job_postings,
        agencies,
        talent_pools,
        service_clients,
        service_requirements,
        service_assignments,
        service_submissions,
        service_placements,
        service_invoices,
        integrations,
        audit
      }
    });
  });

  router.get("/notifications", requireStaff, (req, res) => {
    ensureOperationalNotifications(req);
    const rows = all(`
      SELECT *
      FROM notifications
      WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?)
      ORDER BY read_at IS NOT NULL, created_at DESC
      LIMIT 30
    `, tenantId(), actorId(req));
    res.json({ notifications: rows, unread_count: rows.filter((row) => !row.read_at).length });
  });

  router.patch("/notifications/:id/read", requireStaff, (req, res) => {
    const notification = one("SELECT * FROM notifications WHERE id = ? AND tenant_id = ? AND (user_id IS NULL OR user_id = ?)", req.params.id, tenantId(), actorId(req));
    if (!notification) return res.status(404).json({ error: "Notification not found" });
    update("notifications", { read_at: nowIso() }, "id = ?", [notification.id]);
    res.json({ ...notification, read_at: nowIso() });
  });

  router.post("/notifications/read-all", requireStaff, (req, res) => {
    const readAt = nowIso();
    all("SELECT id FROM notifications WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?) AND read_at IS NULL", tenantId(), actorId(req))
      .forEach((row) => update("notifications", { read_at: readAt }, "id = ?", [row.id]));
    res.json({ read_at: readAt });
  });

  router.get("/records/:type/:id", requireStaff, (req, res) => {
    const { type, id } = z.object({ type: z.string(), id: z.coerce.number() }).parse(req.params);
    const role = roleFromReq(req);
    const auditTypes = new Set(["audit"]);
    const serviceTypes = new Set(["service_client", "service_contract", "service_requirement", "service_assignment", "service_submission", "service_placement"]);
    const financeTypes = new Set(["service_invoice"]);
    if (auditTypes.has(type) && !["Admin", "Divisional Manager"].includes(role)) {
      return res.status(403).json({ error: "Audit record access requires an authorized leadership role" });
    }
    if (serviceTypes.has(type) && !["Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager", "Finance"].includes(role) && !(role === "Recruiter" && ["service_requirement", "service_assignment"].includes(type))) {
      return res.status(403).json({ error: "Service record access is not permitted for this role" });
    }
    if (financeTypes.has(type) && !["Admin", "Divisional Manager", "Finance"].includes(role)) {
      return res.status(403).json({ error: "Finance record access is not permitted for this role" });
    }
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
      const record = auditRecord(req, id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({ type, record });
    }
    if (type === "service_client") {
      const record = one("SELECT * FROM service_clients WHERE tenant_id = ? AND id = ?", tenantId(), id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({
        type,
        record: {
          ...record,
          region: clientRegion(record.region, record.metadata_json),
          contracts: all(`
            SELECT *
            FROM service_contracts
            WHERE tenant_id = ? AND service_client_id = ?
              AND EXISTS (
                SELECT 1
                FROM service_requirements
                WHERE service_requirements.tenant_id = service_contracts.tenant_id
                  AND service_requirements.service_contract_id = service_contracts.id
              )
            ORDER BY updated_at DESC, id DESC
          `, tenantId(), id),
          requirements: all("SELECT * FROM service_requirements WHERE tenant_id = ? AND service_client_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          submissions: all("SELECT * FROM service_client_submissions WHERE tenant_id = ? AND service_client_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          placements: all("SELECT * FROM service_placements WHERE tenant_id = ? AND service_client_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          subsections: ["contracts", "requirements", "submissions", "placements"]
        }
      });
    }
    if (type === "service_contract") {
      const record = one(`
        SELECT scon.*, sc.name AS client_name, sc.client_code, sc.client_type, sc.industry AS client_industry, sc.region AS client_region
        FROM service_contracts scon
        JOIN service_clients sc ON sc.id = scon.service_client_id
        WHERE scon.tenant_id = ? AND scon.id = ?
      `, tenantId(), id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({
        type,
        record: {
          ...record,
          rate_card: parseJson(record.rate_card_json, {}),
          terms: parseJson(record.terms_json, {}),
          client: one("SELECT * FROM service_clients WHERE tenant_id = ? AND id = ?", tenantId(), record.service_client_id),
          requirements: all("SELECT * FROM service_requirements WHERE tenant_id = ? AND service_contract_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          placements: all("SELECT * FROM service_placements WHERE tenant_id = ? AND service_contract_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          invoices: all(`
            SELECT si.*
            FROM service_invoices si
            JOIN service_placements sp ON sp.id = si.service_placement_id
            WHERE si.tenant_id = ? AND sp.service_contract_id = ?
            ORDER BY si.updated_at DESC, si.id DESC
          `, tenantId(), id),
          subsections: ["terms", "rate_card", "requirements", "placements", "invoices"]
        }
      });
    }
    if (type === "service_requirement") {
      const recruiterScope = role === "Recruiter" ? `
          AND sr.status NOT IN ('Pending Client Registration Approval', 'Archived Registration Draft', 'Draft', 'Submitted', 'Sales Review', 'Clarification Required', 'Clarification Response', 'Client Rejection Response', 'On Hold')
          AND EXISTS (
            SELECT 1 FROM service_recruiter_assignments sra
            WHERE sra.tenant_id = sr.tenant_id
              AND sra.service_requirement_id = sr.id
              AND (sra.primary_recruiter_id = ? OR sra.sourcer_id = ? OR sra.secondary_recruiter_id = ?)
          )` : "";
      const record = one(`
        SELECT sr.*, sc.name AS service_client_name, sc.client_code
        FROM service_requirements sr
        JOIN service_clients sc ON sc.id = sr.service_client_id
        WHERE sr.tenant_id = ? AND sr.id = ? ${recruiterScope}
      `, tenantId(), id, ...(role === "Recruiter" ? [actorId(req), actorId(req), actorId(req)] : []));
      if (!record) return res.status(404).json({ error: "Record not found" });
      const packet = readClientRequirementPacket(id, role, actorId(req));
      if (role === "Sales - Business Development Manager" && !packet) {
        return res.status(404).json({ error: "Record not found" });
      }
      return res.json({
        type,
        record: {
          ...record,
          client_requirement: packet,
          assignments: all("SELECT * FROM service_recruiter_assignments WHERE tenant_id = ? AND service_requirement_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          events: all("SELECT * FROM service_requirement_events WHERE tenant_id = ? AND service_requirement_id = ? ORDER BY created_at DESC, id DESC", tenantId(), id),
          submissions: all("SELECT * FROM service_client_submissions WHERE tenant_id = ? AND service_requirement_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          placements: all("SELECT * FROM service_placements WHERE tenant_id = ? AND service_requirement_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          subsections: ["assignments", "events", "submissions", "placements"]
        }
      });
    }
    if (type === "service_assignment") {
      const recruiter = role === "Recruiter" ? actorId(req) : null;
      const record = one(`
        SELECT sra.*, sr.requirement_code, sr.title AS requirement_title, sr.location, sr.department,
          sc.name AS service_client_name, owner.full_name AS primary_recruiter_name,
          linked.id AS linked_requisition_id, linked.req_code AS requisition_code
        FROM service_recruiter_assignments sra
        JOIN service_requirements sr ON sr.id = sra.service_requirement_id AND sr.tenant_id = sra.tenant_id
        JOIN service_clients sc ON sc.id = sr.service_client_id AND sc.tenant_id = sr.tenant_id
        LEFT JOIN users owner ON owner.id = sra.primary_recruiter_id
        LEFT JOIN requisitions linked ON linked.id = COALESCE(sr.requisition_id, sra.requisition_id) AND linked.tenant_id = sra.tenant_id
        WHERE sra.tenant_id = ? AND sra.id = ?
          ${role === "Recruiter" ? "AND (? IN (sra.primary_recruiter_id, sra.sourcer_id, sra.secondary_recruiter_id))" : ""}
      `, tenantId(), id, ...(role === "Recruiter" ? [recruiter] : []));
      if (!record) return res.status(404).json({ error: "Record not found" });
      const clientRequirement = readClientRequirementPacket(record.service_requirement_id, role, actorId(req));
      const isSales = role === "Sales - Business Development Manager";
      const salesIsAssigned = isSales && actorId(req) && Number(record.primary_recruiter_id) === Number(actorId(req));
      if (isSales && !salesIsAssigned && !clientRequirement) {
        return res.status(404).json({ error: "Record not found" });
      }

      return res.json({
        type,
        record: {
          ...record,
          client_requirement: clientRequirement,
          can_work: role === "Admin" || role === "Recruiter" || Boolean(salesIsAssigned)
        }
      });
    }
    if (type === "service_submission") {
      const record = one(`
        SELECT scs.*, sc.name AS service_client_name, sr.requirement_code, sr.title AS requirement_title
        FROM service_client_submissions scs
        JOIN service_clients sc ON sc.id = scs.service_client_id
        JOIN service_requirements sr ON sr.id = scs.service_requirement_id
        WHERE scs.tenant_id = ? AND scs.id = ?
      `, tenantId(), id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({
        type,
        record: {
          ...record,
          candidates: all("SELECT * FROM service_submission_candidates WHERE tenant_id = ? AND service_client_submission_id = ? ORDER BY updated_at DESC, id DESC", tenantId(), id),
          decisions: all("SELECT * FROM service_client_decisions WHERE tenant_id = ? AND service_client_submission_id = ? ORDER BY decided_at DESC, id DESC", tenantId(), id),
          subsections: ["candidates", "decisions"]
        }
      });
    }
    if (type === "service_placement") {
      const record = one(`
        SELECT sp.*, sc.name AS service_client_name, sr.requirement_code, sr.title AS requirement_title
        FROM service_placements sp
        JOIN service_clients sc ON sc.id = sp.service_client_id
        JOIN service_requirements sr ON sr.id = sp.service_requirement_id
        WHERE sp.tenant_id = ? AND sp.id = ?
      `, tenantId(), id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({
        type,
        record: {
          ...record,
          billing_instruction: one("SELECT * FROM service_billing_instructions WHERE tenant_id = ? AND service_placement_id = ?", tenantId(), id),
          invoice: one("SELECT * FROM service_invoices WHERE tenant_id = ? AND service_placement_id = ?", tenantId(), id),
          subsections: ["billing_instruction", "invoice"]
        }
      });
    }
    if (type === "service_invoice") {
      const record = one(`
        SELECT si.*, sc.name AS service_client_name, sp.placement_code
        FROM service_invoices si
        LEFT JOIN service_placements sp ON sp.id = si.service_placement_id
        LEFT JOIN service_clients sc ON sc.id = sp.service_client_id
        WHERE si.tenant_id = ? AND si.id = ?
      `, tenantId(), id);
      if (!record) return res.status(404).json({ error: "Record not found" });
      return res.json({
        type,
        record: {
          ...record,
          lines: all("SELECT * FROM service_invoice_lines WHERE tenant_id = ? AND service_invoice_id = ? ORDER BY id", tenantId(), id),
          payments: all("SELECT * FROM service_payment_allocations WHERE tenant_id = ? AND service_invoice_id = ? ORDER BY allocated_at DESC, id DESC", tenantId(), id),
          collection_actions: all("SELECT * FROM service_collection_actions WHERE tenant_id = ? AND service_invoice_id = ? ORDER BY created_at DESC, id DESC", tenantId(), id),
          subsections: ["lines", "payments", "collection_actions"]
        }
      });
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
