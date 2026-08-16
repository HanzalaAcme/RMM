import crypto from "node:crypto";

function parseJson(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function addMinutes(value, minutes) {
  return new Date(new Date(value).getTime() + minutes * 60000).toISOString();
}

function dateTimeForDay(value, hour = "09:00:00") {
  if (!value) return null;
  return String(value).includes("T") ? value : `${value}T${hour}.000Z`;
}

function eventDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description || "",
    event_type: row.event_type,
    start_at: row.start_at,
    end_at: row.end_at,
    all_day: Boolean(row.all_day),
    timezone: row.timezone,
    assigned_user_id: row.assigned_user_id,
    assigned_to: row.assigned_to || null,
    related_entity_type: row.related_entity_type,
    related_entity_id: row.related_entity_id,
    status: row.status,
    location: row.location || "",
    meeting_url: row.meeting_url || "",
    source_type: row.source_type,
    source_id: row.source_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    route: eventRoute(row)
  };
}

function eventRoute(row) {
  if (row.related_entity_type === "requisition") return `/app/requisitions/${row.related_entity_id}`;
  if (row.related_entity_type === "candidate") return `/app/candidates/${row.related_entity_id}`;
  if (row.related_entity_type === "application") return `/app/pipeline/applications/${row.related_entity_id}`;
  if (row.related_entity_type === "interview") return `/app/interviews/${row.related_entity_id}`;
  if (row.related_entity_type === "offer") return `/app/offers/${row.related_entity_id}`;
  if (row.related_entity_type === "preboarding_task") return `/app/preboarding/${row.related_entity_id}`;
  if (row.related_entity_type === "service_requirement") return `/app/client-requirements/${row.related_entity_id}`;
  if (row.related_entity_type === "service_client") return `/app/client-accounts/${row.related_entity_id}`;
  if (row.related_entity_type === "service_assignment") return `/app/service-assignments/${row.related_entity_id}`;
  if (row.related_entity_type === "service_client_submission") return `/app/client-submissions/${row.related_entity_id}`;
  if (row.related_entity_type === "service_placement") return `/app/placement-finance/${row.related_entity_id}`;
  if (row.related_entity_type === "planner_task") return "/app/planner";
  return "/app/planner";
}

