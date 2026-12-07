import { api } from "./api.js";

export function getMasterData() {
  return api("/api/admin/master-data");
}

export function createStaffEmployee(employee) {
  return api("/api/admin/users", { method: "POST", body: JSON.stringify(employee) });
}

export function updateStaffRole(userId, changes) {
  return api(`/api/admin/users/${userId}/access`, { method: "PATCH", body: JSON.stringify(changes) });
}

export function updateStaffAccess(userId, access) {
  return updateStaffRole(userId, { access, revoke_sessions: true });
}

export function revokeStaffSessions(userId) {
  return api(`/api/admin/users/${userId}/revoke-sessions`, {
    method: "POST",
    body: JSON.stringify({})
  });
}

export function testNeonConnection() {
  return api("/api/integrations/postgres/test", { method: "POST", body: JSON.stringify({}) });
}
