import { useEffect, useState } from "react";
import { ArrowRight, BriefcaseBusiness, CalendarClock, Check, ClipboardList, FileSignature, Filter, ListChecks, Loader2, Pencil, Plus, Send, Sparkles, UploadCloud, WalletCards, XCircle } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import RequirementPacket from "../../components/Common/RequirementPacket.jsx";
import { api, apiForm } from "../../services/api.js";
import { runRecruitmentServicesAssignmentAction } from "../recruitment-services/api/index.js";
import { displayRoleLabel } from "../../utils/roleLabels.js";
import "./approval-queue.css";
import "./workbench.css";

const stageOrder = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];

function formatMoney(value, currency = "AED") {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value || 0);
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function toDateTimeLocalValue(value) {
  const date = value ? new Date(value) : new Date();
  const pad = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultInterviewStart() {
  const date = new Date();
  date.setDate(date.getDate() + 3);
  date.setHours(9, 0, 0, 0);
  return toDateTimeLocalValue(date);
}

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function approvalOwner(req) {
  if (req?.pending_approval_owner) return req.pending_approval_owner;
  return req?.pending_approval_role ? displayRoleLabel(req.pending_approval_role) : "Unassigned";
}

function RequisitionApprovalQueue({ requisitions, selectedId, setSelectedId, filter, setFilter, onNavigate, onApprovalDecision, busyApproval, feedback, view, onViewChange }) {
  const [visibleCount, setVisibleCount] = useState(5);
  const queued = requisitions
    .filter((req) => req.status === "Pending Approval" || Number(req.pending_approvals || 0) > 0)
    .sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime() || Number(a.id || 0) - Number(b.id || 0));
  const opened = requisitions
    .filter((req) => req.status === "Open" && !Number(req.pending_approvals || 0))
    .sort((a, b) => Number(b.id === feedback?.openedId) - Number(a.id === feedback?.openedId)
      || Date.parse(b.updated_at || b.created_at) - Date.parse(a.updated_at || a.created_at));
  const showOpen = (view || (filter === "Open" || !queued.length ? "open" : "pending")) === "open";
  const visible = showOpen ? opened : queued;
  const oldest = queued[0];

  function changeView(next) {
    setVisibleCount(5);
    onViewChange(next);
  }

  function showInWorkbench() {
    const status = showOpen ? "Open" : "Pending Approval";
    setFilter(status);
    onNavigate?.(`/app/requisitions?filter=${encodeURIComponent(status)}`);
    window.requestAnimationFrame(() => {
      document.getElementById("requisition-workbench")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  return (
    <section className="panel requisition-queue-panel" id="requisition-approval-queue" data-action-target="requisition-approval-queue" tabIndex={-1} aria-labelledby="approval-queue-title">
      <div className="rq-queue-heading">
        <div>
          <h2 id="approval-queue-title">Requisitions queue</h2>
          <p>Review requests awaiting a decision and continue recruitment for open requisitions.</p>
        </div>
        {visible.length > 0 && <button className="small-action" type="button" onClick={showInWorkbench}>
          <Filter size={15} aria-hidden="true" /> Show {showOpen ? "open" : "pending"} in workbench
        </button>}
      </div>
      <div className="rq-queue-tabs" role="group" aria-label="Requisition status views">
        <button type="button" aria-pressed={!showOpen} onClick={() => changeView("pending")}>Awaiting approval <span>{queued.length}</span></button>
        <button type="button" aria-pressed={showOpen} onClick={() => changeView("open")}>Open requisitions <span>{opened.length}</span></button>
      </div>
      {feedback && <p id="rq-approval-feedback" tabIndex={-1} className={feedback.error ? "error-banner" : "success-banner"} role={feedback.error ? "alert" : "status"}>{feedback.message}</p>}
      {visible.length > 0 ? (
        <>
          {!showOpen && oldest && <dl className="rq-queue-summary">
            <div><dt>In queue</dt><dd>{queued.length}</dd></div>
            <div><dt>Oldest request</dt><dd>{formatDate(oldest.created_at)}</dd></div>
          </dl>}
          <div className="rq-queue-list" role="list" aria-label={showOpen ? "Open requisitions" : "Requisitions waiting for approval"}>
            {visible.slice(0, visibleCount).map((req) => {
              const activeStep = Number(req.pending_approval_step || 0);
              const hasDecision = Number(req.pending_approvals || 0) > 0;
              const stepCount = req.approval_route?.length || 0;
              const titleId = `rq-queue-title-${req.id}`;
              const href = `/app/requisitions/${req.id}`;
              return (
                <article className="rq-queue-card" key={req.id} role="listitem" aria-labelledby={titleId} data-selected={selectedId === req.id} data-open={showOpen}>
                  <a href={href} className="rq-queue-review" onClick={(event) => {
                    if (!onNavigate || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    setSelectedId(req.id);
                    onNavigate(href);
                  }}>
                    <span className="rq-queue-icon"><ClipboardList size={19} aria-hidden="true" /></span>
                    <span className="rq-queue-role">
                      <small>{req.req_code} · {req.is_client_origin ? "Client requisition" : "Internal requisition"}</small>
                      <strong id={titleId}>{req.title}</strong>
                      <small>{[req.department, [req.city, req.country].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className="rq-queue-review-label">{showOpen ? "View requisition" : "Review requisition"} <ArrowRight size={16} aria-hidden="true" /></span>
                  </a>
                  <div className="rq-queue-next">
                    <div className="rq-queue-state">
                      <span className="rq-queue-status">{showOpen ? "Open" : hasDecision ? "Awaiting approval" : "Awaiting routing"}</span>
                      {showOpen && req.id === feedback?.openedId && <span>Just approved</span>}
                      {!showOpen && activeStep > 0 && <span>{stepCount ? `Step ${activeStep} of ${stepCount}` : `Step ${activeStep}`}</span>}
                    </div>
                    <div className="rq-queue-owner">
                      <span>{showOpen ? req.operational_owner_role || "Recruitment owner" : "Current approver"}</span>
                      <strong>{showOpen ? req.operational_owner || req.service_assignment_recruiter || req.recruiter || "Unassigned" : approvalOwner(req)}</strong>
                    </div>
                    {hasDecision && <div className="rq-queue-decisions" aria-label={`Approval actions for ${req.req_code}`}>
                      <button data-action-tone="approve" className="small-action" type="button" onClick={() => onApprovalDecision(req.id, "Approved")} disabled={Boolean(busyApproval)}>
                        {busyApproval?.id === req.id && busyApproval.decision === "Approved" ? <Loader2 className="spin" size={15} /> : <Check size={15} />}
                        Approve step
                      </button>
                      <button data-action-tone="return" className="small-action" type="button" onClick={() => onApprovalDecision(req.id, "Rejected")} disabled={Boolean(busyApproval)}>
                        {busyApproval?.id === req.id && busyApproval.decision === "Rejected" ? <Loader2 className="spin" size={15} /> : <XCircle size={15} />}
                        Send back
                      </button>
                    </div>}
                  </div>
                </article>
              );
            })}
          </div>
          {visible.length > visibleCount && <button type="button" className="small-action rq-queue-more" onClick={() => setVisibleCount((current) => current + 5)}>
            Show more requisitions
          </button>}
        </>
      ) : (
        <p className="muted-copy">{showOpen ? "No requisitions are open for recruitment yet." : "No requisitions are waiting for approval."}</p>
      )}
    </section>
  );
}

function RequisitionWorkbench({ requisitions, selectedId, setSelectedId, search, filter, setFilter, onNavigate, role }) {
  const isRecruiter = displayRoleLabel(role) === "Recruiter";
  const filtered = requisitions.filter((req) => {
    const assignmentStatus = req.service_assignment?.status || req.service_assignment_status || "";
    const haystack = `${req.req_code} ${req.title} ${req.department} ${req.country} ${req.required_skills?.join(" ")} ${req.requisition_origin || ""} ${req.service_client_name || ""} ${req.service_requirement_code || ""} ${assignmentStatus}`.toLowerCase();
    const searchMatch = haystack.includes(search.toLowerCase());
    const filterMatch = filter === "All" || req.status === filter || req.sla_health === filter || assignmentStatus === filter;
    return searchMatch && filterMatch;
  });
  const filterOptions = isRecruiter
    ? ["All", "Accepted", "Recruitment Started", "Clarification Requested", "Submitted to Sales", "Joined", "Replacement Required", "At Risk"]
    : ["All", "Open", "Pending Approval", "At Risk", "Approval Hold"];

  return (
    <section className="panel requisition-workbench-panel" id="requisition-workbench" data-action-target="requisition-workbench" tabIndex={-1} aria-labelledby="rq-workbench-title">
      <div className="rq-workbench-header">
        <div>
          <h2 id="rq-workbench-title">Requisition workbench</h2>
          <p role="status">{filtered.length} {filtered.length === 1 ? "requisition" : "requisitions"}</p>
        </div>
        <label className="rq-workbench-filter">
          <span>Status or SLA</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            {filterOptions.map((item) => <option key={item} value={item}>{item === "All" ? "All requisitions" : item}</option>)}
          </select>
        </label>
      </div>
      {filtered.length ? (
        <ul className="rq-workbench-list" role="list" aria-label="Requisition results">
          {filtered.map((req) => {
            const href = `/app/requisitions/${req.id}`;
            const location = [req.city, req.country].filter(Boolean).join(", ");
            const owner = req.operational_owner || req.service_assignment_recruiter || req.recruiter || "Unassigned";
            const assignmentStatus = req.service_assignment?.status || req.service_assignment_status;
            const status = isRecruiter && assignmentStatus ? assignmentStatus : req.status;
            return (
              <li className="rq-workbench-record" key={req.id} data-selected={selectedId === req.id} data-status={status}>
                <a className="rq-workbench-open" href={href} onClick={(event) => {
                  if (!onNavigate || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  setSelectedId(req.id);
                  onNavigate(href);
                }}>
                  <span className="rq-workbench-name">
                    <span className="rq-workbench-reference"><span>{req.req_code}</span><span>{req.is_client_origin ? "Client requisition" : "Internal requisition"}</span></span>
                    <strong>{req.title}</strong>
                    <span>{[req.department, req.grade, location].filter(Boolean).join(" · ")}</span>
                  </span>
                  <StatusPill value={status} />
                  <span className="rq-queue-review-label">View requisition <ArrowRight size={16} aria-hidden="true" /></span>
                </a>
                <div className="rq-workbench-context">
                  <div><span>{req.operational_owner_role || "Recruiter owner"}</span><strong>{owner}</strong></div>
                  <div><span>Hiring SLA</span><StatusPill value={req.sla_health} /><small>{req.days_open} days open</small></div>
                  <details className="rq-workbench-pipeline">
                    <summary>Pipeline and budget</summary>
                    <dl>
                      {stageOrder.map((stage) => <div key={stage}><dt>{stage}</dt><dd>{req.stage_counts?.[stage] || 0}</dd></div>)}
                      <div><dt>Maximum budget</dt><dd>{formatMoney(req.budget_max, req.currency)}</dd></div>
                    </dl>
                  </details>
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="muted-copy">No requisitions match the current filters.</p>}
    </section>
  );
}

function ApprovalRoute({ approvals }) {
  return (
    <div className="approval-route">
      {approvals?.map((approval) => (
        <div key={approval.id} className="approval-step">
          <span className={cx("step-dot", approval.status.toLowerCase().replace(" ", "-"))}>{approval.step_order}</span>
          <div>
            <strong>{displayRoleLabel(approval.approver_role)}</strong>
            <small>{approval.approver_name || "Matrix assignment"} - {approval.status}</small>
          </div>
        </div>
      ))}
    </div>
  );
}

function CandidateRow({ app, interviews = [], offers = [], onAdvance, onRouteStage, onOpenClientSubmit, onSubmitToSales, onRemove, onSchedule, onOffer, onNavigate, actionBusy, role }) {
  const isRecruiter = displayRoleLabel(role) === "Recruiter";
  const [selectedStage, setSelectedStage] = useState(app.stage || "Applied");
  useEffect(() => {
    setSelectedStage(app.stage || "Applied");
  }, [app.id, app.stage]);
  const transitions = app.allowed_transitions || [];
  const currentStageIndex = stageOrder.indexOf(app.stage);
  const computedFallbackTransition = currentStageIndex >= 0 && currentStageIndex < stageOrder.length - 1
    ? {
      target_stage: stageOrder[currentStageIndex + 1],
      label: `Move to ${stageOrder[currentStageIndex + 1]}`,
      status: "Active"
    }
    : null;
  const forwardTransition = transitions
    .filter((transition) => stageOrder.indexOf(transition.target_stage) > currentStageIndex)
    .sort((left, right) => stageOrder.indexOf(left.target_stage) - stageOrder.indexOf(right.target_stage))[0] || computedFallbackTransition;
  const relatedInterview = interviews.find((interview) => Number(interview.application_id) === Number(app.id));
  const relatedOffer = offers.find((offer) => Number(offer.application_id) === Number(app.id));
  const canOffer = !relatedOffer && app.stage !== "Hired";
  const busyAdvance = actionBusy === `advance-${app.id}`;
  const busyRoute = actionBusy === `route-${app.id}`;
  const busyClient = actionBusy === `client-${app.id}`;
  const busySales = actionBusy === `sales-submit-${app.id}`;
  const busyRemove = actionBusy === `remove-${app.id}`;
  const busySchedule = actionBusy === `schedule-${app.id}`;
  const busyOffer = actionBusy === `offer-${app.id}`;
  const advanceLabel = forwardTransition?.target_stage ? `Move to ${forwardTransition.target_stage}` : "Open profile";
  const submittedToSales = app.status === "Submitted to Sales";
  const clientSubmitted = app.status === "Client Submitted";
  const isTerminal = app.stage === "Hired" || app.status === "Hired";
  const canSubmitForReview = !isRecruiter && !isTerminal && !submittedToSales && !clientSubmitted;
  const canRemoveCandidate = !isTerminal && !submittedToSales && !clientSubmitted;
  return (
    <div className="candidate-row">
      <div className="candidate-score">{app.score}</div>
      <div className="candidate-main">
        <strong>{app.candidate.full_name}</strong>
        <span>{app.candidate.location} - {app.candidate.work_auth}</span>
        <div className="tag-row">
          {app.matched_skills.slice(0, 3).map((skill) => <em key={skill}>{skill}</em>)}
        </div>
      </div>
      <div className="candidate-actions">
        <StatusPill value={app.stage} />
        <select
          aria-label={`Choose workflow stage for ${app.candidate.full_name}`}
          className="candidate-stage-select"
          disabled={Boolean(actionBusy) || app.stage === "Hired"}
          onChange={(event) => setSelectedStage(event.target.value)}
          value={selectedStage}
        >
          {stageOrder.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
        </select>
        <button
          className="candidate-workflow-button"
          type="button"
          onClick={() => (selectedStage !== app.stage ? onRouteStage(app, selectedStage) : forwardTransition ? onAdvance(app, forwardTransition) : onNavigate?.(`/app/pipeline/applications/${app.id}`))}
          title={selectedStage !== app.stage ? `Move to ${selectedStage}` : forwardTransition?.label || "Open application detail"}
          disabled={Boolean(actionBusy) || (selectedStage !== app.stage && app.stage === "Hired")}
        >
          {busyAdvance || busyRoute ? <Loader2 className="spin" size={15} /> : <ArrowRight size={15} />}
          <span>{selectedStage !== app.stage ? `Move to ${selectedStage}` : advanceLabel}</span>
        </button>
        {isRecruiter && (
          <button
            className="candidate-workflow-button attached-requisition"
            type="button"
            title={`${app.candidate.full_name} is attached to this requisition`}
            disabled
          >
            <BriefcaseBusiness size={15} />
            <span>Attached to requisition</span>
          </button>
        )}
        {canSubmitForReview && (
          <button
            className="candidate-workflow-button client-submit"
            type="button"
            onClick={() => onOpenClientSubmit(app)}
            title="Choose a client and send this candidate profile to client portal review"
            disabled={Boolean(actionBusy)}
          >
            {busyClient ? <Loader2 className="spin" size={15} /> : <Send size={15} />}
            <span>Send to client</span>
          </button>
        )}
        {canRemoveCandidate && (
          <button
            className="candidate-workflow-button danger"
            type="button"
            onClick={() => onRemove(app)}
            title="Remove this candidate from this requisition"
            disabled={Boolean(actionBusy)}
          >
            {busyRemove ? <Loader2 className="spin" size={15} /> : <XCircle size={15} />}
            <span>Remove</span>
          </button>
        )}
        {!isTerminal && (
          <>
            <button
              className="candidate-workflow-button"
              type="button"
              onClick={() => onSchedule(app, relatedInterview)}
              title={relatedInterview ? "Open scheduled interview details" : "Schedule interview"}
              disabled={Boolean(actionBusy)}
            >
              {busySchedule ? <Loader2 className="spin" size={15} /> : <CalendarClock size={15} />}
              <span>{relatedInterview ? "Open interview" : "Schedule interview"}</span>
            </button>
            <button
              className="candidate-workflow-button"
              type="button"
              onClick={() => (canOffer ? onOffer(app) : relatedOffer ? onNavigate?.(`/app/offers/${relatedOffer.id}`) : onNavigate?.("offers"))}
              title={canOffer ? "Create offer" : relatedOffer ? "Open existing offer" : "Open offers workspace"}
              disabled={Boolean(actionBusy)}
            >
              {busyOffer ? <Loader2 className="spin" size={15} /> : <FileSignature size={15} />}
              <span>{relatedOffer ? "Open offer" : "Create offer"}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function splitList(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value || "").split(/[,;\n]/).map((item) => item.trim()).filter(Boolean);
}

function candidateMatchPreview(form, detail) {
  const required = (detail?.required_skills || []).map((skill) => String(skill).trim().toLowerCase()).filter(Boolean);
  const skills = splitList(form.skills).map((skill) => skill.toLowerCase());
  const matched = required.filter((skill) => skills.some((candidateSkill) => candidateSkill.includes(skill) || skill.includes(candidateSkill)));
  const skillScore = required.length ? Math.round((matched.length / required.length) * 100) : 72;
  const budgetPenalty = Number(form.expected_ctc || 0) && Number(detail?.budget_max || 0) && Number(form.expected_ctc) > Number(detail.budget_max) ? 8 : 0;
  const noticePenalty = Number(form.notice_period_days || 0) > 45 ? 5 : 0;
  return Math.max(35, Math.min(98, skillScore + 10 - budgetPenalty - noticePenalty));
}

function candidateFormDefaults(detail) {
  const skills = (detail?.required_skills || []).slice(0, 4);
  const titleToken = String(detail?.title || "Candidate").split(/\s+/).slice(0, 2).join(" ");
  return {
    full_name: "",
    email: "",
    phone: "",
    location: [detail?.city, detail?.country].filter(Boolean).join(", ") || "Dubai, UAE",
    work_auth: detail?.country ? `${detail.country} work authorized` : "GCC work authorized",
    notice_period_days: 30,
    current_ctc: "",
    expected_ctc: detail?.budget_max || "",
    currency: detail?.currency || "AED",
    skills: skills.join(", "),
    languages: "English",
    source: "Recruiter upload",
    current_company: "",
    current_designation: titleToken,
    experience_years: "",
    certifications: "",
    summary: "",
    resume_file_name: ""
  };
}

function AddCandidateDrawer({ detail, open, onClose, onCreateAndAttach, busy }) {
  const [form, setForm] = useState(() => candidateFormDefaults(detail));
  const [parseState, setParseState] = useState("waiting");
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(candidateFormDefaults(detail));
      setParseState("waiting");
      setDragging(false);
    }
  }, [open, detail?.id]);

  if (!open) return null;

  const matchScore = candidateMatchPreview(form, detail);
  const skillTags = splitList(form.skills);
  const certificationTags = splitList(form.certifications);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function applyFile(file) {
    if (!file) return;
    setParseState("parsing");
    setForm((current) => ({ ...current, resume_file_name: file.name }));
    const uploadPayload = new FormData();
    uploadPayload.append("resume", file);
    if (detail?.id) uploadPayload.append("requisition_id", String(detail.id));
    try {
      const result = await apiForm("/api/candidates/parse-resume", uploadPayload);
      const parsed = result?.parsed || {};
      setForm((current) => ({
        ...current,
        resume_file_name: parsed.resume_file_name || file.name,
        full_name: parsed.full_name || current.full_name,
        email: parsed.email || current.email,
        phone: parsed.phone || current.phone,
        location: parsed.location || current.location,
        work_auth: parsed.work_auth || current.work_auth,
        notice_period_days: parsed.notice_period_days ?? current.notice_period_days,
        current_ctc: parsed.current_ctc ?? current.current_ctc,
        expected_ctc: parsed.expected_ctc ?? current.expected_ctc,
        skills: parsed.skills?.length ? parsed.skills.join(", ") : current.skills,
        current_company: parsed.current_company || current.current_company,
        current_designation: parsed.current_designation || current.current_designation,
        experience_years: parsed.experience_years ?? current.experience_years,
        certifications: parsed.certifications?.length ? parsed.certifications.join(", ") : current.certifications,
        summary: parsed.summary || current.summary
      }));
      setParseState(result?.confidence === "needs_ai_ocr" || result?.provider === "ai-required" ? "manual" : result?.confidence === "low" ? "partial" : "parsed");
    } catch (error) {
      setForm((current) => ({
        ...current,
        resume_file_name: file.name,
        summary: current.summary || `Resume uploaded as ${file.name}. Parsing failed, so enter the candidate details manually.`
      }));
      setParseState("manual");
    }
  }

  async function submit(event) {
    event.preventDefault();
    await onCreateAndAttach({
      ...form,
      notice_period_days: Number(form.notice_period_days || 0),
      current_ctc: form.current_ctc === "" ? null : Number(form.current_ctc),
      expected_ctc: form.expected_ctc === "" ? null : Number(form.expected_ctc),
      experience_years: form.experience_years === "" ? null : Number(form.experience_years),
      skills: skillTags,
      languages: splitList(form.languages),
      certifications: certificationTags
    });
  }

  return (
    <div className="candidate-drawer-backdrop" role="presentation">
      <aside className="candidate-drawer" role="dialog" aria-modal="true" aria-labelledby="add-candidate-title">
        <div className="candidate-drawer-head">
          <div>
            <span>Requisition candidate intake</span>
            <h2 id="add-candidate-title">Add Candidate Profile</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close add candidate drawer"><XCircle size={20} /></button>
        </div>

        <div className="candidate-drawer-steps" aria-label="Candidate creation steps">
          {["Upload Resume", "Parsed Details", "AI Match & Score"].map((step, index) => (
            <div className="candidate-drawer-step" key={step}>
              <i>{index + 1}</i>
              <span>{step}</span>
            </div>
          ))}
        </div>

        <form className="candidate-drawer-body" onSubmit={submit}>
          <section className="candidate-drawer-section">
            <div className="candidate-section-title">
              <h3>Upload Resume</h3>
              <span>PDF, DOC, or DOCX. Parsed fields stay editable.</span>
            </div>
            <label
              className={cx("candidate-upload-zone", dragging && "dragging")}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                applyFile(event.dataTransfer.files?.[0]);
              }}
            >
              <UploadCloud size={32} />
              <strong>{form.resume_file_name || "Drag & drop resume here"}</strong>
              <span>or browse files</span>
              <input type="file" accept=".pdf,.doc,.docx" onChange={(event) => applyFile(event.target.files?.[0])} />
            </label>
          </section>

          <section className="candidate-drawer-section">
            <div className="candidate-section-title inline">
              <h3>Parsed Details <small>(editable)</small></h3>
              <StatusPill value={parseState === "parsing"
                ? "Parsing resume"
                : parseState === "parsed"
                  ? "Parsed from resume"
                  : parseState === "partial"
                    ? "Partial parse - review"
                    : parseState === "manual"
                      ? "Parsing failed - edit manually"
                      : "Upload resume to parse"} />
            </div>
            <div className="candidate-form-grid">
              <label>Full Name *<input required value={form.full_name} onChange={(event) => update("full_name", event.target.value)} /></label>
              <label>Email *<input required type="email" value={form.email} onChange={(event) => update("email", event.target.value)} /></label>
              <label>Phone Number<input value={form.phone} onChange={(event) => update("phone", event.target.value)} /></label>
              <label>Current Company<input value={form.current_company} onChange={(event) => update("current_company", event.target.value)} /></label>
              <label>Experience (Years)<input type="number" min="0" step="0.5" value={form.experience_years} onChange={(event) => update("experience_years", event.target.value)} /></label>
              <label>Current Designation<input value={form.current_designation} onChange={(event) => update("current_designation", event.target.value)} /></label>
              <label>Current CTC ({form.currency})<input type="number" min="0" value={form.current_ctc} onChange={(event) => update("current_ctc", event.target.value)} /></label>
              <label>Expected CTC ({form.currency})<input type="number" min="0" value={form.expected_ctc} onChange={(event) => update("expected_ctc", event.target.value)} /></label>
              <label>Location<input value={form.location} onChange={(event) => update("location", event.target.value)} /></label>
              <label>Notice Period (days)<input type="number" min="0" value={form.notice_period_days} onChange={(event) => update("notice_period_days", event.target.value)} /></label>
              <label className="wide">Work Authorization<input value={form.work_auth} onChange={(event) => update("work_auth", event.target.value)} /></label>
              <label className="wide">Skills<input value={form.skills} onChange={(event) => update("skills", event.target.value)} placeholder="SQL, Power BI, Stakeholder management" /></label>
              <label className="wide">Certifications<input value={form.certifications} onChange={(event) => update("certifications", event.target.value)} placeholder="PSPO I, AWS Certified Cloud Practitioner" /></label>
              <label className="wide">Summary<textarea value={form.summary} onChange={(event) => update("summary", event.target.value)} rows={4} /></label>
            </div>
            <div className="candidate-chip-list">
              {skillTags.slice(0, 8).map((skill) => <em key={skill}>{skill}</em>)}
              {certificationTags.slice(0, 4).map((certification) => <em key={certification}>{certification}</em>)}
            </div>
          </section>

          <section className="candidate-match-panel">
            <div>
              <span>Requisition</span>
              <strong>{detail?.title || detail?.req_code}</strong>
            </div>
            <div>
              <span>AI Match Score</span>
              <strong className="candidate-match-score">{matchScore}<small>/100</small></strong>
            </div>
            <p>{matchScore >= 85 ? "Excellent match" : matchScore >= 65 ? "Good match with recruiter review" : "Review required before progressing"}</p>
          </section>

          <div className="candidate-drawer-actions">
            <button type="button" onClick={onClose} disabled={busy || parseState === "parsing"}>Cancel</button>
            <button className="primary-button" type="submit" disabled={busy || parseState === "parsing"}>
              {busy ? <Loader2 className="spin" size={15} /> : <Plus size={15} />}
              Add Profile
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

const emptyCandidateFilters = { query: "", source: "", minimumFit: "", maximumNotice: "" };

export function CandidateAttachPanel({ detail, onAttach, onCreateCandidate, onNavigate, attaching, creating }) {
  const [results, setResults] = useState({ candidates: [], sources: [], total: 0 });
  const [filters, setFilters] = useState(emptyCandidateFilters);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const canAttach = ["Open", "Approved", "Approved for Recruitment"].includes(detail?.status);

  useEffect(() => {
    if (!detail?.id || !canAttach) return;
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams();
      if (filters.query.trim()) params.set("q", filters.query.trim());
      if (filters.source) params.set("source", filters.source);
      if (filters.minimumFit) params.set("min_fit", filters.minimumFit);
      if (filters.maximumNotice) params.set("max_notice", filters.maximumNotice);
      try {
        const data = await api(`/api/requisitions/${detail.id}/candidate-options${params.size ? "?" + params : ""}`);
        if (!cancelled) setResults({ candidates: data.candidates || [], sources: data.sources || [], total: data.total ?? data.candidates?.length ?? 0 });
      } catch (error) {
        if (!cancelled) setLoadError(error.message || "Could not load candidate profiles.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detail?.id, canAttach, filters, reload]);

  if (!canAttach) return <p className="muted-copy">Candidate profiles can be added after the requisition is approved for recruitment.</p>;

  function updateFilter(name, value) {
    setLoading(true);
    setFilters((current) => ({ ...current, [name]: value }));
  }

  return (
    <section className="requisition-candidate-picker" aria-label="Add candidates">
      <header className="requisition-picker-header">
        <div>
          <h4>Add candidates</h4>
          <p>Find a profile in the candidate directory or create one here.</p>
        </div>
        <button className="small-action secondary-action" type="button" onClick={() => setDrawerOpen(true)} disabled={creating || attaching}>
          {creating ? <Loader2 className="spin" size={14} /> : <Plus size={14} />} New candidate
        </button>
      </header>

      <div className="requisition-picker-filters">
        <label><span>Search profiles</span>
          <input type="search" maxLength={200} value={filters.query} onChange={(event) => updateFilter("query", event.target.value)} placeholder="Name, skill, company, or location" />
        </label>
        <label><span>Source</span>
          <select value={filters.source} onChange={(event) => updateFilter("source", event.target.value)}>
            <option value="">All sources</option>
            {(results.sources || []).map((source) => <option key={source}>{source}</option>)}
          </select>
        </label>
        <label><span>Minimum fit</span>
          <select value={filters.minimumFit} onChange={(event) => updateFilter("minimumFit", event.target.value)}>
            <option value="">Any score</option>
            {[50, 70, 85].map((value) => <option key={value} value={value}>{value}% or more</option>)}
          </select>
        </label>
        <label><span>Notice period</span>
          <select value={filters.maximumNotice} onChange={(event) => updateFilter("maximumNotice", event.target.value)}>
            <option value="">Any notice period</option>
            <option value="0">Immediate</option>
            {[15, 30, 60, 90].map((days) => <option key={days} value={days}>Up to {days} days</option>)}
          </select>
        </label>
      </div>

      <div className="requisition-picker-summary">
        <p role="status">{loading ? "Finding available profiles…" : !loadError && (
          results.total > results.candidates.length
            ? `Showing ${results.candidates.length} of ${results.total} matching profiles.`
            : `${results.candidates.length} matching profile${results.candidates.length === 1 ? "" : "s"}`
        )}</p>
        {Object.values(filters).some(Boolean) && <button type="button" className="small-action ghost-action" onClick={() => setFilters(emptyCandidateFilters)}>Clear filters</button>}
      </div>

      {loadError && <div className="requisition-picker-summary" role="alert">
        <p>{loadError}</p>
        <button type="button" className="small-action ghost-action" onClick={() => setReload((count) => count + 1)}>Retry</button>
      </div>}
      {!loading && !loadError && (
        results.candidates.length ? <ul className="requisition-picker-results">
          {results.candidates.map((candidate) => (
            <li key={candidate.id}>
              <div className="requisition-picker-candidate">
                <button type="button" className="requisition-picker-profile-link" onClick={() => onNavigate?.(`/app/candidates/${candidate.id}`)}>{candidate.full_name}</button>
                <p>{[candidate.location, candidate.source || "Talent pool", candidate.notice_period_days ? `${candidate.notice_period_days} days’ notice` : "Immediate"].filter(Boolean).join(" · ")}</p>
                <div className="tag-row">
                  {(candidate.matched_skills?.length ? candidate.matched_skills : candidate.skills || []).slice(0, 4).map((skill) => <em key={skill}>{skill}</em>)}
                </div>
              </div>
              <span className="requisition-picker-fit">{candidate.fit_score}% fit</span>
              <button type="button" className="small-action primary-button" aria-label={`Add ${candidate.full_name} to requisition`} disabled={attaching || creating} onClick={async () => {
                if (await onAttach(candidate)) setReload((count) => count + 1);
              }}><Plus size={14} /> Add</button>
            </li>
          ))}
        </ul> : <p className="muted-copy requisition-picker-empty">No available profiles match these filters.</p>
      )}

      <AddCandidateDrawer
        detail={detail}
        open={drawerOpen}
        busy={creating}
        onClose={() => setDrawerOpen(false)}
        onCreateAndAttach={async (payload) => {
          if (await onCreateCandidate(payload)) {
            setDrawerOpen(false);
            setFilters(emptyCandidateFilters);
            setReload((count) => count + 1);
          }
        }}
      />
    </section>
  );
}

function ScheduleDraftPanel({ scheduleDraft, setScheduleDraft, submitScheduleDraft, actionBusy }) {
  if (!scheduleDraft) return null;
  return (
    <form
      className="offer-draft-panel schedule-draft-panel candidate-inline-schedule-panel candidate-schedule-popover"
      onSubmit={submitScheduleDraft}
      role="dialog"
      aria-modal="false"
      aria-label={`Schedule interview for ${scheduleDraft.candidate_name}`}
    >
      <div className="candidate-attach-header">
        <div>
          <strong>{scheduleDraft.interview_id ? "Open scheduled interview" : "Schedule interview"}</strong>
          <span>
            {scheduleDraft.interview_id
              ? `${scheduleDraft.candidate_name} is already in L1 Scheduled Interviews. Update details if needed.`
              : `${scheduleDraft.candidate_name} will move directly into L1 Scheduled Interviews.`}
          </span>
        </div>
        <button className="small-action ghost-action" type="button" onClick={() => setScheduleDraft(null)} disabled={Boolean(actionBusy)}>
          <XCircle size={14} />
          Close
        </button>
      </div>
      <div className="offer-draft-grid">
        <label>
          Date and time
          <input
            type="datetime-local"
            required
            value={scheduleDraft.scheduled_start}
            onChange={(event) => setScheduleDraft((current) => ({ ...current, scheduled_start: event.target.value }))}
          />
        </label>
        <label>
          Mode
          <select
            className="candidate-stage-select"
            value={scheduleDraft.mode}
            onChange={(event) => setScheduleDraft((current) => ({ ...current, mode: event.target.value }))}
          >
            <option value="Teams">Teams</option>
            <option value="Phone">Phone</option>
            <option value="In person">In person</option>
          </select>
        </label>
        <label>
          Interview type
          <input value={scheduleDraft.type} onChange={(event) => setScheduleDraft((current) => ({ ...current, type: event.target.value }))} />
        </label>
        <label>
          Duration minutes
          <input
            type="number"
            min="15"
            max="240"
            value={scheduleDraft.duration_minutes}
            onChange={(event) => setScheduleDraft((current) => ({ ...current, duration_minutes: event.target.value }))}
          />
        </label>
      </div>
      <div className="offer-draft-actions">
        <button className="small-action primary" type="submit" disabled={Boolean(actionBusy)}>
          {actionBusy === `schedule-${scheduleDraft.application_id}` ? <Loader2 className="spin" size={14} /> : <CalendarClock size={14} />}
          {scheduleDraft.interview_id ? "Update schedule" : "Schedule interview"}
        </button>
        <button className="small-action ghost-action" type="button" onClick={() => setScheduleDraft(null)} disabled={Boolean(actionBusy)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function DetailPanel({ detail, loading, role, refreshDetail, onNavigate, onEdit, onRepost }) {
  const isRecruiter = displayRoleLabel(role) === "Recruiter";
  const [recommendations, setRecommendations] = useState(null);
  const [cvCollectorRun, setCvCollectorRun] = useState(null);
  const [collectorDecisionBusy, setCollectorDecisionBusy] = useState("");
  const [ranking, setRanking] = useState(false);
  const [rankingError, setRankingError] = useState("");
  const [rankingNotice, setRankingNotice] = useState("");
  const [approvalBusy, setApprovalBusy] = useState("");
  const [actionBusy, setActionBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [offerDraft, setOfferDraft] = useState(null);
  const [clientSubmitDraft, setClientSubmitDraft] = useState(null);
  const [scheduleDraft, setScheduleDraft] = useState(null);
  const [serviceClients, setServiceClients] = useState([]);

  useEffect(() => {
    let cancelled = false;
    async function loadRecommendations() {
      if (!detail?.id) return;
      try {
        const data = await api(`/api/requisitions/${detail.id}/recommendations`);
        if (!cancelled) setRecommendations(data);
      } catch {
        if (!cancelled) setRecommendations(null);
      }
    }
    loadRecommendations();
    return () => {
      cancelled = true;
    };
  }, [detail?.id, role]);

  useEffect(() => {
    let cancelled = false;
    async function loadCvCollectorRun() {
      if (!detail?.id) return;
      try {
        const data = await api(`/api/requisitions/${detail.id}/cv-collector-agent/latest`);
        if (!cancelled) setCvCollectorRun(data.run || null);
      } catch {
        if (!cancelled) setCvCollectorRun(null);
      }
    }
    loadCvCollectorRun();
    return () => {
      cancelled = true;
    };
  }, [detail?.id, role]);

  useEffect(() => {
    setActionError("");
    setActionNotice("");
    setOfferDraft(null);
    setClientSubmitDraft(null);
    setScheduleDraft(null);
  }, [detail?.id]);

  useEffect(() => {
    let cancelled = false;
    async function loadServiceClients() {
      if (!detail?.id) return;
      try {
        const payload = await api("/api/recruitment-services/clients");
        if (!cancelled) setServiceClients(payload.clients || []);
      } catch {
        if (!cancelled) setServiceClients([]);
      }
    }
    loadServiceClients();
    return () => {
      cancelled = true;
    };
  }, [detail?.id]);

  async function rankCandidates() {
    if (!detail?.id) return;
    setActionError("");
    setActionNotice("");
    setRankingError("");
    setRankingNotice("");
    if (!detail.applications?.length) {
      setRankingError("Add candidate profiles to this requisition first, then run Rank.");
      return;
    }
    setRanking(true);
    try {
      const payload = await api(`/api/requisitions/${detail.id}/cv-collector-agent/run`, {
        method: "POST",
        headers: { "Idempotency-Key": `cv-collector-${detail.id}-${Date.now()}` },
        body: JSON.stringify({})
      });
      const ranked = payload.ranking || {};
      const sortedResults = (ranked.results || []).slice().sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
      setRecommendations({ ...ranked, results: sortedResults });
      setCvCollectorRun(payload.run || null);
      setRankingNotice(`Collected and reviewed ${sortedResults.length} attached profile${sortedResults.length === 1 ? "" : "s"} against the requisition JD. The agent separated the CVs into recruiter-review buckets without moving or rejecting anyone.`);
      await refreshDetail?.();
    } catch (error) {
      setRankingError(error.message || "The CV collector agent could not run. Check that CVs are attached and try again.");
    } finally {
      setRanking(false);
    }
  }

  async function decideCollectorCandidate(candidate, decision) {
    if (!candidate?.application_id || !detail?.id) return;
    const accepted = decision === "accept";
    const reason = accepted
      ? "Accepted for recruiter screening after reviewing the CV/JD evidence."
      : window.prompt(`Why should ${candidate.candidate_name} not proceed for this requisition?`, "CV evidence does not sufficiently match the requisition JD.");
    if (!accepted && reason === null) return;
    if (!accepted && String(reason || "").trim().length < 3) {
      setRankingError("Enter a brief rejection reason so the decision is auditable.");
      return;
    }
    if (accepted && !window.confirm(`Accept ${candidate.candidate_name} into recruiter screening?`)) return;

    setRankingError("");
    setRankingNotice("");
    setCollectorDecisionBusy(`${decision}-${candidate.application_id}`);
    try {
      const payload = await api(`/api/requisitions/${detail.id}/cv-collector-agent/applications/${candidate.application_id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, reason })
      });
      setCvCollectorRun(payload.run || null);
      setRankingNotice(`${candidate.candidate_name} was ${payload.decision.toLowerCase()}. Source: ${candidate.source}. ${accepted ? "The application moved to Screening." : "The application was closed for this requisition and the candidate remains reusable in the talent pool."}`);
      refreshDetail(payload.requisition);
    } catch (error) {
      setRankingError(error.message || "The recruiter decision could not be saved.");
    } finally {
      setCollectorDecisionBusy("");
    }
  }

  async function advance(app, transition) {
    if (!transition) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`advance-${app.id}`);
    try {
      if (transition.target_stage === "Interview") {
        await schedule(app);
        return;
      }
      if (transition.target_stage === "Offer") {
        await createOffer(app);
        return;
      }
      const updated = await api(`/api/applications/${app.id}/stage`, {
        method: "POST",
        body: JSON.stringify({
          stage: transition.target_stage,
          status: transition.status || "Active",
          confirmed: transition.confirmation_required ? true : undefined,
          reason: transition.reason_required ? `Moved from requisition workspace to ${transition.target_stage}.` : undefined,
          notes: `Advanced from workspace to ${transition.target_stage}.`
        })
      });
      setActionNotice(`${app.candidate.full_name} moved to ${transition.target_stage}.`);
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "This application could not be moved from the requisition workspace.");
    } finally {
      setActionBusy("");
    }
  }

  async function routeStage(app, stage) {
    if (!stage || stage === app.stage) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`route-${app.id}`);
    try {
      const updated = await api(`/api/applications/${app.id}/manual-route`, {
        method: "POST",
        body: JSON.stringify({
          stage,
          reason: `Routed from requisition workspace to ${stage}.`,
          notes: `${app.candidate.full_name} moved to ${stage} from requisition candidate controls.`
        })
      });
      setActionNotice(`${app.candidate.full_name} moved to ${stage}.`);
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Candidate could not be moved to the selected workflow.");
    } finally {
      setActionBusy("");
    }
  }

  function openClientSubmit(app) {
    setActionError("");
    setActionNotice("");
    setOfferDraft(null);
    setClientSubmitDraft({
      application_id: app.id,
      candidate_name: app.candidate.full_name,
      client_id: "",
      recruiter_comments: `${app.candidate.full_name} submitted from ${detail.req_code} for client shortlist review.`
    });
  }

  function salesHandoffPayload(apps = []) {
    const selected = apps
      .filter((item) => item?.id && item?.candidate?.id)
      .map((item) => ({
        application_id: Number(item.id),
        candidate_id: Number(item.candidate.id),
        candidate_email: item.candidate.email || item.candidate.email_normalized || ""
      }));
    return {
      application_ids: selected.map((item) => item.application_id),
      candidate_ids: selected.map((item) => item.candidate_id),
      candidate_emails: selected.map((item) => item.candidate_email).filter(Boolean)
    };
  }

  function salesHandoffNotice(result, fallbackReason) {
    const submission = result?.submission;
    if (submission?.submission_code) {
      return isRecruiter
        ? `${submission.submission_code} moved to the Sales handoff queue for review.`
        : `${submission.submission_code} moved to Client Submissions as Sales Approved.`;
    }
    return isRecruiter
      ? `${detail.req_code} ${fallbackReason.toLowerCase()} Moved to: Sales handoff queue.`
      : `${detail.req_code} ${fallbackReason.toLowerCase()} Moved to: Client Submissions.`;
  }

  function recruiterWorkflowNotice(action, reason) {
    const destinationByAction = {
      accept: "Recruiter Accepted",
      "start-recruitment": "Recruitment Started",
      "raise-query": "Sales notification and Client Requirements / Clarification Required queue",
      "mark-joined": "Joined",
      "replacement-required": "Replacement Required"
    };
    const destination = destinationByAction[action];
    return destination
      ? `${detail.req_code} ${reason.toLowerCase()} Moved to: ${destination}.`
      : `${detail.req_code} ${reason.toLowerCase()}`;
  }

  async function runRecruiterAssignmentWorkflow(action, reason, notes = "", workflowPayload = {}) {
    const assignmentId = detail?.service_assignment?.id || detail?.service_assignment_id;
    if (!assignmentId) {
      setActionError("This requisition is not linked to an active recruiter assignment yet. Sales or DM must assign it first.");
      return null;
    }
    if (action === "submit-to-sales" && !workflowPayload.application_ids?.length && !workflowPayload.candidate_ids?.length && !workflowPayload.candidate_emails?.length) {
      setActionError("Add or select at least one candidate profile on this requisition before submitting profiles to Sales.");
      return null;
    }
    setActionError("");
    setActionNotice("");
    setActionBusy(`assignment-${action}`);
    try {
      const result = await runRecruitmentServicesAssignmentAction(assignmentId, action, {
        reason,
        notes,
        application_ids: workflowPayload.application_ids || [],
        candidate_ids: workflowPayload.candidate_ids || [],
        metadata: {
          source: "requisition_workspace",
          requisition_id: detail.id,
          requisition_code: detail.req_code,
          ...(workflowPayload || {})
        }
      });
      const updated = await api(`/api/requisitions/${detail.id}`);
      refreshDetail(updated);
      setActionNotice(action === "submit-to-sales" ? salesHandoffNotice(result, reason) : recruiterWorkflowNotice(action, reason));
      return updated;
    } catch (error) {
      setActionError(error.message || "Recruiter workflow action could not be completed.");
      return null;
    } finally {
      setActionBusy("");
    }
  }

  async function submitProfileToSales(app) {
    setActionBusy(`sales-submit-${app.id}`);
    try {
      await runRecruiterAssignmentWorkflow(
        "submit-to-sales",
        "Profiles submitted to Sales for client review.",
        `${app.candidate.full_name} was reviewed and submitted from ${detail.req_code} to Sales with recruiter screening context.`,
        salesHandoffPayload([app])
      );
    } finally {
      setActionBusy("");
    }
  }

  async function sendToClient(event) {
    event.preventDefault();
    if (!clientSubmitDraft) return;
    if (!clientSubmitDraft.client_id) {
      setActionError("Choose the client that should receive this candidate packet.");
      return;
    }
    setActionError("");
    setActionNotice("");
    setActionBusy(`client-${clientSubmitDraft.application_id}`);
    try {
      const updated = await api(`/api/requisitions/${detail.id}/applications/${clientSubmitDraft.application_id}/send-to-client`, {
        method: "POST",
        headers: { "Idempotency-Key": `send-client-${detail.id}-${clientSubmitDraft.application_id}-${Date.now()}` },
        body: JSON.stringify({
          client_id: clientSubmitDraft.client_id ? Number(clientSubmitDraft.client_id) : undefined,
          recruiter_comments: clientSubmitDraft.recruiter_comments
        })
      });
      const clientName = updated.client_submission?.client_name || "the client portal";
      setActionNotice(`${clientSubmitDraft.candidate_name} was sent to ${clientName}. It is now visible in Client Submissions and the client portal review queue.`);
      window.alert(`${clientSubmitDraft.candidate_name} has been sent to ${clientName}.`);
      setClientSubmitDraft(null);
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Candidate could not be sent to the client review queue.");
    } finally {
      setActionBusy("");
    }
  }

  async function removeCandidate(app) {
    if (!window.confirm(`Remove ${app.candidate.full_name} from ${detail.req_code}? The candidate profile will remain in the talent pool.`)) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`remove-${app.id}`);
    try {
      const updated = await api(`/api/requisitions/${detail.id}/applications/${app.id}`, { method: "DELETE" });
      const nextDetail = {
        ...updated,
        applications: (updated.applications || []).filter((application) => application.id !== app.id)
      };
      setCvCollectorRun(null);
      setRecommendations(null);
      setActionNotice(`${app.candidate.full_name} was removed from ${detail.req_code}.`);
      refreshDetail(nextDetail);
    } catch (error) {
      setActionError(error.message || "Candidate could not be removed from this requisition.");
    } finally {
      setActionBusy("");
    }
  }

  async function attachCandidate(candidate) {
    if (!detail?.id || !candidate?.id) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`attach-${candidate.id}`);
    try {
      const updated = await api(`/api/requisitions/${detail.id}/applications`, {
        method: "POST",
        headers: { "Idempotency-Key": `attach-candidate-${detail.id}-${candidate.id}` },
        body: JSON.stringify({
          candidate_id: candidate.id,
          stage: "Applied",
          source: candidate.source || "Talent Pool"
        })
      });
      setRecommendations(null);
      setCvCollectorRun(null);
      setActionNotice(`${candidate.full_name} was added to ${detail.req_code}. You can now rank or move the profile through pipeline stages.`);
      refreshDetail(updated);
      return true;
    } catch (error) {
      setActionError(error.message || "Candidate profile could not be added to this requisition.");
    } finally {
      setActionBusy("");
    }
  }

  async function createCandidateAndAttach(payload) {
    if (!detail?.id) return;
    setActionError("");
    setActionNotice("");
    setActionBusy("create-candidate");
    try {
      const created = await api("/api/candidates", {
        method: "POST",
        headers: { "Idempotency-Key": `candidate-create-${detail.id}-${Date.now()}` },
        body: JSON.stringify(payload)
      });
      const candidate = created.candidate;
      const updated = await api(`/api/requisitions/${detail.id}/applications`, {
        method: "POST",
        headers: { "Idempotency-Key": `attach-new-candidate-${detail.id}-${candidate.id}` },
        body: JSON.stringify({
          candidate_id: candidate.id,
          stage: "Applied",
          source: payload.source || "Recruiter upload"
        })
      });
      setRecommendations(null);
      setCvCollectorRun(null);
      setActionNotice(`${candidate.full_name} was created and added to ${detail.req_code}. The profile is now tied to this requisition and ready for ranking or workflow movement.`);
      refreshDetail(updated);
      return true;
    } catch (error) {
      setActionError(error.message || "Candidate profile could not be created and attached to this requisition.");
    } finally {
      setActionBusy("");
    }
  }

  function schedule(app, relatedInterview = null) {
    setActionError("");
    setActionNotice("");
    setOfferDraft(null);
    setClientSubmitDraft(null);
    setScheduleDraft({
      interview_id: relatedInterview?.id || null,
      application_id: app.id,
      candidate_name: app.candidate.full_name,
      type: relatedInterview?.type || "Structured panel",
      scheduled_start: relatedInterview?.scheduled_start ? toDateTimeLocalValue(relatedInterview.scheduled_start) : defaultInterviewStart(),
      duration_minutes: relatedInterview?.duration_minutes || 60,
      mode: relatedInterview?.mode || "Teams",
      timezone: relatedInterview?.timezone || detail?.timezone || "Asia/Dubai"
    });
  }

  async function submitScheduleDraft(event) {
    event.preventDefault();
    if (!scheduleDraft) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`schedule-${scheduleDraft.application_id}`);
    try {
      const start = new Date(scheduleDraft.scheduled_start);
      if (Number.isNaN(start.getTime())) {
        setActionError("Choose a valid interview date and time.");
        return;
      }
      const updated = await api(scheduleDraft.interview_id ? `/api/interviews/${scheduleDraft.interview_id}/schedule` : `/api/interviews`, {
        method: scheduleDraft.interview_id ? "PATCH" : "POST",
        body: JSON.stringify({
          application_id: scheduleDraft.application_id,
          type: scheduleDraft.type,
          scheduled_start: start.toISOString(),
          duration_minutes: Number(scheduleDraft.duration_minutes || 60),
          mode: scheduleDraft.mode,
          timezone: scheduleDraft.timezone || detail?.timezone || "Asia/Dubai",
          panelist_user_ids: []
        })
      });
      setActionNotice(`${scheduleDraft.candidate_name} ${scheduleDraft.interview_id ? "was rescheduled in" : "moved to"} L1 Scheduled Interviews.`);
      setScheduleDraft(null);
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Interview scheduling could not be completed from the requisition workspace.");
    } finally {
      setActionBusy("");
    }
  }

  async function createOffer(app) {
    const existingOffer = detail.offers.find((offer) => Number(offer.application_id) === Number(app.id) && offer.status !== "Rejected");
    if (existingOffer) {
      onNavigate?.(`/app/offers/${existingOffer.id}`);
      return;
    }
    setActionError("");
    setActionNotice("");
    setOfferDraft({
      application_id: app.id,
      candidate_name: app.candidate.full_name,
      grade: detail.grade || "",
      base_amount: detail.budget_max || 0,
      currency: detail.currency || "AED",
      variable_pay: Math.round((detail.budget_max || 0) * 0.15),
      housing: Math.round((detail.budget_max || 0) * 0.15),
      transport: 2500,
      medical: "Family",
      leave_days: 25
    });
  }

  async function submitOfferDraft(event) {
    event.preventDefault();
    if (!offerDraft) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`offer-${offerDraft.application_id}`);
    try {
      const updated = await api(`/api/offers`, {
        method: "POST",
        body: JSON.stringify({
          application_id: offerDraft.application_id,
          grade: offerDraft.grade,
          base_amount: Number(offerDraft.base_amount || 0),
          currency: offerDraft.currency,
          variable_pay: Number(offerDraft.variable_pay || 0),
          allowances: { housing: Number(offerDraft.housing || 0), transport: Number(offerDraft.transport || 0) },
          benefits: { medical: offerDraft.medical || "Family", leave_days: Number(offerDraft.leave_days || 25) }
        })
      });
      setActionNotice(`${offerDraft.candidate_name} moved to Offer and an offer approval workflow was created.`);
      setOfferDraft(null);
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Offer creation could not be completed from the requisition workspace.");
    } finally {
      setActionBusy("");
    }
  }

  async function approveOffer(offer) {
    const pendingApprovals = offer.approvals.filter((approval) => approval.status === "Pending");
    if (!pendingApprovals.length) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`offer-approval-${offer.id}`);
    try {
      let updated = null;
      for (const pending of pendingApprovals) {
        updated = await api(`/api/offers/${offer.id}/approve`, {
          method: "POST",
          body: JSON.stringify({ approval_id: pending.id, decision: "Approved", comments: "Approved from requisition workspace." })
        });
      }
      if (updated) refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Offer approval could not be completed from the requisition workspace.");
    } finally {
      setActionBusy("");
    }
  }

  async function decideRequisitionApproval(decision) {
    if (!detail?.id) return;
    setActionError("");
    setActionNotice("");
    setApprovalBusy(decision);
    try {
      const updated = await api(`/api/requisitions/${detail.id}/approve`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          comments: decision === "Approved"
            ? "Approved from the requisition workspace."
            : "Sent back from the requisition workspace for changes."
        })
      });
      const pendingCount = updated.approvals?.filter((approval) => approval.status === "Pending").length || 0;
      if (decision === "Approved") {
        setActionNotice(
          pendingCount
            ? `${detail.req_code} moved to the next approval owner. ${pendingCount} approval step${pendingCount === 1 ? "" : "s"} remaining.`
            : `${detail.req_code} is fully approved and now open.`
        );
      } else {
        setActionNotice(`${detail.req_code} was sent back for changes.`);
      }
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Approval could not be completed for this requisition.");
    } finally {
      setApprovalBusy("");
    }
  }

  async function sendToClientServices() {
    if (!detail?.id) return;
    setActionError("");
    setActionNotice("");
    setActionBusy("client-services-bridge");
    try {
      const result = await api(`/api/requisitions/${detail.id}/service-requirement`, {
        method: "POST",
        headers: { "Idempotency-Key": `requisition-service-${detail.id}` },
        body: JSON.stringify({})
      });
      setActionNotice(result.message || `${detail.req_code} is linked to Client Requirements.`);
      if (result.route) onNavigate?.(result.route);
    } catch (error) {
      setActionError(error.message || "Could not create the client services requirement from this requisition.");
    } finally {
      setActionBusy("");
    }
  }

  async function moveRoleHandoff() {
    if (isRecruiter) {
      return runRecruiterAssignmentWorkflow(
        "submit-to-sales",
        "Moved to Sales handoff.",
        "Recruiter completed the candidate review and moved the requisition packet to Sales handoff.",
        salesHandoffPayload(detail.applications || [])
      );
    }
    if (displayRoleLabel(role) === "Sales - Business Development Manager") {
      return runRecruiterAssignmentWorkflow(
        "submit-to-sales",
        "Moved to Client Submissions.",
        "Sales approved the recruiter handoff and moved the candidate packet to Client Submissions.",
        {
          ...salesHandoffPayload(detail.applications || []),
          handoff_actor_role: "Sales - Business Development Manager",
          target_status: "Sales Approved"
        }
      );
    }
    return sendToClientServices();
  }

  async function toggleTask(task) {
    const updated = await api(`/api/preboarding/${task.id}/toggle`, { method: "POST" });
    refreshDetail(updated);
  }

  if (loading || !detail) {
    return (
      <aside className="detail-panel loading">
        <Loader2 className="spin" size={22} />
        <span>Loading requisition workspace</span>
      </aside>
    );
  }

  const assignmentStatus = detail.service_assignment?.status || "";
  const canAcceptAssignment = !assignmentStatus || ["Active", "Assigned"].includes(assignmentStatus);
  const canStartRecruitment = ["Accepted", "Replacement Required"].includes(assignmentStatus);
  const canRaiseSalesQuery = ["Accepted", "Recruitment Started"].includes(assignmentStatus);
  const canSubmitProfilesToSales = assignmentStatus === "Recruitment Started";
  const canCloseOutcome = ["Submitted to Sales", "Sales Review", "Client Review", "Offer", "Placement"].includes(assignmentStatus);
  const workflowHasVisibleActions = canAcceptAssignment || canStartRecruitment || canRaiseSalesQuery || canSubmitProfilesToSales || canCloseOutcome;
  const rankedRecommendations = (recommendations?.results || [])
    .slice()
    .sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
  const canRunRank = Boolean(detail.applications?.length) && !ranking;

  return (
    <aside className="detail-panel">
      {actionError ? <div className="form-error-summary">{actionError}</div> : null}
      {actionNotice ? <div className="success-banner module-feedback">{actionNotice}</div> : null}
      <div className="detail-title">
        <div>
          <span>{detail.req_code}</span>
          <h2>{detail.title}</h2>
          {detail.jd_summary !== detail.client_requirement?.jd_summary && <p>{detail.jd_summary}</p>}
        </div>
        <StatusPill value={detail.status} />
      </div>

      {detail.status === "Open" && !isRecruiter && (
        <div className="rq-open-next">
          <div><strong>Open for recruitment</strong><span>Review existing candidates or add profiles to this requisition.</span></div>
          <button className="small-action" data-action-tone="navigate" type="button" onClick={() => document.getElementById("requisition-candidates")?.focus()}>
            View candidates <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="detail-grid">
        <div><span>Budget</span><strong>{formatMoney(detail.budget_min, detail.currency)}-{formatMoney(detail.budget_max, detail.currency)}</strong></div>
        <div><span>Target start</span><strong>{formatDate(detail.target_start_date)}</strong></div>
        <div><span>Work mode</span><strong>{detail.work_mode}</strong></div>
        <div><span>Openings</span><strong>{detail.openings - detail.filled_openings}/{detail.openings}</strong></div>
      </div>

      {detail.client_requirement && <RequirementPacket packet={detail.client_requirement} />}

      {!isRecruiter && <section className="mini-section rq-detail-approval">
        <div className="mini-heading">
          <h3>Approval route</h3>
          <StatusPill value={detail.sla_health} />
        </div>
        <ApprovalRoute approvals={detail.approvals} />
        {detail.approvals?.some((approval) => approval.status === "Pending") && (
          <div className="approval-action-bar">
            <button data-action-tone="approve" className="small-action approve-action" type="button" onClick={() => decideRequisitionApproval("Approved")} disabled={Boolean(approvalBusy)}>
              {approvalBusy === "Approved" ? <Loader2 className="spin" size={14} /> : <Check size={14} />}
              Approve current step
            </button>
            <button data-action-tone="return" className="small-action ghost-action" type="button" onClick={() => decideRequisitionApproval("Rejected")} disabled={Boolean(approvalBusy)}>
              {approvalBusy === "Rejected" ? <Loader2 className="spin" size={14} /> : <XCircle size={14} />}
              Send back
            </button>
          </div>
        )}
      </section>}


      {isRecruiter && (
        <section className="mini-section recruiter-requisition-workflow">
          <div className="mini-heading">
            <h3>Recruiter requisition workflow</h3>
            <StatusPill value={detail.service_assignment?.status || "Assignment required"} />
          </div>
          <p className="muted-copy">Follow the recruiter flow: accept assignment, review the requirement, start sourcing, raise Sales clarification when needed, submit reviewed profiles to Sales, then update joining or replacement outcome.</p>
          <div className="recruiter-workflow-grid">
            {canAcceptAssignment && (
              <button data-action-tone="approve" className="small-action" type="button" disabled={Boolean(actionBusy)} onClick={() => runRecruiterAssignmentWorkflow("accept", "Assignment accepted.", "Recruiter accepted the assigned requisition and will review the requirement.")}>
                {actionBusy === "assignment-accept" ? <Loader2 className="spin" size={14} /> : <Check size={14} />}
                Accept assignment
              </button>
            )}
            {canStartRecruitment && (
              <button className="small-action" type="button" disabled={Boolean(actionBusy)} onClick={() => runRecruiterAssignmentWorkflow("start-recruitment", "Recruitment started.", "Recruiter started sourcing, AI matching, screening, and candidate engagement.")}>
                {actionBusy === "assignment-start-recruitment" ? <Loader2 className="spin" size={14} /> : <Sparkles size={14} />}
                Recruitment started
              </button>
            )}
            {canRaiseSalesQuery && (
              <button data-action-tone="return" className="small-action ghost-action" type="button" disabled={Boolean(actionBusy)} onClick={() => runRecruiterAssignmentWorkflow("raise-query", "Clarification query raised to Sales.", "Clarify JD, mandatory skills, budget, notice period, client preferences, or interview process.")}>
                {actionBusy === "assignment-raise-query" ? <Loader2 className="spin" size={14} /> : <Send size={14} />}
                Raise query to Sales
              </button>
            )}
            {canSubmitProfilesToSales && (
              <button className="small-action ghost-action" type="button" disabled={Boolean(actionBusy)} onClick={() => runRecruiterAssignmentWorkflow("submit-to-sales", "Profiles submitted to Sales.", "Recruiter completed screening and routed profiles to Sales for client relationship handling.", salesHandoffPayload(detail.applications || []))}>
                {actionBusy === "assignment-submit-to-sales" ? <Loader2 className="spin" size={14} /> : <Send size={14} />}
                Move to Sales handoff
              </button>
            )}
            {canCloseOutcome && (
              <>
                <button data-action-tone="approve" className="small-action ghost-action" type="button" disabled={Boolean(actionBusy)} onClick={() => runRecruiterAssignmentWorkflow("mark-joined", "Joining confirmed.", "Recruiter confirmed candidate joining and notified Sales for finance handoff.")}>
                  {actionBusy === "assignment-mark-joined" ? <Loader2 className="spin" size={14} /> : <Check size={14} />}
                  Confirm joined
                </button>
                <button className="small-action ghost-action" type="button" disabled={Boolean(actionBusy)} onClick={() => runRecruiterAssignmentWorkflow("replacement-required", "Replacement required.", "Recruiter marked replacement required after not-joined or retention risk confirmation.")}>
                  {actionBusy === "assignment-replacement-required" ? <Loader2 className="spin" size={14} /> : <XCircle size={14} />}
                  Replacement required
                </button>
              </>
            )}
            {!workflowHasVisibleActions && (
              <p className="muted-copy recruiter-workflow-empty">No recruiter action is currently due for this status.</p>
            )}
          </div>
        </section>
      )}

      {offerDraft && (
        <form className="offer-draft-panel" onSubmit={submitOfferDraft}>
          <div className="candidate-attach-header">
            <div>
              <strong>Create offer</strong>
              <span>{offerDraft.candidate_name} - review compensation before routing approvals.</span>
            </div>
            <StatusPill value="Draft" />
          </div>
          <div className="offer-draft-grid">
            <label>
              Grade
              <input value={offerDraft.grade} onChange={(event) => setOfferDraft((current) => ({ ...current, grade: event.target.value }))} />
            </label>
            <label>
              Currency
              <input value={offerDraft.currency} maxLength={3} onChange={(event) => setOfferDraft((current) => ({ ...current, currency: event.target.value.toUpperCase() }))} />
            </label>
            <label>
              Base amount
              <input type="number" min="0" value={offerDraft.base_amount} onChange={(event) => setOfferDraft((current) => ({ ...current, base_amount: event.target.value }))} />
            </label>
            <label>
              Variable pay
              <input type="number" min="0" value={offerDraft.variable_pay} onChange={(event) => setOfferDraft((current) => ({ ...current, variable_pay: event.target.value }))} />
            </label>
            <label>
              Housing allowance
              <input type="number" min="0" value={offerDraft.housing} onChange={(event) => setOfferDraft((current) => ({ ...current, housing: event.target.value }))} />
            </label>
            <label>
              Transport allowance
              <input type="number" min="0" value={offerDraft.transport} onChange={(event) => setOfferDraft((current) => ({ ...current, transport: event.target.value }))} />
            </label>
            <label>
              Medical
              <input value={offerDraft.medical} onChange={(event) => setOfferDraft((current) => ({ ...current, medical: event.target.value }))} />
            </label>
            <label>
              Leave days
              <input type="number" min="0" value={offerDraft.leave_days} onChange={(event) => setOfferDraft((current) => ({ ...current, leave_days: event.target.value }))} />
            </label>
          </div>
          <div className="offer-draft-actions">
            <button className="small-action primary" type="submit" disabled={Boolean(actionBusy)}>
              {actionBusy === `offer-${offerDraft.application_id}` ? <Loader2 className="spin" size={14} /> : <FileSignature size={14} />}
              Create offer
            </button>
            <button className="small-action ghost-action" type="button" onClick={() => setOfferDraft(null)} disabled={Boolean(actionBusy)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {clientSubmitDraft && (
        <form className="offer-draft-panel client-submit-panel" onSubmit={sendToClient}>
          <div className="candidate-attach-header">
            <div>
              <strong>Choose client for submission</strong>
              <span>{clientSubmitDraft.candidate_name} will be packaged into a client review packet tied to {detail.req_code}.</span>
            </div>
            <StatusPill value="Client review" />
          </div>
          <div className="offer-draft-grid">
            <label>
              Send to client *
              <select
                className="candidate-stage-select"
                required
                value={clientSubmitDraft.client_id}
                onChange={(event) => setClientSubmitDraft((current) => ({ ...current, client_id: event.target.value }))}
              >
                <option value="">{serviceClients.length ? "Select client workspace" : "No client accounts available"}</option>
                {serviceClients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name} - {client.client_type || "Client"}{client.primary_contact?.email ? ` - ${client.primary_contact.email}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Destination
              <input value="Client portal review queue" readOnly />
            </label>
          </div>
          {clientSubmitDraft.client_id && (() => {
            const selectedClient = serviceClients.find((client) => String(client.id) === String(clientSubmitDraft.client_id));
            return selectedClient ? (
              <div className="client-submit-target">
                <span>Selected client</span>
                <strong>{selectedClient.name}</strong>
                <em>{selectedClient.client_type || "Client"}{selectedClient.primary_contact?.name ? ` - ${selectedClient.primary_contact.name}` : ""}</em>
                <small>{selectedClient.primary_contact?.email || "No contact email saved"}</small>
              </div>
            ) : null;
          })()}
          <label className="offer-draft-note">
            Note to client/recruiter
            <textarea
              value={clientSubmitDraft.recruiter_comments}
              onChange={(event) => setClientSubmitDraft((current) => ({ ...current, recruiter_comments: event.target.value }))}
              rows={4}
            />
          </label>
          <div className="offer-draft-actions">
            <button className="small-action primary" type="submit" disabled={Boolean(actionBusy) || !clientSubmitDraft.client_id}>
              {actionBusy === `client-${clientSubmitDraft.application_id}` ? <Loader2 className="spin" size={14} /> : <Send size={14} />}
              Send to selected client
            </button>
            <button className="small-action ghost-action" type="button" onClick={() => setClientSubmitDraft(null)} disabled={Boolean(actionBusy)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="segment-actions requisition-detail-actions">
        {!isRecruiter && (
          <>
            <button className="small-action ghost-action" type="button" onClick={() => onEdit?.(detail)}>
              <Pencil size={14} />
              Edit requisition
            </button>
            <button className="small-action" type="button" onClick={() => onRepost?.(detail)} disabled={Boolean(approvalBusy)}>
              <Send size={14} />
              Repost for approval
            </button>
          </>
        )}
        <button className="small-action" type="button" onClick={moveRoleHandoff} disabled={Boolean(actionBusy)}>
          {String(actionBusy).startsWith("assignment-submit-to-sales") || actionBusy === "client-services-bridge" ? <Loader2 className="spin" size={14} /> : <BriefcaseBusiness size={14} />}
          {isRecruiter
            ? "Move to Sales handoff"
            : displayRoleLabel(role) === "Sales - Business Development Manager"
              ? "Move to Client Submissions"
              : "Send to client services"}
        </button>
      </div>

      <section className="mini-section cv-collector-agent">
        <div className="mini-heading">
          <div>
            <h3>Job CV Collector Agent</h3>
            <p className="mini-heading-copy">Collects attached CVs, reviews their evidence against the requisition JD, and separates them into advisory recruiter-review buckets.</p>
          </div>
          <button className="small-action rank-action" type="button" onClick={rankCandidates} disabled={!canRunRank} title={!detail.applications?.length ? "Attach candidate CVs before running the agent" : "Collect, review, and separate attached CVs against the JD"}>
            {ranking ? <Loader2 className="spin" size={14} /> : <Sparkles size={14} />}
            {ranking ? "Reviewing CVs..." : "Run CV collector"}
          </button>
        </div>
        {rankingError ? <div className="recommendation-feedback warning">{rankingError}</div> : null}
        {rankingNotice ? <div className="recommendation-feedback success">{rankingNotice}</div> : null}
        {cvCollectorRun?.result?.summary ? (
          <>
            <div className="cv-collector-summary" aria-label="Latest CV collector agent result">
              <div><span>CVs collected</span><strong>{cvCollectorRun.result.summary.cvs_collected}</strong></div>
              <div><span>Strong match</span><strong>{cvCollectorRun.result.summary.strong_matches}</strong></div>
              <div><span>Recruiter review</span><strong>{cvCollectorRun.result.summary.recruiter_review}</strong></div>
              <div><span>Limited match</span><strong>{cvCollectorRun.result.summary.limited_matches}</strong></div>
              <div><span>Needs CV</span><strong>{cvCollectorRun.result.summary.missing_cv}</strong></div>
            </div>
            <div className="cv-collector-sources">
              <strong>{cvCollectorRun.result.intake?.automatic ? "Automatic intake" : "Collected sources"}</strong>
              {(cvCollectorRun.result.source_breakdown || []).map((source) => (
                <span key={source.source}>{source.source} · {source.applications}</span>
              ))}
              {cvCollectorRun.result.intake?.linkedin ? (
                <small>LinkedIn inbound: {String(cvCollectorRun.result.intake.linkedin.inbound_application_intake).replaceAll("_", " ")}. Publishing: {cvCollectorRun.result.intake.linkedin.publishing?.label || "configuration required"}.</small>
              ) : null}
            </div>
          </>
        ) : null}
        {cvCollectorRun?.result?.buckets ? (
          <div className="cv-collector-buckets">
            {[
              ["Strong Match", cvCollectorRun.result.buckets.strong_match || []],
              ["Recruiter Review", cvCollectorRun.result.buckets.recruiter_review || []],
              ["Limited Match", cvCollectorRun.result.buckets.limited_match || []],
              ["Needs CV", cvCollectorRun.result.buckets.needs_cv || []]
            ].map(([label, candidates]) => (
              <article className="cv-collector-bucket" key={label}>
                <header><strong>{label}</strong><span>{candidates.length}</span></header>
                {candidates.length ? candidates.map((candidate) => (
                  <div className="cv-collector-candidate" key={candidate.application_id}>
                    <button className="cv-collector-open" type="button" onClick={() => onNavigate?.(`/app/pipeline/applications/${candidate.application_id}`)}>
                      <span><strong>{candidate.candidate_name}</strong><small>Source: {candidate.source}</small><small>{candidate.recruiter_next_step}</small></span>
                      <em>{candidate.score}</em>
                    </button>
                    <div className="cv-collector-decisions" aria-label={`Decision for ${candidate.candidate_name}`}>
                      {candidate.human_decision ? (
                        <StatusPill value={candidate.human_decision} />
                      ) : (
                        <>
                          <button type="button" className="accept" disabled={Boolean(collectorDecisionBusy)} onClick={() => decideCollectorCandidate(candidate, "accept")}>
                            {collectorDecisionBusy === `accept-${candidate.application_id}` ? <Loader2 className="spin" size={13} /> : <Check size={13} />}
                            Accept
                          </button>
                          <button data-action-tone="reject" type="button" className="reject" disabled={Boolean(collectorDecisionBusy)} onClick={() => decideCollectorCandidate(candidate, "reject")}>
                            {collectorDecisionBusy === `reject-${candidate.application_id}` ? <Loader2 className="spin" size={13} /> : <XCircle size={13} />}
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )) : <p>No CVs in this bucket.</p>}
              </article>
            ))}
          </div>
        ) : null}
        {!rankedRecommendations.length && !cvCollectorRun && <p className="muted-copy">Attach candidate CVs, then run the agent to generate JD-based, explainable, recruiter-overridable separation.</p>}
        {rankedRecommendations.slice(0, 5).map((item, index) => (
          <div className="recommendation-row" key={item.application?.id || item.application_id}>
            <div className="candidate-score">{Math.round(item.score)}</div>
            <div>
              <strong>#{index + 1} {item.candidate?.full_name || item.application?.candidate?.full_name}</strong>
              <span>{item.eligibility_status} - {item.explanation?.top_factors?.[0]?.factor?.replaceAll("_", " ")} {item.explanation?.top_factors?.[0]?.value}</span>
            </div>
          </div>
        ))}
      </section>

      <section className="mini-section" id="requisition-candidates" tabIndex={-1}>
        <div className="mini-heading">
          <h3>Top candidates</h3>
          <span>{detail.applications.length} active</span>
        </div>
        <CandidateAttachPanel
          key={detail.id}
          detail={detail}
          onAttach={attachCandidate}
          onNavigate={onNavigate}
          onCreateCandidate={createCandidateAndAttach}
          attaching={String(actionBusy).startsWith("attach-")}
          creating={actionBusy === "create-candidate"}
        />
        <div className="candidate-list">
          {!detail.applications.length && (
            <p className="muted-copy">No candidate profiles are attached yet. Add profiles above, then run Rank to generate recommendations.</p>
          )}
          {detail.applications.map((candidateApp) => (
            <div className="candidate-card-stack" key={candidateApp.id}>
              <CandidateRow
                app={candidateApp}
                onAdvance={advance}
                onRouteStage={routeStage}
                onOpenClientSubmit={openClientSubmit}
                onSubmitToSales={submitProfileToSales}
                onRemove={removeCandidate}
                onSchedule={schedule}
                onOffer={createOffer}
                interviews={detail.interviews}
                offers={detail.offers}
                onNavigate={onNavigate}
                actionBusy={actionBusy}
                role={role}
              />
              {Number(scheduleDraft?.application_id) === Number(candidateApp.id) && (
                <ScheduleDraftPanel
                  scheduleDraft={scheduleDraft}
                  setScheduleDraft={setScheduleDraft}
                  submitScheduleDraft={submitScheduleDraft}
                  actionBusy={actionBusy}
                />
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="mini-section workflow-summary-section">
        <div className="workflow-summary-grid">
          <article className="workflow-summary-card workflow-summary-card-interviews">
            <div className="workflow-summary-head">
              <span className="workflow-summary-icon"><CalendarClock size={16} /></span>
              <div>
                <h3>Interviews</h3>
                <small>Scheduled candidate conversations</small>
              </div>
              <span className="workflow-count">{detail.interviews.length}</span>
            </div>
            <div className="workflow-items">
              {!detail.interviews.length && <p className="workflow-empty">No interviews scheduled yet.</p>}
              {detail.interviews.slice(0, 6).map((interview) => (
                <div className="workflow-item workflow-interview-item" key={interview.id}>
                  <span className="workflow-item-icon"><CalendarClock size={15} /></span>
                  <div>
                    <strong>{interview.candidate_name}</strong>
                    <span>{interview.type} - {formatDate(interview.scheduled_start)}</span>
                  </div>
                </div>
              ))}
            </div>
          </article>

          <article className="workflow-summary-card workflow-summary-card-preboarding">
            <div className="workflow-summary-head">
              <span className="workflow-summary-icon"><ListChecks size={16} /></span>
              <div>
                <h3>Pre-boarding</h3>
                <small>Offer-to-joining readiness</small>
              </div>
              <span className="workflow-count">{detail.preboarding.filter((task) => task.status !== "Completed").length} open</span>
            </div>
            <div className="workflow-items">
              {detail.preboarding.length === 0 && <p className="workflow-empty">Tasks appear after offer acceptance or recruiter setup.</p>}
              {detail.preboarding.slice(0, 5).map((task) => (
                <button className="workflow-item workflow-task" key={task.id} type="button" onClick={() => toggleTask(task)}>
                  <span className="workflow-item-icon"><ListChecks size={15} /></span>
                  <div>
                    <strong>{task.title}</strong>
                    <span>Tap to update completion status</span>
                  </div>
                  <StatusPill value={task.status} />
                </button>
              ))}
            </div>
          </article>
        </div>
      </section>

      <section className="mini-section workflow-summary-section">
        <article className="workflow-summary-card workflow-summary-card-offers workflow-summary-card-wide">
          <div className="workflow-summary-head">
            <span className="workflow-summary-icon"><WalletCards size={16} /></span>
            <div>
              <h3>Offers</h3>
              <small>Compensation and approval readiness</small>
            </div>
            <span className="workflow-count">{detail.offers.length}</span>
          </div>
          <div className="workflow-items">
            {!detail.offers.length && <p className="workflow-empty">No offers have been created for this requisition yet.</p>}
            {detail.offers.slice(0, 6).map((offer) => {
              const pendingOfferApprovals = (offer.approvals || []).some((approval) => approval.status === "Pending");
              return (
                <div className="workflow-item workflow-offer-item" key={offer.id}>
                  <span className="workflow-item-icon"><WalletCards size={15} /></span>
                  <div>
                    <strong>{offer.candidate_name}</strong>
                    <span>{formatMoney(offer.base_amount, offer.currency)} - variance {offer.variance_percent}%</span>
                  </div>
                  <button
                    className="workflow-icon-action"
                    type="button"
                    onClick={() => approveOffer(offer)}
                    disabled={!pendingOfferApprovals || Boolean(actionBusy)}
                    title={pendingOfferApprovals ? "Approve remaining offer steps" : "Offer approvals are complete"}
                  >
                    {actionBusy === `offer-approval-${offer.id}` ? <Loader2 className="spin" size={14} /> : <Check size={14} />}
                  </button>
                </div>
              );
            })}
          </div>
        </article>
      </section>
    </aside>
  );
}


export default function RequisitionsModule({ bootstrap, detail, detailLoading, selectedId, setSelectedId, search, filter, setFilter, role, onCreate, onEdit, onRepost, refreshDetail, onNavigate, isDetailRoute = false }) {
  const [busyApproval, setBusyApproval] = useState(null);
  const [approvalFeedback, setApprovalFeedback] = useState(null);
  const [queueView, setQueueView] = useState(null);
  const normalizedRole = displayRoleLabel(role);
  const isRecruiter = normalizedRole === "Recruiter";
  const canCreateRequisition = normalizedRole === "Recruiter" || ["Admin", "Divisional Manager", "Sales - Business Development Manager"].includes(normalizedRole);
  const requisitions = bootstrap.requisitions || [];
  const recruiterStats = requisitions.reduce((stats, req) => {
    const assignmentStatus = req.service_assignment?.status || req.service_assignment_status || req.status || "Unassigned";
    const counts = req.stage_counts || {};
    stats.assigned += 1;
    stats.accepted += assignmentStatus === "Recruiter Accepted" ? 1 : 0;
    stats.inRecruitment += ["Recruitment Started", "Active", "Recruiter Assigned"].includes(assignmentStatus) ? 1 : 0;
    stats.sentToSales += assignmentStatus === "Submitted to Sales" ? 1 : 0;
    stats.candidates += Object.values(counts).reduce((sum, value) => sum + Number(value || 0), 0);
    stats.interviewStage += Number(counts.Interview || 0);
    stats.offerStage += Number(counts.Offer || 0);
    return stats;
  }, { assigned: 0, accepted: 0, inRecruitment: 0, sentToSales: 0, candidates: 0, interviewStage: 0, offerStage: 0 });
  const recruiterNextMove = recruiterStats.assigned === 0
    ? "No Sales/DM assignment has reached this recruiter lane yet."
    : recruiterStats.inRecruitment > 0
      ? "Work the active assignments: add CVs, screen fit, schedule interviews, then hand reviewed profiles back to Sales."
      : recruiterStats.accepted > 0
        ? "Accepted requisitions are waiting for recruitment to be started before CV review and shortlist work begins."
        : recruiterStats.sentToSales > 0
          ? "Some packets are already with Sales; watch Client Submissions for feedback or requests for stronger profiles."
          : "Open the oldest assigned requisition, accept ownership, and start recruitment from the detail panel.";

  async function decideQueueApproval(reqId, decision) {
    if (busyApproval) return;
    setApprovalFeedback(null);
    setBusyApproval({ id: reqId, decision });
    try {
      const updated = await api(`/api/requisitions/${reqId}/approve`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          comments: decision === "Approved"
            ? "Approved from requisition approval queue."
            : "Sent back from requisition approval queue for changes."
        })
      });
      setSelectedId(updated.id);
      const opened = decision === "Approved" && updated.status === "Open";
      const message = decision === "Rejected" ? "Sent back for changes."
        : opened ? "Fully approved and open for recruitment. Select View requisition to continue."
          : "Step approved. The requisition moved to the next approval step.";
      await refreshDetail(updated);
      setApprovalFeedback({ message: `${updated.req_code} · ${message}`, openedId: opened ? updated.id : null });
      if (opened) {
        setQueueView("open");
        window.requestAnimationFrame(() => document.getElementById("rq-approval-feedback")?.focus());
      }
    } catch (error) {
      setApprovalFeedback({ error: true, message: error.message || "The approval decision could not be saved." });
    } finally {
      setBusyApproval(null);
    }
  }

  if (isDetailRoute) {
    return (
      <>
        <ModuleHeader
          eyebrow="Requisition workspace"
          title="Requisition Detail"
          description="Review the full requisition packet, approval route, AI recommendations, candidate pipeline, and service handoff actions."
          action={<button className="secondary-button" type="button" onClick={() => {
            if (detail?.status === "Open" && !isRecruiter) {
              setQueueView("open");
              onNavigate?.("/app/requisitions?filter=Open");
            } else onNavigate?.("/app/requisitions");
          }}>{detail?.status === "Open" && !isRecruiter ? "Back to open requisitions" : "Back to workbench"}</button>}
        />
        <div className="requisition-detail-page">
          <DetailPanel detail={detail} loading={detailLoading} role={role} refreshDetail={refreshDetail} onNavigate={onNavigate} onEdit={onEdit} onRepost={onRepost} />
        </div>
      </>
    );
  }

  return (
    <>
      <ModuleHeader
        eyebrow={isRecruiter ? "Recruiter delivery" : "Demand planning"}
        title={isRecruiter ? "My Assigned Requisitions" : "Requisition Management"}
        description={isRecruiter ? "Review assigned requisitions, accept work, start recruitment, source and screen candidates, submit profiles to Sales, and track joining outcomes." : "Create approval-routed hiring requests, monitor open demand, publish jobs, and manage budget/SLA health."}
        action={canCreateRequisition ? <button className="primary-button" type="button" onClick={onCreate}><Plus size={17} /> New requisition</button> : null}
      />
      {requisitions.length === 0 ? (
        <EmptyModule
          icon={BriefcaseBusiness}
          title={isRecruiter ? "No assigned requisitions" : "No requisitions yet"}
          copy={isRecruiter ? "When Sales or DM assigns a demand, it lands here with owner status, pipeline counts, interview and offer movement, and the controls to accept, source, query Sales, and return reviewed profiles." : "Create or receive a hiring demand here. Each row tracks approval state, source, owner, SLA health, and live pipeline counts as candidates move through the workflow."}
          action={canCreateRequisition ? <button className="primary-button inline-action" type="button" onClick={onCreate}><Plus size={16} /> Create requisition</button> : null}
          framed
        />
      ) : (
        <div className="workspace-grid requisition-list-layout">
          <div className="workspace-main">
            {!isRecruiter && (
              <RequisitionApprovalQueue
                requisitions={bootstrap.requisitions}
                selectedId={selectedId}
                setSelectedId={setSelectedId}
                filter={filter}
                setFilter={setFilter}
                onNavigate={onNavigate}
                onApprovalDecision={decideQueueApproval}
                busyApproval={busyApproval}
                feedback={approvalFeedback}
                view={queueView}
                onViewChange={setQueueView}
              />
            )}
            {isRecruiter && (
              <section className="panel recruiter-assigned-requisition-brief operational-brief-panel">
                <div className="panel-heading">
                  <div>
                    <span>Recruiter delivery lane</span>
                    <h2>Live assigned work</h2>
                  </div>
                  <StatusPill value={`${recruiterStats.assigned} assigned`} />
                </div>
                <div className="operational-brief-grid">
                  <div><span>Accepted</span><strong>{recruiterStats.accepted}</strong><small>Ownership confirmed</small></div>
                  <div><span>Recruiting</span><strong>{recruiterStats.inRecruitment}</strong><small>CV sourcing and screening</small></div>
                  <div><span>Candidate pipeline</span><strong>{recruiterStats.candidates}</strong><small>{recruiterStats.interviewStage} interview, {recruiterStats.offerStage} offer</small></div>
                  <div><span>With Sales</span><strong>{recruiterStats.sentToSales}</strong><small>Shortlist packets handed off</small></div>
                </div>
                <p className="muted-copy">{recruiterNextMove}</p>
              </section>
            )}
            <RequisitionWorkbench requisitions={requisitions} selectedId={selectedId} setSelectedId={setSelectedId} search={search} filter={filter} setFilter={setFilter} onNavigate={onNavigate} role={role} />
          </div>
        </div>
      )}
    </>
  );
}