export function createCalendarService({
  all,
  one,
  insert,
  update,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue
}) {
  function getEvent(id) {
    return eventDto(one(`
      SELECT pe.*, u.full_name AS assigned_to
      FROM planner_events pe
      LEFT JOIN users u ON u.id = pe.assigned_user_id AND u.tenant_id = pe.tenant_id
      WHERE pe.id = ? AND pe.tenant_id = ?
    `, id, tenantId()));
  }

  function validateAssignedUser(req, userId) {
    if (!userId) return;
    const user = one("SELECT id FROM users WHERE id = ? AND tenant_id = ? AND active = 1", userId, tenantId(req));
    if (!user) {
      const error = new Error("Assigned user was not found in this tenant");
      error.status = 400;
      throw error;
    }
  }

  function upsertDerivedEvent(req, payload) {
    if (!payload.start_at) return null;
    const existing = one(
      "SELECT id FROM planner_events WHERE tenant_id = ? AND source_type = ? AND source_id = ?",
      tenantId(req), payload.source_type, String(payload.source_id)
    );
    const now = nowIso();
    const values = {
      title: payload.title,
      description: payload.description || "",
      event_type: payload.event_type,
      start_at: payload.start_at,
      end_at: payload.end_at || payload.start_at,
      all_day: payload.all_day ? 1 : 0,
      timezone: payload.timezone || "Asia/Dubai",
      assigned_user_id: payload.assigned_user_id || null,
      related_entity_type: payload.related_entity_type || null,
      related_entity_id: payload.related_entity_id || null,
      status: payload.status || "Scheduled",
      location: payload.location || null,
      meeting_url: payload.meeting_url || null,
      updated_at: now
    };
    if (existing) {
      update("planner_events", values, "id = ? AND tenant_id = ?", [existing.id, tenantId(req)]);
      return existing.id;
    }
    return insert("planner_events", {
      tenant_id: tenantId(req),
      created_by: actorId(req),
      created_at: now,
      ...values,
      source_type: payload.source_type,
      source_id: String(payload.source_id)
    });
  }

  function materializeDerivedEvents(req) {
    all(`
      SELECT rt.*, u.full_name AS assigned_to
      FROM recruitment_tasks rt
      LEFT JOIN users u ON u.id = rt.assigned_user_id
      WHERE rt.tenant_id = ? AND rt.due_at IS NOT NULL
    `, tenantId(req)).forEach((task) => upsertDerivedEvent(req, {
      source_type: "task",
      source_id: `task:${task.id}`,
      title: `Task due: ${task.title}`,
      description: task.description,
      event_type: "Recruiter task",
      start_at: task.due_at,
      end_at: addMinutes(task.due_at, 30),
      timezone: "Asia/Dubai",
      assigned_user_id: task.assigned_user_id,
      related_entity_type: "planner_task",
      related_entity_id: task.id,
      status: task.status,
      location: task.assigned_to || ""
    }));

    all(`
      SELECT i.*, c.full_name AS candidate_name, r.req_code, p.title AS role_title, l.timezone
      FROM interviews i
      JOIN applications a ON a.id = i.application_id
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      JOIN locations l ON l.id = p.location_id
      WHERE a.tenant_id = ?
    `, tenantId(req)).forEach((interview) => upsertDerivedEvent(req, {
      source_type: "interview",
      source_id: `interview:${interview.id}`,
      title: `${interview.type}: ${interview.candidate_name}`,
      description: `${interview.req_code} - ${interview.role_title}`,
      event_type: "Interview",
      start_at: interview.scheduled_start,
      end_at: interview.scheduled_end,
      timezone: interview.timezone,
      related_entity_type: "interview",
      related_entity_id: interview.id,
      status: interview.outcome,
      location: interview.location || interview.mode,
      meeting_url: interview.meeting_link
    }));

    all(`
      SELECT r.*, p.title, l.city, l.country, l.timezone
      FROM requisitions r
      JOIN positions p ON p.id = r.position_id
      JOIN locations l ON l.id = p.location_id
      WHERE r.tenant_id = ?
    `, tenantId(req)).forEach((requisition) => upsertDerivedEvent(req, {
      source_type: "requisition_target",
      source_id: `requisition:${requisition.id}:target`,
      title: `Target start: ${requisition.req_code}`,
      description: requisition.title,
      event_type: "Requisition target date",
      start_at: dateTimeForDay(requisition.target_start_date, "08:00:00"),
      end_at: dateTimeForDay(requisition.target_start_date, "17:00:00"),
      all_day: true,
      timezone: requisition.timezone,
      assigned_user_id: requisition.recruiter_id,
      related_entity_type: "requisition",
      related_entity_id: requisition.id,
      status: requisition.status,
      location: `${requisition.city}, ${requisition.country}`
    }));

    all(`
      SELECT o.*, c.full_name AS candidate_name, r.req_code, p.title
      FROM offers o
      JOIN applications a ON a.id = o.application_id
      JOIN candidates c ON c.id = a.candidate_id
      JOIN requisitions r ON r.id = a.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE a.tenant_id = ?
    `, tenantId(req)).forEach((offer) => upsertDerivedEvent(req, {
      source_type: "offer_expiry",
      source_id: `offer:${offer.id}:expiry`,
      title: `Offer expires: ${offer.candidate_name}`,
      description: `${offer.req_code} - ${offer.title}`,
      event_type: "Offer expiry",
      start_at: dateTimeForDay(offer.expiry_date, "12:00:00"),
      end_at: dateTimeForDay(offer.expiry_date, "12:30:00"),
      all_day: true,
      related_entity_type: "offer",
      related_entity_id: offer.id,
      status: offer.status
    }));

    all(`
      SELECT pt.*, c.full_name AS candidate_name, r.req_code, p.title
      FROM preboarding_tasks pt
      JOIN candidates c ON c.id = pt.candidate_id
      LEFT JOIN applications a ON a.id = pt.application_id
      LEFT JOIN requisitions r ON r.id = a.requisition_id
      LEFT JOIN positions p ON p.id = r.position_id
      WHERE c.tenant_id = ?
    `, tenantId(req)).forEach((task) => upsertDerivedEvent(req, {
      source_type: "preboarding",
      source_id: `preboarding:${task.id}`,
      title: `Pre-boarding: ${task.candidate_name}`,
      description: `${task.title}${task.req_code ? ` - ${task.req_code}` : ""}`,
      event_type: "Preboarding milestone",
      start_at: dateTimeForDay(task.due_date, "10:00:00"),
      end_at: dateTimeForDay(task.due_date, "10:30:00"),
      all_day: true,
      related_entity_type: "preboarding_task",
      related_entity_id: task.id,
      status: task.status
    }));

    all(`
      SELECT pm.*, c.full_name AS candidate_name, r.req_code, p.title AS role_title
      FROM planner_meetings pm
      LEFT JOIN candidates c ON c.id = pm.candidate_id
      LEFT JOIN requisitions r ON r.id = pm.requisition_id
      LEFT JOIN positions p ON p.id = r.position_id
      WHERE pm.tenant_id = ?
        AND NOT (LOWER(pm.meeting_type) LIKE '%interview%' AND pm.application_id IS NOT NULL)
    `, tenantId(req)).forEach((meeting) => upsertDerivedEvent(req, {
      source_type: "meeting",
      source_id: `meeting:${meeting.id}`,
      title: meeting.title,
      description: [meeting.meeting_type, meeting.candidate_name, meeting.req_code].filter(Boolean).join(" - "),
      event_type: "Meeting",
      start_at: meeting.start_at,
      end_at: meeting.end_at,
      timezone: meeting.timezone,
      assigned_user_id: meeting.organizer_user_id,
      related_entity_type: "meeting",
      related_entity_id: meeting.id,
      status: meeting.status,
      location: meeting.location,
      meeting_url: meeting.meeting_url
    }));

    all(`
      SELECT ara.*, ag.name AS agency_name, r.req_code
      FROM agency_requisition_assignments ara
      JOIN agencies ag ON ag.id = ara.agency_id
      JOIN requisitions r ON r.id = ara.requisition_id
      WHERE ara.tenant_id = ?
    `, tenantId(req)).forEach((assignment) => upsertDerivedEvent(req, {
      source_type: "agency_sla",
      source_id: `agency:${assignment.id}:sla`,
      title: `Agency SLA: ${assignment.agency_name}`,
      description: `${assignment.req_code} supplier follow-up checkpoint`,
      event_type: "Agency SLA deadline",
      start_at: addMinutes(assignment.assigned_at, 48 * 60),
      end_at: addMinutes(assignment.assigned_at, 48 * 60 + 30),
      assigned_user_id: assignment.assigned_by_user_id,
      related_entity_type: "requisition",
      related_entity_id: assignment.requisition_id,
      status: assignment.status
    }));
  }

  function listEvents(req, query = {}) {
    materializeDerivedEvents(req);
    const params = [tenantId(req)];
    const clauses = ["pe.tenant_id = ?"];
    if (query.start) {
      clauses.push("datetime(pe.end_at) >= datetime(?)");
      params.push(query.start);
    }
    if (query.end) {
      clauses.push("datetime(pe.start_at) <= datetime(?)");
      params.push(query.end);
    }
    if (query.event_type && query.event_type !== "All") {
      clauses.push("pe.event_type = ?");
      params.push(query.event_type);
    }
    if (query.status && query.status !== "All") {
      clauses.push("pe.status = ?");
      params.push(query.status);
    }
    if (query.related_entity_type && query.related_entity_type !== "All") {
      clauses.push("pe.related_entity_type = ?");
      params.push(query.related_entity_type);
    }
    if (query.assigned_user_id) {
      clauses.push("pe.assigned_user_id = ?");
      params.push(query.assigned_user_id);
    }
    return all(`
      SELECT pe.*, u.full_name AS assigned_to
      FROM planner_events pe
      LEFT JOIN users u ON u.id = pe.assigned_user_id AND u.tenant_id = pe.tenant_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY datetime(pe.start_at) ASC, pe.id ASC
    `, ...params).map(eventDto);
  }

  function createEvent(req, body) {
    validateAssignedUser(req, body.assigned_user_id);
    const now = nowIso();
    const eventId = insert("planner_events", {
      tenant_id: tenantId(req),
      created_by: actorId(req),
      created_at: now,
      updated_at: now,
      title: body.title,
      description: body.description || "",
      event_type: body.event_type || "General",
      start_at: body.start_at,
      end_at: body.end_at || body.start_at,
      all_day: body.all_day ? 1 : 0,
      timezone: body.timezone || "Asia/Dubai",
      assigned_user_id: body.assigned_user_id || null,
      related_entity_type: body.related_entity_type || null,
      related_entity_id: body.related_entity_id || null,
      status: body.status || "Scheduled",
      location: body.location || null,
      meeting_url: body.meeting_url || null,
      source_type: "manual",
      source_id: `manual:${crypto.randomUUID()}`
    });
    audit?.(req, "PlannerEvent", eventId, "created", null, body);
    enqueue?.("planner_event", eventId, "planner.event.created", { eventId, created_by: actorId(req) });
    return getEvent(eventId);
  }

  function patchEvent(req, id, body) {
    const current = getEvent(id);
    if (!current) return null;
    if (body.assigned_user_id !== undefined) validateAssignedUser(req, body.assigned_user_id);
    const patch = { updated_at: nowIso() };
    ["title", "description", "event_type", "start_at", "end_at", "timezone", "related_entity_type", "related_entity_id", "status", "location", "meeting_url"].forEach((field) => {
      if (body[field] !== undefined) patch[field] = body[field] || null;
    });
    if (body.assigned_user_id !== undefined) patch.assigned_user_id = body.assigned_user_id || null;
    if (body.all_day !== undefined) patch.all_day = body.all_day ? 1 : 0;
    update("planner_events", patch, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    const updated = getEvent(id);
    audit?.(req, "PlannerEvent", id, "updated", current, updated);
    enqueue?.("planner_event", id, "planner.event.updated", { eventId: id, fields: Object.keys(patch) });
    return updated;
  }

  function deleteEvent(req, id) {
    const current = getEvent(id);
    if (!current) return null;
    if (current.source_type !== "manual") {
      const error = new Error("Derived calendar events are synced from their source record and cannot be deleted directly");
      error.status = 409;
      throw error;
    }
    update("planner_events", { status: "Cancelled", updated_at: nowIso() }, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    audit?.(req, "PlannerEvent", id, "cancelled", current, { status: "Cancelled" });
    return { deleted: true, event: getEvent(id) };
  }

  function eventTypeSummary(req) {
    const events = listEvents(req, {});
    return [...new Set(events.map((event) => event.event_type))].map((event_type) => ({
      event_type,
      count: events.filter((event) => event.event_type === event_type).length
    }));
  }

  return {
    materializeDerivedEvents,
    listEvents,
    getEvent,
    createEvent,
    patchEvent,
    deleteEvent,
    eventTypeSummary
  };
}
