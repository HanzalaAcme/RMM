import { api } from "./api.js";

export function getStaffBootstrap() {
  return api("/api/bootstrap");
}

export function getRequisitions() {
  return api("/api/requisitions");
}

export function getCandidates() {
  return api("/api/candidates");
}

export function getReports() {
  return api("/api/reports");
}

export function globalSearch(query) {
  return api(`/api/search?q=${encodeURIComponent(query)}`);
}

export function getNotifications() {
  return api("/api/notifications");
}

export function markNotificationRead(id) {
  return api(`/api/notifications/${id}/read`, { method: "PATCH", body: JSON.stringify({}) });
}

export function markAllNotificationsRead() {
  return api("/api/notifications/read-all", { method: "POST", body: JSON.stringify({}) });
}

export function getRecordDetail(type, id) {
  return api(`/api/records/${encodeURIComponent(type)}/${encodeURIComponent(id)}`);
}

export function runModuleAi(moduleKey, actionKey, payload = {}) {
  return api(`/api/ai/${encodeURIComponent(moduleKey)}/${encodeURIComponent(actionKey)}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function runInterviewPriority(payload = {}) {
  return api("/api/ai/interviews/prioritize", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function getInterviewPriorities(query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "" && value !== "All") params.set(key, value);
  });
  const suffix = params.toString() ? `?${params}` : "";
  return api(`/api/ai/interviews/priorities${suffix}`);
}

export function getInterviewPriority(applicationId) {
  return api(`/api/ai/interviews/priorities/${encodeURIComponent(applicationId)}`);
}

export function overrideInterviewPriority(applicationId, payload) {
  return api(`/api/ai/interviews/priorities/${encodeURIComponent(applicationId)}/override`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function scheduleInterview(payload) {
  return api("/api/interviews", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function queueScheduledInterviewToAi(interview) {
  return api(`/api/interviews/${encodeURIComponent(interview.id)}/schedule`, {
    method: "PATCH",
    body: JSON.stringify({
      application_id: interview.application_id,
      type: interview.type || "Structured interview",
      scheduled_start: interview.scheduled_start || new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      duration_minutes: Math.max(15, Math.round((new Date(interview.scheduled_end || 0) - new Date(interview.scheduled_start || 0)) / 60000) || 60),
      mode: interview.mode || "Teams",
      timezone: interview.timezone || "Asia/Dubai",
      panelist_user_ids: [],
      queue_ai: true
    })
  });
}
