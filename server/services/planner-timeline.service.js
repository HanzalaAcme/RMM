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
  const useFastPlannerReads = process.env.RMM_LOCAL_NODE_RUNTIME !== "true"
    && (process.env.VERCEL === "1" || process.env.RMM_DB_DRIVER === "postgres");
  const limitNumber = (value, fallback = 50, max = 100) => Math.max(1, Math.min(max, Number(value || fallback)));

  function openTaskPredicate(alias = "rt") {
    return `${alias}.status NOT IN ('Completed', 'Done', 'Cancelled')`;
  }

  function fastTaskDto(row) {
    return {
      id: row.id,
      title: row.title,
      description: row.description || "",
      task_type: row.task_type || "General",
      priority: row.priority || "Normal",
      status: row.status || "Not started",
      assigned_user_id: row.assigned_user_id || null,
      assigned_to: row.assigned_to || null,
      due_at: row.due_at || null,
      completed_at: row.completed_at || null,
      related_entity_type: row.related_entity_type || null,
      related_entity_id: row.related_entity_id || null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      is_overdue: Boolean(row.due_at && row.due_at < new Date().toISOString() && !["Completed", "Done", "Cancelled"].includes(row.status)),
      route: "/app/planner"
    };
  }

  function fastEventDto(row) {
    return {
      id: row.id,
      title: row.title,
      description: row.description || "",
      event_type: row.event_type || "General",
      start_at: row.start_at,
      end_at: row.end_at,
      all_day: Boolean(row.all_day),
      timezone: row.timezone || "Asia/Dubai",
      assigned_user_id: row.assigned_user_id || null,
      assigned_to: row.assigned_to || null,
      related_entity_type: row.related_entity_type || null,
      related_entity_id: row.related_entity_id || null,
      status: row.status || "Scheduled",
      location: row.location || null,
      meeting_url: row.meeting_url || null,
      route: "/app/planner"
    };
  }

  function fastMeetingDto(row) {
    return {
      id: row.id,
      title: row.title,
      description: row.description || "",
      meeting_type: row.meeting_type || "Interview",
      status: row.status || "Scheduled",
      start_at: row.start_at,
      end_at: row.end_at,
      timezone: row.timezone || "Asia/Dubai",
      provider_mode: row.provider_mode || "manual",
      meeting_url: row.meeting_url || null,
      organizer_user_id: row.organizer_user_id || null,
      organizer_name: row.organizer_name || null,
      candidate_id: row.candidate_id || null,
      candidate_name: row.candidate_name || null,
      requisition_id: row.requisition_id || null,
      req_code: row.req_code || null,
      requisition_title: row.requisition_title || null,
      participants: [],
      route: "/app/planner"
    };
  }

  function fastTasks(query = {}) {
    const params = [tenantId()];
    const clauses = ["rt.tenant_id = ?"];
    if (query.status && query.status !== "All") {
      clauses.push("rt.status = ?");
      params.push(query.status);
    }
    const limit = limitNumber(query.page_size || query.limit, 50, 100);
    return all(`
      SELECT rt.*, assignee.full_name AS assigned_to
      FROM recruitment_tasks rt
      LEFT JOIN users assignee ON assignee.id = rt.assigned_user_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY COALESCE(rt.due_at, rt.updated_at, rt.created_at) ASC, rt.id ASC
      LIMIT ?
    `, ...params, limit).map(fastTaskDto);
  }

  function fastEvents(query = {}) {
    const params = [tenantId()];
    const clauses = ["pe.tenant_id = ?"];
    if (query.start) {
      clauses.push("pe.end_at >= ?");
      params.push(query.start);
    }
    if (query.end) {
      clauses.push("pe.start_at <= ?");
      params.push(query.end);
    }
    const limit = limitNumber(query.limit, 50, 100);
    return all(`
      SELECT pe.*, u.full_name AS assigned_to
      FROM planner_events pe
      LEFT JOIN users u ON u.id = pe.assigned_user_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY COALESCE(pe.start_at, pe.created_at) ASC, pe.id ASC
      LIMIT ?
    `, ...params, limit).map(fastEventDto);
  }

  function fastMeetings(query = {}) {
    const params = [tenantId()];
    const clauses = ["pm.tenant_id = ?"];
    if (query.start) {
      clauses.push("pm.end_at >= ?");
      params.push(query.start);
    }
    if (query.end) {
      clauses.push("pm.start_at <= ?");
      params.push(query.end);
    }
    const limit = limitNumber(query.limit, 50, 100);
    return all(`
      SELECT pm.*,
             organizer.full_name AS organizer_name,
             c.full_name AS candidate_name,
             r.req_code,
             p.title AS requisition_title
      FROM planner_meetings pm
      LEFT JOIN users organizer ON organizer.id = pm.organizer_user_id
      LEFT JOIN candidates c ON c.id = pm.candidate_id
      LEFT JOIN requisitions r ON r.id = pm.requisition_id
      LEFT JOIN positions p ON p.id = r.position_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY COALESCE(pm.start_at, pm.created_at) ASC, pm.id ASC
      LIMIT ?
    `, ...params, limit).map(fastMeetingDto);
  }

  function fastSummary() {
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const tenant = tenantId();
    const total = one("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ?", tenant)?.count || 0;
    const open = one(`SELECT COUNT(*) AS count FROM recruitment_tasks rt WHERE rt.tenant_id = ? AND ${openTaskPredicate("rt")}`, tenant)?.count || 0;
    const completed = one("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ? AND status IN ('Completed','Done')", tenant)?.count || 0;
    const overdue = one(`SELECT COUNT(*) AS count FROM recruitment_tasks rt WHERE rt.tenant_id = ? AND rt.due_at IS NOT NULL AND rt.due_at < ? AND ${openTaskPredicate("rt")}`, tenant, now)?.count || 0;
    const dueToday = one(`SELECT COUNT(*) AS count FROM recruitment_tasks rt WHERE rt.tenant_id = ? AND rt.due_at >= ? AND rt.due_at < ? AND ${openTaskPredicate("rt")}`, tenant, `${today}T00:00:00.000Z`, `${today}T23:59:59.999Z`)?.count || 0;
    const meetingsToday = one("SELECT COUNT(*) AS count FROM planner_meetings WHERE tenant_id = ? AND status <> 'Cancelled' AND start_at >= ? AND start_at < ?", tenant, `${today}T00:00:00.000Z`, `${today}T23:59:59.999Z`)?.count || 0;
    const upcomingMeetings = one("SELECT COUNT(*) AS count FROM planner_meetings WHERE tenant_id = ? AND status <> 'Cancelled' AND start_at >= ?", tenant, now)?.count || 0;
    const upcomingOfferExpiries = one("SELECT COUNT(*) AS count FROM offers o JOIN applications a ON a.id = o.application_id WHERE a.tenant_id = ? AND o.status NOT IN ('Accepted', 'Declined') AND o.expiry_date >= ? AND o.expiry_date <= ?", tenant, today, new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10))?.count || 0;
    const taskMix = all("SELECT status, COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ? GROUP BY status ORDER BY status", tenant).map((row) => ({ status: row.status, count: Number(row.count || 0) }));
    const eventMix = all("SELECT event_type, COUNT(*) AS count FROM planner_events WHERE tenant_id = ? GROUP BY event_type ORDER BY event_type", tenant).map((row) => ({ event_type: row.event_type, count: Number(row.count || 0) }));

    return {
      tasks_due_today: Number(dueToday),
      overdue_tasks: Number(overdue),
      open_tasks: Number(open),
      meetings_today: Number(meetingsToday),
      upcoming_meetings: Number(upcomingMeetings),
      interviews_awaiting_scheduling: fastRecommendedInterviews().length,
      upcoming_offer_expiries: Number(upcomingOfferExpiries),
      event_mix: eventMix,
      task_mix: taskMix,
      total_tasks: Number(total),
      completed_tasks: Number(completed)
    };
  }

  function fastRecommendedInterviews() {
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
      ORDER BY a.score DESC, a.updated_at DESC
      LIMIT 8
    `, tenantId()).map((row) => ({
      ...row,
      recommended_time_window: Number(row.priority_score || 0) >= 85 ? "Schedule within 48 hours" : "Schedule this week",
      recommended_action: "Schedule interview",
      route: `/app/pipeline/applications/${row.application_id}`
    }));
  }

  function fastTimeline(query = {}) {
    const limit = limitNumber(query.limit, 50, 100);
    const tasks = fastTasks({ limit }).map((task) => ({
      id: `planner_task:${task.id}`,
      occurred_at: task.due_at || task.updated_at || task.created_at,
      label: `Task: ${task.title}`,
      entity_type: "planner_task",
      entity_id: task.id,
      status: task.status,
      actor: task.assigned_to,
      description: task.description,
      route: "/app/planner"
    }));
    const meetings = fastMeetings({ limit }).map((meeting) => ({
      id: `meeting:${meeting.id}`,
      occurred_at: meeting.start_at,
      label: `Meeting: ${meeting.title}`,
      entity_type: "meeting",
      entity_id: meeting.id,
      status: meeting.status,
      actor: meeting.organizer_name,
      description: [meeting.candidate_name, meeting.req_code].filter(Boolean).join(" - "),
      route: "/app/planner"
    }));
    const timelineItems = [...tasks, ...meetings]
      .filter((item) => item.occurred_at)
      .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at))
      .slice(0, limit);
    return { timeline: timelineItems, total: timelineItems.length };
  }

  function fastPlanner(query = {}, req = null) {
    // Keep the optimized PostgreSQL read path consistent with the canonical
    // calendar API. Interviews, tasks, offers, and other source records must be
    // synchronized before planner_events is read.
    calendarService.materializeDerivedEvents(req);
    return {
      summary: fastSummary(),
      tasks: fastTasks({ status: query.task_status || undefined, limit: 60 }),
      events: fastEvents({ start: query.start, end: query.end, limit: 60 }),
      meetings: fastMeetings({ start: query.start, end: query.end, limit: 60 }),
      timeline: fastTimeline({ limit: query.limit || 80 }).timeline,
      recommended_interviews: fastRecommendedInterviews(),
      permissions: [
        "planner.read",
        "planner.task.create",
        "planner.task.update",
        "planner.meeting.create",
        "planner.calendar.create"
      ]
    };
  }

  function timeline(query = {}) {
    if (useFastPlannerReads) return fastTimeline(query);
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
    if (useFastPlannerReads) return fastRecommendedInterviews();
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
    if (useFastPlannerReads) return fastSummary();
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
    if (useFastPlannerReads) return fastPlanner(query, req);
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
