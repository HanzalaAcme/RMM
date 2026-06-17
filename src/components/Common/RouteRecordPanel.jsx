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
  Mail,
  Pencil,
  Phone,
  Save,
  ShieldCheck,
  UserRound,
  X
} from "lucide-react";
import StatusPill from "./StatusPill.jsx";
import { LoadingState } from "./LoadingState.jsx";
import { api } from "../../services/api.js";

function formatDate(value) {
  if (!value) return "Not set";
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

function FieldGrid({ items }) {
  return (
    <div className="detail-grid route-detail-grid">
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

function normalizeRecordValue(label, value, record = {}) {
  if (value === null || value === undefined || value === "") return "Not set";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "Not set";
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
  const title = record.requisition_title || record.title || record.name || record.provider_name || record.req_code || record.full_name || "this record";
  switch (type) {
    case "job_posting":
      return `${title} is the live posting record for ${record.channel || "the selected channel"}. This page summarizes the publishing destination, linked requisition context, and current operational state so recruiters can review whether the posting is ready, live, or needs another approval cycle.`;
    case "provider":
      return `${record.provider_name || "This provider"} defines one enterprise integration contract inside the recruitment platform. Use this detail to understand what the adapter does, whether it is configured in the current environment, and which credentials or validation steps still block live operation.`;
    case "agency":
      return `${record.name || "This agency"} is one external sourcing partner in the recruitment network. This detail helps HR review delivery expectations, SLA posture, and the partner context attached to open hiring demand.`;
    case "talent_pool":
      return `${record.name || "This talent pool"} groups shortlisted candidates around a common hiring objective. Use this record to review the pool purpose, the signals behind it, and how it should be used in recruiter workflow.`;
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

function GenericRouteProfile({ type, data, onClose, fullPage = false, onNavigate, onEditRequisition, onRepostRequisition }) {
  const record = data.record || {};
  const title = record.full_name || record.candidate_name || record.name || record.req_code || record.title || record.provider_name || `${toHeadline(type)} ${record.id || ""}`.trim();
  const subtitle = record.email || record.candidate_email || record.requisition_title || record.req_code || record.status || record.category || "Backend-loaded detail";
  const facts = buildGenericFacts(record, fullPage);
  const missingConfig = [...(record.missing_environment_variables || []), ...(record.missing_credential_names || [])].filter(Boolean);
  const relatedApplications = Array.isArray(record.applications) ? record.applications.slice(0, 5) : [];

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
      <FieldGrid items={facts} />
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
    summary: [
      `${matchedSkills.length || skills.length} relevant skill signals were found across the profile${languages.length ? `, with language coverage in ${languages.join(", ")}` : ""}.`,
      `The local NLP-style review uses parsed skills, role history, document evidence, source quality, notice period, compensation context, and semantic overlap with active requisitions.`,
      `Evidence status: ${evidence}. ${missingSkills.length ? `Main gaps to verify: ${missingSkills.slice(0, 4).join(", ")}.` : "No major mandatory skill gaps are visible from the current profile."}`
    ]
  };
}

function CandidateRouteProfile({ data, onClose }) {
  const candidate = data.record || {};
  const applications = candidate.applications_detail?.length ? candidate.applications_detail : candidate.applications || [];
  const bestApplication = [...applications].sort((a, b) => Number(b.score || 0) - Number(a.score || 0))[0] || null;
  const activeApplications = applications.filter((item) => item.status !== "Rejected" && item.status !== "Closed");
  const documents = candidate.documents || [];
  const interviews = candidate.interviews || [];
  const offers = candidate.offers || [];
  const preboarding = candidate.preboarding || [];
  const skills = candidate.skills || [];
  const languages = candidate.languages || [];
  const aiReadout = candidate.ai_readout || {};
  const missingSkills = bestApplication?.missing_skills || [];
  const matchedSkills = bestApplication?.matched_skills || [];
  const cvOverview = buildCvOverview({ candidate, applications, matchedSkills, missingSkills, documents });
  const optimizationSteps = [
    candidate.consent_flag ? "Consent is available for recruiter outreach and document processing." : "Capture consent before outreach, ranking, or document processing.",
    bestApplication?.score >= 75 ? "High match candidate. Prioritize recruiter review and structured interview scheduling." : "Review role fit, missing skills, and evidence before shortlisting.",
    Number(candidate.notice_period_days || 0) > 45 ? "Long notice period may affect joining date. Confirm earliest availability." : "Notice period does not create a major joining risk.",
    missingSkills.length ? `Validate gaps before moving forward: ${missingSkills.slice(0, 4).join(", ")}.` : "No major mandatory skill gaps are visible in the stored profile."
  ];

  return (
    <section className="panel route-record-panel candidate-route-profile">
      <div className="candidate-route-hero">
        <div>
          <span>Dedicated candidate profile</span>
          <h2>{candidate.full_name}</h2>
          <p>{candidate.location || "Location not set"} - {candidate.work_auth || "Work authorization not set"} - {candidate.source || "Direct"}</p>
        </div>
        <div className="candidate-route-actions">
          <StatusPill value={candidate.consent_flag ? "Active" : "Consent pending"} />
          <button className="small-action" type="button" onClick={onClose}>Close</button>
        </div>
      </div>

      <FieldGrid items={[
        { label: "Best AI match", value: bestApplication ? `${bestApplication.score || 0}%` : "No application" },
        { label: "Active applications", value: activeApplications.length },
        { label: "Notice period", value: `${candidate.notice_period_days ?? 0} days` },
        { label: "Expected CTC", value: formatMoney(candidate.expected_ctc, candidate.currency) },
        { label: "Email", value: candidate.email },
        { label: "Phone", value: candidate.phone }
      ]} />

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>CV overview for recruiter</h3><span>{aiReadout.profile_quality || "Local NLP"}</span></div>
          <div className="cv-overview-card">
            <strong>{cvOverview.headline}</strong>
            {cvOverview.summary.map((line) => <p key={line}>{line}</p>)}
          </div>
          <div className="candidate-analysis-stack">
            <div><span>Consent readiness</span><strong>{aiReadout.consent_ready || (candidate.consent_flag ? "Consent captured" : "Consent missing")}</strong></div>
            <div><span>Application activity</span><strong>{aiReadout.active_applications ?? activeApplications.length} active records</strong></div>
            <div><span>Profile evidence</span><strong>{documents.length ? `${documents.length} documents` : "No documents attached"}</strong></div>
          </div>
        </section>

        <section className="mini-section">
          <div className="mini-heading"><h3>Optimization guidance</h3><span>{bestApplication ? `${bestApplication.score || 0} score` : "Review"}</span></div>
          <div className="route-guidance-list">
            {optimizationSteps.map((step) => <p key={step}>{step}</p>)}
          </div>
        </section>
      </div>

      <section className="mini-section">
        <div className="mini-heading"><h3>Applications and role fit</h3><span>{applications.length}</span></div>
        <div className="route-card-list">
          {applications.map((application) => (
            <article className="route-application-card" key={application.id}>
              <div className="candidate-score">{application.score ?? "NA"}</div>
              <div>
                <strong>{application.requisition?.req_code || application.req_code} - {application.requisition?.title || application.requisition_title}</strong>
                <span>{application.stage} - {application.status} - submitted {formatDate(application.submitted_at)}</span>
                <TagRow items={(application.matched_skills || []).slice(0, 6)} empty="No matched skills stored" />
              </div>
            </article>
          ))}
          {!applications.length && <p className="muted-copy">No applications are tied to this candidate yet.</p>}
        </div>
      </section>

      <div className="candidate-route-grid">
        <section className="mini-section">
          <div className="mini-heading"><h3>Skills and languages</h3><span>{skills.length} skills</span></div>
          <TagRow items={skills} empty="No skills parsed yet" />
          <TagRow items={languages} empty="No languages recorded" />
        </section>
        <section className="mini-section">
          <div className="mini-heading"><h3>Documents and consent</h3><span>{documents.length} files</span></div>
          <div className="route-simple-list">
            {documents.slice(0, 6).map((document) => (
              <p key={document.id}><strong>{document.file_name}</strong><span>{document.category} - {document.status} - {formatDate(document.created_at)}</span></p>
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

export default function RouteRecordPanel({ data, loading, onClose, fullPage = false, onNavigate, onApplicationTransition, onOfferSignature, onEditRequisition, onRepostRequisition }) {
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
  if (data.type === "candidate") return <CandidateRouteProfile data={data} onClose={onClose} />;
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
      onNavigate={onNavigate}
      onEditRequisition={onEditRequisition}
      onRepostRequisition={onRepostRequisition}
    />
  );
}
