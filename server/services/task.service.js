const DONE_STATUSES = new Set(["Completed", "Done", "Cancelled"]);

function parseJson(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function normalizeStatus(value = "Open") {
  const aliases = {
    Open: "Not started",
    "In Progress": "In progress",
    Done: "Completed"
  };
  const normalized = aliases[value] || value;
  const allowed = ["Not started", "In progress", "Blocked", "Completed", "Cancelled", "Overdue"];
  return allowed.includes(normalized) ? normalized : "Not started";
}

function normalizePriority(value = "Medium") {
  const normalized = value === "Medium" ? "Normal" : value;
  const allowed = ["Critical", "High", "Normal", "Low"];
  return allowed.includes(normalized) ? normalized : "Normal";
}

function isDone(status) {
  return DONE_STATUSES.has(status);
}

function taskDto(row) {
  if (!row) return null;
  const overdue = row.due_at && !isDone(row.status) && new Date(row.due_at).getTime() < Date.now();
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    title: row.title,
    description: row.description || "",
    task_type: row.task_type,
    priority: row.priority,
    status: row.status,
    assigned_user_id: row.assigned_user_id,
    assigned_to: row.assigned_to || null,
    created_by: row.created_by,
    created_by_name: row.created_by_name || null,
    due_at: row.due_at,
    completed_at: row.completed_at,
    related_entity_type: row.related_entity_type,
    related_entity_id: row.related_entity_id,
    reminder_config: parseJson(row.reminder_config_json, {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
    is_overdue: Boolean(overdue),
    route: row.related_entity_type && row.related_entity_id
      ? `/app/${routeModule(row.related_entity_type)}/${row.related_entity_id}`
      : null
  };
}

function routeModule(type) {
  return {
    requisition: "requisitions",
    candidate: "candidates",
    application: "pipeline/applications",
    interview: "interviews",
    offer: "offers",
    preboarding_task: "preboarding",
    agency: "agencies",
    service_requirement: "client-requirements",
    service_client: "client-accounts",
    service_assignment: "service-assignments",
    service_client_submission: "client-submissions",
    service_placement: "placement-finance",
    talent_pool: "talent-pools",
    audit: "audit",
    compliance_case: "audit",
    meeting: "planner",
    planner_event: "planner"
  }[type] || "planner";
}

export function createTaskService({
  all,
  one,
  insert,
  update,
  json,
  nowIso,
  tenantId,
  actorId,
  audit,
  enqueue
}) {
  function addPlannerNotification(req, task, title, severity = "Info") {
    if (!task?.assigned_user_id) return;
    insert("notifications", {
      tenant_id: tenantId(req),
      user_id: task.assigned_user_id,
      title,
      body: `${task.title}${task.due_at ? ` - due ${task.due_at}` : ""}`,
      severity,
      entity_type: "planner_task",
      entity_id: task.id,
      route: "/app/planner",
      read_at: null,
      created_at: nowIso()
    });
  }

  function addTaskReminder(req, task) {
    if (!task?.due_at) return;
    const remindAt = new Date(new Date(task.due_at).getTime() - 60 * 60 * 1000).toISOString();
    const channels = Array.isArray(task.reminder_config?.channels) && task.reminder_config.channels.length
      ? task.reminder_config.channels
      : ["in_app"];
    [...new Set(channels.map((channel) => String(channel || "").trim()).filter(Boolean))].forEach((channel) => {
      insert("planner_reminders", {
        tenant_id: tenantId(req),
        created_by: actorId(req),
        created_at: nowIso(),
        updated_at: nowIso(),
        reminder_type: "Task due",
        related_entity_type: "planner_task",
        related_entity_id: task.id,
        remind_at: remindAt,
        channel,
        status: "Pending",
        payload_json: json({ task_id: task.id, title: task.title, due_at: task.due_at, channel })
      });
    });
  }

  function baseSelect(whereSql = "", params = [], suffixSql = "") {
    return all(`
      SELECT rt.*,
             assignee.full_name AS assigned_to,
             creator.full_name AS created_by_name
      FROM recruitment_tasks rt
      LEFT JOIN users assignee ON assignee.id = rt.assigned_user_id
      LEFT JOIN users creator ON creator.id = rt.created_by
      WHERE rt.tenant_id = ?
        ${whereSql}
      ORDER BY
        CASE rt.status WHEN 'Not started' THEN 1 WHEN 'Open' THEN 1 WHEN 'In progress' THEN 2 WHEN 'In Progress' THEN 2 WHEN 'Blocked' THEN 3 ELSE 4 END,
        CASE rt.priority WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Normal' THEN 3 WHEN 'Medium' THEN 3 ELSE 4 END,
        datetime(COALESCE(rt.due_at, rt.updated_at)) ASC
        ${suffixSql}
    `, tenantId(), ...params).map(taskDto);
  }

  function getTask(id) {
    return taskDto(one(`
      SELECT rt.*,
             assignee.full_name AS assigned_to,
             creator.full_name AS created_by_name
      FROM recruitment_tasks rt
      LEFT JOIN users assignee ON assignee.id = rt.assigned_user_id
      LEFT JOIN users creator ON creator.id = rt.created_by
      WHERE rt.id = ? AND rt.tenant_id = ?
    `, id, tenantId()));
  }

  function validateAssignedUser(userId) {
    if (!userId) return null;
    const user = one("SELECT id FROM users WHERE id = ? AND tenant_id = ?", userId, tenantId());
    if (!user) {
      const error = new Error("Assigned user was not found in this tenant");
      error.status = 404;
      throw error;
    }
    return user.id;
  }

  function validateRelatedEntity(type, id) {
    if (!type || !id) return;
    const checks = {
      requisition: ["SELECT id FROM requisitions WHERE id = ? AND tenant_id = ?", [id, tenantId()]],
      candidate: ["SELECT id FROM candidates WHERE id = ? AND tenant_id = ?", [id, tenantId()]],
      application: ["SELECT id FROM applications WHERE id = ? AND tenant_id = ?", [id, tenantId()]],
      interview: [`
        SELECT i.id
        FROM interviews i
        JOIN applications a ON a.id = i.application_id
        WHERE i.id = ? AND a.tenant_id = ?
      `, [id, tenantId()]],
      offer: [`
        SELECT o.id
        FROM offers o
        JOIN applications a ON a.id = o.application_id
        WHERE o.id = ? AND a.tenant_id = ?
      `, [id, tenantId()]],
      preboarding_task: [`
        SELECT pt.id
        FROM preboarding_tasks pt
        JOIN candidates c ON c.id = pt.candidate_id
        WHERE pt.id = ? AND c.tenant_id = ?
      `, [id, tenantId()]],
      agency: ["SELECT id FROM agencies WHERE id = ? AND tenant_id = ?", [id, tenantId()]],
      talent_pool: ["SELECT id FROM talent_pools WHERE id = ? AND tenant_id = ?", [id, tenantId()]],
      audit: ["SELECT id FROM audit_logs WHERE id = ? AND tenant_id = ?", [id, tenantId()]],
      compliance_case: ["SELECT id FROM audit_logs WHERE id = ? AND tenant_id = ?", [id, tenantId()]],
      meeting: ["SELECT id FROM planner_meetings WHERE id = ? AND tenant_id = ?", [id, tenantId()]],
      planner_event: ["SELECT id FROM planner_events WHERE id = ? AND tenant_id = ?", [id, tenantId()]]
    };
    const check = checks[type];
    if (!check || !one(check[0], ...check[1])) {
      const error = new Error("Related planner entity was not found in this tenant");
      error.status = 404;
      throw error;
    }
  }

  function listTasks(query = {}) {
    const params = [];
    const clauses = [];
    if (query.status && query.status !== "All") {
      clauses.push("AND rt.status = ?");
      params.push(normalizeStatus(query.status));
    }
    if (query.priority && query.priority !== "All") {
      clauses.push("AND rt.priority = ?");
      params.push(normalizePriority(query.priority));
    }
    if (query.task_type && query.task_type !== "All") {
      clauses.push("AND rt.task_type = ?");
      params.push(query.task_type);
    }
    if (query.assigned_user_id) {
      clauses.push("AND rt.assigned_user_id = ?");
      params.push(query.assigned_user_id);
    }
    if (query.assigned_to_me && query.actor_user_id) {
      clauses.push("AND rt.assigned_user_id = ?");
      params.push(query.actor_user_id);
    }
    if (query.related_entity_type) {
      clauses.push("AND rt.related_entity_type = ?");
      params.push(query.related_entity_type);
    }
    if (query.related_entity_id) {
      clauses.push("AND rt.related_entity_id = ?");
      params.push(query.related_entity_id);
    }
    if (query.due_from) {
      clauses.push("AND datetime(rt.due_at) >= datetime(?)");
      params.push(query.due_from);
    }
    if (query.due_to) {
      clauses.push("AND datetime(rt.due_at) <= datetime(?)");
      params.push(query.due_to);
    }
    if (query.overdue === true || query.overdue === "true") {
      clauses.push("AND rt.due_at IS NOT NULL AND datetime(rt.due_at) < datetime('now') AND rt.status NOT IN ('Completed', 'Done', 'Cancelled')");
    }
    if (query.search) {
      clauses.push("AND (LOWER(rt.title) LIKE ? OR LOWER(rt.description) LIKE ? OR LOWER(rt.task_type) LIKE ? OR LOWER(COALESCE(assignee.full_name, '')) LIKE ?)");
      const term = `%${String(query.search).toLowerCase()}%`;
      params.push(term, term, term, term);
    }
    const page = Math.max(1, Number(query.page || 1));
    const pageSize = Math.max(1, Math.min(100, Number(query.page_size || 100)));
    const offset = (page - 1) * pageSize;
    return baseSelect(clauses.join(" "), [...params, pageSize, offset], "LIMIT ? OFFSET ?");
  }

  function createTask(req, body) {
    validateAssignedUser(body.assigned_user_id);
    validateRelatedEntity(body.related_entity_type, body.related_entity_id);
    const createdAt = nowIso();
    const taskId = insert("recruitment_tasks", {
      tenant_id: tenantId(req),
      created_by: actorId(req),
      created_at: createdAt,
      updated_at: createdAt,
      title: body.title,
      description: body.description || "",
      task_type: body.task_type || "General",
      priority: normalizePriority(body.priority),
      status: normalizeStatus(body.status || "Not started"),
      assigned_user_id: body.assigned_user_id || actorId(req),
      due_at: body.due_at || null,
      completed_at: null,
      related_entity_type: body.related_entity_type || null,
      related_entity_id: body.related_entity_id || null,
      reminder_config_json: json(body.reminder_config || {})
    });
    audit?.(req, "RecruitmentTask", taskId, "created", null, body);
    enqueue?.("recruitment_task", taskId, "planner.task.created", { taskId, created_by: actorId(req) });
    const task = getTask(taskId);
    addTaskReminder(req, task);
    addPlannerNotification(req, task, "Recruitment task assigned", task.priority === "Critical" ? "Warning" : "Info");
    return task;
  }

  function patchTask(req, id, body) {
    const current = getTask(id);
    if (!current) return null;
    if (body.assigned_user_id !== undefined) validateAssignedUser(body.assigned_user_id);
    if (body.related_entity_type !== undefined || body.related_entity_id !== undefined) {
      validateRelatedEntity(body.related_entity_type ?? current.related_entity_type, body.related_entity_id ?? current.related_entity_id);
    }
    const patch = { updated_at: nowIso() };
    ["title", "description", "task_type", "due_at", "related_entity_type", "related_entity_id"].forEach((field) => {
      if (body[field] !== undefined) patch[field] = body[field] || null;
    });
    if (body.priority !== undefined) patch.priority = normalizePriority(body.priority);
    if (body.status !== undefined) {
      patch.status = normalizeStatus(body.status);
      patch.completed_at = isDone(patch.status) ? nowIso() : null;
    }
    if (body.assigned_user_id !== undefined) patch.assigned_user_id = body.assigned_user_id || null;
    if (body.reminder_config !== undefined) patch.reminder_config_json = json(body.reminder_config || {});
    update("recruitment_tasks", patch, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    const updated = getTask(id);
    audit?.(req, "RecruitmentTask", id, "updated", current, updated);
    enqueue?.("recruitment_task", id, "planner.task.updated", { taskId: id, fields: Object.keys(patch) });
    if (patch.due_at || patch.assigned_user_id) addTaskReminder(req, updated);
    return updated;
  }

  function completeTask(req, id) {
    const current = getTask(id);
    if (!current) return null;
    update("recruitment_tasks", { status: "Completed", completed_at: nowIso(), updated_at: nowIso() }, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    const updated = getTask(id);
    audit?.(req, "RecruitmentTask", id, "completed", current, updated);
    enqueue?.("recruitment_task", id, "planner.task.completed", { taskId: id });
    addPlannerNotification(req, updated, "Recruitment task completed", "Success");
    return updated;
  }

  function reopenTask(req, id) {
    const current = getTask(id);
    if (!current) return null;
    update("recruitment_tasks", { status: "Not started", completed_at: null, updated_at: nowIso() }, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    const updated = getTask(id);
    audit?.(req, "RecruitmentTask", id, "reopened", current, updated);
    enqueue?.("recruitment_task", id, "planner.task.reopened", { taskId: id });
    return updated;
  }

  function deleteTask(req, id) {
    const current = getTask(id);
    if (!current) return null;
    update("recruitment_tasks", { status: "Cancelled", completed_at: nowIso(), updated_at: nowIso() }, "id = ? AND tenant_id = ?", [id, tenantId(req)]);
    audit?.(req, "RecruitmentTask", id, "cancelled", current, { status: "Cancelled" });
    enqueue?.("recruitment_task", id, "planner.task.cancelled", { taskId: id });
    return { deleted: true, task: getTask(id) };
  }

  function summary() {
    const rows = baseSelect("", []);
    const today = new Date().toISOString().slice(0, 10);
    return {
      total: rows.length,
      open: rows.filter((task) => !isDone(task.status)).length,
      completed: rows.filter((task) => isDone(task.status)).length,
      overdue: rows.filter((task) => task.is_overdue).length,
      due_today: rows.filter((task) => (task.due_at || "").slice(0, 10) === today && !isDone(task.status)).length,
      by_priority: ["Critical", "High", "Normal", "Low"].map((priority) => ({
        priority,
        count: rows.filter((task) => task.priority === priority && !isDone(task.status)).length
      })),
      by_status: ["Not started", "In progress", "Blocked", "Overdue", "Completed", "Cancelled"].map((status) => ({
        status,
        count: rows.filter((task) => task.status === status).length
      }))
    };
  }

  return {
    listTasks,
    getTask,
    createTask,
    patchTask,
    completeTask,
    reopenTask,
    deleteTask,
    summary,
    isDone
  };
}
