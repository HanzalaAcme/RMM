import { api } from "../../services/api.js";

function queryString(query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "" && value !== "All") params.set(key, value);
  });
  const suffix = params.toString();
  return suffix ? `?${suffix}` : "";
}

export function getPlanner(query) {
  return api(`/api/planner${queryString(query)}`);
}

export function getPlannerSummary() {
  return api("/api/planner/summary");
}

export function getPlannerTimeline(query) {
  return api(`/api/planner/timeline${queryString(query)}`);
}

export function createTask(payload) {
  return api("/api/tasks", { method: "POST", body: JSON.stringify(payload) });
}

export function updateTask(taskId, payload) {
  return api(`/api/tasks/${encodeURIComponent(taskId)}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export function deleteTask(taskId) {
  return api(`/api/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" });
}

export function completeTask(taskId) {
  return api(`/api/tasks/${encodeURIComponent(taskId)}/complete`, { method: "POST", body: JSON.stringify({}) });
}

export function reopenTask(taskId) {
  return api(`/api/tasks/${encodeURIComponent(taskId)}/reopen`, { method: "POST", body: JSON.stringify({}) });
}

export function createCalendarEvent(payload) {
  return api("/api/calendar/events", { method: "POST", body: JSON.stringify(payload) });
}

export function updateCalendarEvent(eventId, payload) {
  return api(`/api/calendar/events/${encodeURIComponent(eventId)}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export function getAvailability(query) {
  return api(`/api/meetings/availability${queryString(query)}`);
}

export function createMeeting(payload) {
  return api("/api/meetings", { method: "POST", body: JSON.stringify(payload) });
}

export function updateMeeting(meetingId, payload) {
  return api(`/api/meetings/${encodeURIComponent(meetingId)}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export function rescheduleMeeting(meetingId, payload) {
  return api(`/api/meetings/${encodeURIComponent(meetingId)}/reschedule`, { method: "POST", body: JSON.stringify(payload) });
}

export function cancelMeeting(meetingId) {
  return api(`/api/meetings/${encodeURIComponent(meetingId)}/cancel`, { method: "POST", body: JSON.stringify({}) });
}

export function completeMeeting(meetingId) {
  return api(`/api/meetings/${encodeURIComponent(meetingId)}/complete`, { method: "POST", body: JSON.stringify({}) });
}
