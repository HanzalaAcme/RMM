import { api } from "../../../services/api.js";

export function getRecruitmentServicesStatus() {
  return api("/api/recruitment-services/status");
}

export function getRecruitmentServicesDashboard() {
  return api("/api/recruitment-services/dashboard");
}

export function getRecruitmentServicesClients() {
  return api("/api/recruitment-services/clients");
}

export function createRecruitmentServicesClient(payload) {
  return api("/api/recruitment-services/clients", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function updateRecruitmentServicesClient(id, payload) {
  return api(`/api/recruitment-services/clients/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export function runRecruitmentServicesClientAction(id, action, payload = {}) {
  return api(`/api/recruitment-services/clients/${id}/${action}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function getRecruitmentServicesContracts() {
  return api("/api/recruitment-services/contracts");
}

export function createRecruitmentServicesContract(payload) {
  return api("/api/recruitment-services/contracts", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function getRecruitmentServicesRequirements() {
  return api("/api/recruitment-services/requirements");
}

export function createRecruitmentServicesRequirement(payload) {
  return api("/api/recruitment-services/requirements", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function updateRecruitmentServicesRequirement(id, payload) {
  return api(`/api/recruitment-services/requirements/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export function runRecruitmentServicesRequirementAction(id, action, payload = {}) {
  return api(`/api/recruitment-services/requirements/${id}/${action}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function getRecruitmentServicesAssignmentQueue() {
  return api("/api/recruitment-services/assignments/queue");
}

export function getRecruitmentServicesAssignments() {
  return api("/api/recruitment-services/assignments");
}

export function updateRecruitmentServicesAssignment(id, payload) {
  return api(`/api/recruitment-services/assignments/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export function reassignRecruitmentServicesAssignment(id, payload) {
  return api(`/api/recruitment-services/assignments/${id}/reassign`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function getRecruitmentServicesAssignmentOptions() {
  return api("/api/recruitment-services/assignment-options");
}

export function reviewRecruitmentServicesRequirement(id, payload) {
  return api(`/api/recruitment-services/requirements/${id}/review`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function assignRecruitmentServicesRequirement(id, payload) {
  return api(`/api/recruitment-services/requirements/${id}/assign`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function getRecruitmentServicesSubmissions() {
  return api("/api/recruitment-services/submissions");
}

export function getRecruitmentServicesSubmission(id) {
  return api(`/api/recruitment-services/submissions/${id}`);
}

export function decideRecruitmentServicesSubmission(id, payload) {
  return api(`/api/recruitment-services/submissions/${id}/decisions`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function runRecruitmentServicesSubmissionAction(id, action, payload = {}) {
  return api(`/api/recruitment-services/submissions/${id}/${action}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function getRecruitmentServicesPlacements() {
  return api("/api/recruitment-services/placements");
}

export function getRecruitmentServicesPlacement(id) {
  return api(`/api/recruitment-services/placements/${id}`);
}

export function createRecruitmentServicesBillingInstruction(id, payload) {
  return api(`/api/recruitment-services/placements/${id}/billing-instructions`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function confirmRecruitmentServicesPlacement(id, payload = {}) {
  return api(`/api/recruitment-services/placements/${id}/confirm-joining`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function runRecruitmentServicesBillingInstructionAction(id, action, payload = {}) {
  return api(`/api/recruitment-services/billing-instructions/${id}/${action}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function createRecruitmentServicesInvoice(id, payload) {
  return api("/api/recruitment-services/invoices", {
    method: "POST",
    body: JSON.stringify({
      service_billing_instruction_id: id,
      ...payload
    })
  });
}

export function getRecruitmentServicesInvoices() {
  return api("/api/recruitment-services/invoices");
}

export function recordRecruitmentServicesPayment(id, payload) {
  return api(`/api/recruitment-services/invoices/${id}/payments`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function runRecruitmentServicesInvoiceAction(id, action, payload = {}) {
  return api(`/api/recruitment-services/invoices/${id}/${action}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}
