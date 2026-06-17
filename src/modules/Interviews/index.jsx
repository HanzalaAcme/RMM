import { useEffect, useState } from "react";
import { BrainCircuit, BriefcaseBusiness, CalendarClock, Loader2 } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { getInterviewPriorities, overrideInterviewPriority, runInterviewPriority, scheduleInterview } from "../../services/staffApi.js";

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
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
  { label: "Scheduled", outcome: "Scheduled" },
  { label: "Awaiting feedback", outcome: "Feedback due" },
  { label: "Completed - passed", outcome: "Passed" },
  { label: "Completed - rejected", outcome: "Rejected" },
  { label: "No show", outcome: "No Show" }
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

function InterviewMoveControl({ interview, onOutcome, compact = false }) {
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  if (!interview) return null;
  async function move() {
    if (!target) return;
    setBusy(true);
    try {
      await onOutcome(interview, target);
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
        {interviewOutcomeOptions.map((option) => (
          <option key={option.outcome} value={option.outcome}>{option.label}</option>
        ))}
      </select>
      <button className="small-action" type="button" onClick={move} disabled={!target || busy}>
        {busy ? "Moving" : "Move"}
      </button>
    </div>
  );
}

export default function InterviewsModule({ data, loading, search, onOutcome, onNavigate, onScheduled }) {
  const [selectedInterviewId, setSelectedInterviewId] = useState(null);
  const [activeTab, setActiveTab] = useState("Priority Queue");
  const [priorities, setPriorities] = useState([]);
  const [priorityLoading, setPriorityLoading] = useState(false);
  const [selectedPriorityId, setSelectedPriorityId] = useState(null);
  const [priorityError, setPriorityError] = useState("");
  const [scheduleRequest, setScheduleRequest] = useState(null);
  const [manualNeedsSchedulingIds, setManualNeedsSchedulingIds] = useState(() => new Set());
  const interviews = (data?.interviews || []).filter((interview) => {
    const haystack = `${interview.candidate_name} ${interview.req_code} ${interview.requisition_title} ${interview.type} ${interview.outcome}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const tabs = ["Priority Queue", "Scheduled", "Needs Scheduling", "Awaiting Feedback", "Completed"];
  const tabbedInterviews = interviews.filter((interview) => {
    if (activeTab === "Scheduled") return ["Scheduled"].includes(interview.outcome);
    if (activeTab === "Needs Scheduling") return ["Draft", "Pending", "Needs Scheduling"].includes(interview.outcome);
    if (activeTab === "Awaiting Feedback") return ["Feedback due", "Scheduled"].includes(interview.outcome);
    if (activeTab === "Completed") return ["Passed", "Rejected", "No Show"].includes(interview.outcome);
    return true;
  });
  const selectedInterview = tabbedInterviews.find((interview) => interview.id === selectedInterviewId) || tabbedInterviews[0] || null;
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
    loadPriorities();
  }, []);

  const visiblePriorities = priorities.filter((priority) => {
    const haystack = `${priority.candidate_name} ${priority.req_code} ${priority.requisition_title} ${priority.priority_category} ${priority.recommended_action}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const needsSchedulingPriorities = visiblePriorities.filter((priority) => (
    priority.recommended_action === "Schedule interview" || manualNeedsSchedulingIds.has(priority.application_id)
  ));
  const selectedSchedulingPriority = needsSchedulingPriorities.find((priority) => priority.application_id === selectedPriorityId) || needsSchedulingPriorities[0] || null;

  const tabMeta = {
    Scheduled: {
      label: "Interview schedule",
      count: tabbedInterviews.length,
      emptyTitle: "No interviews scheduled",
      emptyCopy: "Interviews will appear after candidates are moved into interview stages and calendar invitations are created through the scheduling workflow."
    },
    "Awaiting Feedback": {
      label: "Feedback queue",
      count: tabbedInterviews.length,
      emptyTitle: "No interviews awaiting feedback",
      emptyCopy: "Scheduled or feedback-due interviews will appear here so recruiters can chase scorecards and close interview decisions on time."
    },
    Completed: {
      label: "Completed interviews",
      count: tabbedInterviews.length,
      emptyTitle: "No completed interviews yet",
      emptyCopy: "Completed interview outcomes will appear here after recruiters or panels mark them passed, rejected, or no show."
    }
  };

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
    setActiveTab("Scheduled");
    if (result?.created_interview_id) setSelectedInterviewId(result.created_interview_id);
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

  return (
    <>
      <ModuleHeader
        eyebrow="Assessment operations"
        title="Interview Management"
        description="Coordinate panel interviews, Teams meetings, feedback collection, scorecards, scheduling-provider handoffs, and AI-assisted priority planning."
      />
      <div className="module-tabs" role="tablist" aria-label="Interview views">
        {tabs.map((tab) => (
          <button className={cx(activeTab === tab && "active")} type="button" role="tab" aria-selected={activeTab === tab} key={tab} onClick={() => setActiveTab(tab)}>
            {tab}
          </button>
        ))}
      </div>
      {activeTab === "Priority Queue" && (
        <div className="candidate-workspace priority-workspace">
          <section className="panel" id="interview-priority-queue" data-action-target="interview-priority-queue" tabIndex={-1}>
            <div className="panel-heading">
              <div>
                <span>AI-assisted prioritization - recruiter decision required</span>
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
                      <tr key={priority.application_id} className={selectedPriority?.application_id === priority.application_id ? "selected" : ""} onClick={() => setSelectedPriorityId(priority.application_id)}>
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
          <StatusPill value={priorityLoading ? "Pending" : `${needsSchedulingPriorities.length} candidates`} />
        </div>
        {priorityError && <div className="form-error-summary">{priorityError}</div>}
        {needsSchedulingPriorities.length === 0 ? (
          <EmptyModule
            icon={CalendarClock}
            title="No candidates need scheduling"
            copy="Candidates that the local interview planner marks as ready for scheduling will appear here with their recruiter-facing priority explanation."
          />
        ) : (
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
      <div className="candidate-workspace">
      <section className="panel" id="interview-queue" data-action-target="interview-queue" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <span>Calendar queue</span>
            <h2>{tabMeta[activeTab]?.label || "Interview schedule"}</h2>
          </div>
          <StatusPill value={loading ? "Pending" : `${tabMeta[activeTab]?.count ?? tabbedInterviews.length} interviews`} />
        </div>
        {tabbedInterviews.length === 0 ? (
          <EmptyModule
            icon={CalendarClock}
            title={tabMeta[activeTab]?.emptyTitle || "No interviews available"}
            copy={tabMeta[activeTab]?.emptyCopy || "Interview activity will appear here once the current workflow creates records for this tab."}
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Candidate</th><th>Requisition</th><th>Type</th><th>Schedule</th><th>Mode</th><th>Outcome</th><th>Action</th></tr>
              </thead>
              <tbody>
                {tabbedInterviews.map((interview) => (
                  <tr key={interview.id} className={selectedInterview?.id === interview.id ? "selected" : ""} onClick={() => setSelectedInterviewId(interview.id)}>
                    <td><button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/interviews/${interview.id}`); }}>{interview.candidate_name}</button><span>{interview.candidate_email}</span></td>
                    <td>{interview.req_code}<span>{interview.requisition_title}</span></td>
                    <td>{interview.type}<span>Score {interview.score}</span></td>
                    <td>{formatDate(interview.scheduled_start)}<span>{interview.timezone}</span></td>
                    <td>{interview.mode}<span>{interview.location}</span></td>
                    <td><StatusPill value={interview.outcome} /></td>
                    <td>
                      <div className="row-actions">
                        <button className="small-action ghost-action" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/interviews/${interview.id}`); }}>Open</button>
                        <div onClick={(event) => event.stopPropagation()}>
                          <InterviewMoveControl interview={interview} onOutcome={onOutcome} compact />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {selectedInterview && (
        <div className="interview-detail-stack">
          <section className="panel interview-workflow-panel">
            <InterviewMoveControl interview={selectedInterview} onOutcome={onOutcome} />
          </section>
          <OperationalRecordPanel
            title={selectedInterview.candidate_name}
            subtitle={`${selectedInterview.req_code} - ${selectedInterview.requisition_title}`}
            status={selectedInterview.outcome}
            metrics={[
              { label: "Type", value: selectedInterview.type },
              { label: "Score", value: selectedInterview.score },
              { label: "Mode", value: selectedInterview.mode },
              { label: "Schedule", value: formatDate(selectedInterview.scheduled_start) }
            ]}
            sections={[
              { title: "Candidate and panel", rows: [
                { label: "Candidate email", value: selectedInterview.candidate_email },
                { label: "Hiring manager", value: selectedInterview.hiring_manager },
                { label: "Timezone", value: selectedInterview.timezone },
                { label: "Location", value: selectedInterview.location }
              ]},
              { title: "AI interview guidance", copy: selectedInterview.outcome === "Scheduled" ? "Collect structured feedback within the configured SLA and keep scorecard criteria tied to job skills." : "Review scorecard comments and align the next stage decision with the panel outcome." }
            ]}
            actions={[
              { label: "Mark feedback due", onClick: () => onOutcome(selectedInterview, "Feedback due") },
              { label: "Mark passed", onClick: () => onOutcome(selectedInterview, "Passed") },
              { label: "Reject", ghost: true, onClick: () => onOutcome(selectedInterview, "Rejected") },
              { label: "No show", ghost: true, onClick: () => onOutcome(selectedInterview, "No Show") }
            ]}
          />
        </div>
      )}
      </div>
      )}
      <section className="panel module-note">
        <h2>Scheduling policy</h2>
        <p>{data?.scheduling_policy?.provider || "Microsoft Graph"} is the planned calendar provider. Feedback is expected within {data?.scheduling_policy?.feedback_due_hours || 24} hours after the interview.</p>
      </section>
      <ScheduleInterviewDialog
        priority={scheduleRequest}
        onClose={() => setScheduleRequest(null)}
        onSubmit={scheduleFromPriority}
      />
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
        { title: "Governance", copy: `Formula ${priority.formula_version}. AI-assisted prioritization - recruiter decision required. Protected attributes are excluded.` }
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
          <button className="primary-button" type="submit" disabled={busy}>{busy ? <Loader2 className="spin" size={16} /> : <CalendarClock size={16} />} Create interview</button>
        </div>
      </form>
    </div>
  );
}

