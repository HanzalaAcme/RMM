import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, BarChart3, Bell, BriefcaseBusiness, Building2, CalendarDays, CheckCircle2, Clock, Eye, EyeOff, FileText, Linkedin, Loader2, LogIn, Mail, MapPin, MessageSquareMore, Phone, Send, ShieldCheck, UserCheck, Users, X } from "lucide-react";
import { API_BASE, api } from "../../services/api.js";
import StatusPill from "../../components/Common/StatusPill.jsx";

const rememberedStaffKey = "rmm_remembered_staff";
const staffHandoffKey = "rmm_staff_handoff";

const decisions = [
  { label: "Shortlist", icon: CheckCircle2 },
  { label: "Request Interview", icon: UserCheck },
  { label: "Hold", icon: Clock },
  { label: "Request More Profiles", icon: MessageSquareMore },
  { label: "Request Clarification", icon: MessageSquareMore },
  { label: "Reject", icon: X, danger: true }
];

function portalParams() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  const mode = parts[0] === "client-register" || (parts[0] === "client-portal" && !parts[1])
    ? "register"
    : parts[1] === "request" || parts[1] === "onboarding"
      ? "request"
      : parts[1] === "submissions" && parts[2]
        ? "submission"
        : "register";
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const capability = fragment.get("token") || query.get("token") || "";
  if (capability && mode === "submission") {
    query.delete("token");
    const cleanQuery = query.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ""}`);
  }
  return {
    mode,
    submissionId: mode === "submission" ? parts[2] : "",
    token: capability
  };
}

async function openClientResume(submissionId, candidateId, capability) {
  const popup = window.open("about:blank", "_blank", "noopener,noreferrer");
  const response = await fetch(`${API_BASE}/api/client-portal/submissions/${encodeURIComponent(submissionId)}/candidates/${encodeURIComponent(candidateId)}/resume`, {
    credentials: "include",
    cache: "no-store",
    headers: { "X-Client-Portal-Token": capability }
  });
  if (!response.ok) {
    if (popup) popup.close();
    throw new Error("The candidate resume could not be opened.");
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  if (popup) popup.location.replace(objectUrl);
  else window.open(objectUrl, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

function profileLine(profile) {
  const values = [
    profile?.location,
    profile?.work_auth,
    profile?.notice_period_days !== undefined ? `${profile.notice_period_days} days notice` : null
  ].filter(Boolean);
  return values.join(" - ");
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function clientFacingContractStatus(value) {
  const status = String(value || "").trim();
  const labels = {
    "Sent to Client": "Sent to ACME Global Hub",
    "Client Accepted": "Accepted and sent to ACME Global Hub",
    "Client Change Requested": "Change request sent to ACME Global Hub",
    "Client Changes Requested": "Changes sent to ACME Global Hub",
    Accepted: "Accepted and sent to ACME Global Hub",
    "Changes Requested": "Changes sent to ACME Global Hub",
    Waiting: "Waiting to send to ACME Global Hub"
  };
  return labels[status] || status || "Waiting to send to ACME Global Hub";
}

function formatMoneyRange(min, max, currency = "AED") {
  const format = (value) => new Intl.NumberFormat("en", { style: "currency", currency: currency || "AED", maximumFractionDigits: 0 }).format(Number(value || 0));
  if (!min && !max) return "Not set";
  if (min && max) return `${format(min)} - ${format(max)}`;
  return min ? `From ${format(min)}` : `Up to ${format(max)}`;
}

function skillList(profile) {
  return profile?.visible_skills || profile?.skills || profile?.matched_skills || [];
}

function dateInputValue(daysFromNow = 35) {
  return new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function monthGridDays(anchor = new Date()) {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const first = new Date(year, month, 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function dateKey(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

const emptyRequestForm = {
  service_client_id: "",
  client_name: "",
  client_type: "Corporate Client",
  industry: "",
  region: "",
  primary_contact_name: "",
  primary_contact_email: "",
  primary_contact_phone: "",
  title: "",
  department: "",
  location: "",
  grade: "",
  band: "",
  headcount: 1,
  target_start_date: "",
  budget_min: "",
  budget_max: "",
  currency: "AED",
  employment_type: "Permanent",
  work_mode: "Hybrid",
  sla_days: 35,
  required_skills: "",
  nice_to_have: "",
  jd_summary: "",
  notes: ""
};

function splitList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function ClientPendingApprovalGate({ result, onBack, onLogin }) {
  const client = result?.client || {};
  const requirement = result?.requirement || result?.firstRequirement || null;
  const emailDelivery = result?.email_delivery || result?.emailDelivery;
  const verificationDelivery = result?.verification_delivery;
  const isSuspended = result?.access === "suspended" || String(client.status || "").toLowerCase() === "paused";
  const emailText = emailDelivery?.sent
    ? `A confirmation email was sent to ${client.primary_contact_email}.`
    : emailDelivery
      ? "Your registration was recorded, but the confirmation email could not be sent. Contact ACME Global Hub for help."
      : "Your registration was recorded. Check your inbox for updates from ACME Global Hub.";
  const requiresVerification = client.portal_credential_status === "pending_verification";
  const verificationText = client.portal_credential_status === "active"
    ? "Your business email is verified. ACME Global Hub approval is still required before workspace access opens."
    : verificationDelivery?.sent
    ? `Check your inbox at ${client.primary_contact_email} and verify your business email before signing in.`
    : verificationDelivery
      ? "Your account was saved, but the verification email could not be sent. Contact ACME Global Hub for help before signing in."
      : requiresVerification
        ? "Verify your business email using the link in your registration email before signing in. Contact ACME Global Hub if you did not receive it."
        : "";

  return (
    <main className="client-pending-approval-page">
      <section className="client-pending-approval-card">
        <div className="client-pending-icon"><Clock size={30} /></div>
        <span>Welcome to ACME Global Hub</span>
        <h1>{isSuspended ? "Your client account is suspended" : "Your registration is waiting for approval"}</h1>
        <p>
          {isSuspended
            ? `${client.name || "This client account"} has been suspended by ACME Global Hub. Existing records are preserved, but dashboard actions are disabled until the Divisional Manager reactivates the account.`
            : `Thanks${client.primary_contact_name ? `, ${client.primary_contact_name}` : ""}. We received${client.name ? ` ${client.name}` : " your company"} and routed it to ACME Global Hub for Divisional Manager review.`}
        </p>
        <div className="client-portal-movement-grid">
          <div><span>Client</span><strong>{client.name || "New client"}</strong></div>
          <div><span>Status</span><strong>{client.status || "Pending Approval"}</strong></div>
          <div><span>Client code</span><strong>{client.client_code || "Being assigned"}</strong></div>
          <div><span>Initial requisition</span><strong>{requirement?.requirement_code || "Not submitted"}</strong></div>
        </div>
        {!isSuspended && <div className="client-approval-timeline" aria-label="Registration approval timeline">
          <div><StatusPill value="Complete" /><strong>Registration submitted</strong></div>
          <div><StatusPill value="Pending" /><strong>Email verification and DM review</strong></div>
          <div><StatusPill value="Waiting" /><strong>Workspace activated</strong></div>
        </div>}
        {!isSuspended && (
          <div className="client-pending-email-status">
            <Mail size={20} />
            <strong>{emailText}</strong>
            {verificationText && <p>{verificationText}</p>}
          </div>
        )}
        <p className="client-pending-note">
          {isSuspended
            ? "Contact ACME Global Hub before creating requisitions, reviewing submissions, or using client dashboard actions."
            : requiresVerification
              ? "After you verify your business email and ACME Global Hub approves the registration, client login will open the workspace for requisitions and shortlist reviews."
              : "Once ACME Global Hub approves the registration, client login will open the workspace for requisitions and shortlist reviews."}
        </p>
        {isSuspended && (
          <div className="client-suspended-contact" aria-label="Contact ACME Global Hub">
            <div className="client-suspended-contact-heading">
              <MessageSquareMore size={22} />
              <div>
                <span>Need help?</span>
                <strong>Contact ACME Global Hub</strong>
              </div>
            </div>
            <div className="client-suspended-contact-links">
              <a href="mailto:sales@acmeglobal.tech">
                <Mail size={19} />
                <span><small>Email</small>sales@acmeglobal.tech</span>
              </a>
              <a href="tel:+914040117942">
                <Phone size={19} />
                <span><small>Phone</small>+91 4040117942</span>
              </a>
            </div>
          </div>
        )}
        <div className="client-pending-actions">
          <button className="client-site-primary" type="button" onClick={onLogin}>Go to client login</button>
          <button className="client-site-secondary" type="button" onClick={onBack}>Back to website</button>
        </div>
      </section>
    </main>
  );
}

function ClientRequirementRequest({ registrationMode = false, embedded = false, initialClient = null, showCompanyProfile = true, onRegistered = null, onRequestCreated = null } = {}) {
  const [options, setOptions] = useState({ clients: [], departments: [], locations: [], priorities: [], work_modes: [], employment_types: [] });
  const [form, setForm] = useState(() => initialClient ? {
    ...emptyRequestForm,
    service_client_id: initialClient.id || "",
    client_name: initialClient.name || "",
    client_type: initialClient.client_type || "Corporate Client",
    industry: initialClient.industry || emptyRequestForm.industry,
    region: initialClient.region || emptyRequestForm.region,
    primary_contact_name: initialClient.primary_contact_name || "",
    primary_contact_email: initialClient.primary_contact_email || "",
    primary_contact_phone: initialClient.primary_contact_phone || ""
  } : emptyRequestForm);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    let cancelled = false;
    api("/api/client-portal/intake/options")
      .then((data) => {
        if (!cancelled) setOptions(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Client request options could not load.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!initialClient) return;
    setForm((current) => ({
      ...current,
      service_client_id: initialClient.id || "",
      client_name: initialClient.name || "",
      client_type: initialClient.client_type || current.client_type,
      industry: initialClient.industry || current.industry,
      region: initialClient.region || current.region,
      primary_contact_name: initialClient.primary_contact_name || current.primary_contact_name,
      primary_contact_email: initialClient.primary_contact_email || current.primary_contact_email,
      primary_contact_phone: initialClient.primary_contact_phone || current.primary_contact_phone
    }));
  }, [initialClient]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function selectClient(value) {
    const selected = options.clients.find((client) => String(client.id) === String(value));
    setForm((current) => ({
      ...current,
      service_client_id: value,
      client_name: selected?.name || "",
      client_type: selected?.client_type || current.client_type,
      industry: selected?.industry || current.industry,
      region: selected?.region || current.region,
      primary_contact_name: selected?.primary_contact_name || current.primary_contact_name,
      primary_contact_email: selected?.primary_contact_email || current.primary_contact_email,
      primary_contact_phone: selected?.primary_contact_phone || current.primary_contact_phone
    }));
  }

  function validateRequest(mode) {
    if (mode === "draft") return {};
    const errors = {};
    if (showCompanyProfile && !form.service_client_id) {
      if (!form.client_name.trim()) errors.client_name = "Company name is required.";
      if (!form.industry.trim()) errors.industry = "Industry is required.";
      if (!form.region.trim()) errors.region = "Region is required.";
      if (!form.primary_contact_name.trim()) errors.primary_contact_name = "Contact name is required.";
      if (!form.primary_contact_email.trim()) errors.primary_contact_email = "Contact email is required.";
    }
    if (!form.title.trim()) errors.title = "Role title is required.";
    if (!form.department.trim()) errors.department = "Department is required.";
    if (!form.location.trim()) errors.location = "Location is required.";
    if (!splitList(form.required_skills).length) errors.required_skills = "Add at least one required skill.";
    if (!form.jd_summary.trim()) errors.jd_summary = "Job description summary is required.";
    return errors;
  }

  async function selectAttachments(event) {
    const files = [...(event.target.files || [])].slice(0, 5);
    const encoded = await Promise.all(files.map((file) => new Promise((resolve, reject) => {
      if (file.size > 10 * 1024 * 1024) return reject(new Error(`${file.name} exceeds 10 MB.`));
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, type: file.type || "application/octet-stream", data_base64: String(reader.result).split(",")[1] });
      reader.onerror = () => reject(new Error(`${file.name} could not be read.`));
      reader.readAsDataURL(file);
    })));
    setAttachments(encoded);
  }

  async function submitRequest(event, mode = "submit") {
    event.preventDefault();
    setMessage("");
    setError("");
    setCreated(null);
    const validationErrors = validateRequest(mode);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length) {
      setError("Complete the highlighted required fields before submitting.");
      return;
    }
    const minimumBudget = form.budget_min === "" ? null : Number(form.budget_min);
    const maximumBudget = form.budget_max === "" ? null : Number(form.budget_max);
    if (minimumBudget !== null && maximumBudget !== null && maximumBudget <= minimumBudget) {
      setError("Maximum budget must be greater than minimum budget.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        submission_mode: mode,
        attachments,
        service_client_id: form.service_client_id ? Number(form.service_client_id) : null,
        client: {
          name: form.client_name,
          client_type: form.client_type,
          industry: form.industry,
          region: form.region,
          primary_contact_name: form.primary_contact_name,
          primary_contact_email: form.primary_contact_email,
          primary_contact_phone: form.primary_contact_phone
        },
        title: form.title,
        department: form.department,
        location: form.location,
        headcount: Number(form.headcount || 1),
        priority: form.priority || "Medium",
        grade: form.grade,
        employment_type: form.employment_type,
        work_mode: form.work_mode,
        sla_days: Number(form.sla_days || 35),
        budget_min: minimumBudget,
        budget_max: maximumBudget,
        currency: form.currency,
        target_start_date: form.target_start_date || null,
        required_skills: splitList(form.required_skills),
        nice_to_have: splitList(form.nice_to_have),
        jd_summary: form.jd_summary,
        notes: form.notes
      };
      const result = await api(registrationMode ? "/api/client-portal/register" : "/api/client-portal/requirements", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const refreshPayload = {
        id: result.requirement?.id,
        code: result.requirement?.requirement_code,
        status: result.requirement?.status,
        created_at: Date.now()
      };
      window.dispatchEvent(new CustomEvent("rmm:client-requirements-updated", { detail: refreshPayload }));
      try {
        window.localStorage.setItem("rmm:client-requirements:refresh", JSON.stringify(refreshPayload));
      } catch {
        // localStorage may be unavailable in private contexts; same-tab events still refresh the RMM view.
      }
      setCreated(result);
      setMessage(mode === "draft"
        ? `${result.requirement.requirement_code} saved as a draft.`
        : registrationMode
        ? `${result.client.client_code} registered and routed to ACME Global Hub approval. Requisitions can be created after the client account is approved.`
        : `${result.requirement.requirement_code} created and sent to DM Approvals and Client Requirements.`);
      if (registrationMode && onRegistered) onRegistered(result);
      if (!registrationMode && onRequestCreated) onRequestCreated(result);
    } catch (err) {
      setError(err.message || "Client request could not be submitted.");
    } finally {
      setBusy(false);
    }
  }

  if (registrationMode && created?.client) {
    return (
      <div className={embedded ? "client-request-embedded" : "client-portal-shell client-portal-intake-shell"}>
        <ClientPendingApprovalGate
          result={created}
          onBack={() => { window.location.href = "/client-register"; }}
          onLogin={() => { window.location.href = "/client-register?view=login"; }}
        />
      </div>
    );
  }

  return (
    <div className={embedded ? "client-request-embedded" : "client-portal-shell client-portal-intake-shell"}>
      {!embedded && (
        <section className="client-portal-hero client-intake-hero">
          <div>
            <span>{registrationMode ? "Client registration" : "Client demand intake"}</span>
            <h1>{registrationMode ? "Register with ACME Global Hub" : "Create a hiring request"}</h1>
            <p>{registrationMode
              ? "Complete the client registration and first demand request. ACME Global Hub reviews the company record, commercial setup, and requirement before activating client portal access."
              : "Submit a new demand to ACME Global Hub RMM. The request lands in Client Requirements for review, approval, assignment, sourcing, and client submission workflow."}</p>
          </div>
          <a className="client-portal-link-button" href="/login">Back to sign in</a>
        </section>
      )}

      {message && <div className="success-banner">{message}</div>}
      {error && <div className="error-banner">{error}</div>}

      <form className="client-portal-card client-request-form" onSubmit={submitRequest}>
        {showCompanyProfile && (
          <div className="client-portal-section-head">
            <div>
              <span>{registrationMode ? "Registration package" : "Client onboarding"}</span>
              <h2>{registrationMode ? "Company registration" : "Company and contact"}</h2>
            </div>
            <StatusPill value={registrationMode ? "Pending ACME Global Hub approval" : form.service_client_id ? "Existing client" : "New client request"} />
          </div>
        )}

        {showCompanyProfile && initialClient ? (
          <div className="client-request-grid client-request-readonly-grid" aria-label="Read only registered client details">
            {[
              ["Client type", form.client_type],
              ["Company name", form.client_name],
              ["Industry", form.industry],
              ["Region", form.region],
              ["Contact name", form.primary_contact_name],
              ["Contact email", form.primary_contact_email],
              ["Contact phone", form.primary_contact_phone]
            ].map(([label, value]) => (
              <div className="client-readonly-field" key={label}>
                <span>{label}</span>
                <strong>{value || "Not provided"}</strong>
              </div>
            ))}
            <div className="client-request-lock-note">
              <ShieldCheck size={18} />
              Registered company details are read-only. ACME Global Hub must approve profile changes.
            </div>
          </div>
        ) : showCompanyProfile ? (
          <div className="client-request-grid">
            {!registrationMode && options.clients.length > 0 && (
              <label>
                <span>Use existing client</span>
                <select value={form.service_client_id} onChange={(event) => selectClient(event.target.value)}>
                  <option value="">Create / request new client account</option>
                  {options.clients.map((client) => (
                    <option key={client.id} value={client.id}>{client.name} - {client.client_type}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <span>Client type</span>
              <select value={form.client_type} onChange={(event) => updateField("client_type", event.target.value)}>
                <option>Corporate Client</option>
                <option>Affiliate Company</option>
              </select>
            </label>
            <label>
              <span>Company name <b aria-hidden="true">*</b></span>
              <input aria-invalid={Boolean(fieldErrors.client_name)} value={form.client_name} onChange={(event) => updateField("client_name", event.target.value)} placeholder="Company name" required={!form.service_client_id} />
              {fieldErrors.client_name && <small className="field-error">{fieldErrors.client_name}</small>}
            </label>
            <label>
              <span>Industry <b aria-hidden="true">*</b></span>
              <input aria-invalid={Boolean(fieldErrors.industry)} value={form.industry} onChange={(event) => updateField("industry", event.target.value)} />
              {fieldErrors.industry && <small className="field-error">{fieldErrors.industry}</small>}
            </label>
            <label>
              <span>Region <b aria-hidden="true">*</b></span>
              <input aria-invalid={Boolean(fieldErrors.region)} value={form.region} onChange={(event) => updateField("region", event.target.value)} />
            </label>
            <label>
              <span>Contact name <b aria-hidden="true">*</b></span>
              <input value={form.primary_contact_name} onChange={(event) => updateField("primary_contact_name", event.target.value)} placeholder="Business sponsor" />
            </label>
            <label>
              <span>Contact email <b aria-hidden="true">*</b></span>
              <input type="email" value={form.primary_contact_email} onChange={(event) => updateField("primary_contact_email", event.target.value)} placeholder="client@example.com" />
            </label>
            <label>
              <span>Contact phone</span>
              <input value={form.primary_contact_phone} onChange={(event) => updateField("primary_contact_phone", event.target.value)} placeholder="+971..." />
            </label>
          </div>
        ) : null}

        <div className="client-portal-section-head client-request-subhead">
          <div>
            <span>Approval-routed demand</span>
            <h2>Role requirement</h2>
          </div>
        </div>

        <div className="client-request-grid">
          <label>
            <span>Role title <b aria-hidden="true">*</b></span>
            <input aria-invalid={Boolean(fieldErrors.title)} value={form.title} onChange={(event) => updateField("title", event.target.value)} required />
            {fieldErrors.title && <small className="field-error">{fieldErrors.title}</small>}
          </label>
          <label>
            <span>Department <b aria-hidden="true">*</b></span>
            <select value={form.department} onChange={(event) => updateField("department", event.target.value)}>
              {[form.department, ...options.departments].filter((value, index, arr) => value && arr.indexOf(value) === index).map((department) => <option key={department}>{department}</option>)}
            </select>
          </label>
          <label>
            <span>Location <b aria-hidden="true">*</b></span>
            <input value={form.location} onChange={(event) => updateField("location", event.target.value)} placeholder="City, country or remote region" />
          </label>
          <label>
            <span>Grade</span>
            <input value={form.grade} onChange={(event) => updateField("grade", event.target.value)} />
          </label>
          <label>
            <span>Band</span>
            <input value={form.band} onChange={(event) => updateField("band", event.target.value)} />
          </label>
          <label>
            <span>Openings</span>
            <input type="number" min="1" max="500" value={form.headcount} onChange={(event) => updateField("headcount", event.target.value)} />
          </label>
          <label>
            <span>Target start</span>
            <input type="date" value={form.target_start_date} onChange={(event) => updateField("target_start_date", event.target.value)} />
          </label>
          <label>
            <span>Priority</span>
            <select value={form.priority || "Medium"} onChange={(event) => updateField("priority", event.target.value)}>
              {(options.priorities.length ? options.priorities : ["Low", "Medium", "High", "Critical"]).map((priority) => <option key={priority}>{priority}</option>)}
            </select>
          </label>
          <label>
            <span>Budget min</span>
            <input type="number" min="0" value={form.budget_min} onChange={(event) => updateField("budget_min", event.target.value)} />
          </label>
          <label>
            <span>Budget max</span>
            <input
              type="number"
              min={form.budget_min === "" ? "0" : String(Number(form.budget_min) + 1)}
              value={form.budget_max}
              onChange={(event) => updateField("budget_max", event.target.value)}
            />
          </label>
          <label>
            <span>Currency</span>
            <input value={form.currency} onChange={(event) => updateField("currency", event.target.value.toUpperCase())} maxLength={3} />
          </label>
          <label>
            <span>Employment</span>
            <select value={form.employment_type} onChange={(event) => updateField("employment_type", event.target.value)}>
              {(options.employment_types.length ? options.employment_types : ["Permanent", "Contract", "Fixed-term", "Consulting"]).map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label>
            <span>Work mode</span>
            <select value={form.work_mode} onChange={(event) => updateField("work_mode", event.target.value)}>
              {(options.work_modes.length ? options.work_modes : ["Onsite", "Hybrid", "Remote"]).map((mode) => <option key={mode}>{mode}</option>)}
            </select>
          </label>
          <label>
            <span>SLA days</span>
            <input type="number" min="1" max="365" value={form.sla_days} onChange={(event) => updateField("sla_days", event.target.value)} />
          </label>
        </div>

        <label className="client-request-wide">
          <span>Required skills <b aria-hidden="true">*</b></span>
          <input aria-invalid={Boolean(fieldErrors.required_skills)} value={form.required_skills} onChange={(event) => updateField("required_skills", event.target.value)} placeholder="Comma separated skills" />
          {fieldErrors.required_skills && <small className="field-error">{fieldErrors.required_skills}</small>}
        </label>
        <label className="client-request-wide">
          <span>Nice to have</span>
          <input value={form.nice_to_have} onChange={(event) => updateField("nice_to_have", event.target.value)} placeholder="Comma separated skills" />
        </label>
        <label className="client-request-wide">
          <span>JD summary <b aria-hidden="true">*</b></span>
          <textarea aria-invalid={Boolean(fieldErrors.jd_summary)} value={form.jd_summary} onChange={(event) => updateField("jd_summary", event.target.value)} />
          {fieldErrors.jd_summary && <small className="field-error">{fieldErrors.jd_summary}</small>}
        </label>
        <label className="client-request-wide">
          <span>Notes for ACME Global Hub</span>
          <textarea value={form.notes} onChange={(event) => updateField("notes", event.target.value)} placeholder="Approval context, attachments to follow, interview panel notes, or commercial constraints." />
        </label>
        <label className="client-request-wide">
          <span>Job description and supporting documents</span>
          <input type="file" multiple accept=".pdf,.doc,.docx,.txt" onChange={(event) => selectAttachments(event).catch((attachmentError) => setError(attachmentError.message))} />
          <small>{attachments.length ? `${attachments.length} file(s) ready to upload` : "PDF, Word or text files; maximum 5 files and 10 MB each."}</small>
        </label>

        <div className="client-request-actions">
          <button className="rs-action-button rs-primary-action" type="submit" disabled={busy}>
            {busy ? <Loader2 className="spin" size={18} /> : <Send size={18} />}
            {registrationMode ? "Submit registration" : "Submit to ACME Global Hub"}
          </button>
          {!registrationMode && <button className="rs-action-button" type="button" disabled={busy} onClick={(event) => submitRequest(event, "draft")}>Save draft</button>}
          <button type="button" className="rs-action-button" onClick={() => setForm(initialClient ? {
            ...emptyRequestForm,
            service_client_id: initialClient.id || "",
            client_name: initialClient.name || "",
            client_type: initialClient.client_type || "Corporate Client",
            industry: initialClient.industry || emptyRequestForm.industry,
            region: initialClient.region || emptyRequestForm.region,
            primary_contact_name: initialClient.primary_contact_name || "",
            primary_contact_email: initialClient.primary_contact_email || "",
            primary_contact_phone: initialClient.primary_contact_phone || ""
          } : emptyRequestForm)} disabled={busy}>Reset</button>
          {created?.requirement && (
            <span className="client-portal-route-note">
              Sent to ACME Global Hub review queue
            </span>
          )}
        </div>
      </form>

      {created?.requirement && (
        <section className="client-portal-card client-request-result">
          <span>Workflow movement</span>
          <h2>{registrationMode ? `${created.client.client_code} moved into Client Onboarding` : `${created.requirement.requirement_code} moved into RMM Client Requirements`}</h2>
          <div className="client-portal-movement-grid">
            <div><span>Client</span><strong>{created.client.name}</strong></div>
            <div><span>Status</span><strong>{created.requirement.status}</strong></div>
            <div><span>Destination</span><strong>{created.movement.to}</strong></div>
            <div><span>Next step</span><strong>{created.movement.next_step}</strong></div>
          </div>
          <div className="client-approval-timeline">
            {(created.requirement.approval_timeline || []).map((step) => <div key={step.label}><StatusPill value={step.status} /><strong>{step.label}</strong><small>{step.at ? formatDate(step.at) : ""}</small></div>)}
          </div>
        </section>
      )}
    </div>
  );
}

const emptyClientAccountForm = {
  full_name: "",
  email: "",
  role: "",
  password: "",
  confirm_password: "",
  company_name: "",
  client_type: "Corporate Client",
  website: "",
  industry: "",
  company_size: "",
  phone: "",
  address: "",
  city: "",
  country: "UAE",
  region: "GCC/MEA"
};

function ClientAccountSignupForm({ onCreated, onBack, onSignIn }) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(emptyClientAccountForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function validateStepOne() {
    if (!form.full_name.trim() || !form.email.trim() || !form.role.trim()) return "Enter your name, email, and role.";
    if (
      form.password.length < 12
      || !/[a-z]/.test(form.password)
      || !/[A-Z]/.test(form.password)
      || !/\d/.test(form.password)
      || !/[^A-Za-z0-9]/.test(form.password)
    ) return "Password must be at least 12 characters and include upper, lower, number, and symbol.";
    if (form.password !== form.confirm_password) return "Password and confirmation do not match.";
    return "";
  }

  function validateStepTwo() {
    if (!form.company_name.trim() || !form.client_type || !form.industry.trim()) return "Enter company name, client type, and sector.";
    if (!form.phone.trim() || !form.city.trim() || !form.country.trim()) return "Enter phone number, city, and country.";
    return "";
  }

  function nextStep(event) {
    event.preventDefault();
    const message = validateStepOne();
    if (message) {
      setError(message);
      return;
    }
    setError("");
    setStep(2);
  }

  async function submitAccount(event) {
    event.preventDefault();
    const stepOneError = validateStepOne();
    const stepTwoError = validateStepTwo();
    if (stepOneError || stepTwoError) {
      setError(stepOneError || stepTwoError);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/client-portal/accounts", {
        method: "POST",
        body: JSON.stringify({
          contact: {
            full_name: form.full_name,
            email: form.email,
            role: form.role,
            password: form.password
          },
          company: {
            name: form.company_name,
            client_type: form.client_type,
            website: form.website,
            industry: form.industry,
            company_size: form.company_size,
            phone: form.phone,
            address: form.address,
            city: form.city,
            country: form.country,
            region: form.region
          }
        })
      });
      onCreated(result);
    } catch (err) {
      setError(err.message || "Client account could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="client-account-auth-page">
      <section className="client-account-orbit">
        <img src="/acme-global-logo.png" alt="ACME Global Hub" />
        <div className="client-account-rings" aria-hidden="true">
          {[
            ["D", "Divisional Manager", "top"],
            ["R", "Recruiter", "left"],
            ["S", "Senior Sales - Business Development Manager", "center"],
            ["S", "Sales - Business Development Manager", "right"],
            ["R", "Recruiter", "lower"],
            ["R", "Recruiter", "lower-right"]
          ].map(([letter, label, position]) => (
            <div className={`client-account-node ${position}`} key={`${letter}-${label}`}>
              <strong>{letter}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="client-account-orbit-copy">
          <h2>Enterprise Recruitment Management</h2>
          <p>Streamline client onboarding, requisition intake, approval routing, and recruitment delivery through ACME Global Hub.</p>
        </div>
      </section>

      <section className="client-account-form-panel">
        <button className="client-site-link client-account-back" type="button" onClick={onBack}>Back to website</button>
        <div className="client-account-form-head">
          <span>Welcome</span>
          <h1>Create your client account</h1>
          <p>Please enter your details to continue.</p>
        </div>
        <div className="client-account-toggle" aria-label="Client account mode">
          <button className={step === 1 ? "active" : ""} type="button" onClick={() => setStep(1)}>Sign Up</button>
          <button type="button" onClick={onSignIn}>Sign In</button>
        </div>
        <div className="client-account-progress">
          <strong>Step {step}: {step === 1 ? "Personal Details" : "Company Information"}</strong>
          <span><i style={{ width: step === 1 ? "50%" : "100%" }} /></span>
        </div>
        {error && <div className="error-banner">{error}</div>}
        {step === 1 ? (
          <form className="client-account-fields" onSubmit={nextStep}>
            <label>
              <span>Full Name</span>
              <input value={form.full_name} onChange={(event) => updateField("full_name", event.target.value)} placeholder="John Smith" />
            </label>
            <label>
              <span>Email</span>
              <input type="email" value={form.email} onChange={(event) => updateField("email", event.target.value)} placeholder="john.smith@company.com" />
            </label>
            <label>
              <span>Your Role</span>
              <select value={form.role} onChange={(event) => updateField("role", event.target.value)}>
                <option value="">Select your role</option>
                <option>Divisional Manager</option>
                <option>Senior Sales - Business Development Manager</option>
                <option>Sales - Business Development Manager</option>
                <option>Recruiter</option>
              </select>
            </label>
            <div className="client-account-two">
              <label>
                <span>Password</span>
                <input type="password" value={form.password} onChange={(event) => updateField("password", event.target.value)} placeholder="Create a password" />
              </label>
              <label>
                <span>Confirm Password</span>
                <input type="password" value={form.confirm_password} onChange={(event) => updateField("confirm_password", event.target.value)} placeholder="Confirm your password" />
              </label>
            </div>
            <button className="client-site-primary" type="submit">Next</button>
          </form>
        ) : (
          <form className="client-account-fields" onSubmit={submitAccount}>
            <label>
              <span>Company Name</span>
              <input value={form.company_name} onChange={(event) => updateField("company_name", event.target.value)} placeholder="ACME Corporation" />
            </label>
            <label>
              <span>Client Type</span>
              <select value={form.client_type} onChange={(event) => updateField("client_type", event.target.value)}>
                <option value="">Select client type</option>
                <option>Corporate Client</option>
                <option>Affiliate Company</option>
              </select>
            </label>
            <div className="client-account-two">
              <label>
                <span>Company Website</span>
                <input value={form.website} onChange={(event) => updateField("website", event.target.value)} placeholder="https://company.com" />
              </label>
              <label>
                <span>Sector</span>
                <input value={form.industry} onChange={(event) => updateField("industry", event.target.value)} placeholder="e.g. Technology" />
              </label>
            </div>
            <div className="client-account-two">
              <label>
                <span>Company Size</span>
                <input value={form.company_size} onChange={(event) => updateField("company_size", event.target.value)} placeholder="e.g. 100-500" />
              </label>
              <label>
                <span>Phone Number</span>
                <input value={form.phone} onChange={(event) => updateField("phone", event.target.value)} placeholder="+971 50 123 4567" />
              </label>
            </div>
            <label>
              <span>Address</span>
              <input value={form.address} onChange={(event) => updateField("address", event.target.value)} placeholder="Business address" />
            </label>
            <div className="client-account-two">
              <label>
                <span>City</span>
                <input value={form.city} onChange={(event) => updateField("city", event.target.value)} placeholder="Dubai" />
              </label>
              <label>
                <span>Country</span>
                <input value={form.country} onChange={(event) => updateField("country", event.target.value)} placeholder="UAE" />
              </label>
            </div>
            <div className="client-account-actions">
              <button className="client-site-secondary" type="button" onClick={() => setStep(1)}>Back</button>
              <button className="client-site-primary" type="submit" disabled={busy}>{busy ? <Loader2 className="spin" size={18} /> : null} Create Account</button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}

const clientSessionKey = "acmeGlobalHubClientAccount";
const clientMotion = {
  hidden: { opacity: 0, y: 22 },
  show: { opacity: 1, y: 0, transition: { duration: 0.62, ease: "easeOut" } }
};
const clientImageUrls = {
  hero: "https://images.unsplash.com/photo-1551836022-d5d88e9218df?auto=format&fit=crop&w=1200&q=80",
  collaboration: "https://images.unsplash.com/photo-1556761175-b413da4baf72?auto=format&fit=crop&w=1000&q=80",
  interview: "https://images.unsplash.com/photo-1560264280-88b68371db39?auto=format&fit=crop&w=1000&q=80"
};
const rmmDashboardScreens = [
  {
    src: "/rmm-live-command-center-v2.png",
    label: "Command Center"
  },
  {
    src: "/rmm-live-analytics-v2.png",
    label: "Analytics"
  },
  {
    src: "/rmm-live-requisitions-v2.png",
    label: "Requisitions"
  }
];

function RmmDashboardPreview({ screen, index }) {
  return (
    <img
      className={`client-site-rmm-shot client-site-rmm-shot-${index + 1}`}
      src={screen.src}
      alt={`${screen.label} live screenshot from the current ACME Global Hub RMM`}
    />
  );
}

function readClientSession() {
  try {
    return JSON.parse(window.localStorage.getItem(clientSessionKey) || "null");
  } catch {
    return null;
  }
}

function writeClientSession(session) {
  window.localStorage.setItem(clientSessionKey, JSON.stringify(session));
}

function clientRegisterViewFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");
  return ["landing", "about", "raas", "signup", "login", "forgot-password", "reset-password", "verify-email", "workspace", "pending", "employee-login"].includes(view) ? view : "landing";
}

function clientRegisterUrlForView(view) {
  if (view === "landing") return "/client-register";
  const token = new URLSearchParams(window.location.search).get("token");
  return `/client-register?view=${encodeURIComponent(view)}${token && ["reset-password", "verify-email"].includes(view) ? `&token=${encodeURIComponent(token)}` : ""}`;
}

const clientStageFeatures = [
  {
    key: "register",
    label: "Register",
    eyebrow: "Client account setup",
    title: "Register once and open a controlled client workspace",
    description: "The client creates an account with company, sponsor, contact, region, billing, and first-demand details before ACME Global Hub starts delivery.",
    cards: [
      ["Company profile", "Capture client type, sector, region, sponsor, contact email, phone, and commercial context."],
      ["Approval routing", "New accounts enter ACME Global Hub review before they can send live recruitment demand."],
      ["Workspace access", "Approved clients return to a private workspace for future requisitions and shortlist decisions."]
    ]
  },
  {
    key: "requisitions",
    label: "Requisitions",
    eyebrow: "Demand creation",
    title: "Create hiring demand directly into the RMM workflow",
    description: "Clients submit role requirements that become service requirements for internal review, recruiter assignment, and delivery planning.",
    cards: [
      ["Role intake", "Role title, department, location, grade, work mode, headcount, target date, and SLA are captured."],
      ["Budget and skills", "Budget range, currency, required skills, nice-to-have skills, and JD summary are sent with the demand."],
      ["RMM handoff", "Submitted demand appears inside Client Requirements for ACME Global Hub teams to review and progress."]
    ]
  },
  {
    key: "shortlists",
    label: "Shortlists",
    eyebrow: "Client review",
    title: "Review shortlisted candidates without entering the staff RMM",
    description: "Recruiters send curated shortlist packets to the client portal, where clients can record decisions against each profile.",
    cards: [
      ["Profile packet", "Client-facing packets show masked candidate details, match signals, skills, summaries, and attached documents."],
      ["Decision buttons", "Shortlist, reject, hold, request clarification, request interview, or ask for more profiles."],
      ["Pipeline update", "Each client decision writes back to the same recruitment pipeline so staff see the movement instantly."]
    ]
  },
  {
    key: "interviews",
    label: "Interviews",
    eyebrow: "Interview coordination",
    title: "Turn client interest into scheduled interview activity",
    description: "Interview requests collect notes and preferred availability, then route the profile to the interview workflow inside RMM.",
    cards: [
      ["Availability capture", "Clients can add interview notes, timing preferences, and requested panel context."],
      ["Recruiter follow-up", "The recruitment team receives the client action and can schedule, confirm, and track feedback."],
      ["Status visibility", "Interview status stays tied to the requisition, candidate, and client shortlist packet."]
    ]
  },
  {
    key: "offers",
    label: "Offers",
    eyebrow: "Offer and placement",
    title: "Move selected candidates into offer, onboarding, and finance",
    description: "Once the client selects a candidate, ACME Global Hub can prepare the offer, manage acceptance, and trigger placement finance.",
    cards: [
      ["Offer trigger", "Accepted client decisions can move candidates into offer management with package and approval details."],
      ["Onboarding readiness", "Pre-boarding tasks and document collection are connected after offer acceptance."],
      ["Finance handoff", "Joined placements can create billing instructions, invoices, and collection follow-up."]
    ]
  }
];

function ClientWorkspaceDashboard({ session, onSignOut, onNotice }) {
  const clientEmail = session?.portal_user?.email || session?.client?.primary_contact_email || "";
  const [dashboard, setDashboard] = useState(null);
  const [activeTab, setActiveTab] = useState("requisitions");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [commentByApplication, setCommentByApplication] = useState({});
  const [scheduleByApplication, setScheduleByApplication] = useState({});
  const [replyByRequirement, setReplyByRequirement] = useState({});
  const [commentByContract, setCommentByContract] = useState({});
  const [movement, setMovement] = useState(null);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const [selectedPlanningDate, setSelectedPlanningDate] = useState(() => dateKey(new Date()));
  const [clientPlannerEvents, setClientPlannerEvents] = useState([]);
  const [plannerDraft, setPlannerDraft] = useState({
    type: "Interview",
    title: "",
    time: "10:00",
    notes: ""
  });
  const [inviteDraft, setInviteDraft] = useState({ full_name: "", email: "", role: "Member" });

  const summary = dashboard?.summary || {};
  const requirements = dashboard?.requirements || [];
  const clarificationRequests = dashboard?.clarification_requests || [];
  const rejectedRequirements = dashboard?.rejected_requirements || [];
  const contracts = dashboard?.contracts || [];
  const submissions = dashboard?.submissions || [];
  const interviews = dashboard?.interviews || [];
  const offers = dashboard?.offers || [];
  const invoices = dashboard?.invoices || [];
  const client = dashboard?.client || session?.client || {};
  const portalUser = dashboard?.portal_user || session?.portal_user || null;
  const portalUsers = dashboard?.portal_users || [];
  const notifications = (dashboard?.notifications || []).filter((item) => (
    !item.service_client_id || !client.id || Number(item.service_client_id) === Number(client.id)
  ));
  const candidates = submissions.flatMap((submission) => (submission.candidates || []).map((candidate) => ({ ...candidate, submission })));
  const submissionReviewPackets = submissions.filter((submission) => (submission.candidates || []).length > 0);
  const pendingSubmissionDecisions = submissionReviewPackets.reduce((total, submission) => (
    total + (submission.candidates || []).filter((candidate) => !candidate.decision_at).length
  ), 0);
  const plannerStorageKey = `client-planner-events:${client.id || clientEmail || "anonymous"}`;
  const backendPlanningItems = useMemo(() => {
    const items = [
      ...requirements.map((req) => ({
        id: `req-${req.id}`,
        date: req.target_start_date || req.created_at,
        type: "Requisition",
        title: req.title,
        subtitle: `${req.requirement_code} - ${req.status}`,
        status: req.status
      })),
      ...contracts.map((contract) => ({
        id: `contract-${contract.id}`,
        date: contract.updated_at || contract.start_date,
        type: "Contract",
        title: contract.contract_code,
        subtitle: `${clientFacingContractStatus(contract.status)} - ${contract.fee_model || "Fee model"}`,
        status: clientFacingContractStatus(contract.status)
      })),
      ...submissions.map((submission) => ({
        id: `sub-${submission.id}`,
        date: submission.submitted_at || submission.updated_at,
        type: "Candidate packet",
        title: submission.title || submission.requirement_title,
        subtitle: `${submission.submission_code} - ${submission.status}`,
        status: submission.status
      })),
      ...interviews.map((interview) => ({
        id: `int-${interview.id}`,
        date: interview.scheduled_start,
        type: "Interview",
        title: interview.candidate_name,
        subtitle: `${interview.requirement_code} - ${interview.mode}`,
        status: interview.outcome
      })),
      ...offers.map((offer) => ({
        id: `offer-${offer.id}`,
        date: offer.expiry_date || offer.created_at,
        type: "Offer",
        title: offer.candidate_name,
        subtitle: `${offer.requirement_code} - expires ${formatDate(offer.expiry_date)}`,
        status: offer.status
      })),
      ...invoices.map((invoice) => ({
        id: `invoice-${invoice.id}`,
        date: invoice.due_date,
        type: "Invoice",
        title: invoice.invoice_number,
        subtitle: `${invoice.requirement_code} - ${formatMoneyRange(invoice.total_amount, null, invoice.currency)}`,
        status: invoice.status
      }))
    ];
    return items
      .filter((item) => dateKey(item.date))
      .sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime());
  }, [requirements, contracts, submissions, interviews, offers, invoices]);
  const planningItems = useMemo(() => (
    [...backendPlanningItems, ...clientPlannerEvents]
      .filter((item) => dateKey(item.date))
      .sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())
  ), [backendPlanningItems, clientPlannerEvents]);
  const planningDays = monthGridDays(calendarMonth);
  const selectedDayItems = planningItems.filter((item) => dateKey(item.date) === selectedPlanningDate);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(plannerStorageKey);
      setClientPlannerEvents(stored ? JSON.parse(stored) : []);
    } catch {
      setClientPlannerEvents([]);
    }
  }, [plannerStorageKey]);

  useEffect(() => {
    try {
      window.localStorage.setItem(plannerStorageKey, JSON.stringify(clientPlannerEvents));
    } catch {
      // Client-side calendar marks still work for the current session if storage is unavailable.
    }
  }, [plannerStorageKey, clientPlannerEvents]);

  function shiftCalendarMonth(direction) {
    setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + direction, 1));
  }

  function addPlannerEvent(event) {
    event.preventDefault();
    if (!plannerDraft.title.trim()) {
      setError("Add a title before marking this date on the client calendar.");
      return;
    }
    const dateTime = `${selectedPlanningDate}T${plannerDraft.time || "10:00"}`;
    const created = {
      id: `client-${Date.now()}`,
      date: dateTime,
      type: plannerDraft.type,
      title: plannerDraft.title.trim(),
      subtitle: plannerDraft.notes.trim() || "Client-created planning mark",
      status: "Client Mark"
    };
    setClientPlannerEvents((current) => [...current, created]);
    setPlannerDraft({ type: "Interview", title: "", time: plannerDraft.time || "10:00", notes: "" });
    setError("");
    onNotice?.(`${created.type} marked on the client calendar for ${formatDate(created.date)}.`);
  }

  function removePlannerEvent(itemId) {
    setClientPlannerEvents((current) => current.filter((item) => item.id !== itemId));
  }

  async function loadDashboard() {
    if (!clientEmail) {
      setDashboard(null);
      setError("Client session is missing the registered email. Please sign in again.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await api("/api/client-portal/dashboard", {
        method: "POST",
        body: JSON.stringify({ email: clientEmail, client_id: session?.client?.id || null })
      });
      setDashboard(data);
    } catch (err) {
      setError(err.message || "Client dashboard could not load.");
    } finally {
      setLoading(false);
    }
  }

  async function inviteClientUser(event) {
    event.preventDefault();
    setBusy("invite-client-user");
    setError("");
    try {
      const result = await api("/api/client-portal/users/invite", { method: "POST", body: JSON.stringify(inviteDraft) });
      setInviteDraft({ full_name: "", email: "", role: "Member" });
      onNotice?.(`${result.user.full_name} was invited to the ${client.name} workspace.`);
      await loadDashboard();
    } catch (err) {
      setError(err.message || "The client user could not be invited.");
    } finally {
      setBusy("");
    }
  }

  useEffect(() => {
    loadDashboard();
  }, [clientEmail]);

  function updateSchedule(applicationId, field, value) {
    setScheduleByApplication((current) => ({
      ...current,
      [applicationId]: {
        scheduled_start: dateInputValue(3),
        duration_minutes: 60,
        mode: "Teams",
        timezone: "Asia/Dubai",
        ...(current[applicationId] || {}),
        [field]: value
      }
    }));
  }

  async function decide(candidate, decision) {
    const submission = candidate.submission;
    if (!submission?.portal_token) {
      setError("This candidate packet is missing a client portal token. Ask RMM to resend it to client.");
      return;
    }
    const key = `${candidate.application_id}:${decision}`;
    setBusy(key);
    setError("");
    try {
      const result = await api(`/api/client-portal/submissions/${encodeURIComponent(submission.id)}/decisions`, {
        method: "POST",
        body: JSON.stringify({
          token: submission.portal_token,
          application_id: candidate.application_id,
          decision,
          comments: commentByApplication[candidate.application_id] || ""
        })
      });
      setMovement(result.movement || null);
      onNotice?.(`${decision} recorded for ${candidate.candidate_name}. Email confirmation was ${result.email_delivery?.sent ? "sent" : "queued/skipped by provider"}.`);
      await loadDashboard();
    } catch (err) {
      setError(err.message || "Decision could not be recorded.");
    } finally {
      setBusy("");
    }
  }

  async function scheduleInterview(candidate) {
    const submission = candidate.submission;
    const schedule = scheduleByApplication[candidate.application_id] || {};
    const selectedDate = schedule.scheduled_start || dateInputValue(3);
    if (!submission?.portal_token) {
      setError("This candidate packet is missing a client portal token. Ask RMM to resend it to client.");
      return;
    }
    const start = selectedDate.includes("T") ? selectedDate : `${selectedDate}T10:00`;
    const key = `${candidate.application_id}:schedule`;
    setBusy(key);
    setError("");
    try {
      const result = await api(`/api/client-portal/submissions/${encodeURIComponent(submission.id)}/interviews`, {
        method: "POST",
        body: JSON.stringify({
          token: submission.portal_token,
          application_id: candidate.application_id,
          scheduled_start: start,
          duration_minutes: Number(schedule.duration_minutes || 60),
          mode: schedule.mode || "Teams",
          timezone: schedule.timezone || "Asia/Dubai",
          notes: commentByApplication[candidate.application_id] || ""
        })
      });
      setMovement(result.movement || null);
      onNotice?.(`Interview scheduled for ${candidate.candidate_name}. The profile moved to Scheduled Interview queue and email confirmation was ${result.email_delivery?.sent ? "sent" : "queued/skipped by provider"}.`);
      await loadDashboard();
    } catch (err) {
      setError(err.message || "Interview could not be scheduled.");
    } finally {
      setBusy("");
    }
  }

  async function replyToRequirement(item, replyType) {
    const reply = (replyByRequirement[item.id] || "").trim();
    if (!reply) {
      setError("Write a reply before sending it to ACME Global Hub.");
      return;
    }
    const key = `requirement:${item.id}:${replyType}`;
    setBusy(key);
    setError("");
    try {
      const result = await api(`/api/client-portal/requirements/${encodeURIComponent(item.id)}/reply`, {
        method: "POST",
        body: JSON.stringify({
          email: clientEmail,
          client_id: session?.client?.id || null,
          reply,
          reply_type: replyType
        })
      });
      setMovement(result.movement || null);
      setReplyByRequirement((current) => ({ ...current, [item.id]: "" }));
      onNotice?.(`${item.requirement_code} reply sent to ACME Global Hub. Email confirmation was ${result.email_delivery?.sent ? "sent" : "queued/skipped by provider"}.`);
      await loadDashboard();
    } catch (err) {
      setError(err.message || "Reply could not be sent to ACME Global Hub.");
    } finally {
      setBusy("");
    }
  }

  async function decideContract(contract, decision) {
    const comments = (commentByContract[contract.id] || "").trim();
    const key = `contract:${contract.id}:${decision}`;
    setBusy(key);
    setError("");
    try {
      const result = await api(`/api/client-portal/contracts/${encodeURIComponent(contract.id)}/decision`, {
        method: "POST",
      body: JSON.stringify({
        email: clientEmail,
        ...(session?.client?.id ? { client_id: session.client.id } : {}),
        decision,
        comments
      })
      });
      setMovement(result.movement || null);
      setCommentByContract((current) => ({ ...current, [contract.id]: "" }));
      onNotice?.(`${contract.contract_code} ${decision === "Accept" ? "accepted" : "change request sent"}. Email confirmation was ${result.email_delivery?.sent ? "sent" : "queued/skipped by provider"}.`);
      await loadDashboard();
    } catch (err) {
      setError(err.message || "Contract response could not be sent to ACME Global Hub.");
    } finally {
      setBusy("");
    }
  }

  function clientDecisionButtonLabel(label) {
    if (label === "Shortlist") return "Approve / Shortlist";
    if (label === "Request Interview") return "Request interview";
    if (label === "Request More Profiles") return "Request more profiles";
    if (label === "Request Clarification") return "Ask clarification";
    return label;
  }

  function hasClientDecision(candidate) {
    return Boolean(candidate.decision_at);
  }

  function canClientSchedule(candidate) {
    return ["Shortlisted", "Interview Requested", "Interview Scheduled"].includes(candidate.status);
  }

  const tabs = [
    ["requisitions", "Requested Requisitions"],
    ["contracts", `Contracts${contracts.filter((contract) => contract.status === "Sent to Client").length ? ` (${contracts.filter((contract) => contract.status === "Sent to Client").length})` : ""}`],
    ["clarifications", `Clarifications${clarificationRequests.length ? ` (${clarificationRequests.length})` : ""}`],
    ["rejected", `Rejected Requisitions${rejectedRequirements.length ? ` (${rejectedRequirements.length})` : ""}`],
    ["candidates", `Received Candidate Review${pendingSubmissionDecisions ? ` (${pendingSubmissionDecisions})` : ""}`],
    ["interviews", "Interviews"],
    ["finance", "Offers & Invoices"],
    ["profile", "Company Profile"],
    ["users", `Workspace Users (${portalUsers.length})`],
    ["planning", "Planning"]
  ];

  const dashboardCards = [
    { key: "active-requisitions", label: "Active requisitions", value: summary.active_requisitions || 0, tab: "requisitions", destination: "Requested Requisitions" },
    { key: "candidate-review", label: "Candidates awaiting review", value: summary.candidates_awaiting_review || 0, tab: "candidates", destination: "Received Candidate Review" },
    { key: "scheduled-interviews", label: "Interviews scheduled", value: summary.interviews_scheduled || 0, tab: "interviews", destination: "Interviews" },
    { key: "pending-offers", label: "Offers pending", value: summary.offers_pending || 0, tab: "finance", destination: "Offers & Invoices" },
    { key: "pending-invoices", label: "Pending invoices", value: summary.pending_invoices || 0, tab: "finance", destination: "Offers & Invoices" },
    { key: "pending-actions", label: "Pending actions", value: summary.pending_actions || 0, tab: "clarifications", destination: "Clarifications" }
  ];

  function openDashboardSection(tab) {
    setActiveTab(tab);
    window.requestAnimationFrame(() => {
      document.getElementById("client-dashboard-sections")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  if (loading && !dashboard) {
    return <div className="page-loading"><Loader2 className="spin" /> Loading client dashboard</div>;
  }

  return (
    <main className="client-site-workspace-main client-dashboard-main">
      {error && <div className="error-banner">{error}</div>}
      {movement && (
        <div className="client-portal-modal-backdrop" role="presentation" onClick={() => setMovement(null)}>
          <section className="client-portal-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <button className="client-portal-modal-close" type="button" onClick={() => setMovement(null)} aria-label="Close movement summary"><X size={18} /></button>
            <span>Workflow movement recorded</span>
            <h2>{movement.candidate_name || "Client action"}</h2>
            <div className="client-portal-movement-grid">
              <div><span>Action</span><strong>{movement.decision || "Update"}</strong></div>
              <div><span>Moved to</span><strong>{movement.to_stage || movement.application_status || "Client queue"}</strong></div>
              <div><span>Status</span><strong>{movement.application_status || movement.candidate_status || "Recorded"}</strong></div>
              <div><span>Task</span><strong>{movement.task_title || movement.task_type || "RMM notified"}</strong></div>
            </div>
            <p>{movement.next_step}</p>
          </section>
        </div>
      )}
      <section className="client-workspace-hero client-dashboard-hero">
        <div>
          <span>Client dashboard</span>
          <h1>{client.name}</h1>
          <p>{client.client_code} - {client.client_type} - {client.region}</p>
        </div>
      </section>

      <section className="client-dashboard-kpis">
        {dashboardCards.map((card) => (
          <button
            key={card.key}
            type="button"
            className={activeTab === card.tab ? "active" : ""}
            onClick={() => openDashboardSection(card.tab)}
            aria-label={`${card.label}: ${card.value}. Open ${card.destination}`}
          >
            <span>{card.label}</span>
            <strong>{card.value}</strong>
            <small>Open {card.destination}</small>
          </button>
        ))}
      </section>

      <nav id="client-dashboard-sections" className="client-dashboard-tabs" aria-label="Client dashboard sections">
        {tabs.map(([key, label]) => (
          <button key={key} className={activeTab === key ? "active" : ""} type="button" onClick={() => setActiveTab(key)}>{label}</button>
        ))}
      </nav>

      {activeTab === "requisitions" && (
        <section className="client-dashboard-layout">
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head">
              <div><span>Queue</span><h2>Requested requisitions</h2></div>
              <StatusPill value={`${requirements.length} records`} />
            </div>
            <div className="client-dashboard-list">
              {requirements.map((req) => (
                <article key={req.id} className="client-dashboard-row">
                  <div><span>{req.requirement_code}</span><strong>{req.title}</strong><p>{req.department} - {req.location} - {req.headcount} position{req.headcount === 1 ? "" : "s"}</p></div>
                  <StatusPill value={req.status} />
                  <small>{req.requisition_code || "RMM requisition pending"} - {formatDate(req.target_start_date)}</small>
                </article>
              ))}
              {!requirements.length && <p className="muted-copy">No requisitions yet. Create the first demand from the form.</p>}
            </div>
          </div>
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head"><div><span>Make requisition</span><h2>Create real requirement</h2></div></div>
            <ClientRequirementRequest embedded initialClient={client} showCompanyProfile={false} onRequestCreated={async (result) => {
              onNotice?.(`${result.requirement.requirement_code} was sent to RMM Client Requirements. Email confirmation was ${result.email_delivery?.sent ? "sent" : "queued/skipped by provider"}.`);
              await loadDashboard();
            }} />
          </div>
        </section>
      )}

      {activeTab === "contracts" && (
        <section className="client-dashboard-panel">
          <div className="client-portal-section-head">
            <div><span>Commercial review</span><h2>Contracts awaiting client agreement</h2></div>
            <StatusPill value={`${contracts.length} contracts`} />
          </div>
          <div className="client-dashboard-list">
            {contracts.map((contract) => {
              const acceptance = contract.terms?.client_acceptance || {};
              const isAwaitingClient = contract.status === "Sent to Client";
              return (
                <article className="client-candidate-card" key={contract.id}>
                  <div className="client-candidate-head">
                    <div>
                      <span>{contract.contract_code} - {contract.requirement_code || "Client service contract"}</span>
                      <h2>{contract.requirement_title || "Commercial agreement"}</h2>
                      <p>{contract.fee_model} - {contract.fee_percentage}% fee - {contract.currency}</p>
                    </div>
                    <StatusPill value={clientFacingContractStatus(contract.status)} />
                  </div>
                  <div className="client-candidate-grid">
                    <div><span>Payment terms</span><strong>{contract.payment_terms_days || 0} days</strong></div>
                    <div><span>Replacement</span><strong>{contract.replacement_days || 0} days</strong></div>
                    <div><span>Start date</span><strong>{formatDate(contract.start_date)}</strong></div>
                    <div><span>Decision delivery</span><strong>{clientFacingContractStatus(acceptance.status)}</strong></div>
                  </div>
                  <div className="client-portal-text-panel compact">
                    <span>Agreement terms</span>
                    <p>By accepting, you confirm the fee model, payment terms, replacement window, billing trigger, and client-side commercial authority for this requirement.</p>
                  </div>
                  {acceptance.comments && (
                    <div className="client-portal-text-panel compact">
                      <span>Latest client comments</span>
                      <p>{acceptance.comments}</p>
                    </div>
                  )}
                  <label className="client-portal-note">
                    <span>Comments for ACME Global Hub</span>
                    <textarea
                      value={commentByContract[contract.id] || ""}
                      onChange={(event) => setCommentByContract((current) => ({ ...current, [contract.id]: event.target.value }))}
                      placeholder="Add acceptance note, PO reference, requested term changes, or billing contact details."
                    />
                  </label>
                  <div className="client-portal-actions">
                    <button
                      className="rs-action-button rs-primary-action"
                      type="button"
                      disabled={Boolean(busy) || !isAwaitingClient}
                      onClick={() => decideContract(contract, "Accept")}
                    >
                      {busy === `contract:${contract.id}:Accept` ? <Loader2 className="spin" size={16} /> : <CheckCircle2 size={16} />}
                      Accept contract
                    </button>
                    <button
                      className="rs-action-button"
                      type="button"
                      disabled={Boolean(busy) || !isAwaitingClient}
                      onClick={() => decideContract(contract, "Request Changes")}
                    >
                      {busy === `contract:${contract.id}:Request Changes` ? <Loader2 className="spin" size={16} /> : <MessageSquareMore size={16} />}
                      Request changes
                    </button>
                  </div>
                </article>
              );
            })}
            {!contracts.length && <p className="muted-copy">No commercial contracts have been sent for client review yet.</p>}
          </div>
        </section>
      )}

      {activeTab === "clarifications" && (
        <section className="client-dashboard-panel">
          <div className="client-portal-section-head">
            <div><span>Reply queue</span><h2>Clarification requests from ACME Global Hub</h2></div>
            <StatusPill value={`${clarificationRequests.length} pending`} />
          </div>
          <div className="client-dashboard-list">
            {clarificationRequests.map((item) => (
              <article className="client-candidate-card" key={item.id}>
                <div className="client-candidate-head">
                  <div>
                    <span>{item.requirement_code} - {formatDate(item.requested_at)}</span>
                    <h2>{item.title}</h2>
                    <p>{item.department} - {item.location}</p>
                  </div>
                  <StatusPill value={item.status} />
                </div>
                <div className="client-portal-text-panel compact">
                  <span>RMM clarification needed</span>
                  <p>{item.reason}</p>
                </div>
                {item.last_client_reply?.reply && (
                  <div className="client-portal-text-panel compact">
                    <span>Last client reply</span>
                    <p>{item.last_client_reply.reply}</p>
                  </div>
                )}
                <label className="client-portal-note">
                  <span>Reply to ACME Global Hub</span>
                  <textarea
                    value={replyByRequirement[item.id] || ""}
                    onChange={(event) => setReplyByRequirement((current) => ({ ...current, [item.id]: event.target.value }))}
                    placeholder="Add the missing requirement details, budget clarification, location details, timeline, or hiring context."
                  />
                </label>
                <button
                  className="rs-action-button rs-primary-action"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => replyToRequirement(item, "clarification")}
                >
                  {busy === `requirement:${item.id}:clarification` ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
                  Send reply to ACME Global Hub
                </button>
              </article>
            ))}
            {!clarificationRequests.length && <p className="muted-copy">No clarification requests are waiting for your reply.</p>}
          </div>
        </section>
      )}

      {activeTab === "rejected" && (
        <section className="client-dashboard-panel">
          <div className="client-portal-section-head">
            <div><span>Decision queue</span><h2>Rejected or on-hold requisitions</h2></div>
            <StatusPill value={`${rejectedRequirements.length} records`} />
          </div>
          <div className="client-dashboard-list">
            {rejectedRequirements.map((item) => (
              <article className="client-candidate-card" key={item.id}>
                <div className="client-candidate-head">
                  <div>
                    <span>{item.requirement_code} - {formatDate(item.requested_at)}</span>
                    <h2>{item.title}</h2>
                    <p>{item.department} - {item.location}</p>
                  </div>
                  <StatusPill value={item.status} />
                </div>
                <div className="client-portal-text-panel compact">
                  <span>RMM decision</span>
                  <p>{item.reason}</p>
                </div>
                <label className="client-portal-note">
                  <span>Reply or revision note</span>
                  <textarea
                    value={replyByRequirement[item.id] || ""}
                    onChange={(event) => setReplyByRequirement((current) => ({ ...current, [item.id]: event.target.value }))}
                    placeholder="Explain what changed, provide revised details, or ask ACME Global Hub to reconsider this requisition."
                  />
                </label>
                <button
                  className="rs-action-button rs-primary-action"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => replyToRequirement(item, "rejection")}
                >
                  {busy === `requirement:${item.id}:rejection` ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
                  Send revision reply
                </button>
              </article>
            ))}
            {!rejectedRequirements.length && <p className="muted-copy">No rejected requisitions are waiting for a client reply.</p>}
          </div>
        </section>
      )}

      {activeTab === "candidates" && (
        <section className="client-submission-review-queue">
          <div className="client-dashboard-panel client-submission-review-summary">
            <div className="client-portal-section-head">
              <div>
                <span>Client review desk</span>
                <h2>Profiles and requisitions submitted by ACME Global Hub</h2>
                <p>Review each Sales-approved packet, decide on the candidates, request more profiles when the shortlist is not enough, and schedule interviews for accepted profiles.</p>
              </div>
              <StatusPill value={`${pendingSubmissionDecisions} pending decisions`} />
            </div>
          </div>

          {submissionReviewPackets.map((submission) => {
            const packetCandidates = submission.candidates || [];
            return (
              <article className="client-submission-review-card" key={submission.id}>
                <div className="client-submission-review-head">
                  <div>
                    <span>{submission.submission_code} - {submission.requirement_code}</span>
                    <h2>{submission.title || submission.requirement_title || "Candidate submission packet"}</h2>
                    <p>{submission.client_name || client.company_name} - {submission.location || "Location not set"} - {packetCandidates.length} profile{packetCandidates.length === 1 ? "" : "s"} submitted for review.</p>
                  </div>
                  <div className="client-candidate-status">
                    <StatusPill value={submission.status || "Client Review"} />
                    <small>{formatDate(submission.submitted_at)}</small>
                  </div>
                </div>

                <div className="client-submission-meta-grid">
                  <div><span>Requisition</span><strong>{submission.requirement_code || "RMM requirement"}</strong></div>
                  <div><span>Role</span><strong>{submission.requirement_title || submission.title || "Role not set"}</strong></div>
                  <div><span>Priority</span><strong>{submission.priority || "Standard"}</strong></div>
                  <div><span>Headcount</span><strong>{submission.headcount || packetCandidates.length}</strong></div>
                </div>

                <div className="client-submission-candidate-list">
                  {packetCandidates.map((candidate) => {
                    const candidateWithSubmission = { ...candidate, submission };
                    const masked = candidate.masked_profile || {};
                    const skills = skillList(masked);
                    const schedule = scheduleByApplication[candidate.application_id] || {};
                    const decisionDone = hasClientDecision(candidate);
                    const scheduleReady = canClientSchedule(candidate);
                    return (
                      <section className="client-submission-candidate-card" key={`${submission.id}-${candidate.id}`}>
                        <div className="client-candidate-head">
                          <div>
                            <span>{candidate.application_status || "Awaiting client decision"}</span>
                            <h3>{candidate.candidate_name}</h3>
                            <p>{profileLine(masked) || submission.requirement_title || "Candidate profile submitted by ACME Global Hub."}</p>
                          </div>
                          <div className="client-candidate-status">
                            <StatusPill value={candidate.status || "Client Review"} />
                            <small>{candidate.decision_at ? `Decision: ${formatDate(candidate.decision_at)}` : "Decision pending"}</small>
                          </div>
                        </div>

                        <div className="client-candidate-grid">
                          <div><span>Match</span><strong>{candidate.suitability_score}%</strong></div>
                          <div><span>Notice</span><strong>{masked.notice_period_days !== undefined ? `${masked.notice_period_days} days` : "Not set"}</strong></div>
                          <div><span>Expected CTC</span><strong>{masked.expected_ctc ? formatMoneyRange(masked.expected_ctc, null, masked.currency) : "Not set"}</strong></div>
                          <div><span>Source</span><strong>{masked.source || "RMM"}</strong></div>
                        </div>

                        {candidate.resume && submission.portal_token ? (
                          <button
                            className="client-site-primary"
                            type="button"
                            onClick={() => openClientResume(submission.id, candidate.candidate_id, submission.portal_token).catch((resumeError) => setError(resumeError.message))}
                          >
                            <FileText size={17} />
                            View candidate resume
                          </button>
                        ) : (
                          <div className="client-portal-text-panel compact">
                            <span>Resume</span>
                            <p>No resume is attached to this submitted profile.</p>
                          </div>
                        )}

                        <div className="client-portal-text-panel compact">
                          <span>Skills and recruiter note</span>
                          <div className="client-portal-chip-row">{skills.slice(0, 12).map((skill) => <strong key={skill}>{skill}</strong>)}</div>
                          <p>{candidate.recruiter_comments || masked.suitability_summary || "Profile submitted by RMM for your review."}</p>
                        </div>

                        {candidate.ai_interview && (
                          <div className="client-portal-text-panel compact">
                            <span>AI technical interview</span>
                            <div className="client-portal-chip-row">
                              <strong>{candidate.ai_interview.status}</strong>
                              <strong>{candidate.ai_interview.scorecard_overall ?? candidate.ai_interview.score}% score</strong>
                              <strong>{candidate.ai_interview.scorecard_summary?.human_review_required ? "Human review required" : "Human reviewed"}</strong>
                            </div>
                            {candidate.ai_interview.scorecard_summary && (
                              <div className="client-ai-scorecard-grid">
                                <div><span>Questions</span><strong>{candidate.ai_interview.scorecard_summary.question_count}</strong></div>
                                <div><span>Technical</span><strong>{candidate.ai_interview.scorecard_summary.technical_score ?? "Review"}</strong></div>
                                <div><span>Communication</span><strong>{candidate.ai_interview.scorecard_summary.communication_score ?? "Review"}</strong></div>
                                <div><span>Integrity</span><strong>{candidate.ai_interview.scorecard_summary.integrity_status}</strong></div>
                              </div>
                            )}
                            {candidate.ai_interview.scorecard_summary?.strengths?.length > 0 && (
                              <div className="client-portal-chip-row">
                                {candidate.ai_interview.scorecard_summary.strengths.slice(0, 3).map((item) => <strong key={`strength-${item}`}>{item}</strong>)}
                              </div>
                            )}
                            {candidate.ai_interview.scorecard_summary?.gaps?.length > 0 && (
                              <div className="client-portal-chip-row">
                                {candidate.ai_interview.scorecard_summary.gaps.slice(0, 3).map((item) => <strong key={`gap-${item}`}>Follow-up: {item}</strong>)}
                              </div>
                            )}
                            {candidate.ai_interview.scorecard_summary?.red_flags?.length > 0 && (
                              <p>Review flags: {candidate.ai_interview.scorecard_summary.red_flags.slice(0, 3).join("; ")}</p>
                            )}
                            <p>{candidate.ai_interview.recommendation || candidate.ai_interview.scorecard_comments || "AI interview scorecard is available for this submitted candidate."}</p>
                            {candidate.ai_interview.scorecard_summary?.client_safe_note && <p>{candidate.ai_interview.scorecard_summary.client_safe_note}</p>}
                          </div>
                        )}

                        <label className="client-portal-note">
                          <span>Client decision note</span>
                          <textarea value={commentByApplication[candidate.application_id] || ""} onChange={(event) => setCommentByApplication((current) => ({ ...current, [candidate.application_id]: event.target.value }))} placeholder="Add approval notes, rejection reason, interview instructions, or request-more-profiles context." />
                        </label>

                        {decisionDone ? (
                          <div className="client-candidate-decision-state">
                            <CheckCircle2 size={18} />
                            <div>
                              <strong>{candidate.status || "Decision recorded"}</strong>
                              <span>This profile has been sent back to ACME Global Hub. You can still schedule an interview if the profile was accepted.</span>
                            </div>
                          </div>
                        ) : (
                          <div className="client-candidate-decision-bar">
                            {decisions.map((decision) => {
                              const Icon = decision.icon;
                              const key = `${candidate.application_id}:${decision.label}`;
                              return (
                                <button className={decision.danger ? "danger-action" : "rs-action-button"} disabled={Boolean(busy)} key={decision.label} onClick={() => decide(candidateWithSubmission, decision.label)} type="button">
                                  {busy === key ? <Loader2 className="spin" size={16} /> : <Icon size={16} />}
                                  {clientDecisionButtonLabel(decision.label)}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <div className={`client-dashboard-schedule client-dashboard-schedule-wide${scheduleReady ? "" : " muted-schedule"}`}>
                          <input type="datetime-local" value={schedule.scheduled_start || `${dateInputValue(3)}T10:00`} onChange={(event) => updateSchedule(candidate.application_id, "scheduled_start", event.target.value)} />
                          <select value={schedule.mode || "Teams"} onChange={(event) => updateSchedule(candidate.application_id, "mode", event.target.value)}>
                            <option>Teams</option>
                            <option>Zoom</option>
                            <option>Onsite</option>
                            <option>Phone</option>
                          </select>
                          <button className="rs-action-button rs-primary-action" type="button" disabled={Boolean(busy) || !scheduleReady} onClick={() => scheduleInterview(candidateWithSubmission)}>
                            {busy === `${candidate.application_id}:schedule` ? <Loader2 className="spin" size={16} /> : <UserCheck size={16} />}
                            Schedule interview
                          </button>
                          {!scheduleReady && <small>Approve / shortlist or request interview before booking a slot.</small>}
                        </div>
                      </section>
                    );
                  })}
                  {!packetCandidates.length && <p className="muted-copy">This submission packet does not include profiles yet.</p>}
                </div>
              </article>
            );
          })}
          {!submissionReviewPackets.length && (
            <section className="client-dashboard-panel">
              <p className="muted-copy">No Sales-approved candidate or requisition submissions have reached your client review queue yet.</p>
            </section>
          )}
        </section>
      )}

      {activeTab === "interviews" && (
        <section className="client-dashboard-panel">
          <div className="client-portal-section-head"><div><span>Calendar</span><h2>Scheduled interviews</h2></div></div>
          <div className="client-dashboard-list">
            {interviews.map((interview) => (
              <article className="client-dashboard-row" key={interview.id}>
                <div><span>{interview.requirement_code}</span><strong>{interview.candidate_name}</strong><p>{new Date(interview.scheduled_start).toLocaleString()} - {interview.mode} - {interview.timezone}</p></div>
                <StatusPill value={interview.outcome} />
              </article>
            ))}
            {!interviews.length && <p className="muted-copy">No interviews scheduled yet. Use Candidate Review to schedule one.</p>}
          </div>
        </section>
      )}

      {activeTab === "finance" && (
        <section className="client-dashboard-layout">
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head"><div><span>Offers</span><h2>Offer tracking</h2></div></div>
            <div className="client-dashboard-list">
              {offers.map((offer) => <article className="client-dashboard-row" key={offer.id}><div><span>{offer.requirement_code}</span><strong>{offer.candidate_name}</strong><p>{formatMoneyRange(offer.base_amount, null, offer.currency)} - expires {formatDate(offer.expiry_date)}</p></div><StatusPill value={offer.status} /></article>)}
              {!offers.length && <p className="muted-copy">No offers are pending for this client yet.</p>}
            </div>
          </div>
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head"><div><span>Invoices</span><h2>Billing queue</h2></div></div>
            <div className="client-dashboard-list">
              {invoices.map((invoice) => <article className="client-dashboard-row" key={invoice.id}><div><span>{invoice.invoice_number}</span><strong>{invoice.requirement_code}</strong><p>{formatMoneyRange(invoice.total_amount, null, invoice.currency)} - due {formatDate(invoice.due_date)}</p></div><StatusPill value={invoice.status} /></article>)}
              {!invoices.length && <p className="muted-copy">No invoices are available yet.</p>}
            </div>
          </div>
        </section>
      )}

      {activeTab === "profile" && (
        <section className="client-dashboard-layout">
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head">
              <div><span>Company profile</span><h2>{client.name}</h2></div>
              <div className="client-dashboard-readonly-pills">
                <StatusPill value={client.status} />
                <StatusPill value="Read only" />
              </div>
            </div>
            <div className="client-portal-meta">
              <div><span>Contact</span><strong>{client.primary_contact_name || "Not set"}</strong></div>
              <div><span>Email</span><strong>{client.primary_contact_email || "Not set"}</strong></div>
              <div><span>Phone</span><strong>{client.primary_contact_phone || "Not set"}</strong></div>
              <div><span>Industry</span><strong>{client.industry || "Not set"}</strong></div>
              <div><span>Region</span><strong>{client.region || "Not set"}</strong></div>
              <div><span>Type</span><strong>{client.client_type || "Not set"}</strong></div>
            </div>
            <div className="client-portal-text-panel compact">
              <span>Registration record</span>
              <p>This profile is locked from client-side editing. Changes must be reviewed by ACME Global Hub before they are reflected here.</p>
            </div>
          </div>
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head"><div><span>Notifications</span><h2>Recent activity</h2></div></div>
            <div className="client-dashboard-list">
              {notifications.map((item, index) => <article className="client-dashboard-row" key={`${item.created_at}-${index}`}><div><span>{formatDate(item.created_at)}</span><strong>{item.title}</strong><p>{item.body}</p></div></article>)}
              {!notifications.length && <p className="muted-copy">No recent activity yet.</p>}
            </div>
          </div>
        </section>
      )}

      {activeTab === "users" && (
        <section className="client-dashboard-layout">
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head"><div><span>Organisation access</span><h2>Client workspace users</h2></div><StatusPill value={`${portalUsers.length} users`} /></div>
            <div className="client-dashboard-list">
              {portalUsers.map((user) => <article className="client-dashboard-row" key={user.id}>
                <div><span>{user.role}</span><strong>{user.full_name}</strong><p>{user.email}</p></div>
                <StatusPill value={user.credential_status === "active" ? "Active" : "Invitation pending"} />
                <small>{user.last_login_at ? `Last login ${formatDate(user.last_login_at)}` : "Has not signed in yet"}</small>
              </article>)}
            </div>
          </div>
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head"><div><span>Controlled access</span><h2>Invite a colleague</h2></div></div>
            {portalUser?.role === "Owner" ? <form className="client-planning-form" onSubmit={inviteClientUser}>
              <label className="client-planning-form-wide">Full name *<input required value={inviteDraft.full_name} onChange={(event) => setInviteDraft((current) => ({ ...current, full_name: event.target.value }))} /></label>
              <label className="client-planning-form-wide">Business email *<input type="email" required value={inviteDraft.email} onChange={(event) => setInviteDraft((current) => ({ ...current, email: event.target.value }))} /></label>
              <label>Workspace role<select value={inviteDraft.role} onChange={(event) => setInviteDraft((current) => ({ ...current, role: event.target.value }))}><option>Member</option><option>Hiring Manager</option><option>Finance</option></select></label>
              <button className="client-site-primary" type="submit" disabled={Boolean(busy)}>{busy === "invite-client-user" ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Send invitation</button>
            </form> : <p className="muted-copy">Only the client account owner can invite additional workspace users.</p>}
          </div>
        </section>
      )}

      {activeTab === "planning" && (
        <section className="client-dashboard-layout client-planning-layout">
          <div className="client-dashboard-panel client-planning-calendar-panel">
            <div className="client-portal-section-head">
              <div><span>Planning module</span><h2>Client calendar</h2></div>
              <StatusPill value={`${planningItems.length} items`} />
            </div>
            <div className="client-planning-calendar">
              <div className="client-planning-toolbar">
                <button type="button" onClick={() => shiftCalendarMonth(-1)} aria-label="Previous month">‹</button>
                <strong>{calendarMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</strong>
                <button type="button" onClick={() => shiftCalendarMonth(1)} aria-label="Next month">›</button>
                <button type="button" onClick={() => { const today = new Date(); setCalendarMonth(today); setSelectedPlanningDate(dateKey(today)); }}>Today</button>
              </div>
              <div className="client-planning-weekdays">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{day}</span>)}
              </div>
              <div className="client-planning-days">
                {planningDays.map((day) => {
                  const key = dateKey(day);
                  const dayItems = planningItems.filter((item) => dateKey(item.date) === key);
                  const isToday = key === dateKey(new Date());
                  const isSelected = key === selectedPlanningDate;
                  const isOutsideMonth = day.getMonth() !== calendarMonth.getMonth();
                  return (
                    <button
                      className={[isToday ? "today" : "", isSelected ? "selected" : "", isOutsideMonth ? "muted" : ""].filter(Boolean).join(" ")}
                      key={key}
                      onClick={() => setSelectedPlanningDate(key)}
                      type="button"
                    >
                      <strong>{day.getDate()}</strong>
                      <div>
                        {dayItems.slice(0, 2).map((item) => <span key={item.id}>{item.type}</span>)}
                        {dayItems.length > 2 && <em>+{dayItems.length - 2}</em>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="client-dashboard-panel">
            <div className="client-portal-section-head">
              <div><span>Agenda</span><h2>{formatDate(selectedPlanningDate)}</h2></div>
            </div>
            <form className="client-planning-form" onSubmit={addPlannerEvent}>
              <label>
                Mark type
                <select value={plannerDraft.type} onChange={(event) => setPlannerDraft((current) => ({ ...current, type: event.target.value }))}>
                  <option>Interview</option>
                  <option>Candidate review</option>
                  <option>Requisition review</option>
                  <option>Client follow-up</option>
                  <option>Billing reminder</option>
                </select>
              </label>
              <label>
                Time
                <input type="time" value={plannerDraft.time} onChange={(event) => setPlannerDraft((current) => ({ ...current, time: event.target.value }))} />
              </label>
              <label className="client-planning-form-wide">
                Title
                <input value={plannerDraft.title} onChange={(event) => setPlannerDraft((current) => ({ ...current, title: event.target.value }))} placeholder="Example: Interview with shortlisted candidate" />
              </label>
              <label className="client-planning-form-wide">
                Notes
                <textarea value={plannerDraft.notes} onChange={(event) => setPlannerDraft((current) => ({ ...current, notes: event.target.value }))} placeholder="Add client-side notes for this calendar mark." />
              </label>
              <button className="client-site-primary" type="submit"><CalendarDays size={16} /> Mark date</button>
            </form>
            <div className="client-dashboard-list client-planning-agenda">
              {selectedDayItems.map((item) => (
                <article className="client-dashboard-row" key={item.id}>
                  <div>
                    <span>{formatDate(item.date)} - {item.type}</span>
                    <strong>{item.title}</strong>
                    <p>{item.subtitle}</p>
                  </div>
                  <StatusPill value={item.status} />
                  {String(item.id).startsWith("client-") && (
                    <button className="text-action" type="button" onClick={() => removePlannerEvent(item.id)}>Remove</button>
                  )}
                </article>
              ))}
              {!selectedDayItems.length && <p className="muted-copy">No marks on this date yet. Add an interview, review, follow-up, or reminder above.</p>}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}

function ClientRegistrationWebsite() {
  const [view, setView] = useState(clientRegisterViewFromUrl);
  const [session, setSession] = useState(readClientSession);
  const [notice, setNotice] = useState("");
  const [loginEmail, setLoginEmail] = useState(session?.client?.primary_contact_email || "");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [employeePassword, setEmployeePassword] = useState("");
  const [showEmployeePassword, setShowEmployeePassword] = useState(false);
  const [employeeFieldsUnlocked, setEmployeeFieldsUnlocked] = useState(false);
  const [rememberEmployee, setRememberEmployee] = useState(true);
  const [employeeBusy, setEmployeeBusy] = useState(false);
  const [employeeError, setEmployeeError] = useState("");
  const [pendingRegistration, setPendingRegistration] = useState(() => {
    const existing = readClientSession();
    return existing?.client && existing.client.status !== "Active" ? existing : null;
  });
  const [activeStageKey, setActiveStageKey] = useState(clientStageFeatures[0].key);
  const activeStage = clientStageFeatures.find((stage) => stage.key === activeStageKey) || clientStageFeatures[0];

  useEffect(() => {
    const initialView = clientRegisterViewFromUrl();
    window.history.replaceState({ clientRegisterView: initialView }, "", clientRegisterUrlForView(initialView));

    function handlePopState() {
      setView(clientRegisterViewFromUrl());
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if (view !== "verify-email") return;
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setRecoveryMessage("The verification link is missing its token.");
      return;
    }
    api("/api/client-portal/verify-email", { method: "POST", body: JSON.stringify({ token }) })
      .then((result) => setRecoveryMessage(result.message || "Email verified."))
      .catch((error) => setRecoveryMessage(error.message || "Email verification failed."));
  }, [view]);

  function navigateClientView(nextView, options = {}) {
    const url = clientRegisterUrlForView(nextView);
    const state = { clientRegisterView: nextView };
    if (options.replace) {
      window.history.replaceState(state, "", url);
    } else if (window.location.pathname + window.location.search !== url) {
      window.history.pushState(state, "", url);
    }
    setView(nextView);
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    });
  }

  function handleRegistered(result) {
    const nextSession = {
      client: result.client,
      firstRequirement: result.requirement,
      movement: result.movement,
      email_delivery: result.email_delivery,
      verification_delivery: result.verification_delivery,
      createdAt: new Date().toISOString()
    };
    writeClientSession(nextSession);
    setSession(nextSession);
    setPendingRegistration(nextSession);
    setNotice(`${result.client.name} registration submitted for ACME Global Hub approval.`);
    navigateClientView("pending");
  }

  function handleAccountCreated(result) {
    const nextSession = {
      client: result.client,
      movement: result.movement,
      email_delivery: result.email_delivery,
      verification_delivery: result.verification_delivery,
      createdAt: new Date().toISOString()
    };
    writeClientSession(nextSession);
    setSession(nextSession);
    setPendingRegistration(nextSession);
    setLoginEmail(result.client?.primary_contact_email || "");
    setNotice(`${result.client.name} registration submitted for ACME Global Hub approval.`);
    navigateClientView("pending");
  }

  async function handleLogin(event) {
    event.preventDefault();
    setLoginError("");
    const email = loginEmail.trim() || readClientSession()?.client?.primary_contact_email || "";
    if (!email) {
      setLoginError("Enter your registered business email.");
      return;
    }
    if (!loginPassword) {
      setLoginError("Enter your Password");
      return;
    }
    try {
      const result = await api("/api/client-portal/login", {
        method: "POST",
        body: JSON.stringify({ email, password: loginPassword })
      });
      const nextSession = {
        client: result.client,
        portal_user: result.portal_user,
        movement: result.movement,
        createdAt: new Date().toISOString()
      };
      writeClientSession(nextSession);
      setSession(nextSession);
      if (result.access === "pending_approval" || result.access === "suspended" || result.client?.status !== "Active") {
        setPendingRegistration(nextSession);
        setNotice(result.access === "suspended"
          ? "Your client account is suspended. Dashboard actions are disabled until ACME Global Hub reactivates the account."
          : "Your registration is still waiting for ACME Global Hub approval.");
        navigateClientView("pending");
        return;
      }
      setPendingRegistration(null);
      setNotice(String(result.client?.metadata?.portal_access_status || "").toLowerCase().includes("reinstated")
        ? `Your client account has been reinstated. Welcome back, ${result.client.name}.`
        : `Welcome back, ${result.client.name}.`);
      navigateClientView("workspace");
    } catch (err) {
      setLoginError(err.message || "Client sign-in failed. Please try again.");
    }
  }

  async function resetSession() {
    try {
      await api("/api/client-portal/logout", { method: "POST", body: "{}" });
    } catch {
      // Local session state is still cleared if the server session already expired.
    }
    window.localStorage.removeItem(clientSessionKey);
    setSession(null);
    setPendingRegistration(null);
    setNotice("");
    navigateClientView("landing", { replace: true });
  }

  async function handleEmployeeLogin(event) {
    event.preventDefault();
    setEmployeeError("");
    setEmployeeBusy(true);
    try {
      const result = await api("/api/auth/staff/password-login", {
        method: "POST",
        body: JSON.stringify({ email: employeeEmail.trim(), password: employeePassword })
      });
      const employeeIdentity = {
        email: String(result.actor?.email || employeeEmail).trim(),
        role: result.role || result.actor?.role || "Staff",
        job_title: String(result.actor?.job_title || "").trim()
      };
      window.sessionStorage.setItem(staffHandoffKey, JSON.stringify(employeeIdentity));
      if (rememberEmployee) {
        window.localStorage.setItem(rememberedStaffKey, JSON.stringify(employeeIdentity));
      } else {
        window.localStorage.removeItem(rememberedStaffKey);
      }
      window.location.href = "/";
    } catch (error) {
      setEmployeeError(error.message || "Invalid employee email or password.");
      setEmployeeBusy(false);
    }
  }

  const headerProps = {
    onAbout: () => navigateClientView("about"),
    onRaas: () => navigateClientView("raas"),
    onLogin: () => navigateClientView("login"),
    onSignup: () => navigateClientView("signup"),
    onEmployeeLogin: () => navigateClientView("employee-login")
  };

  if (view === "about") {
    return (
      <div className="client-site-shell">
        <ClientSiteHeader {...headerProps} />
        <ClientAboutPage onSignup={() => navigateClientView("signup")} onRaas={() => navigateClientView("raas")} />
        <ClientSiteFooter />
      </div>
    );
  }

  if (view === "raas") {
    return (
      <div className="client-site-shell">
        <ClientSiteHeader {...headerProps} />
        <ClientRaasPage onSignup={() => navigateClientView("signup")} onLogin={() => navigateClientView("login")} />
        <ClientSiteFooter />
      </div>
    );
  }

  if (view === "signup") {
    return (
      <div className="client-site-shell">
        <ClientSiteHeader {...headerProps} />
        <ClientAccountSignupForm
          onCreated={handleAccountCreated}
          onBack={() => navigateClientView("landing")}
          onSignIn={() => navigateClientView("login")}
        />
      </div>
    );
  }

  if (view === "pending" || (view === "workspace" && session?.client && session.client.status !== "Active")) {
    return (
      <div className="client-site-shell">
        <ClientSiteHeader {...headerProps} />
        {notice && <div className="client-site-notice-wrap"><div className="success-banner">{notice}</div></div>}
        <ClientPendingApprovalGate
          result={pendingRegistration || session}
          onBack={() => navigateClientView("landing")}
          onLogin={() => navigateClientView("login")}
        />
      </div>
    );
  }

  if (view === "login") {
    return (
      <div className="client-site-shell">
        <ClientSiteHeader {...headerProps} />
        <main className="client-site-login-page">
          <section className="client-site-login-card">
            <span>Client access</span>
            <h1>Open your client workspace</h1>
            <p>Use the business email and password registered for the approved client account.</p>
            {loginError && <div className="error-banner" role="alert">{loginError}</div>}
            <form onSubmit={handleLogin}>
              <label>
                <span>Business email</span>
                <input type="email" value={loginEmail} onChange={(event) => { setLoginEmail(event.target.value); setLoginError(""); }} placeholder="client@example.com" />
              </label>
              <label>
                <span>Password</span>
                <input type="password" autoComplete="current-password" value={loginPassword} onChange={(event) => { setLoginPassword(event.target.value); setLoginError(""); }} />
              </label>
              <button className="client-site-primary" type="submit"><LogIn size={18} /> Open workspace</button>
            </form>
            <div className="client-login-signup-prompt">
              <button className="client-site-link" type="button" onClick={() => navigateClientView("forgot-password")}>Forgot password?</button>
              <span>Haven&apos;t got an account?</span>
              <button className="client-site-link" type="button" onClick={() => navigateClientView("signup")}>Create an account</button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  if (["forgot-password", "reset-password", "verify-email"].includes(view)) {
    const token = new URLSearchParams(window.location.search).get("token") || "";
    async function submitRecovery(event) {
      event.preventDefault();
      setRecoveryMessage("");
      try {
        const result = view === "forgot-password"
          ? await api("/api/client-portal/forgot-password", { method: "POST", body: JSON.stringify({ email: loginEmail }) })
          : await api("/api/client-portal/reset-password", { method: "POST", body: JSON.stringify({ token, password: newPassword }) });
        setRecoveryMessage(result.message);
      } catch (error) {
        setRecoveryMessage(error.message || "The request could not be completed.");
      }
    }
    return (
      <div className="client-site-shell">
        <ClientSiteHeader {...headerProps} />
        <main className="client-site-login-page"><section className="client-site-login-card">
          <span>Client account security</span>
          <h1>{view === "forgot-password" ? "Reset your password" : view === "reset-password" ? "Choose a new password" : "Verify your email"}</h1>
          {recoveryMessage && <div className="success-banner" role="status">{recoveryMessage}</div>}
          {view !== "verify-email" && <form onSubmit={submitRecovery}>
            {view === "forgot-password" ? <label><span>Business email *</span><input type="email" required value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} /></label> : <label><span>New password *</span><input type="password" minLength={12} required autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>}
            <button className="client-site-primary" type="submit">{view === "forgot-password" ? "Send reset link" : "Update password"}</button>
          </form>}
          <button className="client-site-link" type="button" onClick={() => navigateClientView("login")}>Back to client login</button>
        </section></main>
      </div>
    );
  }

  if (view === "employee-login") {
    return (
      <div className="client-site-shell client-employee-login-shell">
        <main className="client-employee-login-page">
          <section className="client-employee-login-card">
            <img className="client-employee-login-logo" src="/acme-global-logo.png" alt="ACME Global Hub" />
            <div className="client-employee-login-rule" />
            <div className="client-employee-login-copy">
              <h1>Sign in to Recruitment Management</h1>
              <p>Workforce access uses employee credentials for the recruitment management workspace.</p>
            </div>
            <form className="client-employee-login-form" onSubmit={handleEmployeeLogin} autoComplete="on">
              <label>
                Email
                <input
                  type="email"
                  name="username"
                  autoComplete="username"
                  value={employeeEmail}
                  onChange={(event) => setEmployeeEmail(event.target.value)}
                  readOnly={!employeeFieldsUnlocked}
                  onPointerDown={() => setEmployeeFieldsUnlocked(true)}
                  onFocus={() => setEmployeeFieldsUnlocked(true)}
                  placeholder="employee@example.com"
                  required
                />
              </label>
              <label>
                Password
                <span className="password-input-shell">
                  <input
                    type={showEmployeePassword ? "text" : "password"}
                    name="password"
                    value={employeePassword}
                    onChange={(event) => setEmployeePassword(event.target.value)}
                    placeholder="Password"
                    autoComplete="current-password"
                    readOnly={!employeeFieldsUnlocked}
                    onPointerDown={() => setEmployeeFieldsUnlocked(true)}
                    onFocus={() => setEmployeeFieldsUnlocked(true)}
                    required
                  />
                  <button
                    className="password-visibility-toggle"
                    type="button"
                    onClick={() => setShowEmployeePassword((visible) => !visible)}
                    aria-label={showEmployeePassword ? "Hide password" : "Show password"}
                    title={showEmployeePassword ? "Hide password" : "Show password"}
                  >
                    {showEmployeePassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
              </label>
              <label className="client-employee-remember">
                <input
                  type="checkbox"
                  checked={rememberEmployee}
                  onChange={(event) => setRememberEmployee(event.target.checked)}
                />
                Remember my employee account
              </label>
              <button className="primary-button" type="submit" disabled={employeeBusy}>
                {employeeBusy ? <Loader2 className="spin" size={16} /> : <LogIn size={16} />}
                Continue
              </button>
            </form>
            {employeeError && <div className="error-banner">{employeeError}</div>}
          </section>
        </main>
      </div>
    );
  }

  if (view === "workspace" && session?.client && session.client.status === "Active") {
    return (
      <div className="client-site-shell client-site-workspace">
        <ClientSiteHeader {...headerProps} dashboard dashboardClient={session.client} onSignOut={resetSession} />
        {notice && <div className="client-site-notice-wrap"><div className="success-banner">{notice}</div></div>}
        <ClientWorkspaceDashboard
          session={session}
          onSignOut={resetSession}
          onNotice={setNotice}
        />
      </div>
    );
  }

  return (
    <div className="client-site-shell">
      <ClientSiteHeader {...headerProps} />
      <main>
        <section className="client-site-hero">
          <motion.div className="client-site-hero-copy" initial="hidden" animate="show" variants={clientMotion}>
            <span>Intelligent hiring now</span>
            <h1>Transform your hiring lifecycle with ACME Global Hub Recruitment Management.</h1>
            <p>Register once, create requisitions, review shortlisted candidates, and move hiring decisions through one connected recruitment-service workflow.</p>
            <div className="client-site-hero-actions">
              <button className="client-site-primary" type="button" onClick={() => navigateClientView("signup")}>Get Started <ArrowRight size={18} /></button>
              <button className="client-site-secondary" type="button" onClick={() => navigateClientView("login")}>Client Login</button>
            </div>
            <div className="client-site-hero-proof">
              <div><strong>24h</strong><span>intake routing</span></div>
              <div><strong>1 view</strong><span>client decisions</span></div>
              <div><strong>100%</strong><span>workflow trace</span></div>
            </div>
          </motion.div>
          <motion.div className="client-site-hero-visual" initial={{ opacity: 0, x: 34, scale: 0.98 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ duration: 0.72, ease: "easeOut", delay: 0.12 }}>
            <div className="client-site-rmm-shot-frame">
              <div className="client-site-rmm-shot-topbar">
                <span /><span /><span />
                <strong>Live RMM dashboards</strong>
              </div>
              <div className="client-site-rmm-shot-stage">
                {rmmDashboardScreens.map((screen, index) => (
                  <RmmDashboardPreview key={screen.label} screen={screen} index={index} />
                ))}
              </div>
              <div className="client-site-rmm-shot-tabs" aria-label="Displayed RMM dashboards">
                {rmmDashboardScreens.map((screen, index) => (
                  <span key={screen.label} className={index === 0 ? "active" : ""}>{screen.label}</span>
                ))}
              </div>
            </div>
          </motion.div>
        </section>

        <motion.section className="client-site-section" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.22 }} variants={clientMotion}>
          <span>Eliminate recruitment complexity. Embrace automation.</span>
          <h2>A cleaner way for clients to request and track hiring demand</h2>
          <div className="client-site-two-column client-site-image-column">
            <div className="client-site-panel">
              <strong>Current pain points</strong>
              {["Manual ranking across spreadsheets", "Fragmented updates between teams", "Slow approvals and unclear ownership"].map((item) => (
                <div className="client-site-mini-row" key={item}><X size={18} /> {item}</div>
              ))}
            </div>
            <div className="client-site-panel accent">
              <strong>Platform benefits</strong>
              {["Centralized workflow for every demand", "Real-time requirement movement", "Transparent compliance and audit trail"].map((item) => (
                <div className="client-site-mini-row" key={item}><CheckCircle2 size={18} /> {item}</div>
              ))}
            </div>
          </div>
          <div className="client-site-photo-strip">
            <img src={clientImageUrls.collaboration} alt="Business team collaborating on hiring plans" />
            <img src={clientImageUrls.interview} alt="Professional interview and client discussion" />
          </div>
          <div className="client-site-stats">
            <div><strong>60%</strong><span>time saved</span></div>
            <div><strong>2x</strong><span>faster hiring intake</span></div>
            <div><strong>95%</strong><span>workflow visibility</span></div>
            <div><strong>40%</strong><span>less manual follow-up</span></div>
          </div>
        </motion.section>

        <motion.section className="client-site-section client-site-platform" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.22 }} variants={clientMotion}>
          <span>One platform. Every stage of hiring.</span>
          <h2>From client registration to requisition creation</h2>
          <div className="client-site-stage-tabs" aria-label="Client workflow stages">
            {clientStageFeatures.map((stage) => (
              <button
                className={activeStage.key === stage.key ? "active" : ""}
                type="button"
                key={stage.key}
                onClick={() => setActiveStageKey(stage.key)}
              >
                {stage.label}
              </button>
            ))}
          </div>
          <div className="client-site-platform-window">
            <div className="client-site-window-bar"><span /><span /><span /></div>
            <div className="client-site-platform-stage">
              <span>{activeStage.eyebrow}</span>
              <h3>{activeStage.title}</h3>
              <p>{activeStage.description}</p>
            </div>
            <div className="client-site-platform-grid">
              {activeStage.cards.map(([title, text]) => (
                <div key={title}>
                  <strong>{title}</strong>
                  <p>{text}</p>
                </div>
              ))}
            </div>
          </div>
        </motion.section>

        <motion.section className="client-site-section client-site-impact" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.22 }} variants={clientMotion}>
          <span>Built for efficiency, transparency, and compliance</span>
          <h2>Client-facing intake that writes directly into RMM</h2>
          <div className="client-site-feature-grid">
            <div><BriefcaseBusiness size={24} /><strong>Requirement intake</strong><p>Capture role, budget, SLA, skills, and start date.</p></div>
            <div><ShieldCheck size={24} /><strong>Approval routing</strong><p>New clients move to onboarding and sales review.</p></div>
            <div><BarChart3 size={24} /><strong>Operational visibility</strong><p>Each demand lands in the company RMM workflow.</p></div>
          </div>
        </motion.section>
        <motion.section className="client-site-section client-site-workflow-showcase" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.22 }} variants={clientMotion}>
          <div className="client-site-showcase-copy">
            <span>Connected client operations</span>
            <h2>Every client action feeds the recruitment model.</h2>
            <p>New demand, shortlist approval, interview requests, holds, clarifications, offers, and finance handoff stay tied to the same requirement record.</p>
          </div>
          <div className="client-site-flow-cards">
            {[
              ["01", "Register client", "Company profile, sponsor, commercial context"],
              ["02", "Create demand", "Role, skills, budget, SLA and location"],
              ["03", "Review shortlist", "Accept, reject, hold or request interviews"],
              ["04", "Track outcome", "Placement and billing movement stay visible"]
            ].map(([step, title, text]) => (
              <div key={step}>
                <span>{step}</span>
                <strong>{title}</strong>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </motion.section>
        <section className="client-site-dark-cta">
          <span>Ready to start</span>
          <h2>Create your client account and send your first requisition.</h2>
          <button className="client-site-primary" type="button" onClick={() => navigateClientView("signup")}>Create Client Account <ArrowRight size={18} /></button>
        </section>
      </main>
      <ClientSiteFooter />
      <footer className="client-site-footer legacy-client-site-footer">
        <div className="client-site-footer-brand">
          <img src="/acme-global-logo-reversed.png" alt="ACME Global Hub" />
          <strong>ACME Global Hub</strong>
          <p>Recruitment management, client intake, candidate review, and placement workflows.</p>
        </div>
        <a className="client-site-footer-cta" href="https://www.acmeglobal.tech/" target="_blank" rel="noreferrer">
          Check out other ACME Global Hub Services
          <ArrowRight size={20} />
        </a>
        <small>© {new Date().getFullYear()} ACME Global. All rights reserved.</small>
      </footer>
    </div>
  );
}

function ClientAboutPage({ onSignup, onRaas }) {
  const [openFaqIndex, setOpenFaqIndex] = useState(0);
  const aboutMedia = {
    hero: "https://www.acmeglobal.tech/_next/image?url=%2Fmedia%2FAboutUs_Hero.jpg&w=1920&q=75",
    approach: "https://www.acmeglobal.tech/_next/image?url=%2Fmedia%2FOur_Approach.jpg&w=750&q=75",
    faq: "https://www.acmeglobal.tech/_next/image?url=%2Fmedia%2FFAQ.jpg&w=1920&q=75"
  };
  const pillars = [
    ["XaaS-First Approach", "Delivering Everything-as-a-Service to simplify technology consumption and accelerate digital transformation.", ShieldCheck],
    ["Scalable & Secure Solutions", "Built to support growth while ensuring security, compliance, and business continuity.", ShieldCheck],
    ["Cloud & Digital Expertise", "Deep expertise across AWS, Azure, Google Cloud, and Oracle, helping organizations design and manage optimized cloud environments.", BriefcaseBusiness],
    ["End-to-End Partnership", "Supporting enterprises from strategy and design through implementation and ongoing operations.", Users]
  ];
  const faqs = [
    ["What does ACME Global Hub do?", "ACME Global is a Cloud Service Provider, Managed Service Provider, and Resource Outsourcing Partner covering cloud, application services, cybersecurity, managed IT, and staffing."],
    ["What industries does ACME Global Hub serve?", "ACME supports enterprises across finance, healthcare, retail, government, and technology with delivery models tailored to operational and regulatory needs."],
    ["How is ACME Global Hub different from other service providers?", "ACME brings together XaaS services, regional delivery expertise, and end-to-end ownership from strategy through ongoing operations."],
    ["How does ACME Global Hub support long-term business growth?", "Scalable service models, continuous optimization, managed services, and advisory support help technology investments keep delivering value."]
  ];

  return (
    <main className="client-site-content-page client-site-about-page">
      <motion.section
        className="client-site-about-hero"
        initial={{ opacity: 0, y: 22 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.72, ease: "easeOut" }}
      >
        <motion.div initial={{ opacity: 0, x: -28 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.72, ease: "easeOut", delay: 0.08 }}>
          <h1>About <em>ACME Global Hub</em></h1>
          <p>We empower clients with world-class technology services and scalable enterprise solutions built for digital transformation.</p>
          <p>Home / About Us</p>
        </motion.div>
        <motion.img
          src={aboutMedia.hero}
          alt="About ACME Global"
          initial={{ opacity: 0, x: 32, scale: 0.96 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          transition={{ duration: 0.78, ease: "easeOut", delay: 0.14 }}
        />
      </motion.section>

      <motion.section className="client-site-about-intro client-site-about-centered" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.22 }} variants={clientMotion}>
        <div className="client-site-about-copy">
          <span>What We Do</span>
          <h2>Enabling Agile, Secure, and <strong>Future-Ready Enterprises</strong></h2>
          <p>ACME Global Hub is a Cloud Service Provider, Managed Service Provider and Resource Outsourcing Partner, offering transformational solutions across different market verticals. Its primary service lines include Cloud, Application, Cybersecurity and Managed IT Services, with one-stop delivery from strategy to execution.</p>
        </div>
        <div className="client-site-about-pillars">
          {pillars.map(([title, text, Icon], index) => (
            <motion.article
              key={title}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.35 }}
              transition={{ duration: 0.46, ease: "easeOut", delay: index * 0.08 }}
            >
              <Icon size={22} />
              <h3>{title}</h3>
              <p>{text}</p>
            </motion.article>
          ))}
        </div>
      </motion.section>

      <motion.section className="client-site-about-approach" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.18 }} variants={clientMotion}>
        <div className="client-site-about-approach-head">
          <span>Our Approach</span>
          <h2>Securing Digital Trust, <strong>Empowering Your Business Future</strong></h2>
        </div>
        <div className="client-site-about-approach-grid">
          <motion.div initial={{ opacity: 0, x: -24 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.62, ease: "easeOut" }}>
            <p>We believe technology should do more than solve today's problems; it should create tomorrow's opportunities. Our approach combines strategic thinking, proven delivery, and long-term partnership to help organizations across the GCC modernize with confidence and grow without limits.</p>
            <div className="client-site-about-mission">
              <article>
                <span>Our Vision</span>
                <p>To be the regional leader by setting benchmarks for superior quality products, innovative services, long-term partnerships, and customer satisfaction.</p>
              </article>
              <article>
                <span>Our Mission</span>
                <p>Our mission is to provide best-in-class innovative solutions that meet client objectives and their evolving business requirements.</p>
              </article>
            </div>
          </motion.div>
          <motion.img src={aboutMedia.approach} alt="Mission and Vision" initial={{ opacity: 0, x: 28, scale: 0.97 }} whileInView={{ opacity: 1, x: 0, scale: 1 }} viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.68, ease: "easeOut", delay: 0.08 }} />
        </div>
      </motion.section>

      <motion.section className="client-site-about-cta" initial={{ opacity: 0, y: 26 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.28 }} transition={{ duration: 0.58, ease: "easeOut" }}>
        <div>
          <h2>Let's Build The Future Together</h2>
          <p>Learn how our expertise, innovation, and commitment can help your business achieve its next stage of growth.</p>
        </div>
        <div className="client-site-hero-actions">
          <button className="client-site-primary" type="button" onClick={onSignup}>Get in Touch <ArrowRight size={18} /></button>
          <button className="client-site-secondary" type="button" onClick={onRaas}>Explore RaaS 360</button>
        </div>
      </motion.section>

      <motion.section className="client-site-about-faq" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.2 }} variants={clientMotion}>
        <motion.img src={aboutMedia.faq} alt="FAQ" initial={{ opacity: 0, x: -24, scale: 0.97 }} whileInView={{ opacity: 1, x: 0, scale: 1 }} viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.62, ease: "easeOut" }} />
        <motion.div className="client-site-about-faq-head" initial={{ opacity: 0, x: 24 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.62, ease: "easeOut", delay: 0.06 }}>
          <span>Frequently Asked Questions</span>
          <h2>Everything You <strong>Need to Know</strong></h2>
          <p>Find answers to common questions about our services, delivery models, and enterprise support.</p>
          <div className="client-site-about-faq-list">
            {faqs.map(([question, answer], index) => (
              <article className={openFaqIndex === index ? "open" : ""} key={question}>
                <button
                  className="client-site-about-faq-toggle"
                  type="button"
                  aria-expanded={openFaqIndex === index}
                  onClick={() => setOpenFaqIndex((current) => (current === index ? null : index))}
                >
                  <h3>{question}</h3>
                  <span aria-hidden="true">{openFaqIndex === index ? "x" : "+"}</span>
                </button>
                <AnimatePresence initial={false}>
                  {openFaqIndex === index && (
                    <motion.p
                      key="answer"
                      initial={{ height: 0, opacity: 0, y: -8 }}
                      animate={{ height: "auto", opacity: 1, y: 0 }}
                      exit={{ height: 0, opacity: 0, y: -8 }}
                      transition={{ duration: 0.24, ease: "easeOut" }}
                    >
                      {answer}
                    </motion.p>
                  )}
                </AnimatePresence>
              </article>
            ))}
          </div>
        </motion.div>
      </motion.section>
    </main>
  );
}

function ClientRaasPage({ onSignup, onLogin }) {
  const raasMedia = {
    hero: "https://www.acmeglobal.tech/_next/image?url=%2Fmedia%2FRaaS_Hero.png&w=1920&q=75",
    why: "https://www.acmeglobal.tech/_next/image?url=%2Fmedia%2FWhyRaaS.png&w=1920&q=75"
  };
  const whyItems = [
    "Access to pre-vetted, high-quality IT talent",
    "Faster time-to-hire with structured sourcing models",
    "Flexible engagement aligned to hiring volume and urgency",
    "Reduced hiring risk with guaranteed replacement models",
    "Data-driven recruitment insights and market intelligence",
    "End-to-end support from sourcing to onboarding"
  ];
  const models = [
    {
      label: "Flexible",
      title: "Pay for Success Model",
      text: "A low-risk, cost-effective approach for organizations with occasional or urgent hiring needs.",
      items: ["No upfront investment", "Pay only on successful placement", "Rapid sourcing for individual or project-based roles", "Ideal for budget-conscious hiring"]
    },
    {
      label: "Premium",
      title: "Committed Model",
      text: "A high-performance model for ongoing or large-scale recruitment programs.",
      items: ["Dedicated recruitment resources", "Priority sourcing and faster turnaround", "Access to active and passive candidates", "Enhanced technical and cultural screening", "Lower cost per hire for high-volume recruitment"]
    }
  ];
  const coverage = [
    "Talent Sourcing (Active & Passive Candidates)",
    "Technical & Cultural Screening",
    "Background Verification & Compliance Checks",
    "Interview Coordination & Shortlisting",
    "Offer Management & Negotiation",
    "Onboarding Support"
  ];
  const benefits = [
    "Scalable Hiring Models aligned to growth",
    "Faster Time-to-Hire with structured processes",
    "Cost Optimization through efficient sourcing",
    "Access to Top Talent Pools across technologies",
    "Reduced Hiring Risk with replacement guarantees",
    "Customized Screening for better candidate fit",
    "Expertise On-Demand without internal overhead"
  ];
  const gccItems = [
    "Build strong IT and digital teams",
    "Support large-scale transformation programs",
    "Address niche and emerging skill gaps",
    "Improve hiring quality and retention",
    "Align workforce strategy with business growth"
  ];
  const acmeReasons = [
    "Strong GCC market expertise",
    "Deep IT and technology hiring specialization",
    "Extensive candidate network",
    "Proven delivery models with measurable outcomes",
    "Flexible engagement structures tailored to your needs"
  ];

  return (
    <main className="client-site-raas-page">
      <motion.section className="client-site-raas-hero" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.72, ease: "easeOut" }}>
        <motion.div className="client-site-raas-hero-copy" initial={{ opacity: 0, x: -28 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.72, ease: "easeOut", delay: 0.08 }}>
          <span>Recruitment as a Service</span>
          <h1>Agile Hiring for <em>an Agile World</em></h1>
          <p>ACME Global's Recruitment-as-a-Service (RaaS) empowers organizations across the GCC to attract, assess, and onboard top-tier technology and business talent with speed and precision. Through a scalable, outcome-driven recruitment model, we combine deep market expertise, structured hiring processes, and extensive talent networks to help enterprises build high-performing teams while optimizing hiring costs and accelerating business growth.</p>
          <button className="client-site-raas-dark-button" type="button" onClick={onSignup}>Talk to an Expert</button>
          <small>Home / Services / Recruitment as a Service</small>
        </motion.div>
        <motion.img src={raasMedia.hero} alt="Application Services" initial={{ opacity: 0, x: 34, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ duration: 0.78, ease: "easeOut", delay: 0.14 }} />
      </motion.section>

      <motion.section className="client-site-raas-why" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.22 }} variants={clientMotion}>
        <motion.img src={raasMedia.why} alt="RaaS Team" initial={{ opacity: 0, x: -26, scale: 0.97 }} whileInView={{ opacity: 1, x: 0, scale: 1 }} viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.62, ease: "easeOut" }} />
        <div>
          <span>Beyond traditional recruitment</span>
          <h2>Why RaaS with <strong>ACME Global Hub?</strong></h2>
          <p>ACME delivers end-to-end talent acquisition as a managed service, combining market expertise, structured processes, and recruitment intelligence.</p>
          <div className="client-site-raas-checklist">
            {whyItems.map((item, index) => (
              <motion.article key={item} initial={{ opacity: 0, x: 18 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true, amount: 0.4 }} transition={{ duration: 0.38, ease: "easeOut", delay: index * 0.04 }}>
                <CheckCircle2 size={16} />
                <span>{item}</span>
              </motion.article>
            ))}
          </div>
        </div>
      </motion.section>

      <motion.section className="client-site-raas-models" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.22 }} variants={clientMotion}>
        <span>Flexible engagement options</span>
        <h2>Our RaaS <strong>Models</strong></h2>
        <div className="client-site-raas-model-grid">
          {models.map((model, index) => (
            <motion.article key={model.title} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.35 }} transition={{ duration: 0.48, ease: "easeOut", delay: index * 0.1 }}>
              <span>{model.label}</span>
              <h3>{model.title}</h3>
              <p>{model.text}</p>
              {model.items.map((item) => (
                <div key={item}><ArrowRight size={15} /> {item}</div>
              ))}
            </motion.article>
          ))}
        </div>
      </motion.section>

      <motion.section className="client-site-raas-coverage" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.22 }} variants={clientMotion}>
        <span>From sourcing to onboarding</span>
        <h2>Comprehensive Recruitment <strong>Coverage</strong></h2>
        <p>Our RaaS solution covers the complete hiring lifecycle.</p>
        <div className="client-site-raas-coverage-grid">
          {coverage.map((item, index) => (
            <motion.article key={item} initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.4 }} transition={{ duration: 0.4, ease: "easeOut", delay: index * 0.04 }}>
              <strong>{String(index + 1).padStart(2, "0")}</strong>
              <span>{item}</span>
            </motion.article>
          ))}
        </div>
        <div className="client-site-raas-note">Additional services such as psychometric testing, aptitude assessments, and executive search can be integrated based on business needs.</div>
      </motion.section>

      <motion.section className="client-site-raas-dark" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.18 }} variants={clientMotion}>
        <div className="client-site-raas-benefits">
          <span>Hiring that works for your business</span>
          <h2>Key Business <strong>Benefits</strong></h2>
          <div>
            {benefits.map((item, index) => (
              <motion.article key={item} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.35 }} transition={{ duration: 0.34, ease: "easeOut", delay: index * 0.035 }}>
                <CheckCircle2 size={15} />
                {item}
              </motion.article>
            ))}
          </div>
        </div>
        <div className="client-site-raas-lists">
          <section>
            <span>Designed for your region</span>
            <h2>Built for <strong>GCC Enterprises</strong></h2>
            {gccItems.map((item) => <div key={item}><ArrowRight size={15} /> {item}</div>)}
          </section>
          <section>
            <span>Our edge</span>
            <h2>Why <strong>ACME Global HUB</strong></h2>
            {acmeReasons.map((item) => <div key={item}><ArrowRight size={15} /> {item}</div>)}
          </section>
        </div>
      </motion.section>

      <motion.section className="client-site-raas-cta" initial={{ opacity: 0, y: 26 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.28 }} transition={{ duration: 0.58, ease: "easeOut" }}>
        <span>Ready to transform your hiring strategy?</span>
        <h2>"Partner with ACME Global Hub to accelerate hiring, reduce costs, and build a future-ready workforce."</h2>
        <strong>Hire Smarter. Scale Faster. Succeed Confidently.</strong>
        <button className="client-site-primary" type="button" onClick={onSignup}>Contact Us</button>
      </motion.section>
    </main>
  );
}

function ClientSiteFooter() {
  const year = new Date().getFullYear();
  const quickLinks = [
    ["About Us", "https://www.acmeglobal.tech/about"],
    ["Services", "https://www.acmeglobal.tech/services"],
    ["Blogs", "https://www.acmeglobal.tech/blogs"],
    ["Contact Us", "https://www.acmeglobal.tech/contact"],
    ["Careers", "#"],
    ["Partners", "https://www.acmeglobal.tech/partners"],
    ["FAQ's", "https://www.acmeglobal.tech/faqs"],
    ["Privacy Policy", "https://www.acmeglobal.tech/privacy-policy"]
  ];
  const globalPresence = [
    ["ACME Global Hub, India", "https://www.acmeglobal.tech/"],
    ["Almoayyed Computers Middle East, Bahrain", "https://acme.tech/"],
    ["Alghanim & Almoayyed Computer Solutions, Kuwait", "http://www.alghanimalmoayyed.tech/"]
  ];

  return (
    <footer className="client-site-footer">
      <div className="client-site-footer-inner">
        <div className="client-site-footer-brand">
            <img src="/acme-global-logo-reversed.png" alt="ACME Global Hub" />
            <p>Enabling enterprises to access critical digital capabilities as scalable, subscription-based services across cloud, security, and IT operations.</p>
            <div className="client-site-footer-contact">
              <span><MapPin size={22} /> 504 &amp; 506, 4th Floor, KTC Illumination, HITEC City, Madhapur, Hyderabad, Telangana 500081, India</span>
              <span><Mail size={22} /> <a href="mailto:sales@acmeglobal.tech">sales@acmeglobal.tech</a></span>
              <span><Phone size={22} /> +91 4040117942</span>
            </div>
          </div>

        <div className="client-site-footer-links">
          <h3>Quick Links</h3>
          {quickLinks.map(([item, href]) => (
            <a key={item} href={href} target={href === "#" ? undefined : "_blank"} rel={href === "#" ? undefined : "noreferrer"}>{item}</a>
          ))}
        </div>

        <div className="client-site-footer-presence">
          <h3>Our Global Presence</h3>
          {globalPresence.map(([label, href]) => (
            <a key={label} href={href} target="_blank" rel="noreferrer">{label}</a>
          ))}
        </div>
      </div>

      <div className="client-site-footer-bottom">
        <small>© {year} ACME Global Hub. All rights reserved.</small>
        <a className="client-site-footer-social" href="https://www.linkedin.com/company/acme-global-hub-in/posts/?feedView=all" target="_blank" rel="noreferrer" aria-label="ACME Global Hub LinkedIn">
          <Linkedin size={24} />
        </a>
      </div>
    </footer>
  );
}

function ClientSiteHeader({ onAbout, onRaas, onLogin, onSignup, onEmployeeLogin, dashboard = false, dashboardClient = null, onSignOut }) {
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [dashboardNotifications, setDashboardNotifications] = useState([]);
  const clientEmail = dashboardClient?.primary_contact_email || "";

  useEffect(() => {
    if (!dashboard || !clientEmail) return;
    let cancelled = false;
    api("/api/client-portal/dashboard", {
      method: "POST",
      body: JSON.stringify({ email: clientEmail, client_id: dashboardClient?.id || null })
    })
      .then((data) => {
        if (cancelled) return;
        const clientId = data?.client?.id || dashboardClient?.id;
        const rows = (data?.notifications || []).filter((item) => (
          !item.service_client_id || !clientId || Number(item.service_client_id) === Number(clientId)
        ));
        setDashboardNotifications(rows);
      })
      .catch(() => {
        if (!cancelled) setDashboardNotifications([]);
      });
    return () => {
      cancelled = true;
    };
  }, [dashboard, clientEmail, dashboardClient?.id]);

  return (
    <header className={dashboard ? "client-site-header client-site-header-dashboard" : "client-site-header"}>
      <a className="client-site-logo" href="/client-register" aria-label="ACME Global Hub client registration">
        <img src="/acme-global-logo.png" alt="ACME Global Hub" />
      </a>
      {dashboard ? (
        <nav className="client-site-dashboard-actions" aria-label="Client dashboard actions">
          <div className="client-site-notification-wrap">
            <button className="client-site-notification-button" type="button" onClick={() => setNotificationOpen((open) => !open)} aria-label="Client notifications">
              <Bell size={20} />
              {dashboardNotifications.length ? <span>{dashboardNotifications.length}</span> : null}
            </button>
            {notificationOpen && (
              <div className="client-site-notification-menu">
                <strong>Notifications</strong>
                {dashboardNotifications.slice(0, 6).map((item, index) => (
                  <article key={`${item.created_at}-${index}`}>
                    <span>{formatDate(item.created_at)}</span>
                    <b>{item.title}</b>
                    <p>{item.body}</p>
                  </article>
                ))}
                {!dashboardNotifications.length && <p>No client notifications yet.</p>}
              </div>
            )}
          </div>
          <button className="client-site-employee-login" type="button" onClick={onSignOut}>Sign out</button>
        </nav>
      ) : (
        <>
          <nav className="client-site-main-nav" aria-label="ACME Global Hub pages">
            <button type="button" onClick={onAbout}>About us</button>
            <button className="client-site-raas-link" type="button" onClick={onRaas}>
              <span><Users size={18} /></span>
              <strong>Recruitment as a Service <small>RaaS 360</small></strong>
            </button>
          </nav>
          <nav>
            <button type="button" onClick={onLogin}>Login</button>
            <button type="button" onClick={onSignup}>Sign Up</button>
            <button className="client-site-employee-login" type="button" onClick={onEmployeeLogin}>Employee Login</button>
          </nav>
        </>
      )}
    </header>
  );
}

export default function ClientPortal() {
  const [{ mode, submissionId, token }] = useState(portalParams);
  const [packet, setPacket] = useState(null);
  const [loading, setLoading] = useState(mode === "submission");
  const [busy, setBusy] = useState("");
  const [commentByApplication, setCommentByApplication] = useState({});
  const [message, setMessage] = useState("");
  const [movement, setMovement] = useState(null);
  const [error, setError] = useState("");

  const candidates = packet?.candidates || [];
  const title = packet?.submission?.title || "Client submission review";
  const submission = packet?.submission || {};
  const decidedCount = useMemo(() => candidates.filter((candidate) => candidate.decision_at).length, [candidates]);

  useEffect(() => {
    document.documentElement.classList.add("public-client-page");
    document.body.classList.add("public-client-page");
    return () => {
      document.documentElement.classList.remove("public-client-page");
      document.body.classList.remove("public-client-page");
    };
  }, []);

  async function loadPacket() {
    setLoading(true);
    setError("");
    try {
      const data = await api(`/api/client-portal/submissions/${encodeURIComponent(submissionId)}`, {
        headers: { "X-Client-Portal-Token": token }
      });
      setPacket(data);
    } catch (err) {
      setError(err.message || "Client packet could not load.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (mode === "submission") loadPacket();
  }, [mode, submissionId, token]);

  async function decide(candidate, decision) {
    const key = `${candidate.application_id}:${decision}`;
    setBusy(key);
    setMessage("");
    setError("");
    try {
      const result = await api(`/api/client-portal/submissions/${encodeURIComponent(submissionId)}/decisions`, {
        method: "POST",
        headers: { "X-Client-Portal-Token": token },
        body: JSON.stringify({
          application_id: candidate.application_id,
          decision,
          comments: commentByApplication[candidate.application_id] || ""
        })
      });
      const movementResult = result.movement || {
        decision,
        candidate_name: candidate.candidate_name,
        to_stage: result.application?.stage || candidate.application_stage || "Current pipeline stage",
        application_status: result.application?.status || "Client response recorded",
        task_title: result.task?.title || "Recruiter follow-up task",
        next_step: result.next_step || "The recruitment team has been notified."
      };
      setMovement(movementResult);
      setMessage(`${decision} recorded for ${candidate.candidate_name}. ${movementResult.next_step || "The recruitment team has been notified."}`);
      await loadPacket();
    } catch (err) {
      setError(err.message || "Decision could not be recorded.");
    } finally {
      setBusy("");
    }
  }

  if (mode === "register") {
    return <ClientRegistrationWebsite />;
  }

  if (mode === "request") {
    return <ClientRequirementRequest />;
  }

  if (loading) {
    return <div className="client-portal-shell"><div className="page-loading"><Loader2 className="spin" /> Loading client packet</div></div>;
  }

  if (error && !packet) {
    return (
      <div className="client-portal-shell">
        <section className="client-portal-card error">
          <span>Client portal</span>
          <h1>Packet unavailable</h1>
          <p>{error}</p>
        </section>
      </div>
    );
  }

  return (
    <div className="client-portal-shell">
      <section className="client-portal-hero">
        <div>
          <span>{packet.packet?.portal_packet_id || "Client packet"}</span>
          <h1>{title}</h1>
          <p>{submission.service_client_name} - {submission.requirement_code} - {candidates.length} profile{candidates.length === 1 ? "" : "s"}</p>
        </div>
        <div className="client-portal-summary">
          <strong>{decidedCount}/{candidates.length}</strong>
          <span>responses recorded</span>
        </div>
      </section>
      <div className="client-portal-top-actions">
        <a className="client-portal-link-button" href="/client-portal/request">Create new demand</a>
      </div>

      {message && <div className="success-banner">{message}</div>}
      {error && <div className="error-banner">{error}</div>}
      {movement && (
        <div className="client-portal-modal-backdrop" role="presentation" onClick={() => setMovement(null)}>
          <section className="client-portal-modal" role="dialog" aria-modal="true" aria-labelledby="client-portal-movement-title" onClick={(event) => event.stopPropagation()}>
            <button className="client-portal-modal-close" type="button" onClick={() => setMovement(null)} aria-label="Close movement summary">
              <X size={18} />
            </button>
            <span>Workflow movement recorded</span>
            <h2 id="client-portal-movement-title">{movement.candidate_name}</h2>
            <div className="client-portal-movement-grid">
              <div><span>Client action</span><strong>{movement.decision}</strong></div>
              <div><span>Moved to</span><strong>{movement.to_stage || movement.application_status}</strong></div>
              <div><span>Application status</span><strong>{movement.application_status}</strong></div>
              <div><span>Recruiter task</span><strong>{movement.task_title || movement.task_type}</strong></div>
            </div>
            <p>{movement.next_step}</p>
            <button className="rs-action-button rs-primary-action" type="button" onClick={() => setMovement(null)}>
              Done
            </button>
          </section>
        </div>
      )}

      <section className="client-portal-card">
        <div className="client-portal-section-head">
          <div>
            <span>Requirement snapshot</span>
            <h2>{submission.requirement_title || "Requirement"}</h2>
          </div>
          <StatusPill value={submission.requirement_status || "Client Review"} />
        </div>
        <div className="client-portal-meta">
          <div><span>Priority</span><strong>{submission.priority || "Standard"}</strong></div>
          <div><span>Location</span><strong>{submission.location || "Not set"}</strong></div>
          <div><span>Department</span><strong>{submission.department || "Not set"}</strong></div>
          <div><span>Headcount</span><strong>{submission.headcount || candidates.length || "Not set"}</strong></div>
          <div><span>Work mode</span><strong>{submission.work_mode || "Not set"}</strong></div>
          <div><span>Experience</span><strong>{submission.experience_level || "Not set"}</strong></div>
          <div><span>Budget</span><strong>{formatMoneyRange(submission.budget_min, submission.budget_max, submission.currency)}</strong></div>
          <div><span>Target start</span><strong>{formatDate(submission.target_start_date)}</strong></div>
          <div><span>Submitted</span><strong>{formatDate(submission.submitted_at)}</strong></div>
          <div><span>Internal req</span><strong>{submission.requisition_code || "Not linked"}</strong></div>
        </div>
        <div className="client-portal-text-panel">
          <span>Required skills</span>
          <div className="client-portal-chip-row">
            {(submission.required_skills || []).slice(0, 10).map((skill) => <strong key={skill}>{skill}</strong>)}
            {!(submission.required_skills || []).length && <strong>Skills not specified</strong>}
          </div>
        </div>
        {submission.recruiter_comments && (
          <div className="client-portal-text-panel">
            <span>Recruiter context</span>
            <p>{submission.recruiter_comments}</p>
          </div>
        )}
        {submission.risk_summary && Object.keys(submission.risk_summary).length > 0 && (
          <div className="client-portal-text-panel">
            <span>Risk summary</span>
            <p>{Object.entries(submission.risk_summary).map(([key, value]) => `${key}: ${value}`).join(" | ")}</p>
          </div>
        )}
        <div className="client-portal-workflow">
          <strong>Review flow</strong>
          <span>Shortlist or request interview moves the candidate forward. Hold or clarification pauses for recruiter follow-up. More profiles loops back to sourcing. Reject closes this candidate path.</span>
        </div>
      </section>

      <section className="client-portal-list">
        {candidates.map((candidate) => {
          const IconStatus = candidate.decision_at ? CheckCircle2 : UserCheck;
          const masked = candidate.masked_profile || {};
          const skills = skillList(masked);
          return (
            <article className="client-candidate-card" key={candidate.id}>
              <div className="client-candidate-head">
                <div>
                  <span>Candidate profile</span>
                  <h2>{candidate.candidate_name}</h2>
                  <p>{profileLine(masked) || candidate.requisition_code || "Profile prepared for review"}</p>
                </div>
                <div className="client-candidate-status">
                  <StatusPill value={candidate.status} />
                  <small>{candidate.application_stage || "Pipeline"} - {candidate.application_status || "Open"}</small>
                </div>
              </div>

              <div className="client-candidate-grid">
                <div><span>Match</span><strong>{candidate.suitability_score}%</strong></div>
                <div><span>Application score</span><strong>{candidate.application_score || candidate.suitability_score}%</strong></div>
                <div><span>Notice</span><strong>{masked.notice_period_days !== undefined ? `${masked.notice_period_days} days` : "Not set"}</strong></div>
                <div><span>Expected CTC</span><strong>{masked.expected_ctc ? formatMoneyRange(masked.expected_ctc, null, masked.currency) : "Not set"}</strong></div>
                <div><span>Source</span><strong>{masked.source || "Pipeline"}</strong></div>
                <div><span>Summary</span><strong>{masked.suitability_summary || candidate.recruiter_comments || "Recruiter-submitted profile"}</strong></div>
              </div>
              {candidate.resume ? (
                <button
                  className="client-site-primary"
                  type="button"
                  onClick={() => openClientResume(submission.id, candidate.candidate_id, token).catch((resumeError) => setError(resumeError.message))}
                >
                  <FileText size={17} />
                  View candidate resume
                </button>
              ) : (
                <div className="client-portal-text-panel compact">
                  <span>Resume</span>
                  <p>No resume is attached to this submitted profile.</p>
                </div>
              )}
              <div className="client-portal-text-panel compact">
                <span>Visible skills</span>
                <div className="client-portal-chip-row">
                  {skills.slice(0, 12).map((skill) => <strong key={skill}>{skill}</strong>)}
                  {!skills.length && <strong>Available on request</strong>}
                </div>
              </div>
              {masked.missing_skills?.length > 0 && (
                <div className="client-portal-text-panel compact warning">
                  <span>Potential gaps</span>
                  <div className="client-portal-chip-row">
                    {masked.missing_skills.slice(0, 8).map((skill) => <strong key={skill}>{skill}</strong>)}
                  </div>
                </div>
              )}
              {candidate.ai_interview && (
                <div className="client-portal-text-panel compact">
                  <span>AI technical interview</span>
                  <div className="client-portal-chip-row">
                    <strong>{candidate.ai_interview.status}</strong>
                    <strong>{candidate.ai_interview.scorecard_overall ?? candidate.ai_interview.score}% score</strong>
                    <strong>{candidate.ai_interview.scorecard_summary?.human_review_required ? "Human review required" : "Human reviewed"}</strong>
                  </div>
                  {candidate.ai_interview.scorecard_summary && (
                    <div className="client-ai-scorecard-grid">
                      <div><span>Questions</span><strong>{candidate.ai_interview.scorecard_summary.question_count}</strong></div>
                      <div><span>Technical</span><strong>{candidate.ai_interview.scorecard_summary.technical_score ?? "Review"}</strong></div>
                      <div><span>Communication</span><strong>{candidate.ai_interview.scorecard_summary.communication_score ?? "Review"}</strong></div>
                      <div><span>Integrity</span><strong>{candidate.ai_interview.scorecard_summary.integrity_status}</strong></div>
                    </div>
                  )}
                  {candidate.ai_interview.scorecard_summary?.strengths?.length > 0 && (
                    <div className="client-portal-chip-row">
                      {candidate.ai_interview.scorecard_summary.strengths.slice(0, 3).map((item) => <strong key={`strength-${item}`}>{item}</strong>)}
                    </div>
                  )}
                  {candidate.ai_interview.scorecard_summary?.gaps?.length > 0 && (
                    <div className="client-portal-chip-row">
                      {candidate.ai_interview.scorecard_summary.gaps.slice(0, 3).map((item) => <strong key={`gap-${item}`}>Follow-up: {item}</strong>)}
                    </div>
                  )}
                  {candidate.ai_interview.scorecard_summary?.red_flags?.length > 0 && (
                    <p>Review flags: {candidate.ai_interview.scorecard_summary.red_flags.slice(0, 3).join("; ")}</p>
                  )}
                  <p>{candidate.ai_interview.recommendation || candidate.ai_interview.scorecard_comments || "AI interview scorecard is available for this submitted candidate."}</p>
                  {candidate.ai_interview.scorecard_summary?.client_safe_note && <p>{candidate.ai_interview.scorecard_summary.client_safe_note}</p>}
                </div>
              )}

              <label className="client-portal-note">
                <span>Client note</span>
                <textarea
                  value={commentByApplication[candidate.application_id] || ""}
                  onChange={(event) => setCommentByApplication((current) => ({ ...current, [candidate.application_id]: event.target.value }))}
                  placeholder="Add interview availability, rejection reason, clarification, or shortlist notes."
                />
              </label>

              <div className="client-portal-actions">
                <span>Decision</span>
                {decisions.map((decision) => {
                  const Icon = decision.icon;
                  const key = `${candidate.application_id}:${decision.label}`;
                  return (
                    <button
                      className={decision.danger ? "danger-action" : "rs-action-button"}
                      disabled={Boolean(busy)}
                      key={decision.label}
                      onClick={() => decide(candidate, decision.label)}
                      type="button"
                    >
                      {busy === key ? <Loader2 className="spin" size={16} /> : <Icon size={16} />}
                      {decision.label}
                    </button>
                  );
                })}
              </div>
              {candidate.decision_at && <p className="client-portal-decision"><IconStatus size={16} /> Last response recorded {new Date(candidate.decision_at).toLocaleString()}</p>}
            </article>
          );
        })}
      </section>
    </div>
  );
}
