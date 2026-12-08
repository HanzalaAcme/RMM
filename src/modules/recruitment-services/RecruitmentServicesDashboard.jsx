import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  ReceiptText,
  RefreshCw,
  Send,
  UsersRound,
  WalletCards
} from "lucide-react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { API_BASE } from "../../services/api.js";
import {
  addRecruitmentServicesSubmissionCandidate,
  assignRecruitmentServicesRequirement,
  confirmRecruitmentServicesPlacement,
  createRecruitmentServicesBillingInstruction,
  createRecruitmentServicesClient,
  createRecruitmentServicesInvoice,
  getRecruitmentServicesInvoices,
  createRecruitmentServicesRequirement,
  getRecruitmentServicesPlacement,
  getRecruitmentServicesSubmission,
  moveRecruitmentServicesAssignmentToClientSubmissions,
  recordRecruitmentServicesPayment,
  returnRecruitmentServicesAssignmentToQueue,
  runRecruitmentServicesAssignmentAction,
  runRecruitmentServicesBillingInstructionAction,
  runRecruitmentServicesClientAction,
  runRecruitmentServicesInvoiceAction,
  runRecruitmentServicesRequirementAction,
  runRecruitmentServicesSubmissionAction,
  submitRecruitmentServicesSubmissionToSales,
  salesApproveRecruitmentServicesSubmission,
  returnRecruitmentServicesSubmissionToRecruiter,
  sendRecruitmentServicesContractToClient,
  submitRecruitmentServicesSubmissionToClient,
  updateRecruitmentServicesContract,
  updateRecruitmentServicesRequirement,
  reviewRecruitmentServicesRequirement
} from "./api/index.js";

const serviceTabs = [
  {
    key: "recruitment-services",
    label: "Overview",
    eyebrow: "Client services",
    title: "Client Service Command",
    description: "A protected service-delivery layer for client recruitment work. It keeps the internal RMM engine intact while adding client accounts, external requirements, recruiter assignments, submissions, placements, invoicing, and collections."
  },
  {
    key: "client-onboarding",
    label: "Client Onboarding",
    eyebrow: "Enterprise registration",
    title: "Client Onboarding Portal",
    description: "Register enterprise clients, capture commercial prerequisites, validate service readiness, and create client-side requirements without changing the applicant portal or internal recruitment records."
  },
  {
    key: "client-accounts",
    label: "Client Accounts",
    eyebrow: "Client management",
    title: "Client Accounts",
    description: "Manage the companies ACME Global Hub recruits for, their commercial terms, service regions, ownership, contract model, and operating readiness before client delivery starts."
  },
  {
    key: "client-requirements",
    label: "Client Requirements",
    eyebrow: "External demand",
    title: "Client Requirements",
    description: "Capture client hiring demand separately from internal requisitions, then link approved service requirements to the RMM requisition engine for delivery."
  },
  {
    key: "service-assignments",
    label: "Service Assignments",
    eyebrow: "Recruiter allocation",
    title: "Service Assignments",
    description: "Assign approved client requirements to recruiters, monitor ownership, due dates, delivery priority, and evidence that each client requirement has a named accountable owner."
  },
  {
    key: "client-submissions",
    label: "Client Submissions",
    eyebrow: "Client delivery",
    title: "Client Submissions",
    description: "Prepare client-facing candidate batches from the internal candidate pipeline, track client shortlist decisions, and keep the original candidate workflow synchronized."
  },
  {
    key: "placement-finance",
    label: "Placement Finance",
    eyebrow: "Placement to payment",
    title: "Placement Finance",
    description: "Control service placements, fee calculation, billing eligibility, invoice issue, payment allocation, and collections follow-up without duplicating candidate records."
  }
];

const contractLifecycleStatuses = new Set(["Draft", "Active", "Paused", "Expired"]);

function contractLifecycleStatus(value) {
  return contractLifecycleStatuses.has(value) ? value : "";
}

const staffVisibleServiceTabs = serviceTabs.filter((item) => item.key !== "client-onboarding");
const recruiterVisibleServiceTabKeys = new Set(["client-requirements", "service-assignments", "client-submissions"]);
const salesHiddenServiceTabKeys = new Set(["recruitment-services"]);

function serviceTabsForRole(role) {
  if (role === "Recruiter") {
    return staffVisibleServiceTabs.filter((item) => recruiterVisibleServiceTabKeys.has(item.key));
  }
  if (role === "Sales - Business Development Manager") {
    return staffVisibleServiceTabs.filter((item) => !salesHiddenServiceTabKeys.has(item.key));
  }
  return staffVisibleServiceTabs;
}

