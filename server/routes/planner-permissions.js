const rolePermissions = {
  Admin: ["planner.read", "planner.create", "planner.update", "planner.delete", "planner.meeting", "planner.task", "task.read", "task.create", "task.update", "task.assign", "task.complete", "task.delete", "calendar.read", "calendar.create", "calendar.update", "calendar.delete", "meeting.read", "meeting.create", "meeting.update", "meeting.cancel", "meeting.complete"],
  "Divisional Manager": ["planner.read", "planner.create", "planner.update", "planner.delete", "planner.meeting", "planner.task", "task.read", "task.create", "task.update", "task.assign", "task.complete", "task.delete", "calendar.read", "calendar.create", "calendar.update", "calendar.delete", "meeting.read", "meeting.create", "meeting.update", "meeting.cancel", "meeting.complete"],
  "TA Lead": ["planner.read", "planner.create", "planner.update", "planner.delete", "planner.meeting", "planner.task", "task.read", "task.create", "task.update", "task.assign", "task.complete", "task.delete", "calendar.read", "calendar.create", "calendar.update", "calendar.delete", "meeting.read", "meeting.create", "meeting.update", "meeting.cancel", "meeting.complete"],
  Recruiter: ["planner.read", "planner.create", "planner.update", "planner.meeting", "planner.task", "task.read", "task.create", "task.update", "task.assign", "task.complete", "calendar.read", "calendar.create", "calendar.update", "meeting.read", "meeting.create", "meeting.update", "meeting.cancel", "meeting.complete"],
  "Sales - Business Development Manager": ["planner.read", "planner.create", "planner.update", "planner.meeting", "planner.task", "task.read", "task.create", "task.update", "task.complete", "calendar.read", "calendar.create", "calendar.update", "meeting.read", "meeting.create", "meeting.update", "meeting.cancel", "meeting.complete"],
  "Hiring Manager": ["planner.read", "planner.create", "planner.update", "planner.meeting", "planner.task", "task.read", "task.create", "task.update", "task.complete", "calendar.read", "calendar.create", "calendar.update", "meeting.read", "meeting.create", "meeting.update", "meeting.cancel", "meeting.complete"],
  Interviewer: ["planner.read", "planner.meeting", "planner.task", "task.read", "task.complete", "calendar.read", "meeting.read", "meeting.complete"],
  Finance: ["planner.read", "planner.task", "task.read", "task.complete", "calendar.read", "meeting.read"],
  Agency: ["planner.read", "task.read", "calendar.read", "meeting.read"],
  Candidate: []
};

export function plannerPermission(roleFromReq, code) {
  return (req, res, next) => {
    const role = roleFromReq(req);
    const permissions = rolePermissions[role] || [];
    if (!permissions.includes(code)) {
      return res.status(403).json({ error: "Insufficient planner permission", code: "PLANNER_PERMISSION_DENIED" });
    }
    next();
  };
}

export function plannerPermissionsForRole(role) {
  return rolePermissions[role] || [];
}
