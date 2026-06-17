import { api, apiForm } from "./api.js";

export function getCandidateWorkspace() {
  return api("/api/candidate/me");
}

export function getPublicJobs() {
  return api("/api/careers/jobs");
}

export function submitApplication(formData) {
  return apiForm("/api/careers/applications", formData);
}
