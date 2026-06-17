function addMinutes(value, minutes) {
  return new Date(new Date(value).getTime() + minutes * 60000).toISOString();
}

function meetingRoute(meeting) {
  if (meeting.application_id) return `/app/pipeline/applications/${meeting.application_id}`;
  if (meeting.requisition_id) return `/app/requisitions/${meeting.requisition_id}`;
  if (meeting.candidate_id) return `/app/candidates/${meeting.candidate_id}`;
  return "/app/planner";
}

function participantDto(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    candidate_id: row.candidate_id,
    participant_name: row.participant_name,
    email: row.email || "",
    role: row.role,
    status: row.status
  };
}

function meetingDto(row, participants = []) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    meeting_type: row.meeting_type,
    start_at: row.start_at,
    end_at: row.end_at,
    timezone: row.timezone,
    organizer_user_id: row.organizer_user_id,
    organizer_name: row.organizer_name || null,
    candidate_id: row.candidate_id,
    candidate_name: row.candidate_name || null,
    candidate_email: row.candidate_email || null,
    requisition_id: row.requisition_id,
    req_code: row.req_code || null,
    requisition_title: row.requisition_title || null,
    application_id: row.application_id,
    location: row.location || "",
    meeting_url: row.meeting_url || "",
    agenda: row.agenda || "",
    status: row.status,
    provider_mode: row.provider_mode,
    external_event_id: row.external_event_id || null,
    participants,
    created_at: row.created_at,
    updated_at: row.updated_at,
    route: meetingRoute(row)
  };
}

