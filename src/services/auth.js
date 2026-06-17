import { api } from "./api.js";

export function getCurrentUser() {
  return api("/api/auth/me");
}

export function logout() {
  return api("/api/auth/logout", { method: "POST" });
}
