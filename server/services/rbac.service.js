export const STAFF_ROLES = ["Admin", "TA Lead", "Recruiter", "Hiring Manager", "Interviewer", "Finance", "Agency"];

export function isStaffRole(role) {
  return STAFF_ROLES.includes(role);
}

export function canAccessModule(role, moduleKey) {
  if (role === "Admin") return true;
  const matrix = {
    "TA Lead": ["command", "requisitions", "candidates", "pipeline", "interviews", "offers", "analytics", "ai-insights"],
    Recruiter: ["requisitions", "candidates", "pipeline", "interviews", "offers", "preboarding", "ai-insights"],
    "Hiring Manager": ["requisitions", "pipeline", "interviews", "offers"],
    Interviewer: ["interviews"],
    Finance: ["offers", "analytics"],
    Agency: ["agencies"]
  };
  return matrix[role]?.includes(moduleKey) || false;
}
