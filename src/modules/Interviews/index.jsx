import { useEffect, useState } from "react";
import { BrainCircuit, BriefcaseBusiness, CalendarClock, CalendarPlus, Loader2 } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { api } from "../../services/api.js";
import { getInterviewPriorities, overrideInterviewPriority, queueScheduledInterviewToAi, runInterviewPriority, scheduleInterview } from "../../services/staffApi.js";
import { runRecruitmentServicesAssignmentAction } from "../recruitment-services/api/index.js";

import InterviewActionDialog from "./InterviewActionDialog.jsx";
import "./interviews.css";

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function formatDateTime(value, timezone) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return "Not set";
  try {
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone || undefined,
      timeZoneName: "short"
    }).format(new Date(value));
  } catch {
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit"
    }).format(new Date(value));
  }
}

function interviewDuration(interview) {
  const start = new Date(interview?.scheduled_start).getTime();
  const end = new Date(interview?.scheduled_end).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return "Not set";
  const minutes = Math.round((end - start) / 60000);
  return minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} hr` : `${minutes} min`;
}

function feedbackProgress(interview) {
  const panelists = Number(interview?.panelist_count || 0);
  const scorecards = Number(interview?.scorecard_count || 0);
  if (!panelists) return scorecards ? `${scorecards} submitted` : "Panel not assigned";
  return `${scorecards} of ${panelists} submitted`;
}

function nextInterviewAction(interview) {
  const outcome = String(interview?.outcome || "").toLowerCase();
  if (outcome.includes("ai") && !hasAiScorecard(interview)) return "Complete AI interview and generate scorecard";
  if (outcome === "scheduled") return "Confirm attendance, then collect panel feedback";
  if (outcome === "feedback due") return "Chase outstanding scorecards and record decision";
  if (outcome === "passed") return "Move the candidate to the next approved workflow";
  if (outcome === "rejected") return "Confirm disposition and candidate communication";
  if (outcome === "no show") return "Reschedule or close the interview";
  return "Review the record and select the next workflow action";
}

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function factorText(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.evidence || value.label || JSON.stringify(value);
}

function summarizeFactors(priority) {
  const strongest = factorText(priority.strongest_factors?.[0]);
  const risk = factorText(priority.risk_factors?.[0]);
  const missing = factorText(priority.missing_data?.[0]);
  return [strongest, risk, missing].filter(Boolean);
}

function AiReasonBadge({ value, title, lines = [] }) {
  const [position, setPosition] = useState(null);
  const visibleLines = lines.map(factorText).filter(Boolean).slice(0, 4);
  function open(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = 320;
    setPosition({
      top: Math.min(rect.bottom + 10, window.innerHeight - 24),
      left: Math.min(Math.max(16, rect.left), window.innerWidth - width - 16),
      width
    });
  }
  function close() {
    setPosition(null);
  }
  return (
    <span
      className="ai-reason-badge"
      tabIndex={0}
      role="button"
      aria-label={`${title}. ${visibleLines.join(" ")}`}
      onMouseEnter={open}
      onMouseLeave={close}
      onFocus={open}
      onBlur={close}
      onClick={(event) => event.stopPropagation()}
    >
      <StatusPill value={value} />
      {position ? (
        <span className="ai-reason-tooltip" role="tooltip" style={position}>
          <strong>{title}</strong>
          {visibleLines.map((line, index) => <span key={`${index}-${line}`}>{line}</span>)}
        </span>
      ) : null}
    </span>
  );
}

function priorityTooltip(priority) {
  return [
    `${priority.priority_score}/100 priority score from ${priority.formula_version || "local planner model"}.`,
    priority.explanation,
    ...summarizeFactors(priority)
  ];
}

function slaTooltip(priority) {
  return [
    priority.sla_risk === "At Risk"
      ? "SLA is marked at risk because this candidate should be scheduled before the role loses hiring momentum."
      : "SLA is currently within the configured interview planning window.",
    priority.recommended_time_window,
    ...(priority.risk_factors || []).map(factorText)
  ];
}

const interviewOutcomeOptions = [
  { label: "Move to AI interview", outcome: "__ai_interview__" },
  { label: "L1 Scheduled Interviews", outcome: "Scheduled" },
  { label: "Awaiting feedback", outcome: "Feedback due" },
  { label: "Completed - passed", outcome: "Passed" },
  { label: "Completed - rejected", outcome: "Rejected" },
  { label: "No show", outcome: "No Show" }
];

const noShowRecoveryOptions = [
  { label: "Move to L1 Scheduled Interviews", outcome: "Scheduled" },
  { label: "Reject candidate", outcome: "Rejected" }
];

function PriorityMoveControl({ priority, onNavigate, onSchedule, onNeedsScheduling }) {
  const [target, setTarget] = useState("");
  function move() {
    if (target === "schedule") onSchedule(priority);
    if (target === "needs") onNeedsScheduling(priority);
    if (target === "application") onNavigate(`/app/pipeline/applications/${priority.application_id}`);
    setTarget("");
  }
  return (
    <div className="priority-action-stack">
      <button className="small-action ghost-action" type="button" onClick={() => onNavigate(`/app/candidates/${priority.candidate_id}`)}>Open profile</button>
      <div className="priority-move-inline">
        <select value={target} onChange={(event) => setTarget(event.target.value)} aria-label={`Move recommendation for ${priority.candidate_name}`}>
          <option value="">Choose action</option>
          <option value="schedule">Schedule interview</option>
          <option value="needs">Send to needs scheduling</option>
          <option value="application">Open application workflow</option>
        </select>
        <button className="small-action" type="button" onClick={move} disabled={!target}>Move</button>
      </div>
    </div>
  );
}

function InterviewMoveControl({ interview, onOutcome, onQueueAi, compact = false, options = interviewOutcomeOptions }) {
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  if (!interview) return null;
  async function move() {
    if (!target) return;
    setBusy(true);
    try {
      if (target === "__ai_interview__") await onQueueAi(interview);
      else await onOutcome(interview, target);
      setTarget("");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={cx("interview-move-control", compact && "compact")}>
      {!compact && (
        <div>
          <span>Interview workflow</span>
          <strong>Move selected interview</strong>
        </div>
      )}
      <select value={target} onChange={(event) => setTarget(event.target.value)} aria-label={`Move ${interview.candidate_name} interview`}>
        <option value="">Choose destination</option>
        {options.map((option) => (
          <option key={option.outcome} value={option.outcome}>{option.label}</option>
        ))}
      </select>
      <button className="small-action" type="button" onClick={move} disabled={!target || busy}>
        {busy ? "Moving" : "Move"}
      </button>
    </div>
  );
}

function isAiInterview(interview) {
  const type = String(interview?.type || "").toLowerCase();
  const mode = String(interview?.mode || "").toLowerCase();
  const outcome = String(interview?.outcome || "").toLowerCase();
  return type.includes("ai ")
    || mode.includes("ai ")
    || outcome.includes("ai ")
    || String(interview?.meeting_link || "").includes("/candidate/ai-interview/");
}

function canOpenCandidateAiLink(interview) {
  const outcome = String(interview?.outcome || "").toLowerCase();
  return isAiInterview(interview) && (
    outcome.includes("queued")
    || outcome.includes("ready")
    || outcome.includes("consent")
  );
}

function hasAiScorecard(interview) {
  const outcome = String(interview?.outcome || "").toLowerCase();
  return isAiInterview(interview) && (
    outcome.includes("scorecard")
    || ["passed", "rejected", "feedback due"].includes(outcome)
  );
}

function aiInterviewScore(interview) {
  const value = interview?.ai_interview_score;
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.min(100, Math.round(numeric))) : null;
}

export default function InterviewsModule({ data, loading, role, search, onOutcome, onNavigate, onScheduled, detailId = null }) {
  const [selectedInterviewId, setSelectedInterviewId] = useState(null);
  const [directInterview, setDirectInterview] = useState(null);
  const [detailFailure, setDetailFailure] = useState(null);
  const [activeTab, setActiveTab] = useState("L1 Scheduled Interviews");
  const [action, setAction] = useState(null);
  const [actionMessage, setActionMessage] = useState("");
  const [additional, setAdditional] = useState(null);
  const [pageLoading, setPageLoading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [priorities, setPriorities] = useState([]);
  const [priorityLoading, setPriorityLoading] = useState(false);
  const [selectedPriorityId, setSelectedPriorityId] = useState(null);
  const [priorityError, setPriorityError] = useState("");
  const [scheduleRequest, setScheduleRequest] = useState(null);
  const [manualNeedsSchedulingIds, setManualNeedsSchedulingIds] = useState(() => new Set());
  const [salesHandoffBusyId, setSalesHandoffBusyId] = useState(null);
  const [salesHandoffMessage, setSalesHandoffMessage] = useState("");
  const [salesHandoffApplicationIds, setSalesHandoffApplicationIds] = useState(() => new Set());
  const extra = additional?.source === data ? additional : null;
  const pagination = extra?.pagination || data?.pagination;
  const interviews = [...(data?.interviews || []), ...(extra?.rows || [])].filter((interview) => {
    const haystack = `${interview.candidate_name} ${interview.req_code} ${interview.requisition_title} ${interview.type} ${interview.outcome}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const summary = [
    ["Scheduled", "L1 Scheduled Interviews", (row) => row.outcome === "Scheduled"],
    ["Completed", "Completed", (row) => ["Passed", "Rejected", "Completed", "AI scorecard ready", "AI voice scorecard ready"].includes(row.outcome)],
    ["Pending Feedback", "Awaiting Feedback", (row) => row.outcome === "Feedback due" || (row.outcome === "Scheduled"
      && Date.parse(row.scheduled_end) <= Date.now() && Number(row.scorecard_count || 0) < Math.max(1, Number(row.panelist_count || 0)))],
    ["Cancelled", "Cancelled", (row) => row.outcome === "Cancelled"]
  ];
  const tabs = [...summary.map(([, tab]) => tab), "Needs Scheduling", "Priority Queue", "AI Interview Queue"];
  const summaryMatch = summary.find(([, tab]) => activeTab === tab)?.[2];
  const tabbedInterviews = interviews.filter((interview) => {
    if (summaryMatch) return summaryMatch(interview);
    if (activeTab === "AI Interview Queue") return isAiInterview(interview) && !["Passed", "Rejected", "Cancelled"].includes(interview.outcome);
    if (activeTab === "Needs Scheduling") return ["Draft", "Pending", "Needs Scheduling", "No Show"].includes(interview.outcome);
    return true;
  });
  const noShowInterviews = interviews.filter((interview) => interview.outcome === "No Show");
  const queueInterview = (data?.interviews || []).find((interview) => Number(interview.id) === Number(detailId));
  const routeInterview = Number(directInterview?.id) === Number(detailId) ? directInterview : queueInterview;

  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    setDetailFailure(null);
    api(`/api/interviews/${detailId}`, { signal: controller.signal })
      .then(({ interview }) => { if (!controller.signal.aborted) setDirectInterview(interview); })
      .catch((error) => {
        if (!controller.signal.aborted) setDetailFailure({ id: detailId, message: error.message });
      });
    return () => controller.abort();
  }, [detailId, data]);
  const selectedPriority = priorities.find((priority) => priority.application_id === selectedPriorityId) || priorities[0] || null;

  async function loadPriorities({ refresh = false } = {}) {
    setPriorityLoading(true);
    setPriorityError("");
    try {
      if (refresh) {
        const run = await runInterviewPriority({ maximum_candidates: 100 });
        setPriorities(run.results || []);
        setSelectedPriorityId((run.results || [])[0]?.application_id || null);
      } else {
        const data = await getInterviewPriorities({ page_size: 100 });
        if ((data.results || []).length) {
          setPriorities(data.results || []);
          setSelectedPriorityId((data.results || [])[0]?.application_id || null);
        } else {
          await loadPriorities({ refresh: true });
        }
      }
    } catch (error) {
      setPriorityError(error.message || "Could not load interview priorities");
    } finally {
      setPriorityLoading(false);
    }
  }

  useEffect(() => {
    if ((activeTab === "Priority Queue" || activeTab === "Needs Scheduling") && !priorities.length) loadPriorities();
  }, [activeTab]);

  const visiblePriorities = priorities.filter((priority) => {
    const haystack = `${priority.candidate_name} ${priority.req_code} ${priority.requisition_title} ${priority.priority_category} ${priority.recommended_action}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const pipelineQueue = (data?.needs_scheduling || []).filter((row) => [row.candidate_name, row.req_code, row.requisition_title].join(" ").toLowerCase().includes(search.toLowerCase()));
  const pipelineApplicationIds = new Set(pipelineQueue.map((row) => Number(row.application_id)));
  const needsSchedulingPriorities = visiblePriorities.filter((priority) => !pipelineApplicationIds.has(Number(priority.application_id)) && (
    String(priority.current_interview_status || "").trim().toLowerCase() === "needs scheduling"
    || priority.recommended_action === "Schedule interview"
    || manualNeedsSchedulingIds.has(priority.application_id)
  ));
  const needsSchedulingCount = pipelineQueue.length + needsSchedulingPriorities.length + noShowInterviews.length;
  const selectedSchedulingPriority = needsSchedulingPriorities.find((priority) => priority.application_id === selectedPriorityId) || needsSchedulingPriorities[0] || null;

  const tabMeta = {
    "L1 Scheduled Interviews": {
      label: "Scheduled interviews",
      count: tabbedInterviews.length,
      emptyTitle: "No interviews scheduled",
      emptyCopy: "Book an interview for a candidate with an active application."
    },
    "AI Interview Queue": {
      label: "AI-first interview queue",
      count: tabbedInterviews.length,
      emptyTitle: "No candidates queued for AI interview",
      emptyCopy: "Candidates appear here only after an authorized user explicitly moves them from L1 Scheduled Interviews into AI interviewing."
    },
    "Awaiting Feedback": {
      label: "Feedback queue",
      count: tabbedInterviews.length,
      emptyTitle: "No interviews awaiting feedback",
      emptyCopy: "Interviews with outstanding feedback appear here."
    },
    Cancelled: { label: "Cancelled interviews", emptyTitle: "No cancelled interviews" },
    Completed: {
      label: "Completed interviews",
      count: tabbedInterviews.length,
      emptyTitle: "No completed interviews yet",
      emptyCopy: "Completed interview outcomes will appear here after recruiters or panels mark them passed or rejected."
    }
  };

  function openAction(kind, interview) {
    setActionMessage("");
    setAction({ kind, interview });
  }

  async function submitAction(payload) {
    const { kind, interview } = action;
    if (kind === "schedule") {
      await scheduleInterview(payload);
    } else if (kind === "reschedule") {
      await api(`/api/interviews/${interview.id}/schedule`, { method: "PATCH", body: JSON.stringify({ ...payload, reschedule_only: true }) });
    } else {
      await api(`/api/interviews/${interview.id}/outcome`, { method: "POST", body: JSON.stringify(payload) });
    }
    setAction(null);
    setActionMessage({ schedule: "Interview scheduled.", reschedule: "Interview rescheduled.", cancel: "Interview cancelled.", feedback: "Feedback submitted." }[kind]);
    if (kind === "schedule" || kind === "reschedule") setActiveTab("L1 Scheduled Interviews");
    if (kind === "cancel") setActiveTab("Cancelled");
    try {
      await onScheduled?.();
    } catch {
      setActionMessage("Changes saved. Refresh the page to see the latest interview information.");
    }
  }

  const scheduleButton = (className) => (
    <button className={className} type="button" onClick={() => openAction("schedule")}>
      <CalendarPlus size={17} aria-hidden="true" /> Schedule Interview
    </button>
  );
  const actionDialog = action && <InterviewActionDialog {...action} onClose={() => setAction(null)} onSubmit={submitAction} />;

  async function loadMoreInterviews() {
    setPageLoading(true);
    setPageError("");
    try {
      const offset = pagination.offset + pagination.limit;
      const next = await api(`/api/interviews?offset=${offset}&limit=${pagination.limit}`);
      const known = new Set([...data.interviews, ...(extra?.rows || [])].map((row) => row.id));
      const rows = [...(extra?.rows || []), ...next.interviews.filter((row) => !known.has(row.id))];
      setAdditional({ source: data, rows, pagination: next.pagination });
    } catch (error) {
      setPageError(error.message || "Could not load more interviews.");
    } finally {
      setPageLoading(false);
    }
  }

  async function scheduleFromPriority(payload) {
    const result = await scheduleInterview(payload);
    setScheduleRequest(null);
    setManualNeedsSchedulingIds((current) => {
      const next = new Set(current);
      next.delete(payload.application_id);
      return next;
    });
    await loadPriorities({ refresh: true });
    await onScheduled?.(result?.created_interview_id);
    setActiveTab("L1 Scheduled Interviews");
    if (result?.created_interview_id) setSelectedInterviewId(result.created_interview_id);
  }

  async function queueForAi(interview) {
    await queueScheduledInterviewToAi(interview);
    await onScheduled?.(interview.id);
    setActiveTab("AI Interview Queue");
    setSelectedInterviewId(interview.id);
  }

  function movePriorityToNeedsScheduling(priority) {
    setManualNeedsSchedulingIds((current) => {
      const next = new Set(current);
      next.add(priority.application_id);
      return next;
    });
    setSelectedPriorityId(priority.application_id);
    setActiveTab("Needs Scheduling");
  }

  async function moveInterviewOutcome(interview, outcome) {
    await onOutcome(interview, outcome);
    if (detailId) onNavigate?.("/app/interviews");
  }

  async function movePassedL1ToSalesHandoff(interview) {
    if (salesHandoffApplicationIds.has(interview.application_id)) {
      onNavigate?.("/app/client-submissions");
      return;
    }
    if (interview.outcome !== "Passed" || isAiInterview(interview)) return;
    setSalesHandoffBusyId(interview.id);
    setSalesHandoffMessage("");
    try {
      const requisition = await api(`/api/requisitions/${encodeURIComponent(interview.requisition_id)}`);
      const assignmentId = requisition?.service_assignment?.id || requisition?.service_assignment_id;
      if (!assignmentId) throw new Error("This requisition does not have an active recruiter assignment for Sales Handoff.");
      const result = await runRecruitmentServicesAssignmentAction(assignmentId, "submit-to-sales", {
        reason: "Candidate passed the completed L1 interview and was moved to Sales Handoff.",
        notes: `${interview.candidate_name} passed the L1 interview for ${interview.req_code}. The interview-backed profile is ready for Sales review.`,
        application_ids: [Number(interview.application_id)],
        candidate_ids: [Number(interview.candidate_id)],
        metadata: {
          source: "interview_completed_queue",
          interview_id: Number(interview.id),
          interview_outcome: interview.outcome,
          requisition_id: Number(interview.requisition_id)
        }
      });
      setSalesHandoffApplicationIds((current) => new Set(current).add(interview.application_id));
      setSalesHandoffMessage(`${interview.candidate_name} moved to Sales Handoff${result?.submission?.submission_code ? ` as ${result.submission.submission_code}` : ""}.`);
    } catch (error) {
      setSalesHandoffMessage(error.message || "The candidate could not be moved to Sales Handoff.");
    } finally {
      setSalesHandoffBusyId(null);
    }
  }

  if (detailId) {
    return (
      <>
        <ModuleHeader
          eyebrow="Interview workspace"
          title="Interview Detail"
          description="Review the full interview packet, candidate context, AI scorecard readiness, scheduling state, panel ownership, and next workflow action."
          action={<button className="secondary-button" type="button" onClick={() => onNavigate?.("/app/interviews")}>Back to interviews</button>}
        />
        {actionMessage && <p className="form-success-summary" role="status">{actionMessage}</p>}
        {actionDialog}
        {!routeInterview && detailFailure?.id !== detailId ? (
          <div className="page-loading" role="status"><Loader2 className="spin" size={18} /> Loading interview</div>
        ) : !routeInterview ? (
          <EmptyModule
            icon={CalendarClock}
            title="Interview unavailable"
            copy={detailFailure.message}
            framed
          />
        ) : (
          <div className="interview-detail-page">
            <section className="panel interview-detail-hero">
              <div className="panel-heading">
                <div>
                  <span>{isAiInterview(routeInterview) ? "AI-first interview packet" : "Panel interview packet"}</span>
                  <h2>{routeInterview.candidate_name}</h2>
                  <p>{routeInterview.req_code} - {routeInterview.requisition_title}</p>
                </div>
                <StatusPill value={routeInterview.outcome} />
              </div>
              <p className="interview-detail-overview">
                {routeInterview.candidate_name} is scheduled against {routeInterview.requisition_title || "the selected requisition"} with a {routeInterview.type || "structured interview"} flow. Use this page to confirm the interview state, review AI or panel guidance, and move the candidate without squeezing the queue view.
              </p>
              <div className="detail-grid interview-detail-grid">
                <div><span>Type</span><strong>{routeInterview.type || "Not set"}</strong></div>
                <div><span>Scheduled start</span><strong>{formatDateTime(routeInterview.scheduled_start, routeInterview.timezone)}</strong></div>
                <div><span>Duration</span><strong>{interviewDuration(routeInterview)}</strong></div>
                <div><span>Interviewer</span><strong>{routeInterview.interviewers?.join(", ") || "Unassigned"}</strong></div>
                <div><span>Mode</span><strong>{routeInterview.mode || "Not set"}</strong></div>
                <div><span>Location</span><strong>{routeInterview.location || routeInterview.meeting_link || "Not set"}</strong></div>
                <div><span>Requisition</span><strong>{routeInterview.req_code || "Not set"}</strong></div>
              </div>
              <div className="interview-detail-actions">
                <InterviewRecordActions interview={routeInterview} onAction={openAction} />
                {routeInterview.meeting_link && isAiInterview(routeInterview) && (
                  <button className="primary-button secondary-primary" type="button" onClick={() => window.open(routeInterview.meeting_link, "_blank", "noopener,noreferrer")}>
                    Open AI candidate link
                  </button>
                )}
                <button className="secondary-button" type="button" onClick={() => onNavigate?.(`/app/candidates/${routeInterview.candidate_id}`)}>Open candidate profile</button>
                <button className="secondary-button" type="button" onClick={() => onNavigate?.(`/app/requisitions/${routeInterview.requisition_id}`)}>Open requisition</button>
              </div>
            </section>
            {!!routeInterview.feedback?.length && <section className="panel interview-list-panel" aria-labelledby="interview-feedback-heading">
              <h2 id="interview-feedback-heading">Interview feedback</h2>
              <ul className="interview-feedback-list">
                {routeInterview.feedback.map((item) => <li key={item.id}>
                  <strong>{item.interviewer} · {item.overall}/100</strong>
                  <p>{item.comments}</p>
                </li>)}
              </ul>
            </section>}
            <OperationalRecordPanel
              title="Interview decision workspace"
              subtitle={`${routeInterview.candidate_name} - ${routeInterview.req_code}`}
              status={routeInterview.outcome}
              metrics={[
                { label: "Application stage", value: routeInterview.stage || "Not set" },
                { label: "Candidate match score", value: routeInterview.score ?? "Not scored" },
                { label: "Panelists assigned", value: Number(routeInterview.panelist_count || 0) },
                { label: "Feedback progress", value: feedbackProgress(routeInterview) }
              ]}
              sections={[
                { title: "Workflow context", copy: routeInterview.outcome === "AI Interview Queued" ? "This interview is queued for the AI-first gate. The candidate should complete the AI link or call before panel movement and human feedback closure." : routeInterview.outcome === "Scheduled" ? "The slot is scheduled. Track attendance, collect structured feedback, and move the outcome once the panel decision is known." : "Review the recorded outcome and keep the candidate pipeline synchronized with the interview decision." },
                { title: "Ownership and contact", rows: [
                  { label: "Candidate email", value: routeInterview.candidate_email },
                  { label: "Hiring manager", value: routeInterview.hiring_manager },
                  { label: "Recruiter owner", value: routeInterview.recruiter_name || "Not assigned" }
                ]},
                { title: "Decision readiness", rows: [
                  { label: "Structured scorecard average", value: routeInterview.scorecard_average ?? "Not submitted" },
                  { label: "Latest feedback", value: routeInterview.last_feedback_at ? formatDateTime(routeInterview.last_feedback_at, routeInterview.timezone) : "Not submitted" },
                  { label: "Next required action", value: nextInterviewAction(routeInterview) }
                ]},
                { title: "AI recommendation", copy: isAiInterview(routeInterview) ? "AI-first interview records should produce a transcript-backed scorecard before the recruiter or sales team moves the profile forward." : "Panel interviews should use structured role criteria and preserve feedback evidence for downstream offer, client submission, or rejection decisions." }
              ]}
              actions={routeInterview.outcome === "Cancelled" ? [] : [
                { label: "Mark feedback due", onClick: () => moveInterviewOutcome(routeInterview, "Feedback due") },
                { label: "Mark passed", onClick: () => moveInterviewOutcome(routeInterview, "Passed") },
                ...(role === "Recruiter" && routeInterview.outcome === "Passed" && !isAiInterview(routeInterview) ? [{
                  label: salesHandoffApplicationIds.has(routeInterview.application_id) ? "Open Sales Handoff" : salesHandoffBusyId === routeInterview.id ? "Moving to Sales Handoff" : "Move to Sales Handoff",
                  onClick: () => movePassedL1ToSalesHandoff(routeInterview),
                  disabled: salesHandoffBusyId === routeInterview.id
                }] : []),
                { label: "Reject", ghost: true, onClick: () => moveInterviewOutcome(routeInterview, "Rejected") },
                { label: "No show", ghost: true, onClick: () => moveInterviewOutcome(routeInterview, "No Show") }
              ]}
            >
              {salesHandoffMessage && <div className="form-success-summary" role="status">{salesHandoffMessage}</div>}
              {routeInterview.outcome !== "Cancelled" && <div className="interview-detail-move-row">
                <InterviewMoveControl interview={routeInterview} onOutcome={moveInterviewOutcome} onQueueAi={queueForAi} />
              </div>}
            </OperationalRecordPanel>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Assessment operations"
        title="Interview Management"
        description="Schedule interviews, track decisions, and collect panel feedback."
        action={scheduleButton("primary-button interview-schedule-button")}
      />
      <div className="interview-summary" aria-label="Interview summary">
        {summary.map(([label, tab, matches]) => (
          <button key={tab} type="button" aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)}>
            <span>{label}</span>
            <strong>{loading && !data ? "…" : (!search ? data?.summary?.[label.toLowerCase().replace(" ", "_")] : null) ?? interviews.filter(matches).length}</strong>
          </button>
        ))}
      </div>
      {actionMessage && <p className="form-success-summary" role="status">{actionMessage}</p>}
      {actionDialog}
      {pipelineQueue.length > 0 && activeTab !== "Needs Scheduling" && (
        <button className="secondary-button" type="button" onClick={() => setActiveTab("Needs Scheduling")}>
          Candidates awaiting scheduling ({pipelineQueue.length})
        </button>
      )}
      <div className="module-tabs" role="tablist" aria-label="Interview views">
        {tabs.map((tab) => (
          <button className={cx(activeTab === tab && "active")} type="button" role="tab" aria-selected={activeTab === tab} key={tab} onClick={() => setActiveTab(tab)}>
            {tab}{tab === "Needs Scheduling" && pipelineQueue.length > 0 ? ` (${pipelineQueue.length})` : ""}
          </button>
        ))}
      </div>
      {role === "Recruiter" && (
        <div className="recruiter-scope-filter">
          <span>Recruiter filter</span>
          <strong>My assigned interview queue only</strong>
        </div>
      )}
      {activeTab === "Priority Queue" && (
        <div className="candidate-workspace priority-workspace">
          <section className="panel" id="interview-priority-queue" data-action-target="interview-priority-queue" tabIndex={-1}>
            <div className="panel-heading">
              <div>
                <span>AI-assisted prioritization - authorized workflow decision required</span>
                <h2>AI Interview Priority Planner</h2>
              </div>
              <div className="row-actions">
                <StatusPill value={priorityLoading ? "Pending" : `${visiblePriorities.length} priorities`} />
                <button className="small-action" type="button" onClick={() => loadPriorities({ refresh: true })} disabled={priorityLoading}>
                  {priorityLoading ? "Running" : "Run planner"}
                </button>
              </div>
            </div>
            {priorityError && <div className="form-error-summary">{priorityError}</div>}
            {visiblePriorities.length === 0 ? (
              <EmptyModule icon={BrainCircuit} title="No priority results yet" copy="Run the planner to calculate deterministic, explainable interview priorities from the current tenant data." />
            ) : (
              <div className="table-wrap priority-table-wrap">
                <table className="priority-grid-table">
                  <thead>
                    <tr><th>Rank</th><th>Candidate</th><th>Requisition</th><th>Priority</th><th>Reason</th><th>Availability</th><th>SLA</th><th>Status</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {visiblePriorities.map((priority, index) => (
                      <tr
                        key={priority.application_id}
                        className={selectedPriority?.application_id === priority.application_id ? "selected" : ""}
                        tabIndex={0}
                        aria-label={`Open candidate details for ${priority.candidate_name}`}
                        onClick={() => onNavigate(`/app/candidates/${priority.candidate_id}`)}
                        onKeyDown={(event) => {
                          if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                            event.preventDefault();
                            onNavigate(`/app/candidates/${priority.candidate_id}`);
                          }
                        }}
                      >
                        <td>#{index + 1}</td>
                        <td>
                          <button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/candidates/${priority.candidate_id}`); }}>{priority.candidate_name}</button>
                          <span>{priority.eligibility_status}</span>
                        </td>
                        <td>
                          <button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/requisitions/${priority.requisition_id}`); }}>{priority.req_code}</button>
                          <span>{priority.requisition_title}</span>
                        </td>
                        <td>
                          <AiReasonBadge value={priority.priority_category} title={`${priority.priority_category} priority`} lines={priorityTooltip(priority)} />
                          <span>{priority.priority_score}/100</span>
                        </td>
                        <td>{priority.strongest_factors?.[0]?.evidence || priority.explanation}</td>
                        <td>{priority.availability}<span>{priority.recommended_time_window}</span></td>
                        <td><AiReasonBadge value={priority.sla_risk} title={`${priority.sla_risk} SLA`} lines={slaTooltip(priority)} /></td>
                        <td>{priority.current_interview_status}</td>
                        <td onClick={(event) => event.stopPropagation()}>
                          <PriorityMoveControl
                            priority={priority}
                            onNavigate={onNavigate}
                            onSchedule={setScheduleRequest}
                            onNeedsScheduling={movePriorityToNeedsScheduling}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {selectedPriority && (
            <PriorityExplanationPanel
              priority={selectedPriority}
              onNavigate={onNavigate}
              onSchedule={() => setScheduleRequest(selectedPriority)}
              onOverride={async (override_category, reason) => {
                const updated = await overrideInterviewPriority(selectedPriority.application_id, { override_category, reason });
                setPriorities((current) => current.map((item) => item.application_id === selectedPriority.application_id ? updated.result : item));
              }}
            />
          )}
        </div>
      )}
      {activeTab === "Needs Scheduling" && (
      <div className="candidate-workspace priority-workspace">
      <section className="panel" id="interview-needs-scheduling" data-action-target="interview-needs-scheduling" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <span>Scheduling queue</span>
            <h2>Needs scheduling</h2>
          </div>
          <StatusPill value={priorityLoading ? "Pending" : `${needsSchedulingCount} candidates`} />
        </div>
        {priorityError && <div className="form-error-summary">{priorityError}</div>}
        {needsSchedulingCount === 0 ? (
          <EmptyModule
            icon={CalendarClock}
            title="No candidates need scheduling"
            copy="Candidates that the local interview planner marks as ready for scheduling or no-show follow-up will appear here with recruiter-facing recovery actions."
          />
        ) : (
          <>
          {pipelineQueue.length > 0 && (
            <div className="table-wrap priority-table-wrap">
              <table className="priority-grid-table" aria-label="Interview-stage candidates awaiting scheduling">
                <thead><tr><th>Candidate</th><th>Requisition</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {pipelineQueue.map((candidate) => (
                    <tr key={candidate.application_id}>
                      <td><button type="button" className="record-link" onClick={() => onNavigate(`/app/candidates/${candidate.candidate_id}`)}>{candidate.candidate_name}</button></td>
                      <td>{candidate.req_code}<span>{candidate.requisition_title}</span></td>
                      <td><StatusPill value="Needs Scheduling" /></td>
                      <td><button type="button" className="small-action" onClick={() => openAction("schedule", candidate)}>Schedule interview</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {noShowInterviews.length > 0 && (
            <div className="table-wrap priority-table-wrap">
              <table className="priority-grid-table">
                <thead>
                  <tr><th>Candidate</th><th>Requisition</th><th>Previous schedule</th><th>Status</th><th>Recovery action</th></tr>
                </thead>
                <tbody>
                  {noShowInterviews.map((interview) => (
                    <tr key={interview.id} className={selectedInterviewId === interview.id ? "selected" : ""} onClick={() => onNavigate(`/app/interviews/${interview.id}`)}>
                      <td>
                        <button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/interviews/${interview.id}`); }}>{interview.candidate_name}</button>
                        <span>{interview.candidate_email}</span>
                      </td>
                      <td>
                        <button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/requisitions/${interview.requisition_id}`); }}>{interview.req_code}</button>
                        <span>{interview.requisition_title}</span>
                      </td>
                      <td>{formatDate(interview.scheduled_start)}<span>{interview.timezone}</span></td>
                      <td><StatusPill value="No Show" /></td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <InterviewMoveControl interview={interview} onOutcome={onOutcome} options={noShowRecoveryOptions} compact />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {needsSchedulingPriorities.length > 0 && (
          <div className="table-wrap priority-table-wrap">
            <table className="priority-grid-table">
              <thead>
                <tr><th>Candidate</th><th>Requisition</th><th>Priority</th><th>Recommended window</th><th>Reason</th><th>Action</th></tr>
              </thead>
              <tbody>
                {needsSchedulingPriorities.map((priority) => (
                  <tr key={priority.application_id} className={selectedSchedulingPriority?.application_id === priority.application_id ? "selected" : ""} onClick={() => setSelectedPriorityId(priority.application_id)}>
                    <td>
                      <button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/candidates/${priority.candidate_id}`); }}>{priority.candidate_name}</button>
                      <span>{priority.eligibility_status}</span>
                    </td>
                    <td>
                      <button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/requisitions/${priority.requisition_id}`); }}>{priority.req_code}</button>
                      <span>{priority.requisition_title}</span>
                    </td>
                    <td>
                      <AiReasonBadge value={priority.priority_category} title={`${priority.priority_category} priority`} lines={priorityTooltip(priority)} />
                      <span>{priority.priority_score}/100</span>
                    </td>
                    <td>{priority.recommended_time_window}<span>{priority.availability}</span></td>
                    <td>{priority.strongest_factors?.[0]?.evidence || priority.explanation}</td>
                    <td>
                      <div className="row-actions">
                        <button className="small-action" type="button" onClick={(event) => { event.stopPropagation(); setScheduleRequest(priority); }}>Schedule</button>
                        <button className="small-action ghost-action" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/pipeline/applications/${priority.application_id}`); }}>Open application</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          </>
        )}
      </section>
      {selectedSchedulingPriority && (
        <PriorityExplanationPanel
          priority={selectedSchedulingPriority}
          onNavigate={onNavigate}
          onSchedule={() => setScheduleRequest(selectedSchedulingPriority)}
          onOverride={async (override_category, reason) => {
            const updated = await overrideInterviewPriority(selectedSchedulingPriority.application_id, { override_category, reason });
            setPriorities((current) => current.map((item) => item.application_id === selectedSchedulingPriority.application_id ? updated.result : item));
          }}
        />
      )}
      </div>
      )}
      {activeTab !== "Priority Queue" && activeTab !== "Needs Scheduling" && (
      <section className="panel interview-list-panel" id="interview-queue" data-action-target="interview-queue" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <h2>{tabMeta[activeTab]?.label || "Interview schedule"}</h2>
          </div>
          <div className="row-actions">
            <StatusPill value={loading ? "Pending" : `${tabMeta[activeTab]?.count ?? tabbedInterviews.length} interviews`} />
            {activeTab === "L1 Scheduled Interviews" && tabbedInterviews.length > 0 && scheduleButton("secondary-button")}
          </div>
        </div>
        {loading && !data ? (
          <p className="interview-empty" role="status">Loading interviews…</p>
        ) : tabbedInterviews.length === 0 ? (
          <div className="interview-empty">
            <CalendarClock size={24} aria-hidden="true" />
            <h3>{search ? "No matching interviews" : tabMeta[activeTab]?.emptyTitle || "No interviews available"}</h3>
            <p>{search ? "Try another search." : tabMeta[activeTab]?.emptyCopy}</p>
            {activeTab === "L1 Scheduled Interviews" && pipelineQueue.length === 0 && scheduleButton("primary-button")}
          </div>
        ) : (
          <div className="table-wrap interview-table-wrap" role="region" aria-label="Interview records" tabIndex={0}>
            <table className="interview-table">
              <thead>
                <tr>
                  <th scope="col">Candidate</th><th scope="col">Interview round</th><th scope="col">Interviewer</th><th scope="col">Date and time</th>
                  <th scope="col">{activeTab === "AI Interview Queue" ? "Score" : "Mode"}</th><th scope="col">Status</th>
                  {activeTab === "AI Interview Queue" && <th>AI tools</th>}
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {tabbedInterviews.map((interview) => (
                  <tr key={interview.id}>
                    <td>{interview.candidate_name}<span>{interview.req_code} · {interview.requisition_title}</span></td>
                    <td>{interview.type || "Not set"}</td>
                    <td>{interview.interviewers?.join(", ") || "Unassigned"}</td>
                    <td>{formatDateTime(interview.scheduled_start, interview.timezone)}</td>
                    <td>{activeTab === "AI Interview Queue"
                      ? <>{aiInterviewScore(interview) === null ? "Awaiting completion" : `${aiInterviewScore(interview)} / 100`}<span>{aiInterviewScore(interview) === null ? "Score appears after the AI interview is finished" : "Completed AI interview score"}</span></>
                      : <>{interview.mode}<span>{interview.location}</span></>}</td>
                    <td><StatusPill value={interview.outcome} /></td>
                    {activeTab === "AI Interview Queue" && (
                      <td>
                        <div className="row-actions">
                          {canOpenCandidateAiLink(interview) && interview.meeting_link && (
                            <button className="small-action" type="button" onClick={(event) => { event.stopPropagation(); window.open(interview.meeting_link, "_blank", "noopener,noreferrer"); }}>Open AI link</button>
                          )}
                          {hasAiScorecard(interview) && (
                            <button className="small-action" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/interviews/${interview.id}`); }}>View scorecard</button>
                          )}
                        </div>
                      </td>
                    )}
                    <td>
                      <div className="interview-row-actions">
                        <button className="record-link" type="button" aria-label={`View details for ${interview.candidate_name}`} onClick={() => onNavigate(`/app/interviews/${interview.id}`)}>View details</button>
                        <InterviewRecordActions interview={interview} onAction={openAction} />
                        {role === "Recruiter" && activeTab === "Completed" && interview.outcome === "Passed" && !isAiInterview(interview) && (
                          <button
                            className="small-action"
                            type="button"
                            disabled={salesHandoffBusyId === interview.id}
                            onClick={() => movePassedL1ToSalesHandoff(interview)}
                          >
                            <BriefcaseBusiness size={14} />
                            {salesHandoffApplicationIds.has(interview.application_id)
                              ? "Open Sales Handoff"
                              : salesHandoffBusyId === interview.id ? "Moving" : "Move to Sales Handoff"}
                          </button>
                        )}
                        {interview.outcome !== "Cancelled" && <InterviewMoveControl interview={interview} onOutcome={onOutcome} onQueueAi={queueForAi} compact />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pageError && <p className="form-error-summary" role="alert">{pageError}</p>}
        {pagination?.has_more && <button className="secondary-button interview-load-more" type="button" onClick={loadMoreInterviews} disabled={pageLoading}>{pageLoading ? "Loading…" : "Load more interviews"}</button>}
      </section>
      )}
      <ScheduleInterviewDialog
        priority={scheduleRequest}
        onClose={() => setScheduleRequest(null)}
        onSubmit={scheduleFromPriority}
      />
    </>
  );
}

function InterviewRecordActions({ interview, onAction }) {
  const canChangeSchedule = !isAiInterview(interview) && ["Scheduled", "Feedback due"].includes(interview.outcome);
  const canGiveFeedback = ["Scheduled", "Feedback due", "Passed", "Rejected", "Completed"].includes(interview.outcome);
  return (
    <>
      {canChangeSchedule && <button type="button" className="record-link" onClick={() => onAction("reschedule", interview)}>Reschedule</button>}
      {canGiveFeedback && <button type="button" className="record-link" onClick={() => onAction("feedback", interview)}>Submit feedback</button>}
      {canChangeSchedule && <button type="button" className="record-link interview-cancel-action" onClick={() => onAction("cancel", interview)}>Cancel interview</button>}
    </>
  );
}

function PriorityExplanationPanel({ priority, onNavigate, onSchedule, onOverride }) {
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideCategory, setOverrideCategory] = useState("High");
  const [busy, setBusy] = useState(false);
  const components = Object.entries(priority.component_scores || {});
  async function submitOverride(event) {
    event.preventDefault();
    if (!overrideReason.trim()) return;
    setBusy(true);
    try {
      await onOverride(overrideCategory, overrideReason.trim());
      setOverrideReason("");
    } finally {
      setBusy(false);
    }
  }
  return (
    <OperationalRecordPanel
      title={priority.candidate_name}
      subtitle={`${priority.req_code} - ${priority.requisition_title}`}
      status={priority.priority_category}
      metrics={[
        { label: "Priority score", value: `${priority.priority_score}/100` },
        { label: "Eligibility", value: priority.eligibility_status },
        { label: "Window", value: priority.recommended_time_window },
        { label: "Provider", value: priority.provider_mode || "local" }
      ]}
      sections={[
        { title: "Explanation", copy: priority.explanation },
        { title: "Strongest factors", rows: (priority.strongest_factors || []).map((factor) => ({ label: factor.label, value: factor.evidence })) },
        { title: "Risks and missing information", rows: [
          ...(priority.risk_factors || []).map((risk) => ({ label: "Risk", value: risk })),
          ...(priority.missing_data || []).map((item) => ({ label: "Missing", value: item }))
        ]},
        { title: "Score breakdown", rows: components.map(([key, item]) => ({
          label: item.label || key,
          value: `${Math.round((item.normalized || 0) * 100)}% at ${Math.round((item.weight || 0) * 100)}% weight`
        })) },
        { title: "Governance", copy: `Formula ${priority.formula_version}. AI-assisted prioritization requires an authorized Sales or Recruiter decision. Protected attributes are excluded.` }
      ]}
      actions={[
        { label: "Schedule interview", onClick: onSchedule },
        { label: "Open candidate", onClick: () => onNavigate(`/app/candidates/${priority.candidate_id}`) },
        { label: "Open application", onClick: () => onNavigate(`/app/pipeline/applications/${priority.application_id}`) }
      ]}
    >
      <form className="priority-override-form" onSubmit={submitOverride}>
        <label>Override category<select value={overrideCategory} onChange={(event) => setOverrideCategory(event.target.value)}><option>Critical</option><option>High</option><option>Standard</option><option>Low</option><option>Review required</option></select></label>
        <label>Override reason<input value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} placeholder="Explain recruiter context" /></label>
        <button className="small-action" type="submit" disabled={busy || overrideReason.trim().length < 8}>{busy ? "Saving" : "Save override"}</button>
      </form>
    </OperationalRecordPanel>
  );
}

function ScheduleInterviewDialog({ priority, onClose, onSubmit }) {
  const [form, setForm] = useState(() => ({
    type: "Panel Interview",
    scheduled_start: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16),
    duration_minutes: 60,
    mode: "Teams",
    timezone: "Asia/Dubai"
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!priority) return;
    setForm((current) => ({ ...current, type: priority.priority_category === "Critical" ? "Priority Panel Interview" : "Panel Interview" }));
    setError("");
  }, [priority?.application_id]);
  if (!priority) return null;
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit({
        application_id: priority.application_id,
        ...form,
        scheduled_start: new Date(form.scheduled_start).toISOString()
      });
    } catch (err) {
      setError(err.message || "Could not schedule interview");
    } finally {
      setBusy(false);
    }
  }
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal requisition-dialog" role="dialog" aria-modal="true" aria-labelledby="schedule-interview-title" onSubmit={submit}>
        <div className="modal-heading requisition-dialog__header">
          <div>
            <span>Scheduling workflow</span>
            <h2 id="schedule-interview-title">Schedule interview</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close schedule interview dialog">Close</button>
        </div>
        <div className="requisition-dialog__body">
          {error && <div className="form-error-summary">{error}</div>}
          <div className="candidate-profile-facts">
            <div><CalendarClock size={16} /><span>Candidate</span><strong>{priority.candidate_name}</strong></div>
            <div><BriefcaseBusiness size={16} /><span>Requisition</span><strong>{priority.req_code} - {priority.requisition_title}</strong></div>
            <div><BrainCircuit size={16} /><span>Priority</span><strong>{priority.priority_category} - {priority.priority_score}/100</strong></div>
          </div>
          <div className="form-grid">
            <label>Interview type<input value={form.type} onChange={set("type")} /></label>
            <label>Start time<input type="datetime-local" value={form.scheduled_start} onChange={set("scheduled_start")} /></label>
            <label>Duration minutes<input type="number" min="15" max="240" value={form.duration_minutes} onChange={set("duration_minutes")} /></label>
            <label>Mode<select value={form.mode} onChange={set("mode")}><option>Teams</option><option>Office</option><option>Phone</option></select></label>
            <label>Timezone<input value={form.timezone} onChange={set("timezone")} /></label>
          </div>
          <p className="muted-copy">Prioritization determines scheduling order only. The recruiter still confirms the calendar slot and interview details.</p>
        </div>
        <div className="modal-actions requisition-dialog__footer">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit" disabled={busy}>{busy ? <Loader2 className="spin" size={16} /> : <CalendarClock size={16} />} Add to L1 Scheduled Interviews</button>
        </div>
      </form>
    </div>
  );
}

