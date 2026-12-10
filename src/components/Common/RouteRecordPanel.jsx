import { useEffect, useState } from "react";
import {
  BadgeDollarSign,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  ClipboardCheck,
  ExternalLink,
  FileSignature,
  Hash,
  Loader2,
  Mail,
  PauseCircle,
  Pencil,
  Phone,
  RotateCcw,
  Save,
  ShieldCheck,
  UserRound,
  X
} from "lucide-react";
import { CandidateApplicationActions, CandidateRequisitionAttach } from "../../modules/Candidates/CandidateApplicationActions.jsx";
import { candidateProfileValues } from "../../modules/Candidates/CandidateProfileFields.jsx";
import CandidateMaintenanceDialog from "../../modules/Candidates/CandidateMaintenanceDialog.jsx";
import { liveCandidateApplications, removableCandidateApplications } from "../../modules/Candidates/candidateApplications.js";
import StatusPill from "./StatusPill.jsx";
import RequirementPacket from "./RequirementPacket.jsx";
import { LoadingState } from "./LoadingState.jsx";
import { API_BASE, api } from "../../services/api.js";
import { displayRoleLabel } from "../../utils/roleLabels.js";

function formatDate(value) {
  if (value == null || value === "") return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function formatMoney(value, currency = "AED") {
  if (!value) return "Not set";
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value);
}

const MAX_SIGNATURE_REQUESTS = 2;

function signatureRequestCount(offer) {
  return Number(offer?.signature_request_count || offer?.signature?.request_count || 0);
}

function FieldGrid({ items, candidateSummary = false }) {
  return (
    <div className={candidateSummary ? "detail-grid route-detail-grid candidate-profile-summary" : "detail-grid route-detail-grid"}>
      {items.map((item) => (
        <div key={item.label}>
          <span>{item.label}</span>
          <strong>{item.value ?? "Not set"}</strong>
        </div>
      ))}
    </div>
  );
}

function toHeadline(value = "") {
  return String(value)
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\bapi\b/gi, "API")
    .replace(/\bid\b/gi, "ID")
    .replace(/\bjd\b/gi, "JD")
    .replace(/\bcv\b/gi, "CV")
    .replace(/\bsla\b/gi, "SLA")
    .replace(/\bhr\b/gi, "HR")
    .replace(/\bta\b/gi, "TA")
    .replace(/\bai\b/gi, "AI")
    .replace(/\b([a-z])/g, (match) => match.toUpperCase());
}

function escapeDetailHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function openPrerequisiteSnapshot(record = {}) {
  const facts = [
    ["Client code", record.client_code],
    ["Client type", record.client_type],
    ["Industry", record.industry],
    ["Region", record.region],
    ["Owner", record.account_owner || record.account_owner_name],
    ["Tier", record.client_tier],
    ["Status", record.status],
    ["Contact", record.primary_contact_email || record.primary_contact?.email || record.primary_contact_name || record.primary_contact?.name]
  ].filter(([, value]) => value !== undefined && value !== null && value !== "");
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeDetailHtml(record.name || "Client")} prerequisites</title>
  <style>
    :root { font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #111827; background: #eef3f9; }
    body { margin: 0; }
    main { max-width: 1080px; margin: 34px auto; padding: 0 24px 44px; }
    section { background: #fff; border: 1px solid #d8e5f4; border-radius: 24px; box-shadow: 0 24px 60px rgba(15, 23, 42, .08); overflow: hidden; }
    header { padding: 30px 34px; border-bottom: 1px solid #e2e8f0; background: linear-gradient(135deg, #ecfdf5, #fff 62%); }
    span { color: #059669; font-size: 12px; font-weight: 850; letter-spacing: .08em; text-transform: uppercase; }
    h1 { margin: 10px 0 12px; font-size: clamp(30px, 4vw, 46px); line-height: 1.05; }
    p { margin: 0; color: #5c6d83; font-size: 18px; line-height: 1.55; }
    .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); padding: 26px 34px 34px; }
    .fact { background: #f8fbff; border: 1px solid #dbeafe; border-radius: 16px; padding: 16px; display: grid; gap: 8px; }
    .fact small { color: #64748b; font-size: 12px; font-weight: 850; letter-spacing: .04em; text-transform: uppercase; }
    .fact strong { font-size: 18px; overflow-wrap: anywhere; }
  </style>
</head>
<body>
  <main>
    <section>
      <header>
        <span>Prerequisite check</span>
        <h1>${escapeDetailHtml(record.name || "Client account")}</h1>
        <p>${escapeDetailHtml(record.client_code || "Service client")} - ${escapeDetailHtml(record.industry || "Industry not set")} - ${escapeDetailHtml(record.region || "Region not set")}</p>
      </header>
      <div class="grid">
        ${facts.map(([label, value]) => `<div class="fact"><small>${escapeDetailHtml(label)}</small><strong>${escapeDetailHtml(value)}</strong></div>`).join("")}
      </div>
    </section>
  </main>
</body>
</html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  window.open(url, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function normalizeRecordValue(label, value, record = {}) {
  if (value === null || value === undefined || value === "") return "Not set";
  if (/(role|owner|approver|participant)/i.test(String(label))) return displayRoleLabel(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "Not set";
  if (typeof value === "object") return Object.keys(value).length ? JSON.stringify(value) : "Not set";
  if (typeof value === "number") {
    const lower = String(label).toLowerCase();
    if (lower.includes("amount") || lower.includes("budget") || lower.includes("salary") || lower.includes("package") || lower.includes("pay")) {
      return formatMoney(value, record.currency || "AED");
    }
    return String(value);
  }
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}(t|\b)/i.test(text)) return formatDate(text);
  if (/^https?:\/\//i.test(text)) return text;
  return text;
}

function buildRecordNarrative(type, record) {
  const title = record.contract_code || record.requisition_title || record.title || record.name || record.provider_name || record.req_code || record.full_name || "this record";
  switch (type) {
    case "job_posting":
      return `${title} is the live posting record for ${record.channel || "the selected channel"}. This page summarizes the publishing destination, linked requisition context, and current operational state so recruiters can review whether the posting is ready, live, or needs another approval cycle.`;
    case "provider":
      return `${record.provider_name || "This provider"} defines one enterprise integration contract inside the recruitment platform. Use this detail to understand what the adapter does, whether it is configured in the current environment, and which credentials or validation steps still block live operation.`;
    case "agency":
      return `${record.name || "This agency"} is one external sourcing partner in the recruitment network. This detail helps the recruitment owner review delivery expectations, SLA posture, and the partner context attached to open hiring demand.`;
    case "talent_pool":
      return `${record.name || "This talent pool"} groups shortlisted candidates around a common hiring objective. Use this record to review the pool purpose, the signals behind it, and how it should be used in recruiter workflow.`;
    case "service_contract":
      return `${title} is the commercial contract for ${record.client_name || "the selected client"}. This page shows the fee model, payment terms, replacement window, rate-card data, workflow terms, and linked delivery records used by placement finance.`;
    case "service_requirement":
      return `${title} is a client demand record that must pass DM/Sales approval before recruiter delivery. Use this page to review the client context, demand strength, skills clarity, commercial readiness, approval state, and AI recommendations before assigning or handing it off.`;
    case "audit":
      return `This audit entry records a system or user action captured in the enterprise trail. It is intended to show what changed, when it happened, and which entity or workflow was involved.`;
    default:
      return `${title} is the selected ${toHeadline(type)} record. Review the structured fields below for the latest system-backed detail.`;
  }
}

function buildGenericFacts(record, fullPage = false) {
  return Object.entries(record)
    .filter(([key, value]) => !key.endsWith("_json") && !["applications", "approvals", "events", "postings", "interviews", "offers", "preboarding", "candidate", "requisition", "missing_environment_variables", "missing_credential_names", "last_validation_result"].includes(key) && value !== null && value !== undefined && typeof value !== "object")
    .slice(0, fullPage ? 15 : 10)
    .map(([key, value]) => ({
      label: toHeadline(key),
      value: normalizeRecordValue(key, value, record)
    }));
}

function GenericRouteProfile({ type, data, onClose, fullPage = false, role = "", onNavigate, onEditRequisition, onRepostRequisition }) {
  const [localRecord, setLocalRecord] = useState(data.record || {});
  const [clientActionBusy, setClientActionBusy] = useState("");
  const [clientActionMessage, setClientActionMessage] = useState("");
  const [clientActionError, setClientActionError] = useState("");

  useEffect(() => {
    setLocalRecord(data.record || {});
    setClientActionBusy("");
    setClientActionMessage("");
    setClientActionError("");
  }, [data.record]);

  const record = type === "service_client" ? localRecord : data.record || {};
  const title = record.contract_code || record.full_name || record.candidate_name || record.name || record.req_code || record.title || record.provider_name || `${toHeadline(type)} ${record.id || ""}`.trim();
  const subtitle = type === "service_contract"
    ? `${record.client_name || "Client"} - ${toHeadline(record.fee_model || "fee model")} - ${record.fee_percentage || 0}% fee`
    : record.email || record.candidate_email || record.requisition_title || record.req_code || record.status || record.category || "Backend-loaded detail";
  const facts = buildGenericFacts(record, fullPage);
  const missingConfig = [...(record.missing_environment_variables || []), ...(record.missing_credential_names || [])].filter(Boolean);
  const relatedApplications = Array.isArray(record.applications) ? record.applications.slice(0, 5) : [];
  const isServiceClient = type === "service_client";
  const isServiceContract = type === "service_contract";
  const clientStatus = String(record.status || "").toLowerCase();
  const isDivisionalManager = role === "Divisional Manager";
  const isAffiliateClient = record.client_type === "Affiliate Company";
  const contractTerms = record.terms && typeof record.terms === "object" ? record.terms : {};
  const rateCard = record.rate_card && typeof record.rate_card === "object" ? record.rate_card : {};

  const clientActions = isServiceClient ? [
    {
      action: "open-prerequisites",
      label: "Review setup readiness",
      icon: ShieldCheck,
      hidden: clientStatus === "closed",
      opensPage: true,
      reason: "Open client prerequisites page."
    },
    {
      action: isAffiliateClient ? "internal-policy-ready" : "commercial-ready",
      label: isAffiliateClient ? "Internal policy ready" : "Commercial ready",
      icon: ClipboardCheck,
      hidden: clientStatus === "closed",
      reason: isAffiliateClient
        ? "Affiliate internal SLA, chargeback, cost center, budget owner, and approval rule are ready."
        : "Corporate contract, rate card, tax, payment terms, billing contact, and SLA are ready."
    },
    {
      action: "approve",
      label: clientStatus === "active" ? "Reconfirm approval" : "Approve client",
      icon: ClipboardCheck,
      hidden: clientStatus === "active",
      reason: "Client approved for recruitment services."
    },
    {
      action: "suspend",
      label: clientStatus === "paused" ? "Client suspended" : "DM suspend account",
      icon: PauseCircle,
      hidden: !isDivisionalManager || clientStatus === "closed",
      disabled: clientStatus === "paused",
      reason: "Client temporarily paused from the detail page."
    },
    {
      action: "reinstate",
      label: "DM reinstate account",
      icon: RotateCcw,
      hidden: !isDivisionalManager || clientStatus !== "paused",
      reason: "Divisional Manager reinstated the suspended client account."
    },
    {
      action: "approve",
      label: "Reopen client",
      icon: RotateCcw,
      hidden: clientStatus !== "closed",
      reason: "Client reopened for recruitment services."
    },
    {
      action: "reject",
      label: clientStatus === "closed" ? "Closed" : "Reject / close",
      icon: X,
      hidden: clientStatus === "closed",
      danger: true,
      reason: "Client rejected or closed from the detail page."
    }
  ].filter((item) => !item.hidden) : [];

  async function runClientAction(item, payload = null) {
    if (!record.id || clientActionBusy) return;
    if (item.opensPage) {
      openPrerequisiteSnapshot(record);
      setClientActionError("");
      setClientActionMessage("Prerequisites page opened in a new tab.");
      return;
    }
    setClientActionBusy(item.label);
    setClientActionError("");
    setClientActionMessage("");
    try {
      const result = await api(`/api/recruitment-services/clients/${record.id}/${item.action}`, {
        method: "POST",
        body: JSON.stringify(payload || {
          reason: item.reason,
          notes: `${item.label} performed from Service Client detail.`,
          metadata: { source: "route_record_detail", ui_label: item.label }
        })
      });
      const nextClient = result.client || result.service_client || result.record || {};
      setLocalRecord((current) => ({ ...current, ...nextClient }));
      setClientActionMessage(`${nextClient.name || record.name || "Client"} moved to ${nextClient.status || "updated"}.`);
    } catch (error) {
      setClientActionError(error.message || "Client action could not be completed.");
    } finally {
      setClientActionBusy("");
    }
  }

  return (
    <section className={`panel route-record-panel${fullPage ? " route-record-page" : ""}`}>
      <div className="panel-heading">
        <div>
          <span>{toHeadline(type)} detail</span>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <button className="small-action" type="button" onClick={onClose}>Close</button>
      </div>
      <div className="route-guidance-list route-record-summary">
        <p><strong>Overview.</strong> {buildRecordNarrative(type, record)}</p>
      </div>
      {isServiceClient && (
        <div className="record-subsection record-subsection-card service-client-action-card">
          <div className="mini-heading">
            <div>
              <h3>Client workflow</h3>
              <p className="muted-copy">Move this account through service approval, pause, rejection, and reopening states.</p>
            </div>
            <StatusPill value={record.status || "Not set"} />
          </div>
          {clientActionError ? <div className="form-error-summary">{clientActionError}</div> : null}
          {clientActionMessage ? <div className="success-banner module-feedback">{clientActionMessage}</div> : null}
          <div className="segment-actions client-workflow-actions">
            {clientActions.map((item) => {
              const Icon = item.icon;
              const busy = clientActionBusy === item.label;
              return (
                <button
                  className={`small-action${item.danger ? " danger-action" : ""}${item.disabled ? " is-dead-action" : ""}`}
                  type="button"
                  key={`${item.action}-${item.label}`}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    runClientAction(item);
                  }}
                  disabled={Boolean(clientActionBusy) || item.disabled}
                >
                  {busy ? <Loader2 className="spin" size={14} /> : <Icon size={14} />}
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <FieldGrid items={facts} />
      {isServiceClient && (
        <>
          <div className="record-subsection record-subsection-card">
            <div className="mini-heading">
              <div>
                <h3>Client requirements</h3>
                <p className="muted-copy">Demand submitted by this client, including delivery priority, location, headcount, budget, and workflow status.</p>
              </div>
              <StatusPill value={`${record.requirements?.length || 0} requirements`} />
            </div>
            {record.requirements?.length ? (
              <div className="route-simple-list">
                {record.requirements.map((requirement) => (
                  <button className="route-related-record" key={requirement.id} type="button" onClick={() => onNavigate?.(`/app/client-requirements/${requirement.id}`)}>
                    <strong>{requirement.requirement_code || `Requirement ${requirement.id}`} · {requirement.title || "Untitled requirement"}</strong>
                    <span>{requirement.department || "Department not set"} · {requirement.location || "Location not set"} · {requirement.headcount || 0} opening(s)</span>
                    <span>{requirement.priority || "Priority not set"} · {requirement.status || "Status not set"} · {requirement.currency || "AED"} {requirement.budget_min || 0}–{requirement.budget_max || 0}</span>
                  </button>
                ))}
              </div>
            ) : <p className="muted-copy">This client has not submitted a requirement yet.</p>}
          </div>
          <div className="record-subsection record-subsection-card">
            <h3>Commercial and delivery insight</h3>
            <div className="detail-grid route-detail-grid">
              <div><span>Contracts</span><strong>{record.contracts?.length || 0}</strong></div>
              <div><span>Candidate submissions</span><strong>{record.submissions?.length || 0}</strong></div>
              <div><span>Placements</span><strong>{record.placements?.length || 0}</strong></div>
              <div><span>Latest activity</span><strong>{formatDate(record.updated_at || record.created_at)}</strong></div>
            </div>
          </div>
          {record.contracts?.length ? (
            <div className="record-subsection record-subsection-card">
              <h3>Commercial contracts</h3>
              <div className="route-simple-list">
                {record.contracts.map((contract) => (
                  <button className="route-related-record" key={contract.id} type="button" onClick={() => onNavigate?.(`/app/client-accounts/contracts/${contract.id}`)}>
                    <strong>{contract.contract_code || `Contract ${contract.id}`}</strong>
                    <span>{toHeadline(contract.fee_model || "Fee model not set")} · {contract.fee_percentage || 0}% · {contract.currency || "AED"}</span>
                    <span>{contract.payment_terms_days || 0}-day payment terms · {contract.replacement_days || 0}-day replacement · {contract.status || "Status not set"}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </>
      )}
      {isServiceContract && (
        <>
          <div className="record-subsection record-subsection-card">
            <h3>Commercial contract</h3>
            <div className="detail-grid route-detail-grid">
              <div><span>Client</span><strong>{record.client_name || "Not set"}</strong></div>
              <div><span>Client type</span><strong>{record.client_type || "Corporate Client"}</strong></div>
              <div><span>Fee model</span><strong>{toHeadline(record.fee_model || "Not set")}</strong></div>
              <div><span>Fee percentage</span><strong>{Number(record.fee_percentage || 0)}%</strong></div>
              <div><span>Currency</span><strong>{record.currency || "AED"}</strong></div>
              <div><span>Payment terms</span><strong>{record.payment_terms_days ? `${record.payment_terms_days} days` : "Not set"}</strong></div>
              <div><span>Replacement window</span><strong>{record.replacement_days ? `${record.replacement_days} days` : "Not set"}</strong></div>
              <div><span>Status</span><strong>{record.status || "Not set"}</strong></div>
            </div>
          </div>
          <div className="record-subsection record-subsection-card">
            <h3>Contract terms</h3>
            {Object.keys(contractTerms).length ? (
              <div className="route-simple-list">
                {Object.entries(contractTerms).map(([key, value]) => (
                  <p key={key}><strong>{toHeadline(key)}.</strong> {normalizeRecordValue(key, value, record)}</p>
                ))}
              </div>
            ) : (
              <p className="muted-copy">No detailed terms are stored for this contract yet.</p>
            )}
          </div>
          <div className="record-subsection record-subsection-card">
            <h3>Rate card</h3>
            {Object.keys(rateCard).length ? (
              <div className="route-simple-list">
                {Object.entries(rateCard).map(([key, value]) => (
                  <p key={key}><strong>{toHeadline(key)}.</strong> {normalizeRecordValue(key, value, record)}</p>
                ))}
              </div>
            ) : (
              <p className="muted-copy">No separate rate-card rows are stored for this contract yet.</p>
            )}
          </div>
        </>
      )}
      {type === "job_posting" && (
        <div className="record-subsection record-subsection-card">
          <h3>Linked requisition actions</h3>
          <p className="muted-copy">Update the parent requisition first when the title, location, budget, ownership, or approval path changes. The posting inherits those controls from the linked hiring request.</p>
          <div className="segment-actions">
            <button className="small-action" type="button" onClick={() => onNavigate?.(`/app/requisitions/${record.requisition_id}`)}>
              <BriefcaseBusiness size={14} />
              Open requisition
            </button>
            {onEditRequisition && (
              <button className="small-action ghost-action" type="button" onClick={() => onEditRequisition(record.requisition_id)}>
                <Pencil size={14} />
                Edit requisition
              </button>
            )}
            {onRepostRequisition && (
              <button className="small-action ghost-action" type="button" onClick={() => onRepostRequisition(record.requisition_id)}>
                <ExternalLink size={14} />
                Repost for approval
              </button>
            )}
          </div>
        </div>
      )}
      {type === "provider" && (
        <>
          <div className="record-subsection record-subsection-card">
            <h3>Operational summary</h3>
            <div className="route-simple-list">
              <p><strong>Adapter contract.</strong> {record.adapter_contract || "No adapter contract has been documented for this provider yet."}</p>
              <p><strong>Local capability.</strong> {record.local_capability || "No local fallback capability is currently described."}</p>
              <p><strong>Feature gating.</strong> {record.feature_flag ? `${record.feature_flag} controls visibility for this provider.` : "This provider behaves as a core platform integration."}</p>
            </div>
          </div>
          <div className="record-subsection record-subsection-card">
            <h3>{missingConfig.length ? "Configuration required" : "Configuration status"}</h3>
            {missingConfig.length ? (
              <div className="master-data-name-list">
                {missingConfig.map((item) => <button className="master-data-name-chip" type="button" key={item}>{item}</button>)}
              </div>
            ) : (
              <p className="muted-copy">No missing environment keys are exposed for this provider in the current environment.</p>
            )}
          </div>
        </>
      )}
      {!!relatedApplications.length && (
        <div className="record-subsection record-subsection-card">
          <h3>Related applications</h3>
          <div className="route-simple-list">
            {relatedApplications.map((item) => (
              <p key={item.id || `${item.req_code}-${item.stage}`}>
                <strong>{item.req_code || item.requisition_title || "Application"}</strong> {item.stage || item.status ? `- ${item.stage || item.status}` : ""}
              </p>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function EditableOfferFieldGrid({ offer, pendingApprovals, requestCount, onSave }) {
  const [editing, setEditing] = useState("");
  const [draftValue, setDraftValue] = useState("");
  const items = [
    { label: "Candidate", value: offer.candidate_name, icon: UserRound },
    { label: "Candidate email", value: offer.candidate_email, name: "candidate_email", type: "email", editable: true, icon: Mail },
    { label: "Candidate phone", value: offer.candidate_phone || "Not set", raw: offer.candidate_phone || "", name: "candidate_phone", editable: true, icon: Phone },
    { label: "Offer package", value: formatMoney(offer.base_amount, offer.currency), raw: offer.base_amount || 0, name: "base_amount", type: "number", editable: true, icon: BadgeDollarSign },
    { label: "Variable pay", value: formatMoney(offer.variable_pay, offer.currency), raw: offer.variable_pay || 0, name: "variable_pay", type: "number", editable: true, icon: BadgeDollarSign },
    { label: "Expiry", value: formatDate(offer.expiry_date), raw: (offer.expiry_date || "").slice(0, 10), name: "expiry_date", type: "date", editable: true, icon: CalendarClock },
    { label: "Pending approvals", value: pendingApprovals, icon: ClipboardCheck },
    { label: "Signature requests", value: `${requestCount}/${MAX_SIGNATURE_REQUESTS}`, icon: Hash }
  ];

  function beginEdit(item) {
    if (!item.editable) return;
    setEditing(item.name);
    setDraftValue(item.raw ?? item.value ?? "");
  }

  async function save(item) {
    const nextValue = item.type === "number" ? Number(draftValue || 0) : draftValue;
    await onSave({ [item.name]: nextValue });
    setEditing("");
  }

  return (
    <div className="editable-detail-grid">
      {items.map((item) => {
        const Icon = item.icon;
        const isEditing = editing === item.name;
        return (
          <div className="editable-detail-card" key={item.label}>
            <div className="editable-detail-card__header">
              <Icon size={18} />
              <span>{item.label}</span>
              {item.editable && !isEditing && (
                <button type="button" onClick={() => beginEdit(item)} title={`Edit ${item.label}`}>
                  <Pencil size={14} />
                </button>
              )}
            </div>
            {isEditing ? (
              <div className="editable-detail-editor">
                <input
                  type={item.type || "text"}
                  value={draftValue}
                  onChange={(event) => setDraftValue(event.target.value)}
                  autoFocus
                />
                <div>
                  <button type="button" onClick={() => save(item)} title="Save change"><Save size={15} /></button>
                  <button type="button" onClick={() => setEditing("")} title="Cancel edit"><X size={15} /></button>
                </div>
              </div>
            ) : (
              <button
                className="editable-detail-value"
                type="button"
                disabled={!item.editable}
                onClick={() => beginEdit(item)}
              >
                {item.value ?? "Not set"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TagRow({ items = [], empty = "No data recorded" }) {
  if (!items.length) return <p className="muted-copy">{empty}</p>;
  return <div className="tag-row">{items.map((item) => <em key={item}>{item}</em>)}</div>;
}

function buildCvOverview({ candidate = {}, applications = [], matchedSkills = [], missingSkills = [], documents = [] }) {
  const skills = candidate.skills || [];
  const languages = candidate.languages || [];
  const bestScore = Math.max(0, ...applications.map((item) => Number(item.score || 0)));
  const domainSignals = [
    ["analytics", ["SQL", "Power BI", "Data modeling", "People analytics", "Databricks", "Python"]],
    ["finance systems", ["D365", "ERP", "Procurement", "Finance", "Controls"]],
    ["recruitment operations", ["ATS operations", "SLA management", "Recruitment analytics", "Interview coordination"]],
    ["payroll and HR operations", ["Payroll", "GCC labor law", "Process mapping", "Vendor governance"]]
  ].filter(([, terms]) => terms.some((term) => skills.some((skill) => skill.toLowerCase().includes(term.toLowerCase()))));
  const domain = domainSignals[0]?.[0] || "role-specific recruitment";
  const evidence = documents.length ? `${documents.length} document${documents.length === 1 ? "" : "s"} attached` : "no document attachment found";
  return {
    headline: `${candidate.full_name || "This candidate"} shows a ${bestScore >= 80 ? "strong" : bestScore >= 60 ? "moderate" : "review-required"} fit for ${domain} roles.`,
    fitLabel: `${domainSignals.length ? domain.charAt(0).toUpperCase() + domain.slice(1) + " fit" : "Role fit"} · ${bestScore >= 80 ? "Strong" : bestScore >= 60 ? "Moderate" : "Needs review"}`,
    summary: [
      `${matchedSkills.length || skills.length} relevant skill signals were found across the profile${languages.length ? `, with language coverage in ${languages.join(", ")}` : ""}.`,
      `The local NLP-style review uses parsed skills, role history, document evidence, source quality, notice period, compensation context, and semantic overlap with active requisitions.`,
      `Evidence status: ${evidence}. ${missingSkills.length ? `Main gaps to verify: ${missingSkills.slice(0, 4).join(", ")}.` : "No major mandatory skill gaps are visible from the current profile."}`
    ]
  };
}

function CandidateRouteProfile({ data, role, requisitions, onClose, onNavigate, onAttachCandidate, onCandidateChanged, onApplicationTransition }) {
  const candidate = data.record;
  const [maintenance, setMaintenance] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const applications = candidate.applications || [];
  const activeApplications = liveCandidateApplications(candidate);
  const openIds = new Set(activeApplications.map((app) => app.id));
  const removableIds = new Set(removableCandidateApplications(candidate).map((app) => app.id));
  const detailsById = new Map((candidate.applications_detail || []).map((app) => [String(app.id), app]));
  const bestApplication = [...detailsById.values(), ...applications].sort((a, b) => Number(b.score || 0) - Number(a.score || 0))[0] || null;
  const workflowLocked = Boolean(candidate.directory_archived_at) || candidate.workflow_control?.can_act === false;
  const canEdit = ["Admin", "TA Lead", "Recruiter"].includes(role);
  const canManageDirectory = ["Admin", "TA Lead"].includes(role);
  const archived = Boolean(candidate.directory_archived_at);
  const canAttach = !archived && !workflowLocked && !activeApplications.length;

  async function refreshAfterSave(update) {
    setFeedback(update);
    try {
      await onCandidateChanged(candidate.id, update.path);
    } catch {
      setFeedback({ ...update, message: update.message + " Refresh the profile to see the changes." });
    }
  }

  const profile = candidateProfileValues(candidate);
  const certifications = Array.isArray(candidate.profile?.certifications) ? candidate.profile.certifications : [];
  const documents = candidate.documents || [];
  const hasResume = documents.some(({ category }) => /^(resume|cv)$/i.test(category?.trim() || ""));
  const interviews = candidate.interviews || [];
  const offers = candidate.offers || [];
  const preboarding = candidate.preboarding || [];
  const skills = candidate.skills || [];
  const languages = candidate.languages || [];
  const aiReadout = candidate.ai_readout || {};
  const missingSkills = bestApplication?.missing_skills || [];
  const matchedSkills = bestApplication?.matched_skills || [];
  const cvOverview = buildCvOverview({ candidate, applications, matchedSkills, missingSkills, documents });
  const savedLinkedInUrl = profile.linkedin_url;
  const parsedLinkedInUrl = URL.parse(String(savedLinkedInUrl || ""));
  const linkedInUrl = parsedLinkedInUrl
    && ["https:", "http:"].includes(parsedLinkedInUrl.protocol)
    && /(^|\.)linkedin\.com$/i.test(parsedLinkedInUrl.hostname)
    && !parsedLinkedInUrl.username && !parsedLinkedInUrl.password
    ? parsedLinkedInUrl.href
    : null;
  const rawExperience = profile.experience_years;
  const years = rawExperience == null || String(rawExperience).trim() === "" ? NaN : Number(rawExperience);
  const totalExperience = Number.isFinite(years) && years >= 0 ? `${years} ${years === 1 ? "year" : "years"}` : "Not specified";
  const optimizationSteps = [
    candidate.consent_flag ? "Consent is available for recruiter outreach and document processing." : "Capture consent before outreach, ranking, or document processing.",
    bestApplication?.score >= 75 ? "High match candidate. Prioritize recruiter review and structured interview scheduling." : "Review role fit, missing skills, and evidence before shortlisting.",
    Number(candidate.notice_period_days || 0) > 45 ? "Long notice period may affect joining date. Confirm earliest availability." : "Notice period does not create a major joining risk.",
    missingSkills.length ? `Validate gaps before moving forward: ${missingSkills.slice(0, 4).join(", ")}.` : "No major mandatory skill gaps are visible in the stored profile."
  ];

  return (
    <section className="panel route-record-panel candidate-route-profile">
      <div className="candidate-route-hero">
        <div className="candidate-route-identity">
          <div className="candidate-route-avatar" aria-hidden="true"><UserRound size={26} /></div>
          <div>
            <h2>{candidate.full_name}</h2>
            <ul className="candidate-route-context" aria-label="Candidate context">
              <li>{candidate.location || "Location not set"}</li>
              <li>{candidate.work_auth || "Work authorization not set"}</li>
              <li>{candidate.source || "Direct"}</li>
            </ul>
          </div>
        </div>
        <div className="candidate-route-actions">
          {archived && <StatusPill value="Archived" />}
          <StatusPill value={candidate.consent_flag ? "Active" : "Consent pending"} />
          <button className="small-action" type="button" onClick={onClose}>Back to candidates</button>
        </div>
      </div>

      {maintenance && (
        <CandidateMaintenanceDialog
          candidate={candidate}
          action={maintenance.action}
          application={maintenance.application}
          onClose={() => setMaintenance(null)}
          onSaved={(message) => {
            setMaintenance(null);
            refreshAfterSave({ message });
          }}
        />
      )}
      {feedback && (
        <div className="success-banner" role="status">
          {feedback.message} {feedback.path && <button className="small-action ghost-action" type="button" onClick={() => onNavigate(feedback.path)}>{feedback.label}</button>}
        </div>
      )}

      <section className="mini-section">
        <div className="mini-heading">
          <h3>Contact and employment</h3>
          {canEdit && <button className="small-action ghost-action" type="button" onClick={() => setMaintenance({ action: "edit" })}><Pencil size={14} /> Edit profile</button>}
        </div>
        <FieldGrid candidateSummary items={[
          { label: "Email", value: candidate.email },
          { label: "Phone", value: candidate.phone },
          { label: "Current company", value: profile.current_company || null },
          { label: "Current designation", value: profile.current_designation || null },
          { label: "Total experience", value: totalExperience },
          { label: "LinkedIn URL", value: linkedInUrl ? <a className="candidate-linkedin-url" href={linkedInUrl} target="_blank" rel="noopener noreferrer">{linkedInUrl}</a> : "Not specified" },
          { label: "Notice period", value: `${candidate.notice_period_days ?? 0} days` },
          { label: "Current CTC", value: formatMoney(candidate.current_ctc, candidate.currency) },
          { label: "Expected CTC", value: formatMoney(candidate.expected_ctc, candidate.currency) },
          { label: "Currency", value: candidate.currency },
          { label: "Nationality", value: candidate.nationality },
          { label: "Profile type", value: profile.profile_type || null },
          { label: "Source reference", value: candidate.source_ref }
        ]} />
        {profile.summary && <div className="candidate-route-summary">
          <h4>Profile summary</h4>
          <p>{profile.summary}</p>
        </div>}
      </section>

      <section className="mini-section">
        <div className="mini-heading"><h3>Applications</h3><span>{activeApplications.length} active</span></div>
        {workflowLocked && !archived && candidate.workflow_control?.reason && <p className="muted-copy">{candidate.workflow_control.reason}</p>}
        <div className="route-card-list">
          {applications.map((application) => {
            const detail = detailsById.get(String(application.id));
            const canAdvance = !workflowLocked && openIds.has(application.id) && application.can_act !== false;
            const canRemove = !archived && removableIds.has(application.id);
            return (
              <article className="route-application-card" key={application.id}>
                <div className="candidate-score">{application.score ?? "NA"}</div>
                <div>
                  <strong>{application.req_code} - {application.requisition_title}</strong>
                  <span>{application.stage} - {application.status} - submitted {formatDate(application.submitted_at)}</span>
                  <TagRow items={(detail?.matched_skills || []).slice(0, 6)} empty="No matched skills stored" />
                  <CandidateApplicationActions
                    key={`${application.stage}:${application.status}`}
                    application={application}
                    canAdvance={canAdvance}
                    onApplicationTransition={onApplicationTransition}
                    onRemove={canRemove ? () => setMaintenance({ action: "detach", application }) : undefined}
                    onQueued={refreshAfterSave}
                  />
                </div>
              </article>
            );
          })}
          {!applications.length && <p className="muted-copy">No applications are tied to this candidate yet.</p>}
          {canAttach && <CandidateRequisitionAttach
            candidate={candidate}
            requisitions={requisitions}
            onAttach={async (record, requisitionId) => {
              await onAttachCandidate(record, requisitionId);
              await refreshAfterSave({ message: "Candidate attached to the requisition." });
            }}
          />}
        </div>
      </section>

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>CV overview for recruiter</h3><span className="candidate-resume-indicator" data-attached={hasResume}>{hasResume ? "Resume attached" : "Resume not attached"}</span></div>
          <div className="cv-overview-card">
            <strong className="candidate-fit-label">{cvOverview.fitLabel}</strong>
          </div>
          <div className="candidate-analysis-stack">
            <div><span>Consent readiness</span><strong>{aiReadout.consent_ready || (candidate.consent_flag ? "Consent captured" : "Consent missing")}</strong></div>
            <div><span>Application activity</span><strong>{aiReadout.active_applications ?? activeApplications.length} active records</strong></div>
            <div><span>Profile evidence</span><strong>{documents.length ? `${documents.length} ${documents.length === 1 ? "document" : "documents"}` : "No documents attached"}</strong></div>
          </div>
        </section>

        <section className="mini-section">
          <div className="mini-heading"><h3>Optimization guidance</h3><span>{bestApplication ? `${bestApplication.score || 0} score` : "Review"}</span></div>
          <div className="route-guidance-list">
            {optimizationSteps.map((step) => <p key={step}>{step}</p>)}
          </div>
        </section>
      </div>

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>Skills and languages</h3><span>{skills.length} skills</span></div>
          <TagRow items={skills} empty="No skills parsed yet" />
          <div className="candidate-route-languages" aria-label="Languages"><TagRow items={languages} empty="No languages recorded" /></div>
          {certifications.length > 0 && <div className="candidate-route-summary">
            <h4>Certifications</h4>
            <TagRow items={certifications} />
          </div>}
        </section>
        <section className="mini-section">
          <div className="mini-heading"><h3>Documents and consent</h3><span>{documents.length} files</span></div>
          <div className="route-simple-list">
            {documents.slice(0, 6).map((document) => (
              <article className="route-document-row" key={document.id}>
                <div>
                  <strong>{document.file_name}</strong>
                  <span>{document.category} - {document.status} - {formatDate(document.created_at)}</span>
                </div>
                <a
                  className="document-view-button"
                  href={`${API_BASE}/api/candidate-documents/${document.id}/view`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={16} />
                  View document
                </a>
              </article>
            ))}
            {!documents.length && <p className="muted-copy">No CV or document evidence is attached to this profile.</p>}
          </div>
        </section>
      </div>

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>Interviews and offers</h3><span>{interviews.length + offers.length}</span></div>
          <div className="route-simple-list">
            {interviews.slice(0, 4).map((interview) => (
              <p key={`interview-${interview.id}`}><strong>{interview.type}</strong><span>{interview.req_code} - {interview.outcome} - {formatDate(interview.scheduled_start)}</span></p>
            ))}
            {offers.slice(0, 4).map((offer) => (
              <p key={`offer-${offer.id}`}><strong>{offer.status}</strong><span>{offer.req_code} - {formatMoney(offer.base_amount, offer.currency)} - expires {formatDate(offer.expiry_date)}</span></p>
            ))}
            {!interviews.length && !offers.length && <p className="muted-copy">No interviews or offers recorded for this candidate yet.</p>}
          </div>
        </section>
        <section className="mini-section">
          <div className="mini-heading"><h3>Pre-boarding readiness</h3><span>{preboarding.length}</span></div>
          <div className="route-simple-list">
            {preboarding.slice(0, 5).map((task) => (
              <p key={task.id}><strong>{task.title}</strong><span>{task.owner_role} - {task.status} - due {formatDate(task.due_date)}</span></p>
            ))}
            {!preboarding.length && <p className="muted-copy">Pre-boarding has not started for this profile.</p>}
          </div>
        </section>
      </div>
      {canManageDirectory && (
        <section className="mini-section">
          <div className="mini-heading">
            <h3>Directory visibility</h3>
            <button className="small-action ghost-action" type="button" onClick={() => setMaintenance({ action: archived ? "restore" : "archive" })}>
              {archived ? "Restore to directory" : "Archive from directory"}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}

function ApplicationRouteProfile({ data, onClose, onNavigate, onApplicationTransition }) {
  const application = data.record || {};
  const candidate = application.candidate || {};
  const requisition = application.requisition || {};
  const matchedSkills = application.matched_skills || [];
  const missingSkills = application.missing_skills || [];
  const transitions = application.allowed_transitions || [];
  const assessments = application.assessments || [];
  const interviewReviews = application.interview_reviews || [];
  const aiInterviewRuns = application.ai_interview_runs || [];
  const cvOverview = buildCvOverview({
    candidate,
    applications: [application],
    matchedSkills,
    missingSkills,
    documents: application.candidate?.documents || []
  });
  return (
    <section className="panel route-record-panel candidate-route-profile application-route-profile">
      <div className="candidate-route-hero">
        <div>
          <span>Application and candidate profile</span>
          <h2>{candidate.full_name || application.candidate_name || "Application"}</h2>
          <p>{requisition.req_code} - {requisition.title} - {application.stage}</p>
        </div>
        <div className="candidate-route-actions">
          <StatusPill value={application.status || application.stage} />
          <button className="small-action" type="button" onClick={onClose}>Close</button>
        </div>
      </div>
      <FieldGrid items={[
        { label: "AI match", value: `${application.score || 0}%` },
        { label: "Current stage", value: application.stage },
        { label: "Source", value: application.source },
        { label: "Last updated", value: formatDate(application.updated_at) },
        { label: "Location", value: candidate.location },
        { label: "Work authorization", value: candidate.work_auth }
      ]} />

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>CV overview for recruiter</h3><span>Local NLP</span></div>
          <div className="cv-overview-card">
            <strong>{cvOverview.headline}</strong>
            {cvOverview.summary.map((line) => <p key={line}>{line}</p>)}
          </div>
        </section>
        <section className="mini-section">
          <div className="mini-heading"><h3>Stage movement</h3><span>{transitions.length || "No"} moves</span></div>
          <p className="muted-copy">These moves are controlled by the backend state machine and will ask for confirmation where required.</p>
          <div className="application-transition-grid">
            {transitions.map((transition) => (
              <button className="small-action" type="button" key={transition.label} onClick={() => onApplicationTransition?.(application, transition.target_stage)}>
                {transition.label}
              </button>
            ))}
            {!transitions.length && <button className="small-action ghost-action" type="button" disabled>No valid move from this stage</button>}
          </div>
        </section>
      </div>

      {application.recruiter_review_workspace && (
        <div className="candidate-route-grid recruiter-review-evidence-grid">
          <section className="mini-section recruiter-review-section">
            <div className="mini-heading"><h3>AI screening evidence</h3><span>{assessments.length}</span></div>
            <div className="route-simple-list">
              {assessments.map((assessment) => (
                <p key={`assessment-${assessment.id}`}>
                  <strong>{String(assessment.type || "AI test").replaceAll("_", " ")} · {assessment.score ?? "Not scored"}/100</strong>
                  <span>{assessment.status} · {assessment.provider} · completed {formatDate(assessment.completed_at)}</span>
                </p>
              ))}
              {!assessments.length && <p className="muted-copy">No AI screening assessment has been completed for this application.</p>}
            </div>
          </section>
          <section className="mini-section recruiter-review-section">
            <div className="mini-heading"><h3>AI interview results</h3><span>{aiInterviewRuns.length}</span></div>
            <div className="route-simple-list">
              {aiInterviewRuns.map((run) => (
                <p key={`ai-run-${run.id}`}>
                  <strong>{String(run.agent_type || "AI interview").replaceAll("_", " ")} · {run.score ?? "Awaiting score"}</strong>
                  <span>{run.status} · {run.recommendation || "Human review required"}</span>
                </p>
              ))}
              {!aiInterviewRuns.length && <p className="muted-copy">No AI interview result is attached to this application.</p>}
            </div>
          </section>
        </div>
      )}

      {application.recruiter_review_workspace && (
        <section className="mini-section recruiter-scorecard-section">
          <div className="mini-heading"><h3>Interview scorecards and reviewer comments</h3><span>{interviewReviews.length}</span></div>
          <div className="recruiter-scorecard-list">
            {interviewReviews.map((review) => (
              <article className="recruiter-scorecard" key={`review-${review.id}`}>
                <div>
                  <span>{review.interview_type || "Interview"}</span>
                  <strong>{review.overall}/100</strong>
                </div>
                <p>{review.comments || "No reviewer comments recorded."}</p>
                <div className="tag-row">
                  {Object.entries(review.criteria || {}).map(([criterion, score]) => <em key={criterion}>{criterion.replaceAll("_", " ")}: {String(score)}</em>)}
                </div>
                <small>{review.reviewer_name || "Authorized reviewer"} · {review.interview_outcome} · submitted {formatDate(review.submitted_at)}</small>
              </article>
            ))}
            {!interviewReviews.length && <p className="muted-copy">No interviewer scorecards have been submitted yet.</p>}
          </div>
        </section>
      )}

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>Matched skills</h3><span>{matchedSkills.length}</span></div>
          <TagRow items={matchedSkills} empty="No matched skills stored" />
        </section>
        <section className="mini-section">
          <div className="mini-heading"><h3>Gaps to verify</h3><span>{missingSkills.length}</span></div>
          <TagRow items={missingSkills} empty="No missing skills flagged" />
        </section>
      </div>

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>Candidate context</h3><span>{candidate.consent_flag ? "Consent ready" : "Consent pending"}</span></div>
          <FieldGrid items={[
            { label: "Email", value: candidate.email },
            { label: "Phone", value: candidate.phone },
            { label: "Notice", value: `${candidate.notice_period_days ?? 0} days` },
            { label: "Expected CTC", value: formatMoney(candidate.expected_ctc, candidate.currency) }
          ]} />
          {candidate.id && <button className="small-action" type="button" onClick={() => onNavigate?.(`/app/candidates/${candidate.id}`)}>Open full candidate profile</button>}
        </section>
        <section className="mini-section">
          <div className="mini-heading"><h3>Related activity</h3><span>{(application.interviews || []).length + (application.offers || []).length}</span></div>
          <div className="route-simple-list">
            {(application.interviews || []).slice(0, 4).map((interview) => (
              <p key={`interview-${interview.id}`}><strong>{interview.type}</strong><span>{interview.outcome} - {formatDate(interview.scheduled_start)}</span></p>
            ))}
            {(application.offers || []).slice(0, 4).map((offer) => (
              <p key={`offer-${offer.id}`}><strong>{offer.status}</strong><span>{formatMoney(offer.base_amount, offer.currency)} - expires {formatDate(offer.expiry_date)}</span></p>
            ))}
            {!(application.interviews || []).length && !(application.offers || []).length && <p className="muted-copy">No interviews or offers are attached to this application yet.</p>}
          </div>
        </section>
      </div>
    </section>
  );
}

function asArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === "string") {
    return value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
  }
  if (typeof value === "object") return Object.values(value).flat().filter(Boolean);
  return [];
}

function buildServiceRequirementAi(record) {
  const skills = asArray(record.required_skills || record.skills || record.required_skills_json);
  const priority = String(record.priority || "Medium");
  const status = String(record.status || "Submitted");
  const headcount = Number(record.headcount || record.openings || 0);
  const hasBudget = Number(record.budget_min || 0) > 0 || Number(record.budget_max || 0) > 0;
  const linked = Boolean(record.requisition_id || record.requisition_code);
  const commercialReady = /approved|ready|active/i.test(String(record.commercial_status || record.contract_status || record.status || ""));
  const recommendations = [
    linked
      ? "Internal RMM requisition is linked, so downstream recruiter assignment can stay attached to one hiring record."
      : "Link this demand to an internal requisition before recruiter delivery to prevent duplicate queues.",
    skills.length >= 3
      ? `Skill definition is usable for AI matching: ${skills.slice(0, 5).join(", ")}.`
      : "Skill definition is thin. Add must-have technologies, domain context, and interview focus areas before assignment.",
    hasBudget
      ? "Budget guardrail is present, so Sales/DM can compare compensation fit before shortlist movement."
      : "Budget guardrail is missing. Capture salary range or commercial constraint before approving delivery.",
    commercialReady
      ? "Commercial/readiness status does not appear blocked from the current record."
      : "Confirm commercial readiness and client agreement before moving this requirement into active delivery.",
    priority.toLowerCase() === "critical" || headcount > 3
      ? "Capacity warning: high priority or multi-opening demand should be assigned with a target closure date and backup recruiter."
      : "Capacity looks manageable if a named recruiter and target date are assigned."
  ];
  const score = [
    linked ? 20 : 0,
    skills.length >= 3 ? 20 : skills.length ? 10 : 0,
    hasBudget ? 20 : 0,
    commercialReady ? 15 : 5,
    status.toLowerCase().includes("approved") ? 15 : 5,
    headcount ? 10 : 0
  ].reduce((sum, value) => sum + value, 0);
  return { skills, recommendations, score: Math.min(score, 100) };
}

function ServiceRequirementRouteProfile({ data, onClose, onNavigate }) {
  const requirement = data.record || {};
  const title = requirement.title || requirement.requirement_title || "Service requirement";
  const clientName = requirement.service_client_name || requirement.client_name || "Client";
  const requirementCode = requirement.requirement_code || requirement.code || "Requirement";
  const status = requirement.status || "Not set";
  const ai = buildServiceRequirementAi(requirement);
  const risk = Object.fromEntries(Object.entries(requirement.risk_summary || requirement.ai_analysis || {})
    .filter(([key]) => !requirement.client_requirement || !["jd_summary", "notes", "client_submitted_at"].includes(key)));
  const budget = requirement.budget_min || requirement.budget_max
    ? `${formatMoney(requirement.budget_min, requirement.currency || "AED")} - ${formatMoney(requirement.budget_max, requirement.currency || "AED")}`
    : "Budget not captured";
  const overview = [
    `${title} is a ${requirement.priority || "medium"} priority client demand for ${clientName}, based in ${requirement.location || "an unconfirmed location"}.`,
    `The current state is ${status}. The record should only move forward when scope, commercial readiness, approval owner, and recruiter assignment are clear.`,
    requirement.requisition_code || requirement.requisition_id
      ? `It is already linked to internal RMM demand ${requirement.requisition_code || `#${requirement.requisition_id}`}, so pipeline and candidate records can remain traceable.`
      : "It is not yet linked to an internal RMM requisition, which is the main operational gap before recruiter delivery."
  ];
  const routeSteps = [
    { label: "Client demand", value: requirement.created_at ? formatDate(requirement.created_at) : "Captured" },
    { label: "DM approval", value: /approved|recruitment|assigned|active/i.test(status) ? "Cleared or in progress" : "Pending" },
    { label: "Sales review", value: requirement.sales_owner_name || requirement.sales_handoff_status || "Not assigned" },
    { label: "Recruiter assignment", value: /assigned|active|delivery|recruitment/i.test(status) ? "Ready / active" : "Not ready" }
  ];

  return (
    <section className="panel route-record-panel route-record-page service-requirement-profile">
      <div className="candidate-route-hero service-requirement-hero">
        <div>
          <span>Requirement intelligence</span>
          <h2>{title}</h2>
          <p>{requirementCode} - {clientName} - {requirement.location || "Location not set"}</p>
        </div>
        <div className="candidate-route-actions">
          <StatusPill value={status} />
          <button className="small-action" type="button" onClick={onClose}>Close</button>
        </div>
      </div>

      {requirement.client_requirement && <RequirementPacket packet={requirement.client_requirement} />}

      <div className="service-requirement-overview">
        <section className="mini-section requirement-overview-copy">
          <div className="mini-heading"><h3>Demand overview</h3><span>{requirement.priority || "Priority not set"}</span></div>
          {overview.map((line) => <p key={line}>{line}</p>)}
        </section>
        <section className="mini-section requirement-ai-score">
          <div className="mini-heading"><h3>AI readiness score</h3><span>{ai.score}/100</span></div>
          <div className="readiness-meter" aria-label={`AI readiness score ${ai.score}`}>
            <span style={{ width: `${ai.score}%` }} />
          </div>
          <p className="muted-copy">Score combines requisition linkage, skills clarity, budget guardrail, approval state, commercial readiness, and delivery capacity risk.</p>
        </section>
      </div>

      <FieldGrid items={[
        { label: "Client", value: clientName },
        { label: "Requirement code", value: requirementCode },
        { label: "Headcount", value: requirement.headcount || requirement.openings || "Not set" },
        { label: "Department", value: requirement.department || "Not set" },
        { label: "Location", value: requirement.location || "Not set" },
        { label: "Work mode", value: requirement.work_mode || "Not set" },
        { label: "Target start", value: formatDate(requirement.target_start_date) },
        { label: "Budget", value: budget },
        { label: "Sales owner", value: requirement.sales_owner_name || "Not assigned" }
      ]} />

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>AI recommendations</h3><span>{ai.recommendations.length}</span></div>
          <div className="route-guidance-list">
            {ai.recommendations.map((line) => <p key={line}>{line}</p>)}
          </div>
        </section>
        <section className="mini-section">
          <div className="mini-heading"><h3>Approval route</h3><span>{status}</span></div>
          <div className="requirement-route-steps">
            {routeSteps.map((step, index) => (
              <div key={step.label}>
                <span>{index + 1}</span>
                <strong>{step.label}</strong>
                <small>{step.value}</small>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>Skills and screening focus</h3><span>{ai.skills.length} skills</span></div>
          <TagRow items={ai.skills} empty="No required skills captured yet" />
          <div className="route-guidance-list">
            <p>Screen for must-have functional depth, client environment fit, availability, compensation alignment, and evidence from prior delivery.</p>
            <p>{requirement.experience_level ? `Target experience level is ${requirement.experience_level}.` : "Experience level is not captured; DM/Sales should confirm seniority before recruiter assignment."}</p>
          </div>
        </section>
        <section className="mini-section">
          <div className="mini-heading"><h3>Risk and clarification signals</h3><span>{Object.keys(risk || {}).length || "Live"}</span></div>
          <div className="route-simple-list">
            {Object.keys(risk || {}).length ? Object.entries(risk).slice(0, 8).map(([key, value]) => (
              <p key={key}><strong>{toHeadline(key)}</strong><span>{normalizeRecordValue(key, value, requirement)}</span></p>
            )) : (
              <>
                <p><strong>Scope clarity</strong><span>{ai.skills.length >= 3 ? "Usable for matching" : "Needs more detail"}</span></p>
                <p><strong>Commercial readiness</strong><span>{budget === "Budget not captured" ? "Budget missing" : "Budget captured"}</span></p>
                <p><strong>Delivery readiness</strong><span>{requirement.requisition_code || requirement.requisition_id ? "Linked to RMM" : "Needs internal requisition link"}</span></p>
              </>
            )}
          </div>
        </section>
      </div>

      <section className="mini-section">
        <div className="mini-heading"><h3>Next operational actions</h3><span>Before handoff</span></div>
        <div className="segment-actions">
          <button className="small-action" type="button" onClick={() => onNavigate?.("/app/service-assignments")}>
            <BriefcaseBusiness size={14} />
            Open service assignments
          </button>
          <button className="small-action" type="button" onClick={() => onNavigate?.("/app/requisitions")}>
            <ExternalLink size={14} />
            Open internal requisitions
          </button>
          <button className="small-action ghost-action" type="button" onClick={() => onNavigate?.("/app/client-requirements")}>
            Back to requirements queue
          </button>
        </div>
      </section>
    </section>
  );
}

function OfferSignatureRouteProfile({ data, onClose, onOfferSignature }) {
  const [offer, setOffer] = useState(data.record || {});
  const [busy, setBusy] = useState(false);
  const [savingOffer, setSavingOffer] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const approvals = offer.approvals || [];
  const pendingApprovals = approvals.filter((approval) => approval.status === "Pending").length;
  const lastEnvelope = (offer.envelopes || [])[0];
  const requestCount = signatureRequestCount(offer);
  const capped = requestCount >= MAX_SIGNATURE_REQUESTS;

  useEffect(() => {
    setOffer(data.record || {});
  }, [data.record]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function saveOfferPatch(payload) {
    setSavingOffer(true);
    setError("");
    setNotice("");
    try {
      const result = await api(`/api/offers/${offer.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      if (result.offer) setOffer((current) => ({ ...current, ...result.offer }));
      setNotice("Offer detail updated.");
    } catch (err) {
      setError(err.message || "Could not update offer detail");
      throw err;
    } finally {
      setSavingOffer(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (capped) {
      setNotice(`Signature already requested twice for ${offer.candidate_name}. Check the existing envelope or candidate response before sending again.`);
      return;
    }
    setBusy(true);
    try {
      const formData = new FormData(event.currentTarget);
      const result = await onOfferSignature?.(offer, formData);
      const signature = result?.signature || {};
      const mode = signature.sent
        ? "sent through DocuSign"
        : signature.fallback_email?.sent
          ? "sent by email fallback"
          : "recorded in the local signature workflow";
      setNotice(`Signature request ${mode} for ${offer.candidate_name}. ${signature.request_count || requestCount + 1}/${signature.max_requests || MAX_SIGNATURE_REQUESTS} requests used.`);
    } catch (err) {
      const message = err.message || "Could not prepare signature request";
      if (message.toLowerCase().includes("signature request already sent")) {
        setNotice(message);
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel route-record-panel offer-signature-page">
      <div className="candidate-route-hero">
        <div>
          <span>E-signature workflow</span>
          <h2>Prepare offer signature</h2>
          <p>{offer.candidate_name} - {offer.req_code} - {offer.requisition_title}</p>
        </div>
        <div className="candidate-route-actions">
          <StatusPill value={offer.status || "Offer"} />
          <button className="small-action" type="button" onClick={onClose}>Close</button>
        </div>
      </div>

      <EditableOfferFieldGrid
        offer={offer}
        pendingApprovals={pendingApprovals}
        requestCount={requestCount}
        onSave={saveOfferPatch}
      />

      {error && <div className="form-error-summary">{error}</div>}
      {(notice || savingOffer) && <div className="success-banner module-feedback">{savingOffer ? "Saving offer detail..." : notice}</div>}

      <div className="candidate-route-grid">
        <form className="mini-section signature-page-form" onSubmit={submit}>
          <div className="mini-heading">
            <h3>Candidate signature request</h3>
            <span>{lastEnvelope ? "Prior envelope found" : "Ready"}</span>
          </div>
          <div className="form-grid">
            <label>Signer name
              <input name="signer_name" defaultValue={offer.candidate_name || ""} required />
            </label>
            <label>Candidate email
              <input name="candidate_email" type="email" defaultValue={offer.candidate_email || ""} required />
            </label>
            <label>Candidate phone
              <input name="candidate_phone" defaultValue={offer.candidate_phone || ""} placeholder="+971..." />
            </label>
            <label>Attach offer letter
              <input name="offer_letter" type="file" accept=".pdf,.doc,.docx" />
            </label>
          </div>
          <label className="full-field">Message to candidate
            <textarea name="message" defaultValue={`Please review and sign your offer for ${offer.requisition_title}.`} />
          </label>
          <p className="muted-copy">
            This sends through DocuSign when configured. If DocuSign is not configured, the workflow records the signature request and uses the email fallback where available.
          </p>
          <div className="signature-page-actions">
            <button type="button" className="small-action ghost-action" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="primary-button" type="submit" disabled={busy}>
              <FileSignature size={16} />
              {busy ? "Preparing" : capped ? "Signature requested" : "Send signature request"}
            </button>
          </div>
        </form>

        <section className="mini-section">
          <div className="mini-heading"><h3>Offer checks</h3><span>{pendingApprovals ? "Review" : "Clear"}</span></div>
          <div className="route-guidance-list">
            <p>{pendingApprovals ? `${pendingApprovals} approval step${pendingApprovals === 1 ? "" : "s"} remain pending. Confirm policy override before sending.` : "Approval route is clear for signature handoff."}</p>
            <p>{Number(offer.variance_percent || 0) > 5 ? "Compensation variance is above normal guardrails; confirm finance approval before final send." : "Compensation variance is within standard guardrails."}</p>
            <p>{offer.candidate_email ? "Candidate email is available for the envelope." : "Candidate email is required before a signature envelope can be sent."}</p>
            <p>{offer.letter_blob_id ? "A stored offer letter reference exists. You may attach a revised PDF or DOCX before sending." : "Attach the offer letter before sending the request."}</p>
          </div>
          {!!(offer.envelopes || []).length && (
            <div className="route-simple-list">
              {(offer.envelopes || []).slice(0, 4).map((envelope) => (
                <p key={envelope.id}><strong>{envelope.status || "Envelope"}</strong><span>{envelope.provider || "DocuSign"} - {formatDate(envelope.created_at)}</span></p>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}

export default function RouteRecordPanel({ data, loading, onClose, fullPage = false, role = "", onNavigate, onApplicationTransition, onOfferSignature, onEditRequisition, onRepostRequisition, requisitions, onAttachCandidate, onCandidateChanged }) {
  if (loading) {
    return <section className="panel route-record-panel"><LoadingState copy="Loading record detail" /></section>;
  }
  if (!data) return null;
  if (data.error) {
    return (
      <section className="panel route-record-panel route-error-panel">
        <div className="panel-heading">
          <div><span>Route detail</span><h2>Record unavailable</h2></div>
          <button className="small-action" type="button" onClick={onClose}>Close</button>
        </div>
        <p>{data.error}</p>
      </section>
    );
  }
  if (data.type === "candidate") return <CandidateRouteProfile key={data.record.id} {...{
    data, role, requisitions, onClose, onNavigate, onAttachCandidate, onCandidateChanged, onApplicationTransition
  }} />;
  if (data.type === "service_requirement") return <ServiceRequirementRouteProfile data={data} onClose={onClose} onNavigate={onNavigate} />;
  if (data.type === "application") {
    return (
      <ApplicationRouteProfile
        data={data}
        onClose={onClose}
        onNavigate={onNavigate}
        onApplicationTransition={onApplicationTransition}
      />
    );
  }
  if (data.type === "offer_signature") return <OfferSignatureRouteProfile data={data} onClose={onClose} onOfferSignature={onOfferSignature} />;

  return (
    <GenericRouteProfile
      type={data.type}
      data={data}
      onClose={onClose}
      fullPage={fullPage}
      role={role}
      onNavigate={onNavigate}
      onEditRequisition={onEditRequisition}
      onRepostRequisition={onRepostRequisition}
    />
  );
}
