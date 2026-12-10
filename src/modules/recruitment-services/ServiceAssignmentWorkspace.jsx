import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, Check, ExternalLink, Loader2 } from "lucide-react";
import RequirementPacket from "../../components/Common/RequirementPacket.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { API_BASE, api } from "../../services/api.js";
import { getRecordDetail } from "../../services/staffApi.js";
import { moveRecruitmentServicesAssignmentToClientSubmissions, runRecruitmentServicesAssignmentAction } from "./api/index.js";
import "./styles/assignment-workspace.css";

const inactiveApplications = new Set(["Removed", "Rejected", "Withdrawn", "Closed", "Client Rejected", "Hired", "Joined"]);

function formatSlot(start, timezone) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium", timeStyle: "short", timeZone: timezone || undefined
  }).format(new Date(start));
}

export default function ServiceAssignmentWorkspace({ id, role, onNavigate }) {
  const [assignment, setAssignment] = useState(null);
  const [requisition, setRequisition] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState({});
  const [reviewed, setReviewed] = useState({});
  const [startsAt, setStartsAt] = useState("");
  const [mode, setMode] = useState("Teams");
  const [duration, setDuration] = useState("30");
  const [meetingLink, setMeetingLink] = useState("");
  const [venue, setVenue] = useState("");
  const [scheduled, setScheduled] = useState([]);
  const pageTitle = useRef(null);
  const actionInFlight = useRef(false);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const isSales = role === "Sales - Business Development Manager";
  const isRecruiter = role === "Recruiter";

  const load = useCallback(async ({ signal } = {}) => {
    setLoadError("");
    try {
      const { record } = await getRecordDetail("service_assignment", id);
      if (signal?.aborted) return;
      setAssignment(record);
      if (record.can_work && record.linked_requisition_id) {
        const detail = await api(`/api/requisitions/${record.linked_requisition_id}`, { signal });
        if (!signal?.aborted) setRequisition(detail);
      }
    } catch (error) {
      if (!signal?.aborted) setLoadError(error.message);
    }
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    load({ signal: controller.signal });
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!assignment) return;
    pageTitle.current?.focus({ preventScroll: true });
    pageTitle.current?.scrollIntoView?.({ block: "start" });
  }, [assignment?.id]);

  const candidates = (requisition?.applications || []).filter((item) => !inactiveApplications.has(item.status));
  const chosen = candidates.filter((item) => selected[item.id]);
  const reviewedSelection = chosen.length > 0 && chosen.every((item) => reviewed[item.id]);
  const status = assignment?.status || "";
  const canWork = assignment?.can_work === true;
  const packet = assignment?.client_requirement || requisition?.client_requirement;
  const canHandoff = isSales
    ? ["Active", "Accepted", "Recruitment Started", "Submitted to Sales", "Sales Review", "Sales Approved"].includes(status)
    : status === "Recruitment Started";
  const closed = ["Returned to Queue", "Closed", "Cancelled", "Completed", "Joined", "Reassigned"].includes(status);
  const back = () => onNavigate("service-assignments");
  const linkedRoute = assignment?.linked_requisition_id ? `/app/requisitions/${assignment.linked_requisition_id}` : "";

  async function run(action, payload, successMessage) {
    if (!canWork || actionInFlight.current) return null;
    actionInFlight.current = true;
    setBusy(action);
    setActionError("");
    setNotice("");
    try {
      const result = action === "client-submissions"
        ? await moveRecruitmentServicesAssignmentToClientSubmissions(id, payload)
        : await runRecruitmentServicesAssignmentAction(id, action, payload);
      if (result.assignment) setAssignment((current) => ({ ...current, status: result.assignment.status }));
      if (successMessage) setNotice(successMessage);
      return result;
    } catch (error) {
      setActionError(error.message || "The assignment action could not be completed.");
      return null;
    } finally {
      actionInFlight.current = false;
      setBusy("");
    }
  }

  async function schedule(event) {
    event.preventDefault();
    if (!reviewedSelection || closed || !startsAt) return;
    const start = new Date(startsAt);
    if (!Number.isFinite(start.getTime()) || start.getTime() <= Date.now()) {
      setActionError("Choose an interview date and time in the future.");
      return;
    }
    const result = await run("schedule-interviews", {
      reason: "Scheduled from the assignment workspace after CV review.",
      application_ids: chosen.map((item) => item.id),
      interviewDate: start.toISOString(),
      interviewMode: mode,
      timezone,
      duration_minutes: Number(duration),
      location: mode === "In person" ? venue.trim() : undefined,
      meeting_link: ["Teams", "Zoom"].includes(mode) && meetingLink.trim() ? meetingLink.trim() : undefined
    });
    if (result?.scheduled_interviews?.length) {
      const returned = result.scheduled_interviews.map((item) => ({ ...item, timezone }));
      setScheduled((current) => [...returned, ...current.filter((slot) => !returned.some((item) => item.interview_id === slot.interview_id))]);
      setNotice(returned.every((slot) => slot.existing)
        ? "These interviews are already scheduled and available in Interviews."
        : `${returned.length} interview${returned.length === 1 ? "" : "s"} available in Interviews.`);
      setSelected({});
      setStartsAt("");
    }
  }

  async function handoff() {
    if (!reviewedSelection || !canHandoff) return;
    const applicationIds = chosen.map((item) => item.id);
    const result = await run(isSales ? "client-submissions" : "submit-to-sales", {
      reason: isSales ? "Sales reviewed the selected CVs for Client Submissions." : "Reviewed applications are ready for Sales Handoff.",
      ...(isSales ? {} : { application_ids: applicationIds }),
      metadata: { application_ids: applicationIds, source: "assignment_workspace" }
    });
    if (result) onNavigate("client-submissions");
  }

  const workflowActions = [
    { when: ["Active", "Assigned"].includes(status), key: "accept", label: "Accept assignment", tone: "approve", message: "Assignment accepted." },
    { when: ["Accepted", "Replacement Required"].includes(status), key: "start-recruitment", label: "Start recruitment", tone: "approve", message: "Recruitment started." },
    { when: ["Accepted", "Recruitment Started"].includes(status), key: "raise-query", label: "Ask Sales for clarification", tone: "return", message: "Clarification requested from Sales." },
    { when: ["Submitted to Sales", "Sales Review", "Client Review", "Offer", "Placement"].includes(status), key: "mark-joined", label: "Confirm joined", tone: "approve", message: "Joining confirmed." },
    { when: ["Submitted to Sales", "Sales Review", "Client Review", "Offer", "Placement"].includes(status), key: "replacement-required", label: "Request replacement", tone: "return", message: "Replacement requested." }
  ].filter((action) => canWork && isRecruiter && action.when);

  const interviewRows = [
    ...scheduled,
    ...(requisition?.interviews || []).filter((item) => item.outcome === "Scheduled" && !scheduled.some((slot) => slot.interview_id === item.id))
      .map((item) => ({ ...item, interview_id: item.id }))
  ];

  return (
    <div className="service-assignment-page">
      <header className="service-assignment-header">
        <button className="small-action" type="button" onClick={back}>Back to Service Assignments</button>
        <div className="service-assignment-title">
          <div>
            <span>Service Assignments</span>
            <h1 ref={pageTitle} tabIndex={-1}>{assignment?.requirement_title || "Service assignment"}</h1>
            {assignment && <p>{assignment.requirement_code} · {assignment.service_client_name}</p>}
          </div>
          {assignment && <StatusPill value={status} />}
        </div>
      </header>
      {loadError && (
        <div className="form-error-summary" role="alert">
          {loadError} <button className="small-action" type="button" onClick={() => load()}>Retry</button>
        </div>
      )}
      {!assignment && !loadError && <p role="status">Loading assignment…</p>}
      {assignment && (
        <>
          <section className="service-assignment-panel" aria-label="Assignment summary">
            <dl className="service-assignment-facts">
              <div><dt>Owner</dt><dd>{assignment.primary_recruiter_name || "Unassigned"}</dd></div>
              <div><dt>Location</dt><dd>{assignment.location || "Unspecified"}</dd></div>
              <div><dt>Priority</dt><dd>{assignment.priority || "Unspecified"}</dd></div>
              <div><dt>Target closure</dt><dd>{assignment.target_closure_date || "Unspecified"}</dd></div>
            </dl>
            {!canWork && <p className="muted-copy">Read-only assignment overview</p>}
            {workflowActions.length > 0 && <div className="service-assignment-buttons">
              {workflowActions.map((action) => (
                <button className="small-action" data-action-tone={action.tone} key={action.key} type="button" disabled={Boolean(busy)}
                  onClick={() => run(action.key, { reason: action.label }, action.message)}>{action.label}</button>
              ))}
            </div>}
          </section>

          {packet ? <RequirementPacket packet={packet} /> : requisition?.jd_summary && (
            <section className="service-assignment-panel">
              <h2>Job description</h2>
              <p className="service-assignment-jd">{requisition.jd_summary}</p>
            </section>
          )}

          {canWork && (
            <>
              <section className="service-assignment-panel">
                <div className="service-assignment-section-heading">
                  <div>
                    <h2>Review CVs</h2>
                    <p>{isSales ? "Open the candidate profile, mark it reviewed, and select candidates for the next step." : "Open the CV or profile, mark it reviewed, and select the candidates to schedule."}</p>
                  </div>
                  {linkedRoute && <button className="small-action" data-action-tone="navigate" type="button" onClick={() => onNavigate(isSales ? "/app/add-profiles" : linkedRoute)}>
                    {isSales ? "Open Add Profiles" : "Open requisition to add CVs"}
                  </button>}
                </div>
                {!linkedRoute && <p>Link the assignment to a requisition before reviewing applications.</p>}
                {linkedRoute && !requisition && !loadError && <p role="status">Loading requisition applications…</p>}
                {requisition && !candidates.length && <p>No active applications are linked to this requisition.</p>}
                <div className="service-assignment-candidates">
                  {candidates.map((item) => (
                    <article className="service-assignment-candidate" key={item.id}>
                      <label className="service-assignment-candidate-select">
                        <input type="checkbox" checked={Boolean(selected[item.id])} disabled={Boolean(busy) || closed}
                          onChange={(event) => { const checked = event.target.checked; setSelected((current) => ({ ...current, [item.id]: checked })); }} />
                        <strong>{item.candidate.full_name}</strong>
                      </label>
                      <p>{[item.candidate.location, item.stage].filter(Boolean).join(" · ")}</p>
                      {item.candidate.skills?.length > 0 && <p>{item.candidate.skills.slice(0, 6).join(", ")}</p>}
                      <div className="service-assignment-buttons">
                        {item.resume_document_id && !isSales ? (
                          <a className="small-action" href={`${API_BASE}/api/candidate-documents/${item.resume_document_id}/view`} target="_blank" rel="noreferrer">
                            <ExternalLink size={14} /> Open CV
                          </a>
                        ) : <button type="button" className="small-action" onClick={() => onNavigate(`/app/candidates/${item.candidate.id}`)}>Open candidate profile</button>}
                        <button className="small-action" data-action-tone={reviewed[item.id] ? "return" : "approve"} type="button" aria-pressed={Boolean(reviewed[item.id])}
                          disabled={Boolean(busy) || closed} onClick={() => {
                            const complete = !reviewed[item.id];
                            setReviewed((current) => ({ ...current, [item.id]: complete }));
                            if (complete) setSelected((current) => ({ ...current, [item.id]: true }));
                          }}>
                          {reviewed[item.id] ? <><Check size={14} /> Reviewed</> : "Mark reviewed"}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>

              <section className="service-assignment-panel">
                <h2>Schedule interview</h2>
                <p>{closed ? "This assignment is closed for candidate actions." : chosen.length
                  ? `${chosen.filter((item) => reviewed[item.id]).length} of ${chosen.length} selected candidates reviewed.`
                  : "Select at least one reviewed candidate to schedule an interview."}</p>
                <form onSubmit={schedule} className="service-assignment-schedule">
                  <fieldset disabled={!reviewedSelection || Boolean(busy) || closed}>
                    <label>Date and time<input type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /><small>{timezone}</small></label>
                    <label>Duration<select value={duration} onChange={(event) => setDuration(event.target.value)}>
                      {[15, 30, 45, 60, 90].map((minutes) => <option value={minutes} key={minutes}>{minutes} minutes</option>)}
                    </select></label>
                    <label>Interview mode<select value={mode} onChange={(event) => setMode(event.target.value)}>
                      {["Teams", "Zoom", "In person", "Phone"].map((option) => <option key={option}>{option}</option>)}
                    </select></label>
                    {["Teams", "Zoom"].includes(mode) && <label>Meeting link (optional)<input type="url" value={meetingLink} placeholder="https://" onChange={(event) => setMeetingLink(event.target.value)} /></label>}
                    {mode === "In person" && <label>Venue<input required value={venue} onChange={(event) => setVenue(event.target.value)} /></label>}
                  </fieldset>
                  <div className="service-assignment-buttons">
                    <button className="small-action" data-action-tone="approve" type="submit" disabled={!reviewedSelection || !startsAt || Boolean(busy) || closed}>
                      {busy === "schedule-interviews" ? <Loader2 className="spin" size={16} /> : <CalendarClock size={16} />}
                      {chosen.length > 1 ? "Schedule interviews" : "Schedule interview"}
                    </button>
                    {canHandoff && <button className="small-action" data-action-tone="navigate" type="button" disabled={!reviewedSelection || Boolean(busy)} onClick={handoff}>
                      {isSales ? "Move selected to Client Submissions" : "Move selected to Sales Handoff"}
                    </button>}
                  </div>
                </form>
                {actionError && <p className="form-error-summary" role="alert">{actionError}</p>}
                {notice && <p className="success-banner" role="status">{notice}</p>}
                {interviewRows.length > 0 && (
                  <ul className="service-assignment-interviews">
                    {interviewRows.map((item) => (
                      <li key={item.interview_id}>
                        <span><strong>{item.candidate_name}</strong> · {formatSlot(item.scheduled_start, item.timezone)}</span>
                        <button className="small-action" data-action-tone="navigate" type="button" onClick={() => onNavigate(`/app/interviews/${item.interview_id}`)}>View in Interviews</button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
