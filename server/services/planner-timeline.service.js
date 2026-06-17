function safeDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function timelineRoute(type, id) {
  if (type === "requisition") return `/app/requisitions/${id}`;
  if (type === "application") return `/app/pipeline/applications/${id}`;
  if (type === "candidate") return `/app/candidates/${id}`;
  if (type === "interview") return `/app/interviews/${id}`;
  if (type === "offer") return `/app/offers/${id}`;
  if (type === "preboarding_task") return `/app/preboarding/${id}`;
  return "/app/planner";
}

export function createPlannerTimelineService({
  all,
  one,
  tenantId,
  taskService,
  calendarService,
  meetingService
}) {
  function timeline(query = {}) {
    const items = [];
    const push = (item) => {
      const occurredAt = safeDate(item.occurred_at);
      if (!occurredAt) return;
      items.push({
        id: `${item.entity_type}:${item.entity_id}:${occurredAt}`,
        occurred_at: occurredAt,
        label: item.label,
        entity_type: item.entity_type,
        entity_id: item.entity_id,
        status: item.status || "Tracked",
        actor: item.actor || null,
        description: item.description || "",
        route: item.route || timelineRoute(item.entity_type, item.entity_id)
      });
    };

    all(`
      SELECT r.id, r.req_code, r.status, r.created_at, r.target_start_date, p.title, rec.full_name AS recruiter
      FROM requisitions r
      JOIN positions p ON p.id = r.position_id
      JOIN users rec ON rec.id = r.recruiter_id
      WHERE r.tenant_id = ?
    `, tenantId()).forEach((row) => {
      push({ occurred_at: row.created_at, label: `Requisition opened: ${row.req_code}`, entity_type: "requisition", entity_id: row.id, status: row.status, actor: row.recruiter, description: row.title });
      push({ occurred_at: `${row.target_start_date}T08:00:00.000Z`, label: `Target start: ${row.req_code}`, entity_type: "requisition", entity_id: row.id, status: row.status, actor: row.recruiter, description: row.title });
    });

    all(`
      SELECT a.id, a.stage, a.status, a.submitted_at, a.updated_at, c.full_name, r.req_code, p.title
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE a.tenant_id = ?
    `, tenantId()).forEach((row) => {
      push({ occurred_at: row.submitted_at, label: `${row.full_name} applied`, entity_type: "application", entity_id: row.id, status: row.stage, description: `${row.req_code} - ${row.title}` });
      push({ occurred_at: row.updated_at, label: `${row.full_name} moved to ${row.stage}`, entity_type: "application", entity_id: row.id, status: row.status, description: `${row.req_code} - ${row.title}` });
    });

    all(`
      SELECT i.id, i.type, i.scheduled_start, i.outcome, c.full_name, r.req_code
      FROM interviews i
      JOIN applications a ON a.id = i.application_id
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      WHERE a.tenant_id = ?
    `, tenantId()).forEach((row) => push({
      occurred_at: row.scheduled_start,
      label: `${row.type} interview: ${row.full_name}`,
      entity_type: "interview",
      entity_id: row.id,
      status: row.outcome,
      description: row.req_code
    }));

    all(`
      SELECT o.id, o.status, o.created_at, o.expiry_date, c.full_name, r.req_code
      FROM offers o
      JOIN applications a ON a.id = o.application_id
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      WHERE a.tenant_id = ?
    `, tenantId()).forEach((row) => {
      push({ occurred_at: row.created_at, label: `Offer created: ${row.full_name}`, entity_type: "offer", entity_id: row.id, status: row.status, description: row.req_code });
      push({ occurred_at: `${row.expiry_date}T12:00:00.000Z`, label: `Offer expiry: ${row.full_name}`, entity_type: "offer", entity_id: row.id, status: row.status, description: row.req_code });
    });

    taskService.listTasks().forEach((task) => push({
      occurred_at: task.due_at || task.updated_at,
      label: `Task: ${task.title}`,
      entity_type: "planner_task",
      entity_id: task.id,
      status: task.status,
      actor: task.assigned_to,
      description: task.description,
      route: "/app/planner"
    }));

    meetingService.listMeetings().forEach((meeting) => push({
      occurred_at: meeting.start_at,
      label: `Meeting: ${meeting.title}`,
      entity_type: "meeting",
      entity_id: meeting.id,
      status: meeting.status,
      actor: meeting.organizer_name,
      description: [meeting.candidate_name, meeting.req_code].filter(Boolean).join(" - "),
      route: "/app/planner"
    }));

    const sorted = items.sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));
    const limited = sorted.slice(0, Math.max(1, Math.min(200, Number(query.limit || 80))));
    return { timeline: limited, total: sorted.length };
  }

  function recommendedInterviews() {
    const latestScores = all(`
      SELECT s.*, c.full_name AS candidate_name, c.notice_period_days, r.req_code, p.title AS requisition_title
      FROM interview_priority_scores s
      JOIN candidates c ON c.id = s.candidate_id
      JOIN requisitions r ON r.id = s.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE s.tenant_id = ?
        AND s.id IN (
          SELECT MAX(id)
          FROM interview_priority_scores
          WHERE tenant_id = ?
          GROUP BY application_id
        )
      ORDER BY s.priority_score DESC
      LIMIT 8
    `, tenantId(), tenantId());
    if (latestScores.length) {
      return latestScores.map((row) => ({
        application_id: row.application_id,
        candidate_id: row.candidate_id,
        candidate_name: row.candidate_name,
        requisition_id: row.requisition_id,
        req_code: row.req_code,
        requisition_title: row.requisition_title,
        priority_score: row.priority_score,
        priority_category: row.priority_category,
        recommended_time_window: row.recommended_time_window,
        recommended_action: row.recommended_action,
        route: `/app/pipeline/applications/${row.application_id}`
      }));
    }
    return all(`
      SELECT a.id AS application_id, a.candidate_id, c.full_name AS candidate_name,
             a.requisition_id, r.req_code, p.title AS requisition_title,
             a.score AS priority_score, a.stage,
             CASE WHEN a.score >= 85 THEN 'High' WHEN a.score >= 70 THEN 'Standard' ELSE 'Review required' END AS priority_category
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE a.tenant_id = ?
        AND a.status = 'Active'
        AND a.stage IN ('Screening', 'HM Review', 'Interview')
        AND NOT EXISTS (SELECT 1 FROM interviews i WHERE i.application_id = a.id AND i.outcome = 'Scheduled')
      ORDER BY a.score DESC, a.updated_at DESC
      LIMIT 8
    `, tenantId()).map((row) => ({
      ...row,
      recommended_time_window: row.priority_score >= 85 ? "Schedule within 48 hours" : "Schedule this week",
      recommended_action: "Schedule interview",
      route: `/app/pipeline/applications/${row.application_id}`
    }));
  }

  function summary(req) {
    calendarService.materializeDerivedEvents(req);
    const tasks = taskService.summary();
    const meetings = meetingService.listMeetings();
    const today = new Date().toISOString().slice(0, 10);
    const upcomingOfferExpiries = one(`
      SELECT COUNT(*) AS count
      FROM offers o
      JOIN applications a ON a.id = o.application_id
      WHERE a.tenant_id = ?
        AND o.status NOT IN ('Accepted', 'Declined')
        AND date(o.expiry_date) BETWEEN date('now') AND date('now', '+14 day')
    `, tenantId())?.count || 0;
    return {
      tasks_due_today: tasks.due_today,
      overdue_tasks: tasks.overdue,
      open_tasks: tasks.open,
      meetings_today: meetings.filter((meeting) => (meeting.start_at || "").slice(0, 10) === today && meeting.status !== "Cancelled").length,
      upcoming_meetings: meetings.filter((meeting) => new Date(meeting.start_at).getTime() >= Date.now() && meeting.status !== "Cancelled").length,
      interviews_awaiting_scheduling: recommendedInterviews().length,
      upcoming_offer_expiries: upcomingOfferExpiries,
      event_mix: calendarService.eventTypeSummary(req),
      task_mix: tasks.by_status
    };
  }

  function planner(req, query = {}) {
    return {
      summary: summary(req),
      tasks: taskService.listTasks({ status: query.task_status || undefined }),
      events: calendarService.listEvents(req, { start: query.start, end: query.end }),
      meetings: meetingService.listMeetings({ start: query.start, end: query.end }),
      timeline: timeline({ limit: query.limit || 80 }).timeline,
      recommended_interviews: recommendedInterviews(),
      permissions: [
        "planner.read",
        "planner.task.create",
        "planner.task.update",
        "planner.meeting.create",
        "planner.calendar.create"
      ]
    };
  }

  return {
    timeline,
    recommendedInterviews,
    summary,
    planner
  };
}