function queueRecordTime(record) {
  const value = record?.queue_activity_at
    || record?.updated_at
    || record?.submitted_at
    || record?.created_at
    || record?.assigned_at
    || record?.scheduled_start
    || record?.target_start_date
    || record?.due_at;
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

function orderQueueRecords(records = []) {
  return [...records].sort((a, b) => queueRecordTime(b) - queueRecordTime(a) || Number(b?.id || 0) - Number(a?.id || 0));
}

const internalBridgeActions = {
  requisitions: {
    label: "Requisitions",
    route: "/app/requisitions#requisition-workbench",
    icon: BriefcaseBusiness,
    description: "Open approved demand, pending approvals, and linked hiring records."
  },
  candidates: {
    label: "Candidates",
    route: "/app/candidates",
    icon: UsersRound,
    description: "Review the shared talent profile source used by client delivery."
  },
  applications: {
    label: "Applications",
    route: "/app/pipeline",
    icon: ClipboardList,
    description: "Track shortlisted profiles through the live application pipeline."
  },
  interviews: {
    label: "Interviews",
    route: "/app/interviews",
    icon: CalendarClock,
    description: "Open scheduling, feedback, panel status, and interview actions."
  },
  preboarding: {
    label: "Pre-boarding",
    route: "/app/preboarding#preboarding-queue",
    icon: ClipboardCheck,
    description: "Check joining tasks, owner readiness, and document follow-up."
  },
  offers: {
    label: "Offers",
    route: "/app/offers",
    icon: FileCheck2,
    description: "Manage packages, approvals, signatures, and offer risk controls."
  }
};

function getInternalBridgeAction(bridge) {
  const key = String(bridge || "").toLowerCase().replace(/[\s_-]+/g, "");
  return internalBridgeActions[key] || {
    label: String(bridge || "Workflow"),
    route: "/app/recruitment-services",
    icon: ArrowRight,
    description: "Open the connected recruitment workflow for service review."
  };
}

const emptyFoundation = {
  registrationApprovals: [],
  clients: [],
  contracts: [],
  requirements: [],
  assignmentQueue: [],
  assignments: [],
  submissions: [],
  placements: [],
  invoices: []
};

function recruiterServiceLabel(item, role) {
  if (role === "Recruiter" && item.key === "client-submissions") {
    return {
      ...item,
      label: "Sales Handoff",
      eyebrow: "Sales handoff",
      title: "Sales Handoff",
      description: "Prepare reviewed CV packets from recruiter assignments, then forward them to Sales for client-facing review and submission."
    };
  }
  return item;
}

function activeConfig(section, role) {
  return recruiterServiceLabel(serviceTabs.find((item) => item.key === section) || serviceTabs[0], role);
}

function formatCurrency(value, currency = "AED") {
  return `${currency} ${Number(value || 0).toLocaleString()}`;
}

function count(records) {
  return Array.isArray(records) ? records.length : 0;
}

function formatDateTime(value) {
  if (!value) return "time not captured";
  try {
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return String(value);
  }
}

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function actionKey(...parts) {
  return parts.filter(Boolean).join("-");
}

function recordIsLeaving(leavingActionKey, entity, id) {
  if (!leavingActionKey || id === undefined || id === null) return false;
  const value = String(id);
  return [
    `${entity}-${value}`,
    `${entity}-${value}-`,
    `review-${value}-`,
    `assign-${value}`,
    `assignment-workflow-${value}-`,
    `submission-${value}-`,
    `billing-${value}`,
    `invoice-${value}`,
    `invoice-action-${value}-`,
    `payment-${value}`
  ].some((prefix) => leavingActionKey === prefix || leavingActionKey.startsWith(prefix));
}

function isAlreadyWorkflowError(err, code) {
  return new RegExp(code, "i").test(err?.message || "");
}

function ServiceTabs({ section, onNavigate, role }) {
  const tabs = serviceTabsForRole(role);
  const canOpenClientPortalIntake = role !== "Recruiter" && role !== "Sales - Business Development Manager";
  return (
    <nav className="rs-tabs" aria-label="Client service modules">
      {tabs.map((rawItem) => {
        const item = recruiterServiceLabel(rawItem, role);
        return (
        <button
          aria-pressed={section === item.key}
          className={section === item.key ? "active" : ""}
          key={item.key}
          onClick={() => onNavigate?.(item.key)}
          type="button"
        >
          {item.label}
        </button>
        );
      })}
      {canOpenClientPortalIntake && (
        <button type="button" onClick={() => window.open("/client-portal/request", "_blank", "noopener,noreferrer")}>
          Client Portal Intake
        </button>
      )}
    </nav>
  );
}

function labelize(value) {
  return String(value || "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (match) => match.toUpperCase());
}

function cleanDisplayName(value) {
  return String(value || "")
    .replace(/\s+\d{4}-\d{2}-\d{2}T\d{2}[-:]\d{2}[-:]\d{2}$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sentenceCase(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function firstPresent(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

function readFileAsBase64(file) {
  if (!file) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Attachment could not be read."));
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve({
        name: file.name,
        size: file.size,
        type: file.type || "application/octet-stream",
        last_modified: file.lastModified || null,
        data_base64: result.includes(",") ? result.split(",").pop() : result
      });
    };
    reader.readAsDataURL(file);
  });
}

function resultRecord(payload = {}) {
  return payload.client
    || payload.requirement
    || payload.assignment
    || payload.submission
    || payload.placement
    || payload.billing_instruction
    || payload.invoice
    || payload.payment
    || payload.contract
    || payload.analysis
    || {};
}

function workflowFacts(payload = {}) {
  const record = resultRecord(payload);
  const lastAction = payload.last_action || record.last_action || {};
  return [
    ["Action", sentenceCase(labelize(firstPresent(lastAction.action, payload.action, record.status)).toLowerCase())],
    ["Record type", labelize(firstPresent(lastAction.entity, payload.workflow, record.entity_type))],
    ["Record", firstPresent(
      record.requirement_code,
      record.submission_code,
      record.placement_code,
      record.invoice_number,
      record.instruction_code,
      record.client_code,
      record.name,
      record.id
    )],
    ["Status", labelize(firstPresent(record.status, record.workflow_status, record.client_status, payload.status))],
    ["Client", cleanDisplayName(firstPresent(record.service_client_name, record.client_name, payload.client?.name))],
    ["Owner", firstPresent(record.primary_recruiter_name, record.account_owner_name, record.owner_name, record.recruiter_name)],
    ["Amount", record.total_amount || record.balance_due ? formatCurrency(record.total_amount || record.balance_due, record.currency) : null],
    ["Audit reference", payload.correlation_id]
  ].filter(([, value]) => value !== undefined && value !== null && value !== "");
}

function workflowExplanation(payload = {}) {
  const record = resultRecord(payload);
  const lastAction = payload.last_action || record.last_action || {};
  const entity = labelize(lastAction.entity || payload.workflow || record.entity_type || "record").toLowerCase();
  return firstPresent(
    payload.analysis?.recommendation,
    payload.analysis?.reason,
    payload.reason,
    payload.message,
    record.notes,
    lastAction.action ? `The ${entity} update is complete. Review the current state and audit reference below.` : ""
  );
}

function workflowResultTitle(result = {}) {
  const payload = result.payload || {};
  const record = resultRecord(payload);
  const lastAction = payload.last_action || record.last_action || {};
  const action = sentenceCase(labelize(firstPresent(lastAction.action, payload.action, record.status, "updated")).toLowerCase());
  const name = cleanDisplayName(firstPresent(record.service_client_name, record.client_name, payload.client?.name, record.name));
  const entity = labelize(firstPresent(lastAction.entity, payload.workflow, record.entity_type, "record"));

  if (name) return `${name} ${action}`;
  if (record.client_code || record.requirement_code || record.submission_code || record.placement_code) {
    return `${entity} ${action}`;
  }
  return result.title || "Workflow update complete";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function analysisTabHtml(requirement, result, error) {
  const analysis = result?.analysis || {};
  const updatedRequirement = result?.requirement || requirement || {};
  const title = updatedRequirement.title || requirement?.title || updatedRequirement.requirement_code || "Requirement analysis";
  const code = updatedRequirement.requirement_code || requirement?.requirement_code || "Service requirement";
  const client = updatedRequirement.service_client_name || requirement?.service_client_name || "Client";
  const facts = error
    ? [["Status", "Analysis failed"], ["Issue", error.message || error]]
    : [
      ["Workflow model", analysis.workflow_model],
      ["Client type", analysis.client_type],
      ["Skill count", analysis.skill_count],
      ["Sourcing feasibility", labelize(analysis.sourcing_feasibility)],
      ["Duplicate demand risk", labelize(analysis.duplicate_demand_risk)],
      ["Current status", updatedRequirement.status],
      ["Analyzed at", analysis.analyzed_at ? formatDate(analysis.analyzed_at) : ""]
    ].filter(([, value]) => value !== undefined && value !== null && value !== "");
  const nextStep = analysis.recommended_next_step || "Review requirement readiness before assigning delivery.";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(code)} analysis</title>
  <style>
    :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; background: #eef3f9; color: #111827; }
    main { max-width: 1120px; margin: 34px auto; padding: 0 24px 40px; }
    .panel { background: #fff; border: 1px solid #d8e5f4; border-radius: 24px; box-shadow: 0 24px 60px rgba(15, 23, 42, .08); overflow: hidden; }
    .hero { padding: 30px 34px; background: linear-gradient(135deg, #eff6ff, #fff 62%); border-bottom: 1px solid #e2e8f0; }
    .eyebrow { color: #2563eb; font-size: 12px; font-weight: 850; letter-spacing: .08em; text-transform: uppercase; }
    h1 { font-size: clamp(30px, 4vw, 48px); line-height: 1.05; margin: 10px 0 12px; letter-spacing: 0; }
    p { color: #5c6d83; font-size: 18px; line-height: 1.55; margin: 0; }
    .status { display: inline-flex; margin-top: 18px; padding: 9px 13px; border-radius: 999px; background: #dcfce7; color: #166534; font-weight: 850; }
    .content { display: grid; gap: 20px; padding: 26px 34px 34px; }
    .next { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 18px; }
    .next strong { display: block; font-size: 13px; color: #64748b; letter-spacing: .04em; text-transform: uppercase; margin-bottom: 8px; }
    .next span { color: #0f172a; font-size: 22px; font-weight: 850; line-height: 1.25; }
    .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
    .fact { background: #f8fbff; border: 1px solid #dbeafe; border-radius: 16px; padding: 16px; display: grid; gap: 8px; }
    .fact span { color: #64748b; font-size: 12px; font-weight: 850; letter-spacing: .04em; text-transform: uppercase; }
    .fact strong { color: #111827; font-size: 18px; line-height: 1.3; overflow-wrap: anywhere; }
    .error .status { background: #fee2e2; color: #991b1b; }
  </style>
</head>
<body>
  <main>
    <section class="panel${error ? " error" : ""}">
      <div class="hero">
        <span class="eyebrow">${error ? "Analysis failed" : "Demand analysis"}</span>
        <h1>${escapeHtml(title)}</h1>
        <p>${escapeHtml(code)} - ${escapeHtml(client)} - ${escapeHtml(updatedRequirement.location || requirement?.location || "Location not set")}</p>
        <span class="status">${escapeHtml(error ? "Needs attention" : "Analysis complete")}</span>
      </div>
      <div class="content">
        <div class="next">
          <strong>Recommended next step</strong>
          <span>${escapeHtml(error ? "Return to the workspace and retry the analysis." : nextStep)}</span>
        </div>
        <div class="grid">
          ${facts.map(([label, value]) => `<div class="fact"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join("")}
        </div>
      </div>
    </section>
  </main>
</body>
</html>`;
}

function analysisBlobUrl(requirement, result, error) {
  return URL.createObjectURL(new Blob([analysisTabHtml(requirement, result, error)], { type: "text/html;charset=utf-8" }));
}

function renderRequirementAnalysisTab(tab, requirement, result, error) {
  const url = `${API_BASE || ""}/api/recruitment-services/requirements/${encodeURIComponent(requirement.id)}/analysis-page`;
  if (!tab || tab.closed) {
    const fallback = window.open(url, "_blank", "noopener,noreferrer");
    if (!fallback) window.location.href = url;
    return;
  }
  tab.location.replace(url);
}

function openRequirementAnalysisTab(requirement) {
  const url = `${API_BASE || ""}/api/recruitment-services/requirements/${encodeURIComponent(requirement.id)}/analysis-page`;
  return window.open(url, "_blank", "noopener,noreferrer");
}

function clientPrerequisiteHtml(client, result, error) {
  const updatedClient = result?.client || result?.service_client || resultRecord(result || {}) || client || {};
  const lastAction = result?.last_action || updatedClient.last_action || {};
  const name = cleanDisplayName(updatedClient.name || client?.name || "Client account");
  const status = labelize(updatedClient.status || client?.status || (error ? "Needs attention" : "Verified"));
  const facts = [
    ["Client code", updatedClient.client_code || client?.client_code],
    ["Client type", updatedClient.client_type || client?.client_type || "Corporate Client"],
    ["Industry", updatedClient.industry || client?.industry],
    ["Region", updatedClient.region || client?.region],
    ["Owner", updatedClient.account_owner || updatedClient.account_owner_name || client?.account_owner],
    ["Tier", updatedClient.client_tier || client?.client_tier],
    ["Status", status],
    ["Action", sentenceCase(labelize(lastAction.action || "prerequisites verified").toLowerCase())],
    ["Audit reference", result?.correlation_id]
  ].filter(([, value]) => value !== undefined && value !== null && value !== "");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(name)} prerequisites</title>
  <style>
    :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; background: #eef3f9; color: #111827; }
    main { max-width: 1080px; margin: 34px auto; padding: 0 24px 40px; }
    .panel { background: #fff; border: 1px solid #d8e5f4; border-radius: 24px; box-shadow: 0 24px 60px rgba(15, 23, 42, .08); overflow: hidden; }
    .hero { padding: 30px 34px; background: linear-gradient(135deg, #ecfdf5, #fff 62%); border-bottom: 1px solid #e2e8f0; }
    .eyebrow { color: #059669; font-size: 12px; font-weight: 850; letter-spacing: .08em; text-transform: uppercase; }
    h1 { font-size: clamp(30px, 4vw, 46px); line-height: 1.05; margin: 10px 0 12px; letter-spacing: 0; }
    p { color: #5c6d83; font-size: 18px; line-height: 1.55; margin: 0; }
    .status { display: inline-flex; margin-top: 18px; padding: 9px 13px; border-radius: 999px; background: #dcfce7; color: #166534; font-weight: 850; }
    .content { display: grid; gap: 20px; padding: 26px 34px 34px; }
    .next { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 18px; }
    .next strong { display: block; font-size: 13px; color: #64748b; letter-spacing: .04em; text-transform: uppercase; margin-bottom: 8px; }
    .next span { color: #0f172a; font-size: 22px; font-weight: 850; line-height: 1.25; }
    .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
    .fact { background: #f8fbff; border: 1px solid #dbeafe; border-radius: 16px; padding: 16px; display: grid; gap: 8px; }
    .fact span { color: #64748b; font-size: 12px; font-weight: 850; letter-spacing: .04em; text-transform: uppercase; }
    .fact strong { color: #111827; font-size: 18px; line-height: 1.3; overflow-wrap: anywhere; }
    .error .hero { background: linear-gradient(135deg, #fef2f2, #fff 62%); }
    .error .eyebrow { color: #dc2626; }
    .error .status { background: #fee2e2; color: #991b1b; }
  </style>
</head>
<body>
  <main>
    <section class="panel${error ? " error" : ""}">
      <div class="hero">
        <span class="eyebrow">${error ? "Prerequisite check failed" : "Prerequisite check"}</span>
        <h1>${escapeHtml(name)}</h1>
        <p>${escapeHtml(updatedClient.client_code || client?.client_code || "Service client")} - ${escapeHtml(updatedClient.industry || client?.industry || "Industry not set")} - ${escapeHtml(updatedClient.region || client?.region || "Region not set")}</p>
        <span class="status">${escapeHtml(error ? "Needs attention" : status)}</span>
      </div>
      <div class="content">
        <div class="next">
          <strong>Readiness result</strong>
          <span>${escapeHtml(error ? "The prerequisite check could not complete. Return to the workspace and retry." : "Prerequisites were checked and the latest client readiness state is shown below.")}</span>
        </div>
        <div class="grid">
          ${facts.map(([label, value]) => `<div class="fact"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join("")}
        </div>
      </div>
    </section>
  </main>
</body>
</html>`;
}

function clientPrerequisiteBlobUrl(client, result, error) {
  return URL.createObjectURL(new Blob([clientPrerequisiteHtml(client, result, error)], { type: "text/html;charset=utf-8" }));
}

function renderClientPrerequisiteTab(tab, client, result, error) {
  const url = `${API_BASE || ""}/api/recruitment-services/clients/${encodeURIComponent(client.id)}/prerequisites-page`;
  if (!tab || tab.closed) {
    const fallback = window.open(url, "_blank", "noopener,noreferrer");
    if (!fallback) window.location.href = url;
    return;
  }
  tab.location.replace(url);
}

function openClientPrerequisiteTab(client) {
  const url = `${API_BASE || ""}/api/recruitment-services/clients/${encodeURIComponent(client.id)}/prerequisites-page`;
  return window.open(url, "_blank", "noopener,noreferrer");
}

function WorkflowResultPanel({ result, onDismiss }) {
  if (!result?.payload) return null;
  const facts = workflowFacts(result.payload);
  const explanation = workflowExplanation(result.payload);
  return (
    <section className="rs-workflow-result" aria-live="polite">
      <div className="rs-workflow-result-header">
        <div>
          <span className="rs-eyebrow">Update Complete</span>
          <h3>{workflowResultTitle(result)}</h3>
        </div>
        <button className="rs-workflow-dismiss" onClick={onDismiss} type="button">Dismiss</button>
      </div>
      {explanation && <p>{explanation}</p>}
      {facts.length > 0 && (
        <div className="rs-workflow-result-grid">
          {facts.map(([label, value]) => (
            <div className="rs-workflow-result-fact" key={`${label}-${value}`}>
              <span>{label}</span>
              <strong>{String(value)}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const workstreamActions = {
  client_portal: {
    route: "client-accounts",
    action: "Open client accounts",
    summary: "Manage client records, account readiness, contacts, contracts, and prerequisite checks."
  },
  commercial: {
    route: "client-accounts",
    action: "Review commercial setup",
    summary: "Check fee models, contract coverage, replacement terms, billing rules, and client readiness."
  },
  requirement_intelligence: {
    route: "client-requirements",
    action: "Open requirements",
    summary: "Analyze client demand, duplicate risk, linked requisitions, SLA pressure, and approval state."
  },
  sourcing: {
    route: "service-assignments",
    action: "Open assignments",
    summary: "Route approved requirements to recruiters and monitor delivery ownership."
  },
  engagement: {
    route: "client-submissions",
    action: "Open submissions",
    summary: "Prepare client-facing candidate packages and track client decisions."
  },
  ai_screening: {
    route: "client-submissions",
    action: "Review screening",
    summary: "Use internal candidate and pipeline signals for explainable shortlist support."
  },
  finance: {
    route: "placement-finance",
    action: "Open finance",
    summary: "Control placement confirmation, billing instructions, invoices, and payment status."
  },
  collections: {
    route: "placement-finance",
    action: "Review collections",
    summary: "Follow overdue balances, dispute notes, payment follow-ups, and finance handoff."
  }
};

function normalizeWorkstreamKey(item = {}) {
  const safeItem = item || {};
  const raw = String(safeItem.key || safeItem.flag || safeItem.label || "").toLowerCase();
  if (raw.includes("client_portal") || raw.includes("client portal")) return "client_portal";
  if (raw.includes("commercial")) return "commercial";
  if (raw.includes("requirement_intelligence") || raw.includes("requirement intelligence")) return "requirement_intelligence";
  if (raw.includes("sourcing")) return "sourcing";
  if (raw.includes("engagement") || raw.includes("candidate engagement")) return "engagement";
  if (raw.includes("ai_screening") || raw.includes("ai screening")) return "ai_screening";
  if (raw.includes("finance")) return "finance";
  if (raw.includes("collections")) return "collections";
  return "client_portal";
}

function WorkstreamCard({ item, selected, onSelect, onOpen }) {
  const action = workstreamActions[normalizeWorkstreamKey(item)] || workstreamActions.client_portal;
  const openWorkstream = () => {
    onSelect?.();
    onOpen?.(action.route);
  };
  return (
    <button
      className={`rs-card rs-workstream-card ${selected ? "is-selected" : ""}`}
      onClick={openWorkstream}
      title={`${action.action}: ${item.description}`}
      type="button"
      aria-pressed={selected}
      aria-label={`${item.label}. ${action.action}`}
    >
      <div className="rs-card-header">
        <div>
          <span className="rs-eyebrow">Service capability</span>
          <h3>{item.label}</h3>
        </div>
        <StatusPill value={item.enabled ? "Configured" : "Feature gated"} />
      </div>
      <p>{item.description}</p>
      <div className="rs-workstream-footer">
        <span className="rs-flag-note">{item.flag}</span>
        <span className="rs-workstream-open">
          {action.action}
          <ArrowRight size={15} aria-hidden="true" />
        </span>
      </div>
    </button>
  );
}

function InfoPanel({ eyebrow, title, children, action }) {
  return (
    <section className="panel rs-panel rs-info-panel">
      <div className="rs-card-header">
        <div>
          <span className="rs-eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      <div className="rs-body-copy">{children}</div>
    </section>
  );
}

const corporateOnboardingPrerequisites = [
  {
    key: "authorizedSponsor",
    label: "Authorized client sponsor",
    description: "Named business sponsor with authority to approve requirements, submissions, interviews, and commercial sign-off."
  },
  {
    key: "corporateVerification",
    label: "Email, mobile, and duplicate client check",
    description: "Corporate contact email, mobile OTP readiness, and duplicate client review are complete."
  },
  {
    key: "contractTerms",
    label: "Commercial terms confirmed",
    description: "Fee model, replacement terms, payment window, tax handling, and invoicing contact are ready for finance control."
  },
  {
    key: "dataProcessing",
    label: "Data processing basis",
    description: "Consent, privacy, candidate data sharing, and client-facing profile masking rules are agreed before submissions."
  },
  {
    key: "deliveryScope",
    label: "Delivery scope defined",
    description: "Hiring locations, role families, urgency, expected volume, SLA, and recruiter ownership model are documented."
  }
];

const affiliateOnboardingPrerequisites = [
  {
    key: "affiliateContact",
    label: "Affiliate internal contact",
    description: "Affiliate company, internal owner, domain, and authorized service contact are confirmed."
  },
  {
    key: "costCenterPolicy",
    label: "Cost center and policy check",
    description: "Cost center, budget owner, service category, and approval rule are valid for internal delivery."
  },
  {
    key: "internalSla",
    label: "Internal SLA and chargeback",
    description: "Internal SLA, chargeback model, reporting cadence, and optional internal invoice path are ready."
  },
  {
    key: "deliveryScope",
    label: "Delivery scope defined",
    description: "Hiring locations, role families, urgency, expected volume, SLA, and recruiter ownership model are documented."
  }
];

const onboardingPrerequisites = corporateOnboardingPrerequisites;

const prerequisitesForClientType = (clientType) =>
  clientType === "Affiliate Company" ? affiliateOnboardingPrerequisites : corporateOnboardingPrerequisites;

const defaultPrerequisiteState = (clientType) =>
  prerequisitesForClientType(clientType).reduce((acc, item) => ({
    ...acc,
    [item.key]: clientType === "Affiliate Company" ? item.key !== "internalSla" : item.key !== "contractTerms"
  }), {});

const clientTypeProfiles = {
  "Corporate Client": {
    badge: "Corporate delivery",
    workflowModel: "corporate-client",
    description: "Best for enterprise customers that submit direct hiring requirements, approve candidate batches, run interviews with their business teams, and receive placement invoices under a corporate service agreement.",
    controls: ["Commercial approval", "Client sponsor sign-off", "Data-sharing basis", "Delivery SLA ownership"],
    requirementPrefix: "Corporate service requirement"
  },
  "Affiliate Company": {
    badge: "Affiliate partner",
    workflowModel: "affiliate-company",
    description: "Best for partner or affiliate companies that refer demand, share sourcing ownership, or operate on revenue-share/commission terms. This path adds ownership checks before submissions and billing.",
    controls: ["Affiliate agreement", "Candidate ownership lock", "Duplicate demand review", "Commission or revenue-share terms"],
    requirementPrefix: "Affiliate service requirement"
  }
};

const initialClientOnboarding = {
  clientType: "Corporate Client",
  companyName: "Nexa Gulf Industries",
  website: "https://nexagulf.example",
  industry: "Industrial technology",
  region: "GCC / MEA",
  sponsorName: "Client HR Director",
  sponsorEmail: "hr.director@nexagulf.example",
  sponsorMobile: "971500100001",
  billingContact: "Nexa Gulf Finance",
  taxRegistration: "TRN-100245678900003",
  accountOwner: "Omar Siddiqui",
  contractModel: "Contingency",
  feePercent: "12",
  paymentTerms: "30 days from joining",
  internalContact: "Affiliate Service Owner",
  costCenter: "CC-HR-DELIVERY",
  serviceCategory: "Recruitment delivery",
  internalDomain: "acmeglobal.example",
  budgetOwner: "People Operations Finance",
  chargebackModel: "Monthly chargeback",
  serviceApprovalRule: "Budget owner approval",
  internalSla: "14 day shortlist SLA",
  requirementSummary: "5 priority roles across operations, sales, and digital transformation.",
  targetStart: "2026-07-01",
  prerequisites: defaultPrerequisiteState("Corporate Client")
};

function ClientOnboardingRegistration({ onNavigate }) {
  const [form, setForm] = useState(initialClientOnboarding);
  const [submittedPackage, setSubmittedPackage] = useState(null);
  const [submissionError, setSubmissionError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const clientTypeProfile = clientTypeProfiles[form.clientType] || clientTypeProfiles["Corporate Client"];
  const activePrerequisites = prerequisitesForClientType(form.clientType);
  const isAffiliateClient = form.clientType === "Affiliate Company";

  const readiness = useMemo(() => {
    const completed = activePrerequisites.filter((item) => form.prerequisites[item.key]).length;
    return Math.round((completed / activePrerequisites.length) * 100);
  }, [activePrerequisites, form.prerequisites]);

  const updateField = (field, value) => {
    setForm((current) => {
      if (field === "clientType") {
        return {
          ...current,
          clientType: value,
          prerequisites: {
            ...defaultPrerequisiteState(value),
            ...current.prerequisites
          }
        };
      }
      return { ...current, [field]: value };
    });
  };

  const togglePrerequisite = (key) => {
    setForm((current) => ({
      ...current,
      prerequisites: {
        ...current.prerequisites,
        [key]: !current.prerequisites[key]
      }
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmissionError("");
    setSubmitting(true);
    const clientSlug = form.companyName
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 18) || "CLIENT";

    try {
      const clientResponse = await createRecruitmentServicesClient({
        client_code: `CL-${clientSlug}`,
        client_type: form.clientType,
        name: form.companyName,
        industry: form.industry,
        region: form.region,
        primary_contact: {
          name: form.sponsorName,
          email: form.sponsorEmail,
          phone: form.sponsorMobile
        },
        status: readiness >= 75 ? "Active" : "Prospect",
        notes: form.requirementSummary,
        metadata: {
          client_type: form.clientType,
          workflow_model: clientTypeProfile.workflowModel,
          workflow_controls: clientTypeProfile.controls,
          onboarding_readiness: readiness,
          account_owner: form.accountOwner,
          target_service_start: form.targetStart,
          workflow_branch: isAffiliateClient ? "affiliate" : "corporate",
          corporate_registration: {
            company_name: form.companyName,
            website: form.website,
            billing_contact: form.billingContact,
            tax_registration: form.taxRegistration,
            mobile: form.sponsorMobile
          },
          corporate_verification: {
            email_otp: Boolean(form.sponsorEmail),
            mobile_otp: Boolean(form.sponsorMobile),
            duplicate_client_check: Boolean(form.prerequisites.corporateVerification)
          },
          commercial_validation: {
            contract_model: form.contractModel,
            fee_percentage: form.feePercent,
            currency: "AED",
            tax_registration: form.taxRegistration,
            payment_terms: form.paymentTerms,
            sla: form.internalSla
          },
          affiliate_onboarding: {
            affiliate_company: form.companyName,
            internal_contact: form.internalContact,
            cost_center: form.costCenter,
            service_category: form.serviceCategory
          },
          affiliate_verification: {
            internal_identity: form.internalContact,
            domain: form.internalDomain,
            cost_center: form.costCenter,
            policy_check: Boolean(form.prerequisites.costCenterPolicy)
          },
          affiliate_service_validation: {
            internal_sla: form.internalSla,
            chargeback: form.chargebackModel,
            budget_owner: form.budgetOwner,
            service_approval_rule: form.serviceApprovalRule
          },
          prerequisites: form.prerequisites
        }
      });

      const client = clientResponse.client;
      let requirement = null;

      if (client?.id && readiness >= 75) {
        const requirementResponse = await createRecruitmentServicesRequirement({
          service_client_id: client.id,
          title: `${clientTypeProfile.requirementPrefix} - ${form.companyName}`,
          department: form.industry || "People Operations",
          location: form.region || "GCC/MEA",
          headcount: 1,
          priority: readiness >= 100 ? "High" : "Medium",
          status: "Intake",
          required_skills: form.requirementSummary
            .split(/[,.]/)
            .map((item) => item.trim())
            .filter(Boolean)
            .slice(0, 6),
          target_start_date: form.targetStart,
          fulfillment_strategy: {
            client_type: form.clientType,
            workflow_model: clientTypeProfile.workflowModel,
            workflow_controls: clientTypeProfile.controls,
            account_owner: form.accountOwner,
            source: "client_onboarding_registration"
          },
          risk_summary: {
            client_type: form.clientType,
            workflow_model: clientTypeProfile.workflowModel,
            commercial_validation: {
              contract_model: form.contractModel,
              fee_percentage: Number(form.feePercent || 0),
              currency: "AED",
              payment_terms: form.paymentTerms,
              tax_registration: form.taxRegistration,
              sla: form.internalSla
            },
            readiness,
            missing_prerequisites: activePrerequisites
              .filter((item) => !form.prerequisites[item.key])
              .map((item) => item.label)
          }
        });
        requirement = requirementResponse.requirement;
      }

      setSubmittedPackage({
        clientCode: client?.client_code || `CL-${clientSlug}`,
        clientType: form.clientType,
        workflowModel: clientTypeProfile.workflowModel,
        accountStatus: client ? `Created as ${client.status}` : "Created locally",
        requirementStatus: requirement ? `${requirement.requirement_code} opened in intake` : "Hold until prerequisite closure",
        assignmentStatus: requirement ? "Ready for assignment review" : "Awaiting onboarding evidence",
        financeStatus: requirement?.contract_code ? `${requirement.contract_code} commercial profile created` : "Commercial terms required"
      });
    } catch (error) {
      setSubmissionError(error.message || "Client onboarding could not be created.");
      setSubmittedPackage({
        clientCode: `CL-${clientSlug}`,
        clientType: form.clientType,
        workflowModel: clientTypeProfile.workflowModel,
        accountStatus: "Local package prepared",
        requirementStatus: readiness >= 75 ? "Ready for backend retry" : "Prerequisites pending",
        assignmentStatus: readiness >= 100 ? "Eligible after save" : "Awaiting onboarding evidence",
        financeStatus: form.prerequisites.contractTerms ? "Commercial profile ready for retry" : "Commercial terms required"
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="panel rs-panel rs-onboarding-panel rs-client-registration-page">
      <div className="rs-card-header rs-onboarding-heading">
        <div>
          <span className="rs-eyebrow">Client onboarding</span>
          <h2>Enterprise client registration</h2>
          <p>Complete this registration before ACME Global Hub starts recruitment-service delivery for a new enterprise client. The form captures the business sponsor, commercial model, data-sharing basis, and first service requirement, then routes the approved package into client accounts, requirements, assignments, submissions, and placement finance.</p>
        </div>
        <div className="rs-readiness-meter" aria-label={`Client onboarding readiness ${readiness}%`}>
          <strong>{readiness}%</strong>
          <span>ready</span>
        </div>
      </div>

      <form className="rs-onboarding-grid" onSubmit={handleSubmit}>
        <div className="rs-onboarding-form">
          <fieldset className="rs-form-section">
            <legend><span>01</span> Company profile</legend>
            <p>Tell ACME Global Hub who the client is and where the recruitment service will operate.</p>
            <div className="rs-field-grid">
              <label className="rs-wide-field">
                Client type
                <select value={form.clientType} onChange={(event) => updateField("clientType", event.target.value)}>
                  <option>Corporate Client</option>
                  <option>Affiliate Company</option>
                </select>
                <span className="rs-client-type-note">
                  <strong>{clientTypeProfile.badge}</strong>
                  {clientTypeProfile.description}
                </span>
              </label>
              <label>
                Client company
                <input value={form.companyName} onChange={(event) => updateField("companyName", event.target.value)} />
              </label>
              <label>
                Industry
                <input value={form.industry} onChange={(event) => updateField("industry", event.target.value)} />
              </label>
              <label>
                Region
                <input value={form.region} onChange={(event) => updateField("region", event.target.value)} />
              </label>
              {!isAffiliateClient && (
                <>
                  <label>
                    Website
                    <input value={form.website} onChange={(event) => updateField("website", event.target.value)} />
                  </label>
                  <label>
                    Billing contact
                    <input value={form.billingContact} onChange={(event) => updateField("billingContact", event.target.value)} />
                  </label>
                  <label>
                    Tax registration
                    <input value={form.taxRegistration} onChange={(event) => updateField("taxRegistration", event.target.value)} />
                  </label>
                </>
              )}
              {isAffiliateClient && (
                <>
                  <label>
                    Internal contact
                    <input value={form.internalContact} onChange={(event) => updateField("internalContact", event.target.value)} />
                  </label>
                  <label>
                    Cost center
                    <input value={form.costCenter} onChange={(event) => updateField("costCenter", event.target.value)} />
                  </label>
                  <label>
                    Service category
                    <input value={form.serviceCategory} onChange={(event) => updateField("serviceCategory", event.target.value)} />
                  </label>
                </>
              )}
            </div>
          </fieldset>

          <fieldset className="rs-form-section">
            <legend><span>02</span> Authorized sponsor</legend>
            <p>This person becomes the business contact for requirement approval, submissions, interview coordination, and commercial sign-off.</p>
            <div className="rs-field-grid">
              <label>
                Client sponsor
                <input value={form.sponsorName} onChange={(event) => updateField("sponsorName", event.target.value)} />
              </label>
              <label>
                Sponsor email
                <input type="email" value={form.sponsorEmail} onChange={(event) => updateField("sponsorEmail", event.target.value)} />
              </label>
              <label>
                Sponsor mobile
                <input value={form.sponsorMobile} onChange={(event) => updateField("sponsorMobile", event.target.value)} />
              </label>
              <label>
                ACME Global Hub account owner
                <input value={form.accountOwner} onChange={(event) => updateField("accountOwner", event.target.value)} />
              </label>
            </div>
          </fieldset>

          <fieldset className="rs-form-section">
            <legend><span>03</span> Commercial setup</legend>
            <p>Capture the commercial model early so finance, replacement terms, and invoice readiness are not handled after placement.</p>
            <div className="rs-field-grid">
              <label>
                Contract model
                <select value={form.contractModel} onChange={(event) => updateField("contractModel", event.target.value)}>
                  <option>Contingency</option>
                  <option>Retained search</option>
                  <option>RPO support</option>
                  <option>Project hiring</option>
                </select>
              </label>
              <label>
                Fee percentage
                <input inputMode="numeric" value={form.feePercent} onChange={(event) => updateField("feePercent", event.target.value)} />
              </label>
              <label>
                Payment terms
                <input value={form.paymentTerms} onChange={(event) => updateField("paymentTerms", event.target.value)} />
              </label>
              {isAffiliateClient && (
                <>
                  <label>
                    Internal domain
                    <input value={form.internalDomain} onChange={(event) => updateField("internalDomain", event.target.value)} />
                  </label>
                  <label>
                    Budget owner
                    <input value={form.budgetOwner} onChange={(event) => updateField("budgetOwner", event.target.value)} />
                  </label>
                  <label>
                    Chargeback model
                    <input value={form.chargebackModel} onChange={(event) => updateField("chargebackModel", event.target.value)} />
                  </label>
                  <label>
                    Service approval rule
                    <input value={form.serviceApprovalRule} onChange={(event) => updateField("serviceApprovalRule", event.target.value)} />
                  </label>
                  <label>
                    Internal SLA
                    <input value={form.internalSla} onChange={(event) => updateField("internalSla", event.target.value)} />
                  </label>
                </>
              )}
            </div>
          </fieldset>

          <fieldset className="rs-form-section rs-form-section-wide">
            <legend><span>04</span> First service requirement</legend>
            <p>Summarize the first hiring demand so the service team can open a client requirement and route it into the existing RMM delivery workflow.</p>
            <div className="rs-field-grid rs-field-grid-requirement">
              <label>
                Requirement summary
                <textarea value={form.requirementSummary} onChange={(event) => updateField("requirementSummary", event.target.value)} />
              </label>
              <label>
                Target service start
                <input type="date" value={form.targetStart} onChange={(event) => updateField("targetStart", event.target.value)} />
              </label>
            </div>
          </fieldset>
        </div>

        <aside className="rs-prerequisite-stack" aria-label="Enterprise onboarding prerequisites">
          <div className="rs-prerequisite-title">
            <h3>{isAffiliateClient ? "Affiliate policy prerequisites" : "Corporate commercial prerequisites"}</h3>
            <StatusPill value={readiness >= 100 ? "Complete" : "In review"} />
          </div>
          <div className="rs-workflow-branch-card">
            <span className="rs-eyebrow">Workflow branch</span>
            <strong>{isAffiliateClient ? "Affiliate verification -> internal policy readiness" : "Corporate verification -> commercial readiness"}</strong>
            <small>{isAffiliateClient ? "Internal identity, domain, cost center, budget owner, chargeback, and service approval rule are checked before delivery." : "Company registration, email/mobile verification, duplicate review, tax, rate card, payment terms, and SLA are checked before delivery."}</small>
          </div>
          {activePrerequisites.map((item) => (
            <button
              className={`rs-prerequisite-card ${form.prerequisites[item.key] ? "complete" : ""}`}
              key={item.key}
              onClick={() => togglePrerequisite(item.key)}
              type="button"
            >
              <span className="rs-checkmark">{form.prerequisites[item.key] ? "OK" : ""}</span>
              <span>
                <strong>{item.label}</strong>
                <small>{item.description}</small>
              </span>
            </button>
          ))}
          <button className="rs-action-button rs-primary-action" disabled={submitting} type="submit">
            {submitting ? "Creating client package..." : "Create client onboarding package"}
          </button>
          {submissionError && <p className="rs-form-error">{submissionError}</p>}
        </aside>
      </form>

      {submittedPackage && (
        <div className="rs-onboarding-result" role="status">
          <div>
            <span className="rs-eyebrow">Workflow package</span>
            <h3>{submittedPackage.clientCode}</h3>
            <p>{submittedPackage.clientType} package created on the {submittedPackage.workflowModel} workflow. It is ready for controlled handoff into the service-delivery workflow.</p>
          </div>
          <div className="rs-workflow-handoff">
            <button type="button" onClick={() => onNavigate?.("client-accounts")}>
              <strong>Client account</strong>
              <span>{submittedPackage.accountStatus}</span>
            </button>
            <button type="button" onClick={() => onNavigate?.("client-requirements")}>
              <strong>Requirement intake</strong>
              <span>{submittedPackage.requirementStatus}</span>
            </button>
            <button type="button" onClick={() => onNavigate?.("service-assignments")}>
              <strong>Recruiter assignment</strong>
              <span>{submittedPackage.assignmentStatus}</span>
            </button>
            <button type="button" onClick={() => onNavigate?.("placement-finance")}>
              <strong>Placement finance</strong>
              <span>{submittedPackage.financeStatus}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function FoundationColumn({ title, eyebrow, records = [], emptyText, children, searchable = false, searchPlaceholder = "Search records", searchFields, action = null }) {
  const [searchTerm, setSearchTerm] = useState("");
  const orderedRecords = useMemo(() => orderQueueRecords(records), [records]);
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredRecords = normalizedSearch
    ? orderedRecords.filter((record) => {
        const values = searchFields
          ? searchFields(record)
          : Object.values(record || {});
        return values
          .filter((value) => value !== undefined && value !== null)
          .some((value) => String(value).toLowerCase().includes(normalizedSearch));
      })
    : orderedRecords;

  return (
    <section className="rs-foundation-column">
      <div className="rs-card-header">
        <div>
          <span className="rs-eyebrow">{eyebrow}</span>
          <h3>{title}</h3>
        </div>
        <div className="rs-column-header-actions">
          {action}
          <StatusPill value={`${records.length} records`} />
        </div>
      </div>
      {searchable && (
        <label className="rs-column-search">
          <span>Search {title}</span>
          <input
            aria-label={`Search ${title}`}
            placeholder={searchPlaceholder}
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
        </label>
      )}
      <div className="rs-foundation-list">
        {records.length === 0 && <p className="rs-empty-text">{emptyText}</p>}
        {records.length > 0 && filteredRecords.length === 0 && <p className="rs-empty-text">No records match this search.</p>}
        {filteredRecords.map((record) => children(record))}
      </div>
    </section>
  );
}

function ConnectedRecordActions({ title = "Connected internal records", records = [], onNavigate }) {
  const visibleRecords = records.filter((record) => record?.route);
  if (!visibleRecords.length) return null;

  return (
    <div className="rs-connected-records" aria-label={title}>
      <span>{title}</span>
      <div>
        {visibleRecords.map((record) => (
          <button
            aria-label={`${record.label} ${record.value}`}
            className="rs-connected-record"
            key={`${record.label}-${record.route}`}
            onClick={() => onNavigate?.(record.route)}
            title={record.description || `Open ${record.label}`}
            type="button"
          >
            <strong>{record.label}</strong>
            <small>{record.value}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function serviceSubmissionConnections(submission) {
  return [
    {
      label: "Requirement",
      value: submission.requirement_code || "Client demand",
      route: submission.requisition_id ? `/app/requisitions/${submission.requisition_id}` : "/app/requisitions",
      description: "Open the linked internal requisition behind this client submission."
    },
    {
      label: "Pipeline",
      value: `${submission.candidate_count || 0} submitted profile${Number(submission.candidate_count || 0) === 1 ? "" : "s"}`,
      route: "/app/pipeline",
      description: "Open the shared application pipeline used by submitted candidates."
    },
    {
      label: "Candidates",
      value: submission.requisition_code || "Shared directory",
      route: "/app/candidates",
      description: "Open the protected candidate source of truth."
    }
  ];
}

function servicePlacementConnections(placement) {
  return [
    {
      label: "Requisition",
      value: placement.requisition_code || "Linked demand",
      route: placement.requisition_id ? `/app/requisitions/${placement.requisition_id}` : "/app/requisitions",
      description: "Open the requisition that owns this service placement."
    },
    {
      label: "Candidate",
      value: placement.candidate_name || "Candidate profile",
      route: placement.candidate_id ? `/app/candidates/${placement.candidate_id}` : "/app/candidates",
      description: "Open the internal candidate record reused by placement finance."
    },
    {
      label: "Application",
      value: placement.application_stage || "Pipeline record",
      route: placement.application_id ? `/app/pipeline/applications/${placement.application_id}` : "/app/pipeline",
      description: "Open the operational application record behind this placement."
    },
    {
      label: "Offer",
      value: placement.offer_id ? `Offer #${placement.offer_id}` : "Offer workspace",
      route: placement.offer_id ? `/app/offers/${placement.offer_id}` : "/app/offers",
      description: "Open the offer or signature context reused by placement finance."
    },
    {
      label: "Pre-boarding",
      value: placement.joined_on || "Joining tasks",
      route: "/app/preboarding",
      description: "Open joining and onboarding tasks for the placed candidate."
    }
  ];
}

function MetricGrid({ summary, foundation, section, onNavigate, onMetricSelect }) {
  const firstRecords = (records = [], mapper) => records.slice(0, 8).map(mapper);
  const statusOf = (record) => String(record?.status || record?.billing_status || "").toLowerCase();
  const today = new Date().toISOString().slice(0, 10);
  const activeClients = foundation.clients.filter((client) => statusOf(client) === "active");
  const openRequirements = foundation.requirements.filter((req) => !["filled", "closed", "fulfilled", "cancelled", "canceled"].includes(statusOf(req)));
  const activeAssignments = foundation.assignments.filter((assignment) => statusOf(assignment) === "active");
  const shortlistSubmissions = foundation.submissions.filter((item) => statusOf(item).includes("shortlist"));
  const billingReadyPlacements = foundation.placements.filter((placement) => {
    const status = statusOf(placement);
    return status.includes("billing eligible") || status.includes("billing ready") || status.includes("ready");
  });
  const openInvoices = foundation.invoices.filter((invoice) => !["paid", "cancelled", "canceled", "written off"].includes(statusOf(invoice)));
  const collectionRiskInvoices = foundation.invoices.filter((invoice) => {
    const status = statusOf(invoice);
    return status.includes("overdue") || status.includes("blocked") || (invoice.due_date && invoice.due_date < today && !["paid", "cancelled", "canceled", "written off"].includes(status));
  });
  const paidInvoices = foundation.invoices.filter((invoice) => statusOf(invoice).includes("paid") || Number(invoice.balance_due || 0) <= 0);
  const recordKey = (record, index) => `${record.title || "record"}-${record.meta || ""}-${record.status || ""}-${index}`;
  const emptyRecord = {
    title: "No records yet",
    meta: "This metric will populate as client-service workflow records are created.",
    status: "Ready"
  };

  const overviewMetrics = [
    {
      key: "active-clients",
      targetSection: "client-accounts",
      queueFilter: "active-clients",
      label: "Active clients",
      value: activeClients.length,
      subtitle: "Live service accounts",
      icon: Building2,
      tone: "blue",
      detail: "Enterprise client accounts that are ready or active for recruitment service delivery.",
      records: firstRecords(activeClients, (client) => ({
        route: `/app/client-accounts/${client.id}`,
        title: client.name,
        meta: `${client.client_code || "Client"} - ${client.industry || "Industry not set"} - ${client.region || "Region not set"}`,
        status: client.status || "Active"
      }))
    },
    {
      key: "open-requirements",
      targetSection: "client-requirements",
      queueFilter: "open-requirements",
      label: "Open requirements",
      value: openRequirements.length,
      subtitle: "Client hiring demand",
      icon: BriefcaseBusiness,
      tone: "indigo",
      detail: "Client-side hiring requirements that still need fulfilment, assignment, submission, or closure.",
      records: firstRecords(openRequirements, (req) => ({
        route: `/app/client-requirements/${req.id}`,
        title: req.role_title || req.requirement_title || req.requirement_code,
        meta: `${req.requirement_code || "Requirement"} - ${req.client_name || "Client"} - ${req.location || "Location not set"}`,
        status: req.status || "Open"
      }))
    },
    {
      key: "assignments",
      targetSection: "service-assignments",
      queueFilter: "active-assignments",
      label: "Assignments",
      value: activeAssignments.length,
      subtitle: "Recruiter-owned work",
      icon: UsersRound,
      tone: "cyan",
      detail: "Approved requirements with an accountable recruiter or delivery owner attached.",
      records: firstRecords(activeAssignments, (assignment) => ({
        route: `/app/service-assignments/${assignment.id}`,
        title: assignment.requirement_title || assignment.requirement_code,
        meta: `${assignment.primary_recruiter_name || "Recruiter not set"} - ${assignment.client_name || "Client"} - due ${assignment.due_date || "not set"}`,
        status: assignment.status || "Assigned"
      }))
    },
    {
      key: "unassigned",
      targetSection: "service-assignments",
      queueFilter: "waiting-assignment",
      label: "Unassigned requirements",
      value: summary.unassigned_service_requirements,
      subtitle: "Needs delivery owner",
      icon: ClipboardList,
      tone: "amber",
      detail: "Approved client requirements that are waiting for a recruiter assignment before delivery can start.",
      records: firstRecords(foundation.assignmentQueue, (item) => ({
        route: `/app/client-requirements/${item.id}`,
        title: item.role_title || item.requirement_title || item.requirement_code,
        meta: `${item.client_name || "Client"} - ${item.priority || "Priority not set"} - ${item.location || "Location not set"}`,
        status: item.status || "Queued"
      }))
    },
    {
      key: "submissions",
      targetSection: "client-submissions",
      queueFilter: "submissions",
      label: "Client submissions",
      value: summary.client_submissions,
      subtitle: "Sent profile batches",
      icon: Send,
      tone: "sky",
      detail: "Candidate submission packages prepared for client review while preserving the internal candidate record.",
      records: firstRecords(foundation.submissions, (submission) => ({
        route: `/app/client-submissions/${submission.id}`,
        title: submission.submission_code || submission.requirement_code,
        meta: `${submission.client_name || "Client"} - ${submission.candidate_count || 0} profiles - ${submission.requirement_title || "Requirement"}`,
        status: submission.status || "Submitted"
      }))
    },
    {
      key: "shortlists",
      targetSection: "client-submissions",
      queueFilter: "shortlists",
      label: "Client shortlists",
      value: shortlistSubmissions.length,
      subtitle: "Accepted by client",
      icon: ClipboardCheck,
      tone: "emerald",
      detail: "Submission packages or profiles that moved from client review into a shortlist decision.",
      records: firstRecords(
        shortlistSubmissions,
        (submission) => ({
          route: `/app/client-submissions/${submission.id}`,
          title: submission.submission_code || submission.requirement_code,
          meta: `${submission.client_name || "Client"} - ${submission.candidate_count || 0} profiles shortlisted`,
          status: submission.status || "Shortlisted"
        })
      )
    },
    {
      key: "billing-ready",
      targetSection: "placement-finance",
      queueFilter: "billing-ready",
      label: "Billing-ready placements",
      value: billingReadyPlacements.length,
      subtitle: "Ready for invoice",
      icon: BadgeCheck,
      tone: "violet",
      detail: "Confirmed placements that have passed the checks needed for billing instruction and invoice creation.",
      records: firstRecords(billingReadyPlacements, (placement) => ({
        route: `/app/placement-finance/placements/${placement.id}`,
        title: placement.candidate_name || placement.placement_code,
        meta: `${placement.requirement_code || "Requirement"} - ${placement.client_name || "Client"} - ${placement.package_currency || ""} ${placement.package_amount || 0}`,
        status: placement.billing_status || placement.status || "Ready"
      }))
    },
    {
      key: "open-invoices",
      targetSection: "placement-finance",
      queueFilter: "open-invoices",
      label: "Open invoices",
      value: openInvoices.length,
      subtitle: "Awaiting payment",
      icon: ReceiptText,
      tone: "slate",
      detail: "Issued service invoices that still need payment allocation or collections follow-up.",
      records: firstRecords(openInvoices, (invoice) => ({
        route: `/app/placement-finance/invoices/${invoice.id}`,
        title: invoice.invoice_code || `Invoice #${invoice.id}`,
        meta: `${invoice.client_name || "Client"} - ${invoice.currency || ""} ${invoice.amount || 0} - due ${invoice.due_date || "not set"}`,
        status: invoice.status || "Open"
      }))
    },
    {
      key: "collections-risk",
      targetSection: "placement-finance",
      queueFilter: "collections-risk",
      label: "Collections risk",
      value: collectionRiskInvoices.length,
      subtitle: "Overdue or blocked",
      icon: AlertTriangle,
      tone: "rose",
      detail: "Invoices or placement finance items that need collections review because the payment window is at risk.",
      records: firstRecords(
        collectionRiskInvoices,
        (invoice) => ({
          route: `/app/placement-finance/invoices/${invoice.id}`,
          title: invoice.invoice_code || `Invoice #${invoice.id}`,
          meta: `${invoice.client_name || "Client"} - due ${invoice.due_date || "not set"}`,
          status: invoice.status || "Risk"
        })
      )
    },
    {
      key: "revenue",
      targetSection: "placement-finance",
      queueFilter: "revenue",
      label: "Revenue collected",
      value: Number(summary.service_revenue_collected || 0).toLocaleString(),
      subtitle: "Recognized service cash",
      icon: WalletCards,
      tone: "green",
      detail: "Collected placement-service revenue recorded from finance workflow events.",
      records: firstRecords(
        paidInvoices,
        (invoice) => ({
          route: `/app/placement-finance/invoices/${invoice.id}`,
          title: invoice.invoice_code || `Invoice #${invoice.id}`,
          meta: `${invoice.client_name || "Client"} - ${invoice.currency || ""} ${invoice.amount || 0}`,
          status: invoice.status || "Collected"
        })
      )
    }
  ];

  const metricSets = {
    "recruitment-services": overviewMetrics,
    "client-accounts": [
      overviewMetrics[0],
      {
        key: "contracts",
        label: "Client contracts",
        value: count(foundation.contracts),
        subtitle: "Commercial control",
        icon: FileCheck2,
        tone: "violet",
        detail: "Commercial agreements that define fee model, replacement terms, SLA, and invoicing rules.",
        records: firstRecords(foundation.contracts, (contract) => ({
          route: `/app/client-accounts/${contract.service_client_id || contract.client_id || contract.id}`,
          title: contract.contract_code || `Contract #${contract.id}`,
          meta: `${contract.client_name || "Client"} - ${contract.fee_model || "Fee model"} - ${contract.fee_percentage || 0}%`,
          status: contract.status || "Configured"
        }))
      },
      overviewMetrics[1],
      {
        key: "workstreams",
        label: "Configured workstreams",
        value: count(foundation.clients) ? "Ready" : "Needs data",
        subtitle: "Service readiness",
        icon: ClipboardCheck,
        detail: "Client services are enabled when account, contract, requirement, assignment, submission, and finance foundations are available.",
        records: []
      }
    ],
    "client-requirements": [
      overviewMetrics[1],
      overviewMetrics[3],
      {
        key: "linked",
        label: "Linked requisitions",
        value: count(foundation.requirements.filter((item) => item.requisition_code)),
        subtitle: "Bridge active",
        icon: ClipboardCheck,
        tone: "emerald",
        detail: "Client requirements that have been connected to an internal RMM requisition for delivery.",
        records: firstRecords(foundation.requirements.filter((item) => item.requisition_code), (req) => ({
          route: `/app/client-requirements/${req.id}`,
          title: req.requirement_code,
          meta: `${req.requisition_code} - ${req.role_title || req.requirement_title || "Role"}`,
          status: req.status || "Linked"
        }))
      },
      {
        key: "high-priority",
        label: "High priority",
        value: count(foundation.requirements.filter((item) => String(item.priority || "").toLowerCase().includes("high"))),
        subtitle: "Needs focus",
        icon: AlertTriangle,
        tone: "rose",
        detail: "High-priority client demand that should be reviewed before standard fulfilment work.",
        records: firstRecords(foundation.requirements.filter((item) => String(item.priority || "").toLowerCase().includes("high")), (req) => ({
          route: `/app/client-requirements/${req.id}`,
          title: req.role_title || req.requirement_code,
          meta: `${req.client_name || "Client"} - ${req.location || "Location not set"}`,
          status: req.priority || "High"
        }))
      }
    ],
    "service-assignments": [
      { ...overviewMetrics[3], label: "Waiting assignment", value: count(foundation.assignmentQueue) },
      overviewMetrics[2],
      {
        key: "recruiter-owned",
        label: "Recruiter owned",
        value: count(foundation.assignments.filter((item) => item.primary_recruiter_name)),
        subtitle: "Named owner",
        icon: UsersRound,
        tone: "cyan",
        detail: "Assignments with a named primary recruiter accountable for delivery.",
        records: firstRecords(foundation.assignments.filter((item) => item.primary_recruiter_name), (assignment) => ({
          route: `/app/service-assignments/${assignment.id}`,
          title: assignment.primary_recruiter_name,
          meta: `${assignment.requirement_code || "Requirement"} - ${assignment.client_name || "Client"}`,
          status: assignment.status || "Owned"
        }))
      },
      { ...overviewMetrics[2], key: "delivery-records", label: "Delivery records", value: count(foundation.assignments) }
    ],
    "client-submissions": [
      { ...overviewMetrics[4], label: "Submission batches" },
      overviewMetrics[5],
      {
        key: "profiles-submitted",
        label: "Profiles submitted",
        value: foundation.submissions.reduce((total, item) => total + Number(item.candidate_count || 0), 0),
        subtitle: "Client-facing profiles",
        icon: Send,
        tone: "sky",
        detail: "Total candidate profiles included in client submission packages.",
        records: overviewMetrics[4].records
      },
      {
        key: "protected-bridge",
        label: "Protected bridge",
        value: "Active",
        subtitle: "Internal records preserved",
        icon: ClipboardCheck,
        tone: "emerald",
        detail: "Client submissions reference internal candidates without replacing the internal RMM candidate workflow.",
        records: []
      }
    ],
    "placement-finance": [
      { ...overviewMetrics[6], label: "Billing-ready" },
      overviewMetrics[7],
      overviewMetrics[8],
      overviewMetrics[9]
    ]
  };

  const metrics = metricSets[section] || metricSets["recruitment-services"];
  const [selectedKey, setSelectedKey] = useState(metrics[0]?.key);
  const [selectedRecordKey, setSelectedRecordKey] = useState(null);
  const selectedMetric = metrics.find((metric) => metric.key === selectedKey) || metrics[0];
  const selectedRecords = selectedMetric?.records?.length ? selectedMetric.records : [emptyRecord];
  const selectedRecord = selectedRecords.find((record, index) => recordKey(record, index) === selectedRecordKey) || selectedRecords[0];

  return (
    <section className="rs-summary-shell" aria-label="Client service dashboard metrics">
      <div className="rs-summary-grid">
        {metrics.map((metric) => {
          const Icon = metric.icon || ClipboardList;
          const isSelected = selectedMetric?.key === metric.key;
          return (
            <button
              type="button"
              className={`rs-metric ${isSelected ? "is-selected" : ""}`}
              data-tone={metric.tone || "blue"}
              key={metric.key}
              onClick={() => {
                setSelectedKey(metric.key);
                setSelectedRecordKey(null);
                onMetricSelect?.(metric);
              }}
              aria-pressed={isSelected}
            >
              <span className="rs-metric-icon" aria-hidden="true"><Icon size={18} /></span>
              <span className="rs-metric-copy">
                <span className="rs-metric-label">{metric.label}</span>
                <strong>{metric.value ?? 0}</strong>
                <small>{metric.subtitle}</small>
              </span>
            </button>
          );
        })}
      </div>

      {selectedMetric && (
        <div className="rs-summary-detail-panel">
          <div className="rs-summary-detail-header">
            <div>
              <span className="rs-eyebrow">Selected client-services KPI</span>
              <h3>{selectedMetric.label}</h3>
              <p>{selectedMetric.detail}</p>
            </div>
            <StatusPill value={`${selectedMetric.value ?? 0}`} />
          </div>
          <div className="rs-summary-record-list">
            {selectedRecords.map((record, index) => {
              const key = recordKey(record, index);
              const isSelected = recordKey(selectedRecord, selectedRecords.indexOf(selectedRecord)) === key;
              return (
              <button
                aria-pressed={isSelected}
                className={`rs-summary-record${isSelected ? " is-selected" : ""}`}
                key={`${selectedMetric.key}-${record.title}-${index}`}
                onClick={() => {
                  setSelectedRecordKey(key);
                  if (record.route) onNavigate?.(record.route);
                }}
                type="button"
              >
                <span className="rs-summary-record-dot" aria-hidden="true" />
                <div>
                  <strong>{record.title}</strong>
                  <span>{record.meta}</span>
                </div>
                <StatusPill value={record.status} />
              </button>
              );
            })}
          </div>
          {selectedRecord && (
            <div className="rs-summary-selected-record" aria-live="polite">
              <span className="rs-eyebrow">Selected Record</span>
              <strong>{selectedRecord.title}</strong>
              <p>{selectedRecord.meta}</p>
              {selectedRecord.route && (
                <button className="rs-open-record-action" type="button" onClick={() => onNavigate?.(selectedRecord.route)}>
                  Open record
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function OverviewSections({ payload, providerStates, workstreams, onNavigate }) {
  const visibleWorkstreams = (workstreams || []).filter(Boolean);
  const [selectedWorkstreamKey, setSelectedWorkstreamKey] = useState(() => normalizeWorkstreamKey(visibleWorkstreams[0] || {}));
  const selectedWorkstream = visibleWorkstreams.find((item) => normalizeWorkstreamKey(item) === selectedWorkstreamKey) || visibleWorkstreams[0] || null;
  const selectedAction = workstreamActions[normalizeWorkstreamKey(selectedWorkstream)] || workstreamActions.client_portal;

  return (
    <>
      <div className="rs-grid">
        <InfoPanel
          eyebrow="Protected boundary"
          title="Internal recruitment bridge"
          action={<StatusPill value={payload.boundaries?.internal_recruitment_preserved ? "Healthy" : "Review"} />}
        >
          <p>The client-service layer does not replace requisitions, candidates, interviews, offers, or pre-boarding. It coordinates with them through service-prefixed tables and approved bridge APIs, so internal recruitment remains the operational source of truth.</p>
          <div className="rs-bridge-action-grid" aria-label="Internal recruitment bridge actions">
            {(payload.bridges || []).map((bridge) => {
              const action = getInternalBridgeAction(bridge);
              const Icon = action.icon;
              return (
                <button
                  key={bridge}
                  type="button"
                  className="rs-bridge-action"
                  onClick={() => onNavigate?.(action.route)}
                  title={`Open ${action.label}`}
                >
                  <span className="rs-bridge-action-icon" aria-hidden="true"><Icon size={18} /></span>
                  <span className="rs-bridge-action-copy">
                    <strong>{action.label}</strong>
                    <small>{action.description}</small>
                  </span>
                  <ArrowRight size={16} className="rs-bridge-action-arrow" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </InfoPanel>

        <InfoPanel eyebrow="Provider readiness" title="Honest connection states">
          <div className="rs-provider-list">
            {providerStates.length === 0 && <p className="rs-empty-text">No provider state has been reported yet.</p>}
            {providerStates.map((provider) => (
              <div key={provider.provider} className="rs-provider-row" title={`${provider.provider}: ${provider.state}`}>
                <span>{provider.provider}</span>
                <StatusPill value={provider.state === "disabled" ? "Feature gated" : "Configured"} />
              </div>
            ))}
          </div>
        </InfoPanel>
      </div>

      <section className="panel rs-panel">
        <div className="rs-card-header">
          <div>
            <span className="rs-eyebrow">Gate-controlled scope</span>
            <h2>Service workstreams</h2>
          </div>
        </div>
        <div className="rs-workstream-grid">
          {visibleWorkstreams.map((item) => {
            const key = normalizeWorkstreamKey(item);
            return (
              <WorkstreamCard
                key={item.key || item.flag || item.label || key}
                item={item}
                selected={key === selectedWorkstreamKey}
                onSelect={() => setSelectedWorkstreamKey(key)}
                onOpen={onNavigate}
              />
            );
          })}
        </div>
        {selectedWorkstream && (
          <div className="rs-workstream-detail" aria-live="polite">
            <div>
              <span className="rs-eyebrow">Selected workstream</span>
              <h3>{selectedWorkstream.label}</h3>
              <p>{selectedAction.summary}</p>
            </div>
            <button className="rs-action-button" type="button" onClick={() => onNavigate?.(selectedAction.route)}>
              {selectedAction.action}
              <ArrowRight size={16} />
            </button>
          </div>
        )}
      </section>
    </>
  );
}

function fileToClarificationAttachment(file) {
  if (!file) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve({
        name: file.name,
        size: file.size,
        type: file.type || "application/octet-stream",
        last_modified: file.lastModified || null,
        data_base64: result.includes(",") ? result.split(",").pop() : result
      });
    };
    reader.onerror = () => reject(reader.error || new Error("Attachment could not be read."));
    reader.readAsDataURL(file);
  });
}

function ClientClarificationForm({ client, busyAction, onCancel, onSubmit }) {
  const [email, setEmail] = useState(client.primary_contact?.email || client.primary_contact_email || "");
  const [subject, setSubject] = useState(`${client.client_code || client.name} clarification request`);
  const [question, setQuestion] = useState("Please clarify the missing prerequisite details so ACME Global Hub can continue this client workflow.");
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const busyKey = actionKey("client", client.id, "ask-clarification");
  const canSubmit = email.trim() && subject.trim() && question.trim();

  const submit = async () => {
    setError("");
    try {
      const attachment = await fileToClarificationAttachment(file);
      onSubmit(client, "ask-clarification", {
        email: email.trim(),
        subject: subject.trim(),
        reason: "Client clarification requested from Client Accounts.",
        notes: question.trim(),
        attachment,
        metadata: {
          source: "client_services_ui",
          module: "client_accounts",
          clarification_email: {
            to: email.trim(),
            subject: subject.trim(),
            note: question.trim(),
            attachment
          }
        }
      });
    } catch (err) {
      setError(err.message || "Attachment could not be prepared.");
    }
  };

  return (
    <div className="rs-inline-form rs-clarification-form" onClick={(event) => event.stopPropagation()}>
      <div className="rs-form-mini-header">
        <span className="rs-eyebrow">Client clarification</span>
        <strong>Send email request</strong>
      </div>
      <label>
        Email
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="client@example.com" />
      </label>
      <label>
        Subject
        <input value={subject} onChange={(event) => setSubject(event.target.value)} />
      </label>
      <label className="rs-finance-wide-field">
        Question / note
        <textarea value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask the client what is missing or unclear." />
      </label>
      <label className="rs-finance-wide-field">
        Attachment
        <input type="file" onChange={(event) => setFile(event.target.files?.[0] || null)} />
      </label>
      {error && <p className="rs-form-error rs-finance-wide-field">{error}</p>}
      <div className="rs-record-actions rs-finance-wide-field">
        <button
          className="rs-action-button rs-small"
          disabled={!canSubmit || busyAction === busyKey}
          onClick={submit}
          type="button"
        >
          {busyAction === busyKey ? "Sending..." : "Send clarification"}
        </button>
        <button className="rs-action-button rs-small" onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
    </div>
  );
}

function ContractReadinessPanel({ contract, busyAction, onSave }) {
  const [feeModel, setFeeModel] = useState(contract.fee_model || "contingency");
  const [feePercentage, setFeePercentage] = useState(String(contract.fee_percentage ?? 12));
  const [currency, setCurrency] = useState(contract.currency || "AED");
  const [replacementDays, setReplacementDays] = useState(String(contract.replacement_days ?? 90));
  const [paymentTermsDays, setPaymentTermsDays] = useState(String(contract.payment_terms_days ?? 30));
  const [status, setStatus] = useState(contractLifecycleStatus(contract.status));
  const [rateCardSource, setRateCardSource] = useState(contract.rate_card?.source || "client_portal_intake");
  const [rateCardReady, setRateCardReady] = useState(Boolean(contract.rate_card && Object.keys(contract.rate_card).length));
  const [approvalRequired, setApprovalRequired] = useState(contract.terms?.approval_required ?? true);
  const [invoiceTrigger, setInvoiceTrigger] = useState(contract.terms?.invoice_trigger || "placement_joined");
  const [billingContactReady, setBillingContactReady] = useState(contract.terms?.billing_contact_ready ?? true);
  const [slaReady, setSlaReady] = useState(Boolean(contract.terms?.sla || contract.terms?.sla_ready));
  const [commercialReadinessSaved, setCommercialReadinessSaved] = useState(Boolean(contract.terms?.commercially_ready));
  const [error, setError] = useState("");
  const busyKey = actionKey("contract", contract.id, "update");

  useEffect(() => {
    setFeeModel(contract.fee_model || "contingency");
    setFeePercentage(String(contract.fee_percentage ?? 12));
    setCurrency(contract.currency || "AED");
    setReplacementDays(String(contract.replacement_days ?? 90));
    setPaymentTermsDays(String(contract.payment_terms_days ?? 30));
    setStatus(contractLifecycleStatus(contract.status));
    setRateCardSource(contract.rate_card?.source || "client_portal_intake");
    setRateCardReady(Boolean(contract.rate_card && Object.keys(contract.rate_card).length));
    setApprovalRequired(contract.terms?.approval_required ?? true);
    setInvoiceTrigger(contract.terms?.invoice_trigger || "placement_joined");
    setBillingContactReady(contract.terms?.billing_contact_ready ?? true);
    setSlaReady(Boolean(contract.terms?.sla || contract.terms?.sla_ready));
    setCommercialReadinessSaved(Boolean(contract.terms?.commercially_ready));
    setError("");
  }, [contract.id]);

  const save = async () => {
    setError("");
    if (!rateCardReady) {
      setError("Mark the rate card as ready before saving commercial readiness.");
      return;
    }
    const result = await onSave(contract, {
      fee_model: feeModel,
      fee_percentage: Number(feePercentage || 0),
      currency: currency.trim().toUpperCase(),
      replacement_days: Number(replacementDays || 0),
      payment_terms_days: Number(paymentTermsDays || 0),
      ...(status ? { status } : {}),
      rate_card: {
        ...(contract.rate_card || {}),
        source: rateCardSource || "client_portal_intake",
        standard_fee: Number(feePercentage || 0),
        currency: currency.trim().toUpperCase(),
        ready: true
      },
      terms: {
        ...(contract.terms || {}),
        approval_required: Boolean(approvalRequired),
        invoice_trigger: invoiceTrigger || "placement_joined",
        billing_contact_ready: Boolean(billingContactReady),
        sla_ready: Boolean(slaReady),
        sla: slaReady ? (contract.terms?.sla || "Standard recruitment SLA") : "",
        commercially_ready: true
      }
    });
    if (result) {
      setCommercialReadinessSaved(true);
    }
  };

  return (
    <div className="rs-selected-record-panel rs-contract-editor-panel" aria-live="polite">
      <div>
        <span className="rs-eyebrow">Selected Contract</span>
        <h3>{contract.contract_code}</h3>
        <p>{contract.client_name || "Client"} - fill these fields, then return to the client card and click Commercial ready.</p>
      </div>
      <div className="rs-inline-form rs-contract-editor-form">
        <label>
          Fee model
          <select value={feeModel} onChange={(event) => setFeeModel(event.target.value)}>
            <option value="contingency">Contingency</option>
            <option value="retained">Retained</option>
            <option value="rpo">RPO</option>
            <option value="fixed_fee">Fixed fee</option>
          </select>
        </label>
        <label>
          Fee %
          <input type="number" min="0" max="100" value={feePercentage} onChange={(event) => setFeePercentage(event.target.value)} />
        </label>
        <label>
          Currency
          <input maxLength={3} value={currency} onChange={(event) => setCurrency(event.target.value)} />
        </label>
        <label>
          Payment terms days
          <input type="number" min="0" max="180" value={paymentTermsDays} onChange={(event) => setPaymentTermsDays(event.target.value)} />
        </label>
        <label>
          Replacement days
          <input type="number" min="0" max="365" value={replacementDays} onChange={(event) => setReplacementDays(event.target.value)} />
        </label>
        <label>
          Status
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            {!status && <option value="">Client review: {contract.status}</option>}
            <option>Draft</option>
            <option>Active</option>
            <option>Paused</option>
            <option>Expired</option>
          </select>
        </label>
        <fieldset className="rs-contract-readiness-group">
          <legend>Rate card</legend>
          <label>
            Source
            <input value={rateCardSource} onChange={(event) => setRateCardSource(event.target.value)} />
          </label>
          <label className="rs-toggle-field">
            <input type="checkbox" checked={rateCardReady} onChange={(event) => setRateCardReady(event.target.checked)} />
            Rate card ready
          </label>
        </fieldset>
        <fieldset className="rs-contract-readiness-group">
          <legend>Commercial terms</legend>
          <label>
            Invoice trigger
            <select value={invoiceTrigger} onChange={(event) => setInvoiceTrigger(event.target.value)}>
              <option value="placement_joined">Placement joined</option>
              <option value="offer_accepted">Offer accepted</option>
              <option value="invoice_approved">Invoice approved</option>
            </select>
          </label>
          <label className="rs-toggle-field">
            <input type="checkbox" checked={approvalRequired} onChange={(event) => setApprovalRequired(event.target.checked)} />
            Approval required
          </label>
          <label className="rs-toggle-field">
            <input type="checkbox" checked={billingContactReady} onChange={(event) => setBillingContactReady(event.target.checked)} />
            Billing contact ready
          </label>
          <label className="rs-toggle-field">
            <input type="checkbox" checked={slaReady} onChange={(event) => setSlaReady(event.target.checked)} />
            SLA / fee model ready
          </label>
        </fieldset>
        {error && <p className="rs-form-error rs-finance-wide-field">{error}</p>}
        <button
          aria-pressed={commercialReadinessSaved}
          className={`rs-action-button rs-small rs-finance-wide-field${commercialReadinessSaved ? " rs-commercially-ready-action" : ""}`}
          disabled={busyAction === busyKey}
          onClick={save}
          type="button"
        >
          {busyAction === busyKey ? "Saving..." : commercialReadinessSaved ? "Commercially ready" : "Save commercial readiness"}
        </button>
      </div>
    </div>
  );
}

function ClientRegistrationApprovalsSections({ registrations = [], busyAction, leavingActionKey = "", onClientAction, onNavigate }) {
  const [openClientId, setOpenClientId] = useState(null);

  return (
    <>
      <InfoPanel
        eyebrow="Client access gate"
        title="Client registration approvals"
        action={<StatusPill value={`${registrations.length} waiting`} />}
      >
        <p>New clients from the public portal wait here first. Approval activates the client account only; no client requisition is created until the client logs in and submits a requirement.</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <FoundationColumn
          title="Waiting registrations"
          eyebrow="DM approval queue"
          records={registrations}
          emptyText="No client registrations are waiting for approval."
          searchable
          searchPlaceholder="Search company, contact, email, region..."
          searchFields={(client) => [
            client.name,
            client.client_code,
            client.industry,
            client.region,
            client.client_type,
            client.primary_contact?.name,
            client.primary_contact?.email,
            client.status
          ]}
        >
          {(client) => {
            const isOpen = openClientId === client.id;
            const metadata = client.metadata || client.metadata_json || {};
            return (
            <article
              aria-expanded={isOpen}
              className={`rs-foundation-record rs-action-record rs-selectable-record${isOpen ? " selected" : ""}${recordIsLeaving(leavingActionKey, "client", client.id) ? " rs-queue-card-leaving" : ""}`}
              key={client.id}
              onClick={() => setOpenClientId((current) => current === client.id ? null : client.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setOpenClientId((current) => current === client.id ? null : client.id);
                }
              }}
              role="button"
              tabIndex={0}
              title={`Review ${client.name} registration`}
            >
              <strong>{client.name}</strong>
              <span>{client.client_code} - {client.industry || "Industry not set"} - {client.region || "Region not set"}</span>
              <div className="rs-chip-row">
                <span className="rs-chip">{client.client_type || "Corporate Client"}</span>
                <span className="rs-chip">{client.primary_contact?.name || "Contact not set"}</span>
                <span className="rs-chip">{client.primary_contact?.email || "Email not set"}</span>
              </div>
              <StatusPill value={client.status || "Pending Approval"} />
              {isOpen && (
                <div className="rs-assignment-card-detail" aria-live="polite">
                  <p className="rs-assignment-overview">
                    {client.name} submitted a new client registration from the portal. Review the company, contact, region, and source details before approving the account into the active client workflow.
                  </p>
                  <div className="rs-assignment-detail-grid">
                    <span><strong>Company</strong>{client.name || "Not provided"}</span>
                    <span><strong>Client code</strong>{client.client_code || "Not assigned"}</span>
                    <span><strong>Client type</strong>{client.client_type || "Corporate Client"}</span>
                    <span><strong>Industry</strong>{client.industry || "Not provided"}</span>
                    <span><strong>Region</strong>{client.region || "Not provided"}</span>
                    <span><strong>Contact</strong>{client.primary_contact?.name || client.primary_contact_name || "Not provided"}</span>
                    <span><strong>Email</strong>{client.primary_contact?.email || client.primary_contact_email || "Not provided"}</span>
                    <span><strong>Phone</strong>{client.primary_contact?.phone || client.primary_contact_phone || "Not provided"}</span>
                    <span><strong>Status</strong>{client.status || "Pending Approval"}</span>
                    <span><strong>Submitted</strong>{formatDateTime(client.created_at)}</span>
                    <span><strong>Portal source</strong>{metadata.source || metadata.registration_source || "Client portal"}</span>
                    <span><strong>Approval gate</strong>{metadata.portal_access_status || metadata.onboarding_status || "Waiting for DM approval"}</span>
                  </div>
                  {client.notes && <p className="rs-record-note">{client.notes}</p>}
                </div>
              )}
              <div className="rs-record-actions" onClick={(event) => event.stopPropagation()}>
                <button data-action-tone="approve"
                  className="rs-action-button rs-small rs-primary-action"
                  disabled={busyAction === actionKey("client", client.id, "approve")}
                  onClick={() => onClientAction(client, "approve", {
                    reason: "DM approved the public client registration.",
                    metadata: {
                      source: "client_registration_approvals",
                      approved_from_queue: "client_registration_approvals"
                    }
                  })}
                  type="button"
                >
                  Approve registration
                </button>
                <button data-action-tone="reject"
                  className="rs-action-button rs-small rs-danger"
                  disabled={busyAction === actionKey("client", client.id, "reject")}
                  onClick={() => onClientAction(client, "reject", {
                    reason: "DM rejected the public client registration.",
                    metadata: {
                      source: "client_registration_approvals",
                      rejected_from_queue: "client_registration_approvals"
                    }
                  })}
                  type="button"
                >
                  Reject
                </button>
              </div>
            </article>
          );
          }}
        </FoundationColumn>
      </section>
    </>
  );
}

function ClientAccountsSections({ payload, clients, contracts, assignmentOptions = [], onClientAction, onContractUpdate, onContractSend, busyAction, onNavigate, role, queueFilter = "", leavingActionKey = "" }) {
  const isDivisionalManager = role === "Divisional Manager";
  const isSalesRole = role === "Sales - Business Development Manager";
  const isRecruiter = role === "Recruiter";
  const canAssignSales = role === "Admin" || isDivisionalManager;
  const visibleClients = queueFilter === "active-clients"
    ? clients.filter((client) => String(client.status || "").toLowerCase() === "active")
    : clients;
  const [selectedContractId, setSelectedContractId] = useState(null);
  const [displayContracts, setDisplayContracts] = useState(contracts);
  const salesUsers = (assignmentOptions || []).filter((user) => user.roles?.includes("Sales - Business Development Manager"));
  const recruiterUsers = (assignmentOptions || []).filter((user) => user.roles?.includes("Recruiter"));
  const [assignmentRoleByClient, setAssignmentRoleByClient] = useState({});
  const [assignmentUserByClient, setAssignmentUserByClient] = useState({});
  const selectedContract = selectedContractId
    ? displayContracts.find((contract) => contract.id === selectedContractId) || null
    : null;
  const selectContract = (contract) => setSelectedContractId((current) => current === contract.id ? null : contract.id);
  const selectedAssignmentRoleFor = (client) => assignmentRoleByClient[client.id] || "";
  const assignmentUsersFor = (client) => {
    const assignmentRole = selectedAssignmentRoleFor(client);
    if (assignmentRole === "Sales") return salesUsers;
    if (assignmentRole === "Recruiter") return recruiterUsers;
    return [];
  };
  const selectedAssignmentUserFor = (client) => {
    const users = assignmentUsersFor(client);
    const explicitId = assignmentUserByClient[client.id] || "";
    return users.find((user) => String(user.id) === String(explicitId)) || null;
  };
  const approveToSales = (client) => {
    const assignmentRole = selectedAssignmentRoleFor(client);
    const selectedUser = selectedAssignmentUserFor(client);
    const owner = assignmentRole === "Sales" ? selectedUser : null;
    const recruiterOwner = assignmentRole === "Recruiter" ? selectedUser : null;
    const selectedLabel = selectedUser?.full_name || `selected ${assignmentRole || "owner"}`;
    onClientAction(client, "approve", {
      reason: `Client approved and assigned to ${selectedLabel} for ${assignmentRole || "client"} ownership.`,
      notes: assignmentRole === "Recruiter"
        ? "DM/Admin approval routed the active client and stamped the selected recruiter for downstream requirement delivery."
        : "DM/Admin approval routed the active client into the selected Sales service-client queue.",
      metadata: {
        source: "client_services_ui",
        module: "client_accounts",
        handoff: assignmentRole === "Recruiter" ? "approve_to_recruiter" : "approve_to_sales",
        assignment_role: assignmentRole,
        ...(owner ? {
          account_owner: owner.full_name,
          account_owner_name: owner.full_name,
          account_owner_email: owner.email,
          account_owner_user_id: owner.id,
          sales_owner_name: owner.full_name,
          sales_owner_email: owner.email,
          sales_owner_user_id: owner.id
        } : {}),
        ...(recruiterOwner ? {
          assigned_recruiter_name: recruiterOwner.full_name,
          assigned_recruiter_email: recruiterOwner.email,
          assigned_recruiter_user_id: recruiterOwner.id,
          preferred_recruiter_name: recruiterOwner.full_name,
          preferred_recruiter_email: recruiterOwner.email,
          preferred_recruiter_user_id: recruiterOwner.id
        } : {}),
        assigned_to_sales_at: new Date().toISOString()
      }
    });
  };
  useEffect(() => {
    setDisplayContracts(contracts);
  }, [contracts]);
  const saveContract = (contract, payload) => {
    const action = onContractUpdate(contract, payload);
    if (action?.then) {
      action.then((result) => {
        const updatedContract = result?.contract;
        if (updatedContract) {
          setDisplayContracts((current) => current.map((item) => (
            item.id === updatedContract.id ? updatedContract : item
          )));
        }
      });
    }
    return action;
  };
  const handleClientKeyDown = (event, client) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onNavigate?.(`/app/client-accounts/${client.id}`);
    }
  };

  return (
    <>
      <InfoPanel eyebrow="How it works" title="Client account operating model">
        <p>Client accounts represent external companies that ACME Global Hub recruits for. Each account stores the service region, ownership, onboarding status, and relationship metadata. Contracts sit underneath client accounts and define the fee model, replacement terms, payment window, SLA expectation, and billing rules used later by placement finance.</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <div className="rs-card-header">
          <div>
            <span className="rs-eyebrow">Gate 2 foundation</span>
            <h2>Client service records</h2>
          </div>
          <StatusPill value={payload.foundation ? "Audited" : "Installed"} />
        </div>
        <p>{payload.foundation?.bridge_policy || "Service records are isolated from internal recruitment records and bridge only through approved APIs."}</p>
        <div className="rs-foundation-grid rs-two-column">
          <FoundationColumn
            title="Service clients"
            eyebrow="Client portal"
            records={visibleClients}
            emptyText={queueFilter === "active-clients" ? "No active service clients are in this queue." : "No service clients have been created in this tenant yet."}
            searchable
            searchPlaceholder="Search client, owner, tier, region..."
            searchFields={(client) => [
              client.name,
              client.client_code,
              client.industry,
              client.region,
              client.client_type,
              client.account_owner,
              client.client_tier,
              client.status
            ]}
          >
            {(client) => (
              <article
                aria-label={`Select ${client.name} account profile`}
                className={`rs-foundation-record rs-action-record rs-selectable-record${recordIsLeaving(leavingActionKey, "client", client.id) ? " rs-queue-card-leaving" : ""}`}
                key={client.id}
                onClick={() => onNavigate?.(`/app/client-accounts/${client.id}`)}
                onKeyDown={(event) => handleClientKeyDown(event, client)}
                role="button"
                tabIndex={0}
                title={`Select ${client.name} account profile`}
              >
                {(() => {
                  const isAffiliate = client.client_type === "Affiliate Company";
                  const isSuspended = String(client.status || "").toLowerCase() === "paused";
                  const clientMetadata = client.metadata || {};
                  const hasSalesOwner = Boolean(client.account_owner || client.sales_owner_name || clientMetadata.account_owner || clientMetadata.sales_owner_name || clientMetadata.account_owner_email || clientMetadata.sales_owner_email);
                  const hasRecruiterOwner = Boolean(client.assigned_recruiter_name || client.preferred_recruiter_name || clientMetadata.assigned_recruiter_name || clientMetadata.preferred_recruiter_name || clientMetadata.assigned_recruiter_email || clientMetadata.preferred_recruiter_email);
                  const readyAction = isAffiliate ? "internal-policy-ready" : "commercial-ready";
                  const readyLabel = isAffiliate
                    ? isDivisionalManager ? "DM mark policy ready" : "Mark policy ready"
                    : isDivisionalManager ? "DM commercial ready" : "Commercial ready";
                  return (
                    <>
                <strong>{client.name}</strong>
                <span>{client.client_code} - {client.industry || "Industry not set"} - {client.region || "Region not set"}</span>
                <div className="rs-chip-row rs-client-profile-chips">
                  <span className="rs-chip rs-client-chip-type">{client.client_type || "Corporate Client"}</span>
                  <span className={`rs-chip rs-client-chip-sales${hasSalesOwner ? "" : " is-unassigned"}`}>{client.account_owner || "Owner not assigned"}</span>
                  <span className={`rs-chip rs-client-chip-recruiter${hasRecruiterOwner ? "" : " is-unassigned"}`}>{client.assigned_recruiter_name || "Recruiter not assigned"}</span>
                  <span className="rs-chip rs-client-chip-tier">{client.client_tier || "Standard tier"}</span>
                  <span className="rs-chip rs-client-chip-branch">{isAffiliate ? "Affiliate branch" : "Corporate branch"}</span>
                </div>
                <StatusPill value={client.status} />
                {canAssignSales && (
                  <div
                    className="rs-record-actions"
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <select
                      aria-label={`Choose assignment type for ${client.name}`}
                      className="rs-inline-select"
                      disabled={isSuspended}
                      onChange={(event) => {
                        const nextRole = event.target.value;
                        setAssignmentRoleByClient((current) => ({ ...current, [client.id]: nextRole }));
                        setAssignmentUserByClient((current) => ({ ...current, [client.id]: "" }));
                      }}
                      value={selectedAssignmentRoleFor(client)}
                    >
                      <option value="">Choose Sales or Recruiter</option>
                      <option value="Sales">Sales</option>
                      <option value="Recruiter">Recruiter</option>
                    </select>
                    <select
                      aria-label={`Choose ${selectedAssignmentRoleFor(client) || "assignee"} for ${client.name}`}
                      className="rs-inline-select"
                      disabled={isSuspended || !selectedAssignmentRoleFor(client) || !assignmentUsersFor(client).length}
                      onChange={(event) => setAssignmentUserByClient((current) => ({ ...current, [client.id]: event.target.value }))}
                      value={String(selectedAssignmentUserFor(client)?.id || "")}
                    >
                      <option value="">
                        {selectedAssignmentRoleFor(client)
                          ? `Choose ${selectedAssignmentRoleFor(client)} person`
                          : "Choose role first"}
                      </option>
                      {assignmentUsersFor(client).map((user) => (
                        <option key={user.id} value={user.id}>{user.full_name}</option>
                      ))}
                    </select>
                    <button
                      className="rs-action-button rs-small rs-primary-action"
                      disabled={isSuspended || !selectedAssignmentRoleFor(client) || !selectedAssignmentUserFor(client) || busyAction === actionKey("client", client.id, "approve")}
                      data-action-tone={hasSalesOwner || hasRecruiterOwner ? "navigate" : "approve"}
                      onClick={() => approveToSales(client)}
                      title={isSuspended ? "Reinstate this client account before assigning Sales or Recruiter ownership." : undefined}
                      type="button"
                    >
                      {hasSalesOwner || hasRecruiterOwner ? "Update assignment" : "Approve and assign"}
                    </button>
                  </div>
                )}
                <div className="rs-record-actions">
                  {(() => {
                    const verification = client.metadata?.verification || {};
                    const verifiedAt = Date.parse(verification.verified_at || "") || 0;
                    const reinstatedAt = Date.parse(client.metadata?.reinstated_at || "") || 0;
                    const setupVerified = !isSuspended
                      && String(verification.status || "").toLowerCase() === "verified"
                      && (!reinstatedAt || verifiedAt > reinstatedAt);
                    return (
                  <button
                    className={`rs-action-button rs-small rs-readiness-action${setupVerified ? " is-verified" : ""}`}
                    disabled={isSuspended || setupVerified || busyAction === actionKey("client", client.id, "verify")}
                    onClick={(event) => {
                      event.stopPropagation();
                      onClientAction(client, "verify");
                    }}
                    type="button"
                  >
                    {setupVerified ? "Setup verified" : "Check setup readiness"}
                  </button>
                    );
                  })()}
                  {!isSalesRole && (
                    <>
                      <button
                        className="rs-action-button rs-small"
                        disabled={busyAction === actionKey("client", client.id, readyAction)}
                        onClick={(event) => {
                          event.stopPropagation();
                          onClientAction(client, readyAction);
                        }}
                        type="button"
                      >
                        {readyLabel}
                      </button>
                    </>
                  )}
                  {isDivisionalManager && (
                    isSuspended ? (
                      <button
                        className="rs-action-button rs-small rs-readiness-action is-verified"
                        disabled={busyAction === actionKey("client", client.id, "reinstate")}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          onClientAction(client, "reinstate", {
                            reason: "Divisional Manager reinstated the suspended client account.",
                            metadata: {
                              source: "client_services_ui",
                              module: "client_accounts",
                              reinstated_from_status: client.status || "Paused"
                            }
                          });
                        }}
                        type="button"
                      >
                        {busyAction === actionKey("client", client.id, "reinstate") ? "Reinstating..." : "DM reinstate account"}
                      </button>
                    ) : (
                      <button
                        className="rs-action-button rs-small rs-danger"
                        disabled={busyAction === actionKey("client", client.id, "suspend")}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          onClientAction(client, "suspend");
                        }}
                        type="button"
                      >
                        DM suspend account
                      </button>
                    )
                  )}
                </div>
                    </>
                  );
                })()}
              </article>
            )}
          </FoundationColumn>
          <FoundationColumn
            title="Commercial contracts"
            eyebrow="Commercial"
            records={displayContracts}
            emptyText="No client commercial contracts are active for this tenant yet."
            searchable
            searchPlaceholder="Search contract, client, status..."
            searchFields={(contract) => [
              contract.contract_code,
              contract.client_name,
              contract.fee_model,
              contract.fee_percentage,
              contract.currency,
              contract.payment_terms_days,
              contract.replacement_days,
              contract.status
            ]}
          >
            {(contract) => (
              <Fragment key={contract.id}>
                <article
                  aria-controls={`contract-editor-${contract.id}`}
                  aria-expanded={selectedContract?.id === contract.id}
                  aria-label={`Open ${contract.contract_code} commercial readiness details`}
                  aria-pressed={selectedContract?.id === contract.id}
                  className={`rs-foundation-record rs-action-record rs-selectable-record${selectedContract?.id === contract.id ? " selected" : ""}`}
                  onClick={() => selectContract(contract)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      selectContract(contract);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  title={`Open ${contract.contract_code} commercial readiness details`}
                >
                  <strong>{contract.contract_code}</strong>
                  <span>{contract.client_name || "Client"} - {contract.fee_model || "Fee model"} - {contract.fee_percentage || 0}% fee</span>
                  <div className="rs-chip-row">
                    <span className="rs-chip">{contract.payment_terms_days ? `${contract.payment_terms_days} day payment terms` : "Payment terms not set"}</span>
                    <span className="rs-chip">{contract.replacement_days || 0} replacement days</span>
                    {contract.terms?.client_acceptance?.status && <span className="rs-chip">Client: {contract.terms.client_acceptance.status}</span>}
                  </div>
                  <StatusPill value={contract.status} />
                  <div
                    className="rs-record-actions"
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <button
                      className={`rs-action-button rs-small${contract.status === "Sent to Client" ? " rs-sent-to-client-action" : " rs-primary-action"}`}
                      disabled={busyAction === actionKey("contract", contract.id, "send-to-client") || ["Sent to Client", "Client Accepted"].includes(contract.status)}
                      onClick={() => onContractSend?.(contract)}
                      type="button"
                    >
                      <Send size={15} />
                      {contract.status === "Sent to Client" ? "Sent to client" : contract.status === "Client Accepted" ? "Client accepted" : "Send to client for review"}
                    </button>
                  </div>
                </article>
                {selectedContract?.id === contract.id && (
                  <div id={`contract-editor-${contract.id}`} className="rs-inline-contract-editor">
                    <ContractReadinessPanel
                      busyAction={busyAction}
                      contract={contract}
                      onSave={saveContract}
                    />
                  </div>
                )}
              </Fragment>
            )}
          </FoundationColumn>
        </div>
      </section>
    </>
  );
}

function RequirementAssignmentControl({ requirement, assignmentOptions, busyAction, onAssignRequirement, onLinkRequirement, requisitions = [], role }) {
  const isSalesRole = role === "Sales - Business Development Manager";
  const isDivisionalManager = role === "Divisional Manager";
  const eligibleOwners = (assignmentOptions || []).filter((user) =>
    user.roles?.includes("Recruiter")
    || (isDivisionalManager && user.roles?.includes("Sales - Business Development Manager"))
  );
  const currentSalesUser = (assignmentOptions || []).find((user) =>
    user.is_current_actor && user.roles?.includes("Sales - Business Development Manager")
  );
  const availableRequisitions = (requisitions || []).filter((item) => !["Closed", "Cancelled", "Archived"].includes(item.status));
  const requirementRequisitionCode = String(requirement.requisition_code || requirement.req_code || "").trim().toLowerCase();
  const matchedRequisition = requirement.requisition_id
    ? availableRequisitions.find((item) => Number(item.id) === Number(requirement.requisition_id))
    : availableRequisitions.find((item) => {
        const code = String(item.req_code || item.requisition_code || "").trim().toLowerCase();
        return code && requirementRequisitionCode && code === requirementRequisitionCode;
      });
  const defaultOwner = eligibleOwners[0]?.id || "";
  const [primaryRecruiterId, setPrimaryRecruiterId] = useState(defaultOwner);
  const [priority, setPriority] = useState(requirement.priority || "Medium");
  const [targetClosureDate, setTargetClosureDate] = useState(addDays(14));
  const [requisitionId, setRequisitionId] = useState(requirement.requisition_id || matchedRequisition?.id || "");
  const busyKey = actionKey("assign", requirement.id);
  const linkBusyKey = actionKey("link-requisition", requirement.id);
  const selectedRecruiterId = primaryRecruiterId || defaultOwner;
  const selectedOwner = eligibleOwners.find((user) => Number(user.id) === Number(selectedRecruiterId));
  const selectedOwnerType = selectedOwner?.roles?.includes("Sales - Business Development Manager") ? "sales" : "recruiter";
  const effectiveRequisitionId = requirement.requisition_id || requisitionId || matchedRequisition?.id || "";
  const selectedRequisitionId = requisitionId || matchedRequisition?.id || "";
  const canAssign = Boolean(selectedRecruiterId);
  const showOptionalManualLink = !requirement.requisition_id;
  const assignPayload = (ownerId, assignmentMode = "recruiter") => ({
    primary_recruiter_id: Number(ownerId),
    priority,
    target_closure_date: targetClosureDate,
    requisition_id: effectiveRequisitionId ? Number(effectiveRequisitionId) : null,
    reason: assignmentMode === "sales_self"
      ? "Sales accepted ownership and moved the requirement into active service assignments."
      : assignmentMode === "sales_owner"
        ? "Divisional Manager assigned service delivery ownership to Sales."
      : "Assigned to a recruiter from the Client Services delivery queue.",
    recommendation: {
      source: "client_services_ui",
      module: "service_assignments",
      destination: assignmentMode === "sales_self" ? "active_service_assignments" : "recruiter_workspace",
      assignment_mode: assignmentMode,
      owner_type: assignmentMode === "sales_self" || assignmentMode === "sales_owner" ? "sales" : "recruiter"
    }
  });

  return (
    <div className="rs-inline-form" aria-label={`Assign ${requirement.requirement_code}`}>
      {showOptionalManualLink && (
        <div className="rs-link-requisition-form">
          <label>
            Internal requisition (optional)
            <select value={selectedRequisitionId} onChange={(event) => setRequisitionId(event.target.value)}>
              <option value="">Auto-create matching requisition</option>
              {availableRequisitions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.req_code || item.requisition_code || `REQ-${item.id}`} - {item.role_title || item.title || item.department || "Open role"} - {item.location || item.city || "Location not set"}
                </option>
              ))}
            </select>
          </label>
          <button
            className="rs-action-button rs-small"
            disabled={!selectedRequisitionId || busyAction === linkBusyKey}
            onClick={() => onLinkRequirement(requirement, selectedRequisitionId)}
            type="button"
          >
            {busyAction === linkBusyKey ? "Linking..." : "Link selected requisition"}
          </button>
          <p className="rs-record-note">Optional: choose an existing requisition to link it. Leave this unchanged to create and link a matching internal requisition automatically.</p>
        </div>
      )}
      {!requirement.requisition_id && (
        <p className="rs-record-note">
          The matching internal requisition is created and linked automatically when this assignment is saved.
        </p>
      )}
      <label>
        {isDivisionalManager ? "Assign to Sales or Recruiter" : "Recruiter"}
        <select value={selectedRecruiterId} onChange={(event) => setPrimaryRecruiterId(event.target.value)}>
          <option value="">{isDivisionalManager ? "Choose Sales or Recruiter" : "Choose recruiter"}</option>
          {eligibleOwners.map((user) => (
            <option key={user.id} value={user.id}>
              {user.full_name} - {user.roles?.includes("Sales - Business Development Manager") ? "Sales" : "Recruiter"} ({user.active_service_assignments} active)
            </option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select value={priority} onChange={(event) => setPriority(event.target.value)}>
          <option>Low</option>
          <option>Medium</option>
          <option>High</option>
          <option>Critical</option>
        </select>
      </label>
      <label>
        Target date
        <input type="date" value={targetClosureDate} onChange={(event) => setTargetClosureDate(event.target.value)} />
      </label>
      <div className="rs-record-actions rs-assignment-submit-actions">
        <button
          className="rs-action-button rs-small rs-assign-submit"
          disabled={!canAssign || busyAction === busyKey}
          onClick={() => onAssignRequirement(
            requirement,
            assignPayload(selectedRecruiterId, isDivisionalManager && selectedOwnerType === "sales" ? "sales_owner" : "recruiter"),
            "stay"
          )}
          type="button"
        >
          {busyAction === busyKey
            ? "Assigning..."
            : isDivisionalManager
              ? `Assign to ${selectedOwnerType === "sales" ? "Sales" : "Recruiter"}`
              : "Assign to recruiter"}
        </button>
        {isSalesRole && (
          <button
            className="rs-action-button rs-small rs-assign-submit"
            disabled={!effectiveRequisitionId || !currentSalesUser?.id || busyAction === busyKey}
            onClick={() => onAssignRequirement(requirement, assignPayload(currentSalesUser.id, "sales_self"), "assignment")}
            title={currentSalesUser?.id ? "Assign this work to yourself and open it in active service assignments." : "The signed-in Sales identity could not be resolved."}
            type="button"
          >
            {busyAction === busyKey ? "Moving..." : "Assign to myself & move to service assignments"}
          </button>
        )}
      </div>
    </div>
  );
}

function ClarificationRequestForm({ requirement, busyAction, onCancel, onSend }) {
  const [email, setEmail] = useState(requirement.risk_summary?.clarification_email?.to || "");
  const [note, setNote] = useState("Please clarify the requirement scope, must-have skills, budget guardrails, and target start date so delivery can proceed.");
  const [attachment, setAttachment] = useState(null);
  const [readingAttachment, setReadingAttachment] = useState(false);
  const busyKey = actionKey("requirement", requirement.id, "clarification");
  const canSend = email.trim() && note.trim() && !readingAttachment;
  const sendClarification = async () => {
    setReadingAttachment(true);
    try {
      onSend(requirement, "clarification", {
        email: email.trim(),
        note: note.trim(),
        attachment: await readFileAsBase64(attachment)
      });
    } finally {
      setReadingAttachment(false);
    }
  };

  return (
    <div
      className="rs-clarification-form"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <label>
        Send to
        <input
          type="email"
          placeholder="client.contact@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <label className="rs-clarification-note">
        Note
        <textarea value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      <label>
        Attachment
        <input
          type="file"
          onChange={(event) => setAttachment(event.target.files?.[0] || null)}
        />
      </label>
      {attachment && (
        <p className="rs-record-note">
          Attached: {attachment.name} ({Math.ceil(attachment.size / 1024)} KB)
        </p>
      )}
      <div className="rs-record-actions">
        <button
          className="rs-action-button rs-small"
          disabled={!canSend || busyAction === busyKey}
          onClick={sendClarification}
          type="button"
        >
          {busyAction === busyKey || readingAttachment ? "Sending..." : "Send clarification"}
        </button>
        <button className="rs-action-button rs-small" onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
    </div>
  );
}

function RequirementReviewForm({ requirement, busyAction, onCancel, onSubmit }) {
  const [decision, setDecision] = useState("Approve");
  const [reason, setReason] = useState("Commercial, sponsor, and delivery prerequisites are ready for recruiter assignment.");
  const [notes, setNotes] = useState("Sales review captured from the Client Services workspace.");
  const busyKey = actionKey("review", requirement.id, decision);
  const canSubmit = decision && reason.trim();

  useEffect(() => {
    if (decision === "Approve") {
      setReason("Commercial, sponsor, and delivery prerequisites are ready for recruiter assignment.");
    } else if (decision === "Reject") {
      setReason("Requirement is on hold until the client corrects scope, commercial terms, or operating prerequisites.");
    } else {
      setReason("Client clarification is required before ACME Global Hub commits recruiter delivery capacity.");
    }
  }, [decision]);

  return (
    <div
      className="rs-clarification-form rs-review-form"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="rs-review-form-heading">
        <span className="rs-eyebrow">Sales review</span>
        <strong>{requirement.requirement_code}</strong>
      </div>
      <label>
        Decision
        <select value={decision} onChange={(event) => setDecision(event.target.value)}>
          <option value="Approve">Approve for recruiter assignment</option>
          <option value="Clarification">Request client clarification</option>
          <option value="Reject">Put on hold / reject</option>
        </select>
      </label>
      <label className="rs-clarification-note">
        Reason
        <textarea value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <label className="rs-clarification-note">
        Internal review notes
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
      </label>
      <div className="rs-record-actions">
        <button
          className="rs-action-button rs-small rs-primary-action"
          disabled={!canSubmit || busyAction === busyKey}
          onClick={() => onSubmit(requirement, decision, { reason: reason.trim(), notes: notes.trim() })}
          type="button"
        >
          {busyAction === busyKey ? "Saving review..." : "Submit review"}
        </button>
        <button className="rs-action-button rs-small" onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
    </div>
  );
}

function RequirementSections({
  requirements,
  assignmentQueue,
  assignmentOptions,
  requisitions,
  onAssignRequirement,
  onLinkRequirement,
  onNavigate,
  onRequirementAction,
  onReviewRequirement,
  busyAction,
  role,
  queueFilter = "",
  leavingActionKey = ""
}) {
  const isDivisionalManager = role === "Divisional Manager";
  const isSalesRole = role === "Sales - Business Development Manager";
  const isRecruiter = role === "Recruiter";
  const [clarificationRequirementId, setClarificationRequirementId] = useState(null);
  const [reviewRequirementId, setReviewRequirementId] = useState(null);
  const [requirementStateFilter, setRequirementStateFilter] = useState("all");
  useEffect(() => {
    if (queueFilter === "open-requirements") setRequirementStateFilter("all");
    if (queueFilter === "waiting-assignment") setRequirementStateFilter("ready-assignment");
  }, [queueFilter]);
  const statusKey = (value) => String(value || "").toLowerCase();
  const requirementStateOptions = [
    { value: "all", label: "All demand states" },
    { value: "waiting-approval", label: "Waiting for approval" },
    { value: "submitted-review", label: "Submitted / in review" },
    { value: "clarification-hold", label: "Clarification / on hold" },
    { value: "assigned-sales", label: "Assigned to Sales" },
    { value: "ready-assignment", label: "Ready for recruiter assignment" },
    { value: "assigned-recruiter", label: "Assigned to recruiter" },
    { value: "delivery", label: "Delivery / client submission" },
    { value: "closed", label: "Closed / filled / cancelled" }
  ];
  const requirementStateFor = (requirement) => {
    const currentStatus = statusKey(requirement.status);
    if (requirement.sales_owner_name || requirement.sales_owner_email || requirement.sales_handoff_status) return "assigned-sales";
    if (["pending approval", "approval hold", "waiting approval", "waiting for approval"].includes(currentStatus)) return "waiting-approval";
    if (["submitted", "sales review", "dm review", "intake", "qualified", "draft"].includes(currentStatus)) return "submitted-review";
    if (["clarification required", "clarification response", "client rejection response", "on hold", "sent back"].includes(currentStatus)) return "clarification-hold";
    if (currentStatus === "approved for recruitment") return "ready-assignment";
    if (["recruiter assigned", "assigned", "active"].includes(currentStatus)) return "assigned-recruiter";
    if (["delivery", "client review", "decision received", "billing pending", "billing eligible", "billing initiated"].includes(currentStatus)) return "delivery";
    if (["closed", "filled", "fulfilled", "cancelled", "canceled"].includes(currentStatus)) return "closed";
    return "submitted-review";
  };
  const baseRequirements = queueFilter === "open-requirements"
    ? requirements.filter((requirement) => !["closed", "filled", "fulfilled", "cancelled", "canceled"].includes(statusKey(requirement.status)))
    : requirements;
  const filteredRequirements = requirementStateFilter === "all"
    ? baseRequirements
    : baseRequirements.filter((requirement) => requirementStateFor(requirement) === requirementStateFilter);

  return (
    <>
      <InfoPanel
        eyebrow="Client demand"
        title={isDivisionalManager ? "DM requisition review and RMM bridge" : "Requisition review and RMM bridge"}
        action={<button className="rs-action-button" type="button" onClick={() => onNavigate?.("requisitions")}>Open internal requisitions</button>}
      >
        <p>{isDivisionalManager
          ? "Client requirements capture external demand before ACME Global Hub commits delivery capacity. The Divisional Manager validates scope, priority, SLA pressure, duplicate demand, skills clarity, and commercial readiness before routing the work into recruiter assignment."
          : "Client requirements capture external demand before ACME Global Hub commits delivery capacity. Review scope, priority, SLA pressure, duplicate demand, skills clarity, and commercial readiness before routing the work into recruiter assignment."}</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <div className="rs-foundation-grid rs-submission-grid">
          <FoundationColumn
            action={(
              <label className="rs-compact-filter">
                <span>Demand state</span>
                <select
                  aria-label="Filter service requirements by demand state"
                  onChange={(event) => setRequirementStateFilter(event.target.value)}
                  value={requirementStateFilter}
                >
                  {requirementStateOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            )}
            title="Service requirements"
            eyebrow="Requirement intelligence"
            records={filteredRequirements}
            emptyText={baseRequirements.length ? "No requirements match this demand state." : queueFilter === "open-requirements" ? "No open client requirements are in this queue." : "No external client requirements have been captured yet."}
          >
            {(requirement) => {
              const currentStatus = statusKey(requirement.status);
              const canApprove = !isRecruiter && ["submitted", "sales review", "clarification required", "on hold"].includes(currentStatus);
              const isInAssignmentQueue = currentStatus === "approved for recruitment";
              const isDmApproved = ["approved for recruitment", "recruiter assigned", "assigned", "active", "delivery", "client review", "decision received", "filled", "billing pending", "billing eligible", "billing initiated", "closed", "fulfilled"].includes(currentStatus);
              const isSalesApproved = isDmApproved && Boolean(requirement.requisition_id || requirement.requisition_code);
              const isTerminalRequirement = ["recruiter assigned", "assigned", "active", "delivery", "client review", "decision received", "filled", "billing pending", "billing eligible", "billing initiated", "closed", "fulfilled", "cancelled", "canceled"].includes(currentStatus);
              const canAskClarification = !isRecruiter && !["recruiter assigned", "delivery", "filled", "billing pending", "closed", "fulfilled", "cancelled"].includes(currentStatus);
              const clientReply = requirement.risk_summary?.client_reply || null;
              return (
                <article
                  className={`rs-foundation-record rs-action-record rs-selectable-record${recordIsLeaving(leavingActionKey, "requirement", requirement.id) ? " rs-queue-card-leaving" : ""}`}
                  key={requirement.id}
                  onClick={() => onNavigate?.(`/app/client-requirements/${requirement.id}`)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onNavigate?.(`/app/client-requirements/${requirement.id}`);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  title={`Open ${requirement.title} requirement`}
                >
                  <strong>{requirement.title}</strong>
                  <span>{requirement.requirement_code} - {requirement.service_client_name || "Client"} - {requirement.location || "Location not set"}</span>
                  <div className="rs-chip-row">
                    <span className={`rs-chip rs-chip-priority rs-chip-priority-${statusKey(requirement.priority || "unset")}`}>{requirement.priority || "Priority not set"}</span>
                    <span className="rs-chip rs-chip-openings">{requirement.headcount || 0} opening{Number(requirement.headcount || 0) === 1 ? "" : "s"}</span>
                    {(requirement.sales_owner_name || requirement.sales_handoff_status) && (
                      <span className="rs-chip rs-chip-owner">{requirement.sales_handoff_status || `Assigned to Sales: ${requirement.sales_owner_name}`}</span>
                    )}
                    {requirement.requisition_code && <span className="rs-chip rs-chip-reference">{requirement.requisition_code}</span>}
                  </div>
                  <StatusPill value={requirement.status} />
                  {isInAssignmentQueue && (
                    <p className="rs-record-note">Ready for recruiter assignment. Use the Service Assignments workspace to choose the owner, priority, target date, and after-assignment action.</p>
                  )}
                  {isRecruiter && (
                    <p className="rs-record-note">Assigned recruiter view only. DM and Sales approvals happen before this work reaches recruiter delivery.</p>
                  )}
                  {clientReply?.reply && (
                    <div className="rs-client-reply-note">
                      <span className="rs-eyebrow">Client reply received</span>
                      <p>{clientReply.reply}</p>
                      <small>{clientReply.replied_by_email || "Client portal"} - {formatDateTime(clientReply.replied_at)}</small>
                    </div>
                  )}
                  {!isRecruiter && (
                  <div className="rs-record-actions">
                    <button
                      className="rs-action-button rs-small"
                      disabled={busyAction === actionKey("requirement", requirement.id, "analyze")}
                      onClick={(event) => {
                        event.stopPropagation();
                        onRequirementAction(requirement, "analyze");
                      }}
                      type="button"
                    >
                      Analyze demand
                    </button>
                    {!isSalesRole && (
                      <button
                        className="rs-action-button rs-small"
                        disabled={busyAction === actionKey("requirement", requirement.id, "submit")}
                        onClick={(event) => {
                          event.stopPropagation();
                          setReviewRequirementId((currentId) => currentId === requirement.id ? null : requirement.id);
                        }}
                        type="button"
                      >
                        {isDivisionalManager ? "DM review" : "Review"}
                      </button>
                    )}
                    {isSalesRole ? (
                      <button
                        data-action-tone="approve"
                        className={`rs-action-button rs-small${isSalesApproved ? " rs-approved-action" : ""}`}
                        disabled={isSalesApproved || !isInAssignmentQueue || busyAction === actionKey("requirement", requirement.id, "sales-approve")}
                        onClick={(event) => {
                          event.stopPropagation();
                          onRequirementAction(requirement, "sales-approve");
                        }}
                        title={isSalesApproved ? "Sales approval is complete." : isInAssignmentQueue ? "Record Sales approval for this DM-approved requisition." : "DM approval is required before Sales can approve this requisition."}
                        type="button"
                      >
                        {isSalesApproved ? "Approved" : isInAssignmentQueue ? "Sales approve requisition" : "Wait for DM approval"}
                      </button>
                    ) : (
                      <button
                        data-action-tone="approve"
                        className={`rs-action-button rs-small${isDmApproved ? " rs-approved-action" : ""}`}
                        disabled={isDmApproved || !canApprove || busyAction === actionKey("review", requirement.id, "Approve")}
                        onClick={(event) => {
                          event.stopPropagation();
                          onReviewRequirement(requirement, "Approve");
                        }}
                        type="button"
                      >
                        {isDmApproved ? "Approved" : isDivisionalManager ? "DM approve requisition" : "Approve requisition"}
                      </button>
                    )}
                    <button
                      className="rs-action-button rs-small"
                      data-action-tone="return"
                      disabled={!canAskClarification || busyAction === actionKey("requirement", requirement.id, "clarification")}
                      onClick={(event) => {
                        event.stopPropagation();
                        setClarificationRequirementId((currentId) => currentId === requirement.id ? null : requirement.id);
                      }}
                      type="button"
                    >
                      {isDivisionalManager ? "DM ask clarification" : isSalesRole ? "Sales ask clarification" : "Ask clarification"}
                    </button>
                    {!isSalesRole && (
                      <button
                        className="rs-action-button rs-small"
                        data-action-tone="return"
                        disabled={["on hold", "closed", "cancelled"].includes(currentStatus) || busyAction === actionKey("review", requirement.id, "Reject")}
                        onClick={(event) => {
                          event.stopPropagation();
                          onReviewRequirement(requirement, "Reject");
                        }}
                        type="button"
                      >
                        {isDivisionalManager ? "DM hold" : "Hold"}
                      </button>
                    )}
                  </div>
                  )}
                  {clarificationRequirementId === requirement.id && (
                    <ClarificationRequestForm
                      busyAction={busyAction}
                      onCancel={() => setClarificationRequirementId(null)}
                      onSend={(item, action, payload) => {
                        onRequirementAction(item, action, payload);
                        setClarificationRequirementId(null);
                      }}
                      requirement={requirement}
                    />
                  )}
                  {reviewRequirementId === requirement.id && (
                    <RequirementReviewForm
                      busyAction={busyAction}
                      onCancel={() => setReviewRequirementId(null)}
                      onSubmit={(item, decision, payload) => {
                        if (isSalesRole) {
                          if (decision === "Approve") {
                            onRequirementAction(item, "sales-approve", payload);
                          } else if (decision === "Clarification") {
                            onRequirementAction(item, "clarification", payload);
                          }
                        } else {
                          onReviewRequirement(item, decision, payload);
                        }
                        setReviewRequirementId(null);
                      }}
                      role={role}
                      requirement={requirement}
                    />
                  )}
                </article>
              );
            }}
          </FoundationColumn>
        </div>
      </section>
    </>
  );
}

function AssignmentSections({ assignmentQueue, assignments, assignmentOptions, onAssignRequirement, onLinkRequirement, onAssignmentWorkflowAction, onReturnAssignmentToQueue, requisitions, busyAction, onNavigate, role, queueFilter = "", leavingActionKey = "" }) {
  const isDivisionalManager = role === "Divisional Manager";
  const isSalesRole = role === "Sales - Business Development Manager";
  const canManageAssignmentQueue = role === "Admin" || isDivisionalManager || isSalesRole;
  const isRecruiter = role === "Recruiter";
  const showWaitingQueue = !queueFilter || queueFilter === "waiting-assignment";
  const showActiveAssignments = !queueFilter || queueFilter === "active-assignments";
  const currentSalesUser = isSalesRole
    ? (assignmentOptions || []).find((user) => user.is_current_actor && user.roles?.includes("Sales - Business Development Manager"))
    : null;
  // The backend returns both Sales-owned work and client-account oversight
  // records. Only the requirement-level assignee may operate the assignment.
  const roleVisibleAssignments = assignments;
  const salesOwnsAssignment = (assignment) =>
    !isSalesRole || Number(assignment.primary_recruiter_id) === Number(currentSalesUser?.id);
  const openAssignmentStatuses = new Set(["active", "accepted", "recruitment started", "clarification requested", "replacement required"]);
  const visibleAssignments = queueFilter === "active-assignments"
    ? roleVisibleAssignments.filter((assignment) => openAssignmentStatuses.has(String(assignment.status || "").toLowerCase()))
    : roleVisibleAssignments;
  const [selectedRequirement, setSelectedRequirement] = useState(assignmentQueue?.[0] || null);
  const [activeAssignment, setActiveAssignment] = useState(null);
  const [assignmentWorkMessage, setAssignmentWorkMessage] = useState("");

  useEffect(() => {
    if (!assignmentQueue?.length) {
      setSelectedRequirement(null);
      return;
    }

    setSelectedRequirement((current) => assignmentQueue.find((requirement) => requirement.id === current?.id) || assignmentQueue[0]);
  }, [assignmentQueue]);

  useEffect(() => {
    if (!activeAssignment) return;
    const latest = visibleAssignments?.find((assignment) => assignment.id === activeAssignment.id);
    if (latest) setActiveAssignment(latest);
  }, [visibleAssignments, activeAssignment?.id]);

  const handleAssignmentWorkspaceAction = (action, assignment, payload = {}) => {
    const safeAssignment = assignment || {};
    const title = safeAssignment.requirement_title || safeAssignment.requirement_code || "This assignment";
    const linkedCode = safeAssignment.requisition_code || safeAssignment.requirement_code || "the linked requirement";
    const cvCount = payload.candidates?.length || payload.count || 0;

    if (action === "push-cvs") {
      setAssignmentWorkMessage(`${title}: ${cvCount || "selected"} CV${cvCount === 1 ? "" : "s"} added to this assignment. Profiles remain tied to ${linkedCode}.`);
      return;
    }

    if (action === "schedule-interviews") {
      const selectedCandidates = Array.isArray(payload.candidates) ? payload.candidates : [];
      const candidateIds = [...new Set((selectedCandidates
        .map((candidate) => candidate?.candidate_id || candidate?.candidateId || candidate?.id)
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)))];
      const applicationIds = [...new Set((selectedCandidates
        .map((candidate) => candidate?.application_id || candidate?.applicationId)
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)))];

      if (!payload.interviewDate) {
        setAssignmentWorkMessage(`Set an interview date/time for ${title} before scheduling.`);
        return;
      }
      if (!candidateIds.length && !applicationIds.length) {
        setAssignmentWorkMessage(`Select at least one reviewed CV with valid IDs before scheduling interviews for ${title}.`);
        return;
      }
      onAssignmentWorkflowAction?.(safeAssignment, "schedule-interviews", {
        reason: "Recruiter scheduled interview slot(s) for reviewed profiles in assignment workspace.",
        notes: `Interview scheduled for ${cvCount || "selected"} profile${cvCount === 1 ? "" : "s"} tied to ${linkedCode} via ${payload.interviewMode || "default"} mode.`,
        interviewDate: payload.interviewDate,
        interviewMode: payload.interviewMode,
        metadata: {
          candidate_ids: candidateIds,
          application_ids: applicationIds,
          candidate_count: cvCount,
          source: "assignment_workspace",
          reviewed_candidates: selectedCandidates.map((candidate) => ({
            id: candidate.id,
            candidate_id: candidate.candidate_id || candidate.candidateId || null,
            application_id: candidate.application_id || candidate.applicationId || null,
            name: candidate.name || candidate.candidate_name || candidate.full_name || "",
            email: candidate.email || candidate.candidate_email || "",
            fit: Number(candidate.fit || candidate.fit_score || candidate.match_score || candidate.score || 0),
            location: candidate.location || "",
            company: candidate.company || candidate.current_company || candidate.source || "",
            notice: candidate.notice || candidate.notice_period || "",
            skills: Array.isArray(candidate.skills) ? candidate.skills : []
          }))
        }
      });
      setAssignmentWorkMessage(`${title}: interview scheduling request submitted. Profiles remain tied to ${linkedCode} while being added to the scheduled queue.`);
      return;
    }

    if (action === "remove-cvs") {
      setAssignmentWorkMessage(`${title}: ${cvCount || "selected"} CV${cvCount === 1 ? "" : "s"} removed from this assignment without deleting master candidate profiles.`);
      return;
    }

    if (action === "review-cvs") {
      setAssignmentWorkMessage(`${title}: ${cvCount || "selected"} CV review${cvCount === 1 ? "" : "s"} submitted. Reviewed profiles are now eligible for interview and approval routing.`);
      return;
    }

    if (action === "manager-approval") {
      const selectedCandidates = Array.isArray(payload.candidates) ? payload.candidates : [];
      const candidateIds = [...new Set((selectedCandidates
        .map((candidate) => candidate?.candidate_id || candidate?.candidateId || candidate?.id)
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)))];
      const applicationIds = [...new Set((selectedCandidates
        .map((candidate) => candidate?.application_id || candidate?.applicationId)
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)))];
      const candidateEmails = [...new Set(selectedCandidates
        .map((candidate) => String(candidate?.email || candidate?.candidate_email || "").trim().toLowerCase())
        .filter((value) => value && value.includes("@")))];

      if (!isSalesRole && !candidateIds.length && !applicationIds.length && !candidateEmails.length) {
        setAssignmentWorkMessage("Select at least one reviewed CV with a valid candidate/application before handing off to Sales.");
        return;
      }

      const routeLabel = isSalesRole ? "Client Submissions" : "Sales Handoff";
      const targetStatus = isSalesRole ? "Sales Approved" : "Sales Handoff Ready";
      setAssignmentWorkMessage(`${title}: moving ${cvCount || "selected"} reviewed profile${cvCount === 1 ? "" : "s"} to ${routeLabel}...`);
      const movePayload = {
        reason: isSalesRole
          ? "Sales moved reviewed profiles directly to Client Submissions."
          : "Recruiter completed CV review and moved the reviewed packet to Sales Handoff queue.",
        notes: isSalesRole
          ? `${cvCount || "Selected"} reviewed profile${cvCount === 1 ? "" : "s"} moved to Client Submissions.`
          : `${cvCount || "Selected"} reviewed profile${cvCount === 1 ? "" : "s"} prepared in Sales Handoff for recruiter forwarding to Sales.`,
        metadata: {
          candidate_count: cvCount,
          source: "assignment_workspace",
          handoff_actor_role: role,
          target_status: targetStatus,
          reviewed_candidates: selectedCandidates.map((candidate) => ({
            id: candidate.id,
            candidate_id: candidate.candidate_id || candidate.candidateId || null,
            application_id: candidate.application_id || candidate.applicationId || null,
            name: candidate.name || candidate.candidate_name || candidate.full_name || "",
            email: candidate.email || candidate.candidate_email || "",
            fit: Number(candidate.fit || candidate.fit_score || candidate.match_score || candidate.score || 0),
            location: candidate.location || "",
            company: candidate.company || candidate.current_company || candidate.source || "",
            notice: candidate.notice || candidate.notice_period || "",
            skills: Array.isArray(candidate.skills) ? candidate.skills : []
          })),
          candidate_ids: candidateIds,
          application_ids: applicationIds,
          candidate_emails: candidateEmails
        }
      };
      if (isSalesRole) {
        setDirectMoveBusy(true);
        moveRecruitmentServicesAssignmentToClientSubmissions(safeAssignment.id, movePayload)
          .then((result) => {
            const submissionCode = result?.last_action?.submission_code || result?.submission?.submission_code || "";
            setAssignmentWorkMessage(`${title}: Moved to Client Submissions${submissionCode ? ` as ${submissionCode}` : ""}.`);
            window.setTimeout(() => {
              onClose?.();
              onNavigate?.("client-submissions");
            }, 450);
          })
          .catch((error) => {
            setAssignmentWorkMessage(`${title}: could not move to Client Submissions. ${error.message || "Retry after refreshing."}`);
          })
          .finally(() => setDirectMoveBusy(false));
        return;
      }
      Promise.resolve(onAssignmentWorkflowAction?.(safeAssignment, "submit-to-sales", movePayload)).then((result) => {
        if (!result) {
          setAssignmentWorkMessage(`${title}: could not move to ${routeLabel}. Check the banner above for the reason, then retry.`);
          window.setTimeout(() => onNavigate?.("client-submissions"), 900);
          return;
        }
        const submissionCode = result?.last_action?.submission_code || result?.submission?.submission_code || "";
        setAssignmentWorkMessage(`${title}: Moved to Sales Handoff${submissionCode ? ` as ${submissionCode}` : ""}. Open Sales Handoff to submit it to Sales.`);
        window.setTimeout(() => {
          onClose?.();
          onNavigate?.("client-submissions");
        }, 650);
      });
      return;
    }

    if (action === "move-client-submissions" || action === "submit-client") {
      setAssignmentWorkMessage(`${title}: moved to Client Submissions for controlled client delivery. A manager/client-facing packet should be sent from the Client Submissions workflow.`);
    }
  };

  const handleAssignmentWorkspaceWorkflowAction = (assignment, action, payload = {}) => {
    const safeAssignment = assignment || {};
    const title = safeAssignment.requirement_title || safeAssignment.requirement_code || "This assignment";
    return Promise.resolve(onAssignmentWorkflowAction?.(safeAssignment, action, payload)).then((result) => {
      const updatedAssignment = result?.data?.assignment || result?.assignment || null;
      if (updatedAssignment?.id) {
        setActiveAssignment((current) => (
          current?.id === updatedAssignment.id
            ? { ...current, ...updatedAssignment }
            : updatedAssignment
        ));
      } else if (action === "accept") {
        setActiveAssignment((current) => (
          current?.id === safeAssignment.id
            ? { ...current, status: "Accepted" }
            : current
        ));
      }

      if (action === "accept") {
        setAssignmentWorkMessage(`${title}: assignment accepted and updated across the workflow.`);
      }
      return result;
    });
  };

  const toggleSelectedRequirement = (requirement) => {
    setSelectedRequirement((current) => current?.id === requirement.id ? null : requirement);
  };

  return (
    <>
      <InfoPanel
        eyebrow={isRecruiter ? "My delivery ownership" : "Delivery ownership"}
        title={isRecruiter ? "Assigned recruiter workspace" : isDivisionalManager ? "Assignment oversight" : "Recruiter assignment control"}
        action={<button className="rs-action-button" type="button" onClick={() => onNavigate?.("planner")}>Open planning module</button>}
      >
        <p>{isRecruiter
          ? "This workspace contains requisitions assigned to you after DM/Sales routing. Accept the work, start recruitment, screen candidates, prepare shortlists, and submit reviewed profiles back to Sales. Recruiters do not submit directly to the client."
          : isDivisionalManager
            ? "Monitor every assigned requirement and see whether delivery ownership sits with Sales or a Recruiter. Divisional Managers oversee allocation and can return work to the queue, but candidate and CV processing remains with the assigned delivery owner."
          : "Assignments convert approved client requirements into named recruiter work. They carry target closure dates, priority, ownership evidence, planner tasks, calendar events, audit logs, and outbox messages. This is where service managers can balance recruiter capacity and prevent client commitments from sitting without an owner."}</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <div className={`rs-foundation-grid${isRecruiter ? " rs-one-column" : " rs-two-column"}`}>
          {!isRecruiter && showWaitingQueue && <FoundationColumn title="Waiting for assignment" eyebrow="Queue" records={assignmentQueue} emptyText="No approved service requirements are waiting for recruiter assignment.">
            {(requirement) => {
              const isSelected = selectedRequirement?.id === requirement.id;
              const requiredSkills = Array.isArray(requirement.required_skills)
                ? requirement.required_skills.filter(Boolean)
                : [];
              const strategy = requirement.fulfillment_strategy && typeof requirement.fulfillment_strategy === "object"
                ? requirement.fulfillment_strategy
                : {};
              const risk = requirement.risk_summary && typeof requirement.risk_summary === "object"
                ? requirement.risk_summary
                : {};
              const budgetRange = requirement.budget_min && requirement.budget_max
                ? `${requirement.currency || ""} ${requirement.budget_min} - ${requirement.budget_max}`
                : "Not set";
              const requirementOverview = `${requirement.title} is an approved client-service demand waiting for recruiter ownership. This card ties ${requirement.requirement_code || "the client requirement"} to ${requirement.requisition_code || "an internal requisition"} and prepares the owner, priority, target date, and downstream delivery path before sourcing starts.`;
              return (
                <article
                  aria-pressed={isSelected}
                  className={`rs-foundation-record rs-action-record rs-selectable-record${isSelected ? " selected" : ""}${recordIsLeaving(leavingActionKey, "requirement", requirement.id) ? " rs-queue-card-leaving" : ""}`}
                  key={requirement.id}
                  onClick={() => toggleSelectedRequirement(requirement)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      toggleSelectedRequirement(requirement);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  title="Open requirement assignment detail"
                >
                  <strong>{requirement.title}</strong>
                  <span>{requirement.requirement_code} - {requirement.service_client_name || "Client"} - {requirement.location || "Location not set"}</span>
                  <div className="rs-chip-row">
                    <span className="rs-chip">{requirement.priority || "Priority not set"}</span>
                    {requirement.requisition_code && <span className="rs-chip">{requirement.requisition_code}</span>}
                  </div>
                  <StatusPill value={requirement.status} />
                  {isSelected && (
                    <div className="rs-assignment-card-detail" aria-live="polite">
                      <p className="rs-assignment-overview">{requirementOverview}</p>
                      <div className="rs-assignment-detail-grid">
                        <span><strong>Client</strong>{requirement.service_client_name || "Client not set"}</span>
                        <span><strong>Requirement</strong>{requirement.requirement_code || `REQ-${requirement.id}`}</span>
                        <span><strong>Internal requisition</strong>{requirement.requisition_code || "Not linked yet"}</span>
                        <span><strong>Priority</strong>{requirement.priority || "Not set"}</span>
                        <span><strong>Headcount</strong>{requirement.headcount || "Not set"}</span>
                        <span><strong>Location</strong>{requirement.location || "Not set"}</span>
                        <span><strong>Department</strong>{requirement.department || "Not set"}</span>
                        <span><strong>Target start</strong>{requirement.target_start_date || "Not set"}</span>
                        <span><strong>Budget</strong>{budgetRange}</span>
                        <span><strong>Work mode</strong>{requirement.work_mode || "Not set"}</span>
                        <span><strong>Fulfillment</strong>{strategy.channel || strategy.source || strategy.mode || "Recruiter assignment required"}</span>
                        <span><strong>Risk</strong>{risk.label || risk.summary || risk.level || "No risk summary stored"}</span>
                      </div>
                      <div className="rs-chip-row rs-assignment-skill-row">
                        {requiredSkills.length ? requiredSkills.slice(0, 8).map((skill) => (
                          <span className="rs-chip" key={skill}>{skill}</span>
                        )) : <span className="rs-chip">Skills not provided</span>}
                      </div>
                    </div>
                  )}
                  <div
                    className="rs-assignment-control-shell"
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <RequirementAssignmentControl
                      assignmentOptions={assignmentOptions}
                      busyAction={busyAction}
                      onLinkRequirement={onLinkRequirement}
                      onAssignRequirement={onAssignRequirement}
                      requisitions={requisitions}
                      requirement={requirement}
                      role={role}
                    />
                  </div>
                </article>
              );
            }}
          </FoundationColumn>}
          {showActiveAssignments && <FoundationColumn title={(isRecruiter || isSalesRole) ? "My active assignments" : isDivisionalManager ? "Assigned assignments" : "Active service assignments"} eyebrow="Delivery" records={visibleAssignments} emptyText={(isRecruiter || isSalesRole) ? "No assignments are currently allocated to you." : isDivisionalManager ? "No assignments have been allocated to Sales or Recruiters yet." : "No service requirements have active assignments yet."}>
            {(assignment) => {
              const assignedOwner = (assignmentOptions || []).find((user) => Number(user.id) === Number(assignment.primary_recruiter_id));
              const ownerType = assignedOwner?.roles?.includes("Sales - Business Development Manager")
                ? "Sales"
                : assignedOwner?.roles?.includes("Recruiter")
                  ? "Recruiter"
                  : "Delivery owner";
              const isSalesOversight = isSalesRole && !salesOwnsAssignment(assignment);
              const openAssignment = () => {
                if (isRecruiter) {
                  onNavigate?.(`/app/service-assignments/${assignment.id}`);
                  return;
                }
                setActiveAssignment(assignment);
                setAssignmentWorkMessage("");
              };
              const cardActionLabel = isDivisionalManager || isSalesOversight
                ? `Open assignment details for ${assignment.requirement_title || assignment.requirement_code}`
                : `Open recruiter workspace for ${assignment.requirement_title || assignment.requirement_code}`;
              return (
              <article
                aria-label={cardActionLabel}
                className={`rs-foundation-record rs-action-record rs-selectable-record${recordIsLeaving(leavingActionKey, "assignment", assignment.id) ? " rs-queue-card-leaving" : ""}`}
                key={assignment.id}
                onClick={openAssignment}
                onKeyDown={(event) => {
                  if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    openAssignment();
                  }
                }}
                role="button"
                tabIndex={0}
                title={isDivisionalManager ? "Open read-only assignment details" : "Open recruiter assignment workspace"}
              >
                <strong>{assignment.requirement_title || assignment.requirement_code}</strong>
                <span>{assignment.requirement_code} - due {assignment.target_closure_date || "not set"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{assignment.service_client_name || "Client"}</span>
                  <span className="rs-chip">{assignment.priority || "Priority not set"}</span>
                  <span className="rs-chip">Assigned to {ownerType}: {assignment.primary_recruiter_name || "Not named"}</span>
                  {isSalesOversight && <span className="rs-chip">DM assigned - view only</span>}
                  {assignment.requisition_code && <span className="rs-chip">{assignment.requisition_code}</span>}
                </div>
                <StatusPill value={assignment.status} />
                {canManageAssignmentQueue && salesOwnsAssignment(assignment) && String(assignment.status || "").toLowerCase() === "active" && (
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("return-assignment", assignment.id)}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (!window.confirm(`Move ${assignment.requirement_code || assignment.requirement_title || "this assignment"} back to the waiting-for-assignment queue? The linked requisition and requirement will remain intact.`)) return;
                      onReturnAssignmentToQueue?.(assignment);
                    }}
                    type="button"
                  >
                    {busyAction === actionKey("return-assignment", assignment.id) ? "Moving..." : "Move back to queue"}
                  </button>
                )}
              </article>
              );
            }}
          </FoundationColumn>}
        </div>
      </section>
      {activeAssignment && (
        (isDivisionalManager || (isSalesRole && !salesOwnsAssignment(activeAssignment))) ? (
          <AssignmentOversightModal
            assignment={activeAssignment}
            assignmentOptions={assignmentOptions}
            onClose={() => {
              setActiveAssignment(null);
              setAssignmentWorkMessage("");
            }}
          />
        ) : (
          <AssignmentWorkspaceModal
        assignment={activeAssignment}
        message={assignmentWorkMessage}
        busyAction={busyAction}
        onAction={handleAssignmentWorkspaceAction}
        onAssignmentWorkflowAction={handleAssignmentWorkspaceWorkflowAction}
        onClose={() => {
          setActiveAssignment(null);
          setAssignmentWorkMessage("");
        }}
          onNavigate={onNavigate}
          role={role}
        />
        )
      )}
    </>
  );
}

function AssignmentOversightModal({ assignment, assignmentOptions, onClose }) {
  const safeAssignment = assignment || {};
  const assignedOwner = (assignmentOptions || []).find((user) => Number(user.id) === Number(safeAssignment.primary_recruiter_id));
  const ownerType = assignedOwner?.roles?.includes("Sales - Business Development Manager")
    ? "Sales"
    : assignedOwner?.roles?.includes("Recruiter")
      ? "Recruiter"
      : "Delivery owner";
  const title = safeAssignment.requirement_title || safeAssignment.requirement_code || "Assignment details";

  return (
    <div className="modal-backdrop rs-work-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        aria-labelledby="rs-assignment-oversight-title"
        aria-modal="true"
        className="modal rs-assignment-work-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="modal-heading rs-work-modal-heading">
          <div>
            <span className="rs-eyebrow">Divisional Manager oversight</span>
            <h2 id="rs-assignment-oversight-title">{title}</h2>
            <p>Read-only delivery ownership and assignment details.</p>
          </div>
          <button type="button" onClick={onClose}>Close</button>
        </div>

        <section className="rs-work-section rs-work-section-overview">
          <span className="rs-eyebrow">Assignment ownership</span>
          <h3>Assigned to {ownerType}</h3>
          <div className="rs-work-facts">
            <span><strong>Assigned owner</strong>{safeAssignment.primary_recruiter_name || "Not named"}</span>
            <span><strong>Owner type</strong>{ownerType}</span>
            <span><strong>Client</strong>{safeAssignment.service_client_name || "Not set"}</span>
            <span><strong>Requirement</strong>{safeAssignment.requirement_code || "Not set"}</span>
            <span><strong>Linked requisition</strong>{safeAssignment.requisition_code || "Not linked"}</span>
            <span><strong>Status</strong>{safeAssignment.status || "Not set"}</span>
            <span><strong>Priority</strong>{safeAssignment.priority || "Not set"}</span>
            <span><strong>Target closure</strong>{safeAssignment.target_closure_date || "Not set"}</span>
            <span><strong>Location</strong>{safeAssignment.location || "Not set"}</span>
            <span><strong>Department</strong>{safeAssignment.department || "Not set"}</span>
          </div>
        </section>
      </section>
    </div>
  );
}

function AssignmentWorkspaceModal({ assignment, message, busyAction, onAction, onAssignmentWorkflowAction, onClose, onNavigate, role }) {
  const safeAssignment = assignment || {};
  const isDivisionalManager = role === "Divisional Manager";
  const isSalesRole = role === "Sales - Business Development Manager";
  const isRecruiter = role === "Recruiter";
  const [cvPickerOpen, setCvPickerOpen] = useState(false);
  const [cvQuery, setCvQuery] = useState("");
  const [minFit, setMinFit] = useState("0");
  const [selectedCvIds, setSelectedCvIds] = useState([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewClosing, setReviewClosing] = useState(false);
  const [reviewedCvIds, setReviewedCvIds] = useState([]);
  const [reviewSelectionIds, setReviewSelectionIds] = useState([]);
  const [reviewNotesById, setReviewNotesById] = useState({});
  const [interviewDate, setInterviewDate] = useState("");
  const [interviewMode, setInterviewMode] = useState("Teams");
  const [directMoveBusy, setDirectMoveBusy] = useState(false);
  const [directMoveMessage, setDirectMoveMessage] = useState("");
  const [directMoveDone, setDirectMoveDone] = useState(false);
  const textValue = (value, fallback = "") => {
    const text = value === undefined || value === null ? "" : String(value).trim();
    return text || fallback;
  };
  const title = textValue(safeAssignment.requirement_title || safeAssignment.requirement_code, "Service assignment");
  const clientName = textValue(safeAssignment.service_client_name || safeAssignment.client_name, "the client");
  const recruiterName = textValue(safeAssignment.primary_recruiter_name, "Assigned recruiter");
  const linkedRequisition = textValue(safeAssignment.requisition_code || safeAssignment.requirement_code, "Not linked");
  const priority = textValue(safeAssignment.priority, "Priority not set");
  const dueDate = textValue(safeAssignment.target_closure_date || safeAssignment.due_date, "Target date not set");
  const location = textValue(safeAssignment.location || safeAssignment.client_location, "Location not set");
  const status = textValue(safeAssignment.status, "Active");
  const normalizedStatus = status.toLowerCase();
  const canAcceptAssignment = ["active", "assigned"].includes(normalizedStatus);
  const canStartRecruitment = ["accepted", "replacement required"].includes(normalizedStatus);
  const canRaiseSalesQuery = ["accepted", "recruitment started"].includes(normalizedStatus);
  const canHandoffToSales = normalizedStatus === "recruitment started";
  const canMoveToClientSubmissions = isSalesRole
    ? ["active", "accepted", "recruitment started", "submitted to sales", "sales review", "sales approved"].includes(normalizedStatus)
    : canHandoffToSales;
  const canCloseOutcome = ["submitted to sales", "sales review", "client review", "offer", "placement"].includes(normalizedStatus);
  const hasRecruiterWorkflowAction = canAcceptAssignment || canStartRecruitment || canRaiseSalesQuery;
  const roleContext = safeAssignment.department ? `${textValue(safeAssignment.department)} hiring demand` : "client hiring demand";
  const jdParagraph = textValue(safeAssignment.jd_summary || safeAssignment.job_description || safeAssignment.description, `${title} is being delivered as a recruiter-owned service assignment for ${clientName}. The recruiter should validate the role outcomes, screen for the required functional depth, confirm compensation and availability alignment, and keep all candidate activity tied back to ${linkedRequisition}. The working JD should focus on measurable delivery responsibilities, must-have skills, client environment fit, and interview evidence needed before any profile is submitted externally.`);
  const clientAnalysis = textValue(safeAssignment.client_requirement_analysis || safeAssignment.requirement_analysis, `${clientName} has moved this ${roleContext} into active service delivery with ${priority.toLowerCase()} handling and a target closure of ${dueDate}. The strongest delivery path is to attach qualified CVs directly to ${linkedRequisition}, check recruiter capacity, shortlist against client-facing criteria, and only submit profiles once availability, consent, compensation, location, and notice-period fit are clean. Any unclear requirement data should be resolved before manager approval or client submission.`);
  const passSummary = `${textValue(safeAssignment.requirement_code, "The service requirement")} has passed client requirement intake and recruiter ownership routing. Current owner is ${recruiterName}, status is ${status}, and the downstream work should stay anchored to ${linkedRequisition} so candidate, interview, offer, and client submission records do not drift into separate manual tracking.`;
  const candidateOptions = useMemo(() => {
    const assignmentCandidates = Array.isArray(safeAssignment.candidates) ? safeAssignment.candidates : [];
    const directOptions = Array.isArray(safeAssignment.candidate_options) ? safeAssignment.candidate_options : [];
    const source = [...assignmentCandidates, ...directOptions];
    const fallback = [
      { id: "cv-aisha", name: "Aisha Hassan 21", email: "trial.applicant.021@example.com", fit: 86, location: "Dubai, UAE", company: "LinkedIn", notice: "0 days", skills: ["Payroll", "GCC labor law", "Data migration"] },
      { id: "cv-ahmed", name: "Ahmed Sheikh 92", email: "trial.applicant.092@example.com", fit: 99, location: "Abu Dhabi, UAE", company: "Referral", notice: "Immediate", skills: ["D365 FO", "Procure-to-pay", "UAT"] },
      { id: "cv-omar", name: "Omar Nair 42", email: "trial.applicant.042@example.com", fit: 35, location: "Abu Dhabi, UAE", company: "Referral", notice: "15 days", skills: ["Requirements gathering", "Process mapping", "SQL"] },
      { id: "cv-bilal", name: "Bilal Khan 70", email: "trial.applicant.070@example.com", fit: 35, location: "Sharjah, UAE", company: "Bayt", notice: "60 days", skills: ["Power BI", "Reporting", "Analytics"] },
      { id: "cv-mariam", name: "Mariam Malik 83", email: "trial.applicant.083@example.com", fit: 75, location: "Riyadh, Saudi Arabia", company: "Portal", notice: "30 days", skills: ["Customer success", "Renewals", "Stakeholder management"] }
    ];

    return (source.length ? source : fallback).map((candidate, index) => ({
      id: candidate.id || candidate.candidate_id || `cv-${index}`,
      candidate_id: candidate.candidate_id || candidate.candidateId || (candidate.candidate?.id ? Number(candidate.candidate.id) : undefined),
      application_id: candidate.application_id || candidate.applicationId || (candidate.application?.id ? Number(candidate.application.id) : undefined),
      name: candidate.name || candidate.candidate_name || candidate.full_name || `Candidate ${index + 1}`,
      email: candidate.email || candidate.candidate_email || "email not provided",
      fit: Number(candidate.fit || candidate.fit_score || candidate.match_score || candidate.score || 0),
      location: candidate.location || candidate.city || "Location not set",
      company: candidate.current_company || candidate.company || candidate.source || "Source not set",
      notice: candidate.notice_period || candidate.notice || "Notice not set",
      skills: Array.isArray(candidate.skills) ? candidate.skills : String(candidate.skills || "").split(",").map((skill) => skill.trim()).filter(Boolean)
    }));
  }, [safeAssignment.candidate_options, safeAssignment.candidates]);
  const scoreFromSearch = cvQuery.match(/^(\d{1,3})\s*%?$/);
  const effectiveMinFit = scoreFromSearch ? Number(scoreFromSearch[1]) : Number(minFit || 0);
  const filteredCvOptions = useMemo(() => {
    const text = scoreFromSearch ? "" : cvQuery.trim().toLowerCase();
    return candidateOptions.filter((candidate) => {
      if (Number.isFinite(effectiveMinFit) && candidate.fit < effectiveMinFit) return false;
      if (!text) return true;
      const haystack = [
        candidate.name,
        candidate.email,
        candidate.location,
        candidate.company,
        candidate.notice,
        ...(candidate.skills || [])
      ].join(" ").toLowerCase();
      return haystack.includes(text);
    });
  }, [candidateOptions, cvQuery, effectiveMinFit, scoreFromSearch]);
  const selectedCvs = candidateOptions.filter((candidate) => selectedCvIds.includes(candidate.id));
  const reviewedSelectedCvs = selectedCvs.filter((candidate) => reviewedCvIds.includes(candidate.id));
  const canReview = selectedCvs.length > 0;
  const allAttachedCvsReviewed = canReview && selectedCvs.every((candidate) => reviewedCvIds.includes(candidate.id));
  const canScheduleInterviews = allAttachedCvsReviewed;
  const canRoute = canMoveToClientSubmissions && allAttachedCvsReviewed;
  const canSchedule = canScheduleInterviews && Boolean(interviewDate);
  const routingStatus = !canReview
    ? "Attach CVs first to unlock review and routing."
    : !allAttachedCvsReviewed
      ? `Review ${selectedCvs.length - reviewedSelectedCvs.length} attached CV${selectedCvs.length - reviewedSelectedCvs.length === 1 ? "" : "s"} before routing this assignment.`
    : !canMoveToClientSubmissions
      ? `Reviewed CVs are ready for interview scheduling. Start recruitment to unlock the handoff action.`
    : isRecruiter
      ? "Routing is unlocked. Handoff the reviewed packet to Sales for client submission review."
      : "Routing is unlocked. Add an interview date to schedule, or move the reviewed packet forward.";
  const toggleCv = (candidateId) => {
    setSelectedCvIds((current) => {
      const next = current.includes(candidateId)
        ? current.filter((id) => id !== candidateId)
        : [...current, candidateId];
      return next;
    });
  };
  const addSelectedCvs = () => {
    setCvPickerOpen(false);
    setReviewOpen(true);
    setReviewClosing(false);
    setReviewSelectionIds([]);
    onAction("push-cvs", safeAssignment, { candidates: selectedCvs, count: selectedCvs.length });
  };
  const removeSelectedCvs = () => {
    const count = selectedCvs.length;
    setSelectedCvIds([]);
    setReviewOpen(false);
    setReviewClosing(false);
    setReviewedCvIds([]);
    setReviewSelectionIds([]);
    setReviewNotesById({});
    onAction("remove-cvs", safeAssignment, { count });
  };
  const toggleReviewSelection = (candidateId) => {
    setReviewSelectionIds((current) => (
      current.includes(candidateId)
        ? current.filter((id) => id !== candidateId)
        : [...current, candidateId]
    ));
  };
  const updateReviewNote = (candidateId, value) => {
    setReviewNotesById((current) => ({ ...current, [candidateId]: value }));
  };
  const markSelectedReviewsComplete = () => {
    const candidatesToReview = selectedCvs.filter((candidate) => reviewSelectionIds.includes(candidate.id));
    if (!candidatesToReview.length) return;
    setReviewedCvIds((current) => {
      const next = [...new Set([...current, ...candidatesToReview.map((candidate) => candidate.id)])];
      if (selectedCvs.length && selectedCvs.every((candidate) => next.includes(candidate.id))) {
        setReviewClosing(true);
        window.setTimeout(() => {
          setReviewOpen(false);
          setReviewClosing(false);
        }, 640);
      }
      return next;
    });
    setReviewSelectionIds([]);
    onAction("review-cvs", safeAssignment, {
      candidates: candidatesToReview,
      count: candidatesToReview.length,
      notesByCandidate: Object.fromEntries(candidatesToReview.map((candidate) => [candidate.id, reviewNotesById[candidate.id] || ""]))
    });
  };
  const workflowBusy = (action) => busyAction === actionKey("assignment-workflow", safeAssignment.id, action);
  const handoffBusy = workflowBusy("submit-to-sales") || directMoveBusy;
  const workflowAction = (action, reason, notes = "", metadata = {}) => {
    onAssignmentWorkflowAction?.(safeAssignment, action, { reason, notes, metadata });
  };
  const reviewedCandidatePayload = selectedCvs.map((candidate) => ({
    id: candidate.id,
    candidate_id: candidate.candidate_id || candidate.candidateId || null,
    application_id: candidate.application_id || candidate.applicationId || null,
    name: candidate.name || candidate.candidate_name || candidate.full_name || "",
    email: candidate.email || candidate.candidate_email || "",
    fit: Number(candidate.fit || candidate.fit_score || candidate.match_score || candidate.score || 0),
    location: candidate.location || "",
    company: candidate.company || candidate.current_company || candidate.source || "",
    notice: candidate.notice || candidate.notice_period || "",
    skills: Array.isArray(candidate.skills) ? candidate.skills : []
  }));
  const moveDirectlyToClientSubmissions = () => {
    if (!isSalesRole) {
      onAction("manager-approval", safeAssignment, { candidates: selectedCvs });
      return;
    }
    if (!canRoute || directMoveBusy) return;
    setDirectMoveBusy(true);
    setDirectMoveMessage(`${title}: moving ${selectedCvs.length || 1} reviewed profile${selectedCvs.length === 1 ? "" : "s"} to Client Submissions...`);
    moveRecruitmentServicesAssignmentToClientSubmissions(safeAssignment.id, {
      reason: "Sales moved reviewed profiles directly to Client Submissions.",
      notes: `${selectedCvs.length || 1} reviewed profile${selectedCvs.length === 1 ? "" : "s"} moved to Client Submissions.`,
      metadata: {
        candidate_count: selectedCvs.length || 1,
        source: "assignment_workspace_direct_button",
        handoff_actor_role: role,
        target_status: "Sales Approved",
        reviewed_candidates: reviewedCandidatePayload,
        candidate_ids: reviewedCandidatePayload.map((candidate) => Number(candidate.candidate_id)).filter((value) => Number.isInteger(value) && value > 0),
        application_ids: reviewedCandidatePayload.map((candidate) => Number(candidate.application_id)).filter((value) => Number.isInteger(value) && value > 0),
        candidate_emails: reviewedCandidatePayload.map((candidate) => String(candidate.email || "").trim().toLowerCase()).filter((value) => value.includes("@"))
      }
    })
      .then((result) => {
        const submissionCode = result?.last_action?.submission_code || result?.submission?.submission_code || "the Client Submissions queue";
        setDirectMoveDone(true);
        setDirectMoveMessage(`Requirement moved to Client Submissions${submissionCode ? ` as ${submissionCode}` : ""}.`);
        window.setTimeout(() => {
          onClose?.();
          onNavigate?.("client-submissions");
        }, 1250);
      })
      .catch((error) => {
        setDirectMoveMessage(`${title}: could not move to Client Submissions. ${error?.message || "Please retry."}`);
      })
      .finally(() => setDirectMoveBusy(false));
  };

  return (
    <div className={`modal-backdrop rs-work-modal-backdrop${directMoveDone ? " rs-work-modal-leaving" : ""}`} role="presentation" onClick={onClose}>
      <section
        aria-labelledby="rs-assignment-work-title"
        aria-modal="true"
        className="modal rs-assignment-work-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="modal-heading rs-work-modal-heading">
          <div>
            <span className="rs-eyebrow">Recruiter assignment workspace</span>
            <h2 id="rs-assignment-work-title">{title}</h2>
            <p>{textValue(safeAssignment.requirement_code, "Requirement")} - {recruiterName} - due {dueDate}</p>
          </div>
          <button type="button" onClick={onClose}>Close</button>
        </div>

        {(directMoveMessage || message) && (
          <div className="success-banner module-feedback rs-work-message" role="status">
            {directMoveMessage || message}
          </div>
        )}

        <div className="rs-assignment-work-grid">
          <section className="rs-work-section rs-work-section-overview">
            <span className="rs-eyebrow">Requisition passes</span>
            <h3>Delivery handoff overview</h3>
            <p>{passSummary}</p>
            <div className="rs-work-facts">
              <span><strong>Client</strong>{clientName}</span>
              <span><strong>Linked requisition</strong>{linkedRequisition}</span>
              <span><strong>Priority</strong>{priority}</span>
              <span><strong>Location</strong>{location}</span>
              <span><strong>Owner</strong>{recruiterName}</span>
              <span><strong>Status</strong>{status}</span>
            </div>
          </section>

          <section className="rs-work-section">
            <span className="rs-eyebrow">Job description</span>
            <h3>Recruiter-facing JD readout</h3>
            <p>{jdParagraph}</p>
          </section>

          <section className="rs-work-section">
            <span className="rs-eyebrow">Client requirement</span>
            <h3>Client demand analysis</h3>
            <p>{clientAnalysis}</p>
          </section>

          <section className="rs-work-section rs-work-section-actions">
            <span className="rs-eyebrow">Recruiter actions</span>
            <h3>Move work through the model</h3>
            <p>Use this guided flow to attach CVs, review them, schedule interviews, and move the reviewed packet into Sales Handoff. Recruiters forward the packet to Sales from that queue; Sales owns the client-facing submission.</p>
            {isRecruiter && (
              <div className="rs-recruiter-workflow-actions">
                {normalizedStatus === "accepted" && (
                  <button
                    className="rs-action-button rs-action-accepted"
                    disabled
                    type="button"
                  >
                    <BadgeCheck size={16} />
                    Assignment accepted
                  </button>
                )}
                {canAcceptAssignment && (
                  <button data-action-tone="approve"
                    className="rs-action-button"
                    disabled={workflowBusy("accept")}
                    type="button"
                    onClick={() => workflowAction("accept", "Recruiter accepted the assigned requisition and acknowledged ownership.")}
                  >
                    <BadgeCheck size={16} />
                    Accept assignment
                  </button>
                )}
                {canStartRecruitment && (
                  <button
                    className="rs-action-button"
                    disabled={workflowBusy("start-recruitment")}
                    type="button"
                    onClick={() => workflowAction("start-recruitment", "Recruiter started sourcing, screening, and candidate engagement for this assignment.")}
                  >
                    <BriefcaseBusiness size={16} />
                    Mark recruitment started
                  </button>
                )}
                {canRaiseSalesQuery && (
                  <button data-action-tone="return"
                    className="rs-action-button"
                    disabled={workflowBusy("raise-query")}
                    type="button"
                    onClick={() => workflowAction("raise-query", "Recruiter needs clarification from Sales before sourcing can continue.", "Clarify JD, mandatory skills, budget, notice period, client preference, or interview process.")}
                  >
                    <AlertTriangle size={16} />
                    Raise query to Sales
                  </button>
                )}
                {!hasRecruiterWorkflowAction && (
                  <p className="muted-copy">No recruiter workflow action is currently due for this status.</p>
                )}
              </div>
            )}
            <div className="rs-assignment-stepper">
              <section className="rs-assignment-step">
                <div className="rs-step-header">
                  <span>1</span>
                  <div>
                    <strong>Add CVs to this assignment</strong>
                    <small>{selectedCvs.length ? `${selectedCvs.length} CV${selectedCvs.length === 1 ? "" : "s"} selected` : "Choose profiles before review opens"}</small>
                  </div>
                </div>
                <button className="rs-action-button rs-primary-action" type="button" onClick={() => setCvPickerOpen((open) => !open)}>
                  <UsersRound size={16} />
                  {cvPickerOpen ? "Hide CV picker" : "Push CVs into this"}
                </button>
                {cvPickerOpen && (
                  <div className="rs-cv-picker">
                    <div className="rs-cv-filter-row">
                      <input
                        aria-label="Search candidate CVs"
                        onChange={(event) => setCvQuery(event.target.value)}
                        placeholder="Search name, email, skill, company, or 70% fit"
                        type="search"
                        value={cvQuery}
                      />
                      <select aria-label="Minimum AI fit" onChange={(event) => setMinFit(event.target.value)} value={minFit}>
                        <option value="0">Any fit</option>
                        <option value="50">50%+</option>
                        <option value="70">70%+</option>
                        <option value="85">85%+</option>
                      </select>
                    </div>
                    <div className="rs-cv-option-list">
                      {filteredCvOptions.map((candidate) => {
                        const checked = selectedCvIds.includes(candidate.id);
                        return (
                          <button
                            className={`rs-cv-option${checked ? " selected" : ""}`}
                            key={candidate.id}
                            onClick={() => toggleCv(candidate.id)}
                            type="button"
                          >
                            <span className="rs-cv-score">{candidate.fit || 0}</span>
                            <span>
                              <strong>{candidate.name}</strong>
                              <small>{candidate.location} - {candidate.company} - {candidate.notice}</small>
                              <em>{candidate.skills?.slice(0, 4).join(", ") || "Skills not stored"}</em>
                            </span>
                            <b>{checked ? "Added" : "Add"}</b>
                          </button>
                        );
                      })}
                      {!filteredCvOptions.length && <p className="rs-empty-inline">No candidate profiles match this search.</p>}
                    </div>
                    <button className="rs-action-button" disabled={!selectedCvs.length} onClick={addSelectedCvs} type="button">
                      Confirm CV selection
                    </button>
                  </div>
                )}
              </section>

              <section className={`rs-assignment-step${!canReview ? " disabled" : ""}`}>
                <div className="rs-step-header">
                  <span>2</span>
                  <div>
                    <strong>Review candidates</strong>
                    <small>Review only appears after CVs are attached</small>
                  </div>
                </div>
                {selectedCvs.length > 0 && (
                  <div className="rs-selected-cv-list">
                    {selectedCvs.map((candidate) => (
                      <span key={candidate.id}>
                        <strong>{candidate.name}</strong>
                        <small>{candidate.fit}% fit - {candidate.email}</small>
                      </span>
                    ))}
                  </div>
                )}
                <button
                  className="rs-action-button"
                  disabled={!canReview}
                  onClick={() => {
                    setReviewClosing(false);
                    setReviewOpen((open) => !open);
                  }}
                  type="button"
                >
                  <ClipboardCheck size={16} />
                  {reviewOpen ? "Hide CV review" : "Review attached CVs"}
                </button>
                {reviewOpen && selectedCvs.length > 0 && (
                  <div className={`rs-assignment-review-panel${reviewClosing ? " rs-review-panel-closing" : ""}`}>
                    <div className="rs-review-panel-heading">
                      <div>
                        <strong>Attached CV review</strong>
                        <small>Select one or more profiles, add notes, then submit their review separately.</small>
                      </div>
                      <span>{reviewedSelectedCvs.length}/{selectedCvs.length} reviewed</span>
                    </div>
                    <div className="rs-review-card-grid">
                      {selectedCvs.map((candidate) => {
                        const isReviewSelected = reviewSelectionIds.includes(candidate.id);
                        const isReviewed = reviewedCvIds.includes(candidate.id);
                        return (
                          <article className={`rs-review-cv-card${isReviewSelected ? " selected" : ""}${isReviewed ? " reviewed" : ""}`} key={candidate.id}>
                            <label className="rs-review-select">
                              <input
                                checked={isReviewSelected}
                                disabled={isReviewed}
                                onChange={() => toggleReviewSelection(candidate.id)}
                                type="checkbox"
                              />
                              <span>{isReviewed ? "Reviewed" : "Select for review"}</span>
                            </label>
                            <div className="rs-review-cv-head">
                              <span className="rs-cv-score">{candidate.fit || 0}</span>
                              <div>
                                <strong>{candidate.name}</strong>
                                <small>{candidate.email}</small>
                              </div>
                            </div>
                            <p>{candidate.location} - {candidate.company} - notice {candidate.notice}</p>
                            <div className="rs-chip-row">
                              {(candidate.skills || []).slice(0, 5).map((skill) => (
                                <span className="rs-chip" key={`${candidate.id}-${skill}`}>{skill}</span>
                              ))}
                              {!candidate.skills?.length && <span className="rs-chip">Skills not stored</span>}
                            </div>
                            <div className="rs-review-readiness">
                              <span>Consent checked</span>
                              <span>Availability pending</span>
                              <span>Compensation fit pending</span>
                            </div>
                            <label className="rs-review-card-notes">
                              <span>Review notes for {candidate.name}</span>
                              <textarea
                                disabled={isReviewed}
                                onChange={(event) => updateReviewNote(candidate.id, event.target.value)}
                                placeholder="Add shortlist rationale, risks, interview focus areas, or client-facing notes for this profile."
                                value={reviewNotesById[candidate.id] || ""}
                              />
                            </label>
                          </article>
                        );
                      })}
                    </div>
                    <button
                      className="rs-action-button rs-primary-action"
                      disabled={!reviewSelectionIds.length || reviewClosing}
                      onClick={markSelectedReviewsComplete}
                      type="button"
                    >
                      <ClipboardCheck size={16} />
                      Mark selected review{reviewSelectionIds.length === 1 ? "" : "s"} complete
                    </button>
                  </div>
                )}
              </section>

              <section className={`rs-assignment-step${!canScheduleInterviews ? " disabled" : ""}`}>
                <div className="rs-step-header">
                  <span>3</span>
                  <div>
                    <strong>Interview and approval routing</strong>
                    <small>{routingStatus}</small>
                  </div>
                </div>
                {!canScheduleInterviews && (
                  <div className="rs-step-lock-note">
                    <strong>{!canReview ? "CVs required" : "Review required"}</strong>
                    <span>{routingStatus}</span>
                    {canReview && (
                      <button type="button" onClick={() => setReviewOpen(true)}>
                        Open CV review
                      </button>
                    )}
                  </div>
                )}
                <div className="rs-interview-inline-form">
                  <input
                    aria-label="Interview date"
                    disabled={!canScheduleInterviews}
                    onChange={(event) => setInterviewDate(event.target.value)}
                    type="datetime-local"
                    value={interviewDate}
                  />
                  <select aria-label="Interview mode" disabled={!canScheduleInterviews} onChange={(event) => setInterviewMode(event.target.value)} value={interviewMode}>
                    <option value="Teams">Teams</option>
                    <option value="Zoom">Zoom</option>
                    <option value="In person">In person</option>
                    <option value="Phone">Phone</option>
                  </select>
                </div>
                <div className="rs-work-actions">
                  <button className="rs-action-button" disabled={!canSchedule} type="button" onClick={() => onAction("schedule-interviews", safeAssignment, { candidates: selectedCvs, interviewDate, interviewMode })}>
                    <CalendarClock size={16} />
                    {interviewDate ? "Schedule interviews" : "Pick date to schedule"}
                  </button>
                  {canMoveToClientSubmissions && (
                    <button
                      className="rs-action-button rs-primary-action"
                      disabled={!canRoute || handoffBusy}
                      type="button"
                      onClick={moveDirectlyToClientSubmissions}
                    >
                      <Send size={16} />
                      {handoffBusy ? "Moving..." : isRecruiter ? "Move to Sales Handoff" : isSalesRole ? "Move to Client Submissions" : isDivisionalManager ? "Send for DM quality review" : "Send for quality review"}
                    </button>
                  )}
                  {!isRecruiter && (
                    <button className="rs-action-button rs-danger" disabled={!selectedCvs.length} type="button" onClick={removeSelectedCvs}>
                      Remove CVs
                    </button>
                  )}
                </div>
              </section>
              {isRecruiter && canCloseOutcome && (
                <section className="rs-assignment-step">
                  <div className="rs-step-header">
                    <span>4</span>
                    <div>
                      <strong>Offer, joining, and replacement follow-up</strong>
                      <small>Use after Sales/client decisions move the candidate forward.</small>
                    </div>
                  </div>
                  <div className="rs-work-actions">
                    <button data-action-tone="approve"
                      className="rs-action-button"
                      disabled={workflowBusy("mark-joined")}
                      type="button"
                      onClick={() => workflowAction("mark-joined", "Recruiter confirmed candidate joining and notified Sales for finance handoff.")}
                    >
                      <CheckCircle2 size={16} />
                      Confirm joined
                    </button>
                    <button
                      className="rs-action-button"
                      disabled={workflowBusy("replacement-required")}
                      type="button"
                      onClick={() => workflowAction("replacement-required", "Recruiter flagged replacement requirement after offer or joining risk.", "Reopen sourcing and notify Sales/DM of replacement risk.")}
                    >
                      <RefreshCw size={16} />
                      Replacement required
                    </button>
                  </div>
                </section>
              )}
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}

function SubmissionDetailDialog({ detail, error, loading, onClose, role }) {
  if (!detail && !loading && !error) return null;
  const submission = detail?.submission || {};
  const candidates = detail?.candidates || [];
  const decisions = detail?.decisions || [];
  const masking = submission.masking_policy || {};
  const roleLabel = role === "Recruiter" ? "Sales Handoff review" : role === "Sales - Business Development Manager" ? "Sales review" : role === "Divisional Manager" ? "DM review" : "Submission review";
  const averageScore = candidates.length
    ? Math.round(candidates.reduce((sum, candidate) => sum + Number(candidate.suitability_score || 0), 0) / candidates.length)
    : 0;
  const statusText = String(submission.status || "").toLowerCase();
  const handoffReadiness = [
    candidates.length ? `${candidates.length} candidate profile${candidates.length === 1 ? "" : "s"} attached to this packet.` : "No candidate profiles are attached yet.",
    submission.requisition_code ? `Linked to internal requisition ${submission.requisition_code}.` : "Internal requisition linkage is missing.",
    averageScore ? `Average suitability score is ${averageScore}%.` : "Suitability score is not available yet.",
    submission.recruiter_comments ? "Recruiter comments are captured for Sales/client review." : "Recruiter comments are missing; add rationale before forwarding.",
    statusText.includes("approved") || statusText.includes("handoff") || statusText.includes("review") ? `Current packet status is ${submission.status}.` : "Packet still needs review before external delivery."
  ];
  const nextAction = role === "Recruiter"
    ? "Recruiter should confirm notes, candidate evidence, salary/notice fit, and then submit this packet to Sales."
    : role === "Sales - Business Development Manager"
      ? "Sales should verify client fit, return weak packets to recruiter, or send approved profiles to the client."
      : role === "Divisional Manager"
        ? "DM should review quality, risk, and client readiness before allowing final client movement."
        : "Review the packet quality before moving it further.";
  return (
    <div className="rs-submission-detail-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="rs-submission-detail-modal" role="dialog" aria-modal="true" aria-label="Submission detail" onMouseDown={(event) => event.stopPropagation()}>
        <header className="rs-submission-detail-header">
          <div>
            <span className="rs-eyebrow">{roleLabel}</span>
            <h2>{loading ? "Opening submission packet..." : submission.title || "Submission packet"}</h2>
            {!loading && (
              <p>
                {submission.submission_code || "Submission"} - {submission.requirement_code || "Requirement"} - {submission.service_client_name || "Client"}
              </p>
            )}
          </div>
          <button className="rs-action-button" type="button" onClick={onClose}>Close</button>
        </header>

        {loading && <div className="rs-inline-loading">Loading full packet details...</div>}
        {error && <div className="rs-action-banner error">{error}</div>}
        {!loading && !error && detail && (
          <div className="rs-submission-detail-body">
            <div className="rs-detail-summary-grid">
              <div>
                <span>Status</span>
                <strong>{submission.status || "Not set"}</strong>
              </div>
              <div>
                <span>Profiles</span>
                <strong>{submission.candidate_count || candidates.length || 0}</strong>
              </div>
              <div>
                <span>Submitted by</span>
                <strong>{submission.submitted_by_name || "Not captured"}</strong>
              </div>
              <div>
                <span>Updated</span>
                <strong>{formatDateTime(submission.updated_at || submission.created_at)}</strong>
              </div>
            </div>

            <div className="rs-submission-detail-sections">
              <article>
                <h3>Submission overview</h3>
                <p>
                  {submission.title || "This submission packet"} packages screened candidate evidence for {submission.service_client_name || "the client"} against {submission.requirement_code || "the selected requirement"}.
                  {" "}{nextAction}
                </p>
                <div className="rs-submission-readiness-meter" aria-label={`Average candidate score ${averageScore}`}>
                  <span style={{ width: `${Math.max(averageScore, candidates.length ? 12 : 0)}%` }} />
                </div>
                <small>{averageScore ? `${averageScore}% average candidate suitability` : "Candidate scoring not available yet"}</small>
              </article>

              <article>
                <h3>Requirement and client</h3>
                <dl className="rs-detail-list">
                  <div><dt>Client</dt><dd>{submission.service_client_name || "Client not set"}</dd></div>
                  <div><dt>Client contact</dt><dd>{submission.primary_contact_name || "Not set"}{submission.primary_contact_email ? ` - ${submission.primary_contact_email}` : ""}</dd></div>
                  <div><dt>Requirement</dt><dd>{submission.requirement_code || "Not linked"} - {submission.requirement_title || "Title not set"}</dd></div>
                  <div><dt>Internal requisition</dt><dd>{submission.requisition_code || "Not linked yet"}</dd></div>
                  <div><dt>Assignment status</dt><dd>{submission.assignment_status || "Not linked"}</dd></div>
                </dl>
              </article>
            </div>

            <div className="rs-submission-detail-sections">
              <article>
                <h3>AI recommendations</h3>
                <div className="rs-route-guidance-list">
                  {handoffReadiness.map((line) => <p key={line}>{line}</p>)}
                </div>
              </article>

              <article>
                <h3>Recruiter notes and masking</h3>
                <p>{submission.recruiter_comments || "No recruiter comments captured yet."}</p>
                <div className="rs-chip-row">
                  <span className="rs-chip">Masking: {masking.source || masking.mode || "standard"}</span>
                  <span className="rs-chip">Packet: {submission.submission_code || "pending code"}</span>
                </div>
              </article>
            </div>

            <article className="rs-submission-candidate-section">
              <div className="rs-section-title-row">
                <h3>Submitted candidates</h3>
                <span>{candidates.length} profile{candidates.length === 1 ? "" : "s"}</span>
              </div>
              <div className="rs-submission-candidate-list">
                {candidates.length ? candidates.map((candidate) => {
                  const profile = candidate.masked_profile || {};
                  const skills = profile.skills || profile.matched_skills || [];
                  return (
                    <div className="rs-submission-candidate-card" key={candidate.id}>
                      <div className="rs-section-title-row">
                        <div>
                          <strong>{candidate.candidate_name || profile.candidate_name || profile.name || "Candidate"}</strong>
                          <span>{candidate.requisition_code || submission.requisition_code || "Pipeline record"} - Score {candidate.suitability_score || 0}</span>
                        </div>
                        <StatusPill value={candidate.status || "Submitted"} />
                      </div>
                      <dl className="rs-detail-list compact">
                        <div><dt>Location</dt><dd>{profile.location || "Masked / not captured"}</dd></div>
                        <div><dt>Notice</dt><dd>{profile.notice_period_days ?? profile.notice ?? "Not captured"}</dd></div>
                        <div><dt>Compensation</dt><dd>{profile.expected_ctc ? `${profile.currency || "AED"} ${profile.expected_ctc}` : "Masked / not captured"}</dd></div>
                        <div><dt>Comments</dt><dd>{candidate.recruiter_comments || "No notes"}</dd></div>
                      </dl>
                      <div className="rs-chip-row">
                        {(Array.isArray(skills) && skills.length ? skills.slice(0, 8) : ["Skills not stored"]).map((skill) => (
                          <span className="rs-chip" key={`${candidate.id}-${skill}`}>{skill}</span>
                        ))}
                      </div>
                      <div className="rs-chip-row">
                        {candidate.resume ? (
                          <a
                            className="rs-action-button"
                            href={`${API_BASE}/api/candidate-documents/${candidate.resume.id}/view?submission_id=${encodeURIComponent(submission.id)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <FileCheck2 size={16} />
                            View resume
                          </a>
                        ) : (
                          <span className="rs-chip">Resume not attached</span>
                        )}
                      </div>
                    </div>
                  );
                }) : (
                  <div className="rs-empty-state">No candidate profiles are attached to this packet yet.</div>
                )}
              </div>
            </article>

            <article className="rs-submission-candidate-section">
              <div className="rs-section-title-row">
                <h3>Client decisions</h3>
                <span>{decisions.length} decision{decisions.length === 1 ? "" : "s"}</span>
              </div>
              {decisions.length ? (
                <div className="rs-decision-timeline">
                  {decisions.map((decision) => (
                    <div key={decision.id}>
                      <strong>{decision.decision} - {decision.candidate_name || "Candidate"}</strong>
                      <span>{decision.reason || decision.comments || "No decision note captured."}</span>
                      <small>{formatDateTime(decision.decided_at || decision.created_at)}{decision.decided_by_name ? ` by ${decision.decided_by_name}` : ""}</small>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rs-empty-state">No client decision has been recorded on this packet.</div>
              )}
            </article>
          </div>
        )}
      </section>
    </div>
  );
}

function SourceProfilesDialog({ detail, error, loading, actionError = "", addingApplicationId = null, onAddCandidate, onClose }) {
  if (!detail && !loading && !error) return null;
  const submission = detail?.submission || {};
  const candidates = detail?.candidates || [];
  const suitableCandidates = detail?.suitable_candidates || [];
  const title = submission.requirement_title || submission.title || "this submission";
  return (
    <div className="rs-source-modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="rs-source-modal" role="dialog" aria-modal="true" aria-label="Source more profiles" onMouseDown={(event) => event.stopPropagation()}>
        <header className="rs-source-modal-header">
          <div>
            <span className="rs-eyebrow">Candidate sourcing</span>
            <h2>Source more profiles</h2>
            <p>{loading ? "Loading available candidate and CV data..." : `${title} - review available profiles before adding more CVs.`}</p>
          </div>
          <button className="rs-action-button" type="button" onClick={onClose}>Close</button>
        </header>

        {loading && <div className="rs-inline-loading">Opening candidate and CV list...</div>}
        {error && <div className="rs-action-banner error">{error}</div>}
        {!loading && !error && (
          <div className="rs-source-modal-body">
            <div className="rs-source-toolbar">
              <span>{suitableCandidates.length} suitable match{suitableCandidates.length === 1 ? "" : "es"} for this requisition</span>
              <small>{candidates.length} already attached to this Sales handoff packet</small>
            </div>
            {actionError && <div className="rs-action-banner error">{actionError}</div>}
            <div className="rs-source-profile-list">
              <div className="rs-source-section-title">Suitable candidates from the requisition pool</div>
              {suitableCandidates.length ? suitableCandidates.map((candidate) => {
                const profile = candidate.profile || {};
                const skills = profile.visible_skills || profile.skills || profile.matched_skills || [];
                const score = candidate.score || profile.fit_score || 0;
                return (
                  <article className={`rs-source-profile-card${candidate.attached ? " attached" : ""}`} key={candidate.application_id || candidate.candidate_id}>
                    <div className="rs-source-profile-main">
                      <span className="rs-cv-score">{score}</span>
                      <div>
                        <strong>{candidate.candidate_name || profile.candidate_name || profile.name || "Candidate"}</strong>
                        <small>{candidate.requisition_code || submission.requisition_code || "Pipeline record"} - {candidate.location || profile.location || "Location not captured"}</small>
                      </div>
                    </div>
                    <div className="rs-chip-row">
                      {(Array.isArray(skills) && skills.length ? skills.slice(0, 6) : [candidate.stage || "Matched profile"]).map((skill) => (
                        <span className="rs-chip" key={`${candidate.application_id || candidate.candidate_id}-${skill}`}>{skill}</span>
                      ))}
                    </div>
                    <p>{profile.summary || `${candidate.candidate_name || "This candidate"} is matched to ${submission.requirement_code || submission.requisition_code || "this requisition"} and can be added to the Sales handoff packet.`}</p>
                    <div className="rs-source-profile-actions">
                      <span>{candidate.source || "Candidate directory"}{candidate.resume_available ? " - CV available" : ""}</span>
                      <button
                        className="rs-action-button rs-small rs-primary-action"
                        disabled={candidate.attached || addingApplicationId === candidate.application_id}
                        type="button"
                        onClick={() => onAddCandidate?.(candidate)}
                      >
                        {candidate.attached ? "Already in packet" : addingApplicationId === candidate.application_id ? "Adding..." : "Add to packet"}
                      </button>
                    </div>
                  </article>
                );
              }) : (
                <div className="rs-empty-state">
                  No suitable candidate pool is available for this requisition yet. Add candidates to the linked requisition first, then source again from here.
                </div>
              )}
              <div className="rs-source-section-title">Already attached to this packet</div>
              {candidates.length ? candidates.map((candidate) => {
                const profile = candidate.masked_profile || {};
                const skills = profile.skills || profile.matched_skills || [];
                return (
                  <article className="rs-source-profile-card attached" key={candidate.id}>
                    <div className="rs-source-profile-main">
                      <span className="rs-cv-score">{candidate.suitability_score || profile.fit_score || 0}</span>
                      <div>
                        <strong>{candidate.candidate_name || profile.candidate_name || profile.name || "Candidate"}</strong>
                        <small>{candidate.requisition_code || submission.requisition_code || "Pipeline record"} - {profile.location || "Location not captured"}</small>
                      </div>
                    </div>
                    <div className="rs-chip-row">
                      {(Array.isArray(skills) && skills.length ? skills.slice(0, 5) : ["CV available"]).map((skill) => (
                        <span className="rs-chip" key={`${candidate.id}-${skill}`}>{skill}</span>
                      ))}
                    </div>
                    <p>{candidate.recruiter_comments || "This CV is already part of the current Sales handoff packet."}</p>
                  </article>
                );
              }) : (
                <div className="rs-empty-state">
                  No candidate CVs are attached to this packet yet. Add suitable profiles from the queue above.
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function SubmissionSections({ submissions, onSubmitToClient, onSubmitToSales, onReturnToRecruiter, onSubmissionDecision, busyAction, onNavigate, role, queueFilter = "", leavingActionKey = "" }) {
  const isDivisionalManager = role === "Divisional Manager";
  const isSalesRole = role === "Sales - Business Development Manager";
  const isRecruiter = role === "Recruiter";
  const [detailState, setDetailState] = useState({ id: null, loading: false, error: "", detail: null });
  const [sourceState, setSourceState] = useState({ id: null, loading: false, error: "", detail: null });
  const [sourceAddState, setSourceAddState] = useState({ applicationId: null, error: "" });
  const salesSubmissions = queueFilter === "shortlists"
    ? submissions.filter((item) => String(item.status || "").toLowerCase().includes("shortlist"))
    : submissions;
  const openSubmissionDetail = async (submission) => {
    if (!submission?.id) return;
    setDetailState({ id: submission.id, loading: true, error: "", detail: null });
    try {
      const detail = await getRecruitmentServicesSubmission(submission.id);
      setDetailState({ id: submission.id, loading: false, error: "", detail });
    } catch (err) {
      setDetailState({ id: submission.id, loading: false, error: err?.message || "Could not open submission packet.", detail: null });
    }
  };
  const closeSubmissionDetail = () => setDetailState({ id: null, loading: false, error: "", detail: null });
  const openSourceProfiles = async (submission) => {
    if (!submission?.id) return;
    setSourceState({ id: submission.id, loading: true, error: "", detail: null });
    try {
      const detail = await getRecruitmentServicesSubmission(submission.id);
      setSourceState({ id: submission.id, loading: false, error: "", detail });
    } catch (err) {
      setSourceState({ id: submission.id, loading: false, error: err?.message || "Could not load available candidate profiles.", detail: null });
    }
  };
  const closeSourceProfiles = () => setSourceState({ id: null, loading: false, error: "", detail: null });
  const addSourceCandidate = async (candidate) => {
    if (!sourceState.id || !candidate?.application_id) return;
    setSourceAddState({ applicationId: candidate.application_id, error: "" });
    try {
      await addRecruitmentServicesSubmissionCandidate(sourceState.id, {
        application_id: candidate.application_id,
        notes: `Added ${candidate.candidate_name || "candidate"} from the suitable candidate queue.`
      });
      const detail = await getRecruitmentServicesSubmission(sourceState.id);
      setSourceState({ id: sourceState.id, loading: false, error: "", detail });
      setSourceAddState({ applicationId: null, error: "" });
    } catch (err) {
      setSourceAddState({ applicationId: null, error: err?.message || "Could not add candidate to this packet." });
    }
  };
  return (
    <>
      <InfoPanel
        eyebrow={isRecruiter ? "Sales handoff" : "Client review"}
        title={isDivisionalManager ? "DM shortlist and client review workflow" : isSalesRole ? "Sales shortlist handoff queue" : isRecruiter ? "Sales Handoff" : "Shortlist and client review workflow"}
        action={<button className="rs-action-button" type="button" onClick={() => onNavigate?.("candidates")}>Open candidate directory</button>}
      >
        <p>{isDivisionalManager
          ? "Client submission batches package selected internal applications into a client-facing review set. The Divisional Manager can review skills match, experience, salary, notice period, and client expectations before the profiles move to client review."
          : isSalesRole
            ? "Client submission batches from recruiter handoff. Sales can either send the recruiter-approved packet to the client or send it back to recruiter for further improvement."
            : isRecruiter
              ? "Recruiter batches package screened profiles for Sales review. Sales validates client fit and forwards approved profiles to the client after the handoff."
              : "Client submission batches package selected internal applications into a client-facing review set. Review skills match, experience, salary, notice period, and client expectations before the profiles move to client review."}</p>
      </InfoPanel>

      <section className="panel rs-panel rs-submissions-panel">
        <div className="rs-foundation-grid rs-submission-grid">
          <FoundationColumn title={queueFilter === "shortlists" ? "Client shortlist decisions" : isSalesRole ? "Sales handoff batches" : isRecruiter ? "Ready to forward to Sales" : "Client review batches"} eyebrow="Sourcing delivery" records={salesSubmissions} emptyText={queueFilter === "shortlists" ? "No client shortlist records are available yet." : isSalesRole ? "No recruiter handoff batches are waiting for Sales review yet." : isRecruiter ? "No reviewed CV batches are waiting for Sales handoff yet." : "No client submission batches have been created yet."}>
            {(submission) => {
              const status = String(submission.status || "").toLowerCase();
              const isAwaitingSalesApproval = status === "recruiter approved submission" || status === "submitted to sales" || status === "sales review";
              const isSalesApproved = status === "sales approved";
              const canSalesRoute = isAwaitingSalesApproval || isSalesApproved;
              const isSubmitToSalesDisabled = busyAction === actionKey("submission", submission.id, "submit-to-sales");
              const isSubmitToClientDisabled = busyAction === actionKey("submission", submission.id, "submit-to-client");
              const isReturnDisabled = busyAction === actionKey("submission", submission.id, "return-to-recruiter");
              const canSubmitToSales = !["recruiter approved submission", "sales approved", "submitted to sales", "sales review"].includes(status);
              return (
                <article
                  className={`rs-foundation-record rs-action-record rs-submission-open-card${recordIsLeaving(leavingActionKey, "submission", submission.id) ? " rs-queue-card-leaving" : ""}`}
                  key={submission.id}
                  onClick={() => openSubmissionDetail(submission)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openSubmissionDetail(submission);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  title="Open full submission details"
                >
                  <strong>{submission.title}</strong>
                  <span>{submission.submission_code} - {submission.requirement_code || "Requirement"} - {submission.candidate_count || 0} profile{submission.candidate_count === 1 ? "" : "s"}</span>
                  <div className="rs-chip-row">
                    <span className="rs-chip">{submission.service_client_name || "Client"}</span>
                    <span className="rs-chip">{submission.requisition_code || "No requisition code"}</span>
                    {isAwaitingSalesApproval && (
                      <span className="rs-chip">Submitted by Recruiter{submission.submitted_by_name ? `: ${submission.submitted_by_name}` : ""}</span>
                    )}
                  </div>
                  <StatusPill value={submission.status} />
                  <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                    <ConnectedRecordActions
                      records={serviceSubmissionConnections(submission)}
                      onNavigate={onNavigate}
                    />
                  </div>
                  <div className="rs-record-actions" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                    <button className="rs-action-button rs-small" type="button" onClick={() => openSubmissionDetail(submission)}>
                      <ClipboardList size={16} />
                      View details
                    </button>
                    {isSalesRole ? (
                      <>
                        <button
                          className="rs-action-button rs-small rs-primary-action"
                          disabled={!canSalesRoute || isSubmitToClientDisabled}
                          onClick={() => onSubmitToClient(submission)}
                          type="button"
                          title={canSalesRoute ? "Send this packet to the client." : "Waiting for a Sales-ready submission status."}
                        >
                          <Send size={16} />
                          Send to client
                        </button>
                        <button data-action-tone="return"
                          className="rs-action-button rs-small"
                          disabled={!isAwaitingSalesApproval || isReturnDisabled}
                          onClick={() => onReturnToRecruiter?.(submission)}
                          type="button"
                          title={isAwaitingSalesApproval ? "Return this packet to recruiter for further improvement." : "Only recruiter handoff submissions can be returned for improvement."}
                        >
                          <RefreshCw size={16} />
                          Send back to recruiter
                        </button>
                      </>
                    ) : isRecruiter ? (
                      <>
                        <button
                          className="rs-action-button rs-small"
                          onClick={() => openSourceProfiles(submission)}
                          type="button"
                        >
                          <BriefcaseBusiness size={16} />
                          Source more profiles
                        </button>
                        <button
                          className="rs-action-button rs-small rs-primary-action"
                          disabled={isSubmitToSalesDisabled || !submission.assignment_id || !canSubmitToSales}
                          onClick={() => onSubmitToSales(submission)}
                          title={!submission.assignment_id ? "This submission is not linked to a recruiter assignment yet." : !canSubmitToSales ? "This packet has already been forwarded to Sales." : "Forward this reviewed packet to Sales."}
                          type="button"
                        >
                          <Send size={16} />
                          Submit to Sales
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="rs-action-button rs-small rs-primary-action"
                          disabled={isSubmitToClientDisabled}
                          onClick={() => onSubmitToClient(submission)}
                          type="button"
                        >
                          <Send size={16} />
                          {isDivisionalManager ? "DM forward to client" : "Submit to client"}
                        </button>
                        {["Shortlist", "Request Interview", "Request More Profiles"].map((decision) => (
                          <button
                            className="rs-action-button rs-small"
                            disabled={busyAction === actionKey("submission", submission.id, decision)}
                            key={decision}
                            onClick={() => onSubmissionDecision(submission, decision)}
                            type="button"
                          >
                            {decision}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </article>
              );
            }}
          </FoundationColumn>
        </div>
      </section>
      <SubmissionDetailDialog
        detail={detailState.detail}
        error={detailState.error}
        loading={detailState.loading}
        onClose={closeSubmissionDetail}
        role={role}
      />
      <SourceProfilesDialog
        actionError={sourceAddState.error}
        addingApplicationId={sourceAddState.applicationId}
        detail={sourceState.detail}
        error={sourceState.error}
        loading={sourceState.loading}
        onAddCandidate={addSourceCandidate}
        onClose={closeSourceProfiles}
      />
    </>
  );
}

function FinanceCreateForm({ placement, type, busyAction, onCancel, onCreateBilling, onCreateInvoice, role }) {
  const isSalesRole = role === "Sales - Business Development Manager";
  const today = new Date().toISOString().slice(0, 10);
  const [billingContactName, setBillingContactName] = useState("Client Finance Contact");
  const [billingContactEmail, setBillingContactEmail] = useState("client.finance@example.com");
  const [purchaseOrderRef, setPurchaseOrderRef] = useState(`PO-${placement.placement_code || placement.id}`);
  const [notes, setNotes] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [taxAmount, setTaxAmount] = useState(0);
  const isBilling = type === "billing";
  const isAffiliatePlacement = placement.service_client_type === "Affiliate Company";
  const busyKey = isBilling ? actionKey("billing", placement.id) : actionKey("invoice", placement.id);
  const canSubmit = billingContactName.trim() && billingContactEmail.trim() && (isBilling || invoiceDate);

  const billingPayload = {
    billing_contact_name: billingContactName.trim(),
    billing_contact_email: billingContactEmail.trim(),
    purchase_order_ref: purchaseOrderRef.trim(),
    notes: notes.trim() || `Prepared from placement ${placement.placement_code || placement.id}.`,
    metadata: {
      source: "client_services_ui",
      placement_code: placement.placement_code,
      candidate_name: placement.candidate_name,
      client_type: placement.service_client_type || "Corporate Client",
      finance_path: isAffiliatePlacement ? "affiliate_chargeback_sla" : "corporate_billing_collection",
      internal_chargeback: isAffiliatePlacement
    }
  };

  return (
    <div className="rs-finance-create-form">
      <div className="rs-form-mini-header">
        <span className="rs-eyebrow">{isSalesRole ? "Finance handoff" : isAffiliatePlacement ? "Affiliate finance result" : isBilling ? "Billing instruction" : "Invoice issue"}</span>
        <strong>{isSalesRole ? "Notify Finance after verified joining" : isAffiliatePlacement ? (isBilling ? "Create chargeback / SLA result" : "Issue optional internal invoice") : isBilling ? "Create billing instruction" : "Issue service invoice"}</strong>
      </div>
      <label>
        Billing contact
        <input value={billingContactName} onChange={(event) => setBillingContactName(event.target.value)} />
      </label>
      <label>
        Billing email
        <input type="email" value={billingContactEmail} onChange={(event) => setBillingContactEmail(event.target.value)} />
      </label>
      <label>
        PO reference
        <input value={purchaseOrderRef} onChange={(event) => setPurchaseOrderRef(event.target.value)} />
      </label>
      {!isBilling && (
        <>
          <label>
            Invoice date
            <input type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} />
          </label>
          <label>
            Tax amount
            <input min="0" type="number" value={taxAmount} onChange={(event) => setTaxAmount(event.target.value)} />
          </label>
        </>
      )}
      <label className="rs-finance-wide-field">
        Notes
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Add billing instructions, invoice context, or finance notes." />
      </label>
      <div className="rs-record-actions rs-finance-wide-field">
        <button
          className="rs-action-button rs-small"
          disabled={!canSubmit || busyAction === busyKey}
          onClick={() => {
            if (isBilling) onCreateBilling(placement, billingPayload);
            else onCreateInvoice(placement, {
              ...billingPayload,
              invoice_date: invoiceDate,
              tax_amount: Number(taxAmount || 0),
              metadata: {
                ...billingPayload.metadata,
                invoice_notes: notes.trim()
              }
            });
          }}
          type="button"
        >
          {busyAction === busyKey ? "Creating..." : isSalesRole ? "Send Finance notification" : isAffiliatePlacement ? (isBilling ? "Create chargeback result" : "Issue internal invoice") : isBilling ? "Create instruction" : "Issue invoice"}
        </button>
        <button className="rs-action-button rs-small" onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
    </div>
  );
}

function InvoiceActionForm({ invoice, type, busyAction, onCancel, onInvoiceAction, onRecordPayment }) {
  const today = new Date().toISOString().slice(0, 10);
  const balance = Number(invoice.balance_due || 0);
  const [reason, setReason] = useState(type === "submit" ? "Invoice submitted to client finance for processing." : "Client finance acknowledged invoice receipt.");
  const [notes, setNotes] = useState("");
  const [amount, setAmount] = useState(balance || Number(invoice.total_amount || 0));
  const [receivedOn, setReceivedOn] = useState(today);
  const [paymentReference, setPaymentReference] = useState(`PAY-${invoice.invoice_number || invoice.id}-${Date.now().toString().slice(-5)}`);
  const [method, setMethod] = useState("bank_transfer");
  const isPayment = type === "payment";
  const busyKey = isPayment ? actionKey("payment", invoice.id) : actionKey("invoice-action", invoice.id, type);
  const title = isPayment ? "Record payment" : type === "submit" ? "Submit invoice" : "Acknowledge invoice";
  const canSubmit = isPayment
    ? Number(amount || 0) > 0 && Number(amount || 0) <= balance && paymentReference.trim() && receivedOn
    : reason.trim();

  return (
    <div className="rs-finance-create-form">
      <div className="rs-form-mini-header">
        <span className="rs-eyebrow">Invoice action</span>
        <strong>{title}</strong>
      </div>
      {isPayment ? (
        <>
          <label>
            Amount
            <input min="1" max={balance || undefined} type="number" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </label>
          <label>
            Received on
            <input type="date" value={receivedOn} onChange={(event) => setReceivedOn(event.target.value)} />
          </label>
          <label>
            Payment reference
            <input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} />
          </label>
          <label>
            Method
            <select value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="bank_transfer">Bank transfer</option>
              <option value="card">Card</option>
              <option value="cheque">Cheque</option>
              <option value="cash">Cash</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </label>
        </>
      ) : (
        <label className="rs-finance-wide-field">
          Reason
          <input value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
      )}
      <label className="rs-finance-wide-field">
        Notes
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Add finance notes for this action." />
      </label>
      <div className="rs-record-actions rs-finance-wide-field">
        <button
          className="rs-action-button rs-small"
          disabled={!canSubmit || busyAction === busyKey}
          onClick={() => {
            if (isPayment) {
              onRecordPayment(invoice, {
                amount: Number(amount || 0),
                received_on: receivedOn,
                payment_reference: paymentReference.trim(),
                method,
                notes: notes.trim() || "Payment recorded from Client Services placement finance."
              });
            } else {
              onInvoiceAction(invoice, type, {
                reason: reason.trim(),
                notes: notes.trim() || `Invoice ${type} from Placement Finance.`,
                metadata: { source: "client_services_ui", module: "placement_finance" }
              });
            }
          }}
          type="button"
        >
          {busyAction === busyKey ? "Saving..." : title}
        </button>
        <button className="rs-action-button rs-small" onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
    </div>
  );
}

function FinanceSections({ placements, invoices, onCreateBilling, onCreateInvoice, onInvoiceAction, onRecordPayment, busyAction, onNavigate, role, queueFilter = "", leavingActionKey = "" }) {
  const isDivisionalManager = role === "Divisional Manager";
  const isSalesRole = role === "Sales - Business Development Manager";
  const [activeCreate, setActiveCreate] = useState(null);
  const [activeInvoiceAction, setActiveInvoiceAction] = useState(null);
  const invoiceStatus = (invoice) => String(invoice.status || "").toLowerCase();
  const today = new Date().toISOString().slice(0, 10);
  const filteredPlacements = queueFilter === "billing-ready"
    ? placements.filter((placement) => {
        const status = String(placement.status || placement.billing_status || "").toLowerCase();
        return status.includes("billing eligible") || status.includes("billing ready") || status.includes("ready");
      })
    : placements;
  const filteredInvoices = queueFilter === "collections-risk"
    ? invoices.filter((invoice) => {
        const status = invoiceStatus(invoice);
        return status.includes("overdue") || status.includes("blocked") || (invoice.due_date && invoice.due_date < today && !["paid", "cancelled", "canceled", "written off"].includes(status));
      })
    : queueFilter === "revenue"
      ? invoices.filter((invoice) => invoiceStatus(invoice).includes("paid") || Number(invoice.balance_due || 0) <= 0)
      : queueFilter === "open-invoices"
        ? invoices.filter((invoice) => !["paid", "cancelled", "canceled", "written off"].includes(invoiceStatus(invoice)))
        : invoices;
  const showPlacements = !queueFilter || queueFilter === "billing-ready";
  const showInvoices = !queueFilter || ["open-invoices", "collections-risk", "revenue"].includes(queueFilter);

  return (
    <>
      <InfoPanel
        eyebrow="Commercial control"
        title={isSalesRole ? "Placement joining and Finance notification" : "Placement, invoice, and collections lifecycle"}
        action={<button className="rs-action-button" type="button" onClick={() => onNavigate?.("offers")}>Open offers</button>}
      >
        <p>{isSalesRole
          ? "Sales uses this module after joining is verified to notify Finance with placement and commercial evidence. Invoice approval, invoice issuance, payments, and collections stay outside the Sales role."
          : "Placement finance starts once a client-service candidate has joined or becomes billing eligible. The module calculates fees from the client contract, prepares billing instructions, issues service invoices, records payments, and highlights overdue balances for collections follow-up."}</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <div className="rs-foundation-grid rs-two-column">
          {showPlacements && <FoundationColumn title="Placed candidates" eyebrow="Billing trigger" records={filteredPlacements} emptyText="No service placements are billing-ready yet.">
            {(placement) => {
              const isAffiliatePlacement = placement.service_client_type === "Affiliate Company";
              return (
              <article className={`rs-foundation-record rs-action-record${recordIsLeaving(leavingActionKey, "placement", placement.id) ? " rs-queue-card-leaving" : ""}`} key={placement.id}>
                <strong>{placement.candidate_name || "Placed candidate"}</strong>
                <span>{placement.placement_code} - {placement.requirement_title || "Requirement"} - joined {placement.joined_on || "not set"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{formatCurrency(placement.billable_amount, placement.currency || "AED")}</span>
                  <span className="rs-chip">{placement.application_stage || "Application linked"}</span>
                  <span className="rs-chip">{isAffiliatePlacement ? "Affiliate chargeback" : "Corporate billing"}</span>
                </div>
                <StatusPill value={placement.status} />
                <p className="rs-record-note">
                  {isAffiliatePlacement
                    ? "Affiliate joined path: create an internal chargeback/SLA result, then issue an optional internal invoice if needed."
                    : isSalesRole
                      ? "Corporate joined path: verify joining and commercial evidence, then notify Finance. Finance owns invoice approval, issuance, payment, and collections."
                    : isDivisionalManager
                      ? "Corporate joined path: DM approves the invoice trigger, confirms commercial terms, issues invoice, records payment, and moves overdue items into collections."
                      : "Corporate joined path: approve the invoice trigger, confirm commercial terms, issue invoice, record payment, and move overdue items into collections."}
                </p>
                <ConnectedRecordActions
                  records={servicePlacementConnections(placement)}
                  onNavigate={onNavigate}
                />
                <div className="rs-record-actions">
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("billing", placement.id)}
                    data-action-tone={isSalesRole ? "navigate" : "approve"}
                    onClick={() => setActiveCreate({ type: "billing", placementId: placement.id })}
                    type="button"
                  >
                    {isAffiliatePlacement
                      ? isDivisionalManager ? "DM approve chargeback" : isSalesRole ? "Notify Finance" : "Approve chargeback"
                      : isDivisionalManager ? "DM approve invoice trigger" : isSalesRole ? "Notify Finance" : "Approve invoice trigger"}
                  </button>
                  {!isSalesRole && (
                    <button
                      className="rs-action-button rs-small"
                      disabled={busyAction === actionKey("invoice", placement.id)}
                      data-action-tone="approve"
                      onClick={() => setActiveCreate({ type: "invoice", placementId: placement.id })}
                      type="button"
                    >
                      {isAffiliatePlacement ? "Issue internal invoice" : "Issue invoice"}
                    </button>
                  )}
                </div>
                {activeCreate?.placementId === placement.id && (
                  <FinanceCreateForm
                    busyAction={busyAction}
                    onCancel={() => setActiveCreate(null)}
                    onCreateBilling={(item, payload) => {
                      onCreateBilling(item, payload);
                      setActiveCreate(null);
                    }}
                    onCreateInvoice={(item, payload) => {
                      onCreateInvoice(item, payload);
                      setActiveCreate(null);
                    }}
                    placement={placement}
                    type={activeCreate.type}
                  />
                )}
              </article>
              );
            }}
          </FoundationColumn>}
          {showInvoices && <FoundationColumn title={queueFilter === "collections-risk" ? "Collections risk" : queueFilter === "revenue" ? "Collected revenue" : "Service invoices"} eyebrow="Collections" records={filteredInvoices} emptyText={queueFilter === "collections-risk" ? "No overdue or blocked invoices are in this queue." : queueFilter === "revenue" ? "No paid invoices are in this queue." : "No placement invoices have been issued yet."}>
            {(invoice) => {
              const status = String(invoice.status || "");
              const balance = Number(invoice.balance_due || 0);
              const paymentStarted = ["Paid", "Partially Paid"].includes(status) || balance <= 0;
              const canSubmit = !["Submitted", "Acknowledged", "Paid", "Partially Paid"].includes(status);
              const canAcknowledge = ["Issued", "Submitted"].includes(status);
              const canPay = balance > 0;
              return (
                <article className={`rs-foundation-record rs-action-record${recordIsLeaving(leavingActionKey, "invoice", invoice.id) ? " rs-queue-card-leaving" : ""}`} key={invoice.id}>
                  <strong>{invoice.invoice_number}</strong>
                  <span>{formatCurrency(invoice.total_amount, invoice.currency)} - due {invoice.due_date || "not set"}</span>
                  <div className="rs-chip-row">
                    <span className="rs-chip">Paid {Number(invoice.amount_paid || 0).toLocaleString()}</span>
                    <span className="rs-chip">Balance {balance.toLocaleString()}</span>
                  </div>
                  <StatusPill value={invoice.status} />
                  {paymentStarted && (
                    <p className="rs-record-note">
                      {status === "Paid" || balance <= 0
                        ? "Payment is complete. No further invoice workflow action is required."
                        : "Payment has started, so submit and acknowledge are locked."}
                    </p>
                  )}
                  <div className="rs-record-actions">
                    <button
                      className="rs-action-button rs-small"
                      disabled={!canSubmit || busyAction === actionKey("invoice-action", invoice.id, "submit")}
                      onClick={() => setActiveInvoiceAction({ type: "submit", invoiceId: invoice.id })}
                      title={!canSubmit ? "Invoice has already moved past submit." : "Open submit invoice form"}
                      type="button"
                    >
                      Submit invoice
                    </button>
                    <button
                      className="rs-action-button rs-small"
                      disabled={!canAcknowledge || busyAction === actionKey("invoice-action", invoice.id, "acknowledge")}
                      onClick={() => setActiveInvoiceAction({ type: "acknowledge", invoiceId: invoice.id })}
                      title={!canAcknowledge ? "Only issued or submitted invoices can be acknowledged." : "Open acknowledgement form"}
                      type="button"
                    >
                      Acknowledge
                    </button>
                    <button
                      className="rs-action-button rs-small"
                      disabled={!canPay || busyAction === actionKey("payment", invoice.id)}
                      onClick={() => setActiveInvoiceAction({ type: "payment", invoiceId: invoice.id })}
                      title={!canPay ? "Invoice balance is already paid." : "Open payment form"}
                      type="button"
                    >
                      Record payment
                    </button>
                  </div>
                  {activeInvoiceAction?.invoiceId === invoice.id && (
                    <InvoiceActionForm
                      busyAction={busyAction}
                      invoice={invoice}
                      onCancel={() => setActiveInvoiceAction(null)}
                      onInvoiceAction={(item, action, payload) => {
                        onInvoiceAction(item, action, payload);
                        setActiveInvoiceAction(null);
                      }}
                      onRecordPayment={(item, payload) => {
                        onRecordPayment(item, payload);
                        setActiveInvoiceAction(null);
                      }}
                      type={activeInvoiceAction.type}
                    />
                  )}
                </article>
              );
            }}
          </FoundationColumn>}
        </div>
      </section>
    </>
  );
}

export default function RecruitmentServicesDashboard({
  section = "recruitment-services",
  role = "Admin",
  onNavigate,
  status,
  dashboard,
  foundation = emptyFoundation,
  assignmentOptions = [],
  requisitions = [],
  loading,
  error,
  onRefresh
}) {
  const [busyAction, setBusyAction] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionResult, setActionResult] = useState(null);
  const [leavingActionKey, setLeavingActionKey] = useState("");
  const [metricQueueFilter, setMetricQueueFilter] = useState("");
  const actionErrorRef = useRef(null);
  const disabled = status && !status.enabled;
  const payload = dashboard || {};
  const summary = payload.summary || {
    active_clients: 0,
    open_service_requirements: 0,
    active_service_assignments: 0,
    unassigned_service_requirements: 0,
    client_submissions: 0,
    client_shortlists: 0,
    placements_ready_for_billing: 0,
    open_service_invoices: 0,
    collections_overdue: 0,
    service_revenue_collected: 0
  };
  const config = activeConfig(section, role);
  const workstreams = payload.workstreams || [];
  const providerStates = payload.provider_states || [];
  const registrationApprovals = foundation.registrationApprovals || [];
  const clients = foundation.clients || [];
  const contracts = foundation.contracts || [];
  const requirements = foundation.requirements || [];
  const assignmentQueue = foundation.assignmentQueue || [];
  const assignments = foundation.assignments || [];
  const submissions = foundation.submissions || [];
  const placements = foundation.placements || [];
  const invoices = foundation.invoices || [];

  const showOverview = section === "recruitment-services";
  const showClientOnboarding = section === "client-onboarding";
  const showClientRegistrationApprovals = section === "client-registration-approvals";
  const showClientAccounts = section === "client-accounts";
  const showRequirements = section === "client-requirements";
  const showAssignments = section === "service-assignments";
  const showSubmissions = section === "client-submissions";
  const showFinance = section === "placement-finance";

  useEffect(() => {
    if (!actionError || !actionErrorRef.current) return;
    actionErrorRef.current.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [actionError]);

  const handleMetricSelect = (metric) => {
    const targetSection = metric?.targetSection || section;
    setMetricQueueFilter(metric?.queueFilter || "");
    if (targetSection && targetSection !== section) onNavigate?.(targetSection);
  };
  const handleTabNavigate = (target) => {
    setMetricQueueFilter("");
    onNavigate?.(target);
  };

  const runAction = async (key, successMessage, runner) => {
    setBusyAction(key);
    setLeavingActionKey("");
    setActionMessage("");
    setActionError("");
    setActionResult(null);
    try {
      const result = await runner();
      setLeavingActionKey(key);
      setActionMessage(successMessage);
      setActionResult({ title: successMessage, payload: result || {}, at: new Date().toISOString() });
      setLeavingActionKey("");
      Promise.resolve(onRefresh?.()).catch(() => {
        // The mutation succeeded; a later focus/interval reconciliation can retry
        // if this non-blocking view refresh is temporarily unavailable.
      });
      window.setTimeout(() => setActionMessage(""), 2400);
      return result;
    } catch (err) {
      setLeavingActionKey("");
      setActionError(err.message || "The workflow action could not be completed.");
      setActionResult(null);
    } finally {
      setBusyAction("");
    }
    return null;
  };

  const handleClientAction = (client, action, payload = null) => {
    const actionLabels = {
      verify: "prerequisites verified",
      approve: "account approved",
      reject: "account rejected",
      suspend: "account suspended",
      reinstate: "account reinstated",
      "commercial-ready": "commercial readiness confirmed",
      "internal-policy-ready": "internal policy readiness confirmed",
      "ask-clarification": "clarification requested"
    };
    runAction(
      actionKey("client", client.id, action),
      `${client.name} ${actionLabels[action] || "updated"}.`,
      () => runRecruitmentServicesClientAction(client.id, action, payload || {
        reason: `Client ${actionLabels[action] || action} from the Client Services workspace.`,
        metadata: {
          source: "client_services_ui",
          module: "client_accounts",
          client_type: client.client_type || "Corporate Client"
        }
      })
    );
  };

  const handleContractUpdate = (contract, payload) => {
    return runAction(
      actionKey("contract", contract.id, "update"),
      `${contract.contract_code} commercial readiness saved.`,
      () => updateRecruitmentServicesContract(contract.id, payload)
    );
  };
  const handleContractSend = (contract) => {
    if (contract?.terms?.commercially_ready !== true) {
      setActionMessage("");
      setActionResult(null);
      setActionError("Contract is not ready.");
      return Promise.resolve(null);
    }
    return runAction(
      actionKey("contract", contract.id, "send-to-client"),
      `${contract.contract_code} sent to client for review.`,
      () => sendRecruitmentServicesContractToClient(contract.id, {
        reason: "Commercially ready contract sent to client for review.",
        notes: "Client must accept the fee model, payment terms, replacement window, and billing rules from the client dashboard."
      })
    );
  };

  const handleRequirementAction = (requirement, action, options = {}) => {
    const messages = {
      submit: "submitted for sales review",
      "sales-approve": "approved for recruiter delivery",
      clarification: "sent back for client clarification",
      analyze: "analyzed for delivery feasibility"
    };
    const reasons = {
      submit: "Client requirement submitted with commercial, sponsor, and delivery prerequisites for review.",
      "sales-approve": "Sales and commercial readiness approved; requirement can move to recruiter assignment.",
      clarification: options.note || "Client clarification is required before ACME Global Hub commits recruiter delivery capacity.",
      analyze: "Requirement analyzed for sourcing feasibility, duplicate demand risk, and next best action."
    };
    const analysisTab = action === "analyze" ? openRequirementAnalysisTab(requirement) : null;
    runAction(
      actionKey("requirement", requirement.id, action),
      `${requirement.requirement_code} ${messages[action] || "updated"}.`,
      () => runRecruitmentServicesRequirementAction(requirement.id, action, {
        ...(action === "clarification"
          ? {
            email: options.email || "",
            subject: `${requirement.requirement_code} clarification request`,
            attachment: options.attachment || null
          }
          : {}),
        reason: reasons[action],
        notes: action === "clarification"
          ? `Clarification email prepared for ${options.email || "client contact"}. ${options.note || ""}`.trim()
          : "Workflow gate triggered from the Client Services workspace.",
        metadata: {
          source: "client_services_ui",
          module: "client_requirements",
          client_name: requirement.service_client_name,
          ...(action === "clarification"
            ? {
              clarification_email: {
                to: options.email || "",
                subject: `${requirement.requirement_code} clarification request`,
                note: options.note || "",
                attachment: options.attachment || null,
                delivery_channel: "email",
                prepared_at: new Date().toISOString()
              }
            }
            : {})
        }
      })
    ).then((result) => {
      if (action === "analyze") {
        renderRequirementAnalysisTab(
          analysisTab,
          requirement,
          result,
          result ? null : new Error("The analysis action could not be completed.")
        );
      }
      if (action === "clarification" && result?.delivery) {
        const status = result.delivery.status || "queued";
        const destination = result.clarification?.to || options.email || "client contact";
        setActionMessage(`Clarification sent to ${destination}; it is also visible in the client's dashboard (${status}).`);
        window.setTimeout(() => setActionMessage(""), 3200);
      }
    });
  };

  const handleReviewRequirement = (requirement, decision, payload = {}) => {
    const reason = payload.reason || (decision === "Approve"
          ? "DM has approved scope, priority, and delivery readiness. Move this requirement to the Sales approval queue."
      : decision === "Reject"
        ? "Requirement is on hold until the client corrects scope, commercial terms, or operating prerequisites."
        : "Client clarification is required before ACME Global Hub commits recruiter delivery capacity.");
    runAction(
      actionKey("review", requirement.id, decision),
      decision === "Approve"
        ? `Requisition ${requirement.requirement_code} has been approved by DM and moved to the Sales approval queue.`
        : `${requirement.requirement_code} review recorded: ${decision}.`,
      () => reviewRecruitmentServicesRequirement(requirement.id, {
        decision,
        reason,
        notes: payload.notes || "DM review captured from the Client Services workspace.",
        metadata: { source: "client_services_ui", module: section }
      })
    );
  };

  const handleAssignRequirement = (requirement, payload, destination = "assignment") => {
    const selectedRecruiter = assignmentOptions.find((user) => Number(user.id) === Number(payload.primary_recruiter_id));
    const recruiterName = selectedRecruiter?.full_name || "the selected recruiter";
    runAction(
      actionKey("assign", requirement.id),
      `${requirement.requirement_code} assigned to ${recruiterName}.`,
      async () => {
        const resolvedRequisitionId = payload.requisition_id || requirement.requisition_id;
        if (!requirement.requisition_id && resolvedRequisitionId) {
          await updateRecruitmentServicesRequirement(requirement.id, { requisition_id: Number(resolvedRequisitionId) });
        }
        const { requisition_id: _requisitionId, ...assignmentPayload } = payload;
        return assignRecruitmentServicesRequirement(requirement.id, assignmentPayload);
      }
    ).then((result) => {
      if (!result || destination === "stay") return;
      const assignmentId = result.assignment?.id || result.last_action?.id;
      const requisitionId = result.requirement?.requisition_id || payload.requisition_id || requirement.requisition_id;
      const destinationRoutes = {
        assignment: assignmentId ? `/app/service-assignments/${assignmentId}` : "/app/service-assignments",
        planner: "/app/planner",
        requisition: requisitionId ? `/app/requisitions/${requisitionId}` : "/app/requisitions"
      };
      onNavigate?.(destinationRoutes[destination] || destinationRoutes.assignment);
    });
  };

  const handleLinkRequirement = (requirement, requisitionId) => {
    runAction(
      actionKey("link-requisition", requirement.id),
      `${requirement.requirement_code} linked to internal requisition.`,
      () => updateRecruitmentServicesRequirement(requirement.id, { requisition_id: Number(requisitionId) })
    );
  };

  const handleAssignmentWorkflowAction = (assignment, action, payload = {}) => {
    const labels = {
      accept: "accepted",
      "start-recruitment": "moved to recruitment started",
      "raise-query": "sent back for Sales clarification",
      "submit-to-sales": "submitted to Sales review",
      "schedule-interviews": "scheduled interview slots for reviewed candidates",
      "mark-joined": "joining confirmed",
      "replacement-required": "flagged for replacement sourcing"
    };
    const assignmentLabel = assignment.requirement_code || assignment.requirement_title || "Assignment";
    return runAction(
      actionKey("assignment-workflow", assignment.id, action),
      `${assignmentLabel} ${labels[action] || "updated"}.`,
      () => runRecruitmentServicesAssignmentAction(assignment.id, action, {
        reason: payload.reason || `Recruiter workflow action ${action} recorded from the assignment workspace.`,
        notes: payload.notes || "Recruiter workflow movement captured from the Client Services assignment workspace.",
        interviewDate: payload.interviewDate,
        interviewMode: payload.interviewMode,
        interview_date: payload.interview_date,
        interview_mode: payload.interview_mode,
        duration_minutes: payload.duration_minutes,
        candidate_ids: payload.candidate_ids,
        application_ids: payload.application_ids,
        panelist_user_ids: payload.panelist_user_ids,
        metadata: {
          source: "assignment_workspace",
          module: "service_assignments",
          requirement_code: assignment.requirement_code || "",
          requisition_code: assignment.requisition_code || "",
          ...(payload.metadata || {})
        }
      })
    );
  };

  const handleReturnAssignmentToQueue = (assignment) => runAction(
    actionKey("return-assignment", assignment.id),
    `${assignment.requirement_code || assignment.requirement_title || "Assignment"} moved back to the waiting-for-assignment queue.`,
    () => returnRecruitmentServicesAssignmentToQueue(assignment.id, {
      reason: "Delivery manager returned the active service assignment to the unassigned queue.",
      metadata: {
        source: "client_services_ui",
        module: "service_assignments"
      }
    })
  );

  const handleSubmissionDecision = (submission, decision) => {
    const actionByDecision = {
      Shortlist: "shortlist",
      Reject: "reject",
      Hold: "hold",
      "Request Interview": "request-interview",
      "Request More Profiles": "request-more-profiles"
    };
    runAction(
      actionKey("submission", submission.id, decision),
      `${submission.submission_code} client decision recorded: ${decision}.`,
      async () => {
        const detail = await getRecruitmentServicesSubmission(submission.id);
        const candidate = (detail.candidates || []).find((item) => !item.decision_at && item.application_id) || (detail.candidates || []).find((item) => item.application_id);
        if (!candidate?.application_id) throw new Error("No submitted candidate application is available for this client decision.");
        return runRecruitmentServicesSubmissionAction(submission.id, actionByDecision[decision] || "shortlist", {
          application_id: candidate.application_id,
          reason: decision === "Shortlist"
            ? "Client shortlisted this profile for the next delivery step."
            : decision === "Request Interview"
              ? "Client requested interview scheduling for this submitted profile."
              : "Client requested additional profiles against the same requirement.",
          comments: `Decision applied to ${candidate.candidate_name || "submitted candidate"} from the Client Services workspace.`,
          metadata: { source: "client_services_ui", candidate_id: candidate.candidate_id }
        });
      }
    ).then((result) => {
      const movement = result?.movement;
      if (!movement) return;
      const destination = movement.to_stage || movement.application_status || "the client workflow";
      const nextStep = movement.next_step || "Recruiter follow-up task has been created.";
      setActionMessage(`${movement.candidate_name || "Candidate"} moved to ${destination}. ${nextStep}`);
      setActionResult({
        title: `${decision} moved ${movement.candidate_name || "candidate"} to ${destination}`,
        payload: result,
        at: new Date().toISOString()
      });
    });
  };

  const handleSubmitToClient = (submission) => {
    runAction(
      actionKey("submission", submission.id, "submit-to-client"),
      `${submission.submission_code} submitted to client portal.`,
      () => submitRecruitmentServicesSubmissionToClient(submission.id, {
        notes: `Submitted ${submission.candidate_count || 0} profile${submission.candidate_count === 1 ? "" : "s"} to ${submission.service_client_name || "the client"} for portal review.`,
        metadata: {
          source: "client_services_ui",
          destination: "client_portal",
          submission_code: submission.submission_code
        }
      })
    ).then((result) => {
      const packet = result?.client_portal_packet;
      const delivery = result?.email_delivery;
      if (packet?.portal_route && packet?.portal_token) {
        const deliveryMessage = delivery?.sent
          ? "Email sent to the client contact."
          : delivery?.skipped
            ? `Packet is ready, but email was skipped (${delivery.reason || "email not configured"}).`
            : delivery?.error
              ? `Packet is ready, but email failed (${delivery.error}).`
              : "Packet is ready for client review.";
        setActionMessage(`${submission.submission_code} profiles have been successfully submitted to the client. ${deliveryMessage} Client decisions will write back to the same candidate pipeline.`);
      }
    });
  };

  const handleSubmitToSales = (submission) => {
    if (!submission.id) return;
    const isRecruiterRole = role === "Recruiter";
    if (isRecruiterRole) {
      if (!submission.assignment_id) {
        setActionError(`${submission.submission_code} is not linked to a recruiter assignment yet.`);
        return;
      }
      const payload = {
        reason: "Recruiter submitted shortlisted profiles to Sales for quality review and client forwarding.",
        notes: `Submission ${submission.submission_code} contains ${submission.candidate_count || 0} profile${submission.candidate_count === 1 ? "" : "s"} for Sales review.`,
        metadata: {
          source: "client_submissions",
          destination: "sales_review",
          submission_id: submission.id,
          assignment_id: submission.assignment_id || null
        }
      };
      runAction(
        actionKey("submission", submission.id, "submit-to-sales"),
        `${submission.submission_code} submitted to Sales.`,
        () => submitRecruitmentServicesSubmissionToSales(submission.id, payload)
      ).then((result) => {
        const movement = result?.submission;
        if (movement) {
          setActionMessage(`${movement.submission_code || submission.submission_code} is now ${movement.status}.`);
          setActionResult({
            title: `Submission routed to sales: ${movement.submission_code || submission.submission_code}`,
            payload: result,
            at: new Date().toISOString()
          });
        }
      });
      return;
    }
    if (!submission.assignment_id) {
      setActionError(`${submission.submission_code} is not linked to a recruiter assignment yet.`);
      return;
    }
    handleAssignmentWorkflowAction(
      {
        id: submission.assignment_id,
        requirement_code: submission.requirement_code,
        requirement_title: submission.requirement_title,
        requisition_code: submission.requisition_code
      },
      "submit-to-sales",
      {
        reason: "DM submitted shortlisted profiles to Sales for quality review and client forwarding.",
        notes: `Submission ${submission.submission_code} contains ${submission.candidate_count || 0} profile${submission.candidate_count === 1 ? "" : "s"} for Sales review.`,
        metadata: {
          source: "client_submissions",
          submission_id: submission.id,
          submission_code: submission.submission_code,
          destination: "sales_review"
        }
      }
    );
  };

  const handleSalesApproveSubmission = (submission) => {
    const submissionStatus = String(submission.status || "").toLowerCase();
    if (submissionStatus !== "recruiter approved submission") {
      setActionError(`${submission.submission_code} must be in recruiter approved state before Sales approval.`);
      return;
    }
    runAction(
      actionKey("submission", submission.id, "sales-approve"),
      `${submission.submission_code} approved by Sales.`,
      () => salesApproveRecruitmentServicesSubmission(submission.id, {
        reason: "Sales approved this recruiter handoff packet for client forwarding.",
        notes: `${submission.submission_code} was approved for client-side delivery by Sales.`,
        metadata: {
          source: "client_services_ui",
          module: "client_submissions",
          requirement_code: submission.requirement_code || null
        }
      })
    ).then((result) => {
      const movement = result?.submission;
      if (movement) {
        setActionMessage(`${movement.submission_code || submission.submission_code} is now ${movement.status}.`);
        setActionResult({
          title: `Sales approved ${movement.submission_code || submission.submission_code}`,
          payload: result,
          at: new Date().toISOString()
        });
      }
    });
  };

  const handleReturnToRecruiter = (submission) => {
    const submissionStatus = String(submission.status || "").toLowerCase();
    if (submissionStatus !== "recruiter approved submission") {
      setActionError(`${submission.submission_code} must be in recruiter approved state before Sales can return it for improvement.`);
      return;
    }
    runAction(
      actionKey("submission", submission.id, "return-to-recruiter"),
      `${submission.submission_code} sent back to recruiter for improvement.`,
      () => returnRecruitmentServicesSubmissionToRecruiter(submission.id, {
        reason: "Sales requested recruiter improvement before this packet can be sent to the client.",
        notes: `${submission.submission_code} needs recruiter improvement on profile quality, notes, fit evidence, or client readiness before forwarding.`,
        metadata: {
          source: "client_services_ui",
          module: "client_submissions",
          requirement_code: submission.requirement_code || null
        }
      })
    ).then((result) => {
      const movement = result?.submission;
      if (movement) {
        setActionMessage(`${movement.submission_code || submission.submission_code} moved back to recruiter improvement.`);
        setActionResult({
          title: `Returned to recruiter: ${movement.submission_code || submission.submission_code}`,
          payload: result,
          at: new Date().toISOString()
        });
      }
    });
  };

  const handleCreateBilling = (placement, payload = {}) => {
    runAction(
      actionKey("billing", placement.id),
      `${placement.placement_code} billing instruction prepared and approved.`,
      async () => {
        let response;
        try {
          response = await createRecruitmentServicesBillingInstruction(placement.id, {
            billing_contact_name: payload.billing_contact_name || "Client Finance Contact",
            billing_contact_email: payload.billing_contact_email || "client.finance@example.com",
            purchase_order_ref: payload.purchase_order_ref || `PO-${placement.placement_code || placement.id}`,
            notes: payload.notes || "Billing instruction generated from Client Services placement finance.",
            metadata: { source: "client_services_ui", ...(payload.metadata || {}) }
          });
        } catch (err) {
          if (!isAlreadyWorkflowError(err, "BILLING_INSTRUCTION_ALREADY_EXISTS")) throw err;
          const detail = await getRecruitmentServicesPlacement(placement.id);
          response = {
            placement: detail.placement,
            billing_instruction: detail.billing_instruction,
            invoice: detail.invoice,
            last_action: { entity: "service_billing_instruction", id: detail.billing_instruction?.id, action: "already_exists" }
          };
        }
        const instruction = response.billing_instruction;
        if (!instruction?.id) throw new Error("Billing instruction could not be created for this placement.");
        let latest = response;
        if (!["Approved", "Converted to Invoice"].includes(instruction.status)) {
          latest = await runRecruitmentServicesBillingInstructionAction(instruction.id, "submit", {
            reason: "Finance submitted the billing instruction for approval from Client Services.",
            metadata: { source: "client_services_ui", placement_id: placement.id }
          });
          latest = await runRecruitmentServicesBillingInstructionAction(instruction.id, "approve", {
            reason: "Finance approved the billing instruction for invoice creation.",
            metadata: { source: "client_services_ui", placement_id: placement.id }
          });
        }
        return latest;
      }
    );
  };

  const handleCreateInvoice = (placement, payload = {}) => {
    runAction(
      actionKey("invoice", placement.id),
      `${placement.placement_code} invoice issued or refreshed.`,
      async () => {
        let detail = await getRecruitmentServicesPlacement(placement.id);
        let instruction = detail.billing_instruction;
        if (!instruction) {
          try {
            const created = await createRecruitmentServicesBillingInstruction(placement.id, {
              billing_contact_name: payload.billing_contact_name || "Client Finance Contact",
              billing_contact_email: payload.billing_contact_email || "client.finance@example.com",
              purchase_order_ref: payload.purchase_order_ref || `PO-${placement.placement_code || placement.id}`,
              notes: payload.notes || "Billing instruction created before invoice issue.",
              metadata: { source: "client_services_ui", ...(payload.metadata || {}) }
            });
            instruction = created.billing_instruction;
          } catch (err) {
            if (!isAlreadyWorkflowError(err, "BILLING_INSTRUCTION_ALREADY_EXISTS")) throw err;
            detail = await getRecruitmentServicesPlacement(placement.id);
            instruction = detail.billing_instruction;
          }
        }
        if (!instruction?.id) throw new Error("A billing instruction is required before issuing an invoice.");
        if (detail.invoice) {
          return {
            placement: detail.placement,
            billing_instruction: instruction,
            invoice: detail.invoice,
            last_action: { entity: "service_invoice", id: detail.invoice.id, action: "already_exists" }
          };
        }
        if (instruction.status !== "Approved" && instruction.status !== "Converted to Invoice") {
          await runRecruitmentServicesBillingInstructionAction(instruction.id, "submit", {
            reason: "Billing instruction submitted automatically before invoice issue.",
            metadata: { source: "client_services_ui", placement_id: placement.id }
          });
          await runRecruitmentServicesBillingInstructionAction(instruction.id, "approve", {
            reason: "Billing instruction approved automatically before invoice issue.",
            metadata: { source: "client_services_ui", placement_id: placement.id }
          });
        }
        try {
          return await createRecruitmentServicesInvoice(instruction.id, {
            invoice_date: payload.invoice_date || new Date().toISOString().slice(0, 10),
            tax_amount: Number(payload.tax_amount || 0),
            metadata: { source: "client_services_ui", ...(payload.metadata || {}) }
          });
        } catch (err) {
          if (!isAlreadyWorkflowError(err, "SERVICE_INVOICE_ALREADY_EXISTS")) throw err;
          const latest = await getRecruitmentServicesPlacement(placement.id);
          return {
            placement: latest.placement,
            billing_instruction: latest.billing_instruction,
            invoice: latest.invoice,
            last_action: { entity: "service_invoice", id: latest.invoice?.id, action: "already_exists" }
          };
        }
      }
    );
  };

  const handleInvoiceAction = (invoice, action, payload = {}) => {
    const labels = {
      submit: "submitted to the client finance queue",
      acknowledge: "acknowledged by client finance"
    };
    runAction(
      actionKey("invoice-action", invoice.id, action),
      `${invoice.invoice_number} ${labels[action] || "updated"}.`,
      () => runRecruitmentServicesInvoiceAction(invoice.id, action, {
        reason: payload.reason || `Invoice ${labels[action] || action} from the Client Services placement finance workspace.`,
        notes: payload.notes || "Workflow gate triggered from Placement Finance.",
        metadata: { source: "client_services_ui", module: "placement_finance", ...(payload.metadata || {}) }
      })
    );
  };

  const handleRecordPayment = (invoice, payload = {}) => {
    const amount = Number(payload.amount || invoice.balance_due || invoice.total_amount || 0);
    runAction(
      actionKey("payment", invoice.id),
      `${invoice.invoice_number} payment recorded.`,
      async () => {
        try {
          return await recordRecruitmentServicesPayment(invoice.id, {
            amount,
            received_on: payload.received_on,
            payment_reference: payload.payment_reference || `PAY-${invoice.invoice_number || invoice.id}-${Date.now().toString().slice(-5)}`,
            method: payload.method || "bank_transfer",
            notes: payload.notes || "Payment recorded from Client Services placement finance."
          });
        } catch (err) {
          if (!isAlreadyWorkflowError(err, "SERVICE_INVOICE_ALREADY_PAID")) throw err;
          const latest = await getRecruitmentServicesInvoices();
          const paidInvoice = (latest.invoices || []).find((item) => String(item.id) === String(invoice.id)) || invoice;
          return {
            invoice: paidInvoice,
            last_action: { entity: "service_invoice", id: invoice.id, action: "already_paid" }
          };
        }
      }
    );
  };

  return (
    <section className="rs-module">
      <ModuleHeader eyebrow={config.eyebrow} title={config.title} description={config.description} />
      <ServiceTabs section={section} onNavigate={handleTabNavigate} role={role} />
      {actionMessage && <div className="rs-action-banner success">{actionMessage}</div>}
      {actionError && <div className="rs-action-banner error" ref={actionErrorRef} role="alert">{actionError}</div>}
      <WorkflowResultPanel result={actionResult} onDismiss={() => setActionResult(null)} />

      {loading && !dashboard && (
        <div className="rs-inline-loading" role="status" aria-live="polite">
          Syncing client service data...
        </div>
      )}
      {error && <div className="error-banner">{error}</div>}
      {disabled && (
        <div className="panel rs-panel rs-disabled">
          <div>
            <span className="rs-eyebrow">Feature gated</span>
            <h2>Client Services is installed but disabled</h2>
            <p>Set `RECRUITMENT_SERVICES_ENABLED=true` on the backend and `VITE_RECRUITMENT_SERVICES_ENABLED=true` for the frontend when the controlled release gate is approved.</p>
          </div>
          <StatusPill value="Feature gated" />
        </div>
      )}

      {!disabled && (
        <>
          {showOverview && <MetricGrid summary={summary} foundation={{ clients, contracts, requirements, assignmentQueue, assignments, submissions, placements, invoices }} section={section} onNavigate={onNavigate} onMetricSelect={handleMetricSelect} />}

          {showOverview && <OverviewSections payload={payload} providerStates={providerStates} workstreams={workstreams} onNavigate={onNavigate} />}
          {showClientOnboarding && <ClientOnboardingRegistration onNavigate={onNavigate} />}
          {showClientRegistrationApprovals && <ClientRegistrationApprovalsSections registrations={registrationApprovals} busyAction={busyAction} leavingActionKey={leavingActionKey} onClientAction={handleClientAction} onNavigate={onNavigate} />}
          {showClientAccounts && <ClientAccountsSections payload={payload} clients={clients} contracts={contracts} assignmentOptions={assignmentOptions} busyAction={busyAction} leavingActionKey={leavingActionKey} onClientAction={handleClientAction} onContractSend={handleContractSend} onContractUpdate={handleContractUpdate} onNavigate={onNavigate} role={role} queueFilter={metricQueueFilter} />}
          {showRequirements && (
            <RequirementSections
              assignmentOptions={assignmentOptions}
              assignmentQueue={assignmentQueue}
              busyAction={busyAction}
              onAssignRequirement={handleAssignRequirement}
              onLinkRequirement={handleLinkRequirement}
              onNavigate={onNavigate}
              onRequirementAction={handleRequirementAction}
              onReviewRequirement={handleReviewRequirement}
              queueFilter={metricQueueFilter}
              requisitions={requisitions}
              requirements={requirements}
              role={role}
              leavingActionKey={leavingActionKey}
            />
          )}
          {showAssignments && <AssignmentSections assignmentOptions={assignmentOptions} assignmentQueue={assignmentQueue} assignments={assignments} busyAction={busyAction} leavingActionKey={leavingActionKey} onAssignRequirement={handleAssignRequirement} onAssignmentWorkflowAction={handleAssignmentWorkflowAction} onReturnAssignmentToQueue={handleReturnAssignmentToQueue} onLinkRequirement={handleLinkRequirement} requisitions={requisitions} onNavigate={onNavigate} role={role} queueFilter={metricQueueFilter} />}
          {showSubmissions && <SubmissionSections submissions={submissions} busyAction={busyAction} leavingActionKey={leavingActionKey} onSubmitToClient={handleSubmitToClient} onSubmitToSales={handleSubmitToSales} onReturnToRecruiter={handleReturnToRecruiter} onSubmissionDecision={handleSubmissionDecision} onNavigate={onNavigate} role={role} queueFilter={metricQueueFilter} />}
          {showFinance && <FinanceSections placements={placements} invoices={invoices} busyAction={busyAction} leavingActionKey={leavingActionKey} onCreateBilling={handleCreateBilling} onCreateInvoice={handleCreateInvoice} onInvoiceAction={handleInvoiceAction} onRecordPayment={handleRecordPayment} onNavigate={onNavigate} role={role} queueFilter={metricQueueFilter} />}
        </>
      )}
    </section>
  );
}
