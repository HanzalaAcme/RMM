import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  ReceiptText,
  Send,
  UsersRound,
  WalletCards
} from "lucide-react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import {
  assignRecruitmentServicesRequirement,
  confirmRecruitmentServicesPlacement,
  createRecruitmentServicesBillingInstruction,
  createRecruitmentServicesClient,
  createRecruitmentServicesContract,
  createRecruitmentServicesInvoice,
  getRecruitmentServicesInvoices,
  createRecruitmentServicesRequirement,
  getRecruitmentServicesPlacement,
  getRecruitmentServicesSubmission,
  recordRecruitmentServicesPayment,
  runRecruitmentServicesBillingInstructionAction,
  runRecruitmentServicesClientAction,
  runRecruitmentServicesInvoiceAction,
  runRecruitmentServicesRequirementAction,
  runRecruitmentServicesSubmissionAction,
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
    description: "Manage the companies ACME recruits for, their commercial terms, service regions, ownership, contract model, and operating readiness before client delivery starts."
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
  clients: [],
  contracts: [],
  requirements: [],
  assignmentQueue: [],
  assignments: [],
  submissions: [],
  placements: [],
  invoices: []
};

function activeConfig(section) {
  return serviceTabs.find((item) => item.key === section) || serviceTabs[0];
}

function formatCurrency(value, currency = "AED") {
  return `${currency} ${Number(value || 0).toLocaleString()}`;
}

function count(records) {
  return Array.isArray(records) ? records.length : 0;
}

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function actionKey(...parts) {
  return parts.filter(Boolean).join("-");
}

function isAlreadyWorkflowError(err, code) {
  return new RegExp(code, "i").test(err?.message || "");
}

