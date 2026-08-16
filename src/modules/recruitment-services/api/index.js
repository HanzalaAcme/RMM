import { api } from "../../../services/api.js";

export function getRecruitmentServicesStatus() {
  return api("/api/recruitment-services/status");
}

export function getRecruitmentServicesDashboard(section = "recruitment-services") {
  const query = section ? `?section=${encodeURIComponent(section)}` : "";
  return api(`/api/recruitment-services/dashboard${query}`);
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

export function updateRecruitmentServicesContract(id, payload) {
  return api(`/api/recruitment-services/contracts/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export function sendRecruitmentServicesContractToClient(id, payload = {}) {
  return api(`/api/recruitment-services/contracts/${id}/send-to-client`, {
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

export function returnRecruitmentServicesAssignmentToQueue(id, payload = {}) {
  return api(`/api/recruitment-services/assignments/${id}/return-to-queue`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function reassignRecruitmentServicesAssignment(id, payload) {
  return api(`/api/recruitment-services/assignments/${id}/reassign`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function runRecruitmentServicesAssignmentAction(id, action, payload = {}) {
  return api(`/api/recruitment-services/assignments/${id}/workflow/${action}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function moveRecruitmentServicesAssignmentToClientSubmissions(id, payload = {}) {
  return api(`/api/recruitment-services/assignments/${id}/client-submissions`, {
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

export function addRecruitmentServicesSubmissionCandidate(id, payload = {}) {
  return api(`/api/recruitment-services/submissions/${id}/candidates`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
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

export function submitRecruitmentServicesSubmissionToSales(id, payload = {}) {
  return api(`/api/recruitment-services/submissions/${id}/submit-to-sales`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function salesApproveRecruitmentServicesSubmission(id, payload = {}) {
  return api(`/api/recruitment-services/submissions/${id}/sales-approve`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function returnRecruitmentServicesSubmissionToRecruiter(id, payload = {}) {
  return api(`/api/recruitment-services/submissions/${id}/return-to-recruiter`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function submitRecruitmentServicesSubmissionToClient(id, payload = {}) {
  return api(`/api/recruitment-services/submissions/${id}/submit-to-client`, {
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

export function dispatchRecruitmentServicesOutbox(limit = 10) {
  return api("/api/outbox/dispatch", {
    method: "POST",
    body: JSON.stringify({ limit })
  });
}
