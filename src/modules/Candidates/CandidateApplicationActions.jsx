import { useState } from "react";
import { BriefcaseBusiness, Loader2 } from "lucide-react";
import { api } from "../../services/api.js";

export function CandidateRequisitionAttach({ candidate, requisitions, onAttach }) {
  const [open, setOpen] = useState(false);
  const [requisitionId, setRequisitionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const available = (requisitions || []).filter((requisition) =>
    ["Open", "Approved", "Approved for Recruitment"].includes(requisition.status)
  );

  if (!available.length) return null;

  async function attach() {
    if (!requisitionId) return;
    setBusy(true);
    setError("");
    try {
      await onAttach?.(candidate, Number(requisitionId));
      setOpen(false);
      setRequisitionId("");
    } catch (attachError) {
      setError(attachError.message || "Candidate could not be attached to this requisition.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="candidate-requisition-attach">
    <button className="small-action ghost-action" type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
      <BriefcaseBusiness size={14} /> Attach requisition
    </button>
    {open && <div className="candidate-attach-menu">
      <select aria-label="Requisition to attach" value={requisitionId} onChange={(event) => setRequisitionId(event.target.value)} disabled={busy}>
        <option value="">Select a requisition</option>
        {available.map((requisition) => <option key={requisition.id} value={requisition.id}>{requisition.req_code} — {requisition.title} — {requisition.department || requisition.country || "Open"}</option>)}
      </select>
      {error && <small className="candidate-move-error" role="alert">{error}</small>}
      <div className="candidate-attach-actions"><button className="small-action" type="button" onClick={attach} disabled={!requisitionId || busy}>{busy ? <><Loader2 className="spin" size={14} /> Attaching…</> : "Attach candidate"}</button><button className="small-action ghost-action" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button></div>
    </div>}
  </div>;
}

export function CandidateApplicationActions({ application, canAdvance, onApplicationTransition, onRemove, onQueued }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function toggle() {
    setOpen(!open);
    setError("");
    if (open || detail || !canAdvance) return;
    setBusy(true);
    try {
      setDetail(await api(`/api/applications/${application.id}`));
    } catch (error) {
      setError(error.message || "Could not load the available actions.");
    } finally {
      setBusy(false);
    }
  }

  async function continueWorkflow(event) {
    event.preventDefault();
    if (!target || busy) return;
    setBusy(true);
    setError("");
    try {
      if (target === "needs_scheduling") {
        const transition = detail.allowed_transitions?.find((item) => item.target_stage === "Interview");
        onApplicationTransition(detail, "Interview", transition ? "workflow" : "manual");
      } else if (target.startsWith("stage:")) {
        onApplicationTransition(detail, target.slice(6), "workflow");
      } else {
        const application_id = Number(application.id);
        const queue = {
          ai_screening: ["/api/ai-insights/screening-tests/assign", { application_id, test_type: "technical", duration_minutes: 45 }, "Screening test queued.", "/app/ai-screening-tests", "View screening tests"],
          ai_call: ["/api/ai-insights/interview-calls/queue", { application_id, call_type: "phone_screen", minutes_from_now: 30 }, "AI phone screening queued.", "/app/ai-interview-calls", "View AI calls"],
          ai_interview: ["/api/ai-insights/agents/interview/start", { application_id, delivery_mode: "web_link", duration_minutes: 30 }, "AI interview queued.", "/app/interviews", "View interviews"]
        };
        const [endpoint, payload, message, path, label] = queue[target];
        await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
        onQueued({ message, path, label });
      }
      setOpen(false);
      setTarget("");
    } catch (error) {
      setError(error.message || "Could not complete the selected action.");
    } finally {
      setBusy(false);
    }
  }

  if (!canAdvance && !onRemove) return null;
  const stages = ["Offer", "Pre-boarding", "Hired"].filter((stage) =>
    detail?.allowed_transitions?.some((transition) => transition.target_stage === stage));
  return (
    <div className="candidate-application-actions">
      <button className="small-action ghost-action" type="button" aria-expanded={open} disabled={busy} onClick={toggle}>Manage application</button>
      {open && <div className="candidate-application-controls">
        {busy && !detail && <p className="muted-copy" role="status">Loading actions…</p>}
        {error && <p className="candidate-move-error" role="alert">{error}</p>}
        {canAdvance && detail && (
          <form className="candidate-move-actions" onSubmit={continueWorkflow}>
            <select aria-label="Next recruitment step" value={target} disabled={busy} onChange={(event) => setTarget(event.target.value)}>
              <option value="">Choose next step</option>
              <optgroup label="Screening">
                <option value="ai_screening">Assign a screening test</option>
                <option value="ai_call">Queue an AI phone screen</option>
              </optgroup>
              <optgroup label="Interview">
                <option value="needs_scheduling">Schedule a recruiter-led interview</option>
                <option value="ai_interview">Queue a web-based AI interview</option>
              </optgroup>
              {stages.length > 0 && <optgroup label="Advance application">
                {stages.map((stage) => <option key={stage} value={`stage:${stage}`}>Move to {stage}</option>)}
              </optgroup>}
            </select>
            <button className="small-action" type="submit" disabled={busy || !target}>{busy ? "Working…" : "Continue"}</button>
          </form>
        )}
        {onRemove && <button className="small-action ghost-action candidate-detach-action" type="button" disabled={busy} onClick={onRemove}>Remove from requisition</button>}
      </div>}
    </div>
  );
}