export function createMeetingService({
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
  function maybeCreateInterviewFromMeeting(req, meetingId, body, generatedUrl) {
    const isInterviewMeeting = /interview/i.test(body.meeting_type || body.title || "");
    if (!isInterviewMeeting || !body.application_id) return null;
    const application = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", body.application_id, tenantId(req));
    if (!application) return null;
    const existing = one(`
      SELECT id
      FROM interviews
      WHERE application_id = ? AND scheduled_start = ? AND outcome NOT IN ('Cancelled', 'Rejected')
      LIMIT 1
    `, application.id, body.start_at);
    if (existing) return existing.id;
    const interviewId = insert("interviews", {
      application_id: application.id,
      type: body.meeting_type || "Interview",
      scheduled_start: body.start_at,
      scheduled_end: body.end_at || addMinutes(body.start_at, body.duration_minutes || 45),
      mode: body.location === "Office" ? "Office" : "Teams",
      location: body.location || "Microsoft Teams",
      timezone: body.timezone || "Asia/Dubai",
      outcome: "Scheduled",
      meeting_link: generatedUrl,
      created_at: nowIso()
    });
    (body.participants || [])
      .filter((participant) => participant.user_id)
      .forEach((participant) => {
        try {
          insert("interview_panelists", { interview_id: interviewId, user_id: participant.user_id, role_label: participant.role || "Panelist" });
        } catch {
          // Duplicate panelists should not break meeting creation.
        }
      });
    if (application.stage !== "Interview") {
      update("applications", { stage: "Interview", updated_at: nowIso() }, "id = ?", [application.id]);
    }
    audit?.(req, "Interview", interviewId, "scheduled", null, { application_id: application.id, planner_meeting_id: meetingId });
    enqueue?.("interview", interviewId, "interview.scheduled", { interviewId, planner_meeting_id: meetingId, provider: "local" });
    return interviewId;
  }

  function addMeetingReminder(req, meeting) {
    if (!meeting?.start_at) return;
    const remindAt = new Date(new Date(meeting.start_at).getTime() - 30 * 60000).toISOString();
    insert("planner_reminders", {
      tenant_id: tenantId(req),
      created_by: actorId(req),
      created_at: nowIso(),
      updated_at: nowIso(),
      reminder_type: "Meeting reminder",
      related_entity_type: "meeting",
      related_entity_id: meeting.id,
      remind_at: remindAt,
      channel: "in-app",
      status: "Pending",
      payload_json: JSON.stringify({ meeting_id: meeting.id, title: meeting.title, start_at: meeting.start_at })
    });
  }

  function notifyParticipants(req, meeting, title, severity = "Info") {
    (meeting.participants || []).filter((participant) => participant.user_id).forEach((participant) => {
      insert("notifications", {
        tenant_id: tenantId(req),
        user_id: participant.user_id,
        title,
        body: `${meeting.title} - ${meeting.start_at}`,
        severity,
        entity_type: "meeting",
        entity_id: meeting.id,
        route: "/app/planner",
        read_at: null,
        created_at: nowIso()
      });
    });
  }

  function meetingRow(id) {
    return one(`
      SELECT pm.*,
             organizer.full_name AS organizer_name,
             c.full_name AS candidate_name,
             c.email_normalized AS candidate_email,
             r.req_code,
             p.title AS requisition_title
      FROM planner_meetings pm
      LEFT JOIN users organizer ON organizer.id = pm.organizer_user_id
      LEFT JOIN candidates c ON c.id = pm.candidate_id
      LEFT JOIN requisitions r ON r.id = pm.requisition_id
      LEFT JOIN positions p ON p.id = r.position_id
      WHERE pm.id = ? AND pm.tenant_id = ?
    `, id, tenantId());
  }

  function participants(meetingId) {
    return all(`
      SELECT *
      FROM planner_meeting_participants
      WHERE meeting_id = ? AND tenant_id = ?
      ORDER BY CASE role WHEN 'Organizer' THEN 1 WHEN 'Candidate' THEN 2 ELSE 3 END, participant_name
    `, meetingId, tenantId()).map(participantDto);
  }

  function getMeeting(id) {
    const row = meetingRow(id);
    return row ? meetingDto(row, participants(id)) : null;
  }

  function listMeetings(query = {}) {
    const params = [tenantId()];
    const clauses = ["pm.tenant_id = ?"];
    if (query.status && query.status !== "All") {
      clauses.push("pm.status = ?");
      params.push(query.status);
    }
    if (query.meeting_type && query.meeting_type !== "All") {
      clauses.push("pm.meeting_type = ?");
      params.push(query.meeting_type);
    }
    if (query.start) {
      clauses.push("datetime(pm.end_at) >= datetime(?)");
      params.push(query.start);
    }
    if (query.end) {
      clauses.push("datetime(pm.start_at) <= datetime(?)");
      params.push(query.end);
    }
    if (query.requisition_id) {
      clauses.push("pm.requisition_id = ?");
      params.push(query.requisition_id);
    }
    if (query.candidate_id) {
      clauses.push("pm.candidate_id = ?");
      params.push(query.candidate_id);
    }
    return all(`
      SELECT pm.*,
             organizer.full_name AS organizer_name,
             c.full_name AS candidate_name,
             c.email_normalized AS candidate_email,
             r.req_code,
             p.title AS requisition_title
      FROM planner_meetings pm
      LEFT JOIN users organizer ON organizer.id = pm.organizer_user_id
      LEFT JOIN candidates c ON c.id = pm.candidate_id
      LEFT JOIN requisitions r ON r.id = pm.requisition_id
      LEFT JOIN positions p ON p.id = r.position_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY datetime(pm.start_at) ASC, pm.id ASC
    `, ...params).map((row) => meetingDto(row, participants(row.id)));
  }

  function deriveApplicationContext(applicationId) {
    if (!applicationId) return {};
    const row = one(`
      SELECT a.id AS application_id, a.candidate_id, a.requisition_id
      FROM applications a
      WHERE a.id = ? AND a.tenant_id = ?
    `, applicationId, tenantId());
    if (!row) {
      const error = new Error("Application was not found in this tenant");
      error.status = 404;
      throw error;
    }
    return row;
  }

  function validateTenantContext({ candidate_id, requisition_id }) {
    if (candidate_id && !one("SELECT id FROM candidates WHERE id = ? AND tenant_id = ?", candidate_id, tenantId())) {
      const error = new Error("Candidate was not found in this tenant");
      error.status = 404;
      throw error;
    }
    if (requisition_id && !one("SELECT id FROM requisitions WHERE id = ? AND tenant_id = ?", requisition_id, tenantId())) {
      const error = new Error("Requisition was not found in this tenant");
      error.status = 404;
      throw error;
    }
  }

  function seedParticipants(req, meetingId, body, context) {
    const now = nowIso();
    const seen = new Set();
    const addParticipant = (participant) => {
      const key = `${participant.user_id || ""}:${participant.candidate_id || ""}:${participant.email || participant.participant_name}`;
      if (seen.has(key)) return;
      seen.add(key);
      insert("planner_meeting_participants", {
        tenant_id: tenantId(req),
        created_by: actorId(req),
        created_at: now,
        updated_at: now,
        meeting_id: meetingId,
        user_id: participant.user_id || null,
        candidate_id: participant.candidate_id || null,
        participant_name: participant.participant_name,
        email: participant.email || null,
        role: participant.role || "Participant",
        status: participant.status || "Invited"
      });
    };

    if (context.organizer_user_id) {
      const user = one("SELECT full_name, email FROM users WHERE id = ? AND tenant_id = ?", context.organizer_user_id, tenantId(req));
      if (user) addParticipant({ user_id: context.organizer_user_id, participant_name: user.full_name, email: user.email, role: "Organizer", status: "Accepted" });
    }
    if (context.candidate_id) {
      const candidate = one("SELECT full_name, email_normalized FROM candidates WHERE id = ? AND tenant_id = ?", context.candidate_id, tenantId(req));
      if (candidate) addParticipant({ candidate_id: context.candidate_id, participant_name: candidate.full_name, email: candidate.email_normalized, role: "Candidate" });
    }
    (body.participants || []).forEach((participant) => addParticipant(participant));
  }

  function createMeeting(req, body) {
    const derived = deriveApplicationContext(body.application_id);
    const candidateId = body.candidate_id || derived.candidate_id || null;
    const requisitionId = body.requisition_id || derived.requisition_id || null;
    validateTenantContext({ candidate_id: candidateId, requisition_id: requisitionId });
    const startAt = body.start_at;
    const endAt = body.end_at || addMinutes(startAt, body.duration_minutes || 45);
    const now = nowIso();
    const meetingId = insert("planner_meetings", {
      tenant_id: tenantId(req),
      created_by: actorId(req),
      created_at: now,
      updated_at: now,
      title: body.title,
      meeting_type: body.meeting_type || "Recruitment sync",
      start_at: startAt,
      end_at: endAt,
      timezone: body.timezone || "Asia/Dubai",
      organizer_user_id: body.organizer_user_id || actorId(req),
      candidate_id: candidateId,
      requisition_id: requisitionId,
      application_id: body.application_id || derived.application_id || null,
      location: body.location || (body.mode === "Onsite" ? "Office" : "Teams"),
      meeting_url: body.meeting_url || null,
      agenda: body.agenda || "",
      status: body.status || "Scheduled",
      provider_mode: body.provider_mode || "local",
      external_event_id: body.external_event_id || null
    });
    const generatedUrl = body.meeting_url || `https://teams.microsoft.com/l/meetup-join/rmm-planner-${meetingId}`;
    const interviewId = maybeCreateInterviewFromMeeting(req, meetingId, { ...body, end_at: endAt }, generatedUrl);
    update("planner_meetings", {
      meeting_url: generatedUrl,
      external_event_id: interviewId ? `interview:${interviewId}` : body.external_event_id || null,
      updated_at: nowIso()
    }, "id = ? AND tenant_id = ?", [meetingId, tenantId(req)]);
    seedParticipants(req, meetingId, body, {
      organizer_user_id: body.organizer_user_id || actorId(req),
      candidate_id: candidateId
    });
    const meeting = getMeeting(meetingId);
    audit?.(req, "PlannerMeeting", meetingId, "created", null, meeting);
    enqueue?.("planner_meeting", meetingId, "planner.meeting.created", { meetingId, provider_mode: meeting.provider_mode });
    addMeetingReminder(req, meeting);
    notifyParticipants(req, meeting, "Recruitment meeting scheduled");
    return meeting;
  }

  function patchMeeting(req, id, body) {
    const current = getMeeting(id);
    if (!current) return null;
    const derived = body.application_id !== undefined ? deriveApplicationContext(body.application_id) : {};
    const candidateId = body.candidate_id ?? derived.candidate_id;
    const requisitionId = body.requisition_id ?? derived.requisition_id;
    validateTenantContext({ candidate_id: candidateId, requisition_id: requisitionId });
    const patch = { updated_at: nowIso() };
    ["title", "meeting_type", "start_at", "end_at", "timezone", "location", "meeting_url", "agenda", "status", "provider_mode", "external_event_id"].forEach((field) => {
      if (body[field] !== undefined) patch[field] = body[field] || null;
    });
    if (body.organizer_user_id !== undefined) patch.organizer_user_id = body.organizer_user_id || null;
    if (body.candidate_id !== undefined || derived.candidate_id) patch.candidate_id = candidateId || null;
    if (body.requisition_id !== undefined || derived.requisition_id) patch.requisition_id = requisitionId || null;
    if (body.application_id !== undefined) patch.application_id = body.application_id || null;
    update("planner_meetings", patch, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    const updated = getMeeting(id);
    audit?.(req, "PlannerMeeting", id, "updated", current, updated);
    enqueue?.("planner_meeting", id, "planner.meeting.updated", { meetingId: id, fields: Object.keys(patch) });
    return updated;
  }

  function rescheduleMeeting(req, id, body) {
    const current = getMeeting(id);
    if (!current) return null;
    const endAt = body.end_at || addMinutes(body.start_at, body.duration_minutes || 45);
    update("planner_meetings", {
      start_at: body.start_at,
      end_at: endAt,
      timezone: body.timezone || current.timezone,
      status: "Rescheduled",
      updated_at: nowIso()
    }, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    const updated = getMeeting(id);
    audit?.(req, "PlannerMeeting", id, "rescheduled", current, updated);
    enqueue?.("planner_meeting", id, "planner.meeting.rescheduled", { meetingId: id, start_at: body.start_at });
    addMeetingReminder(req, updated);
    notifyParticipants(req, updated, "Recruitment meeting rescheduled", "Warning");
    return updated;
  }

  function setMeetingStatus(req, id, status, action) {
    const current = getMeeting(id);
    if (!current) return null;
    update("planner_meetings", { status, updated_at: nowIso() }, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    const updated = getMeeting(id);
    audit?.(req, "PlannerMeeting", id, action, current, updated);
    enqueue?.("planner_meeting", id, `planner.meeting.${action}`, { meetingId: id, status });
    notifyParticipants(req, updated, `Recruitment meeting ${status.toLowerCase()}`, status === "Cancelled" ? "Warning" : "Success");
    return updated;
  }

  function availability(query = {}) {
    const date = query.date || new Date().toISOString().slice(0, 10);
    const timezone = query.timezone || "Asia/Dubai";
    const duration = Number(query.duration_minutes || 45);
    const startHours = [9, 10, 11, 13, 14, 15, 16];
    const busy = all(`
      SELECT start_at, end_at
      FROM planner_meetings
      WHERE tenant_id = ? AND date(start_at) = date(?) AND status NOT IN ('Cancelled', 'Completed')
      UNION ALL
      SELECT i.scheduled_start AS start_at, i.scheduled_end AS end_at
      FROM interviews i
      JOIN applications a ON a.id = i.application_id
      WHERE a.tenant_id = ? AND date(i.scheduled_start) = date(?) AND i.outcome NOT IN ('Cancelled', 'Rejected')
    `, tenantId(), date, tenantId(), date);
    return {
      date,
      timezone,
      duration_minutes: duration,
      slots: startHours
        .map((hour) => {
          const start = `${date}T${String(hour).padStart(2, "0")}:00:00.000Z`;
          const end = addMinutes(start, duration);
          const conflict = busy.some((item) => new Date(start) < new Date(item.end_at) && new Date(end) > new Date(item.start_at));
          return {
            start_at: start,
            end_at: end,
            available: !conflict,
            reason: conflict ? "Existing recruitment meeting or interview" : "Available"
          };
        })
        .filter((slot) => query.include_busy ? true : slot.available)
    };
  }

  return {
    listMeetings,
    getMeeting,
    createMeeting,
    patchMeeting,
    rescheduleMeeting,
    cancelMeeting: (req, id) => setMeetingStatus(req, id, "Cancelled", "cancelled"),
    completeMeeting: (req, id) => setMeetingStatus(req, id, "Completed", "completed"),
    availability
  };
}