function ServiceTabs({ section, onNavigate }) {
  return (
    <nav className="rs-tabs" aria-label="Client service modules">
      {serviceTabs.map((item) => (
        <button
          aria-pressed={section === item.key}
          className={section === item.key ? "active" : ""}
          key={item.key}
          onClick={() => onNavigate?.(item.key)}
          type="button"
        >
          {item.label}
        </button>
      ))}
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

function firstPresent(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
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
    ["Action", firstPresent(lastAction.action, payload.action, record.status)],
    ["Entity", firstPresent(lastAction.entity, payload.workflow, record.entity_type)],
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
    ["Status", firstPresent(record.status, record.workflow_status, record.client_status, payload.status)],
    ["Client", firstPresent(record.service_client_name, record.client_name, payload.client?.name)],
    ["Owner", firstPresent(record.primary_recruiter_name, record.account_owner_name, record.owner_name, record.recruiter_name)],
    ["Amount", record.total_amount || record.balance_due ? formatCurrency(record.total_amount || record.balance_due, record.currency) : null],
    ["Correlation", payload.correlation_id]
  ].filter(([, value]) => value !== undefined && value !== null && value !== "");
}

function workflowExplanation(payload = {}) {
  const record = resultRecord(payload);
  const lastAction = payload.last_action || record.last_action || {};
  return firstPresent(
    payload.analysis?.recommendation,
    payload.analysis?.reason,
    payload.reason,
    payload.message,
    record.notes,
    lastAction.action ? `The ${labelize(lastAction.entity || "workflow")} action was accepted by the backend and the latest record state is shown below.` : ""
  );
}

function WorkflowResultPanel({ result, onDismiss }) {
  if (!result?.payload) return null;
  const facts = workflowFacts(result.payload);
  const explanation = workflowExplanation(result.payload);
  return (
    <section className="rs-workflow-result" aria-live="polite">
      <div className="rs-workflow-result-header">
        <div>
          <span className="rs-eyebrow">Workflow result</span>
          <h3>{result.title}</h3>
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

function WorkstreamCard({ item }) {
  return (
    <article className="rs-card rs-workstream-card" title={item.description}>
      <div className="rs-card-header">
        <div>
          <span className="rs-eyebrow">Service capability</span>
          <h3>{item.label}</h3>
        </div>
        <StatusPill value={item.enabled ? "Configured" : "Feature gated"} />
      </div>
      <p>{item.description}</p>
      <span className="rs-flag-note">{item.flag}</span>
    </article>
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

const onboardingPrerequisites = [
  {
    key: "authorizedSponsor",
    label: "Authorized client sponsor",
    description: "Named business sponsor with authority to approve requirements, submissions, interviews, and commercial sign-off."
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
  industry: "Industrial technology",
  region: "GCC / MEA",
  sponsorName: "Client HR Director",
  sponsorEmail: "hr.director@nexagulf.example",
  accountOwner: "Omar Siddiqui",
  contractModel: "Contingency",
  feePercent: "12",
  paymentTerms: "30 days from joining",
  requirementSummary: "5 priority roles across operations, sales, and digital transformation.",
  targetStart: "2026-07-01",
  prerequisites: onboardingPrerequisites.reduce((acc, item) => ({ ...acc, [item.key]: item.key !== "contractTerms" }), {})
};

function ClientOnboardingRegistration({ onNavigate }) {
  const [form, setForm] = useState(initialClientOnboarding);
  const [submittedPackage, setSubmittedPackage] = useState(null);
  const [submissionError, setSubmissionError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const clientTypeProfile = clientTypeProfiles[form.clientType] || clientTypeProfiles["Corporate Client"];

  const readiness = useMemo(() => {
    const completed = onboardingPrerequisites.filter((item) => form.prerequisites[item.key]).length;
    return Math.round((completed / onboardingPrerequisites.length) * 100);
  }, [form.prerequisites]);

  const updateField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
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
          phone: ""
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
          prerequisites: form.prerequisites
        }
      });

      const client = clientResponse.client;
      let contract = null;
      let requirement = null;

      if (client?.id && form.prerequisites.contractTerms) {
        const contractResponse = await createRecruitmentServicesContract({
          service_client_id: client.id,
          fee_model: form.contractModel === "Retained search"
            ? "retained"
            : form.contractModel === "RPO support"
              ? "rpo"
              : form.contractModel === "Project hiring"
                ? "fixed_fee"
                : "contingency",
          fee_percentage: Number(form.feePercent || 0),
          currency: "AED",
          payment_terms_days: Number.parseInt(form.paymentTerms, 10) || 30,
          start_date: form.targetStart,
          status: readiness >= 75 ? "Active" : "Draft",
          terms: {
            client_type: form.clientType,
            workflow_model: clientTypeProfile.workflowModel,
            payment_terms: form.paymentTerms,
            authorized_sponsor: form.sponsorName,
            onboarding_readiness: readiness
          }
        });
        contract = contractResponse.contract;
      }

      if (client?.id && readiness >= 75) {
        const requirementResponse = await createRecruitmentServicesRequirement({
          service_client_id: client.id,
          service_contract_id: contract?.id || null,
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
            readiness,
            missing_prerequisites: onboardingPrerequisites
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
        financeStatus: contract ? `${contract.contract_code} commercial profile created` : "Commercial terms required"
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
          <p>Complete this registration before ACME starts recruitment-service delivery for a new enterprise client. The form captures the business sponsor, commercial model, data-sharing basis, and first service requirement, then routes the approved package into client accounts, requirements, assignments, submissions, and placement finance.</p>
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
            <p>Tell ACME who the client is and where the recruitment service will operate.</p>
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
                ACME account owner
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
            <h3>Enterprise prerequisites</h3>
            <StatusPill value={readiness >= 100 ? "Complete" : "In review"} />
          </div>
          {onboardingPrerequisites.map((item) => (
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

function FoundationColumn({ title, eyebrow, records = [], emptyText, children }) {
  return (
    <section className="rs-foundation-column">
      <div className="rs-card-header">
        <div>
          <span className="rs-eyebrow">{eyebrow}</span>
          <h3>{title}</h3>
        </div>
        <StatusPill value={`${records.length} records`} />
      </div>
      <div className="rs-foundation-list">
        {records.length === 0 && <p className="rs-empty-text">{emptyText}</p>}
        {records.map((record) => children(record))}
      </div>
    </section>
  );
}

function MetricGrid({ summary, foundation, section }) {
  const firstRecords = (records = [], mapper) => records.slice(0, 8).map(mapper);
  const emptyRecord = {
    title: "No records yet",
    meta: "This metric will populate as client-service workflow records are created.",
    status: "Ready"
  };

  const overviewMetrics = [
    {
      key: "active-clients",
      label: "Active clients",
      value: summary.active_clients,
      subtitle: "Live service accounts",
      icon: Building2,
      tone: "blue",
      detail: "Enterprise client accounts that are ready or active for recruitment service delivery.",
      records: firstRecords(foundation.clients, (client) => ({
        title: client.name,
        meta: `${client.client_code || "Client"} - ${client.industry || "Industry not set"} - ${client.region || "Region not set"}`,
        status: client.status || "Active"
      }))
    },
    {
      key: "open-requirements",
      label: "Open requirements",
      value: summary.open_service_requirements,
      subtitle: "Client hiring demand",
      icon: BriefcaseBusiness,
      tone: "indigo",
      detail: "Client-side hiring requirements that still need fulfilment, assignment, submission, or closure.",
      records: firstRecords(foundation.requirements, (req) => ({
        title: req.role_title || req.requirement_title || req.requirement_code,
        meta: `${req.requirement_code || "Requirement"} - ${req.client_name || "Client"} - ${req.location || "Location not set"}`,
        status: req.status || "Open"
      }))
    },
    {
      key: "assignments",
      label: "Assignments",
      value: summary.active_service_assignments,
      subtitle: "Recruiter-owned work",
      icon: UsersRound,
      tone: "cyan",
      detail: "Approved requirements with an accountable recruiter or delivery owner attached.",
      records: firstRecords(foundation.assignments, (assignment) => ({
        title: assignment.requirement_title || assignment.requirement_code,
        meta: `${assignment.primary_recruiter_name || "Recruiter not set"} - ${assignment.client_name || "Client"} - due ${assignment.due_date || "not set"}`,
        status: assignment.status || "Assigned"
      }))
    },
    {
      key: "unassigned",
      label: "Unassigned requirements",
      value: summary.unassigned_service_requirements,
      subtitle: "Needs delivery owner",
      icon: ClipboardList,
      tone: "amber",
      detail: "Approved client requirements that are waiting for a recruiter assignment before delivery can start.",
      records: firstRecords(foundation.assignmentQueue, (item) => ({
        title: item.role_title || item.requirement_title || item.requirement_code,
        meta: `${item.client_name || "Client"} - ${item.priority || "Priority not set"} - ${item.location || "Location not set"}`,
        status: item.status || "Queued"
      }))
    },
    {
      key: "submissions",
      label: "Client submissions",
      value: summary.client_submissions,
      subtitle: "Sent profile batches",
      icon: Send,
      tone: "sky",
      detail: "Candidate submission packages prepared for client review while preserving the internal candidate record.",
      records: firstRecords(foundation.submissions, (submission) => ({
        title: submission.submission_code || submission.requirement_code,
        meta: `${submission.client_name || "Client"} - ${submission.candidate_count || 0} profiles - ${submission.requirement_title || "Requirement"}`,
        status: submission.status || "Submitted"
      }))
    },
    {
      key: "shortlists",
      label: "Client shortlists",
      value: summary.client_shortlists,
      subtitle: "Accepted by client",
      icon: ClipboardCheck,
      tone: "emerald",
      detail: "Submission packages or profiles that moved from client review into a shortlist decision.",
      records: firstRecords(
        foundation.submissions.filter((item) => String(item.status || "").toLowerCase().includes("shortlist")),
        (submission) => ({
          title: submission.submission_code || submission.requirement_code,
          meta: `${submission.client_name || "Client"} - ${submission.candidate_count || 0} profiles shortlisted`,
          status: submission.status || "Shortlisted"
        })
      )
    },
    {
      key: "billing-ready",
      label: "Billing-ready placements",
      value: summary.placements_ready_for_billing,
      subtitle: "Ready for invoice",
      icon: BadgeCheck,
      tone: "violet",
      detail: "Confirmed placements that have passed the checks needed for billing instruction and invoice creation.",
      records: firstRecords(foundation.placements, (placement) => ({
        title: placement.candidate_name || placement.placement_code,
        meta: `${placement.requirement_code || "Requirement"} - ${placement.client_name || "Client"} - ${placement.package_currency || ""} ${placement.package_amount || 0}`,
        status: placement.billing_status || placement.status || "Ready"
      }))
    },
    {
      key: "open-invoices",
      label: "Open invoices",
      value: summary.open_service_invoices,
      subtitle: "Awaiting payment",
      icon: ReceiptText,
      tone: "slate",
      detail: "Issued service invoices that still need payment allocation or collections follow-up.",
      records: firstRecords(foundation.invoices, (invoice) => ({
        title: invoice.invoice_code || `Invoice #${invoice.id}`,
        meta: `${invoice.client_name || "Client"} - ${invoice.currency || ""} ${invoice.amount || 0} - due ${invoice.due_date || "not set"}`,
        status: invoice.status || "Open"
      }))
    },
    {
      key: "collections-risk",
      label: "Collections risk",
      value: summary.collections_overdue,
      subtitle: "Overdue or blocked",
      icon: AlertTriangle,
      tone: "rose",
      detail: "Invoices or placement finance items that need collections review because the payment window is at risk.",
      records: firstRecords(
        foundation.invoices.filter((invoice) => String(invoice.status || "").toLowerCase().includes("overdue")),
        (invoice) => ({
          title: invoice.invoice_code || `Invoice #${invoice.id}`,
          meta: `${invoice.client_name || "Client"} - due ${invoice.due_date || "not set"}`,
          status: invoice.status || "Risk"
        })
      )
    },
    {
      key: "revenue",
      label: "Revenue collected",
      value: Number(summary.service_revenue_collected || 0).toLocaleString(),
      subtitle: "Recognized service cash",
      icon: WalletCards,
      tone: "green",
      detail: "Collected placement-service revenue recorded from finance workflow events.",
      records: firstRecords(
        foundation.invoices.filter((invoice) => String(invoice.status || "").toLowerCase().includes("paid")),
        (invoice) => ({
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
  const selectedMetric = metrics.find((metric) => metric.key === selectedKey) || metrics[0];
  const selectedRecords = selectedMetric?.records?.length ? selectedMetric.records : [emptyRecord];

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
              onClick={() => setSelectedKey(metric.key)}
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
            {selectedRecords.map((record, index) => (
              <article className="rs-summary-record" key={`${selectedMetric.key}-${record.title}-${index}`}>
                <span className="rs-summary-record-dot" aria-hidden="true" />
                <div>
                  <strong>{record.title}</strong>
                  <span>{record.meta}</span>
                </div>
                <StatusPill value={record.status} />
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function OverviewSections({ payload, providerStates, workstreams, onNavigate }) {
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
          {workstreams.map((item) => <WorkstreamCard key={item.key} item={item} />)}
        </div>
      </section>
    </>
  );
}

function ClientAccountsSections({ payload, clients, contracts, onClientAction, busyAction }) {
  return (
    <>
      <InfoPanel eyebrow="How it works" title="Client account operating model">
        <p>Client accounts represent external companies that ACME recruits for. Each account stores the service region, ownership, onboarding status, and relationship metadata. Contracts sit underneath client accounts and define the fee model, replacement terms, payment window, SLA expectation, and billing rules used later by placement finance.</p>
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
          <FoundationColumn title="Service clients" eyebrow="Client portal" records={clients} emptyText="No service clients have been created in this tenant yet.">
            {(client) => (
              <article className="rs-foundation-record rs-action-record" key={client.id} title={`${client.name} account profile`}>
                <strong>{client.name}</strong>
                <span>{client.client_code} - {client.industry || "Industry not set"} - {client.region || "Region not set"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{client.client_type || "Corporate Client"}</span>
                  <span className="rs-chip">{client.account_owner || "Owner not assigned"}</span>
                  <span className="rs-chip">{client.client_tier || "Standard tier"}</span>
                </div>
                <StatusPill value={client.status} />
                <div className="rs-record-actions">
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("client", client.id, "verify")}
                    onClick={() => onClientAction(client, "verify")}
                    type="button"
                  >
                    Verify prerequisites
                  </button>
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("client", client.id, "approve")}
                    onClick={() => onClientAction(client, "approve")}
                    type="button"
                  >
                    Approve account
                  </button>
                  <button
                    className="rs-action-button rs-small rs-danger"
                    disabled={busyAction === actionKey("client", client.id, "suspend")}
                    onClick={() => onClientAction(client, "suspend")}
                    type="button"
                  >
                    Suspend
                  </button>
                </div>
              </article>
            )}
          </FoundationColumn>
          <FoundationColumn title="Commercial contracts" eyebrow="Commercial" records={contracts} emptyText="No client commercial contracts are active for this tenant yet.">
            {(contract) => (
              <article className="rs-foundation-record rs-action-record" key={contract.id} title={`${contract.contract_code} commercial controls`}>
                <strong>{contract.contract_code}</strong>
                <span>{contract.client_name || "Client"} - {contract.fee_model || "Fee model"} - {contract.fee_percentage || 0}% fee</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{contract.payment_terms || "Payment terms not set"}</span>
                  <span className="rs-chip">{contract.replacement_days || 0} replacement days</span>
                </div>
                <StatusPill value={contract.status} />
              </article>
            )}
          </FoundationColumn>
        </div>
      </section>
    </>
  );
}

function RequirementAssignmentControl({ requirement, assignmentOptions, busyAction, onAssignRequirement }) {
  const eligibleRecruiters = (assignmentOptions || []).filter((user) =>
    user.roles?.some((role) => ["Recruiter", "TA Lead", "Admin"].includes(role))
  );
  const defaultRecruiter = eligibleRecruiters[0]?.id || assignmentOptions?.[0]?.id || "";
  const [primaryRecruiterId, setPrimaryRecruiterId] = useState(defaultRecruiter);
  const [priority, setPriority] = useState(requirement.priority || "Medium");
  const [targetClosureDate, setTargetClosureDate] = useState(addDays(14));
  const busyKey = actionKey("assign", requirement.id);
  const selectedRecruiterId = primaryRecruiterId || defaultRecruiter;
  const canAssign = Boolean(requirement.requisition_id && selectedRecruiterId);

  return (
    <div className="rs-inline-form" aria-label={`Assign ${requirement.requirement_code}`}>
      <label>
        Recruiter
        <select value={selectedRecruiterId} onChange={(event) => setPrimaryRecruiterId(event.target.value)}>
          <option value="">Choose recruiter</option>
          {eligibleRecruiters.map((user) => (
            <option key={user.id} value={user.id}>
              {user.full_name} ({user.active_service_assignments} active)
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
      <button
        className="rs-action-button rs-small"
        disabled={!canAssign || busyAction === busyKey}
        onClick={() => onAssignRequirement(requirement, {
          primary_recruiter_id: Number(selectedRecruiterId),
          priority,
          target_closure_date: targetClosureDate,
          reason: "Assigned from the Client Services delivery queue.",
          recommendation: { source: "client_services_ui", module: "service_assignments" }
        })}
        type="button"
      >
        {busyAction === busyKey ? "Assigning..." : "Assign"}
      </button>
      {!requirement.requisition_id && <p className="rs-record-note">Link this client requirement to an internal requisition before recruiter assignment.</p>}
    </div>
  );
}

function RequirementSections({ requirements, assignmentQueue, onNavigate, onRequirementAction, onReviewRequirement, busyAction }) {
  return (
    <>
      <InfoPanel
        eyebrow="Client demand"
        title="Requirement intake and RMM bridge"
        action={<button className="rs-action-button" type="button" onClick={() => onNavigate?.("requisitions")}>Open internal requisitions</button>}
      >
        <p>Client requirements capture external demand before ACME commits delivery capacity. A requirement becomes operational when it is approved, linked to an internal requisition, and routed into the recruiter assignment queue. This keeps the client-facing promise separate from the internal hiring workflow while preserving a single candidate and pipeline engine.</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <div className="rs-foundation-grid rs-two-column">
          <FoundationColumn title="Service requirements" eyebrow="Requirement intelligence" records={requirements} emptyText="No external client requirements have been captured yet.">
            {(requirement) => (
              <article className="rs-foundation-record rs-action-record" key={requirement.id} title={`${requirement.title} requirement`}>
                <strong>{requirement.title}</strong>
                <span>{requirement.requirement_code} - {requirement.service_client_name || "Client"} - {requirement.location || "Location not set"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{requirement.priority || "Priority not set"}</span>
                  <span className="rs-chip">{requirement.headcount || 0} opening{Number(requirement.headcount || 0) === 1 ? "" : "s"}</span>
                  {requirement.requisition_code && <span className="rs-chip">{requirement.requisition_code}</span>}
                </div>
                <StatusPill value={requirement.status} />
                <div className="rs-record-actions">
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("requirement", requirement.id, "analyze")}
                    onClick={() => onRequirementAction(requirement, "analyze")}
                    type="button"
                  >
                    Analyze demand
                  </button>
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("requirement", requirement.id, "submit")}
                    onClick={() => onRequirementAction(requirement, "submit")}
                    type="button"
                  >
                    Submit review
                  </button>
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("requirement", requirement.id, "sales-approve")}
                    onClick={() => onRequirementAction(requirement, "sales-approve")}
                    type="button"
                  >
                    Approve for delivery
                  </button>
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("requirement", requirement.id, "clarification")}
                    onClick={() => onRequirementAction(requirement, "clarification")}
                    type="button"
                  >
                    Ask clarification
                  </button>
                  <button
                    className="rs-action-button rs-small rs-danger"
                    disabled={busyAction === actionKey("review", requirement.id, "Reject")}
                    onClick={() => onReviewRequirement(requirement, "Reject")}
                    type="button"
                  >
                    Hold
                  </button>
                </div>
              </article>
            )}
          </FoundationColumn>
          <FoundationColumn title="Needs assignment" eyebrow="Manager action" records={assignmentQueue} emptyText="No approved service requirements are waiting for recruiter assignment.">
            {(requirement) => (
              <article className="rs-foundation-record rs-action-record" key={requirement.id} title="Assign this requirement to a recruiter">
                <strong>{requirement.title}</strong>
                <span>{requirement.requirement_code} - {requirement.requisition_code || "No requisition link"} - {requirement.priority || "Priority not set"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{requirement.location || "Location not set"}</span>
                  <span className="rs-chip">{requirement.status}</span>
                </div>
              </article>
            )}
          </FoundationColumn>
        </div>
      </section>
    </>
  );
}

function AssignmentSections({ assignmentQueue, assignments, assignmentOptions, onAssignRequirement, busyAction, onNavigate }) {
  return (
    <>
      <InfoPanel
        eyebrow="Delivery ownership"
        title="Recruiter assignment control"
        action={<button className="rs-action-button" type="button" onClick={() => onNavigate?.("planner")}>Open planning module</button>}
      >
        <p>Assignments convert approved client requirements into named recruiter work. They carry target closure dates, priority, ownership evidence, planner tasks, calendar events, audit logs, and outbox messages. This is where service managers can balance recruiter capacity and prevent client commitments from sitting without an owner.</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <div className="rs-foundation-grid rs-two-column">
          <FoundationColumn title="Waiting for assignment" eyebrow="Queue" records={assignmentQueue} emptyText="No approved service requirements are waiting for recruiter assignment.">
            {(requirement) => (
              <article className="rs-foundation-record rs-action-record" key={requirement.id}>
                <strong>{requirement.title}</strong>
                <span>{requirement.requirement_code} - {requirement.service_client_name || "Client"} - {requirement.location || "Location not set"}</span>
                <StatusPill value={requirement.status} />
                <RequirementAssignmentControl
                  assignmentOptions={assignmentOptions}
                  busyAction={busyAction}
                  onAssignRequirement={onAssignRequirement}
                  requirement={requirement}
                />
              </article>
            )}
          </FoundationColumn>
          <FoundationColumn title="Active service assignments" eyebrow="Delivery" records={assignments} emptyText="No service requirements have active recruiter assignments yet.">
            {(assignment) => (
              <article className="rs-foundation-record rs-action-record" key={assignment.id}>
                <strong>{assignment.requirement_title || assignment.requirement_code}</strong>
                <span>{assignment.requirement_code} - {assignment.primary_recruiter_name || "Recruiter"} - due {assignment.target_closure_date || "not set"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{assignment.service_client_name || "Client"}</span>
                  <span className="rs-chip">{assignment.priority || "Priority not set"}</span>
                  {assignment.requisition_code && <span className="rs-chip">{assignment.requisition_code}</span>}
                </div>
                <StatusPill value={assignment.status} />
              </article>
            )}
          </FoundationColumn>
        </div>
      </section>
    </>
  );
}

function SubmissionSections({ submissions, onSubmissionDecision, busyAction, onNavigate }) {
  return (
    <>
      <InfoPanel
        eyebrow="Client review"
        title="Submission batch workflow"
        action={<button className="rs-action-button" type="button" onClick={() => onNavigate?.("candidates")}>Open candidate directory</button>}
      >
        <p>Client submission batches package selected internal applications into a client-facing review set. The service layer can mask fields, preserve candidate consent, track client decisions, and write accepted or rejected outcomes back to the same candidate pipeline. This prevents double entry and keeps recruiters working from one candidate record.</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <div className="rs-foundation-grid">
          <FoundationColumn title="Client review batches" eyebrow="Sourcing delivery" records={submissions} emptyText="No client submission batches have been created yet.">
            {(submission) => (
              <article className="rs-foundation-record rs-action-record" key={submission.id}>
                <strong>{submission.title}</strong>
                <span>{submission.submission_code} - {submission.requirement_code || "Requirement"} - {submission.candidate_count || 0} profile{submission.candidate_count === 1 ? "" : "s"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{submission.service_client_name || "Client"}</span>
                  <span className="rs-chip">{submission.requisition_code || "No requisition code"}</span>
                </div>
                <StatusPill value={submission.status} />
                <div className="rs-record-actions">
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
                </div>
              </article>
            )}
          </FoundationColumn>
        </div>
      </section>
    </>
  );
}

function FinanceSections({ placements, invoices, onCreateBilling, onCreateInvoice, onInvoiceAction, onRecordPayment, busyAction, onNavigate }) {
  return (
    <>
      <InfoPanel
        eyebrow="Commercial control"
        title="Placement, invoice, and collections lifecycle"
        action={<button className="rs-action-button" type="button" onClick={() => onNavigate?.("offers")}>Open offers</button>}
      >
        <p>Placement finance starts once a client-service candidate has joined or becomes billing eligible. The module calculates fees from the client contract, prepares billing instructions, issues service invoices, records payments, and highlights overdue balances for collections follow-up.</p>
      </InfoPanel>

      <section className="panel rs-panel">
        <div className="rs-foundation-grid rs-two-column">
          <FoundationColumn title="Placed candidates" eyebrow="Billing trigger" records={placements} emptyText="No service placements are billing-ready yet.">
            {(placement) => (
              <article className="rs-foundation-record rs-action-record" key={placement.id}>
                <strong>{placement.candidate_name || "Placed candidate"}</strong>
                <span>{placement.placement_code} - {placement.requirement_title || "Requirement"} - joined {placement.joined_on || "not set"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">{formatCurrency(placement.billable_amount, placement.currency || "AED")}</span>
                  <span className="rs-chip">{placement.application_stage || "Application linked"}</span>
                </div>
                <StatusPill value={placement.status} />
                <div className="rs-record-actions">
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("billing", placement.id)}
                    onClick={() => onCreateBilling(placement)}
                    type="button"
                  >
                    Create billing instruction
                  </button>
                  <button
                    className="rs-action-button rs-small"
                    disabled={busyAction === actionKey("invoice", placement.id)}
                    onClick={() => onCreateInvoice(placement)}
                    type="button"
                  >
                    Issue invoice
                  </button>
                </div>
              </article>
            )}
          </FoundationColumn>
          <FoundationColumn title="Service invoices" eyebrow="Collections" records={invoices} emptyText="No placement invoices have been issued yet.">
            {(invoice) => (
              <article className="rs-foundation-record rs-action-record" key={invoice.id}>
                <strong>{invoice.invoice_number}</strong>
                <span>{formatCurrency(invoice.total_amount, invoice.currency)} - due {invoice.due_date || "not set"}</span>
                <div className="rs-chip-row">
                  <span className="rs-chip">Paid {Number(invoice.amount_paid || 0).toLocaleString()}</span>
                  <span className="rs-chip">Balance {Number(invoice.balance_due || 0).toLocaleString()}</span>
                </div>
                <StatusPill value={invoice.status} />
                <div className="rs-record-actions">
                  <button
                    className="rs-action-button rs-small"
                    disabled={["Submitted", "Acknowledged", "Paid"].includes(invoice.status) || busyAction === actionKey("invoice-action", invoice.id, "submit")}
                    onClick={() => onInvoiceAction(invoice, "submit")}
                    type="button"
                  >
                    Submit invoice
                  </button>
                  <button
                    className="rs-action-button rs-small"
                    disabled={["Acknowledged", "Paid"].includes(invoice.status) || busyAction === actionKey("invoice-action", invoice.id, "acknowledge")}
                    onClick={() => onInvoiceAction(invoice, "acknowledge")}
                    type="button"
                  >
                    Acknowledge
                  </button>
                  <button
                    className="rs-action-button rs-small"
                    disabled={Number(invoice.balance_due || 0) <= 0 || busyAction === actionKey("payment", invoice.id)}
                    onClick={() => onRecordPayment(invoice)}
                    type="button"
                  >
                    Record payment
                  </button>
                </div>
              </article>
            )}
          </FoundationColumn>
        </div>
      </section>
    </>
  );
}

export default function RecruitmentServicesDashboard({
  section = "recruitment-services",
  onNavigate,
  status,
  dashboard,
  foundation = emptyFoundation,
  assignmentOptions = [],
  loading,
  error,
  onRefresh
}) {
  const [busyAction, setBusyAction] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionResult, setActionResult] = useState(null);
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
  const config = activeConfig(section);
  const workstreams = payload.workstreams || [];
  const providerStates = payload.provider_states || [];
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
  const showClientAccounts = showOverview || section === "client-accounts";
  const showRequirements = showOverview || section === "client-requirements";
  const showAssignments = showOverview || section === "service-assignments";
  const showSubmissions = showOverview || section === "client-submissions";
  const showFinance = showOverview || section === "placement-finance";

  const runAction = async (key, successMessage, runner) => {
    setBusyAction(key);
    setActionMessage("");
    setActionError("");
    setActionResult(null);
    try {
      const result = await runner();
      await onRefresh?.();
      setActionMessage(successMessage);
      setActionResult({ title: successMessage, payload: result || {}, at: new Date().toISOString() });
      window.setTimeout(() => setActionMessage(""), 2400);
      return result;
    } catch (err) {
      setActionError(err.message || "The workflow action could not be completed.");
      setActionResult(null);
    } finally {
      setBusyAction("");
    }
    return null;
  };

  const handleClientAction = (client, action) => {
    const actionLabels = {
      verify: "prerequisites verified",
      approve: "account approved",
      reject: "account rejected",
      suspend: "account suspended"
    };
    runAction(
      actionKey("client", client.id, action),
      `${client.name} ${actionLabels[action] || "updated"}.`,
      () => runRecruitmentServicesClientAction(client.id, action, {
        reason: `Client ${actionLabels[action] || action} from the Client Services workspace.`,
        metadata: {
          source: "client_services_ui",
          module: "client_accounts",
          client_type: client.client_type || "Corporate Client"
        }
      })
    );
  };

  const handleRequirementAction = (requirement, action) => {
    const messages = {
      submit: "submitted for sales review",
      "sales-approve": "approved for recruiter delivery",
      clarification: "sent back for client clarification",
      analyze: "analyzed for delivery feasibility"
    };
    const reasons = {
      submit: "Client requirement submitted with commercial, sponsor, and delivery prerequisites for review.",
      "sales-approve": "Sales and commercial readiness approved; requirement can move to recruiter assignment.",
      clarification: "Client clarification is required before ACME commits recruiter delivery capacity.",
      analyze: "Requirement analyzed for sourcing feasibility, duplicate demand risk, and next best action."
    };
    runAction(
      actionKey("requirement", requirement.id, action),
      `${requirement.requirement_code} ${messages[action] || "updated"}.`,
      () => runRecruitmentServicesRequirementAction(requirement.id, action, {
        reason: reasons[action],
        notes: "Workflow gate triggered from the Client Services workspace.",
        metadata: {
          source: "client_services_ui",
          module: "client_requirements",
          client_name: requirement.service_client_name
        }
      })
    );
  };

  const handleReviewRequirement = (requirement, decision) => {
    const reason = decision === "Approve"
      ? "Commercial, sponsor, and delivery prerequisites are ready for recruiter assignment."
      : decision === "Reject"
        ? "Requirement is on hold until the client corrects scope, commercial terms, or operating prerequisites."
        : "Client clarification is required before ACME commits recruiter delivery capacity.";
    runAction(
      actionKey("review", requirement.id, decision),
      `${requirement.requirement_code} review recorded: ${decision}.`,
      () => reviewRecruitmentServicesRequirement(requirement.id, {
        decision,
        reason,
        notes: "Sales review captured from the Client Services workspace.",
        metadata: { source: "client_services_ui", module: section }
      })
    );
  };

  const handleAssignRequirement = (requirement, payload) => {
    runAction(
      actionKey("assign", requirement.id),
      `${requirement.requirement_code} assigned for recruiter delivery.`,
      () => assignRecruitmentServicesRequirement(requirement.id, payload)
    );
  };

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
    );
  };

  const handleCreateBilling = (placement) => {
    runAction(
      actionKey("billing", placement.id),
      `${placement.placement_code} billing instruction prepared and approved.`,
      async () => {
        let response;
        try {
          response = await createRecruitmentServicesBillingInstruction(placement.id, {
            billing_contact_name: "Client Finance Contact",
            billing_contact_email: "client.finance@example.com",
            purchase_order_ref: `PO-${placement.placement_code || placement.id}`,
            notes: "Billing instruction generated from Client Services placement finance.",
            metadata: { source: "client_services_ui" }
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

  const handleCreateInvoice = (placement) => {
    runAction(
      actionKey("invoice", placement.id),
      `${placement.placement_code} invoice issued or refreshed.`,
      async () => {
        let detail = await getRecruitmentServicesPlacement(placement.id);
        let instruction = detail.billing_instruction;
        if (!instruction) {
          try {
            const created = await createRecruitmentServicesBillingInstruction(placement.id, {
              billing_contact_name: "Client Finance Contact",
              billing_contact_email: "client.finance@example.com",
              purchase_order_ref: `PO-${placement.placement_code || placement.id}`,
              notes: "Billing instruction created before invoice issue.",
              metadata: { source: "client_services_ui" }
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
            invoice_date: new Date().toISOString().slice(0, 10),
            tax_amount: 0,
            metadata: { source: "client_services_ui" }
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

  const handleInvoiceAction = (invoice, action) => {
    const labels = {
      submit: "submitted to the client finance queue",
      acknowledge: "acknowledged by client finance"
    };
    runAction(
      actionKey("invoice-action", invoice.id, action),
      `${invoice.invoice_number} ${labels[action] || "updated"}.`,
      () => runRecruitmentServicesInvoiceAction(invoice.id, action, {
        reason: `Invoice ${labels[action] || action} from the Client Services placement finance workspace.`,
        notes: "Workflow gate triggered from Placement Finance.",
        metadata: { source: "client_services_ui", module: "placement_finance" }
      })
    );
  };

  const handleRecordPayment = (invoice) => {
    const amount = Number(invoice.balance_due || invoice.total_amount || 0);
    runAction(
      actionKey("payment", invoice.id),
      `${invoice.invoice_number} payment recorded.`,
      async () => {
        try {
          return await recordRecruitmentServicesPayment(invoice.id, {
            amount,
            payment_reference: `PAY-${invoice.invoice_number || invoice.id}-${Date.now().toString().slice(-5)}`,
            method: "bank_transfer",
            notes: "Payment recorded from Client Services placement finance."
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
      <ServiceTabs section={section} onNavigate={onNavigate} />
      {actionMessage && <div className="rs-action-banner success">{actionMessage}</div>}
      {actionError && <div className="rs-action-banner error">{actionError}</div>}
      <WorkflowResultPanel result={actionResult} onDismiss={() => setActionResult(null)} />

      {loading && <div className="panel rs-panel">Loading client service readiness...</div>}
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
          {showOverview && <MetricGrid summary={summary} foundation={{ clients, contracts, requirements, assignmentQueue, assignments, submissions, placements, invoices }} section={section} />}

          {showOverview && <OverviewSections payload={payload} providerStates={providerStates} workstreams={workstreams} onNavigate={onNavigate} />}
          {showClientOnboarding && <ClientOnboardingRegistration onNavigate={onNavigate} />}
          {showClientAccounts && <ClientAccountsSections payload={payload} clients={clients} contracts={contracts} busyAction={busyAction} onClientAction={handleClientAction} />}
          {showRequirements && <RequirementSections requirements={requirements} assignmentQueue={assignmentQueue} busyAction={busyAction} onNavigate={onNavigate} onRequirementAction={handleRequirementAction} onReviewRequirement={handleReviewRequirement} />}
          {showAssignments && <AssignmentSections assignmentOptions={assignmentOptions} assignmentQueue={assignmentQueue} assignments={assignments} busyAction={busyAction} onAssignRequirement={handleAssignRequirement} onNavigate={onNavigate} />}
          {showSubmissions && <SubmissionSections submissions={submissions} busyAction={busyAction} onSubmissionDecision={handleSubmissionDecision} onNavigate={onNavigate} />}
          {showFinance && <FinanceSections placements={placements} invoices={invoices} busyAction={busyAction} onCreateBilling={handleCreateBilling} onCreateInvoice={handleCreateInvoice} onInvoiceAction={handleInvoiceAction} onRecordPayment={handleRecordPayment} onNavigate={onNavigate} />}
        </>
      )}
    </section>
  );
}
